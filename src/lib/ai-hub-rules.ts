// Pure rules for the AI Provider Hub: endpoint safety, error kinds, model types, business access.

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|metadata\.google\.internal|metadata)$/i;

function ipv4Private(h: string): boolean {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** True for loopback, private, link-local, carrier-grade NAT, multicast and IPv6 local addresses. */
export function ipIsPrivate(ip: string): boolean {
  const h = ip.toLowerCase();
  if (h.includes(":")) return h === "::1" || h === "::" || /^(fc|fd|fe8|fe9|fea|feb)/.test(h) || h.startsWith("::ffff:") || h.startsWith("64:ff9b:");
  return ipv4Private(h);
}

/** Only public https addresses: no private networks, loopback, metadata hosts, credentials or odd ports. */
export function safeEndpoint(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, reason: "Not a valid address" }; }
  if (url.protocol !== "https:") return { ok: false, reason: "Address must start with https://" };
  if (url.username || url.password) return { ok: false, reason: "Address must not contain a user name or password" };
  if (url.port && url.port !== "443") return { ok: false, reason: "Only the standard https port is allowed" };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (PRIVATE_HOST.test(host) || ipv4Private(host)) return { ok: false, reason: "Private or local network addresses are not allowed" };
  if (host.includes(":")) {
    if (host === "::1" || host === "::" || /^(fc|fd|fe8|fe9|fea|feb)/.test(host) || host.startsWith("::ffff:")) return { ok: false, reason: "Private or local network addresses are not allowed" };
  }
  if (!host.includes(".") && !host.includes(":")) return { ok: false, reason: "Use a full public host name" };
  return { ok: true, url };
}

/** Official API hosts of well-known AI providers. They are public by definition, so when every DNS-over-HTTPS
 * lookup service is unreachable a call to one of them may still go ahead; any other host is refused. */
const KNOWN_PROVIDER_HOSTS = [
  "generativelanguage.googleapis.com", "aiplatform.googleapis.com", "api.openai.com", "api.anthropic.com", "api.groq.com",
  "api.mistral.ai", "api.together.xyz", "openrouter.ai", "api.deepseek.com", "api.x.ai", "api.cohere.ai", "api.cohere.com",
  "api.perplexity.ai", "api.fireworks.ai", "api.cerebras.ai", "api.deepinfra.com", "api.sambanova.ai", "api.novita.ai",
  "api.ai21.com", "api.studio.nebius.com", "ai-gateway.vercel.sh", "ai.gateway.lovable.dev",
];
export function isKnownProviderHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return KNOWN_PROVIDER_HOSTS.some((k) => h === k) || /^[a-z0-9-]+-aiplatform\.googleapis\.com$/.test(h) || /^[a-z0-9-]+\.openai\.azure\.com$/.test(h);
}

export type AiErrorKind = "auth" | "rate" | "quota" | "timeout" | "model" | "server" | "blocked" | "invalid_request" | "streaming" | "other";

/** Sorts a provider failure into a kind the router and admin screens understand. */
export function classifyAiError(message: string): AiErrorKind {
  const m = message.toLowerCase();
  const status = Number(m.match(/error (\d{3})/)?.[1] ?? 0);
  // Connection problems (DNS lookup, dropped socket) say nothing about the key or model: retry later.
  if (/host lookup failed|host lookup service unreachable|fetch failed|network connection lost|econnreset|econnrefused|enotfound|socket hang up|network error/.test(m)) return "server";
  if (m.includes("not allowed") || m.includes("private")) return "blocked";
  if (m.includes("abort") || m.includes("timed out") || m.includes("timeout")) return "timeout";
  if (m.includes("provider stream error") || m.includes("stream ended before")) return "streaming";
  if (status === 400 && /only supports|only support|unsupported.*method|not supported.*generatecontent/.test(m)) return "model";
  if (status === 400 || m.includes("invalid_request") || m.includes("invalid request")) return "invalid_request";
  if (status === 403 || m.includes("permission_denied") || m.includes("access denied")) return "blocked";
  if (status === 401 || m.includes("invalid api key") || m.includes("api_key_invalid") || m.includes("unauthorized")) return "auth";
  if (status === 402 || m.includes("quota") || m.includes("insufficient") || m.includes("billing")) return "quota";
  if (status === 429 || m.includes("rate limit")) return "rate";
  if (status === 404 || m.includes("model") && (m.includes("not found") || m.includes("does not exist"))) return "model";
  if (status >= 500) return "server";
  return "other";
}

