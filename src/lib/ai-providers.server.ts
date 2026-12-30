// Calls an admin-configured (or business BYOK) outside AI provider. Every address is checked
// against private networks before the call and redirects are refused.
import { ipIsPrivate, isKnownProviderHost, redactProviderCredential, safeEndpoint } from "./ai-hub-rules";
import type { AiGenerationOverrides } from "./ai-task-settings";
import { parseModelPage, responseText } from "./ai-provider-response";
import { redactDiagnosticText } from "./ai-diagnostic-redaction";
import { endpointProblem } from "./ai/provider-registry";
import { AWAIT_COMPLETION_CEILING_MS, geminiThinkingConfig, openAiChatBodyParams, PROVIDER_DEFAULT_TIMEOUT_MS } from "./ai-request-compat";

/** Looks up every public address before the request; Workerd does not expose arbitrary DNS pinning for fetch. */
const DNS_RESOLVERS = [
  (host: string, type: string) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
  (host: string, type: string) => `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`,
];

// Bounded in-memory cache of validated PUBLIC hostnames only (never caches private IPs or unknown-host failures).
const PUBLIC_HOST_CACHE_TTL_MS = 5 * 60_000;
const KNOWN_FALLBACK_CACHE_TTL_MS = 2 * 60_000;
const PUBLIC_HOST_CACHE_MAX = 256;
const publicHostCache = new Map<string, number>();

function dnsSignalWithTimeout(parent: AbortSignal | undefined, ms = 1500): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error("DNS lookup timeout")), ms);
  const onParent = () => ac.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) ac.abort(parent.reason);
    else parent.addEventListener("abort", onParent, { once: true });
  }
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onParent);
    },
  };
}

/** Queries DoH resolvers in parallel so one blocked/slow resolver never adds 3s before trying the next. */
async function lookup(host: string, type: string, parentSignal?: AbortSignal): Promise<{ Status?: number; Answer?: { type: number; data: string }[] } | null> {
  const raceAc = new AbortController();
  const onParent = () => raceAc.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) raceAc.abort(parentSignal.reason);
    else parentSignal.addEventListener("abort", onParent, { once: true });
  }
  const attempts = DNS_RESOLVERS.map(async (url) => {
    const { signal, cleanup } = dnsSignalWithTimeout(raceAc.signal, 1500);
    try {
      const r = await fetch(url(host, type), { headers: { accept: "application/dns-json" }, redirect: "manual", signal });
      if (!r.ok) throw new Error(`DoH HTTP ${r.status}`);
      return (await r.json()) as { Status?: number; Answer?: { type: number; data: string }[] };
    } finally {
      cleanup();
    }
  });
  try {
    const winner = await Promise.any(attempts);
    raceAc.abort();
    return winner;
  } catch (e) {
    if (parentSignal?.aborted) throw e;
    return null;
  } finally {
    parentSignal?.removeEventListener("abort", onParent);
  }
}

function rememberPublicHost(key: string, ttlMs: number) {
  if (publicHostCache.size >= PUBLIC_HOST_CACHE_MAX) {
    const oldest = publicHostCache.keys().next().value;
    if (oldest) publicHostCache.delete(oldest);
  }
  publicHostCache.set(key, Date.now() + ttlMs);
}

export async function assertPublicHost(host: string, signal?: AbortSignal): Promise<void> {
  if (/^[\d.]+$/.test(host) || host.includes(":")) return; // literal IPs already checked by safeEndpoint
  const key = host.toLowerCase().replace(/\.$/, "");
  const cachedUntil = publicHostCache.get(key);
  if (cachedUntil && cachedUntil > Date.now()) return;
  const results = await Promise.all([lookup(host, "A", signal), lookup(host, "AAAA", signal)]);
  let foundAddress = false;
  let unreachable = false;
  for (const j of results) {
    if (!j) { unreachable = true; continue; }
    if (j.Status !== undefined && j.Status !== 0 && j.Status !== 3) throw new Error("Address not allowed: host lookup failed");
    for (const a of j.Answer ?? []) {
      if (a.type !== 1 && a.type !== 28) continue;
      foundAddress = true;
      if (ipIsPrivate(a.data)) throw new Error("Address not allowed: it points to a private network");
    }
  }
  if (foundAddress) {
    rememberPublicHost(key, PUBLIC_HOST_CACHE_TTL_MS);
    return;
  }
  // Lookup services unreachable: official provider API hosts are public, anything else stays refused.
  if (unreachable && isKnownProviderHost(host)) {
    rememberPublicHost(key, KNOWN_FALLBACK_CACHE_TTL_MS);
    return;
  }
  if (unreachable) throw new Error("Address check unavailable: host lookup service unreachable");
  throw new Error("Address not allowed: host has no public address");
}

