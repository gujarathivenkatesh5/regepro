import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Brain,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Palette,
  Phone,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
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
import {
  generateBusinessConfig,
  getBusinessPremisesMeta,
  saveBusinessSetup,
  type AiBusinessConfigLocation,
} from "@/lib/owner.functions";
import { cleanServiceEmoji, DEFAULT_SERVICE_EMOJI } from "@/lib/service-emoji";
import { CategoryIcon, ServiceIcon } from "@/components/icons/CategoryIcon";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { IndustryPicker, type Classification } from "@/components/manage/IndustryPicker";
import { AiOnboardingStep, useAiOnboarding } from "@/components/manage/AiOnboardingStep";
import { CustomLinksEditor } from "@/components/manage/CustomLinksEditor";
import { supabase } from "@/integrations/supabase/client";
import { defaultIconForLinkType, validateCustomLinks, type CustomLinkRow } from "@/lib/custom-links";
import { cleanPhone } from "@/lib/public-review-links";
import { parseWhatsAppNumber, whatsappFieldValue } from "@/lib/whatsapp";
import { PublicReviewPageSettings } from "@/components/manage/PublicReviewPageSettings";
import { BusinessThemeSettings } from "@/components/theme/BusinessThemeSettings";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { LocationPickerMap } from "@/components/shared/LocationPickerMap";
import { findLocation } from "@/lib/location.functions";
import { shortPlace } from "@/lib/business-location";
import { captureDeviceGps } from "@/lib/device-location";
import {
  clampPremisesRadius,
  DEFAULT_PREMISES_RADIUS_METERS,
  PREMISES_RADIUS_PRESETS,
} from "@/lib/premises-geofence";
import { hasValidCoords } from "@/lib/footfall-rules";
import { locationTypeLabel } from "@/lib/review-locations";
import { LocationsTab } from "@/components/manage/LocationsTab";
import { MediaUploader } from "@/components/media/MediaUploader";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { mergeStarterPack, starterPacksForBusinessType } from "@/lib/vertical-starter-packs";
import { classifyServiceGender, normalizeServiceCategory, normalizeServiceType } from "@/lib/review-rules";
import {
  discoverOperationalModules,
  evaluateSetupReadiness,
  usesFoodDietaryCategory,
} from "@/lib/feature-registry";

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
      className={`glass scroll-mt-32 overflow-visible rounded-2xl p-5 sm:p-6 ${danger ? "border-destructive/30" : ""}`}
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
    <div className={`grid content-start gap-1.5 ${className}`}>
      <span className="text-sm font-medium leading-snug">{label}</span>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

const SETUP_NAV = [
  { id: "setup-ai", label: "AI Assistant" },
  { id: "setup-info", label: "Business Info" },
  { id: "setup-logo", label: "Logo" },
  { id: "setup-team", label: "Team" },
  { id: "setup-services", label: "Services" },
  { id: "setup-ai-rules", label: "AI Guidance" },
  { id: "setup-contact", label: "Contact & Social" },
  { id: "setup-review", label: "Review Page" },
  { id: "setup-locations", label: "Locations" },
  { id: "setup-theme", label: "Theme" },
  { id: "setup-danger", label: "Danger Zone" },
] as const;

const AI_GUIDANCE_CHIPS = [
  "Keep replies warm, respectful, and pressure-free.",
  "Write naturally in the chosen language without slang.",
  "Keep messages short and easy to read on mobile.",
  "Never offer discounts or invented pricing.",
  "Stick strictly to our saved description and services.",
] as const;

type AiGuidanceDraft = { brand_voice: string; custom_instructions: string };
const EMPTY_AI_GUIDANCE: AiGuidanceDraft = { brand_voice: "", custom_instructions: "" };

function SubServicesInput({
  items,
  onChange,
}: {
  items: string[];
  onChange: (next: string[]) => void;
}) {
  const joined = items.join(", ");
  const [text, setText] = useState(joined);
  const lastJoined = useRef(joined);

  useEffect(() => {
    if (joined !== lastJoined.current) {
      lastJoined.current = joined;
      setText(joined);
    }
  }, [joined]);

  const parse = (raw: string) => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const part of raw.split(/[,;\n]+/)) {
      const clean = part.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
  };

  return (
    <Input
      placeholder="Items / sub-services, comma separated"
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = parse(raw);
        lastJoined.current = parsed.join(", ");
        onChange(parsed);
      }}
      onBlur={() => {
        const parsed = parse(text);
        const normalized = parsed.join(", ");
        lastJoined.current = normalized;
        setText(normalized);
        onChange(parsed);
      }}
    />
  );
}

const isHttpUrl = (v: string) => !v || /^https?:\/\/\S+$/i.test(v);

function moveItem<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const target = index + dir;
  if (index < 0 || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  const cur = next[index];
  const other = next[target];
  if (cur === undefined || other === undefined) return next;
  next[index] = other;
  next[target] = cur;
  return next;
}

