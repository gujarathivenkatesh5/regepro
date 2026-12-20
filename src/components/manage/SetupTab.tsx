import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Palette,
  Phone,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { MediaUploader } from "@/components/media/MediaUploader";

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

function Section({
  id,
  title,
  description,
  icon: Icon,
  children,
  badge,
  right,
  danger,
}: {
  id?: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children: ReactNode;
  badge?: boolean;
  right?: ReactNode;
  danger?: boolean;
}) {
  return (
    <section
      id={id}
      className={`glass scroll-mt-32 rounded-2xl p-5 sm:p-6 ${danger ? "border-destructive/30" : ""}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex min-w-0 items-start gap-3">
          {Icon && (
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-xl ${
                danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold leading-tight sm:text-lg">
              {title}
              {badge && (
                <Badge variant="secondary" className="font-normal">
                  <Sparkles className="mr-1 size-3" />
                  AI filled
                </Badge>
              )}
            </h3>
            {description && (
              <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{description}</p>
            )}
          </div>
        </div>
        {right && <div className="shrink-0">{right}</div>}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  children,
  hint,
  className = "",
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={`grid gap-1.5 ${className}`}>
      <span className="text-sm font-medium leading-none">{label}</span>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const SETUP_NAV = [
  { id: "setup-ai", label: "AI Assistant" },
  { id: "setup-info", label: "Business Info" },
  { id: "setup-logo", label: "Logo" },
  { id: "setup-team", label: "Team" },
  { id: "setup-services", label: "Services" },
  { id: "setup-contact", label: "Contact & Social" },
  { id: "setup-review", label: "Review Page" },
  { id: "setup-locations", label: "Locations" },
  { id: "setup-theme", label: "Theme" },
  { id: "setup-danger", label: "Danger Zone" },
] as const;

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
  const searchPlace = useCallback(
    (query: string, signal: AbortSignal) => lookup({ data: { mode: "search", query }, signal }),
    [lookup],
  );
  const reversePlace = useCallback(
    (latitude: number, longitude: number) =>
      lookup({ data: { mode: "reverse", latitude, longitude } }),
    [lookup],
  );
  const [b, setB] = useState<Business>(() => ({
    ...business,
    whatsapp: whatsappFieldValue(business.whatsapp),
  }));
  const [team, setTeam] = useState<Team[]>(initialTeam);
  const [services, setServices] = useState<Service[]>(initialServices);
  const [description, setDescription] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newMember, setNewMember] = useState<Team>({ name: "", gender: "", role: "" });
  const [newService, setNewService] = useState({
    emoji: DEFAULT_SERVICE_EMOJI,
    name: "",
    description: "",
    service_type: "repeat",
    service_category: "General",
    subs: "",
  });
  const onboarding = useAiOnboarding(business.id, !business.setup_completed);
  const [customLinks, setCustomLinks] = useState<CustomLinkRow[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);

  // Primary phone starts from the owner's registered mobile when the business has none saved yet.
  useEffect(() => {
    if (business.phone?.trim()) return;
    let live = true;
    void supabase
      .from("owner_accounts")
      .select("mobile")
      .eq("business_id", business.id)
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        const mobile = data?.mobile?.trim();
        if (live && mobile && cleanPhone(mobile))
          setB((x) => (x.phone.trim() ? x : { ...x, phone: mobile }));
      });
    return () => {
      live = false;
    };
  }, [business.id, business.phone]);

  const customLinksQuery = useQuery({
    queryKey: ["business-custom-links", business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("business_custom_links")
        .select(
          "id, business_id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab",
        )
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

  useEffect(
    () => setB({ ...business, whatsapp: whatsappFieldValue(business.whatsapp) }),
    [business],
  );

  const set = <K extends keyof Business>(k: K, v: Business[K]) => setB((x) => ({ ...x, [k]: v }));
  const typeInfo = getBusinessType(b.business_type);

  async function runAi() {
    if (description.trim().length < 50) {
      toast.error("Please describe your business in at least 50 characters");
      return;
    }
    if (
      (team.length > 0 || services.length > 0) &&
      !window.confirm(
        "The AI draft will replace the team and services shown below (nothing is saved until you press Save setup). Continue?",
      )
    )
      return;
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
      setTeam(
        c.team
          .filter((t) => t.name.trim())
          .map((t) => ({ name: t.name.trim(), gender: t.gender, role: t.role })),
      );
      setServices(
        c.services
          .filter((s) => s.name.trim())
          .map((s) => ({
            emoji: cleanServiceEmoji(s.emoji),
            name: s.name.trim(),
            description: s.description,
            service_type: s.serviceType === "one-time" ? "one-time" : "repeat",
            service_category: ["Veg", "Non-Veg"].includes(s.serviceCategory)
              ? s.serviceCategory
              : "General",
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
    if (!newMember.name.trim() || !newMember.gender || !newMember.role.trim()) {
      toast.error("Enter name, gender and role");
      return;
    }
    if (team.some((t) => t.name.toLowerCase() === newMember.name.trim().toLowerCase())) {
      toast.error("That name is already on the team");
      return;
    }
    setTeam([...team, { ...newMember, name: newMember.name.trim() }]);
    setNewMember({ name: "", gender: "", role: "" });
  }

  function addService() {
    if (!newService.name.trim() || !newService.description.trim()) {
      toast.error("Enter a service name and description");
      return;
    }
    if (services.some((s) => s.name.toLowerCase() === newService.name.trim().toLowerCase())) {
      toast.error("That service already exists");
      return;
    }
    setServices([
      ...services,
      {
        emoji: cleanServiceEmoji(newService.emoji),
        name: newService.name.trim(),
        description: newService.description.trim(),
        service_type: newService.service_type,
        service_category: newService.service_category,
        sub_services: newService.subs
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      },
    ]);
    setNewService({
      emoji: DEFAULT_SERVICE_EMOJI,
      name: "",
      description: "",
      service_type: "repeat",
      service_category: "General",
      subs: "",
    });
  }

  async function save() {
    if (!b.name.trim() || !b.location.trim() || !b.owner_name.trim() || !b.owner_gender) {
      {
        toast.error("Business name, location, owner name and owner gender are required");
        return;
      }
    }
    if (b.business_type === "custom" && !b.custom_business_type_name.trim()) {
      toast.error("Enter your custom business type");
      return;
    }
    if (b.manual_review_url.trim() && !/^https:\/\/\S+$/i.test(b.manual_review_url.trim())) {
      toast.error("Google review link must start with https://");
      return;
    }
    for (const [k, label] of SOCIAL_FIELDS) {
      if (!isHttpUrl(String(b[k]).trim())) {
        toast.error(`${label} must start with http:// or https://`);
        return;
      }
    }
    for (const [value, label] of [
      [b.phone, "Primary business phone"],
      [b.phone2, "Phone 2"],
      [b.phone3, "Phone 3"],
    ] as const) {
      if (value.trim() && !cleanPhone(value)) {
        toast.error(`${label} must be a valid number (8–15 digits, + and country code allowed)`);
        return;
      }
    }
    const wa = parseWhatsAppNumber(b.whatsapp);
    if (!wa.ok) {
      toast.error(
        `${wa.error}${/^https?:|whatsapp\.com|wa\.me/i.test(b.whatsapp.trim()) ? " WhatsApp group or channel links can be added under Custom links." : ""}`,
      );
      return;
    }
    const checkedLinks = validateCustomLinks(customLinks);
    if (!checkedLinks.ok) {
      toast.error(checkedLinks.error);
      return;
    }
    setSaving(true);
    try {
      await saveSetup({
        data: {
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
            service_category:
              service.service_category === "Veg" || service.service_category === "Non-Veg"
                ? service.service_category
                : "General",
          })),
        },
      });
      if (linksLoaded || customLinks.length > 0) {
        const { error: delErr } = await supabase
          .from("business_custom_links")
          .delete()
          .eq("business_id", b.id);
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
      toast.success(
        business.setup_completed
          ? "Setup saved"
          : "Setup saved. Your QR codes are ready under “Locations & service areas”.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  if (!business.setup_completed && onboarding.isLoading)
    return <Loader2 className="animate-spin" />;
  if (
    !business.setup_completed &&
    onboarding.data &&
    onboarding.data.status === "not_started" &&
    onboarding.data.step !== "off"
  ) {
    return <AiOnboardingStep businessId={business.id} state={onboarding.data} />;
  }
  const classification: Classification = {
    industry_category: b.industry_category,
    industry_subcategory: b.industry_subcategory,
    industry_item: b.industry_item,
    custom_subcategory: b.custom_subcategory,
    business_models: b.business_models,
    operating_structures: b.operating_structures,
  };

  const essentialsOk =
    Boolean(b.name.trim()) &&
    Boolean(b.location.trim()) &&
    Boolean(b.owner_name.trim()) &&
    Boolean(b.owner_gender) &&
    (b.business_type !== "custom" || Boolean(b.custom_business_type_name.trim()));
  const contactOk = Boolean(b.phone.trim() || b.whatsapp.trim());
  const missingEssentials = [
    !b.name.trim() && "business name",
    !b.location.trim() && "location",
    !b.owner_name.trim() && "owner name",
    !b.owner_gender && "owner gender",
    b.business_type === "custom" && !b.custom_business_type_name.trim() && "custom business type",
  ].filter(Boolean) as string[];
  const waCheck = parseWhatsAppNumber(b.whatsapp);
  const completedSteps = [essentialsOk, team.length > 0, services.length > 0, contactOk].filter(
    Boolean,
  ).length;

  return (
    <div className="space-y-5 pb-8">
      {/* Top Setup Summary Card */}
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            {b.logo_url ? (
              <img
                src={b.logo_url}
                alt=""
                className="size-12 shrink-0 rounded-xl border border-border bg-card object-contain p-0.5"
              />
            ) : (
              <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <CategoryIcon id={typeInfo.id} className="size-6" />
              </div>
            )}
            <div className="min-w-0">
              {!business.setup_completed && (
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Step 2 of 2 · Business setup
                </p>
              )}
              <h2 className="truncate text-xl font-bold tracking-tight">
                {b.name.trim() || "Business Setup"}
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {typeInfo.label}
                {b.location.trim() ? ` · ${b.location.trim()}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              ["Essentials", essentialsOk],
              [`Team (${team.length})`, team.length > 0],
              [`Services (${services.length})`, services.length > 0],
              ["Contact", contactOk],
            ].map(([label, ok]) => (
              <Badge
                key={String(label)}
                variant={ok ? "default" : "outline"}
                className="gap-1 font-normal"
              >
                {ok && <CheckCircle2 className="size-3" />}
                {String(label)}
              </Badge>
            ))}
          </div>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${(completedSteps / 4) * 100}%` }}
          />
        </div>
      </div>

      {/* Sticky Section Jump Navigation */}
      <nav
        aria-label="Setup sections"
        className="glass sticky top-16 z-20 flex gap-1.5 overflow-x-auto rounded-xl p-2"
      >
        {SETUP_NAV.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* AI Assistant */}
      <Section
        id="setup-ai"
        icon={Sparkles}
        title="AI business assistant"
        description="Describe what you sell, your team, and your speciality. AI drafts your setup so you can review and save."
      >
        <Textarea
          rows={4}
          maxLength={5000}
          placeholder="e.g. We are a family restaurant in Wanaparthy run by Ravi. Our chef Suresh makes the best chicken and mutton biryani, we also serve veg thali, paneer starters and filter coffee. Lakshmi manages the hall for birthday parties…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {description.trim().length}/50 characters minimum
          </span>
          <div className="flex flex-wrap gap-2">
            <VoiceInput onText={(t) => setDescription((d) => (d ? `${d} ${t}` : t))} />
            <Button variant="hero" onClick={runAi} disabled={aiBusy}>
              {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}{" "}
              {aiBusy ? "Drafting…" : "Draft my setup"}
            </Button>
          </div>
        </div>
      </Section>

      {/* Business Information */}
      <Section
        id="setup-info"
        icon={Building2}
        title="Business information"
        description="Core identity, industry classification, and Google review destination."
        badge={aiFilled}
      >
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <BusinessLocationSearch
                search={searchPlace}
                reverse={reversePlace}
                onSelect={(l) => set("location", shortPlace(l))}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Fills “Location” below. Full address, map pin, and time zone are in Business
                profile.
              </p>
            </div>
            <Field label="Business name *">
              <Input value={b.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label="Location *">
              <Input
                value={b.location}
                maxLength={120}
                onChange={(e) => set("location", e.target.value)}
              />
            </Field>
            <Field label="Owner name *">
              <Input
                value={b.owner_name}
                maxLength={100}
                onChange={(e) => set("owner_name", e.target.value)}
              />
            </Field>
            <Field label="Owner gender *">
              <Select value={b.owner_gender || ""} onValueChange={(v) => set("owner_gender", v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  {GENDERS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="space-y-4 border-t border-border/60 pt-5">
            <div>
              <h4 className="text-sm font-semibold">Industry &amp; business model</h4>
              <p className="text-xs text-muted-foreground">
                Controls recommended modules, setup checklists, and service suggestions.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-alt/40 p-4">
              <IndustryPicker
                value={classification}
                onChange={(patch) => setB((x) => ({ ...x, ...patch }))}
                onBaseType={(type, customName) =>
                  setB((x) => ({
                    ...x,
                    business_type: type,
                    ...(type === "custom" && customName && !x.custom_business_type_name.trim()
                      ? { custom_business_type_name: customName }
                      : {}),
                  }))
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tools &amp; suggestions based on *">
                <Select value={b.business_type} onValueChange={(v) => set("business_type", v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BUSINESS_TYPES.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        <CategoryIcon id={t.id} className="size-4 text-primary" /> {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {b.business_type === "custom" && (
                <Field label="Custom business type *">
                  <Input
                    value={b.custom_business_type_name}
                    maxLength={80}
                    onChange={(e) => set("custom_business_type_name", e.target.value)}
                  />
                </Field>
              )}
            </div>
          </div>

          <div className="space-y-4 border-t border-border/60 pt-5">
            <div>
              <h4 className="text-sm font-semibold">Google reviews &amp; preferences</h4>
              <p className="text-xs text-muted-foreground">
                Where customers land after writing a review.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Google Place ID"
                hint="Customers are sent to your Google review page using this ID."
              >
                <div className="space-y-1.5">
                  <Input
                    value={b.google_place_id}
                    maxLength={200}
                    placeholder="ChIJ…"
                    onChange={(e) => set("google_place_id", e.target.value)}
                  />
                  <SmartConfigHelper provider="google_places" />
                </div>
              </Field>
              <Field
                label="Google review link (if no Place ID)"
                hint="Optional. Paste your 'Ask for reviews' link from Google Business Profile (https://)."
              >
                <div className="space-y-1.5">
                  <Input
                    value={b.manual_review_url}
                    maxLength={500}
                    placeholder="https://g.page/r/…/review"
                    onChange={(e) => set("manual_review_url", e.target.value)}
                  />
                  <SmartConfigHelper provider="google_gbp" />
                </div>
              </Field>
            </div>
            <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface-alt/40 p-3.5">
              <div>
                <span className="text-sm font-medium">Different services for men and women?</span>
                <p className="text-xs text-muted-foreground">
                  Lets customers filter services by Men&apos;s / Women&apos;s / Show all (optional
                  for them).
                </p>
              </div>
              <Switch
                checked={b.is_gender_specific}
                onCheckedChange={(v) => set("is_gender_specific", v)}
              />
            </label>
          </div>
        </div>
      </Section>

      {/* Logo */}
      <Section
        id="setup-logo"
        icon={ImageIcon}
        title="Logo &amp; branding"
        description="Shown on your review page, QR standees, online store, and digital cards."
      >
        <div className="grid gap-4 md:grid-cols-[auto_1fr] md:items-center">
          <div className="grid size-24 place-items-center overflow-hidden rounded-2xl border border-border bg-card p-1.5">
            {b.logo_url ? (
              <img src={b.logo_url} alt="Logo preview" className="h-full w-full object-contain" />
            ) : (
              <CategoryIcon id={typeInfo.id} className="size-10 text-primary/70" />
            )}
          </div>
          <div className="grid gap-3">
            <MediaUploader
              businessId={business.id}
              category="logo"
              label="Upload business logo"
              value={b.logo_url || ""}
              onUploaded={(a) => set("logo_url", a.url)}
              onClear={() => set("logo_url", "")}
            />
            <Field label="…or paste a logo link" hint="Square PNG or WebP logos look sharpest.">
              <Input
                placeholder="https://…"
                value={b.logo_url.startsWith("data:") ? "" : b.logo_url}
                onChange={(e) => set("logo_url", e.target.value.trim())}
              />
            </Field>
          </div>
        </div>
      </Section>

      {/* Team */}
      <Section
        id="setup-team"
        icon={Users}
        title={`Team (${team.length})`}
        description="Add staff members so customers can appreciate them by name in reviews."
        badge={aiFilled}
      >
        {team.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No team members added yet. Add your first team member below.
          </p>
        ) : (
          <div className="space-y-2.5">
            {team.map((m, i) => (
              <div
                key={i}
                className="grid gap-2 rounded-xl border border-border bg-surface-alt/40 p-3 sm:grid-cols-[1.2fr_9rem_1fr_auto] sm:items-center"
              >
                <Input
                  value={m.name}
                  placeholder="Name"
                  aria-label="Name"
                  onChange={(e) =>
                    setTeam(team.map((t, j) => (j === i ? { ...t, name: e.target.value } : t)))
                  }
                />
                <Select
                  value={m.gender || ""}
                  onValueChange={(v) =>
                    setTeam(team.map((t, j) => (j === i ? { ...t, gender: v } : t)))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Gender" />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDERS.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  list="team-role-options"
                  maxLength={60}
                  placeholder="Role"
                  value={m.role}
                  aria-label="Role"
                  onChange={(e) =>
                    setTeam(team.map((t, j) => (j === i ? { ...t, role: e.target.value } : t)))
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="justify-self-end text-muted-foreground hover:text-destructive"
                  aria-label="Remove member"
                  onClick={() => setTeam(team.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[1.2fr_9rem_1fr_auto]">
          <Input
            placeholder="Member name"
            value={newMember.name}
            maxLength={100}
            onChange={(e) => setNewMember({ ...newMember, name: e.target.value })}
          />
          <Select
            value={newMember.gender || ""}
            onValueChange={(v) => setNewMember({ ...newMember, gender: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Gender" />
            </SelectTrigger>
            <SelectContent>
              {GENDERS.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Suggested jobs for this business type; any other job can be typed (e.g. Chef, Waiter, Editor). */}
          <Input
            placeholder={`Role, e.g. ${typeInfo.roles[0] ?? "Manager"}`}
            list="team-role-options"
            maxLength={60}
            value={newMember.role}
            aria-label="Role"
            onChange={(e) => setNewMember({ ...newMember, role: e.target.value })}
          />
          <datalist id="team-role-options">
            {typeInfo.roles.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <Button variant="hero" onClick={addMember}>
            <Plus /> Add
          </Button>
        </div>
      </Section>

      {/* Services */}
      <Section
        id="setup-services"
        icon={Layers}
        title={`Services (${services.length})`}
        description="Highlight your main services and sub-items so AI review prompts stay accurate."
        badge={aiFilled}
      >
        {services.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No services added yet. Add a service below or use the AI business assistant above.
          </p>
        ) : (
          <div className="space-y-3">
            {services.map((s, i) => {
              const upd = (patch: Partial<Service>) =>
                setServices(services.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div
                  key={i}
                  className="grid gap-2.5 rounded-xl border border-border bg-surface-alt/40 p-3.5"
                >
                  <div className="grid gap-2 sm:grid-cols-[2.5rem_1fr_8.5rem_8.5rem_auto] sm:items-center">
                    <span
                      className="grid h-9 w-10 place-items-center rounded-lg border border-border bg-card text-primary"
                      title="Icon chosen from the service name"
                    >
                      <ServiceIcon name={s.name} className="size-4" />
                    </span>
                    <Input
                      value={s.name}
                      placeholder="Service name"
                      aria-label="Service name"
                      onChange={(e) => upd({ name: e.target.value })}
                    />
                    <Select value={s.service_type} onValueChange={(v) => upd({ service_type: v })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="repeat">Repeat</SelectItem>
                        <SelectItem value="one-time">One-time</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={s.service_category}
                      onValueChange={(v) => upd({ service_category: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["General", "Veg", "Non-Veg"].map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="justify-self-end text-muted-foreground hover:text-destructive"
                      aria-label="Remove service"
                      onClick={() => setServices(services.filter((_, j) => j !== i))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={s.description}
                      placeholder="Short description"
                      aria-label="Description"
                      onChange={(e) => upd({ description: e.target.value })}
                    />
                    <Input
                      placeholder="Items / sub-services, comma separated"
                      defaultValue={s.sub_services.join(", ")}
                      onBlur={(e) =>
                        upd({
                          sub_services: e.target.value
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                  {s.sub_services.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" aria-label="Items with their icons">
                      {s.sub_services.map((x) => (
                        <span
                          key={x}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs"
                        >
                          <ServiceIcon name={x} className="size-3 text-primary" />
                          {x}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-4 grid gap-2.5 rounded-xl border border-dashed border-border p-3.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Add new service
          </p>
          <div className="grid gap-2 sm:grid-cols-[2.5rem_1fr_8.5rem_8.5rem]">
            <span
              className="grid h-9 w-10 place-items-center rounded-lg border border-border bg-card text-primary"
              title="Icon chosen from the service name"
            >
              <ServiceIcon name={newService.name} className="size-4" />
            </span>
            <Input
              placeholder="Service name"
              maxLength={120}
              value={newService.name}
              onChange={(e) => setNewService({ ...newService, name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && addService()}
            />
            <Select
              value={newService.service_type}
              onValueChange={(v) => setNewService({ ...newService, service_type: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="repeat">Repeat</SelectItem>
                <SelectItem value="one-time">One-time</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={newService.service_category}
              onValueChange={(v) => setNewService({ ...newService, service_category: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["General", "Veg", "Non-Veg"].map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Input
              placeholder="Short description"
              value={newService.description}
              onChange={(e) => setNewService({ ...newService, description: e.target.value })}
            />
            <Input
              placeholder="Items / sub-services, comma separated"
              value={newService.subs}
              onChange={(e) => setNewService({ ...newService, subs: e.target.value })}
            />
            <Button variant="hero" onClick={addService}>
              <Plus /> Add service
            </Button>
          </div>
        </div>
      </Section>

      {/* Contact & Social */}
      <Section
        id="setup-contact"
        icon={Phone}
        title="Contact &amp; social"
        description="Phone numbers, WhatsApp, social profiles, and custom links shown to customers."
      >
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Primary phone" hint="Shown with Call &amp; Copy buttons.">
              <Input
                type="tel"
                maxLength={20}
                value={b.phone}
                placeholder="+91 98765 43210"
                onChange={(e) => set("phone", e.target.value)}
              />
            </Field>
            <Field label="Phone 2">
              <Input
                type="tel"
                maxLength={20}
                value={b.phone2}
                onChange={(e) => set("phone2", e.target.value)}
              />
            </Field>
            <Field label="Phone 3">
              <Input
                type="tel"
                maxLength={20}
                value={b.phone3}
                onChange={(e) => set("phone3", e.target.value)}
              />
            </Field>
            <Field label="WhatsApp number" hint="Number only (10 digits auto-adds +91).">
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={20}
                value={b.whatsapp}
                placeholder="+91 98765 43210"
                aria-invalid={!waCheck.ok}
                onChange={(e) => set("whatsapp", e.target.value)}
              />
              {!waCheck.ok && (
                <p className="text-xs font-medium text-destructive">
                  Enter a valid WhatsApp phone number, not a URL.
                </p>
              )}
            </Field>
          </div>

          <div className="space-y-3 border-t border-border/60 pt-5">
            <h4 className="text-sm font-semibold">Social &amp; Maps links</h4>
            <div className="grid gap-4 sm:grid-cols-2">
              {SOCIAL_FIELDS.map(([k, label]) => (
                <Field key={k} label={label}>
                  <Input
                    placeholder="https://…"
                    value={String(b[k])}
                    onChange={(e) => set(k, e.target.value)}
                  />
                </Field>
              ))}
            </div>
          </div>

          <div className="border-t border-border/60 pt-5">
            <CustomLinksEditor links={customLinks} onChange={setCustomLinks} />
          </div>
        </div>
      </Section>

      {/* Public Review Page */}
      <Section
        id="setup-review"
        icon={Globe}
        title="Public review page"
        description="Configure what customers see on your public review link."
      >
        <PublicReviewPageSettings
          businessId={b.id}
          enabled={business.suggest_edit_enabled ?? false}
          listingLink={business.maps_direction_link ?? ""}
          placeId={business.google_place_id ?? ""}
          phones={[business.phone ?? "", business.phone2 ?? "", business.phone3 ?? ""]}
        />
      </Section>

      {/* Locations */}
      <Section
        id="setup-locations"
        icon={MapPin}
        title="Locations &amp; service areas"
        description="Optional. Add every branch you operate from and every area you serve."
      >
        <LocationsTab businessId={b.id} embedded />
      </Section>

      {/* Theme */}
      <Section
        id="setup-theme"
        icon={Palette}
        title="Customer page theme"
        description="Customize colors and appearance for your customer-facing pages."
      >
        <BusinessThemeSettings businessId={b.id} />
      </Section>

      {/* Danger Zone */}
      <Section
        id="setup-danger"
        icon={AlertTriangle}
        title="Danger zone"
        description="Quickly clear sections in this draft. Changes are only persisted after you press Save setup."
        danger
      >
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!team.length}
            onClick={() => {
              if (window.confirm(`Clear all ${team.length} team member(s) from this draft?`)) {
                setTeam([]);
              }
            }}
          >
            Clear team
          </Button>
          <Button
            variant="outline"
            disabled={!services.length}
            onClick={() => {
              if (window.confirm(`Clear all ${services.length} service(s) from this draft?`)) {
                setServices([]);
              }
            }}
          >
            Clear services
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              if (window.confirm("Clear all phone numbers and social links from this draft?")) {
                setB((x) => ({
                  ...x,
                  facebook: "",
                  instagram: "",
                  youtube: "",
                  twitter: "",
                  whatsapp: "",
                  linkedin: "",
                  maps_direction_link: "",
                  phone: "",
                  phone2: "",
                  phone3: "",
                }));
              }
            }}
          >
            Clear contact &amp; social
          </Button>
        </div>
      </Section>

      {/* Clean Sticky Save Bar */}
      <div className="glass sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3 shadow-lg">
        <div className="min-w-0 text-xs sm:text-sm">
          {missingEssentials.length > 0 ? (
            <p className="font-medium text-destructive">Required: {missingEssentials.join(", ")}</p>
          ) : (
            <p className="text-muted-foreground">
              {team.length} team · {services.length} services · Ready to save
            </p>
          )}
        </div>
        <Button variant="hero" size="lg" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Save setup
        </Button>
      </div>
    </div>
  );
}