/** A request that never connected: keep the abort as-is, otherwise say plainly that the provider could not be reached. */
function connectionError(e: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return e;
  const cause = e instanceof Error && e.cause instanceof Error ? ` (${e.cause.message.slice(0, 120)})` : "";
  return new Error(`Provider connection failed: fetch failed${cause}`);
}

export type ProviderRow = {
  id: string; name: string; protocol: "openai" | "anthropic" | "gemini" | "custom"; base_url: string;
  extra_headers: Record<string, string>; active: boolean; auth_header?: string; timeout_ms?: number;
  org_id?: string | null; project_id?: string | null; region?: string | null; api_version?: string | null;
  chat_path?: string | null; models_path?: string | null;
};
export type GenResult = {
  text: string; inputTokens: number | null; outputTokens: number | null;
  actualModel?: string; httpStatus?: number; rawResponse?: unknown;
};
export type GenerateOptions = AiGenerationOverrides & { systemPrompt?: string | undefined; jsonMode?: boolean | undefined };

const base = (u: string) => u.replace(/\/+$/, "");
const cleanPath = (p: string | null | undefined, fallback: string) => {
  const s = (p ?? "").trim();
  if (!s) return fallback;
  return s.startsWith("/") ? s : `/${s}`;
};

export class ProviderResponseFailure extends Error {
  constructor(message: string, readonly retryAfterMs: number | null) { super(message); }
}

/** Keep the provider's useful reason, never its credential or arbitrary response fields. */
function responseFailure(status: number, body: string, headers: HeadersInit, credential: string, responseHeaders?: Headers): Error {
  let detail = "";
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (typeof message === "string") detail = message;
  } catch { /* Non-JSON responses carry no safe structured explanation. */ }
  new Headers(headers).forEach((value, name) => {
    if (/(key|auth|token|secret)/i.test(name) && value.length >= 8) {
      detail = detail.split(value).join("[REDACTED]");
      if (value.startsWith("Bearer ")) detail = detail.split(value.slice(7)).join("[REDACTED]");
    }
  });
  const after = responseHeaders?.get("retry-after");
  const seconds = after ? Number(after) : NaN;
  const delay = after ? (Number.isFinite(seconds) ? seconds * 1000 : Date.parse(after) - Date.now()) : NaN;
  return new ProviderResponseFailure(redactProviderCredential(`Provider error ${status}${detail ? `: ${detail}` : ""}`, credential), Number.isFinite(delay) ? Math.max(0, delay) : null);
}

function headersFor(p: ProviderRow, key: string): Record<string, string> {
  const mismatch = endpointProblem(p.protocol, p.base_url);
  if (mismatch) throw new Error(mismatch);
  const extra = Object.fromEntries(Object.entries(p.extra_headers ?? {}).filter(([k]) => /^[A-Za-z0-9-]{1,60}$/.test(k) && !/^(host|content-length|authorization|cookie)$/i.test(k)).map(([k, v]) => [k, String(v).slice(0, 500)]));
  if (p.protocol === "anthropic") return { ...extra, "content-type": "application/json", "x-api-key": key, "anthropic-version": p.api_version?.trim() || "2023-06-01" };
  if (p.protocol === "gemini") return { ...extra, "content-type": "application/json", "x-goog-api-key": key };
  const h: Record<string, string> = { "content-type": "application/json", ...extra };
  if (p.auth_header === "x-api-key") h["x-api-key"] = key;
  else if (p.auth_header === "api-key") h["api-key"] = key;
  else if (p.auth_header !== "none") h["authorization"] = `Bearer ${key}`;
  if (p.org_id?.trim()) h["openai-organization"] = p.org_id.trim().slice(0, 120);
  if (p.project_id?.trim()) h["openai-project"] = p.project_id.trim().slice(0, 120);
  if (p.region?.trim()) h["x-provider-region"] = p.region.trim().slice(0, 80);
  if (p.api_version?.trim() && p.protocol === "custom") h["x-api-version"] = p.api_version.trim().slice(0, 80);
  return h;
}

