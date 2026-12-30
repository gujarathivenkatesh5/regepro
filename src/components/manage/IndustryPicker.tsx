// Beginner-friendly guided business classification flow:
// Search (or Step 1 Industry -> Step 2 Sub-category -> Step 3 Specialty -> Step 4 Optional details).
// Picking a category also updates the base business type (roles, departments, services, menu).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  applyCategorySettings,
  BUSINESS_MODELS,
  OPERATING_STRUCTURES,
  searchDirectory,
  type CategorySetting,
} from "@/lib/industry-directory";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { ItemIcon } from "@/components/icons/ItemIcon";
import { directoryKey } from "@/lib/item-icons";

export type Classification = {
  industry_category: string | null;
  industry_subcategory: string | null;
  industry_item: string | null;
  custom_subcategory: string;
  business_models: string[];
  operating_structures: string[];
};

const QUICK_MODEL_PICKS = [
  "B2C – Business to Consumer",
  "B2B – Business to Business",
  "Appointment-based Services",
  "Retail",
  "On-demand Services",
  "E-commerce",
  "Wholesale",
  "Subscription",
];

const QUICK_STRUCTURE_PICKS = [
  "Single-location business",
  "Multi-branch business",
  "Service-area business",
  "Online-only business",
  "Appointment-based business",
  "Home-based business",
  "Mobile business",
  "Franchise business",
];

export function useCategorySettings() {
  return useQuery({
    queryKey: ["industry-category-settings"],
    staleTime: 300_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("industry_category_settings_list");
      if (error) throw error;
      return (data ?? []) as CategorySetting[];
    },
  });
}

function StepPill({
  num,
  label,
  done,
  active,
  optional,
  onClick,
}: {
  num: number;
  label: string;
  done: boolean;
  active: boolean;
  optional?: boolean;
  onClick?: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
        done
          ? "border-success/40 bg-success/10 font-medium text-foreground"
          : active
            ? "border-primary bg-primary/10 font-semibold text-primary"
            : "border-border/70 bg-background text-muted-foreground"
      } ${onClick ? "cursor-pointer hover:border-primary/60" : "cursor-default"}`}
    >
      {done ? (
        <CheckCircle2 className="size-3.5 shrink-0 text-success" />
      ) : (
        <span
          className={`grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
            active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}
        >
          {num}
        </span>
      )}
      <span>{label}</span>
      {optional && !done && <span className="text-[10px] opacity-75">(optional)</span>}
    </button>
  );
}

