import { useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, CloudOff, RefreshCw, WifiOff } from "lucide-react";
import { checkCloudNow, getCloudHealth, getServerCloudHealth, subscribeCloudHealth } from "@/lib/cloud-health-store";
import { supabase } from "@/integrations/supabase/client";

/** Counts actions waiting on this device for the signed-in person, across their businesses. */
function usePendingCount(active: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const userId = data.session?.user.id;
        if (!userId || typeof indexedDB === "undefined") return;
        const request = indexedDB.open("rgp-outbox", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("ops", { keyPath: "id" }).createIndex("scope", "scope", { unique: false });
        };
        request.onsuccess = () => {
          const db = request.result;
          const range = IDBKeyRange.bound(`${userId}:`, `${userId}:\uffff`);
          const counted = db.transaction("ops", "readonly").objectStore("ops").index("scope").count(range);
          counted.onsuccess = () => { if (!cancelled) setCount(counted.result); db.close(); };
          counted.onerror = () => db.close();
        };
      } catch { /* storage blocked: nothing is queued */ }
    })();
    return () => { cancelled = true; };
  }, [active]);
  return active ? count : 0;
}

/** Needs no providers, so the root error screen can show it too. */
export function CloudStatusBanner() {
  const health = useSyncExternalStore(subscribeCloudHealth, getCloudHealth, getServerCloudHealth);
  const down = health.status !== "ok";
  const pending = usePendingCount(down);
  const [minimized, setMinimized] = useState(false);

  if (!down) return null;
  const offline = health.status === "offline";
  const Icon = offline ? WifiOff : CloudOff;
  return (
    <div role="status" aria-live="polite" className="alert-clear-error relative z-40 border-b pt-[env(safe-area-inset-top,0px)] backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
        <p className="min-w-0 flex-1">
          <Icon className="mr-2 inline size-4 shrink-0 align-text-bottom text-destructive" aria-hidden />
          <span className="font-semibold">{offline ? "You're offline." : "Cloud service is unavailable."}</span>{" "}
          {!minimized && (
            <>
              New changes are not being saved to the cloud right now. What you see may be out of date.
              {pending > 0 ? ` ${pending} ${pending === 1 ? "action is" : "actions are"} saved on this device and waiting to sync.` : ""}
            </>
          )}
          {minimized && pending > 0 ? ` (${pending} queued)` : ""}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => { void checkCloudNow(); }}
            disabled={health.checking}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-input bg-background px-3 py-1 text-xs font-medium hover:bg-accent disabled:opacity-60"
          >
            <RefreshCw className={`size-3 ${health.checking ? "animate-spin" : ""}`} aria-hidden />
            {health.checking ? "Checking…" : "Check again"}
          </button>
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-label={minimized ? "Expand cloud status notice" : "Minimize cloud status notice"}
            aria-expanded={!minimized}
            className="inline-flex size-7 items-center justify-center rounded-md border border-input bg-background text-xs font-medium hover:bg-accent"
          >
            {minimized ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronUp className="size-3.5" aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  );
}