async function req(p: ProviderRow, path: string, init: RequestInit, credential: string, awaitCompletion = false): Promise<unknown> {
  const safe = safeEndpoint(`${base(p.base_url)}${path}`);
  if (!safe.ok) throw new Error(`Address not allowed: ${safe.reason}`);
  const ac = new AbortController();
  const parentSignal = init.signal;
  const onAbort = () => ac.abort();
  if (parentSignal) {
    if (parentSignal.aborted) ac.abort();
    else parentSignal.addEventListener("abort", onAbort, { once: true });
  }
  let timedOut = false;
  const timeoutMs = awaitCompletion ? Math.min(AWAIT_COMPLETION_CEILING_MS, 90_000) : (p.timeout_ms ?? PROVIDER_DEFAULT_TIMEOUT_MS);
  const t = setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs);
  try {
    await assertPublicHost(safe.url.hostname, ac.signal);
    const r = await fetch(safe.url, { ...init, redirect: "manual", signal: ac.signal }).catch((e: unknown) => { throw connectionError(e, ac.signal); });
    if (r.status >= 300 && r.status < 400) throw new Error(`Provider error ${r.status}: redirects are not allowed`);
    const text = await r.text();
    if (!r.ok) throw responseFailure(r.status, text, init.headers ?? {}, credential, r.headers);
    return text ? JSON.parse(text) : {};
  } catch (e) {
    if (e instanceof ProviderResponseFailure) throw e;
    const message = timedOut ? "Provider request timed out" : e instanceof Error ? e.message : String(e);
    throw new Error(redactProviderCredential(message, credential));
  } finally {
    if (t !== null) clearTimeout(t);
    parentSignal?.removeEventListener("abort", onAbort);
  }
}