/** A completed, empty, truncated, or unconfirmed stream must not trigger another paid generation. */
export function isIncompleteAiOutput(message: string): boolean {
  return /(?:stream ended before its completion|truncated at its output-token limit|provider returned an empty answer|provider returned an invalid answer|model returned an empty answer)/i.test(message);
}

/** A missing usage count is not evidence that another AI request is allowed. */
export function hourlyAiLimitReached(count: number | null | undefined, limit: number): boolean {
  return count == null || !Number.isFinite(count) || count >= limit;
}

/** Whether to try the next key (true) or give up on this provider. */
export function shouldTryNextKey(kind: AiErrorKind): boolean {
  return kind === "auth" || kind === "rate" || kind === "quota";
}

export const AI_MODEL_TYPES = ["text", "reasoning", "code", "image", "video", "audio", "speech_to_text", "text_to_speech", "embedding", "rerank", "moderation", "other"] as const;
export type AiModelType = (typeof AI_MODEL_TYPES)[number];

/** Best guess of a model's type from its id; admins can correct it. */
export function guessModelType(id: string): AiModelType {
  const s = id.toLowerCase();
  if (/native-audio|(?:^|[-/])live(?:[-/]|$)|realtime/.test(s)) return "audio";
  if (/antigravity|decision|robotics|(?:^|[-/])aqa$|genie|robotics.*streaming/.test(s)) return "other";
  if (/embed/.test(s)) return "embedding";
  if (/rerank/.test(s)) return "rerank";
  if (/moderation|guard/.test(s)) return "moderation";
  if (/whisper|transcri|transcribe|stt/.test(s)) return "speech_to_text";
  if (/lyria|music/.test(s)) return "audio";
  if (/deep-research/.test(s)) return "other";
  if (/tts|speech|voice/.test(s)) return "text_to_speech";
  if (/dall-e|image|flux|stable-diffusion|sdxl|imagen|nano-banana/.test(s)) return "image";
  if (/video|veo|sora/.test(s)) return "video";
  if (/coder|codestral|code/.test(s)) return "code";
  if (/(^|[-/])(o1|o3|o4|r1)([-.]|$)|reason|think/.test(s)) return "reasoning";
  return "text";
}

export type BusinessAiAccess = {
  platform_approved_by?: string | null; platform_approved_at?: string | null; platform_approval_expires_at?: string | null;
  ai_enabled: boolean; allow_platform: boolean; allow_byok: boolean; allow_custom_gateway: boolean;
  allowed_features: string[]; monthly_request_quota: number | null; rate_per_minute: number; hub_permissions: string[];
  preferred_mode?: "platform" | "byok" | "hybrid" | null;
  allowed_provider_ids?: string[]; allowed_model_ids?: string[]; allowed_capabilities?: string[];
};
export const AI_HUB_PERMISSION_DEFS = [
  { id: "view", label: "Open the AI hub" },
  { id: "providers", label: "Manage providers and gateways" },
  { id: "keys", label: "Manage API keys" },
  { id: "models", label: "Discover and test models" },
  { id: "routes", label: "Choose models for tasks" },
  { id: "limits", label: "Set usage limits" },
  { id: "tasks", label: "Edit task settings" },
  { id: "usage", label: "View usage summaries" },
  { id: "logs", label: "View request logs" },
  { id: "bulk_import", label: "Import key batches" },
] as const;
export type AiHubPermission = (typeof AI_HUB_PERMISSION_DEFS)[number]["id"];
export const AI_HUB_PERMISSION_IDS = AI_HUB_PERMISSION_DEFS.map((item) => item.id) as [AiHubPermission, ...AiHubPermission[]];
export const DEFAULT_AI_HUB_PERMISSIONS: AiHubPermission[] = AI_HUB_PERMISSION_DEFS.map((item) => item.id);
export const DEFAULT_ACCESS: BusinessAiAccess = { ai_enabled: true, allow_platform: false, allow_byok: true, allow_custom_gateway: false, allowed_features: [], monthly_request_quota: null, rate_per_minute: 30, hub_permissions: DEFAULT_AI_HUB_PERMISSIONS, preferred_mode: "byok", allowed_provider_ids: [], allowed_model_ids: [], allowed_capabilities: [] };

