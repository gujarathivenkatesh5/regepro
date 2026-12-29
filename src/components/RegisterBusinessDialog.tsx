import { useCallback, useState, type FormEvent } from "react";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { BUSINESS_TYPES, getDefaultServices } from "@/lib/business-types";
import { useServerFn } from "@tanstack/react-start";
import { attachReferral } from "@/lib/growth-owner.functions";
import { clearReferral } from "@/lib/referral-capture";
import { referralFor } from "@/lib/register-business";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { findLocation } from "@/lib/location.functions";
import type { BusinessLocation } from "@/lib/business-location";

/** Self sign-up: a signed-in owner registers their own business on the free trial. */
export function RegisterBusinessDialog({ label = "Register a business", selectedPlan, selectedMonths }: { label?: string; selectedPlan?: string; selectedMonths?: 1 | 12 }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const attach = useServerFn(attachReferral);
  const lookup = useServerFn(findLocation);
  const [place, setPlace] = useState<BusinessLocation | null>(null);
  const searchPlace = useCallback((query: string, signal: AbortSignal) => lookup({ data: { mode: "search", query }, signal }), [lookup]);
  const reversePlace = useCallback((latitude: number, longitude: number) => lookup({ data: { mode: "reverse", latitude, longitude } }), [lookup]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) { toast.error("Enter your business name"); return; }
    if (!type) { toast.error("Choose a business category"); return; }
    setBusy(true);
    try {
      const { data: id, error } = await supabase.rpc("register_business", {
        _name: name.trim(), _city: city.trim(), _phone: phone.trim(), _business_type: type,
      });
      if (error || !id) throw new Error(error?.message ?? "Couldn't register the business");
      const warnings: string[] = [];
      if (place) {
        // Picked location fills the rest of the address once; failure here is surfaced to the owner.
        const loc = await supabase.from("businesses").update({
          country: place.country, state: place.state, district: place.district || null, postal_code: place.postalCode,
          address: place.address, latitude: place.latitude, longitude: place.longitude, ...(place.timezone ? { timezone: place.timezone } : {}),
        }).eq("id", id);
        if (loc.error) {
          console.error("Location details not saved", loc.error.message);
          warnings.push(`Location details could not be saved (${loc.error.message}).`);
        }
      }
      const services = getDefaultServices(type).map((s, i) => ({ business_id: id, name: s.name, emoji: s.emoji, position: i }));
      if (services.length) {
        const sv = await supabase.from("business_services").insert(services);
        if (sv.error) {
          console.error("Default services not added", sv.error.message);
          warnings.push(`Starter services could not be added (${sv.error.message}).`);
        }
      }
      const { data: u } = await supabase.auth.getUser();
      const ref = referralFor(u.user?.user_metadata?.["ref_code"]);
      if (ref) {
        try { const r = await attach({ data: { businessId: id, code: ref } }); if (r.result === "attached") toast.success("Referral applied — your welcome discount shows on the Plan page"); } catch { /* referral is optional */ }
        clearReferral(window.localStorage);
      }
      await qc.invalidateQueries({ queryKey: ["portfolio"] });
      if (warnings.length > 0) {
        toast.warning(`Business submitted for admin approval, with items to complete in Setup: ${warnings.join(" ")}`);
      } else {
        toast.success("Business submitted — waiting for admin approval before going live");
      }
      setOpen(false);
      navigate({
        to: "/manage/$businessId", params: { businessId: id },
        search: selectedPlan && selectedPlan !== "free"
          ? { tab: "plan", plan: selectedPlan, months: selectedMonths ?? 1 }
          : { tab: "setup" },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't register the business");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="hero"><Plus /> {label}</Button>
      </DialogTrigger>
      <DialogContent className="glass max-w-lg">
        <DialogHeader>
          <DialogTitle>Register your business</DialogTitle>
          <DialogDescription>Your business will wait for admin approval before going live. You can finish setting up your details right away.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="rb-name">Business name *</Label>
            <Input id="rb-name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label>Category *</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger aria-label="Category" className="w-full min-w-0 [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2"><SelectValue placeholder="Choose a category" /></SelectTrigger>
              <SelectContent>
                {BUSINESS_TYPES.map((t) => <SelectItem key={t.id} value={t.id}><span className="inline-flex min-w-0 items-center gap-2"><CategoryIcon id={t.id} className="size-4 shrink-0 text-primary" /><span className="truncate">{t.label}</span></span></SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <BusinessLocationSearch search={searchPlace} reverse={reversePlace} onClear={() => setPlace(null)} onSelect={(l) => { setPlace(l); setCity((l.city || l.locality || l.district || l.state).slice(0, 100)); }} />
              <Label htmlFor="rb-city">City / area</Label>
              <Input id="rb-city" maxLength={100} value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rb-phone">Phone</Label>
              <Input id="rb-phone" maxLength={30} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Register business</Button>
          <NeedHelpLine className="text-center" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
