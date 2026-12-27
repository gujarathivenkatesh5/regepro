import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatInr } from "@/lib/billing-rules";
import { readAllPages } from "@/lib/complete-read";
import { hasPerm, type PlatformAccess } from "@/lib/platform-admin";

/** Role-aware platform overview: each admin sees only the figures their role allows. */
export function OverviewPanel({ access }: { access: PlatformAccess }) {
  const { data: o } = useQuery({
    queryKey: ["platform-overview"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("platform_overview");
      if (error) throw error;
      return (data ?? {}) as Record<string, number>;
    },
  });
  const money = useQuery({
    queryKey: ["platform-overview-money"],
    enabled: hasPerm(access, "payments.view"),
    queryFn: async () => {
      const since = new Date(Date.now() - 30 * 86400_000).toISOString();
      const [payments, dueBills] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("subscription_payments")
            .select("amount_paise, status, paid_at")
            .gte("created_at", since)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("billing_records")
            .select("amount, tax")
            .eq("status", "due")
            .order("id")
            .range(from, to),
        ),
      ]);
      const paid = payments.filter((x) => x.status === "paid");
      return {
        revenue30: paid.reduce((a, x) => a + x.amount_paise, 0),
        failed30: payments.filter((x) => x.status === "failed").length,
        outstanding: Math.round(dueBills.reduce((a, x) => a + Number(x.amount) + Number(x.tax), 0) * 100),
      };
    },
  });
  const cards: { label: string; value: string | number }[] = [];
  if (o && "businesses" in o) {
    cards.push({ label: "Businesses", value: o["businesses"] ?? 0 }, { label: "Active", value: o["active"] ?? 0 }, { label: "Suspended", value: o["suspended"] ?? 0 },
      { label: "New in 30 days", value: o["new_30d"] ?? 0 }, { label: "In Deleted items", value: o["deleted"] ?? 0 });
  }
  if (o && "events_24h" in o) cards.push({ label: "Activity in 24 h", value: o["events_24h"] ?? 0 }, { label: "Open View-As sessions", value: o["view_as_open"] ?? 0 });
  if (money.data) cards.push({ label: "Plan payments, 30 days", value: formatInr(money.data.revenue30) }, { label: "Failed payments, 30 days", value: money.data.failed30 }, { label: "Bills outstanding", value: formatInr(money.data.outstanding) });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Signed in as <b>{access.role ?? "admin"}</b>. You only see the areas your role allows.</p>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-border bg-card p-5">
            <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
            <p className="mt-2 font-display text-2xl font-normal tabular-nums text-foreground">{c.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
