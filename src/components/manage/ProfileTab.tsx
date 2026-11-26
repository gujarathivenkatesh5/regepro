import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { EMAIL_RE } from "@/lib/review-rules";

type Business = Tables<"businesses">;
const FIELDS = [
  ["address", "Address", 300],
  ["city", "City", 100],
  ["state", "State", 100],
  ["country", "Country", 100],
  ["postal_code", "Postal code", 20],
  ["business_email", "Business email (public)", 255],
  ["website", "Website", 300],
] as const;
type Key = "description" | (typeof FIELDS)[number][0];

function pickProfile(b: Business): Record<Key, string> {
  return {
    description: b.description, address: b.address, city: b.city, state: b.state, country: b.country,
    postal_code: b.postal_code, business_email: b.business_email, website: b.website,
  };
}

/** Business profile details. Name, phone, logo, services and the Google link live in "Business setup". */
export function ProfileTab({ business }: { business: Business }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => pickProfile(business));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(pickProfile(business));

  async function save() {
    const v = Object.fromEntries(Object.entries(form).map(([k, x]) => [k, x.trim()])) as Record<Key, string>;
    if (v.business_email && !EMAIL_RE.test(v.business_email)) { toast.error("Enter a valid business email"); return; }
    if (v.website && !/^https?:\/\/\S+\.\S+/i.test(v.website)) { toast.error("Website must start with https://"); return; }
    if (v.postal_code && !/^[A-Za-z0-9 -]{3,12}$/.test(v.postal_code)) { toast.error("Check the postal code"); return; }
    setBusy(true);
    const { error } = await supabase.from("businesses").update(v).eq("id", business.id);
    setBusy(false);
    if (error) { toast.error("Couldn't save. You may not have access to this business."); return; }
    toast.success("Profile saved");
    qc.invalidateQueries({ queryKey: ["manage", business.id] });
  }

  return (
    <div className="glass grid gap-4 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">Business profile</h2>
        <p className="text-sm text-muted-foreground">Name, phone numbers, logo, services and the Google review link are in “Business setup”.</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pf-description">Description</Label>
        <Textarea id="pf-description" rows={3} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(([k, label, max]) => (
          <div key={k} className={`grid gap-1.5 ${k === "address" ? "sm:col-span-2" : ""}`}>
            <Label htmlFor={`pf-${k}`}>{label}</Label>
            <Input id={`pf-${k}`} maxLength={max} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="hero" onClick={save} disabled={busy || !dirty}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        <Button variant="ghost" onClick={() => setForm(pickProfile(business))} disabled={!dirty}><Undo2 /> Cancel</Button>
      </div>
    </div>
  );
}
