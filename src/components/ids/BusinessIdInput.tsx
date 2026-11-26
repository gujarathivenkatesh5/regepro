import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { fetchBusinessIdLabels, isCompleteBusinessRef, normalizeBusinessRefInput, resolveBusinessRef } from "@/lib/business-ref";

/**
 * Text box for the official Business ID (BIZ-XXXXXXXX). Reports the matching internal key through
 * onResolve ("" while empty, incomplete or not found) so callers keep passing the internal key to the server.
 */
export function BusinessIdInput({ id, value, onResolve, className, placeholder = "BIZ-XXXXXXXX", "aria-label": ariaLabel }: {
  id?: string; value: string; onResolve: (internalId: string) => void; className?: string; placeholder?: string; "aria-label"?: string;
}) {
  const [text, setText] = useState("");
  // Show the BIZ code for a value set from outside (e.g. a preset business).
  useEffect(() => {
    if (!value) return;
    let live = true;
    void fetchBusinessIdLabels([value]).then((m) => { if (live && m[value]) setText((t) => (t ? t : m[value]!)); }).catch(() => {});
    return () => { live = false; };
  }, [value]);
  const complete = isCompleteBusinessRef(text);
  const q = useQuery({ queryKey: ["business-ref", text], queryFn: () => resolveBusinessRef(text), enabled: complete, staleTime: 60_000 });
  useEffect(() => {
    const next = complete ? (q.data ?? "") : "";
    if (next !== value && !(complete && q.isFetching)) onResolve(next);
  }, [complete, q.data, q.isFetching, value, onResolve]);
  const notFound = complete && !q.isFetching && q.isFetched && !q.data;
  return (
    <div className="grid gap-1">
      <Input id={id} aria-label={ariaLabel} className={className} placeholder={placeholder} maxLength={12} autoCapitalize="characters"
        value={text} onChange={(e) => setText(normalizeBusinessRefInput(e.target.value))} aria-invalid={notFound || undefined} />
      {notFound && <p className="text-xs text-destructive">No business has this Business ID.</p>}
    </div>
  );
}

/** Shows the official Business ID (BIZ code) for an internal business key; never the key itself. */
export function BusinessIdLabel({ id, fallback = "—" }: { id: string | null | undefined; fallback?: string }) {
  const q = useQuery({ queryKey: ["business-id-label", id], queryFn: () => fetchBusinessIdLabels([id!]), enabled: !!id, staleTime: 300_000 });
  return <>{(id && q.data?.[id]) || fallback}</>;
}
