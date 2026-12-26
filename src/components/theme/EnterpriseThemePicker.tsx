import { useMemo, useState } from "react";
import { Check, Moon, Search, Sun } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  THEME_CATALOG,
  THEME_CATEGORIES,
  type ThemeCategory,
  type ThemeDefinition,
} from "@/lib/theme-catalog";
import { cn } from "@/lib/utils";

/**
 * Shared Enterprise Theme Studio picker (all 74 curated themes across 7 collections).
 * Used identically across Account/Admin Appearance, Master Admin Platform Policy, and Business/Review Page Theme settings.
 */
export function EnterpriseThemePicker({
  selectedId,
  onSelect,
  disabled = false,
  maxHeightClass = "max-h-72",
  columnsClass = "grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3",
}: {
  selectedId?: string | null;
  onSelect: (theme: ThemeDefinition) => void;
  disabled?: boolean;
  maxHeightClass?: string;
  columnsClass?: string;
}) {
  const [cat, setCat] = useState<ThemeCategory | "all">("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const s = query.trim().toLowerCase();
    return THEME_CATALOG.filter(
      (t) =>
        (cat === "all" || t.category === cat) &&
        (!s ||
          t.name.toLowerCase().includes(s) ||
          t.category.toLowerCase().includes(s) ||
          (t.industry ?? "").toLowerCase().includes(s)),
    );
  }, [cat, query]);

  return (
    <div className="grid min-w-0 gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search enterprise themes"
            placeholder={`Search ${THEME_CATALOG.length} studio themes…`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 pl-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setCat("all")}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
              cat === "all"
                ? "border-primary bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            All ({THEME_CATALOG.length})
          </button>
          {THEME_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={disabled}
              onClick={() => setCat(c.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                cat === c.id
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface-alt/50 p-4 text-center text-xs text-muted-foreground">
          No themes match &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        <div
          role="radiogroup"
          aria-label="Enterprise Theme Studio presets"
          className={cn(
            "grid gap-2 overflow-y-auto pr-1",
            maxHeightClass,
            columnsClass,
          )}
        >
          {filtered.map((t) => {
            const active = selectedId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onSelect(t)}
                className={cn(
                  "flex min-w-0 items-center gap-2.5 rounded-xl border p-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary/35"
                    : "border-border bg-card hover:bg-accent/40",
                )}
              >
                <span className="flex shrink-0 overflow-hidden rounded-md border border-border" aria-hidden>
                  {[
                    t.tokens.colors.primary,
                    t.tokens.colors.secondary,
                    t.tokens.colors.background,
                    t.tokens.colors.card,
                  ].map((hex, i) => (
                    <span
                      key={`${t.id}-${i}`}
                      className="size-3.5"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{t.name}</span>
                  <span className="flex items-center gap-1 text-[10px] capitalize text-muted-foreground">
                    {t.mode === "dark" ? (
                      <Moon className="size-2.5 shrink-0" aria-hidden />
                    ) : (
                      <Sun className="size-2.5 shrink-0" aria-hidden />
                    )}
                    <span className="truncate">{t.industry || t.category}</span>
                  </span>
                </span>
                {active && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
