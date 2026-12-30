// Dedicated Business Dashboard section: Public Review Page Design.
// Lets business owners preview, select, customize and activate any of the 10 public review page styles
// (with optional location-specific style inheritance/overrides and One-Click Review management). Persisted safely in review_journeys.config.pageDesign
// with zero DB migrations and full RLS/tenant isolation.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  Eye,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  Mic,
  Monitor,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  X,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReviewWriter } from "@/components/review/ReviewWriter";
import { StarPicker } from "@/components/review/StarPicker";
import { DEFAULT_WRITER_OPTIONS, writerDefaults, type WriterOptions } from "@/components/review/ReviewOptions";
import { supabase } from "@/integrations/supabase/client";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { parseJourney } from "@/lib/review-journey";
import {
  ALLOWED_REVIEW_FONTS,
  cleanOrderKeyword,
  ANIMATION_PRESETS,
  ANIMATION_SPEEDS,
  BACKGROUND_MODES,
  BUTTON_STYLES,
  CARD_STYLES,
  categoryDefaultStyle,
  DEFAULT_CUSTOM_DESIGN,
  DEFAULT_ONE_CLICK_CONFIG,
  DEFAULT_ORDER_KEYWORD_SUGGESTIONS,
  DEFAULT_ORDER_REVIEW_CONFIG,
  DEFAULT_PAGE_DESIGN,
  getStyleMeta,
  ONE_CLICK_PRESETS_MAX,
  ORDER_REVIEW_BEHAVIORS,
  ORDER_REVIEW_KEYWORDS_MAX,
  parsePageDesign,
  REVIEW_PAGE_STYLES,
  reviewDesignCssVars,
  reviewMotionAttrs,
  TRANSITION_STYLES,
  type AnimationPreset,
  type AnimationSpeed,
  type BackgroundMode,
  type ButtonStyle,
  type CardStyle,
  type OneClickConfig,
  type OrderReviewBehavior,
  type OrderReviewConfig,
  type ReviewPageDesignConfig,
  type ReviewPageStyleId,
  type TransitionStyle,
} from "@/lib/review-page-styles";
import { contrastRatio } from "@/lib/theme";
import {
  DEFAULT_LOGO_DISPLAY,
  logoBgStyle,
  logoFrameClasses,
  logoImageStyle,
  type LogoBg,
  type LogoFit,
  type LogoPadding,
  type LogoShape,
  type LogoSize,
} from "@/lib/logo-adjust";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import {
  DEFAULT_REVIEW_SETTINGS,
  filterServicesForGender,
  filterStaffForGender,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
  serviceIncludesKids,
  type ChecklistItem,
  type Gender,
  type ReviewSettings,
  type ServiceItem,
  type StaffMember,
} from "@/lib/review-rules";
import type { Json } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

function StyleThumbnail({ id }: { id: ReviewPageStyleId }) {
  // Token-safe miniature wireframe preview for each of the 9 review page styles.
  switch (id) {
    case "studio":
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="flex gap-1">
            <span className="h-2 w-10 rounded-full bg-primary/70" />
            <span className="h-2 w-8 rounded-full bg-muted" />
            <span className="h-2 w-9 rounded-full bg-muted" />
          </div>
          <div className="h-6 rounded-lg border border-primary/40 bg-primary/10" />
          <div className="grid grid-cols-2 gap-1.5">
            <span className="h-5 rounded-lg border border-primary/40 bg-primary/15" />
            <span className="h-5 rounded-lg border border-border bg-card" />
          </div>
          <div className="h-4 rounded-xl bg-brand" />
        </div>
      );
    case "classic":
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="flex gap-1.5">
            <span className="h-2 w-12 rounded-full bg-primary/60" />
            <span className="h-2 w-8 rounded-full bg-muted" />
          </div>
          <div className="flex flex-wrap gap-1">
            <span className="h-4 w-12 rounded-full bg-primary/25" />
            <span className="h-4 w-10 rounded-full bg-muted" />
            <span className="h-4 w-14 rounded-full bg-muted" />
            <span className="h-4 w-9 rounded-full bg-primary/25" />
          </div>
          <div className="h-5 rounded-md border border-border bg-card" />
          <div className="h-4 rounded-md bg-brand" />
        </div>
      );
    case "quick":
      return (
        <div className="flex h-28 flex-col justify-center gap-2 rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="flex justify-center gap-1">
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className="size-2.5 rounded-full bg-star" />)}
          </div>
          <div className="flex justify-center gap-1">
            <span className="h-4 w-11 rounded-full bg-primary/30" />
            <span className="h-4 w-11 rounded-full bg-muted" />
            <span className="h-4 w-11 rounded-full bg-muted" />
          </div>
          <div className="h-6 rounded-full bg-brand" />
        </div>
      );
    case "one_click":
      return (
        <div className="flex h-28 flex-col items-center justify-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.04] p-3">
          <span className="grid size-8 place-items-center rounded-xl bg-brand text-primary-foreground shadow-sm">
            <Zap className="size-4" />
          </span>
          <div className="flex h-7 w-full items-center justify-center gap-1 rounded-full bg-brand px-3">
            <Sparkles className="size-3 text-primary-foreground" />
            <span className="h-1.5 w-16 rounded-full bg-primary-foreground/80" />
          </div>
          <div className="flex gap-1">
            <span className="h-3 w-10 rounded-full border border-border bg-card" />
            <span className="h-3 w-12 rounded-full border border-border bg-card" />
          </div>
        </div>
      );
    case "step_by_step":
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-2/3 rounded-full bg-brand" />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <span className="h-8 rounded-lg border border-primary/50 bg-primary/15" />
            <span className="h-8 rounded-lg border border-border bg-card" />
          </div>
          <div className="flex justify-between gap-2">
            <span className="h-5 w-10 rounded-lg bg-muted" />
            <span className="h-5 w-16 rounded-lg bg-brand" />
          </div>
        </div>
      );
    case "conversational":
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="flex items-start gap-1.5">
            <span className="grid size-4 shrink-0 place-items-center rounded-full bg-brand"><MessageCircle className="size-2.5 text-primary-foreground" /></span>
            <span className="h-6 w-28 rounded-xl rounded-tl-sm bg-card border border-border" />
          </div>
          <div className="flex justify-end">
            <span className="h-5 w-20 rounded-xl rounded-tr-sm bg-primary/80" />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-5 flex-1 rounded-full border border-border bg-card" />
            <span className="size-5 rounded-full bg-brand" />
          </div>
        </div>
      );
    case "cards":
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="grid grid-cols-3 gap-1.5">
            <span className="h-14 rounded-lg border border-primary/50 bg-primary/15" />
            <span className="h-14 rounded-lg border border-border bg-card" />
            <span className="h-14 rounded-lg border border-border bg-card" />
          </div>
          <div className="h-5 rounded-xl bg-brand" />
        </div>
      );
    case "emoji":
      return (
        <div className="flex h-28 flex-col items-center justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <span className="grid size-8 place-items-center rounded-full bg-star/20 text-star">
            <Heart className="size-4" />
          </span>
          <div className="grid w-full grid-cols-3 gap-1.5">
            <span className="h-6 rounded-lg border border-primary/50 bg-primary/15" />
            <span className="h-6 rounded-lg border border-border bg-card" />
            <span className="h-6 rounded-lg border border-border bg-card" />
          </div>
          <div className="h-4 w-full rounded-full bg-brand" />
        </div>
      );
    case "voice":
      return (
        <div className="flex h-28 flex-col items-center justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <span className="grid size-10 place-items-center rounded-full bg-brand text-primary-foreground shadow-sm">
            <Mic className="size-5" />
          </span>
          <div className="w-full space-y-1">
            <div className="h-1.5 w-full rounded-full bg-muted" />
            <div className="mx-auto h-1.5 w-3/4 rounded-full bg-primary/35" />
          </div>
          <div className="h-4 w-full rounded-xl bg-brand" />
        </div>
      );
    case "adaptive":
    default:
      return (
        <div className="flex h-28 flex-col justify-between rounded-xl border border-border/70 bg-background/80 p-3">
          <div className="mx-auto inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[9px] font-semibold text-primary">
            <Sparkles className="size-2.5" /> AI Adaptive
          </div>
          <div className="grid grid-cols-[1fr_1.4fr] gap-1.5">
            <span className="h-10 rounded-lg bg-star/20" />
            <span className="h-10 rounded-lg border border-primary/40 bg-primary/10" />
          </div>
          <div className="h-4 rounded-xl bg-brand" />
        </div>
      );
  }
}

