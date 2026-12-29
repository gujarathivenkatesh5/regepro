import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { brandQuery } from "@/hooks/use-brand";
import { BrandQrCard, brandQrDesign } from "@/components/brand/BrandQr";
import { BRAND_CTAS, BUILT_IN_QR, brandNumbers, cleanCampaignCode, displayPhone, normaliseIndianMobile, telHref, waHref, type BrandSettings } from "@/lib/brand-contact";
import { publicOrigin } from "@/lib/public-origin";

const DESTS = [
  { value: "whatsapp", label: "WhatsApp chat" }, { value: "call", label: "Phone call" },
  { value: "contact", label: "Enquiry form" }, { value: "register", label: "Sign-up page" }, { value: "vcard", label: "Save contact" },
];

function Card({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="glass rounded-2xl p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Admin: our company's own contact numbers, brand QR codes, campaigns, tracking and enquiries. Never touches customer businesses. */
export function BrandPanel() {
  const qc = useQueryClient();
  const { data: saved, error: brandError, refetch: refetchBrand } = useQuery(brandQuery);
  const [f, setF] = useState<BrandSettings | null>(null);
  useEffect(() => { if (saved && !f) setF(saved); }, [saved, f]);

  const save = useMutation({
    mutationFn: async (v: BrandSettings) => {
      const primary = normaliseIndianMobile(v.primary_phone);
      const secondary = v.secondary_phone.trim() ? normaliseIndianMobile(v.secondary_phone) : "";
      if (!primary) throw new Error("Primary number must be a valid 10-digit Indian mobile number");
      if (v.secondary_phone.trim() && !secondary) throw new Error("Secondary number is not a valid mobile number");
      if (v.website_url.trim() && !/^https:\/\//.test(v.website_url.trim())) throw new Error("Website link must start with https://");
      if (!v.cta_text.includes(primary)) throw new Error(`The support message must include the support number ${primary}`);
      if (v.cta_attribution.trim().length < 5) throw new Error("Footer attribution is too short");
      const { error } = await supabase.from("brand_settings").update({
        brand_name: v.brand_name.trim() || "ReviewGeniePro", primary_phone: primary, primary_enabled: v.primary_enabled,
        secondary_phone: secondary, secondary_enabled: v.secondary_enabled && !!secondary, call_target: v.call_target, whatsapp_target: v.whatsapp_target,
        whatsapp_enabled: v.whatsapp_enabled, whatsapp_message: v.whatsapp_message, brand_email: v.brand_email.trim(), tagline: v.tagline,
        announcement: v.announcement, announcement_enabled: v.announcement_enabled, show_on_customer_pages: v.show_on_customer_pages,
        qr_branding_enabled: v.qr_branding_enabled, website_url: v.website_url.trim(),
        cta_text: v.cta_text.trim(), cta_attribution: v.cta_attribution.trim(), cta_style: v.cta_style, cta_placement: v.cta_placement,
        cta_show_mobile: v.cta_show_mobile, cta_show_desktop: v.cta_show_desktop,
      }).eq("id", 1);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Brand contact updated everywhere"); setF(null); void qc.invalidateQueries({ queryKey: ["brand-settings"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data: campaigns = [] } = useQuery({
    queryKey: ["brand-campaigns"],
    queryFn: async () => { const { data, error } = await supabase.from("brand_campaigns").select("*").order("created_at", { ascending: false }); if (error) throw error; return data; },
  });
  const { data: events = [] } = useQuery({
    queryKey: ["brand-events"],
    queryFn: async () => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data, error } = await supabase.from("brand_events").select("kind, campaign").gte("created_at", since).limit(10000);
      if (error) throw error; return data;
    },
  });
  const { data: enquiries = [] } = useQuery({
    queryKey: ["brand-enquiries"],
    queryFn: async () => { const { data, error } = await supabase.from("brand_enquiries").select("*").order("created_at", { ascending: false }).limit(200); if (error) throw error; return data; },
  });

  const stats = useMemo(() => {
    const by = (k: string) => events.filter((e) => e.kind === k).length;
    const perCampaign = new Map<string, Record<string, number>>();
    for (const e of events) {
      const key = e.campaign || "(website)";
      const row = perCampaign.get(key) ?? {};
      row[e.kind] = (row[e.kind] ?? 0) + 1; perCampaign.set(key, row);
    }
    return { scans: by("qr_scan"), calls: by("call_click"), whatsapp: by("whatsapp_click"), enquiries: by("enquiry"), perCampaign: [...perCampaign.entries()] };
  }, [events]);

  const [nc, setNc] = useState({ label: "", code: "", destination: "whatsapp", cta: BRAND_CTAS[7] as string });
  const addCampaign = useMutation({
    mutationFn: async () => {
      const code = cleanCampaignCode(nc.code || nc.label);
      if (code.length < 2) throw new Error("Give the campaign a name");
      const { error } = await supabase.from("brand_campaigns").insert({ label: nc.label.trim() || code, code, destination: nc.destination, cta: nc.cta });
      if (error) throw new Error(error.code === "23505" ? "That campaign code is already used" : error.message);
    },
    onSuccess: () => { setNc({ label: "", code: "", destination: "whatsapp", cta: BRAND_CTAS[7] }); void qc.invalidateQueries({ queryKey: ["brand-campaigns"] }); toast.success("Campaign QR created"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const origin = publicOrigin();
  const s = saved;
  if (brandError) return <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-sm"><span>Could not load brand settings.</span><Button size="sm" variant="outline" onClick={() => void refetchBrand()}>Retry</Button></div>;
  if (!f || !s) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  const n = brandNumbers(s);
  const signature = `${s.brand_name}\n${s.tagline}\nCall / WhatsApp: ${n.call ? displayPhone(n.call) : ""}\n${origin}`;
  const social = `${s.tagline}!\nMore Google reviews, smarter sales and a happier team — all in one app.\nCall Our Marketing Team: ${n.call ? displayPhone(n.call) : ""}\nWhatsApp: ${n.whatsapp ? waHref(n.whatsapp) : ""}\n${origin}/contact`;
  const copy = (t: string) => {
    void navigator.clipboard.writeText(t).then(
      () => toast.success("Copied"),
      () => toast.error("Could not copy to clipboard"),
    );
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["QR scans", stats.scans], ["Call clicks", stats.calls], ["WhatsApp clicks", stats.whatsapp], ["Enquiries", stats.enquiries]].map(([l, v]) => (
          <div key={l} className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-4">
            <p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">{l} · 30 days</p>
            <p className="font-display text-2xl font-normal tabular-nums text-foreground sm:text-3xl">{v}</p>
          </div>
        ))}
      </div>

      <Card title="Brand contact settings" desc="Our own company numbers. Customer businesses keep their own numbers — this never replaces them.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="b-name">Brand name</Label><Input id="b-name" value={f.brand_name} maxLength={60} onChange={(e) => setF({ ...f, brand_name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="b-email">Brand email</Label><Input id="b-email" type="email" value={f.brand_email} maxLength={120} onChange={(e) => setF({ ...f, brand_email: e.target.value })} /></div>
          <div className="grid gap-1.5">
            <Label htmlFor="b-primary">Primary marketing number</Label>
            <div className="flex items-center gap-3"><Input id="b-primary" inputMode="tel" value={f.primary_phone} onChange={(e) => setF({ ...f, primary_phone: e.target.value })} /><Switch aria-label="Primary number on" checked={f.primary_enabled} onCheckedChange={(v) => setF({ ...f, primary_enabled: v })} /></div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="b-secondary">Secondary number (optional)</Label>
            <div className="flex items-center gap-3"><Input id="b-secondary" inputMode="tel" value={f.secondary_phone} onChange={(e) => setF({ ...f, secondary_phone: e.target.value })} /><Switch aria-label="Secondary number on" checked={f.secondary_enabled} onCheckedChange={(v) => setF({ ...f, secondary_enabled: v })} /></div>
          </div>
          <div className="grid gap-1.5">
            <Label>Call buttons use</Label>
            <Select value={f.call_target} onValueChange={(v) => setF({ ...f, call_target: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="primary">Primary number</SelectItem><SelectItem value="secondary">Secondary number</SelectItem></SelectContent></Select>
          </div>
          <div className="grid gap-1.5">
            <Label>WhatsApp buttons use</Label>
            <div className="flex items-center gap-3">
              <Select value={f.whatsapp_target} onValueChange={(v) => setF({ ...f, whatsapp_target: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="primary">Primary number</SelectItem><SelectItem value="secondary">Secondary number</SelectItem></SelectContent></Select>
              <Switch aria-label="WhatsApp on" checked={f.whatsapp_enabled} onCheckedChange={(v) => setF({ ...f, whatsapp_enabled: v })} />
            </div>
          </div>
          <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="b-wa">WhatsApp first message</Label><Textarea id="b-wa" rows={2} maxLength={300} value={f.whatsapp_message} onChange={(e) => setF({ ...f, whatsapp_message: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="b-tag">Tagline</Label><Input id="b-tag" maxLength={80} value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></div>
          <div className="grid gap-1.5">
            <Label htmlFor="b-ann">Announcement banner</Label>
            <div className="flex items-center gap-3"><Input id="b-ann" maxLength={140} value={f.announcement} onChange={(e) => setF({ ...f, announcement: e.target.value })} /><Switch aria-label="Banner on" checked={f.announcement_enabled} onCheckedChange={(v) => setF({ ...f, announcement_enabled: v })} /></div>
          </div>
          <div className="grid gap-3 rounded-xl border border-border p-4 md:col-span-2">
            <p className="font-medium">Platform support message on customer pages and QR prints</p>
            <p className="text-xs text-muted-foreground">One support message for every customer-facing page (review, QR, card, landing, booking, offer and activation pages). Shown below the business's own phone, WhatsApp and Google link — never instead of them. Not shown on admin screens or sign-in pages. Version {s.cta_version}.</p>
            <label className="flex items-start gap-3 text-sm">
              <Switch checked={f.show_on_customer_pages} onCheckedChange={(v) => setF({ ...f, show_on_customer_pages: v })} aria-label="Show support message on customer pages" />
              <span>Show the support message on customer pages (uses the primary number)</span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <Switch checked={f.qr_branding_enabled} onCheckedChange={(v) => setF({ ...f, qr_branding_enabled: v })} aria-label="Print Powered by line on business QR images" />
              <span>Print "{f.cta_attribution} · Call {normaliseIndianMobile(f.primary_phone) || "number"}" under business QR codes and posters (outside the code, so scanning is unchanged)</span>
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="b-cta">Support message (must include the primary number)</Label><Input id="b-cta" maxLength={200} value={f.cta_text} onChange={(e) => setF({ ...f, cta_text: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="b-attr">Footer attribution</Label><Input id="b-attr" maxLength={100} value={f.cta_attribution} onChange={(e) => setF({ ...f, cta_attribution: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="b-web">Company website (optional, https://)</Label><Input id="b-web" maxLength={200} value={f.website_url} onChange={(e) => setF({ ...f, website_url: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Display style</Label><Select value={f.cta_style} onValueChange={(v) => setF({ ...f, cta_style: v })}><SelectTrigger aria-label="Display style"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="compact">Compact line</SelectItem><SelectItem value="card">Small card</SelectItem></SelectContent></Select></div>
              <div className="grid gap-1.5"><Label>Placement</Label><Select value={f.cta_placement} onValueChange={(v) => setF({ ...f, cta_placement: v })}><SelectTrigger aria-label="Placement"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="footer">Page footer (with divider)</SelectItem><SelectItem value="after_content">Directly after page content</SelectItem></SelectContent></Select></div>
              <label className="flex items-center gap-3 text-sm"><Switch checked={f.cta_show_mobile} onCheckedChange={(v) => setF({ ...f, cta_show_mobile: v })} aria-label="Show on mobile" /> Show on phones</label>
              <label className="flex items-center gap-3 text-sm"><Switch checked={f.cta_show_desktop} onCheckedChange={(v) => setF({ ...f, cta_show_desktop: v })} aria-label="Show on desktop" /> Show on larger screens</label>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="hero" disabled={save.isPending} onClick={() => save.mutate(f)}>{save.isPending && <Loader2 className="animate-spin" />} Save brand contact</Button>
          {n.call && <Button asChild variant="outline"><a href={telHref(n.call)}>Test call link</a></Button>}
          {n.whatsapp && <Button asChild variant="outline"><a href={waHref(n.whatsapp, s.whatsapp_message)} target="_blank" rel="noopener noreferrer">Test WhatsApp link</a></Button>}
        </div>
      </Card>

      <Card title="Official brand QR codes" desc="Each code opens /go/<code>, counts the scan, then opens WhatsApp, a call, the enquiry form or the saved contact.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {origin && BUILT_IN_QR.map((q) => (
            <BrandQrCard key={q.code} title={q.label} fileName={`brand-${q.code}`} design={brandQrDesign(`${origin}/go/${q.code}`, q.cta, s, n.call)} />
          ))}
        </div>
      </Card>

      <Card title="Campaign QR codes" desc="One QR per poster, ad or event — scans and enquiries are counted per campaign.">
        <div className="grid gap-3 md:grid-cols-2 md:items-end xl:grid-cols-[1fr_1fr_1fr_1fr_auto]">
          <div className="grid gap-1.5"><Label htmlFor="c-label">Campaign name</Label><Input id="c-label" placeholder="Seasonal launch campaign" value={nc.label} maxLength={80} onChange={(e) => setNc({ ...nc, label: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="c-code">Short code</Label><Input id="c-code" placeholder={cleanCampaignCode(nc.label) || "seasonal-launch"} value={nc.code} maxLength={40} onChange={(e) => setNc({ ...nc, code: cleanCampaignCode(e.target.value) })} /></div>
          <div className="grid gap-1.5"><Label>Opens</Label><Select value={nc.destination} onValueChange={(v) => setNc({ ...nc, destination: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{DESTS.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-1.5"><Label>Call to action</Label><Select value={nc.cta} onValueChange={(v) => setNc({ ...nc, cta: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{BRAND_CTAS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
          <Button variant="hero" disabled={addCampaign.isPending} onClick={() => addCampaign.mutate()}><Plus /> Create</Button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {origin && campaigns.map((c) => (
            <div key={c.id} className="grid gap-2">
              <BrandQrCard title={`${c.label} · /go/${c.code}`} fileName={`campaign-${c.code}`} design={brandQrDesign(`${origin}/go/${c.code}`, c.cta, s, n.call)} />
              <div className="flex items-center justify-between gap-2 px-1 text-sm">
                <span className="flex items-center gap-2"><Switch aria-label={`${c.label} active`} checked={c.active} onCheckedChange={async (v) => { const { error } = await supabase.from("brand_campaigns").update({ active: v }).eq("id", c.id); if (error) { toast.error(error.message); return; } void qc.invalidateQueries({ queryKey: ["brand-campaigns"] }); }} /> {c.active ? "Active" : "Paused"}</span>
                <Button size="sm" variant="ghost" aria-label={`Delete ${c.label}`} onClick={async () => { if (!confirm(`Delete campaign "${c.label}"? Printed QR codes will stop working.`)) return; const { error } = await supabase.from("brand_campaigns").delete().eq("id", c.id); if (error) { toast.error(error.message); return; } void qc.invalidateQueries({ queryKey: ["brand-campaigns"] }); }}><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>
        {stats.perCampaign.length > 0 && (
          <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[480px] text-sm tabular-nums">
              <thead className="text-left text-muted-foreground"><tr><th className="py-2">Source</th><th>QR scans</th><th>Calls</th><th>WhatsApp</th><th>Enquiries</th></tr></thead>
              <tbody>{stats.perCampaign.map(([k, r]) => (
                <tr key={k} className="border-t border-border"><td className="py-2">{k}</td><td>{r["qr_scan"] ?? 0}</td><td>{r["call_click"] ?? 0}</td><td>{r["whatsapp_click"] ?? 0}</td><td>{r["enquiry"] ?? 0}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Company enquiries" desc="From the Contact page and campaign QR codes.">
        {enquiries.length === 0 ? <p className="text-sm text-muted-foreground">No enquiries yet.</p> : (
          <div className="grid gap-2">
            {enquiries.map((e) => (
              <div key={e.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{e.name}{e.business_name && <span className="text-muted-foreground"> · {e.business_name}</span>} {e.campaign && <Badge variant="outline">{e.campaign}</Badge>}</p>
                  <p className="text-muted-foreground"><a className="text-primary hover:underline" href={`tel:${e.phone.replace(/[^\d+]/g, "")}`}>{e.phone}</a>{e.email && ` · ${e.email}`} · {e.interest}</p>
                  {e.message && <p className="mt-1 whitespace-pre-wrap">{e.message}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()}</p>
                </div>
                <Select value={e.status} onValueChange={async (v) => { const { error } = await supabase.from("brand_enquiries").update({ status: v }).eq("id", e.id); if (error) { toast.error(error.message); return; } void qc.invalidateQueries({ queryKey: ["brand-enquiries"] }); }}>
                  <SelectTrigger className="w-36" aria-label={`Status for ${e.name}`}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="new">New</SelectItem><SelectItem value="contacted">Contacted</SelectItem><SelectItem value="closed">Closed</SelectItem></SelectContent>
                </Select>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Promotional text" desc="Ready-to-use text with the official number for email signatures and social posts.">
        <div className="grid gap-4 md:grid-cols-2">
          {[["Email signature", signature], ["Social media post", social]].map(([t, v]) => (
            <div key={t} className="grid gap-2">
              <Label>{t}</Label>
              <Textarea readOnly rows={6} value={v} />
              <Button size="sm" variant="outline" className="justify-self-start" onClick={() => copy(v!)}><Copy /> Copy</Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
