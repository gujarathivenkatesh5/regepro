import { createFileRoute } from "@tanstack/react-router";
import { encodeLiveEvent } from "@/lib/ai-sse";
import { reviewGenerationInputSchema } from "@/lib/review-generation-schema";

export const Route = createFileRoute("/api/public/review-stream")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.json().catch(() => null);
        const parsed = reviewGenerationInputSchema.safeParse(body);
        if (!parsed.success) return Response.json({ error: "Please check the review details and try again." }, { status: 400 });

        const { generateReviewDraft } = await import("@/lib/public-review.server");
        const encoder = new TextEncoder();
        const stop = new AbortController();
        const onAbort = () => stop.abort();
        if (request.signal.aborted) stop.abort();
        else request.signal.addEventListener("abort", onAbort, { once: true });
        let open = true;

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (event: Parameters<typeof encodeLiveEvent>[0]) => {
              if (!open) return;
              try { controller.enqueue(encoder.encode(encodeLiveEvent(event))); }
              catch { open = false; stop.abort(); }
            };
            send({ type: "status", status: "connecting" });
            let first = true;
            void (async () => {
              try {
                const result = await generateReviewDraft(parsed.data, {
                  signal: stop.signal,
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
                if (!stop.signal.aborted) {
                  send({ type: "done", text: result.review, draftId: result.draftId, token: result.token });
                }
              } catch (error) {
                if (!stop.signal.aborted) {
                  const message = error instanceof Error ? error.message.slice(0, 300) : "Couldn't write the review. Please try again.";
                  send({ type: "error", message });
                }
              } finally {
                request.signal.removeEventListener("abort", onAbort);
                if (open) {
                  open = false;
                  try { controller.close(); } catch { /* already closed */ }
                }
              }
            })();
          },
          cancel() {
            open = false;
            stop.abort();
            request.signal.removeEventListener("abort", onAbort);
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