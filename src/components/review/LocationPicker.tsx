import { useMemo, useState } from "react";
import { Check, Globe, Home, MapPin, MapPinned, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  LOCATION_SEARCH_FROM, locationGroup, locationLine, locationTypeLabel, searchLocations,
  type LocationChoice, type PublicLocation, type PublicLocations,
} from "@/lib/review-locations";

const SHOWN = 30;
const iconFor = (type: string) => (type === "online" ? Globe : type === "service_area" ? MapPinned : type === "home_service" || type === "customer_visit" ? Home : MapPin);

/** "Where did you purchase, visit, or receive our service?" Options come only from the business's own visible list. */
export function LocationPicker({
  data,
  value,
  onChange,
  error = false,
}: {
  data: PublicLocations;
  value: LocationChoice;
  onChange: (c: LocationChoice) => void;
  error?: boolean;
}) {
  const [query, setQuery] = useState("");
  const searchable = data.locations.length >= LOCATION_SEARCH_FROM;
  const found = useMemo(() => searchLocations(data.locations, query), [data.locations, query]);
  // A chosen location stays on screen even when the search no longer matches it.
  const selected = value.kind === "location" ? data.locations.find((l) => l.id === value.id) : undefined;
  const shown = useMemo(() => {
    const list = found.slice(0, SHOWN);
    return selected && !list.includes(selected) ? [selected, ...list] : list;
  }, [found, selected]);
  const places = shown.filter((l) => locationGroup(l.type) === "location");
  const areas = shown.filter((l) => locationGroup(l.type) === "service_area");
  const grouped = places.length > 0 && areas.length > 0;

  const option = (l: PublicLocation, idx: number) => {
    const on = value.kind === "location" && value.id === l.id;
    const Icon = iconFor(l.type);
    return (
      <button
        key={l.id}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => onChange({ kind: "location", id: l.id })}
        style={{ "--stagger-i": idx } as React.CSSProperties}
        className={cn(
          "animate-stagger grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3 py-2 text-left transition-[color,background-color,border-color,transform,box-shadow] duration-150 active:scale-[0.985] motion-reduce:animate-none motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          on ? "border-primary bg-primary/10 shadow-xs ring-1 ring-primary/25" : "border-border bg-surface-alt hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-xs motion-reduce:hover:translate-y-0",
        )}
      >
        <Icon className={cn("size-5 shrink-0 transition-transform duration-150", on ? "scale-110 text-primary" : "text-muted-foreground")} aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{locationLine(l)}</span>
          <span className="block truncate text-xs text-muted-foreground">{locationTypeLabel(l.type, l.typeLabel)}</span>
        </span>
        {on && <Check className="size-4 shrink-0 animate-pop-in text-primary motion-reduce:animate-none" aria-hidden />}
      </button>
    );
  };

  return (
    <section
      className={cn(
        "glass mt-4 animate-float-in rounded-3xl border border-primary/20 p-4 motion-reduce:animate-none sm:p-5",
        error && value.kind === "none" && "ring-2 ring-destructive/70",
      )}
      aria-labelledby="review-location-title"
      aria-invalid={error && value.kind === "none" ? true : undefined}
    >
      <h2 id="review-location-title" className="scroll-mt-20 text-center text-lg font-semibold">
        Where did you purchase, visit, or receive our service?
      </h2>
      <p
        className={cn(
          "mt-1 text-center text-sm",
          error && value.kind === "none"
            ? "font-medium text-destructive"
            : "text-muted-foreground",
        )}
      >
        {error && value.kind === "none"
          ? "Please select one option below before continuing."
          : "Select the location that best matches your actual experience."}
      </p>
      {searchable && (
        <div className="relative mt-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="pl-9" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or area" aria-label="Search locations" maxLength={60} />
        </div>
      )}
      <div role="radiogroup" aria-labelledby="review-location-title" className="mt-4 grid gap-4">
        {places.length > 0 && (
          <div className="grid gap-2">
            {grouped && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Locations</p>}
            {places.map((l, i) => option(l, i))}
          </div>
        )}
        {areas.length > 0 && (
          <div className="grid gap-2">
            {grouped && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Service areas</p>}
            {areas.map((l, i) => option(l, places.length + i))}
          </div>
        )}
        {!shown.length && <p className="text-center text-sm text-muted-foreground">No location matches “{query.trim()}”.</p>}
        {found.length > SHOWN && <p className="text-center text-xs text-muted-foreground">Showing {SHOWN} of {found.length}. Search to narrow the list.</p>}
        {data.allowOther && (
          <button
            type="button"
            role="radio"
            aria-checked={value.kind === "other"}
            onClick={() => onChange({ kind: "other", note: value.kind === "other" ? value.note : "" })}
            className={cn(
              "grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              value.kind === "other" ? "border-primary bg-primary/10 ring-1 ring-primary/25" : "border-dashed border-border hover:border-primary/50",
            )}
          >
            <span>Other location / not listed</span>
            {value.kind === "other" && <Check className="size-4 shrink-0 animate-pop-in text-primary motion-reduce:animate-none" aria-hidden />}
          </button>
        )}
      </div>
      {value.kind === "other" && (
        <div className="mt-3 grid gap-1.5 animate-pop-in motion-reduce:animate-none">
          <Label htmlFor="review-location-note">Where was it? (optional)</Label>
          <Input id="review-location-note" maxLength={120} value={value.note} onChange={(e) => onChange({ kind: "other", note: e.target.value })} placeholder="For example: at my home, at an exhibition" />
        </div>
      )}
    </section>
  );
}
