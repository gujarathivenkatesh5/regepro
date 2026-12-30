import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Globe, Image as ImageIcon, LayoutGrid, Save, Sparkles, Star, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { BrandIcon, SocialBrandBadge } from "@/components/icons/BrandIcon";
import { MediaUploader } from "@/components/media/MediaUploader";
import { MediaGalleryUploader } from "@/components/media/MediaGalleryUploader";
import {
  BRAND_ICON_STYLES,
  INDUSTRY_GROUPS,
  INDUSTRY_ICON_DIRECTORY,
  MODULE_ICON_DIRECTORY,
  SOCIAL_BRAND_ICONS,
  type BrandIconStyle,
} from "@/lib/brand-icon-registry";
import { getGrowthBrandStudio, saveGrowthProfile } from "@/lib/icon-brand.functions";
import { useBusinessLocale } from "@/components/ops/common";
import type { ModuleScreenProps } from "@/components/ops/registry";

type HubTab = "profile" | "industries" | "modules" | "social";

export function GrowthExpansionHub({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const [tab, setTab] = useState<HubTab>("profile");
  const [groupFilter, setGroupFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [iconStyle, setIconStyle] = useState<BrandIconStyle>("rounded_square");
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getGrowthBrandStudio);
  const saveFn = useServerFn(saveGrowthProfile);

  const q = useQuery({
    queryKey: ["growth-brand-studio", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const p = q.data?.profile;
  const m = q.data?.metrics;

  type IconStylePref = "circular" | "rounded_square" | "gradient" | "monochrome" | "outline" | "filled";
  const VALID_ICON_STYLES = new Set<IconStylePref>(["circular", "rounded_square", "gradient", "monochrome", "outline", "filled"]);
  const emptyForm = {
    tagline: "",
    whatsappNumber: "",
    websiteUrl: "",
    seoTitle: "",
    seoDescription: "",
    coverImageUrl: "",
    secondaryLogoUrl: "",
    enableLocalSchema: true,
    iconStylePref: "rounded_square" as IconStylePref,
  };
  const [form, setForm] = useState(emptyForm);
  const hydratedRef = useRef<string | null>(null);

  useEffect(() => {
    hydratedRef.current = null;
    setForm(emptyForm);
  }, [businessId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!q.data || hydratedRef.current === businessId) return;
    const rawStyle = p?.icon_style_pref ?? "";
    setForm({
      tagline: p?.tagline ?? "",
      whatsappNumber: p?.whatsapp_number ?? "",
      websiteUrl: p?.website_url ?? "",
      seoTitle: p?.seo_title ?? "",
      seoDescription: p?.seo_description ?? "",
      coverImageUrl: p?.cover_image_url ?? "",
      secondaryLogoUrl: p?.secondary_logo_url ?? "",
      enableLocalSchema: p?.enable_local_schema ?? true,
      iconStylePref: VALID_ICON_STYLES.has(rawStyle as IconStylePref)
        ? (rawStyle as IconStylePref)
        : "rounded_square",
    });
    hydratedRef.current = businessId;
  }, [q.data, p, businessId]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredIndustries = useMemo(() => {
    const s = search.trim().toLowerCase();
    return INDUSTRY_ICON_DIRECTORY.filter((i) => {
      if (groupFilter !== "All" && i.group !== groupFilter) return false;
      if (!s) return true;
      return i.label.toLowerCase().includes(s) || i.description.toLowerCase().includes(s);
    });
  }, [groupFilter, search]);

  async function saveProfile() {
    setBusy(true);
    try {
      await saveFn({
        data: {
          businessId,
          tagline: form.tagline,
          whatsappNumber: form.whatsappNumber,
          websiteUrl: form.websiteUrl,
          seoTitle: form.seoTitle,
          seoDescription: form.seoDescription,
          coverImageUrl: form.coverImageUrl,
          secondaryLogoUrl: form.secondaryLogoUrl,
          enableLocalSchema: form.enableLocalSchema,
          iconStylePref: form.iconStylePref,
        },
      });
      toast.success("Business Growth & Brand Profile saved!");
      await qc.invalidateQueries({ queryKey: ["growth-brand-studio", businessId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save profile");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{q.error instanceof Error ? q.error.message : "Could not load growth studio."}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Customers</p>
          <p className="truncate text-xl font-bold tabular-nums sm:text-2xl">{m?.totalCustomers ?? 0}</p>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Total Sales</p>
          <p className="truncate text-xl font-bold tabular-nums sm:text-2xl">{bizLocale.format(m?.totalSales ?? 0)}</p>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Avg Order</p>
          <p className="truncate text-xl font-bold tabular-nums sm:text-2xl">{bizLocale.format(m?.avgOrderValue ?? 0)}</p>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Reviews</p>
          <p className="truncate text-xl font-bold tabular-nums sm:text-2xl">{m?.reviewCount ?? 0}</p>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Avg Rating</p>
          <p className="flex items-center gap-1.5 text-xl font-bold tabular-nums sm:text-2xl">{m?.avgRating ?? 0} <Star className="size-4 shrink-0 fill-primary text-primary" aria-hidden="true" /></p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "profile", label: "Brand Profile & Gallery", icon: ImageIcon },
              {
                id: "industries",
                label: `Industries (${INDUSTRY_ICON_DIRECTORY.length})`,
                icon: LayoutGrid,
              },
              {
                id: "modules",
                label: `Module Icons (${MODULE_ICON_DIRECTORY.length})`,
                icon: TrendingUp,
              },
              { id: "social", label: `Social Brands (${SOCIAL_BRAND_ICONS.length})`, icon: Globe },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              className="min-h-9"
              variant={tab === id ? "hero" : "outline"}
              onClick={() => setTab(id)}
            >
              <Icon className="size-4" /> {label}
            </Button>
          ))}
        </div>

        {tab !== "profile" && (
          <select
            aria-label="Icon style"
            className="h-9 rounded-md border border-border bg-card px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
            value={iconStyle}
            onChange={(e) => setIconStyle(e.target.value as BrandIconStyle)}
          >
            {BRAND_ICON_STYLES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {tab === "profile" && (
        <div className="space-y-4">
          <SectionCard
            title="Business Cover, Logo & SEO Profile"
            description="Upload persistent VPS images, customize your customer-facing icon style, and configure LocalBusiness SEO metadata."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <MediaUploader
                businessId={businessId}
                category="branding"
                label="Upload business cover (landscape)"
                value={form.coverImageUrl}
                onUploaded={(asset) => setForm({ ...form, coverImageUrl: asset.url })}
                onClear={() => setForm({ ...form, coverImageUrl: "" })}
              />
              <MediaUploader
                businessId={businessId}
                category="logo"
                label="Upload secondary / dark-mode logo"
                value={form.secondaryLogoUrl}
                onUploaded={(asset) => setForm({ ...form, secondaryLogoUrl: asset.url })}
                onClear={() => setForm({ ...form, secondaryLogoUrl: "" })}
              />
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div>
                <Label className="text-xs">Tagline</Label>
                <Input
                  placeholder="Fresh flavours, trusted since 2012"
                  value={form.tagline}
                  onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Icon style for customer pages</Label>
                <select
                  aria-label="Icon style for customer pages"
                  className="h-9 w-full rounded-md border border-border bg-card px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
                  value={form.iconStylePref}
                  onChange={(e) =>
                    setForm({ ...form, iconStylePref: e.target.value as typeof form.iconStylePref })
                  }
                >
                  <option value="rounded_square">Rounded Square App</option>
                  <option value="circular">Circular Social</option>
                  <option value="gradient">Gradient App</option>
                  <option value="monochrome">Flat Monochrome</option>
                  <option value="outline">Outline</option>
                  <option value="filled">Filled</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">WhatsApp CTA number</Label>
                <Input
                  placeholder="+1 555 010 1234"
                  value={form.whatsappNumber}
                  onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Website URL</Label>
                <Input
                  placeholder="https://yourbusiness.com"
                  value={form.websiteUrl}
                  onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">SEO Title</Label>
                <Input
                  value={form.seoTitle}
                  onChange={(e) => setForm({ ...form, seoTitle: e.target.value })}
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={form.enableLocalSchema}
                    onChange={(e) => setForm({ ...form, enableLocalSchema: e.target.checked })}
                  />
                  Emit LocalBusiness JSON-LD structured data
                </label>
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">SEO Meta Description</Label>
                <Textarea
                  rows={2}
                  value={form.seoDescription}
                  onChange={(e) => setForm({ ...form, seoDescription: e.target.value })}
                />
              </div>
            </div>

            <Button
              className="mt-4"
              variant="hero"
              disabled={busy}
              onClick={() => void saveProfile()}
            >
              <Save className="size-4" /> Save Growth &amp; Brand Profile
            </Button>
          </SectionCard>

          <SectionCard
            title="Business Photo Gallery"
            description="Multi-image gallery with primary-image selection and safe reference tracking."
          >
            <MediaGalleryUploader
              businessId={businessId}
              entityType="business_gallery"
              mediaCategory="gallery"
              label="Upload storefront, interior, or team photo"
            />
          </SectionCard>
        </div>
      )}

      {tab === "industries" && (
        <SectionCard
          title="Complete Industry & Category Icon Directory"
          description="130+ business categories across 12 groups — zero emoji fallbacks, WCAG-safe contrast, and recommended modules."
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              className="max-w-xs"
              placeholder="Search industry (e.g. bakery, dental, gym)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Filter industry group"
              className="h-9 rounded-md border border-border bg-card px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="All">All 12 groups</option>
              {INDUSTRY_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredIndustries.map((ind) => (
              <div
                key={ind.slug}
                className="flex items-start gap-3 rounded-xl border border-border bg-card p-3"
              >
                <BrandIcon
                  name={ind.lucide}
                  label={ind.label}
                  style={iconStyle}
                  accentFrom={ind.accentFrom}
                  accentTo={ind.accentTo}
                />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-sm">{ind.label}</p>
                  <p className="text-[11px] text-muted-foreground">{ind.group}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {ind.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === "modules" && (
        <SectionCard
          title="Application Module Icon Library"
          description="Consistent iconography across Growth, Reputation, Marketing, Loyalty, Operations, Workforce, and Admin."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {MODULE_ICON_DIRECTORY.map((mod) => (
              <div
                key={mod.key}
                className="flex items-start gap-3 rounded-xl border border-border bg-card p-3"
              >
                <BrandIcon
                  name={mod.lucide}
                  label={mod.label}
                  style={iconStyle}
                  accentFrom={mod.accentFrom}
                  accentTo={mod.accentTo}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{mod.label}</p>
                  <Badge variant="outline" className="mt-0.5 text-[10px]">
                    {mod.group}
                  </Badge>
                  <p className="mt-1 text-xs text-muted-foreground">{mod.description}</p>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === "social" && (
        <SectionCard
          title="Social & Platform Brand Icons"
          description="Original app-icon treatments. External platforms are never displayed as connected until verified with real credentials."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {SOCIAL_BRAND_ICONS.map((brand) => (
              <div
                key={brand.key}
                className="flex items-start gap-3 rounded-xl border border-border bg-card p-3"
              >
                <SocialBrandBadge brand={brand} style={iconStyle} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold">{brand.label}</p>
                    <Badge
                      variant={brand.officialIntegration ? "outline" : "secondary"}
                      className="text-[10px]"
                    >
                      {brand.officialIntegration ? "Setup required" : "Link only"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{brand.note}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="alert-clear-info mt-4 flex items-center gap-2 rounded-xl p-3 text-xs">
            <Sparkles className="size-4 shrink-0" />
            <p>
              Use your existing AI Studio and Content Calendar modules to generate captions and SEO
              descriptions using your configured AI provider.
            </p>
          </div>
        </SectionCard>
      )}
    </div>
  );
}

export function GrowthBrandStudioScreen(props: ModuleScreenProps) {
  return <GrowthExpansionHub businessId={props.businessId} />;
}
