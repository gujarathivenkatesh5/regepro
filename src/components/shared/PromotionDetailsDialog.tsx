import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import type { PromotionSettings } from "@/lib/promotion-configuration";
import { savePromotionSettings, getPromotionHistory } from "@/lib/promotion-management.functions";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/crm-rules";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NO_VALUE_TYPES: readonly PromotionSettings["discountType"][] = ["free_service", "bogo"];

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PromotionDetailsDialog({ offer, canEdit, currency = "INR", onClose }: { offer: Tables<"promotion_offers">; canEdit: boolean; currency?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const saveFn = useServerFn(savePromotionSettings);
  const historyFn = useServerFn(getPromotionHistory);
  const [tab, setTab] = useState<"settings" | "history">("settings");
  const [draft, setDraft] = useState<PromotionSettings>({ title: offer.title, description: offer.description, campaignName: offer.campaign_name, discountType: offer.discount_type as PromotionSettings["discountType"], discountValue: offer.discount_value, minPurchasePaise: offer.min_purchase_paise, maxDiscountPaise: offer.max_discount_paise, maxUses: offer.max_uses, perCustomerLimit: offer.per_customer_limit, visibility: offer.visibility as PromotionSettings["visibility"], assignedCustomer: offer.assigned_customer, terms: offer.terms, startsAt: offer.starts_at, expiresAt: offer.expires_at });
  const history = useQuery({ queryKey: ["promotion-history", offer.id], queryFn: () => historyFn({ data: { offerId: offer.id } }), enabled: tab === "history" });
  const save = useMutation({
    mutationFn: () => saveFn({ data: { offerId: offer.id, settings: draft } }),
    onSuccess: () => {
      toast.success("Voucher settings saved");
      void qc.invalidateQueries({ queryKey: ["admin-promotions"] });
      void qc.invalidateQueries({ queryKey: ["biz-promotions"] });
      void qc.invalidateQueries({ queryKey: ["promotion-history", offer.id] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save settings"),
  });
  function field(key: "title" | "description" | "campaignName" | "assignedCustomer" | "terms", label: string, multiline = false) { return <div><Label htmlFor={`promotion-${key}`}>{label}</Label>{multiline ? <Textarea id={`promotion-${key}`} disabled={!canEdit} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /> : <Input id={`promotion-${key}`} disabled={!canEdit} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />}</div>; }
  function number(key: "discountValue" | "minPurchasePaise" | "maxDiscountPaise" | "maxUses" | "perCustomerLimit", label: string, money = false, disabled = false) {
    const value = draft[key];
    return (
      <div>
        <Label htmlFor={`promotion-${key}`}>{label}</Label>
        <Input
          id={`promotion-${key}`}
          type="number"
          min={key === "perCustomerLimit" || key === "maxUses" ? 1 : 0}
          step={money ? "0.01" : "1"}
          disabled={!canEdit || disabled}
          value={value === null ? "" : money ? value / 100 : value}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              if (key === "maxUses" || key === "maxDiscountPaise") setDraft({ ...draft, [key]: null });
              else if (key === "perCustomerLimit") setDraft({ ...draft, [key]: 1 });
              else setDraft({ ...draft, [key]: 0 });
              return;
            }
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return;
            setDraft({ ...draft, [key]: Math.max(key === "perCustomerLimit" || key === "maxUses" ? 1 : 0, Math.round(parsed * (money ? 100 : 1))) });
          }}
        />
      </div>
    );
  }
  const noValue = NO_VALUE_TYPES.includes(draft.discountType);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{offer.title} · {offer.code}</DialogTitle></DialogHeader>
        <div className="flex gap-2">
          <Button variant={tab === "settings" ? "default" : "outline"} onClick={() => setTab("settings")}>Settings</Button>
          <Button variant={tab === "history" ? "default" : "outline"} onClick={() => setTab("history")}>History</Button>
        </div>
        {tab === "history" ? (
          history.error ? <p role="alert" className="text-sm text-destructive">{history.error instanceof Error ? history.error.message : "History could not be loaded."}</p>
          : history.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : (
            <div className="space-y-4 text-sm">
              <p className="rounded-lg border border-border bg-muted/30 p-3 font-medium">
                {history.data?.events.filter((e) => e.event === "shared").length ?? 0} shares · {history.data?.events.filter((e) => e.event === "viewed").length ?? 0} views · {history.data?.claims.length ?? 0} claims · {history.data?.redemptions.filter((r) => r.status === "applied").length ?? 0} redemptions
              </p>
              <div className="space-y-1">
                <h4 className="font-semibold">Redemptions ({history.data?.redemptions.length ?? 0})</h4>
                {(history.data?.redemptions.length ?? 0) === 0 ? <p className="text-xs text-muted-foreground">No redemptions yet.</p> : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {history.data!.redemptions.slice(0, 50).map((r, i) => (
                      <li key={`${r.created_at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span>{r.reference} · {formatMoney(r.discount_paise / 100, currency)} off · <span className="capitalize">{r.status}</span>{r.reverse_reason ? ` (${r.reverse_reason})` : ""}</span>
                        <span className="text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-1">
                <h4 className="font-semibold">Claims ({history.data?.claims.length ?? 0})</h4>
                {(history.data?.claims.length ?? 0) === 0 ? <p className="text-xs text-muted-foreground">No claims yet.</p> : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {history.data!.claims.slice(0, 50).map((c, i) => (
                      <li key={`${c.claimed_at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span>{c.claimant_name || "Customer"} · <span className="capitalize">{c.status}</span></span>
                        <span className="text-muted-foreground">{new Date(c.claimed_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-1">
                <h4 className="font-semibold">Audit trail ({history.data?.changes.length ?? 0})</h4>
                {(history.data?.changes.length ?? 0) === 0 ? <p className="text-xs text-muted-foreground">No changes recorded yet.</p> : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {history.data!.changes.slice(0, 50).map((ch, i) => (
                      <li key={`${ch.created_at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="font-mono">{ch.action}</span>
                        <span className="text-muted-foreground">{new Date(ch.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )
        ) : (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            {field("title", "Voucher name")}
            {field("campaignName", "Campaign")}
            {number("discountValue", noValue ? "Discount value (automatic)" : draft.discountType === "percent" ? "Percentage" : `Discount (${currency})`, draft.discountType !== "percent", noValue)}
            {number("minPurchasePaise", `Minimum purchase (${currency})`, true)}
            {number("maxDiscountPaise", `Maximum discount (${currency}), blank for none`, true)}
            {number("maxUses", "Usage quantity, blank for unlimited")}
            {number("perCustomerLimit", "Per-customer limit")}
            <div>
              <Label>Visibility</Label>
              <Select disabled={!canEdit} value={draft.visibility} onValueChange={(v) => setDraft({ ...draft, visibility: v as PromotionSettings["visibility"] })}>
                <SelectTrigger aria-label="Voucher visibility"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">Public</SelectItem>
                  <SelectItem value="private">Private</SelectItem>
                  <SelectItem value="invite_only">Customer-specific</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {field("assignedCustomer", "Assigned customer email / phone")}
            {(["startsAt", "expiresAt"] as const).map((k) => (
              <div key={k}>
                <Label>{k === "startsAt" ? "Start date" : "Expiry date"}</Label>
                <Input type="datetime-local" disabled={!canEdit} value={toLocalDateTimeInput(draft[k])} onChange={(e) => setDraft({ ...draft, [k]: e.target.value ? new Date(e.target.value).toISOString() : null })} />
              </div>
            ))}
            {field("description", "Description", true)}
            {field("terms", "Terms and conditions", true)}
            {canEdit && <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Button>}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}