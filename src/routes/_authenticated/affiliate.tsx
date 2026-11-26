import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Loader2 } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { applyAffiliate, myAffiliate } from "@/lib/growth-owner.functions";
import { publicOrigin } from "@/lib/public-origin";

export const Route = createFileRoute("/_authenticated/affiliate")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Affiliate programme — Business Growth OS" },
      { name: "description", content: "Refer businesses to Business Growth OS and earn commission on their real paid plans." },
      { property: "og:title", content: "Affiliate programme — Business Growth OS" },
      { property: "og:description", content: "Refer businesses to Business Growth OS and earn commission on their real paid plans." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AffiliatePage,
});

function AffiliatePage() {
  const qc = useQueryClient();
  const load = useServerFn(myAffiliate); const apply = useServerFn(applyAffiliate);
  const { data, isLoading } = useQuery({ queryKey: ["my-affiliate"], queryFn: () => load() });
  const [f, setF] = useState({ name: "", note: "" });
  const link = data?.code && typeof window !== "undefined" ? `${publicOrigin()}/?ref=${data.code}` : "";
  const sum = (s: string) => (data?.commissions ?? []).filter((c) => c.status === s).reduce((a, c) => a + c.amount_paise, 0);
  return (
    <div className="min-h-screen"><AppHeader />
      <main className="mx-auto grid max-w-4xl gap-4 px-4 py-8">
        <div><h1 className="text-3xl font-bold">Affiliate programme</h1><p className="text-muted-foreground">Earn commission when businesses you refer pay for a plan. Commission is checked by our team and paid by bank transfer.</p></div>
        {isLoading ? <Loader2 className="animate-spin" /> : !data?.affiliate ? (
          <SectionCard title="Apply">
            <div className="grid gap-3">
              <div className="grid gap-1.5"><Label htmlFor="af-name">Your or your company's name</Label><Input id="af-name" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="af-note">Payout details (bank or UPI) and how you'll promote us</Label><Textarea id="af-note" maxLength={500} rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
              <Button variant="hero" className="w-fit" disabled={f.name.trim().length < 2} onClick={() => void apply({ data: { name: f.name, payoutNote: f.note } }).then(() => { toast.success("Application sent"); return qc.invalidateQueries({ queryKey: ["my-affiliate"] }); }).catch((e) => toast.error(errorMessage(e)))}>Apply</Button>
            </div>
          </SectionCard>
        ) : (
          <>
            <SectionCard title={data.affiliate.name} actions={<StatusBadge value={data.affiliate.status === "approved" ? "active" : data.affiliate.status === "pending" ? "pending" : "inactive"} label={data.affiliate.status} />}>
              {data.affiliate.status === "approved" ? <>
                <p className="text-sm">Commission: {data.affiliate.commission_type === "percent" ? `${data.affiliate.commission_value}% of the amount paid` : formatInr(data.affiliate.commission_value * 100)}{data.affiliate.recurring ? " on every payment" : " on the first payment"}.</p>
                <div className="mt-2 flex gap-2"><Input readOnly aria-label="Your link" value={link} className="text-xs" /><Button size="icon" variant="glass" aria-label="Copy link" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Copied"))}><Copy /></Button></div>
              </> : <p className="text-sm text-muted-foreground">{data.affiliate.status === "pending" ? "We're reviewing your application." : "Your affiliate account isn't active. Contact us for details."}</p>}
            </SectionCard>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Businesses referred" value={data.referrals.length} /><Stat label="Waiting review" value={formatInr(sum("pending"))} />
              <Stat label="Approved, to be paid" value={formatInr(sum("approved"))} /><Stat label="Paid to you" value={formatInr(data.payouts.reduce((a, p) => a + p.amount_paise, 0))} />
            </div>
            {data.payouts.length > 0 && <SectionCard title="Payouts"><ul className="grid gap-1 text-sm">{data.payouts.map((p) => <li key={p.id} className="flex justify-between border-t border-border py-1"><span>{p.paid_on} · {p.method.replace("_", " ")} · {p.reference}</span><span>{formatInr(p.amount_paise)}</span></li>)}</ul></SectionCard>}
          </>
        )}
      </main>
    </div>
  );
}