function extractProviderJsonResponse(protocol: ProviderRow["protocol"], j: unknown, model: string): GenResult {
  const errMsg = (j as { error?: { message?: unknown } } | null)?.error?.message;
  let text = ""; let inTok: number | null = null; let outTok: number | null = null; let actualModel = model;
  if (protocol === "anthropic") {
    const d = j as { model?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string | null };
    if (d.model) actualModel = d.model;
    if (d.stop_reason === "max_tokens") throw new Error("Provider answer was truncated at its output-token limit");
    text = (d.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    inTok = d.usage?.input_tokens ?? null; outTok = d.usage?.output_tokens ?? null;
  } else if (protocol === "gemini") {
    const d = j as { modelVersion?: string; candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
    if (d.modelVersion) actualModel = d.modelVersion;
    const candidate = d.candidates?.[0];
    if (candidate?.finishReason === "MAX_TOKENS") throw new Error("Provider answer was truncated at its output-token limit");
    text = (candidate?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");
    inTok = d.usageMetadata?.promptTokenCount ?? null; outTok = d.usageMetadata?.candidatesTokenCount ?? null;
  } else {
    const d = j as { model?: string; choices?: { message?: { content?: unknown }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    if (d.model) actualModel = d.model;
    if (d.choices?.[0]?.finish_reason === "length") throw new Error("Provider answer was truncated at its output-token limit");
    text = responseText(d.choices?.[0]?.message?.content);
    inTok = d.usage?.prompt_tokens ?? null; outTok = d.usage?.completion_tokens ?? null;
  }
  text = text.trim();
  if (!text) {
    if (typeof errMsg === "string" && errMsg.trim()) throw new Error(`Provider error: ${errMsg.trim()}`);
    throw new Error("Provider returned an empty answer");
  }
  return { text, inputTokens: inTok, outputTokens: outTok, actualModel, httpStatus: 200, rawResponse: j };
}

export async function providerGenerateFull(p: ProviderRow, key: string, model: string, input: string, generation: GenerateOptions = {}, signal?: AbortSignal, awaitCompletion = false): Promise<GenResult> {
  const h = headersFor(p, key);
  const signalOption = signal ? { signal } : {};
  let rawResponse: unknown = null;
  const sys = generation.systemPrompt?.trim();
  if (p.protocol === "anthropic") {
    rawResponse = await req(p, cleanPath(p.chat_path, "/messages"), { method: "POST", headers: h, body: JSON.stringify({ model, max_tokens: generation.maxTokens ?? 4096, ...(sys ? { system: sys } : {}), ...(generation.temperature !== undefined ? { temperature: generation.temperature } : {}), messages: [{ role: "user", content: input }] }), ...signalOption }, key, awaitCompletion);
  } else if (p.protocol === "gemini") {
    const cleanModel = model.trim().replace(/^models\//, "");
    const thinkingConfig = geminiThinkingConfig(cleanModel);
    const generationConfig = { ...(generation.temperature !== undefined ? { temperature: generation.temperature } : {}), ...(generation.maxTokens !== undefined ? { maxOutputTokens: generation.maxTokens } : {}), ...(generation.jsonMode ? { responseMimeType: "application/json" } : {}), ...(thinkingConfig ? { thinkingConfig } : {}) };
    rawResponse = await req(p, cleanPath(p.chat_path, `/models/${encodeURIComponent(cleanModel)}:generateContent`), { method: "POST", headers: h, body: JSON.stringify({ ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}), contents: [{ role: "user", parts: [{ text: input }] }], ...(Object.keys(generationConfig).length ? { generationConfig } : {}) }), ...signalOption }, key, awaitCompletion);
  } else {
    const messages = [...(sys ? [{ role: "system", content: sys }] : []), { role: "user", content: input }];
    const compatParams = openAiChatBodyParams({
      model,
      temperature: generation.temperature,
      maxTokens: generation.maxTokens,
      ...(generation.reasoningEffort ? { reasoningEffort: generation.reasoningEffort } : {}),
    });
    rawResponse = await req(p, cleanPath(p.chat_path, "/chat/completions"), { method: "POST", headers: h, body: JSON.stringify({ model, ...compatParams, ...(generation.jsonMode ? { response_format: { type: "json_object" } } : {}), messages }), ...signalOption }, key, awaitCompletion);
  }
  return extractProviderJsonResponse(p.protocol, rawResponse, model);
}

export async function providerGenerate(p: ProviderRow, key: string, model: string, input: string): Promise<string> {
  return (await providerGenerateFull(p, key, model, input)).text;
}

export async function providerModels(p: ProviderRow, key: string): Promise<string[]> {
  const modelsPath = cleanPath(p.models_path, "/models");
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 1000; page++) {
    const sep = modelsPath.includes("?") ? "&" : "?";
    const cursorParam = p.protocol === "gemini" ? "pageToken" : p.protocol === "anthropic" ? "after_id" : "after";
    const path = cursor ? `${modelsPath}${sep}${cursorParam}=${encodeURIComponent(cursor)}` : modelsPath;
    let raw: unknown;
    try {
      raw = await req(p, path, { method: "GET", headers: headersFor(p, key) }, key);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (page === 0 && /Provider error (404|405)\b/.test(msg)) throw new Error("Discovery unsupported by this provider endpoint");
      throw e;
    }
    const { ids, nextCursor } = parseModelPage(raw);
    for (const id of ids) if (id) seen.add(id);
    if (!nextCursor) {
      if (!seen.size) throw new Error("Provider returned no available models; the connection was not verified.");
      return [...seen];
    }
    if (cursors.has(nextCursor)) throw new Error("The provider repeated its model-list cursor. The incomplete list was not saved.");
    cursors.add(nextCursor);
    cursor = nextCursor;
  }
  throw new Error("The provider model list exceeded the safe page limit. The incomplete list was not saved.");
}

export type StreamControl = { onDelta: (text: string) => void; signal?: AbortSignal | undefined; awaitCompletion?: boolean };

/** Genuine streaming generation. Text pieces are forwarded as they arrive; nothing is buffered first.
 * Gemini providers with a custom chat path can't stream, so they fall back to one honest final piece (streamed=false). */
export async function providerStreamFull(p: ProviderRow, key: string, model: string, input: string, generation: AiGenerationOverrides, ctl: StreamControl): Promise<GenResult & { streamed: boolean }> {
  const { createSseParser, pieceFromProviderEvent, providerStreamOutcomeError } = await import("./ai-sse");
  if (p.protocol === "gemini" && p.chat_path?.trim()) {
    const r = await providerGenerateFull(p, key, model, input, generation, ctl.signal, ctl.awaitCompletion);
    ctl.onDelta(r.text);
    return { ...r, streamed: false };
  }
  const h = headersFor(p, key);
  let path: string; let body: Record<string, unknown>;
  if (p.protocol === "anthropic") {
    path = cleanPath(p.chat_path, "/messages");
    body = { model, max_tokens: generation.maxTokens ?? 4096, stream: true, ...(generation.temperature !== undefined ? { temperature: generation.temperature } : {}), messages: [{ role: "user", content: input }] };
  } else if (p.protocol === "gemini") {
    const cleanModel = model.trim().replace(/^models\//, "");
    path = `/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
    const thinkingConfig = geminiThinkingConfig(cleanModel);
    const generationConfig = { ...(generation.temperature !== undefined ? { temperature: generation.temperature } : {}), ...(generation.maxTokens !== undefined ? { maxOutputTokens: generation.maxTokens } : {}), ...(thinkingConfig ? { thinkingConfig } : {}) };
    body = { contents: [{ role: "user", parts: [{ text: input }] }], ...(Object.keys(generationConfig).length ? { generationConfig } : {}) };
  } else {
    path = cleanPath(p.chat_path, "/chat/completions");
    const compatParams = openAiChatBodyParams({
      model,
      temperature: generation.temperature,
      maxTokens: generation.maxTokens,
      ...(generation.reasoningEffort ? { reasoningEffort: generation.reasoningEffort } : {}),
    });
    const isOfficialOpenAi = /^https:\/\/api\.openai\.com(\/|$)/i.test(p.base_url);
    body = { model, stream: true, ...(isOfficialOpenAi ? { stream_options: { include_usage: true } } : {}), ...compatParams, messages: [{ role: "user", content: input }] };
  }
  const safe = safeEndpoint(`${base(p.base_url)}${path}`);
  if (!safe.ok) throw new Error(`Address not allowed: ${safe.reason}`);
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (ctl.signal) { if (ctl.signal.aborted) ac.abort(); else ctl.signal.addEventListener("abort", onAbort, { once: true }); }
  // The configured timeout covers DNS preflight and first byte; after that, 25 s (or 60 s for awaitCompletion) of silence ends the stream.
  let timedOut = false;
  const initialTimeoutMs = ctl.awaitCompletion ? Math.min(AWAIT_COMPLETION_CEILING_MS, Math.max(p.timeout_ms ?? PROVIDER_DEFAULT_TIMEOUT_MS, 90_000)) : (p.timeout_ms ?? PROVIDER_DEFAULT_TIMEOUT_MS);
  const idleTimeoutMs = ctl.awaitCompletion ? 60_000 : 25_000;
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => { timedOut = true; ac.abort(); }, initialTimeoutMs);
  const idle = () => { if (timer !== null) clearTimeout(timer); timedOut = false; timer = setTimeout(() => { timedOut = true; ac.abort(); }, idleTimeoutMs); };
  let text = ""; let inTok: number | null = null; let outTok: number | null = null; let streamError = ""; let completed = false; let truncated = false;
  try {
    await assertPublicHost(safe.url.hostname, ac.signal);
    const r = await fetch(safe.url, { method: "POST", headers: { ...h, accept: "text/event-stream" }, body: JSON.stringify(body), redirect: "manual", signal: ac.signal }).catch((e: unknown) => { throw connectionError(e, ac.signal); });
    if (r.status >= 300 && r.status < 400) throw new Error(`Provider error ${r.status}: redirects are not allowed`);
    if (!r.ok) throw responseFailure(r.status, await r.text(), h, key, r.headers);
    const contentType = (r.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("application/json")) {
      const jsonBody = JSON.parse(await r.text()) as unknown;
      const parsed = extractProviderJsonResponse(p.protocol, jsonBody, model);
      ctl.onDelta(parsed.text);
      return { ...parsed, streamed: false };
    }
    if (!r.body) throw new Error("Provider returned no response body");
    const reader = r.body.getReader(); const dec = new TextDecoder();
    const push = createSseParser((e) => {
      const piece = pieceFromProviderEvent(p.protocol, e);
      if (piece.error) streamError = piece.error;
      if (piece.done) completed = true;
      if (piece.truncated) truncated = true;
      if (piece.inputTokens !== undefined) inTok = piece.inputTokens;
      if (piece.outputTokens !== undefined) outTok = piece.outputTokens;
      if (piece.text) { text += piece.text; ctl.onDelta(piece.text); }
    });
    idle();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { push(dec.decode(), true); break; }
      idle();
      push(dec.decode(value, { stream: true }));
      if (streamError) { await reader.cancel().catch(() => {}); break; }
    }
  } catch (e) {
    if (ctl.signal?.aborted) throw new Error("Stopped by the user");
    if (e instanceof ProviderResponseFailure) throw e;
    const message = timedOut ? "Provider request timed out" : e instanceof Error ? e.message : String(e);
    throw new Error(redactDiagnosticText(message, key, h));
  } finally {
    if (timer !== null) clearTimeout(timer);
    ctl.signal?.removeEventListener("abort", onAbort);
  }
  if (streamError) throw new Error(redactDiagnosticText(`Provider stream error: ${streamError}`, key, h));
  const outcomeError = providerStreamOutcomeError({ completed, truncated, text });
  // The count tells a cut-off answer from one that never began; the text itself is never logged.
  if (outcomeError) throw new Error(completed ? outcomeError : `${outcomeError} (${text.length} characters received)`);
  return { text: text.trim(), inputTokens: inTok, outputTokens: outTok, streamed: true };
}
