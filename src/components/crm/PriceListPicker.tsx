import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Package, Search, ShoppingBag, Sparkles, Tag, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import {
  buildPriceList,
  inferItemTypeFromSource,
  type PriceItem,
  type PriceItemSource,
} from "@/lib/quote-rules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const SOURCE_LABELS: Record<PriceItemSource | "all", string> = {
  all: "All items",
  service: "Services",
  product: "Products",
  menu: "Catalogue",
  package: "Packages",
  setup: "Setup list",
};

/**
 * Loads the business's unified catalog of Products, Catalogue/Menu items, Booking Services,
 * Multi-Day/Studio Packages, and Setup Services & sub-items for immediate selection in Quotations
 * and Multi-Day Project Sessions.
 */
export function useBusinessPriceList(businessId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["crm", "price-list", businessId],
    enabled: Boolean(businessId) && enabled,
    staleTime: 30_000,
    queryFn: async () => {
      if (!businessId) return [] as PriceItem[];
      const [products, catalog, booking, packages, setupServices] = await Promise.all([
        readAllPages<{
          id: string;
          name: string;
          description: string | null;
          unit: string | null;
          price: number;
          tax_rate: number | null;
        }>((from, to) =>
          supabase
            .from("products")
            .select("id, name, description, unit, price, tax_rate")
            .eq("business_id", businessId)
            .eq("active", true)
            .order("id")
            .range(from, to),
        ).catch(() => [] as { id: string; name: string; description: string | null; unit: string | null; price: number; tax_rate: number | null }[]),
        readAllPages<{ id: string; name: string; description: string | null; price: number }>(
          (from, to) =>
            supabase
              .from("catalog_items")
              .select("id, name, description, price")
              .eq("business_id", businessId)
              .eq("is_available", true)
              .order("id")
              .range(from, to),
        ).catch(() => [] as { id: string; name: string; description: string | null; price: number }[]),
        supabase
          .from("booking_settings")
          .select("services")
          .eq("business_id", businessId)
          .maybeSingle(),
        readAllPages<{ id: string; name: string; deliverables: string | null; price: number }>(
          (from, to) =>
            supabase
              .from("studio_packages")
              .select("id, name, deliverables, price")
              .eq("business_id", businessId)
              .eq("is_active", true)
              .order("id")
              .range(from, to),
        ).catch(() => [] as { id: string; name: string; deliverables: string | null; price: number }[]),
        readAllPages<{
          id: string;
          name: string;
          description: string | null;
          sub_services: unknown;
        }>((from, to) =>
          supabase
            .from("business_services")
            .select("id, name, description, sub_services")
            .eq("business_id", businessId)
            .order("sort_order")
            .range(from, to),
        ).catch(() => [] as { id: string; name: string; description: string | null; sub_services: unknown }[]),
      ]);
      if (booking?.error) throw booking.error;

      const bookingServices = (
        (booking.data?.services ?? []) as { name?: string; price?: number; minutes?: number }[]
      ).filter((x) => x.name && Number.isFinite(Number(x.price ?? 0)) && Number(x.price ?? 0) >= 0);

      const expandedSetup: PriceItem[] = [];
      for (const svc of setupServices) {
        const parentName = String(svc.name ?? "").trim();
        if (parentName) {
          expandedSetup.push({
            name: parentName,
            description: String(svc.description ?? "").trim(),
            price: 0,
            unit: "service",
            tax: null,
            productId: null,
            source: "setup",
            itemType: "service",
          });
        }
        const subs = Array.isArray(svc.sub_services) ? svc.sub_services : [];
        for (const sub of subs) {
          const subName = String(sub ?? "").trim();
          if (!subName) continue;
          expandedSetup.push({
            name: subName,
            description: parentName ? `Under ${parentName}` : "",
            price: 0,
            unit: "unit",
            tax: null,
            productId: null,
            source: "setup",
            itemType: "service",
          });
        }
      }

      return buildPriceList([
        products.map(
          (x): PriceItem => ({
            name: x.name,
            description: x.description ?? "",
            price: Number(x.price),
            unit: x.unit ?? "",
            tax: x.tax_rate == null ? null : Number(x.tax_rate),
            productId: x.id,
            source: "product",
            itemType: "product",
          }),
        ),
        catalog.map(
          (x): PriceItem => ({
            name: x.name,
            description: x.description ?? "",
            price: Number(x.price),
            unit: "",
            tax: null,
            productId: null,
            source: "menu",
            itemType: "product",
          }),
        ),
        bookingServices.map(
          (x): PriceItem => ({
            name: String(x.name),
            description:
              Number(x.minutes ?? 0) > 0 ? `${Number(x.minutes)} min session` : "",
            price: Number(x.price ?? 0),
            unit: "session",
            tax: null,
            productId: null,
            source: "service",
            itemType: "service",
          }),
        ),
        packages.map(
          (x): PriceItem => ({
            name: x.name,
            description: x.deliverables ?? "",
            price: Number(x.price),
            unit: "package",
            tax: null,
            productId: null,
            source: "package",
            itemType: "package",
          }),
        ),
        expandedSetup,
      ]);
    },
  });
}

