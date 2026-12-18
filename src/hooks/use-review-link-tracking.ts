import { useCallback, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { recordReviewLinkOpen, recordReviewLinkReturn } from "@/lib/review-tracking.functions";

const KEY = "review-link-returns";
const pendingSchema = z.array(z.object({ businessId: z.string(), destinationId: z.string().min(1).max(40), sessionId: z.string().uuid(), path: z.string(), away: z.boolean() })).max(20);
type Pending = z.infer<typeof pendingSchema>[number];

/** Page-scoped, lazy session identity; retries only telemetry, never review inference. */
export function useReviewLinkTracking() {
  const save = useServerFn(recordReviewLinkOpen);
  const saveReturn = useServerFn(recordReviewLinkReturn);
  const sessions = useRef(new Map<string, string>());
  const pending = useRef<Pending[]>([]);
  const returning = useRef(new Set<string>());
  const opening = useRef(Promise.resolve());
  const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify(pending.current)); } catch { /* The server remains the source of truth. */ } };

  useEffect(() => {
    try {
      const parsed = pendingSchema.safeParse(JSON.parse(sessionStorage.getItem(KEY) ?? "[]"));
      pending.current = parsed.success ? parsed.data : [];
    } catch { pending.current = []; }
    const recordReturns = (reload = false) => {
      for (const item of pending.current) {
        if (item.path !== window.location.pathname || (!reload && !item.away) || document.visibilityState !== "visible") continue;
        const identity = `${item.sessionId}:${item.destinationId}`;
        if (returning.current.has(identity)) continue;
        returning.current.add(identity);
        void opening.current.catch(() => undefined).then(async () => {
          const data = { businessId: item.businessId, destinationId: item.destinationId, sessionId: item.sessionId };
          try { await saveReturn({ data }); } catch { await saveReturn({ data }); }
          pending.current = pending.current.filter(p => `${p.sessionId}:${p.destinationId}` !== identity);
          persist();
        }).catch(() => toast.error("Your platform return couldn't be recorded. It will be checked again when you return.")).finally(() => returning.current.delete(identity));
      }
    };
    const leave = () => { for (const item of pending.current) if (item.path === window.location.pathname) item.away = true; persist(); };
    const back = () => recordReturns();
    const visibility = () => document.visibilityState === "hidden" ? leave() : back();
    // A reload only records a pending return, never another selection/open or AI request.
    recordReturns(true);
    window.addEventListener("blur", leave); window.addEventListener("focus", back); document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", leave); window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", visibility); };
  }, [saveReturn]);

  return useCallback(async (businessId: string, destinationId: string, locationId: string | null = null) => {
    let sessionId = sessions.current.get(businessId);
    if (!sessionId) { sessionId = crypto.randomUUID(); sessions.current.set(businessId, sessionId); }
    const data = { businessId, destinationId, sessionId };
    const item = { ...data, path: window.location.pathname, away: false };
    pending.current = [...pending.current.filter(p => !(p.businessId === businessId && p.destinationId === destinationId)), item].slice(-20);
    persist();
    const open = { ...data, locationId };
    const operation = opening.current.catch(() => undefined).then(async () => { try { await save({ data: open }); } catch { await save({ data: open }); } });
    opening.current = operation;
    await operation;
  }, [save]);
}