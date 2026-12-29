import { MediaUploader } from "@/components/media/MediaUploader";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Save, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { asUntypedDb } from "@/lib/untyped-db";
import type { Tables } from "@/integrations/supabase/types";
import { EMAIL_RE } from "@/lib/review-rules";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { LocationPickerMap } from "@/components/shared/LocationPickerMap";
import { findLocation } from "@/lib/location.functions";
import { validTimeZone, type BusinessLocation } from "@/lib/business-location";
import { formatLocalTime, localDay, sunTimes, utcOffset } from "@/lib/sun-times";
import { ALL_COUNTRY_OPTIONS, countryLocale } from "@/lib/world-locale";
import { getTaxPreset } from "@/lib/global-tax-rules";
import { saveGlobalSettings } from "@/lib/worldwide-os.functions";
import { invalidateBusinessConfig } from "@/lib/config-sync";

type Business = Tables<"businesses">;
const FIELDS = [
  ["address", "Address", 300],
  ["city", "City / town / village", 100],
  ["district", "District / county", 100],
  ["state", "State / province / region", 100],
  ["country", "Country", 100],
  ["postal_code", "Postal code / PIN / ZIP", 20],
  ["business_email", "Business email (public)", 255],
  ["website", "Website", 300],
] as const;
type Key = "description" | (typeof FIELDS)[number][0];

function pickProfile(b: Business): Record<Key, string> {
  return {
    description: b.description, address: b.address, city: b.city, district: b.district ?? "", state: b.state, country: b.country,
    postal_code: b.postal_code, business_email: b.business_email, website: b.website,
  };
}
type Geo = { latitude: number | null; longitude: number | null; timezone: string };
const pickGeo = (b: Business): Geo => ({ latitude: b.latitude, longitude: b.longitude, timezone: b.timezone ?? "" });