export function SetupTab({
  business,
  team: initialTeam,
  services: initialServices,
  onOpenTab,
}: {
  business: Business;
  team: Team[];
  services: Service[];
  onOpenTab?: (tab: string) => void;
}) {
  const qc = useQueryClient();
  const aiGenerate = useServerFn(generateBusinessConfig);
  const saveSetup = useServerFn(saveBusinessSetup);
  const getPremisesMeta = useServerFn(getBusinessPremisesMeta);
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
  const ownerRoleFor = useCallback((biz: Business, list: Team[]) => {
    const ownerKey = biz.owner_name.trim().toLowerCase();
    return ownerKey
      ? (list.find((m) => m.name.trim().toLowerCase() === ownerKey)?.role ?? "")
      : "";
  }, []);
  const [b, setB] = useState<Business>(() => ({
    ...business,
    whatsapp: whatsappFieldValue(business.whatsapp),
  }));
  const [team, setTeam] = useState<Team[]>(initialTeam);
  const [ownerRole, setOwnerRole] = useState<string>(() => ownerRoleFor(business, initialTeam));
  const [services, setServices] = useState<Service[]>(initialServices);
  const initIdRef = useRef<string>(business.id);
  const [baselines, setBaselines] = useState(() => ({
    b: JSON.stringify({ ...business, whatsapp: whatsappFieldValue(business.whatsapp) }),
    team: JSON.stringify(initialTeam),
    services: JSON.stringify(initialServices),
    ownerRole: ownerRoleFor(business, initialTeam),
  }));
  const [aiSetupPrompt, setAiSetupPrompt] = useState("");
  const [showPhone2, setShowPhone2] = useState(() => Boolean(business.phone2?.trim()));
  const [showPhone3, setShowPhone3] = useState(() => Boolean(business.phone3?.trim()));
  const [aiGuidance, setAiGuidance] = useState<AiGuidanceDraft>(EMPTY_AI_GUIDANCE);
  const [aiGuidanceBaseline, setAiGuidanceBaseline] = useState<string>(JSON.stringify(EMPTY_AI_GUIDANCE));
  const [aiGuidanceLoaded, setAiGuidanceLoaded] = useState(false);
  const [premisesLat, setPremisesLat] = useState<string>(
    business.latitude != null ? String(business.latitude) : "",
  );
  const [premisesLng, setPremisesLng] = useState<string>(
    business.longitude != null ? String(business.longitude) : "",
  );
  const [premisesRadius, setPremisesRadius] = useState<number>(DEFAULT_PREMISES_RADIUS_METERS);
  const [premisesBaseline, setPremisesBaseline] = useState(() => ({
    lat: business.latitude != null ? String(business.latitude) : "",
    lng: business.longitude != null ? String(business.longitude) : "",
    radius: DEFAULT_PREMISES_RADIUS_METERS,
  }));
  const [premisesLoaded, setPremisesLoaded] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [aiSummary, setAiSummary] = useState<string[]>([]);
  const [profileDraft, setProfileDraft] = useState<{
    website?: string;
    business_email?: string;
    address?: string;
    city?: string;
    state?: string;
    postal_code?: string;
    country?: string;
  } | null>(null);
  const [draftLocations, setDraftLocations] = useState<AiBusinessConfigLocation[]>([]);
  const [saving, setSaving] = useState(false);
  const [teamSearch, setTeamSearch] = useState("");
  const [teamGenderFilter, setTeamGenderFilter] = useState("all");
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceTypeFilter, setServiceTypeFilter] = useState<"all" | "repeat" | "one-time">("all");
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
      .then(({ data, error }) => {
        if (!live) return;
        if (error) {
          toast.error(`Couldn't load owner mobile: ${error.message}`);
          return;
        }
        const mobile = data?.mobile?.trim();
        if (mobile && cleanPhone(mobile))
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

  const aiGuidanceQuery = useQuery({
    queryKey: ["setup-ai-guidance", business.id],
    queryFn: async (): Promise<AiGuidanceDraft> => {
      const { data, error } = await supabase
        .from("business_review_settings")
        .select("brand_voice, custom_instructions")
        .eq("business_id", business.id)
        .maybeSingle();
      if (error) throw error;
      return {
        brand_voice: data?.brand_voice ?? "",
        custom_instructions: data?.custom_instructions ?? "",
      };
    },
  });

  useEffect(() => {
    if (!aiGuidanceQuery.data) return;
    const snap = JSON.stringify(aiGuidanceQuery.data);
    if (!aiGuidanceLoaded || JSON.stringify(aiGuidance) === aiGuidanceBaseline) {
      setAiGuidance(aiGuidanceQuery.data);
      setAiGuidanceBaseline(snap);
      setAiGuidanceLoaded(true);
    }
  }, [aiGuidanceQuery.data, aiGuidanceLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const aiGuidanceDirty = aiGuidanceLoaded && JSON.stringify(aiGuidance) !== aiGuidanceBaseline;

  const premisesQuery = useQuery({
    queryKey: ["business-premises", b.id],
    queryFn: () => getPremisesMeta({ data: { businessId: b.id } }),
  });

  const premisesDirty =
    premisesLat !== premisesBaseline.lat ||
    premisesLng !== premisesBaseline.lng ||
    premisesRadius !== premisesBaseline.radius;

  useEffect(() => {
    if (!premisesQuery.data) return;
    const nextSnap = {
      lat: premisesQuery.data.latitude != null ? String(premisesQuery.data.latitude) : "",
      lng: premisesQuery.data.longitude != null ? String(premisesQuery.data.longitude) : "",
      radius: clampPremisesRadius(premisesQuery.data.radiusMeters),
    };
    if (!premisesLoaded || !premisesDirty) {
      setPremisesLat(nextSnap.lat);
      setPremisesLng(nextSnap.lng);
      setPremisesRadius(nextSnap.radius);
      setPremisesBaseline(nextSnap);
      setPremisesLoaded(true);
    }
  }, [premisesQuery.data, premisesLoaded, premisesDirty]);

  const dirty =
    JSON.stringify(b) !== baselines.b ||
    JSON.stringify(team) !== baselines.team ||
    JSON.stringify(services) !== baselines.services ||
    ownerRole !== baselines.ownerRole ||
    premisesDirty ||
    aiGuidanceDirty;

  const baseB = useMemo(() => JSON.parse(baselines.b) as Business, [baselines.b]);
  const customLinksDirty = useMemo(() => {
    if (!linksLoaded || customLinksQuery.error || !customLinksQuery.data) return false;
    const keyOf = (rows: readonly CustomLinkRow[]) =>
      JSON.stringify(
        rows.map((l) => [
          l.title.trim(),
          l.url.trim(),
          l.link_type,
          l.custom_type,
          l.icon,
          l.is_public,
          l.is_active,
          l.open_in_new_tab,
        ]),
      );
    return keyOf(customLinks) !== keyOf(customLinksQuery.data);
  }, [customLinks, customLinksQuery.data, customLinksQuery.error, linksLoaded]);

  const queuedProfileKeys = useMemo(
    () =>
      profileDraft
        ? Object.entries(profileDraft)
            .filter(([, v]) => v !== undefined && String(v).trim() !== "")
            .map(([k]) => k)
        : [],
    [profileDraft],
  );
  const hasQueuedAi = queuedProfileKeys.length > 0 || draftLocations.length > 0;
  const hasUnsavedChanges = dirty || customLinksDirty || hasQueuedAi;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    const nextB = { ...business, whatsapp: whatsappFieldValue(business.whatsapp) };
    const nextBSnap = JSON.stringify(nextB);
    const nextTeamSnap = JSON.stringify(initialTeam);
    const nextServicesSnap = JSON.stringify(initialServices);
    const nextOwnerRole = ownerRoleFor(business, initialTeam);

    if (initIdRef.current !== business.id) {
      initIdRef.current = business.id;
      setB(nextB);
      setTeam(initialTeam);
      setServices(initialServices);
      setOwnerRole(nextOwnerRole);
      setShowPhone2(Boolean(business.phone2?.trim()));
      setShowPhone3(Boolean(business.phone3?.trim()));
      setAiGuidance(EMPTY_AI_GUIDANCE);
      setAiGuidanceBaseline(JSON.stringify(EMPTY_AI_GUIDANCE));
      setAiGuidanceLoaded(false);
      const nextLat = business.latitude != null ? String(business.latitude) : "";
      const nextLng = business.longitude != null ? String(business.longitude) : "";
      setPremisesLat(nextLat);
      setPremisesLng(nextLng);
      setPremisesRadius(DEFAULT_PREMISES_RADIUS_METERS);
      setPremisesBaseline({ lat: nextLat, lng: nextLng, radius: DEFAULT_PREMISES_RADIUS_METERS });
      setPremisesLoaded(false);
      setBaselines({
        b: nextBSnap,
        team: nextTeamSnap,
        services: nextServicesSnap,
        ownerRole: nextOwnerRole,
      });
      setAiFilled(false);
      setAiSummary([]);
      setProfileDraft(null);
      setDraftLocations([]);
      setCustomLinks([]);
      setLinksLoaded(false);
      return;
    }

    setBaselines((prev) => {
      let changed = false;
      const next = { ...prev };
      if (JSON.stringify(b) === prev.b && prev.b !== nextBSnap) {
        setB(nextB);
        if (nextB.phone2?.trim()) setShowPhone2(true);
        if (nextB.phone3?.trim()) setShowPhone3(true);
        next.b = nextBSnap;
        changed = true;
      }
      if (JSON.stringify(team) === prev.team && prev.team !== nextTeamSnap) {
        setTeam(initialTeam);
        next.team = nextTeamSnap;
        changed = true;
      }
      if (JSON.stringify(services) === prev.services && prev.services !== nextServicesSnap) {
        setServices(initialServices);
        next.services = nextServicesSnap;
        changed = true;
      }
      if (ownerRole === prev.ownerRole && prev.ownerRole !== nextOwnerRole) {
        setOwnerRole(nextOwnerRole);
        next.ownerRole = nextOwnerRole;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [business, initialTeam, initialServices, ownerRoleFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Business>(k: K, v: Business[K]) => setB((x) => ({ ...x, [k]: v }));
  const [presetOpen, setPresetOpen] = useState(false);
  const typeInfo = getBusinessType(b.business_type);

  async function runAi() {
    if (aiSetupPrompt.trim().length < 50) {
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
      const c = await aiGenerate({ data: { businessId: b.id, description: aiSetupPrompt } });
      const summary: string[] = ["Business Info"];
      setB((x) => {
        const nextCategory = c.industryCategory || x.industry_category;
        const categoryChanged = Boolean(c.industryCategory && c.industryCategory !== x.industry_category);
        const nextType = c.businessType || x.business_type;
        return {
          ...x,
          name: c.businessName || x.name,
          description: c.description || x.description,
          location: c.location || x.location,
          business_type: nextType,
          custom_business_type_name:
            nextType === "custom" ? c.customBusinessType || x.custom_business_type_name : "",
          industry_category: nextCategory,
          industry_subcategory: c.industrySubcategory || (categoryChanged ? "" : x.industry_subcategory),
          industry_item: c.industryItem || (categoryChanged ? "" : x.industry_item),
          custom_subcategory: c.customSubcategory || (categoryChanged ? "" : x.custom_subcategory),
          business_models: c.businessModels.length ? c.businessModels : x.business_models,
          operating_structures: c.operatingStructures.length ? c.operatingStructures : x.operating_structures,
          google_place_id: c.googlePlaceId || x.google_place_id,
          manual_review_url: c.manualReviewUrl || x.manual_review_url,
          is_gender_specific: c.isGenderSpecificBusiness || x.is_gender_specific,
          owner_name: c.owner.name || x.owner_name,
          owner_gender: c.owner.gender || x.owner_gender,
          phone: c.phone || x.phone,
          phone2: c.phone2 || x.phone2,
          phone3: c.phone3 || x.phone3,
          whatsapp: c.whatsapp ? whatsappFieldValue(c.whatsapp) : x.whatsapp,
          facebook: c.facebook || x.facebook,
          instagram: c.instagram || x.instagram,
          youtube: c.youtube || x.youtube,
          twitter: c.twitter || x.twitter,
          linkedin: c.linkedin || x.linkedin,
          maps_direction_link: c.mapsDirectionLink || x.maps_direction_link,
        };
      });
      if (c.phone2?.trim()) setShowPhone2(true);
      if (c.phone3?.trim()) setShowPhone3(true);
      if (c.description) summary.push("Business Description");
      if (c.industryCategory || c.businessModels.length || c.operatingStructures.length) {
        summary.push("Industry & Model");
      }
      if (c.googlePlaceId || c.manualReviewUrl) summary.push("Google Links");
      const contactCount = [
        c.phone, c.phone2, c.phone3, c.whatsapp,
        c.facebook, c.instagram, c.youtube, c.twitter, c.linkedin, c.mapsDirectionLink,
      ].filter(Boolean).length;
      if (contactCount > 0) summary.push(`${contactCount} Contact/Social`);

      const nextProfile: NonNullable<typeof profileDraft> = {};
      if (c.website) nextProfile.website = c.website;
      if (c.businessEmail) nextProfile.business_email = c.businessEmail;
      if (c.address) nextProfile.address = c.address;
      if (c.city) nextProfile.city = c.city;
      if (c.state) nextProfile.state = c.state;
      if (c.postalCode) nextProfile.postal_code = c.postalCode;
      if (c.country) nextProfile.country = c.country;
      if (Object.keys(nextProfile).length > 0) {
        setProfileDraft((prev) => ({ ...(prev ?? {}), ...nextProfile }));
        summary.push("Address & Contact");
      }

      if (c.customLinks.length > 0) {
        setCustomLinks((prev) => {
          const seen = new Set(prev.map((l) => l.url.trim().toLowerCase()));
          const added: CustomLinkRow[] = c.customLinks
            .filter((l) => !seen.has(l.url.trim().toLowerCase()))
            .map((l, idx) => ({
              title: l.title,
              url: l.url,
              link_type: l.linkType,
              custom_type: "",
              icon: defaultIconForLinkType(l.linkType),
              display_order: prev.length + idx,
              is_public: true,
              is_active: true,
              open_in_new_tab: true,
            }));
          return added.length ? [...prev, ...added] : prev;
        });
        summary.push(`${c.customLinks.length} Custom Link${c.customLinks.length === 1 ? "" : "s"}`);
      }

      const ownerName = c.owner.name || b.owner_name;
      const ownerGender = c.owner.gender || b.owner_gender;
      const draftedOwnerRole = c.owner.role.trim();
      const effectiveOwnerRole = draftedOwnerRole || ownerRole.trim();
      if (draftedOwnerRole) setOwnerRole(draftedOwnerRole);

      const draftedTeam = c.team
        .filter((t) => t.name.trim())
        .map((t) => ({ name: t.name.trim(), gender: t.gender, role: t.role }));
      if (draftedTeam.length > 0 || (ownerName.trim() && draftedOwnerRole && draftedOwnerRole.toLowerCase() !== "owner")) {
        const nextTeam = draftedTeam.length > 0 ? draftedTeam : [...team];
        if (ownerName.trim() && effectiveOwnerRole && effectiveOwnerRole.toLowerCase() !== "owner") {
          const ownerKey = ownerName.trim().toLowerCase();
          const existingIdx = nextTeam.findIndex((t) => t.name.toLowerCase() === ownerKey);
          if (existingIdx >= 0) {
            nextTeam[existingIdx] = { ...nextTeam[existingIdx]!, role: draftedOwnerRole || nextTeam[existingIdx]!.role || effectiveOwnerRole };
          } else {
            nextTeam.unshift({ name: ownerName.trim(), gender: ownerGender, role: effectiveOwnerRole });
          }
        }
        setTeam(nextTeam);
        if (nextTeam.length) summary.push(`${nextTeam.length} Team`);
      }

      const nextServices = c.services
        .filter((s) => s.name.trim())
        .map((s) => ({
          emoji: cleanServiceEmoji(s.emoji),
          name: s.name.trim(),
          description: s.description,
          service_type: normalizeServiceType(s.serviceType),
          service_category: normalizeServiceCategory(s.serviceCategory),
          sub_services: s.subServices.map((x) => x.trim()).filter(Boolean),
        }));
      if (nextServices.length > 0) setServices(nextServices);
      const subItemCount = nextServices.reduce((n, s) => n + s.sub_services.length, 0);
      summary.push(
        subItemCount > 0
          ? `${nextServices.length} Services · ${subItemCount} Items`
          : `${nextServices.length} Services`,
      );

      if (c.locations.length) {
        setDraftLocations((prev) => {
          const seen = new Set(prev.map((l) => l.name.trim().toLowerCase()));
          const added = c.locations.filter((l) => !seen.has(l.name.trim().toLowerCase()));
          return added.length ? [...prev, ...added] : prev;
        });
        summary.push(`${c.locations.length} Location${c.locations.length === 1 ? "" : "s"}`);
      }

      setAiSummary(summary);
      setAiFilled(true);
      toast.success(`Draft ready (${summary.join(" · ")}) — review below, then save.`);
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
    if (!newService.name.trim()) {
      toast.error("Enter a product or service name");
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
      [b.phone2, "Additional phone 1"],
      [b.phone3, "Additional phone 2"],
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
    const latTrim = premisesLat.trim();
    const lngTrim = premisesLng.trim();
    if ((latTrim && !lngTrim) || (!latTrim && lngTrim)) {
      toast.error("Enter both latitude and longitude for Business Premises Pin, or clear both.");
      return;
    }
    let parsedPremisesCoords: { lat: number; lng: number } | null = null;
    if (latTrim && lngTrim) {
      const latNum = Number(latTrim);
      const lngNum = Number(lngTrim);
      if (
        !Number.isFinite(latNum) ||
        latNum < -90 ||
        latNum > 90 ||
        !Number.isFinite(lngNum) ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        toast.error("Premises coordinates must have valid Latitude (-90 to 90) and Longitude (-180 to 180).");
        return;
      }
      parsedPremisesCoords = { lat: latNum, lng: lngNum };
    }
    const nextRadiusMeters = clampPremisesRadius(premisesRadius);
    const shouldSyncPremises = premisesLoaded || premisesDirty;

    setSaving(true);
    try {
      const syncedTeam = team.map((member) => ({ ...member, name: member.name.trim() }));
      const cleanOwnerName = b.owner_name.trim();
      const cleanOwnerRole = ownerRole.trim();
      if (cleanOwnerName && cleanOwnerRole) {
        const ownerKey = cleanOwnerName.toLowerCase();
        const idx = syncedTeam.findIndex((m) => m.name.toLowerCase() === ownerKey);
        if (idx >= 0) {
          syncedTeam[idx] = { ...syncedTeam[idx]!, gender: b.owner_gender || syncedTeam[idx]!.gender, role: cleanOwnerRole };
        } else if (cleanOwnerRole.toLowerCase() !== "owner") {
          syncedTeam.unshift({ name: cleanOwnerName, gender: b.owner_gender, role: cleanOwnerRole });
        }
      }
      const saveRes = await saveSetup({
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
          profile: {
            ...(profileDraft ?? {}),
            description: (b.description ?? "").trim().slice(0, 1000),
            ...(shouldSyncPremises
              ? {
                  latitude: parsedPremisesCoords ? parsedPremisesCoords.lat : null,
                  longitude: parsedPremisesCoords ? parsedPremisesCoords.lng : null,
                  premises_radius_meters: nextRadiusMeters,
                }
              : {}),
          },
          ...(draftLocations.length
            ? {
                newLocations: draftLocations.map((l) => ({
                  name: l.name,
                  location_type: l.locationType,
                  address: l.address,
                  city: l.city,
                  state: l.state,
                  pin_code: l.pinCode,
                  country: l.country,
                  phone: l.phone,
                  maps_link: l.mapsLink,
                  coverage: l.coverage,
                })),
              }
            : {}),
          team: syncedTeam,
          services: services.map((service) => ({
            ...service,
            emoji: cleanServiceEmoji(service.emoji),
            name: service.name.trim(),
            service_type: normalizeServiceType(service.service_type),
            service_category: normalizeServiceCategory(service.service_category),
          })),
        },
      });
      // Save succeeded in DB — invalidate setup caches even if secondary updates fail below.
      await Promise.all([
        invalidateBusinessConfig(qc, b.id, ["setup"]),
        qc.invalidateQueries({ queryKey: ["business-premises", b.id] }),
        qc.invalidateQueries({ queryKey: ["manage-business", b.id] }),
      ]);
      const secondaryErrors: string[] = [];
      let linksOk = true;
      let guidanceOk = true;
      if (linksLoaded && !customLinksQuery.error) {
        const prevLinks = customLinksQuery.data ?? [];
        const linksKey = (rows: readonly CustomLinkRow[]) =>
          JSON.stringify(
            rows.map((l) => [
              l.title.trim(),
              l.url.trim(),
              l.link_type,
              l.custom_type,
              l.icon,
              l.is_public,
              l.is_active,
              l.open_in_new_tab,
            ]),
          );
        const linksChanged = linksKey(checkedLinks.cleaned) !== linksKey(prevLinks);
        if (linksChanged) {
          try {
            const { data: currentRows, error: fetchErr } = await supabase
              .from("business_custom_links")
              .select("id")
              .eq("business_id", b.id);
            if (fetchErr) throw new Error(`Couldn't read existing custom links: ${fetchErr.message}`);
            const prevIds = (currentRows ?? []).map((p) => p.id).filter((id): id is string => Boolean(id));
            const newIds: string[] = [];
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
              const { data: inserted, error: insErr } = await supabase
                .from("business_custom_links")
                .insert(rows)
                .select("id");
              if (insErr) throw new Error(`Couldn't save custom links: ${insErr.message}`);
              for (const r of inserted ?? []) newIds.push(r.id);
            }
            if (prevIds.length > 0) {
              const { error: delErr } = await supabase
                .from("business_custom_links")
                .delete()
                .eq("business_id", b.id)
                .in("id", prevIds);
              if (delErr) {
                if (newIds.length > 0) {
                  await supabase.from("business_custom_links").delete().eq("business_id", b.id).in("id", newIds);
                }
                throw new Error(`Couldn't replace previous custom links: ${delErr.message}`);
              }
            }
            setCustomLinks(checkedLinks.cleaned);
            setLinksLoaded(false);
            await qc.invalidateQueries({ queryKey: ["business-custom-links", b.id] });
            const refetched = await customLinksQuery.refetch();
            if (refetched.data) {
              setCustomLinks(refetched.data);
              setLinksLoaded(true);
            }
          } catch (linkErr) {
            linksOk = false;
            secondaryErrors.push(
              linkErr instanceof Error
                ? linkErr.message
                : "Couldn't save custom links.",
            );
          }
        }
      }
      if (aiGuidanceLoaded && aiGuidanceDirty) {
        try {
          const cleanGuidance: AiGuidanceDraft = {
            brand_voice: aiGuidance.brand_voice.trim().slice(0, 300),
            custom_instructions: aiGuidance.custom_instructions.trim().slice(0, 500),
          };
          const { error: guideErr } = await supabase
            .from("business_review_settings")
            .upsert(
              {
                business_id: b.id,
                brand_voice: cleanGuidance.brand_voice,
                custom_instructions: cleanGuidance.custom_instructions,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "business_id" },
            );
          if (guideErr) throw new Error(`Couldn't save custom AI instructions: ${guideErr.message}`);
          setAiGuidance(cleanGuidance);
          setAiGuidanceBaseline(JSON.stringify(cleanGuidance));
          await Promise.all([
            qc.invalidateQueries({ queryKey: ["setup-ai-guidance", b.id] }),
            qc.invalidateQueries({ queryKey: ["reply-settings", b.id] }),
            invalidateBusinessConfig(qc, b.id, ["ai_settings"]),
          ]);
        } catch (guideErr) {
          guidanceOk = false;
          secondaryErrors.push(
            guideErr instanceof Error
              ? guideErr.message
              : "Couldn't save custom AI instructions.",
          );
        }
      }
      if (!linksOk || !guidanceOk) {
        toast.error(`Core setup was saved, but some extra settings failed: ${secondaryErrors.join(" ")}`);
        if (saveRes?.locationWarning) toast.warning(saveRes.locationWarning);
        return;
      }
      const nextBState = shouldSyncPremises
        ? {
            ...b,
            latitude: parsedPremisesCoords ? parsedPremisesCoords.lat : null,
            longitude: parsedPremisesCoords ? parsedPremisesCoords.lng : null,
          }
        : b;
      setB(nextBState);
      setBaselines({
        b: JSON.stringify(nextBState),
        team: JSON.stringify(team),
        services: JSON.stringify(services),
        ownerRole,
      });
      if (shouldSyncPremises) {
        const nextLatStr = parsedPremisesCoords ? String(parsedPremisesCoords.lat) : "";
        const nextLngStr = parsedPremisesCoords ? String(parsedPremisesCoords.lng) : "";
        setPremisesLat(nextLatStr);
        setPremisesLng(nextLngStr);
        setPremisesRadius(nextRadiusMeters);
        setPremisesBaseline({ lat: nextLatStr, lng: nextLngStr, radius: nextRadiusMeters });
        setPremisesLoaded(true);
      }
      setAiFilled(false);
      setAiSummary([]);
      setProfileDraft(null);
      setDraftLocations([]);
      const locMsg =
        saveRes?.locationsAdded && saveRes.locationsAdded > 0
          ? ` (${saveRes.locationsAdded} new location${saveRes.locationsAdded === 1 ? "" : "s"} added)`
          : "";
      toast.success(
        business.setup_completed
          ? `Setup saved${locMsg}`
          : `Setup saved${locMsg}. Your QR codes are ready under “Locations & service areas”.`,
      );
      if (saveRes?.locationWarning) {
        toast.warning(saveRes.locationWarning);
      }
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

  const readiness = evaluateSetupReadiness({
    name: b.name,
    location: b.location,
    ownerName: b.owner_name,
    ownerGender: b.owner_gender,
    businessType: b.business_type,
    customBusinessTypeName: b.custom_business_type_name,
    phone: b.phone,
    whatsapp: b.whatsapp,
    teamCount: team.length,
    servicesCount: services.length,
    hasGoogleDestination: Boolean(b.google_place_id?.trim() || b.manual_review_url?.trim()),
  });
  const { essentialsOk, contactOk, missingEssentials, completedSteps } = readiness;
  const waCheck = parseWhatsAppNumber(b.whatsapp);
  const foodDietaryEnabled = usesFoodDietaryCategory({
    businessType: b.business_type,
    industryCategory: b.industry_category,
    services,
  });
  const discoveredModules = discoverOperationalModules(
    {
      businessType: b.business_type,
      industryCategory: b.industry_category,
      industrySubcategory: b.industry_subcategory,
      operatingStructures: b.operating_structures,
      services,
      toolOverrides: b.tool_overrides,
    },
    8,
  );

  const parsedPremisesLat = premisesLat.trim() === "" ? null : Number(premisesLat);
  const parsedPremisesLng = premisesLng.trim() === "" ? null : Number(premisesLng);
  const hasPremisesPin = hasValidCoords(parsedPremisesLat, parsedPremisesLng);
  const radiusOptions = [...new Set([...PREMISES_RADIUS_PRESETS, premisesRadius])].sort(
    (a, c) => a - c,
  );

  const infoDirty =
    b.name !== baseB.name ||
    b.location !== baseB.location ||
    (b.description ?? "") !== (baseB.description ?? "") ||
    b.business_type !== baseB.business_type ||
    b.custom_business_type_name !== baseB.custom_business_type_name ||
    (b.industry_category ?? "") !== (baseB.industry_category ?? "") ||
    (b.industry_subcategory ?? "") !== (baseB.industry_subcategory ?? "") ||
    (b.industry_item ?? "") !== (baseB.industry_item ?? "") ||
    b.custom_subcategory !== baseB.custom_subcategory ||
    JSON.stringify(b.business_models) !== JSON.stringify(baseB.business_models) ||
    JSON.stringify(b.operating_structures) !== JSON.stringify(baseB.operating_structures) ||
    b.google_place_id !== baseB.google_place_id ||
    b.manual_review_url !== baseB.manual_review_url ||
    b.owner_name !== baseB.owner_name ||
    b.owner_gender !== baseB.owner_gender ||
    b.is_gender_specific !== baseB.is_gender_specific ||
    ownerRole !== baselines.ownerRole ||
    premisesDirty;
  const logoDirty = b.logo_url !== baseB.logo_url;
  const teamDirty = JSON.stringify(team) !== baselines.team;
  const servicesDirty = JSON.stringify(services) !== baselines.services;
  const contactDirty =
    b.phone !== baseB.phone ||
    b.phone2 !== baseB.phone2 ||
    b.phone3 !== baseB.phone3 ||
    b.whatsapp !== baseB.whatsapp ||
    b.facebook !== baseB.facebook ||
    b.instagram !== baseB.instagram ||
    b.youtube !== baseB.youtube ||
    b.twitter !== baseB.twitter ||
    b.linkedin !== baseB.linkedin ||
    b.maps_direction_link !== baseB.maps_direction_link ||
    customLinksDirty;

  const navSectionMeta: Record<string, { complete?: boolean; dirty?: boolean }> = {
    "setup-ai": { complete: aiFilled || hasQueuedAi, dirty: aiFilled || hasQueuedAi },
    "setup-info": { complete: essentialsOk, dirty: infoDirty },
    "setup-logo": { complete: Boolean(b.logo_url?.trim()), dirty: logoDirty },
    "setup-team": { complete: team.length > 0, dirty: teamDirty },
    "setup-services": { complete: services.length > 0, dirty: servicesDirty },
    "setup-ai-rules": {
      complete: Boolean(aiGuidance.brand_voice.trim() || aiGuidance.custom_instructions.trim()),
      dirty: aiGuidanceDirty,
    },
    "setup-contact": { complete: contactOk, dirty: contactDirty },
    "setup-review": {
      complete: Boolean(
        b.google_place_id?.trim() || b.manual_review_url?.trim() || b.setup_completed,
      ),
    },
    "setup-locations": {
      complete: hasPremisesPin || Boolean(b.location.trim()),
      dirty: draftLocations.length > 0,
    },
    "setup-theme": {},
    "setup-danger": {},
  };

  const teamTerm = teamSearch.trim().toLowerCase();
  const isTeamFiltered = Boolean(teamTerm) || teamGenderFilter !== "all";
  const filteredTeam = team
    .map((member, index) => ({ member, index }))
    .filter(({ member }) => {
      if (teamGenderFilter !== "all" && member.gender !== teamGenderFilter) return false;
      if (!teamTerm) return true;
      return (
        member.name.toLowerCase().includes(teamTerm) ||
        member.role.toLowerCase().includes(teamTerm)
      );
    });

  const serviceTerm = serviceSearch.trim().toLowerCase();
  const isServiceFiltered = Boolean(serviceTerm) || serviceTypeFilter !== "all";
  const filteredServices = services
    .map((service, index) => ({ service, index }))
    .filter(({ service }) => {
      if (serviceTypeFilter !== "all" && service.service_type !== serviceTypeFilter) return false;
      if (!serviceTerm) return true;
      return [service.name, service.description, service.sub_services.join(" ")].some((v) =>
        v.toLowerCase().includes(serviceTerm),
      );
    });

  async function capturePremisesGps() {
    setGpsBusy(true);
    try {
      const gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000 });
      setPremisesLat(String(gps.lat));
      setPremisesLng(String(gps.lng));
      toast.success(`GPS coordinates captured (±${gps.accuracy}m accuracy)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not capture current GPS location.");
    } finally {
      setGpsBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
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
            {business.setup_completed && (
              <Button asChild size="sm" variant="outline">
                <a
                  href={`/r/${b.id}`}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open live review page (/r/${b.id})`}
                >
                  <ExternalLink className="size-3.5" aria-hidden /> Open Live Review Page
                </a>
              </Button>
            )}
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
            style={{ width: `${readiness.percent}%` }}
          />
        </div>
        {discoveredModules.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
            <span className="mr-1 text-[11px] font-medium text-muted-foreground">
              Active modules for this setup:
            </span>
            {discoveredModules.map((mod) =>
              onOpenTab ? (
                <button
                  key={mod.key}
                  type="button"
                  onClick={() => onOpenTab(mod.key)}
                  title={mod.reason}
                  className="inline-flex min-h-8 items-center rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {mod.label}
                </button>
              ) : (
                <Badge key={mod.key} variant="outline" className="text-[11px] font-normal">
                  {mod.label}
                </Badge>
              ),
            )}
          </div>
        )}
      </div>

      {/* Sticky Section Jump Navigation */}
      <nav
        aria-label="Setup sections"
        className="glass sticky top-[var(--app-header-h,4rem)] z-20 flex gap-1.5 overflow-x-auto rounded-xl p-2"
      >
        {SETUP_NAV.map((item) => {
          const meta = navSectionMeta[item.id];
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {meta?.complete !== undefined && (
                <span
                  className={`size-2 shrink-0 rounded-full ${
                    meta.complete ? "bg-success" : "bg-muted-foreground/35"
                  }`}
                  title={meta.complete ? "Completed" : "Needs details"}
                  aria-hidden
                />
              )}
              <span>{item.label}</span>
              {meta?.dirty && (
                <span
                  className="size-2 shrink-0 rounded-full bg-warning"
                  title="Unsaved changes"
                  aria-label={`${item.label} has unsaved changes`}
                />
              )}
            </a>
          );
        })}
      </nav>

      {/* AI Assistant */}
      <Section
        id="setup-ai"
        icon={Sparkles}
        title="AI business assistant"
        description="Describe what you sell, your team, branches/service areas, address, contact numbers, social links, and speciality. AI drafts your complete setup so you can review and save."
      >
        <Textarea
          rows={5}
          maxLength={5000}
          placeholder="e.g. Describe your business name, industry, main services or products with their items/variants, team members with their actual roles (Founder, Manager, Specialist, etc.), branches or service areas, street address & country, phones, WhatsApp, website, email, social links, and Google review link…"
          value={aiSetupPrompt}
          onChange={(e) => setAiSetupPrompt(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {aiSetupPrompt.trim().length}/50 characters minimum · Existing links &amp; fields not mentioned are kept
          </span>
          <div className="flex flex-wrap gap-2">
            <VoiceInput onText={(t) => setAiSetupPrompt((d) => (d ? `${d} ${t}` : t))} />
            <Button type="button" variant="hero" onClick={runAi} disabled={aiBusy}>
              {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}{" "}
              {aiBusy ? "Drafting…" : "Draft my setup"}
            </Button>
          </div>
        </div>
        {aiSummary.length > 0 && (
          <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
            <p className="text-xs font-semibold text-primary">
              Drafted sections (review below and click Save setup to apply):
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {aiSummary.map((item) => (
                <Badge key={item} variant="secondary" className="font-normal">
                  {item}
                </Badge>
              ))}
            </div>
          </div>
        )}
        {profileDraft && (
          <div className="mt-3 grid gap-3 rounded-xl border border-border bg-surface-alt/40 p-4 sm:grid-cols-2">
            <div className="flex items-center justify-between sm:col-span-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Profile &amp; address details to save on Save setup
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setProfileDraft(null)}>
                Skip these
              </Button>
            </div>
            {profileDraft.website !== undefined && (
              <Field label="Website">
                <Input
                  value={profileDraft.website}
                  onChange={(e) => setProfileDraft({ ...profileDraft, website: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.business_email !== undefined && (
              <Field label="Business email">
                <Input
                  type="email"
                  value={profileDraft.business_email}
                  onChange={(e) => setProfileDraft({ ...profileDraft, business_email: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.address !== undefined && (
              <Field label="Street address" className="sm:col-span-2">
                <Input
                  value={profileDraft.address}
                  onChange={(e) => setProfileDraft({ ...profileDraft, address: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.city !== undefined && (
              <Field label="City">
                <Input
                  value={profileDraft.city}
                  onChange={(e) => setProfileDraft({ ...profileDraft, city: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.state !== undefined && (
              <Field label="State / Province">
                <Input
                  value={profileDraft.state}
                  onChange={(e) => setProfileDraft({ ...profileDraft, state: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.postal_code !== undefined && (
              <Field label="Postal / ZIP / PIN">
                <Input
                  value={profileDraft.postal_code}
                  onChange={(e) => setProfileDraft({ ...profileDraft, postal_code: e.target.value })}
                />
              </Field>
            )}
            {profileDraft.country !== undefined && (
              <Field label="Country">
                <Input
                  value={profileDraft.country}
                  onChange={(e) => setProfileDraft({ ...profileDraft, country: e.target.value })}
                />
              </Field>
            )}
          </div>
        )}
        {draftLocations.length > 0 && (
          <div className="mt-3 space-y-2 rounded-xl border border-border bg-surface-alt/40 p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                New locations &amp; service areas to add on Save setup ({draftLocations.length})
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setDraftLocations([])}>
                Clear list
              </Button>
            </div>
            <div className="space-y-2">
              {draftLocations.map((loc, idx) => (
                <div
                  key={`${loc.name}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{loc.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {locationTypeLabel(loc.locationType)}
                      {[loc.city, loc.state, loc.country].filter(Boolean).length
                        ? ` · ${[loc.city, loc.state, loc.country].filter(Boolean).join(", ")}`
                        : ""}
                      {loc.coverage.length ? ` · Covers: ${loc.coverage.join(", ")}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove drafted location"
                    onClick={() => setDraftLocations(draftLocations.filter((_, j) => j !== idx))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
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
            <div className="relative z-30 sm:col-span-2">
              <BusinessLocationSearch
                search={searchPlace}
                reverse={reversePlace}
                onSelect={(l) => {
                  set("location", shortPlace(l));
                  setPremisesLat(l.latitude.toFixed(6));
                  setPremisesLng(l.longitude.toFixed(6));
                }}
                onClear={() => {
                  setPremisesLat("");
                  setPremisesLng("");
                }}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Fills “Location” and sets your Business Premises Pin below. Full street address and
                time zone are in Business profile.
              </p>
            </div>
            <div className="sm:col-span-2 space-y-3 rounded-2xl border border-border bg-surface-alt/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
                    <h4 className="text-sm font-semibold">
                      Business Premises Pin &amp; Geofence Radius
                    </h4>
                    <Badge variant="secondary" className="text-[11px]">
                      Single Source of Truth
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Table Orders, Staff Attendance, and Loyalty Check-ins strictly verify against
                    these Business Setup coordinates only.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={gpsBusy}
                    onClick={() => void capturePremisesGps()}
                  >
                    {gpsBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="size-3.5" />
                    )}
                    Use current GPS location
                  </Button>
                  {(premisesLat.trim() || premisesLng.trim()) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPremisesLat("");
                        setPremisesLng("");
                      }}
                    >
                      Clear pin
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Latitude">
                  <Input
                    inputMode="decimal"
                    placeholder="e.g. 17.385044"
                    value={premisesLat}
                    onChange={(e) => setPremisesLat(e.target.value)}
                  />
                </Field>
                <Field label="Longitude">
                  <Input
                    inputMode="decimal"
                    placeholder="e.g. 78.486671"
                    value={premisesLng}
                    onChange={(e) => setPremisesLng(e.target.value)}
                  />
                </Field>
                <Field label="Geofence radius">
                  <Select
                    value={String(premisesRadius)}
                    onValueChange={(v) => setPremisesRadius(clampPremisesRadius(Number(v)))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {radiusOptions.map((r) => (
                        <SelectItem key={r} value={String(r)}>
                          {r} m
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {premisesQuery.isError && (
                <p className="text-xs text-destructive">
                  Could not load saved geofence radius right now.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void premisesQuery.refetch()}
                  >
                    Retry
                  </button>
                </p>
              )}
              {hasPremisesPin && parsedPremisesLat != null && parsedPremisesLng != null && (
                <div className="space-y-1.5">
                  <LocationPickerMap
                    latitude={parsedPremisesLat}
                    longitude={parsedPremisesLng}
                    onMove={(lat, lng) => {
                      setPremisesLat(lat.toFixed(6));
                      setPremisesLng(lng.toFixed(6));
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    Drag or click the map to fine-tune the exact premises pin, then click Save
                    setup.
                  </p>
                </div>
              )}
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
            <Field label="Primary contact / owner name *">
              <Input
                value={b.owner_name}
                maxLength={100}
                onChange={(e) => set("owner_name", e.target.value)}
              />
            </Field>
            <Field label="Gender *">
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
            <Field
              label="Role / title (custom)"
              hint="Any role — e.g. Founder, Director, Manager, Doctor, or Owner. Synced to your team list so reviews never force 'Owner'."
              className="sm:col-span-2"
            >
              <Input
                list="primary-role-options"
                maxLength={100}
                value={ownerRole}
                placeholder="Owner, Founder, Managing Partner, Director, Manager, or any custom role"
                onChange={(e) => setOwnerRole(e.target.value)}
              />
              <datalist id="primary-role-options">
                {[...new Set(["Owner", "Founder", "Co-Founder", "Managing Partner", "Director", "Proprietor", "General Manager", "Manager", ...typeInfo.roles])].map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </Field>
            <Field
              label="Complete business description"
              hint={`${(b.description ?? "").length}/1000 · Used automatically alongside your services by CRM AI Assistant, AI Studio, AI Chat, Content Studio, and reviews.`}
              className="sm:col-span-2"
            >
              <Textarea
                rows={4}
                maxLength={1000}
                value={b.description ?? ""}
                placeholder="Summarize everything your business offers, who you serve, your specialty, service areas, hours, and what makes your team stand out…"
                onChange={(e) => set("description", e.target.value)}
              />
              <div className="mt-1 flex justify-end">
                <VoiceInput onText={(t) => set("description", ((b.description ? `${b.description} ${t}` : t)).slice(0, 1000))} />
              </div>
            </Field>
          </div>

          <div className="space-y-4 border-t border-border/60 pt-5">
            <div>
              <h4 className="text-sm font-semibold">Industry &amp; business model</h4>
              <p className="text-xs text-muted-foreground">
                Pick what best describes your business — we automatically set up matching team
                roles, service ideas, and recommended modules.
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-surface-alt/40 p-4">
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
            <div className="rounded-xl border border-border/80 bg-background px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <CategoryIcon id={typeInfo.id} className="size-4 shrink-0 text-primary" />
                  <span className="text-muted-foreground">Auto-selected setup preset:</span>
                  <span className="truncate font-semibold text-foreground">{typeInfo.label}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-7 text-xs"
                  onClick={() => setPresetOpen((v) => !v)}
                >
                  {presetOpen || b.business_type === "custom" ? "Hide preset options" : "Change preset"}
                </Button>
              </div>
              {(presetOpen || b.business_type === "custom") && (
                <div className="mt-3 grid gap-3 border-t border-border/60 pt-3 sm:grid-cols-2">
                  <Field
                    label="Tools &amp; suggestions based on *"
                    hint="Override only if your business fits a different module preset."
                  >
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
                        placeholder="e.g. Endocrine & Diabetes Clinic"
                        onChange={(e) => set("custom_business_type_name", e.target.value)}
                      />
                    </Field>
                  )}
                </div>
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
            <div className="rounded-xl border border-border bg-surface-alt/40 p-3.5">
              <label className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <span className="text-sm font-medium">Different services for men and women?</span>
                  <p className="text-xs text-muted-foreground">
                    Adds an optional Men&apos;s / Women&apos;s / Show all filter on your review page without hiding your rating stars.
                  </p>
                </div>
                <Switch
                  className="shrink-0"
                  checked={b.is_gender_specific}
                  onCheckedChange={(v) => set("is_gender_specific", v)}
                />
              </label>
              {b.is_gender_specific && (() => {
                const counts = services.reduce(
                  (acc, svc) => {
                    acc[classifyServiceGender(svc)]++;
                    return acc;
                  },
                  { male: 0, female: 0, kids: 0, unisex: 0, general: 0 },
                );
                return (
                  <p className="mt-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                    Auto-detected:{" "}
                    <strong className="text-foreground">{counts.male}</strong> Men&apos;s ·{" "}
                    <strong className="text-foreground">{counts.female}</strong> Women&apos;s ·{" "}
                    <strong className="text-foreground">{counts.kids}</strong> Kids ·{" "}
                    <strong className="text-foreground">{counts.unisex}</strong> Unisex ·{" "}
                    <strong className="text-foreground">{counts.general}</strong> General.
                    When a customer picks Men&apos;s or Women&apos;s, only the other gender&apos;s services are hidden — Unisex, shared General services, and all Kids (including Boys &amp; Girls) services stay visible for both. Staff shown to customers is also filtered strictly to the selected gender for safety (keep each team member&apos;s gender set).
                  </p>
                );
              })()}
            </div>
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
          <div className="grid gap-2 justify-items-center">
            <div className="grid size-24 place-items-center overflow-hidden rounded-2xl border border-border bg-card p-1.5">
              {b.logo_url ? (
                <img src={b.logo_url} alt="Logo preview" className="h-full w-full object-contain" />
              ) : (
                <CategoryIcon id={typeInfo.id} className="size-10 text-primary/70" />
              )}
            </div>
            {b.logo_url && (
              <LogoAdjustButton
                logoUrl={b.logo_url}
                label="Adjust logo"
                size="sm"
                variant="outline"
                onApply={(adjustedDataUrl) => {
                  set("logo_url", adjustedDataUrl);
                  toast.success("Logo adjusted — click Save setup to publish everywhere");
                }}
              />
            )}
          </div>
          <div className="grid gap-3">
            <MediaUploader
              businessId={business.id}
              category="logo"
              label="Upload business logo"
              urlPlaceholder="Or paste https:// logo link (square PNG/WebP looks sharpest)"
              value={b.logo_url || ""}
              onUploaded={(a) => set("logo_url", a.url)}
              onClear={() => set("logo_url", "")}
            />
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
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  aria-label="Search team members"
                  placeholder="Search team by name or role…"
                  className="h-8 pl-8 pr-7 text-xs"
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                />
                {teamSearch && (
                  <button
                    type="button"
                    aria-label="Clear team search"
                    onClick={() => setTeamSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <select
                aria-label="Filter team by gender"
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={teamGenderFilter}
                onChange={(e) => setTeamGenderFilter(e.target.value)}
              >
                <option value="all">All genders</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            {isTeamFiltered && (
              <p className="text-[11px] text-muted-foreground">
                Showing {filteredTeam.length} of {team.length} team members · Clear search/filter to
                reorder
              </p>
            )}
            {filteredTeam.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
                <span>No team members match your filter.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setTeamSearch("");
                    setTeamGenderFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTeam.map(({ member: m, index: i }) => (
                  <div
                    key={i}
                    className="grid min-w-0 gap-2 rounded-xl border border-border bg-surface-alt/40 p-3 lg:grid-cols-[minmax(0,1.2fr)_9rem_minmax(0,1fr)_auto] lg:items-center"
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
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isTeamFiltered || i === 0}
                        title={isTeamFiltered ? "Clear filter to reorder" : "Move up"}
                        aria-label={`Move ${m.name || "member"} up`}
                        onClick={() => setTeam((prev) => moveItem(prev, i, -1))}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isTeamFiltered || i === team.length - 1}
                        title={isTeamFiltered ? "Clear filter to reorder" : "Move down"}
                        aria-label={`Move ${m.name || "member"} down`}
                        onClick={() => setTeam((prev) => moveItem(prev, i, 1))}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Remove member"
                        onClick={() => setTeam(team.filter((_, j) => j !== i))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="mt-4 grid min-w-0 gap-2 rounded-xl border border-dashed border-border p-3 lg:grid-cols-[minmax(0,1.2fr)_9rem_minmax(0,1fr)_auto]">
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
          <Button type="button" variant="hero" onClick={addMember}>
            <Plus /> Add
          </Button>
        </div>
      </Section>

      {/* Services & Products */}
      <Section
        id="setup-services"
        icon={Layers}
        title={`${foodDietaryEnabled ? "Menu Categories & Dishes" : "Services & Products"} (${services.length})`}
        description="Highlight your main services, products, or packages and sub-items so quotes, bookings, catalogue, and AI stay in sync."
        badge={aiFilled}
      >
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-alt/40 p-3">
          <span className="text-xs font-semibold text-foreground">Quick starter packs:</span>
          {starterPacksForBusinessType(b.business_type)
            .slice(0, 4)
            .map((pack) => (
              <Button
                key={pack.id}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                onClick={() => {
                  const res = mergeStarterPack(services, pack, (def) => ({
                    emoji: DEFAULT_SERVICE_EMOJI,
                    name: def.name,
                    description: "",
                    service_type: def.service_type,
                    service_category: def.service_category,
                    sub_services: [...def.sub_services],
                  }));
                  if (res.addedServices === 0 && res.addedSubs === 0) {
                    toast.info(`${pack.label} items are already in your list.`);
                    return;
                  }
                  setServices(res.next);
                  toast.success(
                    `Added ${res.addedServices} service${res.addedServices === 1 ? "" : "s"} & ${res.addedSubs} sub-item${res.addedSubs === 1 ? "" : "s"} from ${pack.label}. Remember to save.`,
                  );
                }}
              >
                <Plus className="size-3" /> {pack.label}
              </Button>
            ))}
        </div>
        {services.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No services added yet. Add a service below or use the AI business assistant above.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  aria-label="Search services"
                  placeholder="Search services, descriptions or sub-items…"
                  className="h-8 pl-8 pr-7 text-xs"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                />
                {serviceSearch && (
                  <button
                    type="button"
                    aria-label="Clear service search"
                    onClick={() => setServiceSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <select
                aria-label="Filter services by type"
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={serviceTypeFilter}
                onChange={(e) =>
                  setServiceTypeFilter(e.target.value as "all" | "repeat" | "one-time")
                }
              >
                <option value="all">All types</option>
                <option value="repeat">Repeat</option>
                <option value="one-time">One-time</option>
              </select>
            </div>
            {isServiceFiltered && (
              <p className="text-[11px] text-muted-foreground">
                Showing {filteredServices.length} of {services.length} services · Clear search/filter
                to reorder
              </p>
            )}
            {filteredServices.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
                <span>No services match your filter.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setServiceSearch("");
                    setServiceTypeFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredServices.map(({ service: s, index: i }) => {
                  const upd = (patch: Partial<Service>) =>
                    setServices(services.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  const showFoodCategory =
                    foodDietaryEnabled ||
                    s.service_category === "Veg" ||
                    s.service_category === "Non-Veg";
                  return (
                    <div
                      key={i}
                      className="grid gap-2.5 rounded-xl border border-border bg-surface-alt/40 p-3.5"
                    >
                      <div
                        className={`grid min-w-0 gap-2 lg:items-center ${
                          showFoodCategory
                            ? "lg:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem_auto]"
                            : "lg:grid-cols-[minmax(0,1fr)_8.5rem_auto]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="grid h-9 w-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary"
                            title="Icon chosen from the service name"
                          >
                            <ServiceIcon name={s.name} className="size-4" />
                          </span>
                          <Input
                            value={s.name}
                            placeholder="Service name"
                            aria-label="Service name"
                            className="min-w-0 flex-1"
                            onChange={(e) => upd({ name: e.target.value })}
                          />
                        </div>
                        <Select value={s.service_type} onValueChange={(v) => upd({ service_type: v })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="repeat">Repeat</SelectItem>
                            <SelectItem value="one-time">One-time</SelectItem>
                          </SelectContent>
                        </Select>
                        {showFoodCategory && (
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
                        )}
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isServiceFiltered || i === 0}
                            title={isServiceFiltered ? "Clear filter to reorder" : "Move up"}
                            aria-label={`Move ${s.name || "service"} up`}
                            onClick={() => setServices((prev) => moveItem(prev, i, -1))}
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isServiceFiltered || i === services.length - 1}
                            title={isServiceFiltered ? "Clear filter to reorder" : "Move down"}
                            aria-label={`Move ${s.name || "service"} down`}
                            onClick={() => setServices((prev) => moveItem(prev, i, 1))}
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-destructive"
                            aria-label="Remove service"
                            onClick={() => setServices(services.filter((_, j) => j !== i))}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          value={s.description}
                          placeholder="Short description"
                          aria-label="Description"
                          onChange={(e) => upd({ description: e.target.value })}
                        />
                        <SubServicesInput
                          items={s.sub_services}
                          onChange={(next) => upd({ sub_services: next })}
                        />
                      </div>
                      {b.is_gender_specific && (() => {
                        const gTag = classifyServiceGender(s);
                        const applyTag = (target: "general" | "unisex" | "male" | "female" | "kids") => {
                          const stripped = s.name
                            .replace(/^(?:men'?s|mens|gents'?|women'?s|womens|ladies'?|kids'?|child(?:ren)?'?s|boys'?|girls'?|unisex)\s+/i, "")
                            .trim();
                          const base = stripped || s.name.trim();
                          const nextName =
                            target === "male"
                              ? `Men's ${base}`
                              : target === "female"
                                ? `Women's ${base}`
                                : target === "kids"
                                  ? `Kids ${base}`
                                  : target === "unisex"
                                    ? `Unisex ${base}`
                                    : base;
                          upd({ name: nextName.slice(0, 120) });
                        };
                        return (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="text-muted-foreground">Audience:</span>
                            {(
                              [
                                ["general", "General"],
                                ["unisex", "Unisex"],
                                ["male", "Men's"],
                                ["female", "Women's"],
                                ["kids", "Kids"],
                              ] as const
                            ).map(([val, text]) => (
                              <button
                                key={val}
                                type="button"
                                aria-pressed={gTag === val}
                                onClick={() => applyTag(val)}
                                className={`inline-flex min-h-8 items-center rounded-full border px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                  gTag === val
                                    ? "border-primary bg-primary/15 text-foreground"
                                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                                }`}
                              >
                                {text}
                              </button>
                            ))}
                          </div>
                        );
                      })()}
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
          </div>
        )}
        <div className="mt-4 grid gap-2.5 rounded-xl border border-dashed border-border p-3.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {foodDietaryEnabled ? "Add menu category / item" : "Add new service or product"}
          </p>
          <div
            className={`grid gap-2 ${
              foodDietaryEnabled
                ? "lg:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem]"
                : "lg:grid-cols-[minmax(0,1fr)_8.5rem]"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="grid h-9 w-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary"
                title="Icon chosen from the service name"
              >
                <ServiceIcon name={newService.name} className="size-4" />
              </span>
              <Input
                placeholder={foodDietaryEnabled ? "Category or item name *" : "Service or product name *"}
                maxLength={120}
                className="min-w-0 flex-1"
                value={newService.name}
                onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && addService()}
              />
            </div>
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
            {foodDietaryEnabled && (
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
            )}
          </div>
          <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Input
              placeholder="Short description (optional)"
              value={newService.description}
              onChange={(e) => setNewService({ ...newService, description: e.target.value })}
            />
            <Input
              placeholder={foodDietaryEnabled ? "Dishes / variants, comma separated" : "Sub-services, items or variants, comma separated"}
              value={newService.subs}
              onChange={(e) => setNewService({ ...newService, subs: e.target.value })}
            />
            <Button type="button" variant="hero" onClick={addService}>
              <Plus /> Add
            </Button>
          </div>
        </div>
      </Section>

      {/* Custom AI Behavior */}
      <Section
        id="setup-ai-rules"
        icon={Brain}
        title="How AI should work for your business"
        description="Set your brand voice and custom rules once. CRM AI Assistant, AI Studio, AI Chat, Content Studio, and review tools all use this alongside your business description and services."
        right={
          onOpenTab ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenTab("ai")}>
              Review AI settings
            </Button>
          ) : undefined
        }
      >
        {aiGuidanceQuery.error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="text-destructive">Custom AI instructions couldn&apos;t be loaded.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void aiGuidanceQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : !aiGuidanceLoaded ? (
          <div className="h-28 animate-pulse rounded-xl bg-surface-alt/60" />
        ) : (
          <div className="space-y-4">
            <Field
              label="Brand voice (optional)"
              hint={`${aiGuidance.brand_voice.length}/300 · Describe how your business sounds — e.g. warm, consultative, family-run, concise, or formal.`}
            >
              <Input
                maxLength={300}
                value={aiGuidance.brand_voice}
                placeholder="e.g. Warm, consultative, trustworthy, simple English"
                onChange={(e) => setAiGuidance((x) => ({ ...x, brand_voice: e.target.value }))}
              />
            </Field>
            <Field
              label="Custom AI instructions (optional)"
              hint={`${aiGuidance.custom_instructions.length}/500 · Private to your business — customers never see this. Guides tone, workflow, and focus across AI modules without overriding honesty, facts-only, or consent rules.`}
            >
              <Textarea
                rows={4}
                maxLength={500}
                value={aiGuidance.custom_instructions}
                placeholder="e.g. Always keep WhatsApp drafts short and polite. Highlight our doorstep service and verified staff. Never offer discounts or invent pricing. Invite leads to book a quick call."
                onChange={(e) => setAiGuidance((x) => ({ ...x, custom_instructions: e.target.value }))}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground">Quick toggle:</span>
              {AI_GUIDANCE_CHIPS.map((chipText) => {
                const active = aiGuidance.custom_instructions.toLowerCase().includes(chipText.toLowerCase());
                return (
                  <button
                    key={chipText}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setAiGuidance((x) => {
                        const escaped = chipText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                        const removeRe = new RegExp(`(?:^|\\s+)${escaped}(?=\\s|$)`, "i");
                        if (removeRe.test(x.custom_instructions)) {
                          return {
                            ...x,
                            custom_instructions: x.custom_instructions
                              .replace(removeRe, " ")
                              .replace(/\s{2,}/g, " ")
                              .trim(),
                          };
                        }
                        const base = x.custom_instructions.trim();
                        const next = base ? `${base} ${chipText}` : chipText;
                        if (next.length > 500) {
                          toast.warning(`Not enough space left (${x.custom_instructions.length}/500 characters). Shorten the text first.`);
                          return x;
                        }
                        return { ...x, custom_instructions: next };
                      })
                    }
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/20"
                        : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {chipText}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Section>

      {/* Contact & Social */}
      <Section
        id="setup-contact"
        icon={Phone}
        title="Contact &amp; social"
        description="Phone numbers, WhatsApp, social profiles, and custom links shown to customers."
      >
        <div className="space-y-6">
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Field label="Primary phone" hint="Shown with Call &amp; Copy buttons.">
              <Input
                type="tel"
                maxLength={20}
                value={b.phone}
                placeholder="+1 555 010 1234"
                onChange={(e) => set("phone", e.target.value)}
              />
            </Field>
            <Field label="WhatsApp number" hint="Include country code (e.g. +1, +44, +91).">
              <div className="space-y-1.5">
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={20}
                  value={b.whatsapp}
                  placeholder="+1 555 010 1234"
                  aria-invalid={!waCheck.ok}
                  onChange={(e) => set("whatsapp", e.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    disabled={!b.phone.trim()}
                    onClick={() => {
                      const raw = b.phone.trim();
                      if (!raw) return;
                      const parsed = parseWhatsAppNumber(raw);
                      set("whatsapp", parsed.ok ? parsed.value : whatsappFieldValue(raw));
                      toast.success("Copied primary phone to WhatsApp");
                    }}
                  >
                    Same as Primary Phone
                  </Button>
                </div>
              </div>
              {!waCheck.ok && (
                <p className="text-xs font-medium text-destructive">
                  Enter a valid WhatsApp phone number, not a URL.
                </p>
              )}
            </Field>
          </div>

          <div className="space-y-3">
            {(showPhone2 || showPhone3) && (
              <div className="grid items-start gap-3 sm:grid-cols-2">
                {showPhone2 && (
                  <Field label="Additional phone 1">
                    <div className="flex items-center gap-2">
                      <Input
                        type="tel"
                        maxLength={20}
                        value={b.phone2}
                        placeholder="+1 555 010 5678"
                        onChange={(e) => set("phone2", e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label="Remove additional phone 1"
                        onClick={() => {
                          if (showPhone3) {
                            setB((x) => ({ ...x, phone2: x.phone3, phone3: "" }));
                            setShowPhone3(false);
                          } else {
                            setB((x) => ({ ...x, phone2: "" }));
                            setShowPhone2(false);
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </Field>
                )}
                {showPhone3 && (
                  <Field label="Additional phone 2">
                    <div className="flex items-center gap-2">
                      <Input
                        type="tel"
                        maxLength={20}
                        value={b.phone3}
                        placeholder="+1 555 010 9012"
                        onChange={(e) => set("phone3", e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label="Remove additional phone 2"
                        onClick={() => {
                          setB((x) => ({ ...x, phone3: "" }));
                          setShowPhone3(false);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </Field>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {(!showPhone2 || !showPhone3) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!showPhone2) setShowPhone2(true);
                    else setShowPhone3(true);
                  }}
                >
                  <Plus className="size-4" /> Add additional phone number
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Maximum 2 additional phone numbers added (3 total).
                </span>
              )}
            </div>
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

          <CustomLinksEditor links={customLinks} onChange={setCustomLinks} />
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
          listingLink={b.maps_direction_link ?? ""}
          placeId={b.google_place_id ?? ""}
          phones={[b.phone ?? "", b.phone2 ?? "", b.phone3 ?? ""]}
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
            type="button"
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
            type="button"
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
            type="button"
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
                setShowPhone2(false);
                setShowPhone3(false);
              }
            }}
          >
            Clear contact &amp; social
          </Button>
        </div>
      </Section>

      {/* Clean Sticky Save Bar */}
      <div className="glass sticky bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3 shadow-lg lg:bottom-0">
        <div className="min-w-0 space-y-1 text-xs sm:text-sm">
          {missingEssentials.length > 0 ? (
            <p className="font-medium text-destructive">Required: {missingEssentials.join(", ")}</p>
          ) : (
            <p className="text-muted-foreground">
              {team.length} team · {services.length} services
              {hasUnsavedChanges ? " · Unsaved changes" : " · Ready to save"}
            </p>
          )}
          {hasQueuedAi && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="info" className="gap-1 font-normal">
                <Sparkles className="size-3" aria-hidden />
                Queued AI Assistant changes:
                {queuedProfileKeys.length > 0
                  ? ` ${queuedProfileKeys.length} profile field${queuedProfileKeys.length === 1 ? "" : "s"}`
                  : ""}
                {queuedProfileKeys.length > 0 && draftLocations.length > 0 ? " +" : ""}
                {draftLocations.length > 0
                  ? ` ${draftLocations.length} location${draftLocations.length === 1 ? "" : "s"}`
                  : ""}
              </Badge>
              <a
                href="#setup-ai"
                className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
              >
                Review
              </a>
            </div>
          )}
        </div>
        <Button type="button" variant="hero" size="lg" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Save setup
        </Button>
      </div>
    </div>
  );
}