export function aiHubPermissionAllowed(permissions: readonly string[] | null | undefined, permission: AiHubPermission): boolean {
  return (permissions ?? DEFAULT_AI_HUB_PERMISSIONS).includes(permission);
}

/** Key count is intentionally not an access input: authorization is permission-based, never quantity-based. */
export function canManageBusinessAiKeys(access: Pick<BusinessAiAccess, "allow_byok" | "hub_permissions">): boolean {
  return access.allow_byok && aiHubPermissionAllowed(access.hub_permissions, "keys");
}

/** Empty feature list means every feature is allowed. */
export function featureAllowed(a: BusinessAiAccess, feature: string): boolean {
  if (!a.ai_enabled) return false;
  if (!a.allowed_features.length || a.allowed_features.includes(feature)) return true;
  return feature === "review_reply" && a.allowed_features.includes("growth");
}

export function providerAllowedForBusiness(a: Pick<BusinessAiAccess, "allowed_provider_ids"> | null | undefined, providerId: string): boolean {
  const list = a?.allowed_provider_ids ?? [];
  return !list.length || list.includes(providerId);
}

export function modelAllowedForBusiness(a: Pick<BusinessAiAccess, "allowed_model_ids"> | null | undefined, modelId: string): boolean {
  const list = a?.allowed_model_ids ?? [];
  return !list.length || list.includes(modelId);
}

export function capabilityAllowedForBusiness(a: Pick<BusinessAiAccess, "allowed_capabilities"> | null | undefined, capability: string): boolean {
  const list = a?.allowed_capabilities ?? [];
  return !list.length || list.includes(capability);
}

const SECRET_HEADER_RE = /(auth|key|token|secret|cookie|password|bearer|credential)/i;

export function isSecretHeaderName(name: string): boolean {
  return SECRET_HEADER_RE.test(name);
}

export function redactSecretHeaders(headers: Record<string, string> | null | undefined): Record<string, string> {
  if (!headers) return {};
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, isSecretHeaderName(k) ? "••••••••" : v]));
}

export function stripSecretHeaders(headers: Record<string, string> | null | undefined): Record<string, string> {
  if (!headers) return {};
  return Object.fromEntries(Object.entries(headers).filter(([k]) => !isSecretHeaderName(k)));
}

/** Strips API keys, bearer tokens and secret query params before storing or showing an error. */
export function redactErrorText(message: string): string {
  return message
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|AQ\.[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9_-]{12,}|rk_[A-Za-z0-9_-]{12,})\b/g, "[REDACTED_KEY]")
    .replace(/([?&](?:key|api_key|apikey|token|secret|access_token)=)[^&\s]+/gi, "$1[REDACTED]")
    .slice(0, 500);
}

/** Also removes credentials that do not match a provider's common key format. */
export function redactProviderCredential(message: string, credential: string): string {
  const exact = credential.trim();
  return redactErrorText(exact ? message.split(exact).join("[REDACTED_KEY]") : message);
}

/** Provider health failures that do not invalidate a previously successful key/model test. */
export function isTransientAiFailure(kind: AiErrorKind): boolean {
  return kind === "rate" || kind === "quota" || kind === "timeout" || kind === "server";
}

/** Only connection-level failures count toward a provider-wide circuit breaker. */
export function shouldCountProviderFailure(kind: AiErrorKind): boolean {
  return kind === "timeout" || kind === "server" || kind === "other";
}

/** The app's own server could not reach the address-lookup service, so nothing was sent to the provider.
 * Such failures must not pause a provider or key that every other business (and the live site) shares. */
export function isOwnServerNetworkFailure(message: string): boolean {
  return /address check unavailable/i.test(message);
}

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_MS = 5 * 60_000;

export function isCircuitOpen(circuitOpenUntil: string | null | undefined, now = Date.now()): boolean {
  if (!circuitOpenUntil) return false;
  const ts = Date.parse(circuitOpenUntil);
  return Number.isFinite(ts) && ts > now;
}

export function nextCircuitState(consecutiveFailures: number, now = Date.now()): { consecutive_failures: number; circuit_open_until: string | null; tripped: boolean } {
  const next = consecutiveFailures + 1;
  const tripped = next >= CIRCUIT_BREAKER_THRESHOLD;
  return { consecutive_failures: next, circuit_open_until: tripped ? new Date(now + CIRCUIT_BREAKER_MS).toISOString() : null, tripped };
}

