import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ImagePlus, Loader2, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Tables } from "@/integrations/supabase/types";
import { BUSINESS_TYPES, GENDERS, getBusinessType } from "@/lib/business-types";
import { generateBusinessConfig, saveBusinessSetup } from "@/lib/owner.functions";
import { cleanServiceEmoji, DEFAULT_SERVICE_EMOJI } from "@/lib/service-emoji";
import { CategoryIcon, ServiceIcon } from "@/components/icons/CategoryIcon";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { IndustryPicker, type Classification } from "@/components/manage/IndustryPicker";
import { AiOnboardingStep, useAiOnboarding } from "@/components/manage/AiOnboardingStep";
import { CustomLinksEditor } from "@/components/manage/CustomLinksEditor";
import { supabase } from "@/integrations/supabase/client";
import { validateCustomLinks, type CustomLinkRow } from "@/lib/custom-links";
import { cleanPhone } from "@/lib/public-review-links";
import { parseWhatsAppNumber, whatsappFieldValue } from "@/lib/whatsapp";
import { PublicReviewPageSettings } from "@/components/manage/PublicReviewPageSettings";
import { BusinessThemeSettings } from "@/components/theme/BusinessThemeSettings";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { findLocation } from "@/lib/location.functions";
import { shortPlace } from "@/lib/business-location";
import { LocationsTab } from "@/components/manage/LocationsTab";

type Business = Tables<"businesses">;
type Team = { name: string; gender: string; role: string };
type Service = {
  emoji: string;
  name: string;
  description: string;
  service_type: string;
  service_category: string;
  sub_services: string[];
};

const SOCIAL_FIELDS = [
  ["facebook", "Facebook page"],
  ["instagram", "Instagram"],
  ["youtube", "YouTube"],
  ["twitter", "X / Twitter"],
  ["linkedin", "LinkedIn"],
  ["maps_direction_link", "Google Maps listing link"],
] as const;