function SourceIcon({ source }: { source: PriceItemSource }) {
  if (source === "product") return <Package className="size-3.5 text-primary" aria-hidden />;
  if (source === "menu") return <ShoppingBag className="size-3.5 text-primary" aria-hidden />;
  if (source === "package") return <Sparkles className="size-3.5 text-primary" aria-hidden />;
  if (source === "service") return <Wrench className="size-3.5 text-primary" aria-hidden />;
  return <Tag className="size-3.5 text-primary" aria-hidden />;
}

/**
 * Searchable mobile- and desktop-friendly picker over the business's Products, Services,
 * Menu/Catalogue, Packages, and Setup items. Never restricts manual custom entry.
 */
export function PriceListPicker({
  items,
  currency,
  selectedName,
  disabled = false,
  buttonLabel = "Catalog",
  onSelect,
}: {
  items: readonly PriceItem[];
  currency: string;
  selectedName?: string;
  disabled?: boolean;
  buttonLabel?: string;
  onSelect: (item: PriceItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<PriceItemSource | "all">("all");

  const availableSources = useMemo(() => {
    const counts = new Map<PriceItemSource, number>();
    for (const item of items) {
      counts.set(item.source, (counts.get(item.source) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter !== "all" && item.source !== sourceFilter) return false;
      if (!q) return true;
      return `${item.name} ${item.description} ${item.unit}`.toLowerCase().includes(q);
    });
  }, [items, search, sourceFilter]);

  if (items.length === 0) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-8 shrink-0 gap-1 px-2 text-xs"
          disabled={disabled}
          title="Pick from your products, services, menu, or packages"
        >
          <Package className="size-3.5" aria-hidden />
          <span>{buttonLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[320px] max-w-[calc(100vw-2rem)] p-2.5 sm:w-[360px]">
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              className="h-8 pl-8 text-xs"
              placeholder="Search products, services, packages…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", "service", "product", "menu", "package", "setup"] as const).map((src) => {
              const count = src === "all" ? items.length : (availableSources.get(src) ?? 0);
              if (src !== "all" && count === 0) return null;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    sourceFilter === src
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {SOURCE_LABELS[src]} ({count})
                </button>
              );
            })}
          </div>
          <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
            {filtered.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No catalog match — close and type any custom name, unit &amp; rate directly.
              </p>
            ) : (
              filtered.slice(0, 80).map((item) => {
                const isSelected =
                  Boolean(selectedName) &&
                  item.name.trim().toLowerCase() === selectedName?.trim().toLowerCase();
                return (
                  <button
                    key={`${item.source}:${item.name}`}
                    type="button"
                    onClick={() => {
                      onSelect({
                        ...item,
                        itemType: item.itemType ?? inferItemTypeFromSource(item.source),
                      });
                      setOpen(false);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors hover:border-primary hover:bg-accent/50 ${
                      isSelected ? "border-primary bg-primary/5" : "border-transparent"
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span className="mt-0.5 shrink-0">
                        <SourceIcon source={item.source} />
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1 font-medium text-foreground">
                          <span className="truncate">{item.name}</span>
                          {isSelected && <Check className="size-3 shrink-0 text-primary" />}
                        </p>
                        {item.description && (
                          <p className="line-clamp-1 text-[11px] text-muted-foreground">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-medium text-foreground">
                        {item.price > 0 ? formatMoney(item.price, currency) : "Custom"}
                      </p>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {item.itemType ?? inferItemTypeFromSource(item.source)}
                      </Badge>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
