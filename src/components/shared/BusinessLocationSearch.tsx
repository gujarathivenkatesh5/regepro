import { useEffect, useId, useRef, useState } from "react";
import { LocateFixed, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BusinessLocation, LocationSearchResult } from "@/lib/business-location";

type Props = {
  search: (query: string, signal: AbortSignal) => Promise<LocationSearchResult>;
  reverse?: (latitude: number, longitude: number) => Promise<LocationSearchResult>;
  onSelect: (location: BusinessLocation) => void;
  onClear?: () => void;
};
export function BusinessLocationSearch({ search, reverse, onSelect, onClear }: Props) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [locations, setLocations] = useState<BusinessLocation[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const selected = useRef("");
  const generation = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);
  function accept(result: LocationSearchResult) {
    setLocations(result.locations); setActive(-1);
    setMessage(result.status === "not_configured" ? "Location search is not connected yet. Enter your location below." : result.status === "limited" ? "Location search is busy. Enter your location below or try again later." : result.status === "unavailable" ? "Location search is unavailable. You can still enter your location below." : result.locations.length ? "" : "No matching locations. You can enter your location below.");
  }
  useEffect(() => {
    const current = ++generation.current;
    if (query.trim().length < 3 || query === selected.current) { setLoading(false); setLocations([]); setMessage(""); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      void search(query.trim(), controller.signal).then((result) => {
        if (!controller.signal.aborted && generation.current === current) accept(result);
      }).catch(() => {
        if (!controller.signal.aborted && generation.current === current) accept({ locations: [], status: "unavailable" });
      }).finally(() => { if (!controller.signal.aborted && generation.current === current) setLoading(false); });
    }, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, search]);
  const choose = (location: BusinessLocation) => {
    generation.current++; selected.current = location.label; setQuery(location.label); setOpen(false); setLocations([]); setMessage(""); setLoading(false); onSelect(location);
  };
  function locate() {
    if (!reverse || !navigator.geolocation) { setMessage("Location detection is unavailable. Enter your location below."); return; }
    const current = ++generation.current;
    setLoading(true); setOpen(true);
    navigator.geolocation.getCurrentPosition((position) => {
      void reverse(position.coords.latitude, position.coords.longitude).then((result) => {
        if (!alive.current || generation.current !== current) return;
        const first = result.locations[0]; if (first) choose(first); else accept(result);
      }).catch(() => { if (alive.current && generation.current === current) setMessage("Could not find your address. Enter your location below."); }).finally(() => { if (alive.current) setLoading(false); });
    }, () => { if (alive.current && generation.current === current) { setLoading(false); setMessage("Location permission was unavailable. Enter your location below."); } }, { timeout: 10000, maximumAge: 60000 });
  }
  return <div className="relative grid gap-1.5">
    <Label htmlFor={id}>Business Location</Label>
    <div className="flex gap-1">
      <Input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && locations.length > 0} aria-controls={`${id}-results`} aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} autoComplete="off" placeholder="Search city, village, locality, postal code or address..." value={query} maxLength={500} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(event) => { setQuery(event.target.value); setLocations([]); setMessage(""); setOpen(true); setActive(-1); }} onKeyDown={(event) => {
        if (event.key === "Escape") { setOpen(false); event.preventDefault(); }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); setActive((index) => locations.length ? (index + (event.key === "ArrowDown" ? 1 : -1) + locations.length) % locations.length : -1); }
        if (event.key === "Enter" && open && locations.length) { event.preventDefault(); const value = locations[active >= 0 ? active : 0]; if (value) choose(value); }
      }} />
      {loading && <Loader2 aria-label="Searching locations" className="my-auto size-4 shrink-0 animate-spin text-muted-foreground" />}
      {query && <Button type="button" variant="ghost" size="icon" aria-label="Clear location search" onClick={() => { generation.current++; selected.current = ""; setQuery(""); setLocations([]); setMessage(""); onClear?.(); }}><X /></Button>}
      {reverse && <Button type="button" variant="outline" size="icon" aria-label="Use my current location" disabled={loading} onClick={locate}><LocateFixed /></Button>}
    </div>
    {open && locations.length > 0 && <ul id={`${id}-results`} role="listbox" className="absolute top-full z-30 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-popover p-1 shadow-md">
      {locations.map((location, index) => <li key={`${location.latitude}:${location.longitude}`} id={`${id}-${index}`} role="option" aria-selected={active === index} onMouseDown={(event) => event.preventDefault()}><Button type="button" variant={active === index ? "secondary" : "ghost"} className="h-auto w-full justify-start whitespace-normal text-left" onClick={() => choose(location)}>{location.label}</Button></li>)}
    </ul>}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {(locations.length > 0 || selected.current) && <p className="text-xs text-muted-foreground"><a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Powered by Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>}
  </div>;
}