export type ProviderHealthStatus = "disabled" | "failing" | "degraded" | "discovery_unsupported" | "healthy" | "untested";

export function providerHealthStatus(p: { active: boolean; circuit_open_until?: string | null; consecutive_failures?: number | null; discovery_status?: string | null; last_test_ok?: boolean | null }, now = Date.now()): ProviderHealthStatus {
  if (!p.active) return "disabled";
  if (isCircuitOpen(p.circuit_open_until, now) || p.last_test_ok === false) return "failing";
  if ((p.consecutive_failures ?? 0) > 0) return "degraded";
  if (p.discovery_status === "unsupported") return "discovery_unsupported";
  if (p.last_test_ok === true) return "healthy";
  return "untested";
}

export function canSelectAiMode(mode: "platform" | "byok" | "hybrid", access: Pick<BusinessAiAccess, "allow_platform" | "allow_byok">): boolean {
  if (mode === "platform") return access.allow_platform;
  if (mode === "byok") return access.allow_byok;
  return access.allow_platform && access.allow_byok;
}

export function isTextGenerationModelType(modelType: string | null | undefined): boolean {
  return modelType === "text" || modelType === "reasoning" || modelType === "code";
}

/** Only live-tested, approved text models can be configured as generation targets. */
export function isRunnableTextGenerationModel(model: { status?: string | null; test_status?: string | null; model_type?: string | null }): boolean {
  return model.status === "enabled" && model.test_status === "ok" && isTextGenerationModelType(model.model_type);
}

export function hasVerifiedActiveKey(keys: readonly { active: boolean; last_test_ok: boolean | null }[]): boolean {
  return keys.some((key) => key.active && key.last_test_ok === true);
}

export function slotMessage(reason: string): string {
  if (reason === "disabled") return "AI is switched off for this business.";
  if (reason === "quota") return "This business has used its AI requests for this month.";
  if (reason === "daily") return "This business has used its AI requests for today.";
  if (reason === "budget") return "This business has reached its monthly AI budget.";
  if (reason === "rate") return "Too many AI requests right now. Please wait a minute and try again.";
  return "AI is not available right now.";
}

/** Estimated cost in USD from tokens and per-million prices; null when prices are unknown. */
export function estimateCost(inTok: number | null, outTok: number | null, priceIn: number | null, priceOut: number | null): number | null {
  if ([inTok, outTok, priceIn, priceOut].some((value) => value == null || !Number.isFinite(value) || value < 0)) return null;
  if (inTok == null || outTok == null || priceIn == null || priceOut == null) return null;
  return Math.round((inTok * priceIn + outTok * priceOut)) / 1e6;
}

export function todayKey(d: Date = new Date()): string { return d.toISOString().slice(0, 10); }

/** A key is usable today when active, not failing its last test, under its daily limit and allowed for the model. */
export function keyQuotaExceeded(k: { daily_limit?: number | null; used_day?: string; used_today?: number; monthly_limit?: number | null; used_month?: string; used_count?: number }, day: string, month = day.slice(0, 7)): "daily" | "monthly" | null {
  if (k.daily_limit != null && k.used_day === day && (k.used_today ?? 0) >= k.daily_limit) return "daily";
  if (k.monthly_limit != null && k.used_month === month && (k.used_count ?? 0) >= k.monthly_limit) return "monthly";
  return null;
}

export function keyUsable(k: { active: boolean; last_test_ok: boolean | null; daily_limit: number | null; used_day: string; used_today: number; monthly_limit?: number | null; used_month?: string; used_count?: number; allowed_models: string[] }, model: string, day: string): boolean {
  if (!k.active || k.last_test_ok !== true) return false;
  if (k.allowed_models.length && !k.allowed_models.includes(model)) return false;
  return keyQuotaExceeded(k, day) === null;
}

export const AI_CATEGORY_LABELS: Record<string, string> = {
  first_party: "Major model makers", aggregator: "Aggregators & gateways", inference: "Fast inference", cloud: "Cloud platforms",
  image: "Images", video: "Video", audio: "Voice & audio", search: "Search & research", embeddings: "Embeddings & documents",
  ocr: "OCR & document extraction", indic: "Indian languages", self_hosted: "Self-hosted",
};
