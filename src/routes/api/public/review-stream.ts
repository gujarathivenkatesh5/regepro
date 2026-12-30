import { createFileRoute } from "@tanstack/react-router";
import { encodeLiveEvent } from "@/lib/ai-sse";
import { readCappedText } from "@/lib/public-api.server";
import { reviewGenerationInputSchema } from "@/lib/review-generation-schema";

const MAX_REVIEW_STREAM_BYTES = 32_768;

export const Route = createFileRoute("/api/public/review-stream")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await readCappedText(request, MAX_REVIEW_STREAM_BYTES);
        if (!raw.ok) return Response.json({ error: "Request body is too large." }, { status: 413 });
        let body: unknown = null;
        try {
          body = JSON.parse(raw.text);
        } catch {
          body = null;
        }
        const parsed = reviewGenerationInputSchema.safeParse(body);
        if (!parsed.success) return Response.json({ error: "Please check the review details and try again." }, { status: 400 });

        const { generateReviewDraft } = await import("@/lib/public-review.server");
        const encoder = new TextEncoder();
        // Losing the browser stream must not cancel an already claimed provider request.
        let open = true;

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (event: Parameters<typeof encodeLiveEvent>[0]) => {
              if (!open) return;
              try { controller.enqueue(encoder.encode(encodeLiveEvent(event))); }
              catch { open = false; }
            };
            send({ type: "status", status: "connecting" });
            let first = true;
            const startedAt = Date.now();
            void (async () => {
              try {
                const result = await generateReviewDraft(parsed.data, {
                  onDelta: (text) => {
                    if (first) {
                      first = false;
                      send({ type: "status", status: "generating" });
                    }
                    send({ type: "delta", text });
                  },
                  onReset: () => {
                    send({ type: "reset" });
                    send({ type: "status", status: "waiting" });
                    first = true;
                  },
                });
                if (open) {
                  send({ type: "done", text: result.review, draftId: result.draftId, token: result.token });
                }
              } catch (error) {
                const { classifySafeErrorKind } = await import("@/lib/reply-integration");
                console.warn("review_stream_error", JSON.stringify({ errorKind: classifySafeErrorKind(error), language: parsed.data.language, latencyMs: Date.now() - startedAt }));
                if (open) {
                  const { sanitizePublicAiError } = await import("@/lib/ai-features");
                  const message = sanitizePublicAiError(error, "Couldn't write the review. Please try again.");
                  send({ type: "error", message });
                }
              } finally {
                if (open) {
                  open = false;
                  try { controller.close(); } catch { /* already closed */ }
                }
              }
            })();
          },
          cancel() {
            open = false;

          },
        });

        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
          },
        });
      },
    },
  },
});