function Section({ title, children, badge }: { title: string; children: ReactNode; badge?: boolean }) {
  return (
    <section className="glass rounded-2xl p-5">
      <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold">
        {title}
        {badge && <Badge variant="secondary"><Sparkles className="mr-1 size-3" />AI filled</Badge>}
      </h3>
      {children}
    </section>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label className="grid gap-1.5">
        <span>{label}</span>
        {children}
      </Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

async function resizeImage(file: File, max = 384): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

const isHttpUrl = (v: string) => !v || /^https?:\/\/\S+$/i.test(v);

export function SetupTab({
  business,
  team: initialTeam,
  services: initialServices,
}: {
  business: Business;
  team: Team[];
  services: Service[];
}) {
  const qc = useQueryClient();
  const aiGenerate = useServerFn(generateBusinessConfig);
  const saveSetup = useServerFn(saveBusinessSetup);
  const lookup = useServerFn(findLocation);
  const searchPlace = useCallback((query: string, signal: AbortSignal) => lookup({ data: { mode: "search", query }, signal }), [lookup]);
  const reversePlace = useCallback((latitude: number, longitude: number) => lookup({ data: { mode: "reverse", latitude, longitude } }), [lookup]);
  const [b, setB] = useState<Business>(() => ({ ...business, whatsapp: whatsappFieldValue(business.whatsapp) }));
  const [team, setTeam] = useState<Team[]>(initialTeam);
  const [services, setServices] = useState<Service[]>(initialServices);
  const [description, setDescription] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newMember, setNewMember] = useState<Team>({ name: "", gender: "", role: "" });
  const [newService, setNewService] = useState({ emoji: DEFAULT_SERVICE_EMOJI, name: "", description: "", service_type: "repeat", service_category: "General", subs: "" });
  const fileRef = useRef<HTMLInputElement>(null);
  const onboarding = useAiOnboarding(business.id, !business.setup_completed);
  const [customLinks, setCustomLinks] = useState<CustomLinkRow[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);

  // Primary phone starts from the owner's registered mobile when the business has none saved yet.
  useEffect(() => {
    if (business.phone?.trim()) return;
    let live = true;
    void supabase.from("owner_accounts").select("mobile").eq("business_id", business.id).limit(1).maybeSingle().then(({ data }) => {
      const mobile = data?.mobile?.trim();
      if (live && mobile && cleanPhone(mobile)) setB((x) => (x.phone.trim() ? x : { ...x, phone: mobile }));
    });
    return () => { live = false; };
  }, [business.id, business.phone]);

  const customLinksQuery = useQuery({
    queryKey: ["business-custom-links", business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("business_custom_links")
        .select("id, business_id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab")
        .eq("business_id", business.id)
        .order("display_order")
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as CustomLinkRow[];
    },
  });

  useEffect(() => {
    if (customLinksQuery.data && !linksLoaded) {
      setCustomLinks(customLinksQuery.data);
      setLinksLoaded(true);
    }
  }, [customLinksQuery.data, linksLoaded]);

  useEffect(() => setB({ ...business, whatsapp: whatsappFieldValue(business.whatsapp) }), [business]);

  const set = <K extends keyof Business>(k: K, v: Business[K]) => setB((x) => ({ ...x, [k]: v }));
  const typeInfo = getBusinessType(b.business_type);

  async function runAi() {
    if (description.trim().length < 50) { toast.error("Please describe your business in at least 50 characters"); return; }
    if (
      (team.length > 0 || services.length > 0) &&
      !window.confirm("The AI draft will replace the team and services shown below (nothing is saved until you press Save setup). Continue?")
    ) return;
    setAiBusy(true);
    try {
      const c = await aiGenerate({ data: { businessId: b.id, description } });
      setB((x) => ({
        ...x,
        name: c.businessName || x.name,
        location: c.location || x.location,
        business_type: c.businessType,
        custom_business_type_name: c.customBusinessType,
        is_gender_specific: c.isGenderSpecificBusiness,
        owner_name: c.owner.name || x.owner_name,
        owner_gender: c.owner.gender || x.owner_gender,
        phone: c.phone || x.phone,
      }));
      setTeam(c.team.filter((t) => t.name.trim()).map((t) => ({ name: t.name.trim(), gender: t.gender, role: t.role })));
      setServices(
        c.services
          .filter((s) => s.name.trim())
          .map((s) => ({
            emoji: cleanServiceEmoji(s.emoji),
            name: s.name.trim(),
            description: s.description,
            service_type: s.serviceType === "one-time" ? "one-time" : "repeat",
            service_category: ["Veg", "Non-Veg"].includes(s.serviceCategory) ? s.serviceCategory : "General",
            sub_services: s.subServices.map((x) => x.trim()).filter(Boolean),
          })),
      );
      setAiFilled(true);
      toast.success("Draft ready — review it below, then save.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI setup failed");
    } finally {
      setAiBusy(false);
    }
  }

  function addMember() {
    if (!newMember.name.trim() || !newMember.gender || !newMember.role.trim()) { toast.error("Enter name, gender and role"); return; }
    if (team.some((t) => t.name.toLowerCase() === newMember.name.trim().toLowerCase())) { toast.error("That name is already on the team"); return; }
    setTeam([...team, { ...newMember, name: newMember.name.trim() }]);
    setNewMember({ name: "", gender: "", role: "" });
  }

  function addService() {
    if (!newService.name.trim() || !newService.description.trim()) { toast.error("Enter a service name and description"); return; }
    if (services.some((s) => s.name.toLowerCase() === newService.name.trim().toLowerCase())) { toast.error("That service already exists"); return; }
    setServices([
      ...services,
      {
        emoji: cleanServiceEmoji(newService.emoji),
        name: newService.name.trim(),
        description: newService.description.trim(),
        service_type: newService.service_type,
        service_category: newService.service_category,
        sub_services: newService.subs.split(",").map((x) => x.trim()).filter(Boolean),
      },
    ]);
    setNewService({ emoji: DEFAULT_SERVICE_EMOJI, name: "", description: "", service_type: "repeat", service_category: "General", subs: "" });
  }

  async function save() {
    if (!b.name.trim() || !b.location.trim() || !b.owner_name.trim() || !b.owner_gender) {
      { toast.error("Business name, location, owner name and owner gender are required"); return; }
    }
    if (b.business_type === "custom" && !b.custom_business_type_name.trim()) { toast.error("Enter your custom business type"); return; }
    if (b.manual_review_url.trim() && !/^https:\/\/\S+$/i.test(b.manual_review_url.trim())) {
      toast.error("Google review link must start with https://");
      return;
    }
    for (const [k, label] of SOCIAL_FIELDS) {
      if (!isHttpUrl(String(b[k]).trim())) { toast.error(`${label} must start with http:// or https://`); return; }
    }
    for (const [value, label] of [[b.phone, "Primary business phone"], [b.phone2, "Phone 2"], [b.phone3, "Phone 3"]] as const) {
      if (value.trim() && !cleanPhone(value)) { toast.error(`${label} must be a valid number (8–15 digits, + and country code allowed)`); return; }
    }
    const wa = parseWhatsAppNumber(b.whatsapp);
    if (!wa.ok) { toast.error(`${wa.error}${/^https?:|whatsapp\.com|wa\.me/i.test(b.whatsapp.trim()) ? " WhatsApp group or channel links can be added under Custom links." : ""}`); return; }
    const checkedLinks = validateCustomLinks(customLinks);
    if (!checkedLinks.ok) { toast.error(checkedLinks.error); return; }
    setSaving(true);
    try {
      await saveSetup({ data: {
        businessId: b.id,
        business: {
          name: b.name.trim(),
          location: b.location.trim(),
          business_type: b.business_type,
          custom_business_type_name: b.custom_business_type_name.trim(),
          industry_category: b.industry_category ?? "",
          industry_subcategory: b.industry_subcategory ?? "",
          industry_item: b.industry_item ?? "",
          custom_subcategory: b.custom_subcategory.trim(),
          business_models: b.business_models,
          operating_structures: b.operating_structures,
          google_place_id: b.google_place_id.trim(),
          manual_review_url: b.manual_review_url.trim(),
          owner_name: b.owner_name.trim(),
          owner_gender: b.owner_gender,
          is_gender_specific: b.is_gender_specific,
          logo_url: b.logo_url,
          phone: b.phone.trim(),
          phone2: b.phone2.trim(),
          phone3: b.phone3.trim(),
          facebook: b.facebook.trim(),
          instagram: b.instagram.trim(),
          youtube: b.youtube.trim(),
          twitter: b.twitter.trim(),
          whatsapp: wa.value,
          linkedin: b.linkedin.trim(),
          maps_direction_link: b.maps_direction_link.trim(),
        },
        team: team.map((member) => ({ ...member, name: member.name.trim() })),
        services: services.map((service) => ({
          ...service,
          emoji: cleanServiceEmoji(service.emoji),
          name: service.name.trim(),
          service_type: service.service_type === "one-time" ? "one-time" : "repeat",
          service_category: service.service_category === "Veg" || service.service_category === "Non-Veg" ? service.service_category : "General",
        })),
      } });
      if (linksLoaded || customLinks.length > 0) {
        const { error: delErr } = await supabase.from("business_custom_links").delete().eq("business_id", b.id);
        if (delErr) throw new Error(`Couldn't update custom links: ${delErr.message}`);
        if (checkedLinks.cleaned.length > 0) {
          const rows = checkedLinks.cleaned.map((l, idx) => ({
            business_id: b.id,
            title: l.title,
            url: l.url,
            link_type: l.link_type,
            custom_type: l.custom_type,
            icon: l.icon,
            display_order: idx,
            is_public: l.is_public,
            is_active: l.is_active,
            open_in_new_tab: l.open_in_new_tab,
          }));
          const { error: insErr } = await supabase.from("business_custom_links").insert(rows);
          if (insErr) throw new Error(`Couldn't save custom links: ${insErr.message}`);
        }
        setCustomLinks(checkedLinks.cleaned);
        await qc.invalidateQueries({ queryKey: ["business-custom-links", b.id] });
      }
      setAiFilled(false);
      await qc.invalidateQueries({ queryKey: ["manage", b.id] });
      void qc.invalidateQueries({ queryKey: ["locations", b.id] });
      void qc.invalidateQueries({ queryKey: ["review-qr-panel", b.id] });
      toast.success(business.setup_completed ? "Setup saved" : "Setup saved. Your QR codes are ready under “Locations & service areas”.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  if (!business.setup_completed && onboarding.isLoading) return <Loader2 className="animate-spin" />;
  if (!business.setup_completed && onboarding.data && onboarding.data.status === "not_started" && onboarding.data.step !== "off") {
    return <AiOnboardingStep businessId={business.id} state={onboarding.data} />;
  }
  const classification: Classification = { industry_category: b.industry_category, industry_subcategory: b.industry_subcategory, industry_item: b.industry_item, custom_subcategory: b.custom_subcategory, business_models: b.business_models, operating_structures: b.operating_structures };

  return (
    <div className="space-y-5 pb-24">
      {!business.setup_completed && <p className="text-xs font-semibold uppercase tracking-wider text-primary">Step 2 of 2 · Business setup</p>}
      <Section title="AI business assistant">
        <p className="mb-3 text-sm text-muted-foreground">
          Describe your business in your own words — what you sell, your team, your speciality. The AI drafts your services and team; you check and save.
        </p>
        <Textarea
          rows={4}
          maxLength={5000}
          placeholder="e.g. We are a family restaurant in Wanaparthy run by Ravi. Our chef Suresh makes the best chicken and mutton biryani, we also serve veg thali, paneer starters and filter coffee. Lakshmi manages the hall for birthday parties…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{description.trim().length}/50 characters minimum</span>
          <div className="flex flex-wrap gap-2">
          <VoiceInput onText={(t) => setDescription((d) => (d ? `${d} ${t}` : t))} />
          <Button variant="hero" onClick={runAi} disabled={aiBusy}>
            {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} {aiBusy ? "Drafting…" : "Draft my setup"}
          </Button>
          </div>
        </div>
      </Section>

      <Section title="Business information" badge={aiFilled}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><BusinessLocationSearch search={searchPlace} reverse={reversePlace} onSelect={(l) => set("location", shortPlace(l))} /><p className="mt-1 text-xs text-muted-foreground">Fills “Location” below. Full address, map pin and time zone are in Business profile.</p></div>
          <Field label="Business name *"><Input value={b.name} maxLength={120} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Location *"><Input value={b.location} maxLength={120} onChange={(e) => set("location", e.target.value)} /></Field>
          <Field label="Owner name *"><Input value={b.owner_name} maxLength={100} onChange={(e) => set("owner_name", e.target.value)} /></Field>
          <Field label="Owner gender *">
            <Select value={b.owner_gender || ""} onValueChange={(v) => set("owner_gender", v)}>
              <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{GENDERS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <div className="sm:col-span-2 rounded-xl border border-border p-4">
            <IndustryPicker value={classification} onChange={(patch) => setB((x) => ({ ...x, ...patch }))}
              onBaseType={(type, customName) => setB((x) => ({ ...x, business_type: type, ...(type === "custom" && customName && !x.custom_business_type_name.trim() ? { custom_business_type_name: customName } : {}) }))} />
          </div>
          <Field label="Tools & suggestions based on *">
            <Select value={b.business_type} onValueChange={(v) => set("business_type", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{BUSINESS_TYPES.map((t) => <SelectItem key={t.id} value={t.id}><CategoryIcon id={t.id} className="size-4 text-primary" /> {t.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {b.business_type === "custom" && (
            <Field label="Custom business type *"><Input value={b.custom_business_type_name} maxLength={80} onChange={(e) => set("custom_business_type_name", e.target.value)} /></Field>
          )}
          <Field label="Google Place ID" hint="Customers are sent to your Google review page using this ID.">
            <div className="space-y-1.5">
              <Input value={b.google_place_id} maxLength={200} placeholder="ChIJ…" onChange={(e) => set("google_place_id", e.target.value)} />
              <SmartConfigHelper provider="google_places" />
            </div>
          </Field>
          <Field label="Google review link (if no Place ID)" hint="Optional. Paste your 'Ask for reviews' link from Google Business Profile (starts with https://).">
            <div className="space-y-1.5">
              <Input value={b.manual_review_url} maxLength={500} placeholder="https://g.page/r/…/review" onChange={(e) => set("manual_review_url", e.target.value)} />
              <SmartConfigHelper provider="google_gbp" />
            </div>
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
            <div>
              <Label>Different services for men and women?</Label>
              <p className="text-xs text-muted-foreground">Customers can choose Men's / Women's / Show all to filter services (optional for them).</p>
            </div>
            <Switch checked={b.is_gender_specific} onCheckedChange={(v) => set("is_gender_specific", v)} />
          </div>
        </div>
      </Section>

      <Section title="Logo">
        <div className="flex flex-wrap items-center gap-4">
          {b.logo_url ? (
            <img src={b.logo_url} alt="Logo preview" className="size-20 rounded-2xl border border-border object-cover" />
          ) : (
            <div className="grid size-20 place-items-center rounded-2xl bg-secondary text-3xl"><CategoryIcon id={typeInfo.id} className="size-9 text-primary" /></div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/svg+xml,image/webp"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 5 * 1024 * 1024) { toast.error("Logo must be under 5 MB"); return; }
              try {
                set("logo_url", await resizeImage(f));
              } catch {
                toast.error("Couldn't read that image");
              }
            }}
          />
          <Button variant="glass" onClick={() => fileRef.current?.click()}><ImagePlus /> Upload logo</Button>
          {b.logo_url && <Button variant="ghost" onClick={() => set("logo_url", "")}><X /> Remove</Button>}
        </div>
        <div className="mt-4">
          <Field label="…or paste a logo link" hint="Square images look best.">
            <Input
              placeholder="https://…"
              value={b.logo_url.startsWith("data:") ? "" : b.logo_url}
              onChange={(e) => set("logo_url", e.target.value.trim())}
            />
          </Field>
        </div>
      </Section>

      <Section title={`Team (${team.length})`} badge={aiFilled}>
        <div className="space-y-2">
          {team.map((m, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_9rem_10rem_auto]">
              <Input value={m.name} aria-label="Name" onChange={(e) => setTeam(team.map((t, j) => (j === i ? { ...t, name: e.target.value } : t)))} />
              <Select value={m.gender || ""} onValueChange={(v) => setTeam(team.map((t, j) => (j === i ? { ...t, gender: v } : t)))}>
                <SelectTrigger className="hidden sm:flex"><SelectValue placeholder="Gender" /></SelectTrigger>
                <SelectContent>{GENDERS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
              </Select>
              <Input className="hidden sm:block" list="team-role-options" maxLength={60} value={m.role} aria-label="Role" onChange={(e) => setTeam(team.map((t, j) => (j === i ? { ...t, role: e.target.value } : t)))} />
              <Button variant="ghost" size="icon" aria-label="Remove member" onClick={() => setTeam(team.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[1fr_9rem_10rem_auto]">
          <Input placeholder="Name" value={newMember.name} maxLength={100} onChange={(e) => setNewMember({ ...newMember, name: e.target.value })} />
          <Select value={newMember.gender || ""} onValueChange={(v) => setNewMember({ ...newMember, gender: v })}>
            <SelectTrigger><SelectValue placeholder="Gender" /></SelectTrigger>
            <SelectContent>{GENDERS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
          </Select>
          {/* Suggested jobs for this business type; any other job can be typed (e.g. Chef, Waiter, Editor). */}
          <Input placeholder={`Role, e.g. ${typeInfo.roles[0] ?? "Manager"}`} list="team-role-options" maxLength={60} value={newMember.role} aria-label="Role" onChange={(e) => setNewMember({ ...newMember, role: e.target.value })} />
          <datalist id="team-role-options">{typeInfo.roles.map((r) => <option key={r} value={r} />)}</datalist>
          <Button variant="glass" onClick={addMember}><Plus /> Add</Button>
        </div>
      </Section>

      <Section title={`Services (${services.length})`} badge={aiFilled}>
        <div className="space-y-3">
          {services.map((s, i) => {
            const upd = (patch: Partial<Service>) => setServices(services.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[4rem_1fr_1.4fr_8rem_8rem_auto]">
                <span className="grid h-9 place-items-center rounded-md border border-border bg-secondary/40 text-primary" title="Icon chosen from the service name"><ServiceIcon name={s.name} className="size-5" /></span>
                <Input value={s.name} aria-label="Service name" onChange={(e) => upd({ name: e.target.value })} />
                <Input value={s.description} aria-label="Description" onChange={(e) => upd({ description: e.target.value })} />
                <Select value={s.service_type} onValueChange={(v) => upd({ service_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="repeat">Repeat</SelectItem><SelectItem value="one-time">One-time</SelectItem></SelectContent>
                </Select>
                <Select value={s.service_category} onValueChange={(v) => upd({ service_category: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{["General", "Veg", "Non-Veg"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
                <Button variant="ghost" size="icon" aria-label="Remove service" onClick={() => setServices(services.filter((_, j) => j !== i))}><Trash2 /></Button>
                <Input
                  className="sm:col-span-6"
                  placeholder="Items / sub-services, comma separated"
                  defaultValue={s.sub_services.join(", ")}
                  onBlur={(e) => upd({ sub_services: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })}
                />
                {s.sub_services.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 sm:col-span-6" aria-label="Items with their icons">
                    {s.sub_services.map((x) => (
                      <span key={x} className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/40 px-2 py-0.5 text-xs">
                        <ServiceIcon name={x} className="size-3.5 text-primary" />{x}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[4rem_1fr_1.4fr_8rem_8rem]">
          <span className="grid h-9 place-items-center rounded-md border border-border bg-secondary/40 text-primary" title="Icon chosen from the service name"><ServiceIcon name={newService.name} className="size-5" /></span>
          <Input placeholder="Service name" maxLength={120} value={newService.name} onChange={(e) => setNewService({ ...newService, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addService()} />
          <Input placeholder="Short description" value={newService.description} onChange={(e) => setNewService({ ...newService, description: e.target.value })} />
          <Select value={newService.service_type} onValueChange={(v) => setNewService({ ...newService, service_type: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="repeat">Repeat</SelectItem><SelectItem value="one-time">One-time</SelectItem></SelectContent>
          </Select>
          <Select value={newService.service_category} onValueChange={(v) => setNewService({ ...newService, service_category: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{["General", "Veg", "Non-Veg"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
          <Input className="sm:col-span-4" placeholder="Items / sub-services, comma separated" value={newService.subs} onChange={(e) => setNewService({ ...newService, subs: e.target.value })} />
          <Button variant="glass" onClick={addService}><Plus /> Add service</Button>
        </div>
      </Section>

      <Section title="Contact & social">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Primary business phone" hint="Shown on your review page with Copy and Call. Add +country code for numbers outside India."><Input type="tel" maxLength={20} value={b.phone} placeholder="+91 98765 43210" onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="Phone 2"><Input type="tel" maxLength={20} value={b.phone2} onChange={(e) => set("phone2", e.target.value)} /></Field>
          <Field label="Phone 3"><Input type="tel" maxLength={20} value={b.phone3} onChange={(e) => set("phone3", e.target.value)} /></Field>
          <Field label="WhatsApp number" hint="Phone number only, not a link. 10-digit Indian numbers get +91 automatically; add + and country code for other countries.">
            <Input type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={b.whatsapp} placeholder="+91 98765 43210" aria-invalid={!parseWhatsAppNumber(b.whatsapp).ok} onChange={(e) => set("whatsapp", e.target.value)} />
            {!parseWhatsAppNumber(b.whatsapp).ok && <p className="mt-1 text-xs text-destructive">Enter a valid WhatsApp phone number, not a URL.</p>}
          </Field>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {SOCIAL_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              <Input placeholder="https://…" value={String(b[k])} onChange={(e) => set(k, e.target.value)} />
            </Field>
          ))}
        </div>
        <CustomLinksEditor links={customLinks} onChange={setCustomLinks} />
      </Section>

      <Section title="Public review page">
        <PublicReviewPageSettings
          businessId={b.id}
          enabled={business.suggest_edit_enabled ?? false}
          listingLink={business.maps_direction_link ?? ""}
          placeId={business.google_place_id ?? ""}
          phones={[business.phone ?? "", business.phone2 ?? "", business.phone3 ?? ""]}
        />
      </Section>

      <Section title="Locations & service areas">
        <p className="mb-3 text-sm text-muted-foreground">Add every place you work from and every area you serve. This is optional: an online or single-place business can skip it. Locations save as you add them, and you can change them later in “Locations & Service Areas”.</p>
        <LocationsTab businessId={b.id} embedded />
      </Section>

      <Section title="Customer page theme">
        <BusinessThemeSettings businessId={b.id} />
      </Section>

      <Section title="Danger zone">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setTeam([])}>Clear team</Button>
          <Button variant="outline" onClick={() => setServices([])}>Clear services</Button>
          <Button variant="outline" onClick={() => setB((x) => ({ ...x, facebook: "", instagram: "", youtube: "", twitter: "", whatsapp: "", linkedin: "", maps_direction_link: "", phone: "", phone2: "", phone3: "" }))}>
            Clear contact & social
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Changes apply when you press Save.</p>
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-2 px-4 py-3">
          <Button variant="hero" size="lg" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save setup
          </Button>
        </div>
      </div>
    </div>
  );
}
