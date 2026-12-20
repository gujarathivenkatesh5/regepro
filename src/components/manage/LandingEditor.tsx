import { useMemo, useState } from "react";
import { languageLabel } from "@/lib/language-script";
import { friendlyDbError } from "@/lib/db-errors";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  Loader2,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { CTA_KINDS, slugify, SLUG_RE, type Cta, type CtaKind } from "@/lib/growth-rules";
import {
  duplicateSection,
  moveSection,
  moveSectionTo,
  newSection,
  parseCta,
  parseSections,
  sectionsSchema,
  SECTION_META,
  SECTION_TYPES,
  type Section,
  type SectionType,
} from "@/lib/landing";
import { generateLandingContent, type LandingContent } from "@/lib/growth.functions";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { LandingView } from "@/components/landing/LandingView";
import { MediaUploader } from "@/components/media/MediaUploader";
import { isImageUrl } from "@/lib/digital-shop";
import { SectionCard, SimpleSelect } from "./shared";
import { cn } from "@/lib/utils";

type Page = Tables<"landing_pages">;

export function LandingEditor({
  page,
  business,
  onClose,
  onSaved,
}: {
  page: Page;
  business: Tables<"businesses">;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [status, setStatus] = useState(page.status);
  const [language, setLanguage] = useState(page.language);
  const [sections, setSections] = useState<Section[]>(() => parseSections(page.sections));
  const [primary, setPrimary] = useState<Cta>(() =>
    parseCta(page.primary_cta, { kind: "form", label: "Enquire now" }),
  );
  const [secondary, setSecondary] = useState<Cta>(() => parseCta(page.secondary_cta));
  const [seoTitle, setSeoTitle] = useState(page.seo_title);
  const [seoDesc, setSeoDesc] = useState(page.seo_description);
  const [ogImage, setOgImage] = useState(page.og_image);
  const [noindex, setNoindex] = useState(page.noindex);
  const [openId, setOpenId] = useState<string | null>(sections[0]?.id ?? null);
  const [addType, setAddType] = useState<SectionType>("services");
  const [device, setDevice] = useState<"phone" | "tablet" | "desktop">("phone");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const touch =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setDirty(true);
    };
  const updateSection = (id: string, patch: Partial<Section>) => {
    setSections((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  async function save(nextStatus = status) {
    const validSections = sectionsSchema.safeParse(sections);
    if (!validSections.success) {
      toast.error("Check your sections before saving. A page can contain up to 30 sections.");
      return false;
    }
    if (!SLUG_RE.test(slug)) {
      toast.error("Web address: small letters, numbers and dashes only.");
      return false;
    }
    if (ogImage && !isImageUrl(ogImage)) {
      toast.error("Upload a share image or paste an https:// link.");
      return false;
    }
    if (nextStatus === "published" && !sections.some((s) => s.visible)) {
      toast.error("Add at least one visible section before publishing.");
      return false;
    }
    const hasVisibleForm = sections.some((s) => s.visible && s.type === "lead_form");
    if (
      nextStatus === "published" &&
      (primary.kind === "form" || secondary.kind === "form") &&
      !hasVisibleForm
    ) {
      toast.error("Add or show an Enquiry form section before publishing with a form button.");
      return false;
    }
    for (const s of sections) {
      if (s.type !== "lead_form") continue;
      if ((s.settings["question"] ?? "").trim().length > 200) {
        toast.error("Extra question in the enquiry form must be 200 characters or fewer.");
        return false;
      }
      const badInterest = (s.settings["interests"] ?? "")
        .split(",")
        .map((x) => x.trim())
        .find((x) => x.length > 200);
      if (badInterest) {
        toast.error("Each interest option in the enquiry form must be 200 characters or fewer.");
        return false;
      }
    }
    setBusy(true);
    const { error } = await supabase
      .from("landing_pages")
      .update({
        title: title.trim().slice(0, 120) || "Untitled page",
        slug,
        status: nextStatus,
        language,
        sections: validSections.data as unknown as NonNullable<Json>,
        primary_cta: primary as unknown as NonNullable<Json>,
        secondary_cta: secondary as unknown as NonNullable<Json>,
        seo_title: seoTitle.slice(0, 70),
        seo_description: seoDesc.slice(0, 170),
        og_image: ogImage.trim(),
        noindex,
        ...(nextStatus === "published" && status !== "published"
          ? { published_at: new Date().toISOString() }
          : {}),
      })
      .eq("id", page.id);
    setBusy(false);
    if (error) {
      toast.error(
        error.code === "23505"
          ? "Another page already uses this web address."
          : friendlyDbError(error),
      );
      return false;
    }
    setStatus(nextStatus);
    setDirty(false);
    toast.success(nextStatus === "published" ? "Saved and published" : "Saved");
    onSaved();
    return true;
  }

  function applyAi(c: LandingContent) {
    setSections((list) => {
      let next = [...list];
      const ensure = (type: SectionType) => {
        let s = next.find((x) => x.type === type);
        if (!s) {
          s = newSection(type);
          next = type === "hero" ? [s, ...next] : [...next, s];
        }
        return s.id;
      };
      const set = (id: string, patch: Partial<Section>) => {
        next = next.map((s) => (s.id === id ? { ...s, ...patch } : s));
      };
      set(ensure("hero"), { title: c.headline, subtitle: c.subheadline });
      set(ensure("about"), {
        body: [c.description, ...c.benefits.map((b) => `• ${b}`)].filter(Boolean).join("\n"),
      });
      if (c.services.length)
        set(ensure("services"), {
          items: c.services.map((s) => ({ title: s.title, text: s.text, extra: "" })),
        });
      if (c.faqs.length)
        set(ensure("faq"), { items: c.faqs.map((f) => ({ title: f.q, text: f.a, extra: "" })) });
      return next;
    });
    if (c.cta) setPrimary((p) => ({ ...p, label: c.cta }));
    if (c.seoTitle) setSeoTitle(c.seoTitle.slice(0, 70));
    if (c.metaDescription) setSeoDesc(c.metaDescription.slice(0, 170));
    setDirty(true);
    toast.success("AI text added — check and edit before publishing");
  }

  const previewPage = useMemo(
    () => ({ title, sections, primary_cta: primary, secondary_cta: secondary }),
    [title, sections, primary, secondary],
  );

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="glass sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl p-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!dirty || window.confirm("Leave without saving changes?")) onClose();
          }}
        >
          <ArrowLeft /> Pages
        </Button>
        <p className="min-w-0 flex-1 truncate font-semibold">{title}</p>
        <Badge variant={status === "published" ? "default" : "secondary"} className="capitalize">
          {status}
          {dirty ? " · unsaved" : ""}
        </Badge>
        <Button variant="glass" size="sm" disabled={busy} onClick={() => save()}>
          {busy ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
        {status === "published" ? (
          <>
            <Button variant="glass" size="sm" disabled={busy} onClick={() => save("draft")}>
              <EyeOff /> Unpublish
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={`/p/${business.id}/${slug}`} target="_blank" rel="noreferrer">
                <Globe /> View live
              </a>
            </Button>
          </>
        ) : (
          <Button variant="hero" size="sm" disabled={busy} onClick={() => save("published")}>
            <Globe /> Publish
          </Button>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <AiAssistant businessId={business.id} language={language} onApply={applyAi} />

          <SectionCard title="Page settings">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="le-title">Page name</Label>
                <Input
                  id="le-title"
                  maxLength={120}
                  value={title}
                  onChange={(e) => touch(setTitle)(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="le-slug">Web address</Label>
                <Input
                  id="le-slug"
                  maxLength={60}
                  value={slug}
                  onChange={(e) => touch(setSlug)(slugify(e.target.value))}
                />
                <p className="break-all font-mono text-[11px] text-muted-foreground">
                  /p/{business.id}/{slug}
                </p>
              </div>
              <SimpleSelect
                id="le-lang"
                label="Page language"
                value={language}
                onChange={touch(setLanguage)}
                options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))}
              />
              <div />
              <CtaEditor
                id="le-cta1"
                label="Main button"
                value={primary}
                onChange={touch(setPrimary)}
              />
              <CtaEditor
                id="le-cta2"
                label="Second button"
                value={secondary}
                onChange={touch(setSecondary)}
              />
            </div>
          </SectionCard>

          <SectionCard
            title="Sections"
            description="Add, reorder, hide or edit. Header and footer come from your business profile."
          >
            <div className="mb-3 flex gap-2">
              <SimpleSelect
                id="le-add"
                value={addType}
                onChange={(v) => setAddType(v as SectionType)}
                options={SECTION_TYPES.map((t) => ({ value: t, label: SECTION_META[t].label }))}
                className="flex-1"
              />
              <Button
                variant="glass"
                disabled={sections.length >= 30}
                onClick={() => {
                  const s = newSection(addType);
                  setSections((l) => [...l, s]);
                  setOpenId(s.id);
                  setDirty(true);
                }}
              >
                <Plus /> Add
              </Button>
            </div>
            <ul className="grid min-w-0 grid-cols-1 gap-2">
              {sections.map((s, i) => (
                <li
                  key={s.id}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    setSections((list) =>
                      moveSectionTo(list, event.dataTransfer.getData("text/plain"), s.id),
                    );
                    setDirty(true);
                  }}
                  className={cn(
                    "min-w-0 rounded-xl border",
                    openId === s.id ? "border-primary/60" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-1 p-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      draggable
                      title="Drag to reorder"
                      aria-label="Drag section to reorder"
                      className="cursor-grab shrink-0"
                      onDragStart={(event) => {
                        event.dataTransfer.setData("text/plain", s.id);
                        event.dataTransfer.effectAllowed = "move";
                      }}
                    >
                      <GripVertical />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-w-0 flex-1 justify-start truncate px-1 text-left text-sm"
                      onClick={() => setOpenId(openId === s.id ? null : s.id)}
                      aria-expanded={openId === s.id}
                    >
                      <span className="text-xs text-muted-foreground">
                        {SECTION_META[s.type].label} ·{" "}
                      </span>
                      {s.title || "(no title)"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Move up"
                      disabled={i === 0}
                      onClick={() => {
                        setSections((l) => moveSection(l, s.id, -1));
                        setDirty(true);
                      }}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Move down"
                      disabled={i === sections.length - 1}
                      onClick={() => {
                        setSections((l) => moveSection(l, s.id, 1));
                        setDirty(true);
                      }}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={s.visible ? "Hide section" : "Show section"}
                      onClick={() => updateSection(s.id, { visible: !s.visible })}
                    >
                      {s.visible ? <Eye /> : <EyeOff />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Duplicate section"
                      title="Duplicate section"
                      disabled={sections.length >= 30}
                      onClick={() => {
                        setSections((list) => duplicateSection(list, s.id));
                        setDirty(true);
                      }}
                    >
                      <Copy />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove section"
                      onClick={() => {
                        setSections((l) => l.filter((x) => x.id !== s.id));
                        setDirty(true);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {openId === s.id && (
                    <SectionFields
                      businessId={business.id}
                      section={s}
                      onChange={(p) => updateSection(s.id, p)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title="Search & sharing (SEO)">
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="le-seo">SEO title ({seoTitle.length}/70)</Label>
                <Input
                  id="le-seo"
                  maxLength={70}
                  value={seoTitle}
                  onChange={(e) => touch(setSeoTitle)(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="le-desc">Meta description ({seoDesc.length}/170)</Label>
                <Textarea
                  id="le-desc"
                  rows={2}
                  maxLength={170}
                  value={seoDesc}
                  onChange={(e) => touch(setSeoDesc)(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="le-og">Share image (optional)</Label>
                <MediaUploader
                  businessId={business.id}
                  category="campaign"
                  label="Upload share image"
                  value={ogImage || ""}
                  onUploaded={(a) => touch(setOgImage)(a.url)}
                  onClear={() => touch(setOgImage)("")}
                />
                <Input
                  id="le-og"
                  maxLength={500}
                  value={ogImage}
                  onChange={(e) => touch(setOgImage)(e.target.value)}
                  placeholder="Or paste https://…"
                />
              </div>
              <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
                Hide from Google search (noindex){" "}
                <Switch checked={noindex} onCheckedChange={touch(setNoindex)} />
              </label>
            </div>
          </SectionCard>
        </div>

        <div className="min-w-0 2xl:sticky 2xl:top-20 2xl:self-start">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Live preview</p>
            <div className="flex gap-1">
              <Button
                variant={device === "phone" ? "glass" : "ghost"}
                size="icon"
                aria-label="Phone preview"
                onClick={() => setDevice("phone")}
              >
                <Smartphone />
              </Button>
              <Button
                variant={device === "tablet" ? "glass" : "ghost"}
                size="icon"
                aria-label="Tablet preview"
                onClick={() => setDevice("tablet")}
              >
                <Tablet />
              </Button>
              <Button
                variant={device === "desktop" ? "glass" : "ghost"}
                size="icon"
                aria-label="Desktop preview"
                onClick={() => setDevice("desktop")}
              >
                <Monitor />
              </Button>
            </div>
          </div>
          <div
            className={cn(
              "mx-auto max-h-[80vh] w-full min-w-0 overflow-y-auto rounded-2xl border border-border bg-background",
              device === "phone"
                ? "max-w-[400px]"
                : device === "tablet"
                  ? "max-w-[768px]"
                  : "w-full",
            )}
          >
            <LandingView business={business} page={previewPage} preview />
          </div>
        </div>
      </div>
    </div>
  );
}

function CtaEditor({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: Cta;
  onChange: (c: Cta) => void;
}) {
  return (
    <div className="grid gap-1.5 rounded-xl border border-border p-3">
      <SimpleSelect
        id={id}
        label={label}
        value={value.kind}
        onChange={(k) =>
          onChange({
            ...value,
            kind: k as CtaKind,
            label: value.label || CTA_KINDS.find((c) => c.id === k)?.label.split(" (")[0] || "",
          })
        }
        options={CTA_KINDS.map((c) => ({ value: c.id, label: c.label }))}
      />
      {value.kind !== "none" && (
        <Input
          aria-label={`${label} text`}
          maxLength={40}
          value={value.label}
          onChange={(e) => onChange({ ...value, label: e.target.value })}
          placeholder="Button text"
        />
      )}
      {value.kind === "link" && (
        <Input
          aria-label={`${label} link`}
          maxLength={500}
          value={value.url ?? ""}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
          placeholder="https://…"
        />
      )}
    </div>
  );
}

function SectionFields({
  businessId,
  section: s,
  onChange,
}: {
  businessId: string;
  section: Section;
  onChange: (p: Partial<Section>) => void;
}) {
  const meta = SECTION_META[s.type];
  const items = meta.items;
  const id = (k: string) => `sf-${s.id}-${k}`;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 border-t border-border p-3">
      <p className="text-xs text-muted-foreground">{meta.hint}</p>
      <div className="grid gap-1.5">
        <Label htmlFor={id("t")}>{s.type === "announcement" ? "Text" : "Title"}</Label>
        <Input
          id={id("t")}
          maxLength={200}
          value={s.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </div>
      {s.type !== "announcement" && !meta.noBody && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor={id("s")}>Subtitle</Label>
            <Input
              id={id("s")}
              maxLength={400}
              value={s.subtitle}
              onChange={(e) => onChange({ subtitle: e.target.value })}
            />
          </div>
          {s.type !== "lead_form" && (
            <div className="grid gap-1.5">
              <Label htmlFor={id("b")}>Text</Label>
              <Textarea
                id={id("b")}
                rows={3}
                maxLength={4000}
                value={s.body}
                onChange={(e) => onChange({ body: e.target.value })}
              />
            </div>
          )}
        </>
      )}
      {meta.settings?.map((f) => (
        <div key={f.key} className="grid gap-1.5">
          <Label htmlFor={id(f.key)}>{f.label}</Label>
          <Input
            id={id(f.key)}
            maxLength={s.type === "lead_form" && f.key === "question" ? 200 : 500}
            placeholder={f.placeholder}
            value={s.settings[f.key] ?? ""}
            onChange={(e) => onChange({ settings: { ...s.settings, [f.key]: e.target.value } })}
          />
        </div>
      ))}
      {items && (
        <div className="grid gap-2">
          {s.items.map((it, i) => (
            <div key={i} className="grid gap-2 rounded-lg bg-secondary/30 p-2">
              <div className="flex gap-2">
                <Input
                  aria-label={items.title}
                  placeholder={items.title}
                  maxLength={200}
                  value={it.title}
                  onChange={(e) =>
                    onChange({
                      items: s.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                    })
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove item"
                  onClick={() => onChange({ items: s.items.filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </Button>
              </div>
              {items.text && (
                <Textarea
                  aria-label={items.text}
                  placeholder={items.text}
                  rows={2}
                  maxLength={1500}
                  value={it.text}
                  onChange={(e) =>
                    onChange({
                      items: s.items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)),
                    })
                  }
                />
              )}
              {items.extra &&
                (s.type === "gallery" ? (
                  <div className="grid gap-2">
                    <MediaUploader
                      businessId={businessId}
                      category="gallery"
                      label="Upload gallery image"
                      value={it.extra || ""}
                      onUploaded={(a) =>
                        onChange({
                          items: s.items.map((x, j) => (j === i ? { ...x, extra: a.url } : x)),
                        })
                      }
                      onClear={() =>
                        onChange({
                          items: s.items.map((x, j) => (j === i ? { ...x, extra: "" } : x)),
                        })
                      }
                    />
                    <Input
                      aria-label={items.extra}
                      placeholder="Or paste https://…"
                      maxLength={500}
                      value={it.extra}
                      onChange={(e) =>
                        onChange({
                          items: s.items.map((x, j) =>
                            j === i ? { ...x, extra: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </div>
                ) : (
                  <Input
                    aria-label={items.extra}
                    placeholder={items.extra}
                    maxLength={500}
                    value={it.extra}
                    onChange={(e) =>
                      onChange({
                        items: s.items.map((x, j) =>
                          j === i ? { ...x, extra: e.target.value } : x,
                        ),
                      })
                    }
                  />
                ))}
            </div>
          ))}
          <Button
            variant="glass"
            size="sm"
            className="justify-self-start"
            disabled={s.items.length >= (items.max ?? 40)}
            onClick={() => onChange({ items: [...s.items, { title: "", text: "", extra: "" }] })}
          >
            <Plus /> Add {items.title.toLowerCase()}
          </Button>
        </div>
      )}
    </div>
  );
}

function AiAssistant({
  businessId,
  language,
  onApply,
}: {
  businessId: string;
  language: string;
  onApply: (c: LandingContent) => void;
}) {
  const gen = useServerFn(generateLandingContent);
  const [f, setF] = useState({
    product: "",
    audience: "",
    objective: "",
    offer: "",
    tone: "friendly",
  });
  const [lang, setLang] = useState(language);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      onApply(await gen({ data: { businessId, ...f, language: lang as "English" } }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't write the page");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="glass rounded-2xl p-5">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <Wand2 className="size-4 text-primary" /> AI page writer
      </summary>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="ai-p">Product or service</Label>
          <Input
            id="ai-p"
            maxLength={200}
            value={f.product}
            onChange={(e) => setF({ ...f, product: e.target.value })}
            placeholder="e.g. Wedding photography"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ai-a">Target customer</Label>
          <Input
            id="ai-a"
            maxLength={200}
            value={f.audience}
            onChange={(e) => setF({ ...f, audience: e.target.value })}
            placeholder="e.g. couples in Kurnool"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ai-o">Campaign goal</Label>
          <Input
            id="ai-o"
            maxLength={200}
            value={f.objective}
            onChange={(e) => setF({ ...f, objective: e.target.value })}
            placeholder="e.g. get booking enquiries"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ai-of">Special offer (optional)</Label>
          <Input
            id="ai-of"
            maxLength={300}
            value={f.offer}
            onChange={(e) => setF({ ...f, offer: e.target.value })}
          />
        </div>
        <SimpleSelect
          id="ai-lang"
          label="Language"
          value={lang}
          onChange={setLang}
          options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))}
        />
        <SimpleSelect
          id="ai-tone"
          label="Brand tone"
          value={f.tone}
          onChange={(v) => setF({ ...f, tone: v })}
          options={["friendly", "professional", "premium", "festive", "simple"].map((t) => ({
            value: t,
            label: t.charAt(0).toUpperCase() + t.slice(1),
          }))}
        />
        <Button variant="hero" className="sm:col-span-2" disabled={busy} onClick={run}>
          {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Write headline, text, FAQs &
          SEO
        </Button>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Fills the hero, about, services, FAQ and SEO fields. You can edit everything before
          publishing.
        </p>
      </div>
    </details>
  );
}