function ChipGroup({
  label,
  hint,
  options,
  quickPicks,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  options: readonly string[];
  quickPicks: readonly string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();

  const shown = useMemo(() => {
    if (needle) {
      return options.filter((o) => o.toLowerCase().includes(needle));
    }
    if (showAll) return [...options];
    const quick = quickPicks.filter((p) => options.includes(p));
    const selectedExtra = value.filter((v) => options.includes(v) && !quick.includes(v));
    return [...selectedExtra, ...quick];
  }, [needle, showAll, options, quickPicks, value]);

  return (
    <fieldset className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <legend className="text-xs font-semibold text-foreground">{label}</legend>
        <span className="text-[11px] text-muted-foreground">{hint}</span>
      </div>
      {showAll && (
        <div className="relative max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${label.toLowerCase()}…`}
            className="h-8 pl-8 text-xs"
          />
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {shown.map((o) => {
          const on = value.includes(o);
          const shortText = o.includes(" – ") ? o.split(" – ")[0] : o;
          const desc = o.includes(" – ") ? o.split(" – ")[1] : undefined;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              title={desc}
              onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                on
                  ? "border-primary bg-primary/15 font-medium text-foreground shadow-xs"
                  : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground"
              }`}
            >
              {on && <Check className="size-3 text-primary" />}
              <span>{shortText}</span>
              {desc && <span className="hidden text-[10px] opacity-75 sm:inline">· {desc}</span>}
            </button>
          );
        })}
        {shown.length === 0 && (
          <p className="text-xs text-muted-foreground">No matches for &ldquo;{filter}&rdquo;.</p>
        )}
      </div>
      {!needle && (
        <button
          type="button"
          className="justify-self-start text-xs font-medium text-primary hover:underline"
          onClick={() => {
            setShowAll((v) => !v);
            setFilter("");
          }}
        >
          {showAll ? "Show common choices only" : `Show all ${options.length} choices`}
        </button>
      )}
    </fieldset>
  );
}

export function IndustryPicker({
  value,
  onChange,
  onBaseType,
}: {
  value: Classification;
  onChange: (patch: Partial<Classification>) => void;
  onBaseType: (type: string, customName?: string) => void;
}) {
  const settings = useCategorySettings();
  const allCategories = useMemo(
    () => applyCategorySettings(settings.data ?? [], { includeHidden: true }),
    [settings.data],
  );
  const categories = useMemo(() => {
    const active = allCategories.filter((c) => c.enabled);
    if (value.industry_category && !active.some((c) => c.id === value.industry_category)) {
      const saved = allCategories.find((c) => c.id === value.industry_category);
      if (saved) return [saved, ...active];
    }
    return active;
  }, [allCategories, value.industry_category]);

  const [q, setQ] = useState("");
  const [changingCat, setChangingCat] = useState(false);
  const [showAllCats, setShowAllCats] = useState(false);
  const [subFilter, setSubFilter] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);

  const hits = useMemo(() => searchDirectory(q, categories, 10), [q, categories]);
  const cat = categories.find((c) => c.id === value.industry_category) ?? null;
  const sub = cat?.subcategories.find((s) => s.id === value.industry_subcategory) ?? null;
  const visibleCats = useMemo(
    () => (showAllCats ? categories : categories.slice(0, 8)),
    [showAllCats, categories],
  );
  const filteredSubs = useMemo(() => {
    if (!cat) return [];
    const n = subFilter.trim().toLowerCase();
    if (!n) return cat.subcategories;
    return cat.subcategories.filter(
      (s) =>
        s.label.toLowerCase().includes(n) ||
        (s.items ?? []).some((it) => it.toLowerCase().includes(n)),
    );
  }, [cat, subFilter]);

  const optionalCount = value.business_models.length + value.operating_structures.length;
  const step1Done = Boolean(cat);
  const step2Done = Boolean(sub);
  const step3Done = Boolean(value.industry_item || value.custom_subcategory.trim());

  function pickCategory(id: string) {
    const c = categories.find((x) => x.id === id);
    onChange({ industry_category: id || null, industry_subcategory: null, industry_item: null });
    if (c) onBaseType(c.baseType, c.baseType === "custom" ? c.label : undefined);
    setChangingCat(false);
    setSubFilter("");
  }

  function pickHit(h: (typeof hits)[number]) {
    const c = categories.find((x) => x.id === h.categoryId);
    onChange({
      industry_category: h.categoryId,
      industry_subcategory: h.subId ?? null,
      industry_item: h.item ?? null,
    });
    if (c) {
      onBaseType(c.baseType, c.baseType === "custom" ? (h.item ?? h.subLabel ?? c.label) : undefined);
    }
    setQ("");
    setChangingCat(false);
    setSubFilter("");
  }

  function clearAll() {
    onChange({
      industry_category: null,
      industry_subcategory: null,
      industry_item: null,
      custom_subcategory: "",
    });
    setChangingCat(false);
    setSubFilter("");
  }

  const showCategoryGrid = !cat || changingCat;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {/* Stepper */}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Business type steps">
        <StepPill
          num={1}
          label="Industry"
          done={step1Done && !changingCat}
          active={!step1Done || changingCat}
          onClick={step1Done ? () => setChangingCat((v) => !v) : undefined}
        />
        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden />
        <StepPill
          num={2}
          label="Sub-category"
          done={step2Done}
          active={step1Done && !changingCat && !step2Done}
        />
        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden />
        <StepPill
          num={3}
          label="Specialty"
          done={step3Done}
          active={step2Done && !step3Done}
          optional
        />
        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden />
        <StepPill
          num={4}
          label={optionalCount > 0 ? `Details (${optionalCount})` : "Details"}
          done={optionalCount > 0}
          active={false}
          optional
          onClick={() => setDetailsOpen((v) => !v)}
        />
      </div>

      {settings.isLoading && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Loading business categories…
        </div>
      )}
      {settings.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0" /> Could not load latest admin category
            order. Showing default list.
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-7 px-2 text-xs"
            onClick={() => void settings.refetch()}
          >
            <RefreshCw className="size-3" /> Retry
          </Button>
        </div>
      )}

      {/* Quick universal search (fastest path for beginners) */}
      <div className="rounded-xl border border-primary/20 bg-background/80 p-3">
        <Label htmlFor="industry-search" className="flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="size-3.5 text-primary" aria-hidden />
          Fastest way: search what your business does
        </Label>
        <div className="relative mt-1.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="industry-search"
            className="h-10 pl-9 pr-9 text-sm"
            placeholder="Try: dental clinic, bakery, salon, car dealer, hotel…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQ("");
            }}
          />
          {q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQ("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
          {hits.length > 0 && (
            <ul className="absolute z-30 mt-1.5 max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-xl">
              {hits.map((h, i) => (
                <li key={`${h.categoryId}-${h.subId ?? ""}-${h.item ?? i}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => pickHit(h)}
                  >
                    <HitIcon h={h} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">
                        {h.item ?? h.subLabel ?? h.categoryLabel}
                      </span>
                      {(h.item || h.subLabel) && (
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {[h.categoryLabel, h.item ? h.subLabel : null].filter(Boolean).join(" › ")}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {q.trim().length >= 2 && hits.length === 0 && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            No exact match — choose the closest industry below or pick &ldquo;Other &amp; Custom
            Business Types&rdquo;.
          </p>
        )}
      </div>

      {/* Confirmed selection summary */}
      {cat && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/35 bg-success/[0.08] px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
            <span className="font-semibold text-foreground">Selected:</span>
            <Badge variant="secondary" className="bg-background/90">
              <CategoryIcon id={cat.id} className="mr-1 size-3.5 text-primary" />
              {cat.label}
            </Badge>
            {sub && (
              <>
                <ChevronRight className="size-3 text-muted-foreground" aria-hidden />
                <Badge variant="secondary" className="bg-background/90">
                  <ItemIcon
                    name={sub.label}
                    categoryId={cat.id}
                    keys={[directoryKey(cat.id, sub.id)]}
                    className="mr-1 size-3.5 text-primary"
                  />
                  {sub.label}
                </Badge>
              </>
            )}
            {(value.industry_item || value.custom_subcategory.trim()) && (
              <>
                <ChevronRight className="size-3 text-muted-foreground" aria-hidden />
                <Badge variant="secondary" className="bg-background/90">
                  {value.industry_item || value.custom_subcategory.trim()}
                </Badge>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-7 bg-background text-xs"
              onClick={() => setChangingCat((v) => !v)}
            >
              {changingCat ? "Done" : "Change industry"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
              onClick={clearAll}
            >
              <X className="size-3" /> Clear
            </Button>
          </div>
        </div>
      )}

      {/* Step 1: Visual industry cards */}
      {showCategoryGrid && (
        <fieldset className="grid gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <legend className="text-sm font-semibold text-foreground">
              1. Pick your main industry
            </legend>
            <span className="text-xs text-muted-foreground">
              {showAllCats ? `Showing all ${categories.length}` : "Most popular"}
            </span>
          </div>
          <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
            {visibleCats.map((c) => {
              const on = value.industry_category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickCategory(c.id)}
                  className={`flex min-h-14 min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${
                    on
                      ? "border-primary bg-primary/10 font-semibold text-foreground ring-1 ring-primary/30"
                      : "border-border bg-background hover:border-primary/60 hover:bg-accent/60"
                  }`}
                >
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-lg ${
                      on ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"
                    }`}
                  >
                    <CategoryIcon id={c.id} className="size-4" />
                  </span>
                  <span className="min-w-0 line-clamp-2 leading-snug">
                    {c.label}
                    {!c.enabled ? " (hidden)" : ""}
                  </span>
                </button>
              );
            })}
          </div>
          {categories.length > 8 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="justify-self-start"
              onClick={() => setShowAllCats((v) => !v)}
            >
              {showAllCats ? (
                <>
                  <ChevronUp className="size-3.5" /> Show popular industries only
                </>
              ) : (
                <>
                  <ChevronDown className="size-3.5" /> Browse all {categories.length} industries
                </>
              )}
            </Button>
          )}
        </fieldset>
      )}

      {/* Step 2: Sub-category cards */}
      {cat && !changingCat && (
        <fieldset className="grid gap-2.5 rounded-xl border border-border/80 bg-background/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-sm font-semibold text-foreground">
              2. Pick what fits best inside {cat.label}
            </legend>
            {cat.subcategories.length > 8 && (
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={subFilter}
                  onChange={(e) => setSubFilter(e.target.value)}
                  placeholder="Filter list…"
                  className="h-8 pl-8 text-xs"
                  aria-label="Filter sub-categories"
                />
              </div>
            )}
          </div>
          <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSubs.map((s) => {
              const on = value.industry_subcategory === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    onChange({
                      industry_subcategory: on ? null : s.id,
                      industry_item: null,
                    })
                  }
                  className={`flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${
                    on
                      ? "border-primary bg-primary/10 font-medium text-foreground ring-1 ring-primary/25"
                      : "border-border bg-background hover:border-primary/60 hover:bg-accent/60"
                  }`}
                >
                  <ItemIcon
                    name={s.label}
                    categoryId={cat.id}
                    keys={[directoryKey(cat.id, s.id)]}
                    className="size-4 shrink-0 text-primary"
                  />
                  <span className="min-w-0 flex-1 line-clamp-2 leading-snug">{s.label}</span>
                  {on && <Check className="size-3.5 shrink-0 text-primary" />}
                </button>
              );
            })}
            {filteredSubs.length === 0 && (
              <p className="col-span-full py-2 text-xs text-muted-foreground">
                No sub-categories match &ldquo;{subFilter}&rdquo;.
              </p>
            )}
          </div>
        </fieldset>
      )}

      {/* Step 3: Specific type + custom specialty */}
      {cat && !changingCat && (
        <div className="grid gap-3 rounded-xl border border-border/80 bg-background/60 p-3.5">
          {sub?.items?.length ? (
            <fieldset className="grid gap-2">
              <legend className="text-sm font-semibold text-foreground">
                3. Specific focus <span className="font-normal text-muted-foreground">(optional)</span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {sub.items.map((it) => {
                  const on = value.industry_item === it;
                  return (
                    <button
                      key={it}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onChange({ industry_item: on ? null : it })}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                        on
                          ? "border-primary bg-primary/15 font-medium text-foreground"
                          : "border-border bg-background text-muted-foreground hover:border-primary/60 hover:text-foreground"
                      }`}
                    >
                      {on ? (
                        <Check className="size-3 text-primary" />
                      ) : (
                        <ItemIcon
                          name={it}
                          categoryId={cat.id}
                          keys={[directoryKey(cat.id, sub.id, it)]}
                          className="size-3.5 text-primary"
                        />
                      )}
                      <span>{it}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          <div className="grid gap-1.5 sm:max-w-md">
            <Label htmlFor="industry-custom" className="text-xs font-medium text-foreground">
              {sub?.items?.length
                ? "Not listed? Type your own specialty (optional)"
                : "3. Your own specialty (optional)"}
            </Label>
            <Input
              id="industry-custom"
              maxLength={80}
              placeholder="e.g. Diabetes & endocrine clinic, Kerala tiffin centre"
              value={value.custom_subcategory}
              onChange={(e) => onChange({ custom_subcategory: e.target.value })}
            />
          </div>
        </div>
      )}

      {/* Step 4: Collapsible optional business model & operating setup */}
      <div className="rounded-xl border border-border/80 bg-background/60">
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left"
        >
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
              <span>Optional details: How you sell &amp; operate</span>
              {optionalCount > 0 && (
                <Badge variant="secondary" className="text-[11px]">
                  {optionalCount} selected
                </Badge>
              )}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Skip if unsure — helps fine-tune modules and wording (e.g. single shop, multi-branch,
              retail, appointments).
            </p>
          </div>
          {detailsOpen ? (
            <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        {detailsOpen && (
          <div className="grid gap-4 border-t border-border/60 p-3.5">
            <ChipGroup
              label="Business model"
              hint="Who you serve or how you earn"
              options={BUSINESS_MODELS}
              quickPicks={QUICK_MODEL_PICKS}
              value={value.business_models}
              onChange={(v) => onChange({ business_models: v })}
            />
            <ChipGroup
              label="How you operate"
              hint="Single store, branches, online, etc."
              options={OPERATING_STRUCTURES}
              quickPicks={QUICK_STRUCTURE_PICKS}
              value={value.operating_structures}
              onChange={(v) => onChange({ operating_structures: v })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function HitIcon({
  h,
}: {
  h: { categoryId: string; subId?: string | null; item?: string | null; subLabel?: string | null };
}) {
  const name = h.item ?? h.subLabel;
  if (!name) return <CategoryIcon id={h.categoryId} className="size-4 shrink-0 text-primary" />;
  return (
    <ItemIcon
      name={name}
      categoryId={h.categoryId}
      keys={h.subId ? [directoryKey(h.categoryId, h.subId, h.item ?? undefined)] : []}
      className="size-4 shrink-0 text-primary"
    />
  );
}
