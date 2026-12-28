import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { activityLabel } from "@/lib/plan-limits";

function describe(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof d["name"] === "string") parts.push(d["name"]);
  if (typeof d["plan"] === "string") parts.push(`plan: ${d["plan"]}`);
  if (typeof d["role"] === "string") parts.push(`role: ${d["role"]}`);
  if (typeof d["from"] === "string" && typeof d["to"] === "string") parts.push(`${d["from"]} → ${d["to"]}`);
  if (d["active"] === false) parts.push("inactive");
  return parts.join(" · ");
}

export function ActivityTab({ businessId }: { businessId: string }) {
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["activity", businessId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("id, action, details, created_at")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

  return (
    <section className="glass rounded-2xl p-5">
      <h3 className="flex items-center gap-2 text-lg font-semibold"><History className="size-5 text-primary" /> Activity log</h3>
      <p className="text-sm text-muted-foreground">{data.length >= 100 ? "Showing the latest 100 changes to this business." : "Recent changes to this business."}</p>
      {isLoading ? (
        <div className="mt-4 h-24 animate-pulse rounded-xl bg-muted" />
      ) : error ? (
        <p className="mt-4 text-sm text-destructive">Couldn't load the activity log.</p>
      ) : data.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {data.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 break-words"><span className="font-medium">{activityLabel(a.action)}</span> <span className="text-muted-foreground">{describe(a.details)}</span></span>
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.created_at}>{new Date(a.created_at).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
