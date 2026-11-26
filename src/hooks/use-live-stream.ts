import { useCallback, useRef, useState } from "react";
import { createSseParser, decodeLiveEvent } from "@/lib/ai-sse";
import type { LiveStatus } from "@/lib/live-writing";

export type LiveRoute = { provider: string; model: string; streaming: boolean };
export type LiveResult = {
  text: string;
  staffMentioned?: string | null;
  draftId?: string | null;
  token?: string | null;
  partial?: boolean;
  cancelled?: boolean;
  error?: string;
};
export type LiveStreamOptions = { authenticated?: boolean; keepPartial?: boolean };

/** Streams text from one of the app's live-writing endpoints. Text shown is exactly what the AI sent. */
export function useLiveStream(url: string, options: LiveStreamOptions = {}) {
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [text, setText] = useState("");
  const [route, setRoute] = useState<LiveRoute | null>(null);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const authenticated = options.authenticated ?? true;
  const keepPartial = options.keepPartial ?? false;

  const start = useCallback(async (body: unknown): Promise<LiveResult | null> => {
    abortRef.current?.abort();
    const ac = new AbortController(); abortRef.current = ac;
    setText(""); setRoute(null); setError(""); setStatus("connecting");
    let received = ""; let result: LiveResult | null = null; let failure = "";
    try {
      const headers = new Headers({ "content-type": "application/json", accept: "text/event-stream" });
      if (authenticated) {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Please sign in again.");
        headers.set("authorization", `Bearer ${token}`);
      }
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? `The AI couldn't start (${res.status}).`);
      }
      const reader = res.body.getReader(); const dec = new TextDecoder();
      const push = createSseParser((e) => {
        const ev = decodeLiveEvent(e);
        if (!ev) return;
        if (ev.type === "status") setStatus(ev.status);
        else if (ev.type === "route") setRoute({ provider: ev.provider, model: ev.model, streaming: ev.streaming });
        else if (ev.type === "delta") { received += ev.text; setText(received); }
        else if (ev.type === "reset") { received = ""; setText(""); setRoute(null); }
        else if (ev.type === "done") {
          result = {
            text: ev.text,
            ...(ev.staffMentioned !== undefined ? { staffMentioned: ev.staffMentioned } : {}),
            ...(ev.draftId !== undefined ? { draftId: ev.draftId } : {}),
            ...(ev.token !== undefined ? { token: ev.token } : {}),
          };
        }
        else if (ev.type === "error") failure = ev.message;
      });
      for (;;) {
        const { value, done } = await reader.read();
        if (done) { push(dec.decode(), true); break; }
        push(dec.decode(value, { stream: true }));
      }
      if (failure) throw new Error(failure);
      if (!result) throw new Error("The connection closed before the reply finished. The text received so far is kept.");
      setStatus("done");
      return result;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Couldn't finish writing.";
      if (ac.signal.aborted) {
        setStatus("stopped");
        return keepPartial ? { text: received, partial: true, cancelled: true } : null;
      }
      setError(message);
      setStatus("error");
      return keepPartial ? { text: received, partial: true, error: message } : null;
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
    }
  }, [url, authenticated, keepPartial]);

  const stop = useCallback(() => { abortRef.current?.abort(); }, []);
  return { status, text, route, error, start, stop, running: status === "connecting" || status === "waiting" || status === "generating" };
}