const HEX_6_RE = /^#[0-9a-fA-F]{6}$/;

export function PublicReviewDesignTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const [design, setDesign] = useState<ReviewPageDesignConfig>(DEFAULT_PAGE_DESIGN);
  const defaultSnapshot = useMemo(() => JSON.stringify(DEFAULT_PAGE_DESIGN), []);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(defaultSnapshot);
  const [isGenderSpecific, setIsGenderSpecific] = useState(false);
  const [previewGender, setPreviewGender] = useState<Gender>("");
  const [previewGenderAnswered, setPreviewGenderAnswered] = useState(false);
  const [previewShowAllStaff, setPreviewShowAllStaff] = useState(false);
  const [previewFocusStaffSignal, setPreviewFocusStaffSignal] = useState(0);
  const [previewRating, setPreviewRating] = useState(5);
  const [inlineDemoRating, setInlineDemoRating] = useState(5);
  const [inlineDemoKey, setInlineDemoKey] = useState(0);
  const [previewStyle, setPreviewStyle] = useState<ReviewPageStyleId | null>(null);
  const [previewDevice, setPreviewDevice] = useState<"mobile" | "tablet" | "desktop">("mobile");
  const [previewOpts, setPreviewOpts] = useState<WriterOptions>(DEFAULT_WRITER_OPTIONS);
  const [previewReplay, setPreviewReplay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [genderBusy, setGenderBusy] = useState(false);
  const [newVibeText, setNewVibeText] = useState("");
  const [newOrderKeyword, setNewOrderKeyword] = useState("");

  const q = useQuery({
    queryKey: ["public-review-design", businessId],
    queryFn: async () => {
      const [bizRes, journeyRes, aiRes, svcRes, teamRes, checkRes, locRes] = await Promise.all([
        supabase
          .from("businesses")
          .select("id, name, location, logo_url, business_type, industry_category, industry_subcategory, industry_item, custom_subcategory, is_gender_specific")
          .eq("id", businessId)
          .maybeSingle(),
        supabase.from("review_journeys").select("config").eq("business_id", businessId).maybeSingle(),
        supabase
          .from("business_review_settings")
          .select("default_language, allowed_languages, allow_mixed, default_tone, allow_tone_choice, default_length, allow_length_choice, angles")
          .eq("business_id", businessId)
          .maybeSingle(),
        supabase
          .from("business_services")
          .select("id, emoji, name, description, service_type, service_category, sub_services, department_id")
          .eq("business_id", businessId)
          .order("position"),
        supabase
          .from("business_team")
          .select("name, gender, role")
          .eq("business_id", businessId)
          .order("position"),
        supabase
          .from("checklist_items")
          .select("id, section, label, service_id, enabled")
          .eq("business_id", businessId)
          .eq("enabled", true)
          .order("position"),
        supabase
          .from("branches")
          .select("id, name, display_name, city, location_type, is_active")
          .eq("business_id", businessId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("name"),
      ]);
      if (bizRes.error) throw bizRes.error;
      if (journeyRes.error) throw journeyRes.error;
      if (aiRes.error) throw aiRes.error;
      const reviewSettings: ReviewSettings = aiRes.data
        ? {
            defaultLanguage: aiRes.data.default_language,
            allowedLanguages: aiRes.data.allowed_languages,
            allowMixed: aiRes.data.allow_mixed,
            defaultTone: aiRes.data.default_tone,
            allowToneChoice: aiRes.data.allow_tone_choice,
            defaultLength: aiRes.data.default_length,
            allowLengthChoice: aiRes.data.allow_length_choice,
            angles: aiRes.data.angles,
          }
        : DEFAULT_REVIEW_SETTINGS;
      return {
        business: bizRes.data,
        journey: parseJourney(journeyRes.data?.config),
        reviewSettings,
        services: (svcRes.data ?? []) as ServiceItem[],
        staff: (teamRes.data ?? []) as StaffMember[],
        checklist: (checkRes.data ?? []) as ChecklistItem[],
        locations: (locRes.data ?? []) as {
          id: string;
          name: string;
          display_name: string | null;
          city: string | null;
          location_type: string | null;
          is_active: boolean;
        }[],
      };
    },
  });

  const savedBusinessRef = useRef<string | null>(null);
  const isDirty = savedSnapshot !== "" && JSON.stringify(design) !== savedSnapshot;

  useEffect(() => {
    savedBusinessRef.current = null;
    setDesign(DEFAULT_PAGE_DESIGN);
    setSavedSnapshot(defaultSnapshot);
    setPreviewGender("");
    setPreviewGenderAnswered(false);
    setPreviewShowAllStaff(false);
    setPreviewFocusStaffSignal(0);
    setPreviewStyle(null);
  }, [businessId, defaultSnapshot]);

  useEffect(() => {
    if (!q.data || (q.data.business?.id && q.data.business.id !== businessId)) return;
    if (typeof q.data.business?.is_gender_specific === "boolean") {
      setIsGenderSpecific(q.data.business.is_gender_specific);
    }
    if (q.data.reviewSettings) {
      setPreviewOpts(writerDefaults(q.data.reviewSettings));
    }
  }, [businessId, q.data]);

  useEffect(() => {
    if (!q.data || (q.data.business?.id && q.data.business.id !== businessId)) return;
    const nextDesign = q.data.journey.pageDesign ?? DEFAULT_PAGE_DESIGN;
    const nextSnap = JSON.stringify(nextDesign);
    // Avoid overwriting in-progress unsaved edits on background React Query refetches.
    if (savedBusinessRef.current !== businessId || !isDirty) {
      savedBusinessRef.current = businessId;
      setDesign(nextDesign);
      setSavedSnapshot(nextSnap);
    }
  }, [businessId, q.data, isDirty]);

  const activeMeta = useMemo(() => getStyleMeta(design.style), [design.style]);
  const recommendedId = useMemo(
    () => categoryDefaultStyle(q.data?.business?.business_type, q.data?.business?.industry_category),
    [q.data?.business?.business_type, q.data?.business?.industry_category],
  );
  const customVars = useMemo(() => reviewDesignCssVars(design.custom), [design.custom]);
  const lowContrastWarning = useMemo(() => {
    if (HEX_6_RE.test(design.custom.primaryColor) && HEX_6_RE.test(design.custom.secondaryColor)) {
      const ratio = contrastRatio(design.custom.primaryColor, design.custom.secondaryColor);
      if (ratio < 1.25) return "Primary and secondary colours are very similar — try slightly more contrast for richer gradients.";
    }
    return null;
  }, [design.custom.primaryColor, design.custom.secondaryColor]);
  const previewServices = useMemo(
    () => filterServicesForGender(q.data?.services ?? [], previewGender, isGenderSpecific),
    [q.data?.services, previewGender, isGenderSpecific],
  );
  const previewShowsKids = useMemo(
    () => Boolean(previewGender) && previewServices.some((s) => serviceIncludesKids(s)),
    [previewGender, previewServices],
  );
  const fullPreviewStaff = useMemo(() => q.data?.staff ?? [], [q.data?.staff]);
  const genderPreviewStaff = useMemo(
    () => filterStaffForGender(fullPreviewStaff, previewGender, isGenderSpecific),
    [fullPreviewStaff, previewGender, isGenderSpecific],
  );
  const hiddenPreviewStaffCount = fullPreviewStaff.length - genderPreviewStaff.length;
  const previewStaff = previewShowAllStaff ? fullPreviewStaff : genderPreviewStaff;

  async function toggleGenderSpecific(next: boolean) {
    setGenderBusy(true);
    try {
      const { error } = await supabase
        .from("businesses")
        .update({ is_gender_specific: next })
        .eq("id", businessId);
      if (error) throw error;
      setIsGenderSpecific(next);
      if (!next) {
        setPreviewGender("");
        setPreviewGenderAnswered(false);
        setPreviewShowAllStaff(false);
        setPreviewFocusStaffSignal(0);
      }
      toast.success(next ? "Gender service filter enabled" : "Gender service filter turned off");
      void invalidateBusinessConfig(qc, businessId, ["setup"]);
      void qc.invalidateQueries({ queryKey: ["public-review-design", businessId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't update gender filter");
    } finally {
      setGenderBusy(false);
    }
  }

  async function saveDesign(next: ReviewPageDesignConfig = design, toastMsg = "Public review page design saved") {
    const cover = next.custom.coverImageUrl.trim();
    if (cover && !/^https:\/\/[^\s<>"]+$/i.test(cover)) {
      toast.error("Cover image link must start with https://");
      return;
    }
    if (next.custom.primaryColor && !HEX_6_RE.test(next.custom.primaryColor.trim())) {
      toast.error("Primary colour must be a 6-digit hex code like #5574ff (or leave blank for theme default).");
      return;
    }
    if (next.custom.secondaryColor && !HEX_6_RE.test(next.custom.secondaryColor.trim())) {
      toast.error("Secondary colour must be a 6-digit hex code like #26d9e8 (or leave blank for theme default).");
      return;
    }
    setBusy(true);
    try {
      // Read latest config first so we never clobber star journey rules edited in Customer journey tab.
      const { data: latest, error: readErr } = await supabase
        .from("review_journeys")
        .select("config")
        .eq("business_id", businessId)
        .maybeSingle();
      if (readErr) throw readErr;
      const baseJourney = parseJourney(latest?.config);
      const cleanDesign = parsePageDesign(next);
      const merged = { ...baseJourney, pageDesign: cleanDesign };
      const { error } = await supabase.from("review_journeys").upsert({
        business_id: businessId,
        config: merged as unknown as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setDesign(cleanDesign);
      setSavedSnapshot(JSON.stringify(cleanDesign));
      toast.success(toastMsg);
      void invalidateBusinessConfig(qc, businessId, ["journey"]);
      void qc.invalidateQueries({ queryKey: ["public-review-design", businessId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save page design");
    } finally {
      setBusy(false);
    }
  }

  function updateCustom<K extends keyof ReviewPageDesignConfig["custom"]>(
    key: K,
    value: ReviewPageDesignConfig["custom"][K],
  ) {
    setDesign((prev) => ({ ...prev, custom: { ...prev.custom, [key]: value } }));
  }

  function updateOneClick<K extends keyof OneClickConfig>(
    key: K,
    value: OneClickConfig[K],
  ) {
    setDesign((prev) => ({
      ...prev,
      oneClick: { ...DEFAULT_ONE_CLICK_CONFIG, ...prev.oneClick, [key]: value },
    }));
  }

  function addQuickVibe() {
    const clean = newVibeText.trim().slice(0, 60);
    if (!clean) return;
    const current = design.oneClick.quickVibes;
    if (current.length >= ONE_CLICK_PRESETS_MAX) {
      toast.info(`Maximum ${ONE_CLICK_PRESETS_MAX} quick vibe pills allowed.`);
      return;
    }
    if (current.some((v) => v.toLowerCase() === clean.toLowerCase())) {
      setNewVibeText("");
      return;
    }
    updateOneClick("quickVibes", [...current, clean]);
    setNewVibeText("");
  }

  function updateOrderReview<K extends keyof OrderReviewConfig>(
    key: K,
    value: OrderReviewConfig[K],
  ) {
    setDesign((prev) => ({
      ...prev,
      orderReview: { ...DEFAULT_ORDER_REVIEW_CONFIG, ...prev.orderReview, [key]: value },
    }));
  }

  function addOrderKeyword(raw = newOrderKeyword) {
    const clean = cleanOrderKeyword(raw);
    if (!clean) return;
    const current = design.orderReview.additionalKeywords;
    if (current.length >= ORDER_REVIEW_KEYWORDS_MAX) {
      toast.info(`Maximum ${ORDER_REVIEW_KEYWORDS_MAX} additional order keywords allowed.`);
      return;
    }
    if (current.some((v) => v.toLowerCase() === clean.toLowerCase())) {
      if (raw === newOrderKeyword) setNewOrderKeyword("");
      return;
    }
    updateOrderReview("additionalKeywords", [...current, clean]);
    if (raw === newOrderKeyword) setNewOrderKeyword("");
  }

  function setLocationOverride(locId: string, value: string) {
    setDesign((prev) => {
      const nextOverrides = { ...prev.locationOverrides };
      if (value === "__inherit") delete nextOverrides[locId];
      else nextOverrides[locId] = value as ReviewPageStyleId;
      return { ...prev, locationOverrides: nextOverrides };
    });
  }

  function restoreDefault() {
    const reset: ReviewPageDesignConfig = {
      style: recommendedId,
      locationOverrides: {},
      custom: { ...DEFAULT_CUSTOM_DESIGN },
      oneClick: { ...DEFAULT_ONE_CLICK_CONFIG },
      orderReview: { ...DEFAULT_ORDER_REVIEW_CONFIG },
    };
    setDesign(reset);
    void saveDesign(reset, `Restored default style (${getStyleMeta(recommendedId).name})`);
  }

  if (q.isLoading) return <div className="glass h-56 animate-pulse rounded-2xl" />;
  if (q.error) {
    return (
      <div role="alert" className="glass grid gap-3 rounded-2xl p-5 text-sm">
        <p className="text-destructive">Couldn&apos;t load Public Review Page Design settings.</p>
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => void q.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const previewWidthClass =
    previewDevice === "mobile"
      ? "max-w-[390px]"
      : previewDevice === "tablet"
        ? "max-w-[680px]"
        : "max-w-full";

  const previewStyleVars: CSSProperties = {
    ...customVars,
    ...(design.custom.fontFamily ? { fontFamily: `"${design.custom.fontFamily}", ui-sans-serif, system-ui, sans-serif` } : {}),
  };

  return (
    <div className="grid min-w-0 gap-5">
      {/* Header Summary */}
      <section className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">Public Review Page Design</h2>
            <Badge className="gap-1 bg-primary/15 text-primary hover:bg-primary/15">
              <Check className="size-3" aria-hidden /> Active: {activeMeta.name}
            </Badge>
            {isDirty && (
              <Badge variant="outline" className="border-warning/50 bg-warning/10 text-foreground">
                Unsaved changes
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Choose from {REVIEW_PAGE_STYLES.length} customer-facing experiences (including the previous studio layout). Every style connects to the same universal AI review engine, QR codes, NFC links and public URL.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setPreviewStyle(design.style)}>
            <Eye className="size-4" aria-hidden /> Preview active
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={restoreDefault}>
            <RotateCcw className="size-4" aria-hidden /> Restore default
          </Button>
          <Button variant="hero" size="sm" disabled={busy} onClick={() => void saveDesign()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save design
          </Button>
        </div>
      </section>

      {/* Selectable Style Cards */}
      <section className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            1. Pick your customer experience ({REVIEW_PAGE_STYLES.length} styles)
          </h3>
          <span className="text-xs text-muted-foreground">
            Recommended for your category: <strong className="text-foreground">{getStyleMeta(recommendedId).name}</strong>
          </span>
        </div>

        <div
          {...reviewMotionAttrs(design.custom)}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {REVIEW_PAGE_STYLES.map((style) => {
            const active = design.style === style.id;
            const recommended = style.id === recommendedId;
            return (
              <article
                key={style.id}
                className={cn(
                  "rgp-interactive-card flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-all",
                  active
                    ? "border-primary bg-primary/[0.06] shadow-sm ring-2 ring-primary/25"
                    : "border-border/80 bg-card/85 hover:border-primary/45",
                )}
              >
                <div className="grid gap-2.5">
                  <StyleThumbnail id={style.id} />
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h4 className="text-sm font-bold text-foreground">{style.name}</h4>
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {style.speedLabel}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-primary">{style.tagline}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{style.description}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {active && (
                      <Badge variant="outline" className="gap-1 border-success/50 bg-success/12 text-[10px] text-foreground">
                        <Check className="size-2.5 text-success" /> Active
                      </Badge>
                    )}
                    {recommended && !active && (
                      <Badge variant="outline" className="text-[10px] text-primary">
                        Suggested
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 border-t border-border/60 pt-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-8 text-xs"
                    onClick={() => {
                      setPreviewGenderAnswered(false);
                      setPreviewStyle(style.id);
                    }}
                  >
                    <Eye className="size-3.5" aria-hidden /> Preview
                  </Button>
                  <Button
                    type="button"
                    variant={active ? "secondary" : "default"}
                    size="sm"
                    className="min-h-8 text-xs"
                    disabled={active || busy}
                    onClick={() => {
                      const next = { ...design, style: style.id };
                      setDesign(next);
                      void saveDesign(next, `Activated "${style.name}"`);
                    }}
                  >
                    {active ? "Selected" : "Activate"}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Design Customization */}
      <section className="glass grid min-w-0 gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="size-4 text-primary" aria-hidden />
            <h3 className="text-base font-semibold">2. Customize selected style</h3>
          </div>
          <span className="text-xs text-muted-foreground">
            Scoped strictly to this business&apos;s public review page.
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="pd-primary">Primary colour</Label>
            <div className="flex items-center gap-2">
              <Input
                id="pd-primary"
                type="color"
                value={HEX_6_RE.test(design.custom.primaryColor) ? design.custom.primaryColor : "#5574ff"}
                onChange={(e) => updateCustom("primaryColor", e.target.value)}
                className="h-9 w-12 shrink-0 cursor-pointer p-1"
              />
              <Input
                value={design.custom.primaryColor}
                onChange={(e) => updateCustom("primaryColor", e.target.value)}
                placeholder="Theme default"
                maxLength={7}
                className="h-9 min-w-0 font-mono text-xs"
              />
              {design.custom.primaryColor && (
                <Button type="button" variant="ghost" size="sm" className="min-h-9 shrink-0 px-2 text-xs" onClick={() => updateCustom("primaryColor", "")}>
                  Reset
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pd-secondary">Secondary colour</Label>
            <div className="flex items-center gap-2">
              <Input
                id="pd-secondary"
                type="color"
                value={HEX_6_RE.test(design.custom.secondaryColor) ? design.custom.secondaryColor : "#26d9e8"}
                onChange={(e) => updateCustom("secondaryColor", e.target.value)}
                className="h-9 w-12 shrink-0 cursor-pointer p-1"
              />
              <Input
                value={design.custom.secondaryColor}
                onChange={(e) => updateCustom("secondaryColor", e.target.value)}
                placeholder="Theme default"
                maxLength={7}
                className="h-9 min-w-0 font-mono text-xs"
              />
              {design.custom.secondaryColor && (
                <Button type="button" variant="ghost" size="sm" className="min-h-9 shrink-0 px-2 text-xs" onClick={() => updateCustom("secondaryColor", "")}>
                  Reset
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pd-bg">Background appearance</Label>
            <Select
              value={design.custom.backgroundMode}
              onValueChange={(v) => updateCustom("backgroundMode", v as BackgroundMode)}
            >
              <SelectTrigger id="pd-bg" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BACKGROUND_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m === "auto" ? "Auto (business theme)" : m === "gradient" ? "Soft brand gradient" : m[0]!.toUpperCase() + m.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pd-font">Typography / font</Label>
            <Select
              value={design.custom.fontFamily || "__default"}
              onValueChange={(v) => updateCustom("fontFamily", v === "__default" ? "" : v)}
            >
              <SelectTrigger id="pd-font" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALLOWED_REVIEW_FONTS.map((f) => (
                  <SelectItem key={f || "__default"} value={f || "__default"}>
                    {f || "Default (Inter)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pd-btn">Button style</Label>
            <Select
              value={design.custom.buttonStyle}
              onValueChange={(v) => updateCustom("buttonStyle", v as ButtonStyle)}
            >
              <SelectTrigger id="pd-btn" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BUTTON_STYLES.map((b) => (
                  <SelectItem key={b} value={b}>{b[0]!.toUpperCase() + b.slice(1)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pd-card">Card style</Label>
            <Select
              value={design.custom.cardStyle}
              onValueChange={(v) => updateCustom("cardStyle", v as CardStyle)}
            >
              <SelectTrigger id="pd-card" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CARD_STYLES.map((c) => (
                  <SelectItem key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5 sm:col-span-2 lg:col-span-1">
            <Label htmlFor="pd-title">Welcome headline (optional)</Label>
            <Input
              id="pd-title"
              maxLength={120}
              placeholder="Defaults to business name"
              value={design.custom.welcomeTitle}
              onChange={(e) => updateCustom("welcomeTitle", e.target.value)}
            />
          </div>

          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="pd-sub">Welcome message (optional)</Label>
            <Input
              id="pd-sub"
              maxLength={200}
              placeholder="Short friendly line beneath your business name"
              value={design.custom.welcomeSubtitle}
              onChange={(e) => updateCustom("welcomeSubtitle", e.target.value)}
            />
          </div>

          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="pd-cover">Cover image URL (optional, https://)</Label>
            <Input
              id="pd-cover"
              type="url"
              maxLength={500}
              placeholder="https://example.com/banner.jpg"
              value={design.custom.coverImageUrl}
              onChange={(e) => updateCustom("coverImageUrl", e.target.value)}
            />
          </div>

          <label className="flex items-center gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2 text-sm">
            <Switch
              className="shrink-0"
              checked={design.custom.showLogo}
              onCheckedChange={(v) => updateCustom("showLogo", v)}
            />
            <span>Show business logo</span>
          </label>

          {design.custom.showLogo && (
            <div className="grid min-w-0 gap-3 rounded-2xl border border-border/70 bg-secondary/15 p-3.5 sm:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold">Logo framing &amp; adjustments</h4>
                  <p className="text-xs text-muted-foreground">
                    Live display controls for your review page, plus crop/zoom/rotate/background editing that updates your logo everywhere.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {q.data?.business?.logo_url && (
                    <LogoAdjustButton
                      logoUrl={q.data.business.logo_url}
                      businessId={businessId}
                      label="Crop / rotate / pad logo"
                    />
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDesign((prev) => ({
                        ...prev,
                        custom: { ...prev.custom, ...DEFAULT_LOGO_DISPLAY },
                      }))
                    }
                  >
                    <RotateCcw className="size-3.5" aria-hidden /> Reset logo style
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="grid gap-1">
                  <Label htmlFor="pd-logo-shape" className="text-xs">Shape</Label>
                  <Select value={design.custom.logoShape} onValueChange={(v) => updateCustom("logoShape", v as LogoShape)}>
                    <SelectTrigger id="pd-logo-shape" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="rounded">Rounded</SelectItem>
                      <SelectItem value="circle">Circle</SelectItem>
                      <SelectItem value="square">Square</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pd-logo-fit" className="text-xs">Fit mode</Label>
                  <Select value={design.custom.logoFit} onValueChange={(v) => updateCustom("logoFit", v as LogoFit)}>
                    <SelectTrigger id="pd-logo-fit" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="contain">Fit full logo</SelectItem>
                      <SelectItem value="cover">Fill frame</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pd-logo-size" className="text-xs">Size</Label>
                  <Select value={design.custom.logoSize} onValueChange={(v) => updateCustom("logoSize", v as LogoSize)}>
                    <SelectTrigger id="pd-logo-size" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sm">Small</SelectItem>
                      <SelectItem value="md">Medium</SelectItem>
                      <SelectItem value="lg">Large</SelectItem>
                      <SelectItem value="xl">Extra large</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pd-logo-pad" className="text-xs">Inner padding</Label>
                  <Select value={design.custom.logoPadding} onValueChange={(v) => updateCustom("logoPadding", v as LogoPadding)}>
                    <SelectTrigger id="pd-logo-pad" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="sm">Small</SelectItem>
                      <SelectItem value="md">Medium</SelectItem>
                      <SelectItem value="lg">Large</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pd-logo-bg" className="text-xs">Background</Label>
                  <Select value={design.custom.logoBg} onValueChange={(v) => updateCustom("logoBg", v as LogoBg)}>
                    <SelectTrigger id="pd-logo-bg" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Theme card</SelectItem>
                      <SelectItem value="transparent">Transparent</SelectItem>
                      <SelectItem value="white">White</SelectItem>
                      <SelectItem value="dark">Dark</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1">
                  <div className="flex justify-between text-xs"><Label htmlFor="pd-logo-zoom">Zoom</Label><span className="font-mono text-muted-foreground">{design.custom.logoZoom}%</span></div>
                  <input id="pd-logo-zoom" type="range" min={70} max={160} step={2} value={design.custom.logoZoom} onChange={(e) => updateCustom("logoZoom", Number(e.target.value))} className="accent-primary" />
                </div>
                <div className="grid gap-1">
                  <div className="flex justify-between text-xs"><Label htmlFor="pd-logo-ox">Horizontal</Label><span className="font-mono text-muted-foreground">{design.custom.logoOffsetX}%</span></div>
                  <input id="pd-logo-ox" type="range" min={-30} max={30} step={1} value={design.custom.logoOffsetX} onChange={(e) => updateCustom("logoOffsetX", Number(e.target.value))} className="accent-primary" />
                </div>
                <div className="grid gap-1">
                  <div className="flex justify-between text-xs"><Label htmlFor="pd-logo-oy">Vertical</Label><span className="font-mono text-muted-foreground">{design.custom.logoOffsetY}%</span></div>
                  <input id="pd-logo-oy" type="range" min={-30} max={30} step={1} value={design.custom.logoOffsetY} onChange={(e) => updateCustom("logoOffsetY", Number(e.target.value))} className="accent-primary" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 rounded-xl border border-border/70 bg-card/70 px-3 py-1.5 text-xs font-medium">
                  <Switch className="shrink-0" checked={design.custom.logoBorder} onCheckedChange={(v) => updateCustom("logoBorder", v)} />
                  <span>Show border</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-border/70 bg-card/70 px-3 py-1.5 text-xs font-medium">
                  <Switch className="shrink-0" checked={design.custom.logoShadow} onCheckedChange={(v) => updateCustom("logoShadow", v)} />
                  <span>Glow &amp; shadow</span>
                </label>
              </div>
            </div>
          )}

          <label className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2.5 text-sm sm:col-span-2">
            <Switch
              checked={design.custom.allowCustomerLanguageChoice}
              onCheckedChange={(v) => updateCustom("allowCustomerLanguageChoice", v)}
              className="mt-0.5 shrink-0"
            />
            <span className="grid gap-0.5">
              <span className="font-medium">Let customers change language manually</span>
              <span className="text-xs text-muted-foreground">
                On by default: auto-detects the visitor&apos;s language inside your allowed list and lets them switch anytime. Turn off to keep the detected language read-only. Synced with Settings → AI review settings.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2.5 text-sm sm:col-span-2">
            <Switch
              checked={design.custom.askReviewFor}
              onCheckedChange={(v) => updateCustom("askReviewFor", v)}
              className="mt-0.5 shrink-0"
            />
            <span className="grid gap-0.5">
              <span className="font-medium">Ask who the review is for (Myself / Someone else)</span>
              <span className="text-xs text-muted-foreground">
                Off by default. Turn on to let customers optionally pick whether the visit or service was for themselves or someone else (such as a child, parent, spouse, or friend) so the AI keeps pronouns and perspective accurate.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2.5 text-sm sm:col-span-2">
            <Switch
              checked={isGenderSpecific}
              disabled={genderBusy}
              onCheckedChange={(v) => void toggleGenderSpecific(v)}
              className="mt-0.5 shrink-0"
            />
            <span className="grid gap-0.5">
              <span className="font-medium">Different services for men and women? (Gender filter)</span>
              <span className="text-xs text-muted-foreground">
                Saves immediately and syncs with Business Setup. Shows an optional Men&apos;s / Women&apos;s / Show all filter on your review page without hiding rating stars.
              </span>
            </span>
          </label>
        </div>

        {/* Owner-managed One-Click Review Settings */}
        <div className="grid min-w-0 gap-4 rounded-2xl border border-primary/25 bg-primary/[0.04] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Zap className="size-4 text-primary" aria-hidden />
                One-Click Review settings
              </h4>
              <p className="text-xs text-muted-foreground">
                Control the headline, button text, quick-tap vibe pills, optional details drawer, and speed defaults for the One-Click Review page style.
              </p>
            </div>
            {design.style !== "one_click" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const next = { ...design, style: "one_click" as const };
                  setDesign(next);
                  void saveDesign(next, 'Activated "One-Click Review"');
                }}
              >
                <Zap className="size-3.5 text-primary" aria-hidden /> Switch to One-Click
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="oc-headline">Card headline</Label>
              <Input
                id="oc-headline"
                maxLength={100}
                value={design.oneClick.headline}
                onChange={(e) => updateOneClick("headline", e.target.value)}
                placeholder={DEFAULT_ONE_CLICK_CONFIG.headline}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="oc-btn-label">Generate button label</Label>
              <Input
                id="oc-btn-label"
                maxLength={60}
                value={design.oneClick.buttonLabel}
                onChange={(e) => updateOneClick("buttonLabel", e.target.value)}
                placeholder={DEFAULT_ONE_CLICK_CONFIG.buttonLabel}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="oc-subtitle">Short subtitle</Label>
              <Input
                id="oc-subtitle"
                maxLength={200}
                value={design.oneClick.subtitle}
                onChange={(e) => updateOneClick("subtitle", e.target.value)}
                placeholder={DEFAULT_ONE_CLICK_CONFIG.subtitle}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="oc-tone">One-Click default tone</Label>
              <Select
                value={design.oneClick.defaultTone || "__inherit"}
                onValueChange={(v) => updateOneClick("defaultTone", v === "__inherit" ? "" : v)}
              >
                <SelectTrigger id="oc-tone" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__inherit">Inherit AI review settings</SelectItem>
                  {REVIEW_TONES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="oc-length">One-Click default length</Label>
              <Select
                value={design.oneClick.defaultLength || "__inherit"}
                onValueChange={(v) => updateOneClick("defaultLength", v === "__inherit" ? "" : v)}
              >
                <SelectTrigger id="oc-length" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__inherit">Inherit AI review settings</SelectItem>
                  {REVIEW_LENGTHS_OPTIONS.map((l) => (
                    <SelectItem key={l.id} value={l.id}>{l.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="oc-new-vibe">
              Quick-tap vibe pills ({design.oneClick.quickVibes.length}/{ONE_CLICK_PRESETS_MAX}) — each generates in 1 click when tapped
            </Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="oc-new-vibe"
                maxLength={60}
                className="min-w-[200px] flex-1"
                value={newVibeText}
                onChange={(e) => setNewVibeText(e.target.value)}
                placeholder="e.g. Fast & friendly, Great quality, Worth visiting"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addQuickVibe();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!newVibeText.trim() || design.oneClick.quickVibes.length >= ONE_CLICK_PRESETS_MAX}
                onClick={addQuickVibe}
              >
                <Plus className="size-3.5" aria-hidden /> Add pill
              </Button>
            </div>
            {design.oneClick.quickVibes.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {design.oneClick.quickVibes.map((vibe) => (
                  <span
                    key={vibe}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-card px-2.5 py-1 text-xs font-medium"
                  >
                    <span>{vibe}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${vibe}`}
                      onClick={() =>
                        updateOneClick(
                          "quickVibes",
                          design.oneClick.quickVibes.filter((x) => x !== vibe),
                        )
                      }
                      className="rounded-full p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.oneClick.showOptionsBar}
                onCheckedChange={(v) => updateOneClick("showOptionsBar", v)}
              />
              <span>Show Language / Tone / Length bar</span>
            </label>
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.oneClick.showOptionalDetails}
                onCheckedChange={(v) => updateOneClick("showOptionalDetails", v)}
              />
              <span>Allow optional details drawer (services, staff &amp; notes)</span>
            </label>
          </div>
        </div>

        {/* Post-Order Link Behaviour & Additional Keywords */}
        <div className="grid min-w-0 gap-4 rounded-2xl border border-primary/20 bg-primary/[0.03] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="size-4 text-primary" aria-hidden />
                Post-order review behaviour (Order Links only)
              </h4>
              <p className="text-xs text-muted-foreground">
                When a customer opens the review link after placing an order, automatically pre-select their ordered dishes and additional keywords matched to your active review page style. Normal QR &amp; direct review links stay unchanged, and customers can always add or remove any item or keyword.
              </p>
            </div>
            <label className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium">
              <Switch
                checked={design.orderReview.autoSelectOrderedItems}
                onCheckedChange={(v) => updateOrderReview("autoSelectOrderedItems", v)}
              />
              <span>Auto-select ordered dishes</span>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ord-behavior">Additional keyword behaviour</Label>
              <Select
                value={design.orderReview.behavior}
                onValueChange={(v) => updateOrderReview("behavior", v as OrderReviewBehavior)}
              >
                <SelectTrigger id="ord-behavior" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ORDER_REVIEW_BEHAVIORS.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b === "match_style"
                        ? `Match selected style (${activeMeta.name})`
                        : b === "dishes_and_keywords"
                          ? "Ordered dishes + additional keywords"
                          : "Ordered dishes only (no auto keywords)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-xl border border-border/70 bg-card/65 p-2.5 text-xs text-muted-foreground">
              <strong className="text-foreground">How this style behaves:</strong>{" "}
              {design.orderReview.behavior === "dishes_only"
                ? "Only the customer's ordered items are pre-selected; keywords appear as optional suggestions."
                : design.style === "one_click" || design.style === "quick" || design.style === "emoji"
                  ? "Pre-selects ordered dishes plus up to 3 concise focus keywords for fast 1-tap reviews."
                  : "Pre-selects ordered dishes plus up to 5 context & owner focus keywords for detailed drafts."}
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="ord-new-kw">
              Additional keywords for order reviews ({design.orderReview.additionalKeywords.length}/{ORDER_REVIEW_KEYWORDS_MAX})
            </Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="ord-new-kw"
                maxLength={48}
                className="min-w-[200px] flex-1"
                value={newOrderKeyword}
                onChange={(e) => setNewOrderKeyword(e.target.value)}
                placeholder="e.g. Freshly prepared, Authentic taste, Neat packaging"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addOrderKeyword();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!newOrderKeyword.trim() || design.orderReview.additionalKeywords.length >= ORDER_REVIEW_KEYWORDS_MAX}
                onClick={() => addOrderKeyword()}
              >
                <Plus className="size-3.5" aria-hidden /> Add keyword
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_ORDER_KEYWORD_SUGGESTIONS.filter(
                (sugg) => !design.orderReview.additionalKeywords.some((k) => k.toLowerCase() === sugg.toLowerCase()),
              ).map((sugg) => (
                <button
                  key={sugg}
                  type="button"
                  disabled={design.orderReview.additionalKeywords.length >= ORDER_REVIEW_KEYWORDS_MAX}
                  onClick={() => addOrderKeyword(sugg)}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-border bg-background/70 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-50"
                >
                  <Plus className="size-3" aria-hidden /> {sugg}
                </button>
              ))}
            </div>
            {design.orderReview.additionalKeywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {design.orderReview.additionalKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-card px-2.5 py-1 text-xs font-medium"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${kw}`}
                      onClick={() =>
                        updateOrderReview(
                          "additionalKeywords",
                          design.orderReview.additionalKeywords.filter((x) => x !== kw),
                        )
                      }
                      className="rounded-full p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Owner-customizable Animations & Transitions */}
        <div className="grid min-w-0 gap-4 rounded-2xl border border-primary/20 bg-primary/[0.03] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="size-4 text-primary" aria-hidden />
                Animations &amp; transitions
              </h4>
              <p className="text-xs text-muted-foreground">
                Customize how energetic your public review page feels. Customers who prefer reduced motion still get instant static rendering automatically.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setInlineDemoKey((n) => n + 1);
                setPreviewReplay((n) => n + 1);
                setPreviewGenderAnswered(false);
                setPreviewStyle(design.style);
              }}
            >
              <RotateCcw className="size-3.5" aria-hidden /> Replay preview
            </Button>
          </div>

          <div
            {...reviewMotionAttrs(design.custom)}
            key={`inline-${inlineDemoKey}-${design.custom.animationPreset}-${design.custom.transitionStyle}-${design.custom.animationSpeed}-${design.custom.starAnimation}-${design.custom.staggerItems}-${design.custom.buttonShimmer}-${design.custom.ambientGlow}`}
            className="grid min-w-0 gap-3 rounded-xl border border-border/70 bg-background/80 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          >
            <div className="grid min-w-0 gap-2 animate-float-in motion-reduce:animate-none">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <span aria-hidden className="animate-breathe pointer-events-none absolute -inset-1 -z-10 rounded-full bg-primary/25 blur-sm motion-reduce:hidden" />
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                    <Sparkles className="size-3" aria-hidden /> Live feel
                  </span>
                </div>
                {["Quality", "Fast service", "Friendly staff"].map((label, idx) => (
                  <span
                    key={label}
                    style={{ "--stagger-i": idx } as CSSProperties}
                    className="animate-stagger rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-foreground motion-reduce:animate-none"
                  >
                    {label}
                  </span>
                ))}
              </div>
              <div className="w-full max-w-sm">
                <StarPicker value={inlineDemoRating} onChange={setInlineDemoRating} />
              </div>
            </div>
            <Button
              type="button"
              variant="hero"
              size="sm"
              className="btn-shimmer justify-self-start sm:justify-self-end"
              onClick={() => setInlineDemoKey((n) => n + 1)}
            >
              <RotateCcw className="size-3.5" aria-hidden /> Replay motion
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="pd-anim-preset">Animation feel</Label>
              <Select
                value={design.custom.animationPreset}
                onValueChange={(v) => updateCustom("animationPreset", v as AnimationPreset)}
              >
                <SelectTrigger id="pd-anim-preset" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ANIMATION_PRESETS.map((p) => (
                    <SelectItem key={p} value={p}>{p[0]!.toUpperCase() + p.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-anim-trans">Step &amp; card transition</Label>
              <Select
                value={design.custom.transitionStyle}
                onValueChange={(v) => updateCustom("transitionStyle", v as TransitionStyle)}
              >
                <SelectTrigger id="pd-anim-trans" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRANSITION_STYLES.map((t) => (
                    <SelectItem key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-anim-speed">Speed</Label>
              <Select
                value={design.custom.animationSpeed}
                onValueChange={(v) => updateCustom("animationSpeed", v as AnimationSpeed)}
              >
                <SelectTrigger id="pd-anim-speed" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ANIMATION_SPEEDS.map((sp) => (
                    <SelectItem key={sp} value={sp}>{sp[0]!.toUpperCase() + sp.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.custom.starAnimation}
                onCheckedChange={(v) => updateCustom("starAnimation", v)}
              />
              <span>Star tap bounce</span>
            </label>
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.custom.staggerItems}
                onCheckedChange={(v) => updateCustom("staggerItems", v)}
              />
              <span>Cascade cards</span>
            </label>
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.custom.buttonShimmer}
                onCheckedChange={(v) => updateCustom("buttonShimmer", v)}
              />
              <span>Button shimmer</span>
            </label>
            <label className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs font-medium">
              <Switch
                className="shrink-0"
                checked={design.custom.ambientGlow}
                onCheckedChange={(v) => updateCustom("ambientGlow", v)}
              />
              <span>Ambient glow</span>
            </label>
          </div>
        </div>

        {lowContrastWarning && (
          <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
            {lowContrastWarning}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button variant="hero" disabled={busy} onClick={() => void saveDesign()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save customization
          </Button>
          <Button variant="outline" onClick={() => setPreviewStyle(design.style)}>
            <Eye className="size-4" aria-hidden /> Open live preview
          </Button>
        </div>
      </section>

      {/* Location-Specific Overrides (Optional Inheritance) */}
      {(q.data?.locations.length ?? 0) > 0 && (
        <section className="glass grid min-w-0 gap-3 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden />
            <h3 className="text-base font-semibold">3. Location &amp; service area overrides (optional)</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Every location inherits <strong className="text-foreground">{activeMeta.name}</strong> by default. Override any branch or area only if you want a different QR experience there.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {q.data!.locations.map((loc) => {
              const ov = design.locationOverrides[loc.id];
              return (
                <div key={loc.id} className="grid min-w-0 gap-1.5 rounded-xl border border-border/70 bg-card/70 p-3">
                  <p className="truncate text-sm font-medium">{loc.display_name || loc.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{loc.city || loc.location_type || "Location"}</p>
                  <Select value={ov ?? "__inherit"} onValueChange={(v) => setLocationOverride(loc.id, v)}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__inherit">Inherit main style ({activeMeta.name})</SelectItem>
                      {REVIEW_PAGE_STYLES.map((st) => (
                        <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            })}
          </div>
          <Button variant="secondary" size="sm" className="justify-self-start" disabled={busy} onClick={() => void saveDesign()}>
            Save location overrides
          </Button>
        </section>
      )}

      {/* Interactive Live Preview Dialog */}
      <Dialog open={previewStyle !== null} onOpenChange={(o) => !o && setPreviewStyle(null)}>
        <DialogContent className="glass max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-4xl overflow-y-auto overscroll-contain rounded-3xl p-4 sm:p-6">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div>
                <DialogTitle>{previewStyle ? getStyleMeta(previewStyle).name : ""} — Live Preview</DialogTitle>
                <DialogDescription>
                  Interactive preview using your real business offerings. Test clicks won&apos;t call AI or use credits.
                </DialogDescription>
              </div>
              <div className="flex items-center gap-1 rounded-full border border-border bg-secondary/40 p-1">
                {(["mobile", "tablet", "desktop"] as const).map((dev) => {
                  const Icon = dev === "mobile" ? Smartphone : dev === "tablet" ? Tablet : Monitor;
                  return (
                    <button
                      key={dev}
                      type="button"
                      aria-label={`Preview ${dev}`}
                      aria-pressed={previewDevice === dev}
                      onClick={() => setPreviewDevice(dev)}
                      className={cn(
                        "grid size-8 place-items-center rounded-full transition-colors",
                        previewDevice === dev ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          </DialogHeader>

          {previewStyle && (
            <div className="grid min-w-0 grid-cols-1 gap-4">
              <div
                key={`${previewStyle}-${previewReplay}-${design.custom.animationPreset}-${design.custom.transitionStyle}-${design.custom.animationSpeed}`}
                {...reviewMotionAttrs(design.custom)}
                style={previewStyleVars}
                className={cn(
                  "mx-auto w-full overflow-x-clip rounded-3xl border border-border p-4 transition-all",
                  previewWidthClass,
                  design.custom.backgroundMode === "light" && "light bg-background text-foreground",
                  design.custom.backgroundMode === "dark" && "dark bg-background text-foreground",
                  design.custom.backgroundMode === "gradient" && "bg-gradient-to-b from-primary/15 via-background to-background",
                )}
              >
                {design.custom.coverImageUrl && (
                  <img
                    src={design.custom.coverImageUrl}
                    alt="Preview cover"
                    className="mb-4 h-28 w-full animate-float-in rounded-2xl object-cover"
                  />
                )}
                <div className="mb-3 animate-float-in text-center">
                  {design.custom.showLogo && q.data?.business?.logo_url && (
                    <div className="relative mx-auto mb-2 w-fit">
                      {design.custom.logoShadow && (
                        <span aria-hidden className="animate-breathe pointer-events-none absolute -inset-1.5 -z-10 rounded-2xl bg-primary/20 blur-sm" />
                      )}
                      <div className={logoFrameClasses(design.custom, true)} style={logoBgStyle(design.custom.logoBg)}>
                        <img
                          src={q.data.business.logo_url}
                          alt="Business logo"
                          className="size-full"
                          style={logoImageStyle(design.custom)}
                        />
                      </div>
                    </div>
                  )}
                  <h3 className="text-lg font-extrabold">
                    {design.custom.welcomeTitle || q.data?.business?.name || "Your Business"}
                  </h3>
                  {(design.custom.welcomeSubtitle || q.data?.business?.location) && (
                    <p className="text-xs text-muted-foreground">
                      {design.custom.welcomeSubtitle || q.data?.business?.location}
                    </p>
                  )}
                </div>

                <div className="mb-3 animate-float-in rounded-2xl border border-border/70 bg-card/70 p-3 text-center motion-reduce:animate-none">
                  <StarPicker value={previewRating} onChange={setPreviewRating} />
                </div>

                {isGenderSpecific && previewRating > 0 && !previewGenderAnswered && (
                  <div className="mb-3 animate-float-in rounded-2xl border border-border/70 bg-card/75 p-4 text-center motion-reduce:animate-none">
                    <p className="text-sm font-semibold">Which services should we show?</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Optional — pick one to filter services and continue.</p>
                    <div className="mt-3 grid grid-cols-1 gap-1.5 min-[360px]:grid-cols-3">
                      {(["Male", "Female", ""] as const).map((g) => (
                        <Button
                          key={g || "all"}
                          type="button"
                          size="sm"
                          variant={g === "" ? "glass" : "outline"}
                          className="min-h-9 w-full text-xs"
                          onClick={() => {
                            setPreviewGender(g);
                            setPreviewShowAllStaff(false);
                            setPreviewFocusStaffSignal(0);
                            setPreviewGenderAnswered(true);
                          }}
                        >
                          {g === "Male" ? "Men's" : g === "Female" ? "Women's" : "Show all"}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {isGenderSpecific && previewGenderAnswered && (
                  <div className="mb-3 flex flex-wrap items-center justify-center gap-2 animate-pop-in motion-reduce:animate-none">
                    <button
                      type="button"
                      onClick={() => setPreviewGenderAnswered(false)}
                      className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-card/85 px-3 py-1 text-xs font-medium text-muted-foreground hover:border-primary/45 hover:text-foreground"
                    >
                      <span>
                        {previewGender === "Male"
                          ? previewShowsKids ? "Men's & Kids" : "Men's services"
                          : previewGender === "Female"
                            ? previewShowsKids ? "Women's & Kids" : "Women's services"
                            : "All services"}
                      </span>
                      <span className="text-primary">· Change</span>
                    </button>
                    {previewGender && (q.data?.services.length ?? 0) > previewServices.length && (
                      <button
                        type="button"
                        className="text-xs font-medium text-primary hover:underline"
                        onClick={() => {
                          setPreviewShowAllStaff(false);
                          setPreviewFocusStaffSignal(0);
                          setPreviewGender("");
                        }}
                      >
                        Show all ({q.data!.services.length})
                      </button>
                    )}
                    {previewGender && hiddenPreviewStaffCount > 0 && (
                      <button
                        type="button"
                        className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        onClick={() => {
                          if (previewShowAllStaff) {
                            setPreviewShowAllStaff(false);
                            return;
                          }
                          setPreviewShowAllStaff(true);
                          setPreviewFocusStaffSignal((n) => n + 1);
                        }}
                      >
                        {previewShowAllStaff ? "Matched staff only" : `Other staff (+${hiddenPreviewStaffCount})`}
                      </button>
                    )}
                  </div>
                )}

                {(!isGenderSpecific || previewGenderAnswered) && (
                  <ReviewWriter
                    styleId={previewStyle}
                    services={previewServices}
                    staff={previewStaff}
                    checklist={q.data?.checklist ?? []}
                    businessType={q.data?.business?.business_type ?? null}
                    industryCategory={q.data?.business?.industry_category ?? null}
                    industrySubcategory={q.data?.business?.industry_subcategory ?? null}
                    industryItem={q.data?.business?.industry_item ?? null}
                    customSubcategory={q.data?.business?.custom_subcategory ?? null}
                    settings={q.data?.reviewSettings ?? DEFAULT_REVIEW_SETTINGS}
                    options={previewOpts}
                    onOptionsChange={setPreviewOpts}
                    busy={false}
                    rating={previewRating}
                    buttonStyle={design.custom.buttonStyle}
                    cardStyle={design.custom.cardStyle}
                    showLanguageChoice={design.custom.allowCustomerLanguageChoice}
                    askReviewFor={design.custom.askReviewFor}
                    oneClickConfig={design.oneClick}
                    focusStaffSignal={previewFocusStaffSignal}
                    onWrite={() => toast.success("Preview only — real customers generate an AI review draft here!")}
                    {...(previewGender && hiddenPreviewStaffCount > 0
                      ? {
                          staffGenderToggle: {
                            hiddenCount: hiddenPreviewStaffCount,
                            showingAll: previewShowAllStaff,
                            onToggle: () => setPreviewShowAllStaff((v) => !v),
                            ...(previewGender === "Male"
                              ? { genderLabel: "Men's" }
                              : previewGender === "Female"
                                ? { genderLabel: "Women's" }
                                : {}),
                          },
                        }
                      : {})}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPreviewGenderAnswered(false);
                    setPreviewFocusStaffSignal(0);
                    setPreviewReplay((n) => n + 1);
                  }}
                >
                  <RotateCcw className="size-3.5" aria-hidden /> Replay animation
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setPreviewFocusStaffSignal(0);
                      setPreviewStyle(null);
                    }}
                  >
                    Close preview
                  </Button>
                  {design.style !== previewStyle && (
                    <Button
                      variant="hero"
                      disabled={busy}
                      onClick={() => {
                        const next = { ...design, style: previewStyle };
                        setDesign(next);
                        void saveDesign(next, `Activated "${getStyleMeta(previewStyle).name}"`);
                        setPreviewStyle(null);
                      }}
                    >
                      <Check className="size-4" aria-hidden /> Activate {getStyleMeta(previewStyle).name}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