/** Business profile details. Name, phone, logo, services and the Google link live in "Business setup". */
export function ProfileTab({ business }: { business: Business }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => pickProfile(business));
  const [geo, setGeo] = useState(() => pickGeo(business));
  const [busy, setBusy] = useState(false);
  const [baseline, setBaseline] = useState(() => ({
    id: business.id,
    form: JSON.stringify(pickProfile(business)),
    geo: JSON.stringify(pickGeo(business)),
  }));
  const dirty = JSON.stringify(form) !== baseline.form || JSON.stringify(geo) !== baseline.geo;
  const initIdRef = useRef(business.id);
  useEffect(() => {
    const nextForm = pickProfile(business);
    const nextGeo = pickGeo(business);
    const nextFormSnap = JSON.stringify(nextForm);
    const nextGeoSnap = JSON.stringify(nextGeo);
    if (initIdRef.current !== business.id || !dirty) {
      initIdRef.current = business.id;
      setForm(nextForm);
      setGeo(nextGeo);
      setBaseline({ id: business.id, form: nextFormSnap, geo: nextGeoSnap });
    }
  }, [business, dirty]);
  const lookup = useServerFn(findLocation);
  const saveGlobalFn = useServerFn(saveGlobalSettings);
  const [syncingLocale, setSyncingLocale] = useState(false);
  const detectedLocale = countryLocale(form.country);
  const detectedTax = getTaxPreset(detectedLocale.iso);

  async function applyCountryDefaults() {
    if (!form.country.trim()) {
      toast.error("Enter or pick a country first");
      return;
    }
    setSyncingLocale(true);
    try {
      setGeo((g) => ({ ...g, timezone: detectedLocale.timezone }));
      const { error: bizErr } = await supabase
        .from("businesses")
        .update({ country: form.country.trim(), timezone: detectedLocale.timezone })
        .eq("id", business.id);
      if (bizErr) {
        toast.error(bizErr.message);
        return;
      }
      const { data: existingGlobal } = await asUntypedDb(supabase)
        .from<{ tax_id_value?: string | null; default_language?: string | null }>("business_global_settings")
        .select("tax_id_value, default_language")
        .eq("business_id", business.id)
        .maybeSingle();
      await saveGlobalFn({
        data: {
          businessId: business.id,
          country_iso: detectedLocale.iso,
          currency: detectedLocale.currency,
          tax_system: detectedTax.taxSystem,
          tax_label: detectedTax.taxLabel,
          tax_rate: detectedTax.standardRate,
          tax_inclusive: detectedTax.defaultInclusive,
          tax_id_label: detectedTax.taxIdLabel,
          tax_id_value: existingGlobal?.tax_id_value ?? "",
          invoice_title: detectedTax.invoiceTitle,
          default_language: existingGlobal?.default_language || "en",
          rtl_enabled: Boolean(detectedTax.rtl),
        },
      });
      await invalidateBusinessConfig(qc, business.id, ["profile"]);
      toast.success(
        `Applied ${form.country.trim()} defaults (${detectedLocale.currency}, ${detectedTax.taxLabel}, ${detectedLocale.timezone})`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not apply country defaults");
    } finally {
      setSyncingLocale(false);
    }
  }
  const search = useCallback((query: string, signal: AbortSignal) => lookup({ data: { mode: "search", query }, signal }), [lookup]);
  const reverse = useCallback((latitude: number, longitude: number) => lookup({ data: { mode: "reverse", latitude, longitude } }), [lookup]);
  // Fill only what the provider actually returned; blanks never wipe what the owner already typed.
  const apply = (l: BusinessLocation) => {
    setForm((f) => ({ ...f, address: l.address || f.address, city: l.city || f.city, district: l.district || f.district, state: l.state || f.state, country: l.country || f.country, postal_code: l.postalCode || f.postal_code }));
    setGeo((g) => ({ latitude: l.latitude, longitude: l.longitude, timezone: l.timezone || g.timezone }));
  };
  const moveMarker = (latitude: number, longitude: number) => {
    setGeo((g) => ({ ...g, latitude, longitude }));
    void reverse(latitude, longitude).then((r) => { const first = r.locations[0]; if (first) apply({ ...first, latitude, longitude }); }).catch(() => undefined);
  };
  const tz = validTimeZone(geo.timezone);
  const sun = geo.latitude != null && geo.longitude != null && tz ? sunTimes(localDay(tz), geo.latitude, geo.longitude) : null;

  async function save() {
    const v = Object.fromEntries(Object.entries(form).map(([k, x]) => [k, x.trim()])) as Record<Key, string>;
    if (v.business_email && !EMAIL_RE.test(v.business_email)) { toast.error("Enter a valid business email"); return; }
    if (v.website && !/^https?:\/\/\S+\.\S+/i.test(v.website)) { toast.error("Website must start with https://"); return; }
    if (v.postal_code && !/^[A-Za-z0-9 -]{3,12}$/.test(v.postal_code)) { toast.error("Check the postal code"); return; }
    const timezone = geo.timezone.trim();
    if (timezone && !validTimeZone(timezone)) { toast.error("Enter a time zone like Asia/Kolkata or Europe/London"); return; }
    setBusy(true);
    const { error } = await supabase.from("businesses").update({ ...v, district: v.district || null, latitude: geo.latitude, longitude: geo.longitude, ...(timezone ? { timezone } : {}) }).eq("id", business.id);
    setBusy(false);
    if (error) { toast.error("Couldn't save. You may not have access to this business."); return; }
    setBaseline({ id: business.id, form: JSON.stringify(form), geo: JSON.stringify(geo) });
    toast.success("Profile saved");
    void invalidateBusinessConfig(qc, business.id, ["profile"]);
    void qc.invalidateQueries({ queryKey: ["business-premises", business.id] });
    void qc.invalidateQueries({ queryKey: ["manage-business", business.id] });
  }

  return (
    <div className="glass grid gap-4 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">Business profile</h2>
        <p className="text-sm text-muted-foreground">Name, phone numbers, services and the Google review link are in “Business setup”.</p>
      </div>
      <div className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="grid size-16 place-items-center overflow-hidden rounded-2xl border border-border bg-card p-1">
          {business.logo_url ? (
            <img src={business.logo_url} alt={`${business.name} logo`} className="size-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">No logo</span>
          )}
        </div>
        <div className="grid gap-2">
          <MediaUploader
            businessId={business.id}
            category="logo"
            label="Business logo"
            value={business.logo_url || ""}
            adjustAsLogo={false}
            onUploaded={async (asset) => {
              const { error } = await supabase
                .from("businesses")
                .update({ logo_url: asset.url })
                .eq("id", business.id);
              if (error) {
                toast.error(error.message);
                return;
              }
              await invalidateBusinessConfig(qc, business.id, ["setup", "profile"]);
              toast.success("Logo updated everywhere");
            }}
            onClear={async () => {
              const { error } = await supabase
                .from("businesses")
                .update({ logo_url: "" })
                .eq("id", business.id);
              if (error) {
                toast.error(error.message);
                return;
              }
              await invalidateBusinessConfig(qc, business.id, ["setup", "profile"]);
              toast.success("Logo removed");
            }}
          />
          {business.logo_url && (
            <LogoAdjustButton
              logoUrl={business.logo_url}
              businessId={business.id}
              label="Crop, zoom, rotate & adjust logo"
              className="justify-self-start"
            />
          )}
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pf-description">Description</Label>
        <Textarea id="pf-description" rows={3} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </div>
      <div className="grid gap-3 rounded-xl border border-border p-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
          <Badge variant="secondary" className="shrink-0">
            Synced with Business Setup Premises
          </Badge>
          <span className="text-muted-foreground">
            These coordinates are synchronized with Business Setup Premises and strictly verify
            Table Orders, Staff Attendance, and Loyalty Check-ins.
          </span>
        </div>
        <BusinessLocationSearch search={search} reverse={reverse} onSelect={apply} onClear={() => setGeo((g) => ({ ...g, latitude: null, longitude: null }))} />
        <p className="text-xs text-muted-foreground">Pick your location once and the address fields below fill in. Nothing is saved until you press Save.</p>
        {geo.latitude != null && geo.longitude != null && <>
          <LocationPickerMap latitude={geo.latitude} longitude={geo.longitude} onMove={moveMarker} />
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Coordinates</dt><dd data-testid="profile-coordinates">{geo.latitude.toFixed(6)}, {geo.longitude.toFixed(6)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Local time zone</dt><dd data-testid="profile-timezone">{tz ? `${tz} (${utcOffset(tz)})` : "Not set"}</dd></div>
            {sun && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Today at this location</dt><dd>{sun.polar === "day" ? "Sun stays up all day" : sun.polar === "night" ? "Sun stays down all day" : `Sunrise ${formatLocalTime(sun.sunrise, tz)} · Sunset ${formatLocalTime(sun.sunset, tz)}`}</dd></div>}
          </dl>
          <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setGeo((g) => ({ ...g, latitude: null, longitude: null }))}>Remove map pin</Button>
        </>}
        <div className="grid gap-1.5 sm:max-w-sm">
          <Label htmlFor="pf-timezone">Time zone</Label>
          <Input id="pf-timezone" maxLength={64} placeholder="e.g. Asia/Kolkata" value={geo.timezone} onChange={(e) => setGeo({ ...geo, timezone: e.target.value })} />
          <p className="text-xs text-muted-foreground">Used for bookings, attendance and opening hours.</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(([k, label, max]) => (
          <div key={k} className={`grid gap-1.5 ${k === "address" ? "sm:col-span-2" : ""}`}>
            <Label htmlFor={`pf-${k}`}>{label}</Label>
            <Input
              id={`pf-${k}`}
              maxLength={max}
              list={k === "country" ? "pf-country-list" : undefined}
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </div>
        ))}
        <datalist id="pf-country-list">
          {ALL_COUNTRY_OPTIONS.map((c) => (
            <option key={c.iso} value={c.label} />
          ))}
        </datalist>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3.5 text-sm">
        <div>
          <p className="font-medium">
            Regional defaults for {form.country.trim() || "your country"}
          </p>
          <p className="text-xs text-muted-foreground">
            Currency: <strong>{detectedLocale.currency}</strong> · Dial code:{" "}
            <strong>+{detectedLocale.dialCode}</strong> · Tax:{" "}
            <strong>
              {detectedTax.taxLabel} ({detectedTax.taxIdLabel})
            </strong>{" "}
            · Time zone: <strong>{detectedLocale.timezone}</strong>
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={syncingLocale || !form.country.trim()}
          onClick={() => void applyCountryDefaults()}
        >
          {syncingLocale && <Loader2 className="animate-spin" />} Apply country defaults
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="hero" onClick={save} disabled={busy || !dirty}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        <Button variant="ghost" onClick={() => { setForm(pickProfile(business)); setGeo(pickGeo(business)); }} disabled={!dirty}><Undo2 /> Cancel</Button>
      </div>
    </div>
  );
}
