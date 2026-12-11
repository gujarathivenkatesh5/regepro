import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { errorMessage } from "@/lib/db";
import { myAffiliateLeads, submitAffiliateLead } from "@/lib/affiliate-leads.functions";
import { LEAD_STATUS_LABEL, type LEAD_STATUSES } from "@/lib/affiliate-rules";

const empty = { businessName: "", contactName: "", phone: "", email: "", category: "", city: "", state: "", website: "", notes: "", followUpOn: "" };

export function AffiliateLeads() {
  const qc = useQueryClient();
  const load = useServerFn(myAffiliateLeads); const submit = useServerFn(submitAffiliateLead);
  const { data, isLoading, error } = useQuery({ queryKey: ["my-affiliate-leads"], queryFn: () => load() });
  const [f, setF] = useState(empty);
  const m = useMutation({
    mutationFn: () => submit({ data: f }),
    onSuccess: () => { toast.success("Lead submitted"); setF(empty); return qc.invalidateQueries({ queryKey: ["my-affiliate-leads"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <SectionCard title="My leads" description="Tell us about businesses you're talking to. Our team follows up and updates the status here.">
      <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid gap-1.5"><Label htmlFor="ld-b">Business name</Label><Input id="ld-b" required minLength={2} maxLength={150} value={f.businessName} onChange={set("businessName")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-c">Contact person</Label><Input id="ld-c" maxLength={120} value={f.contactName} onChange={set("contactName")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-p">Mobile number</Label><Input id="ld-p" required minLength={6} maxLength={20} inputMode="tel" value={f.phone} onChange={set("phone")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-e">Email (optional)</Label><Input id="ld-e" type="email" maxLength={255} value={f.email} onChange={set("email")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-cat">Business category</Label><Input id="ld-cat" maxLength={100} value={f.category} onChange={set("category")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-w">Website (optional)</Label><Input id="ld-w" maxLength={300} value={f.website} onChange={set("website")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-city">City</Label><Input id="ld-city" maxLength={100} value={f.city} onChange={set("city")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-s">State</Label><Input id="ld-s" maxLength={100} value={f.state} onChange={set("state")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="ld-f">Follow-up date</Label><Input id="ld-f" type="date" value={f.followUpOn} onChange={set("followUpOn")} /></div>
        <div className="grid gap-1.5 md:col-span-3"><Label htmlFor="ld-n">Notes</Label><Textarea id="ld-n" rows={2} maxLength={1000} value={f.notes} onChange={set("notes")} /></div>
        <Button type="submit" variant="hero" className="w-fit" disabled={m.isPending}>{m.isPending && <Loader2 className="animate-spin" />}Submit lead</Button>
      </form>
      {isLoading ? <Loader2 className="mt-3 animate-spin" aria-label="Loading" /> : error ? <p className="mt-3 text-destructive">{errorMessage(error)}</p>
        : data && data.length > 0 ? <ul className="mt-4 grid gap-1 text-sm">{data.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border py-1.5">
            <span className="min-w-0 truncate"><span className="font-medium">{l.business_name}</span>{l.city ? ` · ${l.city}` : ""} · {l.phone}{l.follow_up_on ? ` · follow up ${l.follow_up_on}` : ""}</span>
            <span className="text-muted-foreground">{LEAD_STATUS_LABEL[l.status as (typeof LEAD_STATUSES)[number]] ?? l.status}</span>
          </li>))}</ul>
        : <p className="mt-3 text-sm text-muted-foreground">No leads yet.</p>}
    </SectionCard>
  );
}
