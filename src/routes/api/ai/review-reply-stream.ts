// Live AI review-reply writing: streams the provider's text to the signed-in owner as Server-Sent Events.
// The caller's bearer token is verified here (this route is not covered by any page guard), the prompt is
// built server-side, and the existing AI routing (keys, failover, limits, logs) runs unchanged.
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

function userClient(token: string) {
  const url = process.env["SUPABASE_URL"]; const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Server is not configured.");
  return createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export const Route = createFileRoute("/api/ai/review-reply-stream")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = request.headers.get("authorization") ?? "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (token.split(".").length !== 3) return Response.json({ error: "Please sign in again." }, { status: 401 });
        const sb = userClient(token);
        const { data: claims, error: authError } = await sb.auth.getClaims(token);
        const userId = claims?.claims?.sub;
        if (authError || !userId) return Response.json({ error: "Please sign in again." }, { status: 401 });

        const { reviewReplyInput, prepareReviewReply, saveGeneratedReplies, cleanReply } = await import("@/lib/review-reply.server");
        const parsed = reviewReplyInput.safeParse(await request.json().catch(() => null));
        if (!parsed.success || parsed.data.action === "alternatives") return Response.json({ error: "Invalid request." }, { status: 400 });
        const input = parsed.data;
        let prep: Awaited<ReturnType<typeof prepareReviewReply>>;
        try { prep = await prepareReviewReply(sb, input, userId); }
        catch (e) { return Response.json({ error: e instanceof Error ? e.message : "Not allowed." }, { status: 403 }); }

        const { encodeLiveEvent } = await import("@/lib/ai-sse");
        const { generateText } = await import("@/lib/ai.server");
        const enc = new TextEncoder();
        const stop = new AbortController();
        request.signal.addEventListener("abort", () => stop.abort(), { once: true });

        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            let open = true;
            const send = (e: Parameters<typeof encodeLiveEvent>[0]) => { if (!open) return; try { controller.enqueue(enc.encode(encodeLiveEvent(e))); } catch { open = false; } };
            send({ type: "status", status: "connecting" });
            let first = true;
            const startedAt = Date.now();
            try {
              const raw = await generateText(prep.prompt, "low", "default", {
                businessId: prep.review.business_id, feature: "review_reply", taskSettings: prep.taskSettings,
                stream: {
                  signal: stop.signal,
                  onRoute: (info) => { send({ type: "route", ...info }); send({ type: "status", status: "waiting" }); },
                  onDelta: (text) => { if (first) { first = false; send({ type: "status", status: "generating" }); } send({ type: "delta", text }); },
                },
              });
              const { repairReviewText, assessReplyQuality } = await import("@/lib/review-quality");
              const { classifyReviewReply } = await import("@/lib/business-context");
              const { buildSafeReplyTelemetry, resolveEffectiveReplyLanguage } = await import("@/lib/reply-integration");
              const resolvedLanguage = resolveEffectiveReplyLanguage(input.language, prep.review.review_text);
              const repaired = repairReviewText(cleanReply(raw), resolvedLanguage);
              const reply = repaired.text;
              if (!reply || Array.from(reply).length > 4000) throw new Error("The reply must be between 1 and 4,000 characters. Please try again.");
              const { assertSafeContent } = await import("@/lib/review-safety");
              assertSafeContent(reply, "review_reply_stream");
              const classification = classifyReviewReply(prep.review.rating, prep.review.review_text, prep.staffList);
              const q = assessReplyQuality({
                reply,
                rating: prep.review.rating,
                hasCriticism: classification.hasCriticism,
                mentionedStaff: prep.staffList,
                scriptProblem: repaired.scriptProblem,
                language: resolvedLanguage,
              });
              if (q.warnings.length > 0) {
                console.warn("reply_quality_check", JSON.stringify(buildSafeReplyTelemetry({
                  channel: "reply_stream",
                  primaryType: classification.primaryType,
                  requestedLanguage: input.language,
                  resolvedLanguage,
                  score: q.score,
                  warnings: q.warnings,
                  latencyMs: Date.now() - startedAt,
                })));
              }
              await saveGeneratedReplies(prep.db, prep.review, [reply], input, userId);
              send({ type: "done", text: reply, staffMentioned: prep.staff?.name ?? null });
            } catch (e) {
              const { classifySafeErrorKind } = await import("@/lib/reply-integration");
              console.warn("reply_stream_error", JSON.stringify({ errorKind: classifySafeErrorKind(e), language: input.language, latencyMs: Date.now() - startedAt }));
              const { errorMessage } = await import("@/lib/db");
              send({ type: "error", message: errorMessage(e).slice(0, 300) || "Couldn't write the reply." });
            } finally {
              open = false;
              try { controller.close(); } catch { /* already closed */ }
            }
          },
          cancel() { stop.abort(); },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
      },
    },
  },
});
