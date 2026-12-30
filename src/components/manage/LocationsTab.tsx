import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ArrowDown, ArrowUp, Clock, Copy, Eye, EyeOff, Link2, Loader2, MapPin, MapPinned, Pencil, Plus, Power, QrCode, Star, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { LocationPickerMap } from "@/components/shared/LocationPickerMap";
import { UseMyLocationButton } from "@/components/people/ShiftsTab";
import { copyText } from "@/components/review/copy-text";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { friendlyDbError } from "@/lib/db-errors";
import { readAllPages } from "@/lib/complete-read";
import { findLocation } from "@/lib/location.functions";
import { limitState } from "@/lib/plan-limits";
import { publicOrigin } from "@/lib/public-origin";
import { PRESET_PLATFORMS, platformLabel, validateReviewDestinationUrl } from "@/lib/review-platforms";
import { qrPermanentLink } from "@/lib/review-qr";
import { parseWhatsAppNumber } from "@/lib/whatsapp";
import { reviewDestination } from "@/lib/review-rules";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import {
  COVERAGE_KINDS, EMPTY_LOCATION, INHERIT_LABEL, LOCATION_TYPES, SOCIAL_KEYS, SOCIAL_LABEL, addressMode, countsTowardBranchLimit, customerVisible,
  locationFormProblem, locationFormValues, locationGroup, locationTypeLabel, parseCoverage, parseSocialOverrides, resolveInherited,
  type CoverageKind, type LevelSetting, type LocationForm, type SocialKey,
} from "@/lib/review-locations";
import { SectionCard, SimpleSelect, Stat } from "./shared";
import { LocationPerformancePanel } from "./LocationPerformancePanel";
import { QrPerformancePanel, ReviewQrPanel } from "./ReviewQrPanel";

type Branch = Tables<"branches">;
type PlatformRow = Tables<"review_platforms">;
type LocationQrRow = Pick<Tables<"review_qr_codes">, "id" | "location_id" | "public_id" | "active" | "kind">;
type ExtendedLocationForm = LocationForm & { opening_hours: string };
type DbErr = { code?: string | null; message?: string | null } | null;
/** Messages raised by our own database rules are already written for owners; everything else is translated. */
const saveError = (e: DbErr) => (e?.code === "P0001" && e.message ? e.message : friendlyDbError(e));
const urlOf = (r: PlatformRow) => r.direct_review_url || r.profile_url;

function toForm(b: Branch): ExtendedLocationForm {
  return {
    name: b.name, display_name: b.display_name, location_type: b.location_type, custom_type: b.custom_type, description: b.description, phone: b.phone, email: b.email,
    opening_hours: b.opening_hours ?? "",
    address: b.address, locality: b.locality, city: b.city, district: b.district, state: b.state, pin_code: b.pin_code, country: b.country,
    maps_link: b.maps_link, latitude: b.latitude === null ? "" : String(b.latitude), longitude: b.longitude === null ? "" : String(b.longitude),
    valid_from: b.valid_from ?? "", valid_until: b.valid_until ?? "", coverage: parseCoverage(b.coverage), parent_id: b.parent_id ?? "",
  };
}

/** One screen for Business Setup (embedded: no reports) and the dashboard; both edit the same saved locations. */
export function LocationsTab({ businessId, embedded = false }: { businessId: string; embedded?: boolean }) {
  const qc = useQueryClient();
  const lookup = useServerFn(findLocation);
  const searchPlace = useCallback(
    (q: string, signal: AbortSignal) => lookup({ data: { mode: "search", query: q }, signal }),
    [lookup],
  );
  const reversePlace = useCallback(
    (latitude: number, longitude: number) => lookup({ data: { mode: "reverse", latitude, longitude } }),
    [lookup],
  );
  const key = ["locations", businessId];
  const { data, isPending, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [branches, platforms, qrCodes, business, usage] = await Promise.all([
        readAllPages<Branch>((from, to) => supabase.from("branches").select("*").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).order("position").order("created_at").order("id").range(from, to)),
        readAllPages<PlatformRow>((from, to) => supabase.from("review_platforms").select("*").eq("business_id", businessId).order("sort_order").order("id").range(from, to)),
        readAllPages<LocationQrRow>((from, to) => supabase.from("review_qr_codes").select("id, location_id, public_id, active, kind").eq("business_id", businessId).in("kind", ["location", "service_area"]).is("deleted_at", null).is("archived_at", null).is("replaced_at", null).order("created_at").order("id").range(from, to)),
        supabase.from("businesses").select("name, location, latitude, longitude, google_place_id, manual_review_url, review_location_other, setup_completed, facebook, instagram, youtube, twitter, linkedin, whatsapp").eq("id", businessId).maybeSingle(),
        supabase.rpc("business_usage", { _business_id: businessId }),
      ]);
      if (business.error) throw business.error;
      if (usage.error) throw usage.error;
      return { branches, platforms, qrCodes, business: business.data, usage: usage.data?.[0] ?? null };
    },
  });
  const refresh = () => {
    void invalidateBusinessConfig(qc, businessId, ["locations"]);
    void qc.invalidateQueries({ queryKey: ["review-qr-panel", businessId] });
  };

  const [form, setForm] = useState<ExtendedLocationForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyingQrFor, setCopyingQrFor] = useState<string | null>(null);
  const [linksFor, setLinksFor] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Branch | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("order");
  const [covKind, setCovKind] = useState<CoverageKind>("city");
  const [covValue, setCovValue] = useState("");

  const all = useMemo(() => data?.branches ?? [], [data?.branches]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter((b) => {
      if (q && ![b.name, b.display_name, b.city, b.locality, b.district, b.state, locationTypeLabel(b.location_type, b.custom_type)].some((x) => x.toLowerCase().includes(q))) return false;
      if (filter === "active") return b.is_active;
      if (filter === "inactive") return !b.is_active;
      if (filter === "hidden") return !b.show_on_review_page || !b.collect_reviews;
      if (filter === "visible") return customerVisible(b);
      return true;
    });
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "type") return [...list].sort((a, b) => locationTypeLabel(a.location_type, a.custom_type).localeCompare(locationTypeLabel(b.location_type, b.custom_type)) || a.name.localeCompare(b.name));
    return list;
  }, [all, query, filter, sort]);

  if (isPending) return <p role="status" className="text-sm text-muted-foreground">Loading locations…</p>;
  if (error || !data) return <div role="alert" className="grid gap-2"><p>Locations couldn&apos;t be loaded.</p><Button type="button" className="w-fit" variant="tile" onClick={() => void refetch()}>Try again</Button></div>;

  const places = shown.filter((b) => locationGroup(b.location_type) === "location");
  const areas = shown.filter((b) => locationGroup(b.location_type) === "service_area");
  const defaultOne = all.find((b) => b.is_default);
  const branchUse = limitState(all.filter((b) => countsTowardBranchLimit(b.location_type)).length, data.usage?.max_branches ?? null);
  const setupGoogle = reviewDestination(data.business?.google_place_id ?? "", data.business?.manual_review_url ?? "", data.business?.name ?? "", data.business?.location ?? "");
  const setupGoogleUrl = setupGoogle.kind === "maps_search" ? "" : setupGoogle.url;
  const businessRows = data.platforms.filter((r) => !r.branch_id);
  const allPlatforms = data.platforms;

  function locationHasEffectiveReviewLink(b: Branch, parentNow: Branch | null): boolean {
    const ownRows = allPlatforms.filter((r) => r.branch_id === b.id);
    if (ownRows.some((r) => r.enabled && urlOf(r))) return true;
    const parentRows = parentNow ? allPlatforms.filter((r) => r.branch_id === parentNow.id) : [];
    const keys = new Set<string>();
    if (setupGoogleUrl || b.google_place_id.trim() || parentNow?.google_place_id.trim()) keys.add("google");
    for (const r of [...businessRows, ...parentRows, ...ownRows]) keys.add(r.platform_key);
    for (const k of keys) {
      const ownRow = ownRows.find((r) => r.platform_key === k);
      const parentRow = parentRows.find((r) => r.platform_key === k);
      const bizRow = businessRows.find((r) => r.platform_key === k && r.enabled && urlOf(r));
      const ownSetting = rowSetting(ownRow) ?? (!ownRow && k === "google" && b.google_place_id.trim() ? { mode: "own" as const, value: reviewDestination(b.google_place_id, "", "", "").url } : undefined);
      const parentSetting = rowSetting(parentRow) ?? (!parentRow && k === "google" && parentNow?.google_place_id.trim() ? { mode: "own" as const, value: reviewDestination(parentNow.google_place_id, "", "", "").url } : undefined);
      const bizUrl = k === "google" ? (setupGoogleUrl || (bizRow ? urlOf(bizRow) : "")) : (bizRow ? urlOf(bizRow) : "");
      const resolved = resolveInherited(
        [{ name: "this location", setting: ownSetting }, ...(parentNow ? [{ name: parentNow.display_name || parentNow.name, setting: parentSetting }] : [])],
        bizUrl,
      );
      if (resolved.status === "own" || resolved.status === "inherited") return true;
    }
    return false;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const problem = locationFormProblem(form);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    const values = { ...locationFormValues(form), opening_hours: form.opening_hours.trim().slice(0, 300) };
    const res = editingId
      ? await supabase.from("branches").update(values).eq("id", editingId).eq("business_id", businessId)
      : await supabase.from("branches").insert({ ...values, business_id: businessId, position: all.reduce((m, b) => Math.max(m, b.position), -1) + 1 });
    setBusy(false);
    if (res.error) { toast.error(saveError(res.error)); return; }
    toast.success(editingId ? "Location updated" : "Location added");
    setForm(null); setEditingId(null); refresh();
  }
  async function patch(b: Branch, values: Partial<Branch>, done: string) {
    if (busy) return;
    setBusy(true);
    const { error: err } = await supabase.from("branches").update(values).eq("id", b.id).eq("business_id", businessId);
    setBusy(false);
    if (err) toast.error(saveError(err)); else { toast.success(done); refresh(); }
  }
  async function move(b: Branch, dir: -1 | 1) {
    if (busy) return;
    const order = [...all];
    const i = order.findIndex((x) => x.id === b.id), j = i + dir;
    const other = order[j];
    if (i < 0 || !other) return;
    order[i] = other; order[j] = b;
    const changed = order.map((x, position) => ({ x, position })).filter(({ x, position }) => x.position !== position);
    setBusy(true);
    const results = await Promise.all(changed.map(({ x, position }) => supabase.from("branches").update({ position }).eq("id", x.id).eq("business_id", businessId)));
    setBusy(false);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      toast.error(saveError(failed.error));
      return;
    }
    refresh();
  }
  async function remove(b: Branch) {
    if (busy) return;
    setBusy(true);
    const { error: err } = await supabase.from("branches").update({ is_active: false, deleted_at: new Date().toISOString(), deletion_reason: "Removed from Locations & Service Areas" }).eq("id", b.id).eq("business_id", businessId);
    setBusy(false);
    if (err) { toast.error(saveError(err)); return; }
    setDeleting(null);
    toast.success("Location deleted. Its own QR codes were removed too; past reviews and reports are kept.");
    refresh();
  }
  async function setOther(on: boolean) {
    const { error: err } = await supabase.from("businesses").update({ review_location_other: on }).eq("id", businessId);
    if (err) toast.error(saveError(err)); else refresh();
  }
  async function copyLocationQrLink(b: Branch, existingQr: LocationQrRow | undefined) {
    if (existingQr) {
      const ok = await copyText(qrPermanentLink(publicOrigin(), existingQr.public_id));
      if (ok) {
        toast.success(existingQr.active ? "QR link copied" : "QR link copied (note: this QR is currently switched off)");
      } else {
        toast.error("Couldn't copy QR link");
      }
      return;
    }
    if (!data?.business?.setup_completed) {
      toast.info("Save Business Setup first to generate permanent QR links for locations.");
      return;
    }
    if (!customerVisible(b)) {
      toast.info("Activate and show this location to customers to generate its QR link.");
      return;
    }
    setCopyingQrFor(b.id);
    const { error: genErr } = await supabase.rpc("ensure_review_qr_codes", { _business_id: businessId });
    if (genErr) {
      setCopyingQrFor(null);
      toast.error(saveError(genErr));
      return;
    }
    const { data: qrRow, error: fetchErr } = await supabase
      .from("review_qr_codes")
      .select("id, location_id, public_id, active, kind")
      .eq("business_id", businessId)
      .eq("location_id", b.id)
      .in("kind", ["location", "service_area"])
      .is("deleted_at", null)
      .is("archived_at", null)
      .is("replaced_at", null)
      .maybeSingle();
    setCopyingQrFor(null);
    refresh();
    if (fetchErr || !qrRow) {
      toast.error("This location has no QR link yet. Check your plan QR allowance in Your QR codes below.");
      return;
    }
    const ok = await copyText(qrPermanentLink(publicOrigin(), qrRow.public_id));
    if (ok) toast.success("QR link copied");
    else toast.error("Couldn't copy QR link");
  }

  const businessSocial = (k: SocialKey) => data.business?.[k] ?? "";
  const mode = form ? addressMode(form.location_type) : "optional";
  const set = (patchForm: Partial<ExtendedLocationForm>) => setForm((prev) => (prev ? { ...prev, ...patchForm } : prev));
  const field = (id: keyof ExtendedLocationForm & string, label: string, max: number, extra: { type?: string; placeholder?: string } = {}) => form && (
    <div className="grid gap-1.5"><Label htmlFor={`loc-${id}`}>{label}</Label><Input id={`loc-${id}`} maxLength={max} type={extra.type ?? "text"} placeholder={extra.placeholder} value={form[id] as string} onChange={(e) => set({ [id]: e.target.value } as Partial<ExtendedLocationForm>)} /></div>
  );

  const modalLat = form && form.latitude.trim() !== "" ? Number(form.latitude) : null;
  const modalLng = form && form.longitude.trim() !== "" ? Number(form.longitude) : null;
  const hasModalCoords =
    modalLat !== null &&
    modalLng !== null &&
    Number.isFinite(modalLat) &&
    Number.isFinite(modalLng) &&
    modalLat >= -90 &&
    modalLat <= 90 &&
    modalLng >= -180 &&
    modalLng <= 180;

  const card = (b: Branch) => {
    const index = all.findIndex((x) => x.id === b.id);
    const own = data.platforms.filter((r) => r.branch_id === b.id && r.enabled && urlOf(r));
    const visible = customerVisible(b);
    const parentNow = inEffectParent(b, all);
    const hasEffectiveLink = locationHasEffectiveReviewLink(b, parentNow);
    const qrRow = data.qrCodes.find((q) => q.location_id === b.id);
    const area = [b.locality, b.city].filter(Boolean).join(", ") || [b.district, b.state].filter(Boolean).join(", ");
    return (
      <li key={b.id} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{b.display_name || b.name}</p>
            <p className="truncate text-sm text-muted-foreground">{locationTypeLabel(b.location_type, b.custom_type)}{area ? ` · ${area}` : ""}</p>
            {b.opening_hours && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{b.opening_hours}</span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 gap-1">
            <Button type="button" size="icon" variant="ghost" aria-label={`Move ${b.name} up`} disabled={sort !== "order" || index <= 0} onClick={() => void move(b, -1)}><ArrowUp /></Button>
            <Button type="button" size="icon" variant="ghost" aria-label={`Move ${b.name} down`} disabled={sort !== "order" || index >= all.length - 1} onClick={() => void move(b, 1)}><ArrowDown /></Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge variant={b.is_active ? "secondary" : "outline"}>{b.is_active ? "Active" : "Inactive"}</Badge>
          {b.is_default && <Badge>Default</Badge>}
          <Badge variant="outline">{visible ? "Shown to customers" : !b.is_active ? "Hidden (inactive)" : b.show_on_review_page && b.collect_reviews ? "Hidden (outside its dates)" : "Hidden from customers"}</Badge>
          {own.map((r) => <Badge key={r.id} variant="outline">{r.display_label || r.name} link</Badge>)}
          {!own.length && (
            hasEffectiveLink ? (
              <Badge variant="outline">{parentNow ? "Inherits review links" : "Uses business review links"}</Badge>
            ) : (
              <Badge variant="warning" className="gap-1">
                <AlertTriangle className="size-3" aria-hidden="true" />
                No review link yet
              </Badge>
            )
          )}
          {parentNow && <Badge variant="outline">Under {parentNow.display_name || parentNow.name}</Badge>}
          {b.location_type === "service_area" && b.parent_id && !parentNow && <Badge variant="outline">Parent not in effect</Badge>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="tile" onClick={() => { setEditingId(b.id); setForm(toForm(b)); }}><Pencil /> Edit</Button>
          <Button type="button" size="sm" variant="tile" onClick={() => setLinksFor(b.id)}><Link2 /> Links & social</Button>
          {data.business?.setup_completed && <Button type="button" size="sm" variant="tile" onClick={() => setQrFor(b.id)}><QrCode /> QR code</Button>}
          <Button type="button" size="sm" variant="tile" disabled={copyingQrFor === b.id} onClick={() => void copyLocationQrLink(b, qrRow)}>
            {copyingQrFor === b.id ? <Loader2 className="animate-spin" /> : <Copy />} Copy QR link
          </Button>
          {!b.is_default && b.is_active && <Button type="button" size="sm" variant="tile" onClick={() => void patch(b, { is_default: true }, "Default location set")}><Star /> Set as default</Button>}
          <Button type="button" size="sm" variant="tile" onClick={() => void patch(b, { is_active: !b.is_active }, b.is_active ? "Location deactivated" : "Location activated")}><Power /> {b.is_active ? "Deactivate" : "Activate"}</Button>
          <Button type="button" size="sm" variant="tile" onClick={() => void patch(b, { show_on_review_page: !b.show_on_review_page }, b.show_on_review_page ? "Hidden from the customer review page" : "Shown on the customer review page")}>{b.show_on_review_page ? <><EyeOff /> Hide from customers</> : <><Eye /> Show to customers</>}</Button>
          <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(b)}><Trash2 /> Delete</Button>
        </div>
      </li>
    );
  };

  const linksLocation = all.find((b) => b.id === linksFor) ?? null;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <SectionCard
        title="Locations & Service Areas"
        description="Business locations are real places you work from. Service areas are places you serve without a branch there. Customers choose from these when they write a review."
        actions={<Button type="button" variant="hero" onClick={() => { setEditingId(null); setForm({ ...EMPTY_LOCATION, opening_hours: "" }); }}><Plus /> Add Location</Button>}
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
          <Stat label="Total locations" value={all.length} />
          <Stat label="Active locations" value={all.filter((b) => b.is_active).length} />
          <Stat label="Service areas" value={all.filter((b) => b.location_type === "service_area").length} />
          <Stat label="Default location" value={<span className="block truncate text-base">{defaultOne ? defaultOne.display_name || defaultOne.name : "Not set"}</span>} />
        </div>
        {data.usage?.max_branches != null && <p className="mt-3 text-xs text-muted-foreground">Your plan allows {data.usage.max_branches} branch-type location{data.usage.max_branches === 1 ? "" : "s"} ({branchUse.used} used). Service areas and online entries don&apos;t count.</p>}
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
          <Switch checked={data.business?.review_location_other ?? false} className="mt-0.5 shrink-0" onCheckedChange={(on) => void setOther(on)} aria-label="Let customers choose Not listed" />
          <span className="min-w-0 flex-1 leading-snug"><span className="font-medium">Let customers choose “Other location / not listed”</span><span className="block text-muted-foreground">They can add a short note. It is saved as the customer&apos;s own words and is never treated as one of your locations.</span></span>
        </label>
        <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="loc-search">Search</Label><Input id="loc-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, city or type" /></div>
          <SimpleSelect id="loc-filter" label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "visible", label: "Shown to customers" }, { value: "hidden", label: "Hidden from customers" }]} />
          <SimpleSelect id="loc-sort" label="Sort by" value={sort} onChange={setSort} options={[{ value: "order", label: "Your order" }, { value: "name", label: "Name" }, { value: "type", label: "Type" }]} />
        </div>

        <h4 className="mt-6 flex items-center gap-2 font-semibold"><MapPin className="size-4" /> Business locations</h4>
        {places.length ? <ul className="mt-3 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">{places.map(card)}</ul> : <p className="mt-2 text-sm text-muted-foreground">{all.length ? "No business location matches." : "No locations yet. Your review page keeps working without them."}</p>}
        <h4 className="mt-6 flex items-center gap-2 font-semibold"><MapPinned className="size-4" /> Service areas</h4>
        {areas.length ? <ul className="mt-3 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">{areas.map(card)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No service areas{all.length ? " match" : " yet"}. Add one with the type “Service area”.</p>}
      </SectionCard>

      <ReviewQrPanel businessId={businessId} businessName={data.business?.name ?? ""} setupCompleted={data.business?.setup_completed === true} openFor={qrFor} onOpened={() => setQrFor(null)} />
      {!embedded && <QrPerformancePanel businessId={businessId} />}
      {!embedded && <LocationPerformancePanel businessId={businessId} />}

      <Dialog open={form !== null} onOpenChange={(o) => { if (!o) { setForm(null); setEditingId(null); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editingId ? "Edit location" : "Add location"}</DialogTitle><DialogDescription>Only the name is required. Fill in what applies to this kind of location.</DialogDescription></DialogHeader>
          {form && <form onSubmit={save} className="grid gap-5">
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Basic information</legend>
              {field("name", "Location name", 120)}
              {field("display_name", "Display name for customers (optional)", 120)}
              <SimpleSelect id="loc-type" label="Location type" value={form.location_type} onChange={(v) => set({ location_type: v })} options={LOCATION_TYPES.map((t) => ({ value: t.id, label: t.label }))} />
              {form.location_type === "custom" && field("custom_type", "Your type name", 60, { placeholder: "For example: Pop-up counter" })}
              {form.location_type === "service_area" && <div className="grid gap-1">
                <SimpleSelect id="loc-parent" label="Parent location (optional)" value={form.parent_id || "none"} onChange={(v) => set({ parent_id: v === "none" ? "" : v })}
                  options={[{ value: "none", label: "None — uses the business settings" }, ...all.filter((x) => x.location_type !== "service_area" && x.id !== editingId).map((x) => ({ value: x.id, label: x.display_name || x.name }))]} />
                <p className="text-xs text-muted-foreground">This area then uses that location&apos;s review and social links unless you give it its own.</p>
              </div>}
              {field("phone", "Contact number (optional)", 20, { type: "tel" })}
              {field("email", "Email (optional)", 200, { type: "email" })}
              <div className="sm:col-span-2">{field("opening_hours", "Opening hours (optional)", 300, { placeholder: "e.g. Mon–Sat 9am–9pm" })}</div>
              <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="loc-description">Description (optional)</Label><Textarea id="loc-description" maxLength={500} rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} /></div>
            </fieldset>
            {mode === "none" && <p className="rounded-xl bg-surface-alt p-3 text-sm text-muted-foreground">Online and remote services don&apos;t need an address.</p>}
            {mode !== "none" && <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">{mode === "coverage" ? "Where this area is" : "Address"}{mode !== "full" ? " (optional)" : ""}</legend>
              {mode !== "coverage" && (
                <div className="relative z-30 sm:col-span-2">
                  <BusinessLocationSearch
                    search={searchPlace}
                    reverse={reversePlace}
                    onSelect={(l) => set({
                      address: l.address || form.address,
                      locality: l.locality || form.locality,
                      city: l.city || form.city,
                      district: l.district || form.district,
                      state: l.state || form.state,
                      pin_code: l.postalCode || form.pin_code,
                      country: l.country || form.country,
                      latitude: l.latitude.toFixed(6),
                      longitude: l.longitude.toFixed(6),
                    })}
                    onClear={() => set({ latitude: "", longitude: "" })}
                  />
                </div>
              )}
              {mode !== "coverage" && <div className="sm:col-span-2">{field("address", "Address line", 300)}</div>}
              {field("locality", "Area / locality", 80)}
              {field("city", "City", 80)}
              {field("district", "District", 80)}
              {field("state", "State", 80)}
              {mode !== "coverage" && field("pin_code", "PIN code", 12)}
              {field("country", "Country", 80)}
              {mode !== "coverage" && <div className="sm:col-span-2">{field("maps_link", "Google Maps link (optional)", 500, { type: "url", placeholder: "https://…" })}</div>}
              {mode !== "coverage" && (
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <UseMyLocationButton onFix={(la, ln) => set({ latitude: String(la), longitude: String(ln) })} />
                  {!hasModalCoords && data.business?.latitude != null && data.business?.longitude != null && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => set({ latitude: String(data.business!.latitude), longitude: String(data.business!.longitude) })}
                    >
                      <MapPin className="size-3.5" /> Drop pin at business location
                    </Button>
                  )}
                  {(form.latitude.trim() || form.longitude.trim()) && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => set({ latitude: "", longitude: "" })}>
                      Clear pin
                    </Button>
                  )}
                </div>
              )}
              {mode !== "coverage" && field("latitude", "Latitude (optional)", 20)}
              {mode !== "coverage" && field("longitude", "Longitude (optional)", 20)}
              {mode !== "coverage" && hasModalCoords && modalLat !== null && modalLng !== null && (
                <div className="space-y-1.5 sm:col-span-2">
                  <LocationPickerMap
                    latitude={modalLat}
                    longitude={modalLng}
                    onMove={(la, ln) => set({ latitude: la.toFixed(6), longitude: ln.toFixed(6) })}
                  />
                  <p className="text-xs text-muted-foreground">Click or drag the map pin to adjust coordinates.</p>
                </div>
              )}
            </fieldset>}
            {form.location_type === "event" && <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Dates (optional)</legend>
              {field("valid_from", "Shown to customers from", 10, { type: "date" })}
              {field("valid_until", "Shown to customers until", 10, { type: "date" })}
            </fieldset>}
            {mode !== "none" && <fieldset className="grid gap-3">
              <legend className="mb-2 text-sm font-semibold">Service coverage{mode === "coverage" ? "" : " (optional)"}</legend>
              <p className="text-sm text-muted-foreground">Places served from here. These are coverage only, not branches or addresses.</p>
              <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
                <SimpleSelect id="loc-cov-kind" label="Kind" value={covKind} onChange={(v) => setCovKind(v as CoverageKind)} options={COVERAGE_KINDS.map((k) => ({ value: k.id, label: k.label }))} />
                <div className="grid gap-1.5"><Label htmlFor="loc-cov-value">Area</Label><Input id="loc-cov-value" maxLength={80} value={covValue} onChange={(e) => setCovValue(e.target.value)} /></div>
                <Button type="button" variant="tile" disabled={!covValue.trim() || form.coverage.length >= 50} onClick={() => { set({ coverage: [...form.coverage, { kind: covKind, value: covValue.trim() }] }); setCovValue(""); }}><Plus /> Add area</Button>
              </div>
              {form.coverage.length > 0 && <ul className="flex flex-wrap gap-2">{form.coverage.map((c, i) => (
                <li key={`${c.kind}-${c.value}-${i}`} className="flex items-center gap-1 rounded-full border border-border bg-surface-alt py-1 pl-3 pr-1 text-sm">
                  {COVERAGE_KINDS.find((k) => k.id === c.kind)?.label}: {c.value}
                  <Button type="button" size="icon" variant="ghost" className="size-6" aria-label={`Remove ${c.value}`} onClick={() => set({ coverage: form.coverage.filter((_, n) => n !== i) })}><X /></Button>
                </li>
              ))}</ul>}
            </fieldset>}
            <DialogFooter><Button type="button" variant="ghost" onClick={() => { setForm(null); setEditingId(null); }}>Cancel</Button><Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editingId ? "Save location" : "Add location"}</Button></DialogFooter>
          </form>}
        </DialogContent>
      </Dialog>

      <Dialog open={linksLocation !== null} onOpenChange={(o) => { if (!o) setLinksFor(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {linksLocation && <LocationLinks key={linksLocation.id} businessId={businessId} location={linksLocation} parent={inEffectParent(linksLocation, all)} platforms={data.platforms} setupGoogleUrl={setupGoogleUrl} businessSocial={Object.fromEntries(SOCIAL_KEYS.map((k) => [k, businessSocial(k)])) as Record<SocialKey, string>} onChanged={refresh} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => { if (!o) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete “{deleting?.display_name || deleting?.name}”?</AlertDialogTitle><AlertDialogDescription>Customers will no longer see this location and its own review links stop being used. Every QR code that belongs only to this location (its location QR and any staff or custom QR tied to it) is removed with it and stops working; your Main Business QR and other locations are not affected. Past review sessions, tracking and reports are kept. Restoring the location within the recovery period brings its QR codes back.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep location</AlertDialogCancel><AlertDialogAction onClick={() => deleting && void remove(deleting)}>Delete location</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The parent a service area inherits from: one of the business's locations, only while it is active and shown to customers. */
function inEffectParent(b: Branch, all: Branch[]): Branch | null {
  if (b.location_type !== "service_area" || !b.parent_id) return null;
  const p = all.find((x) => x.id === b.parent_id);
  return p && p.location_type !== "service_area" && customerVisible(p) ? p : null;
}
const rowSetting = (r: PlatformRow | undefined): LevelSetting | undefined => !r ? undefined : !r.enabled ? { mode: "off" } : urlOf(r) ? { mode: "own", value: urlOf(r) } : undefined;

/**
 * Review and social links for one location. Each platform is set on its own: this location's link, switched off
 * here, or left to inherit (service area → its parent location → the business). Nothing here is required.
 */
function LocationLinks({ businessId, location, parent, platforms: allRows, setupGoogleUrl, businessSocial, onChanged }: { businessId: string; location: Branch; parent: Branch | null; platforms: PlatformRow[]; setupGoogleUrl: string; businessSocial: Record<SocialKey, string>; onChanged: () => void }) {
  const businessRows = useMemo(() => allRows.filter((r) => !r.branch_id), [allRows]);
  const ownRows = useMemo(() => allRows.filter((r) => r.branch_id === location.id), [allRows, location.id]);
  const parentRows = useMemo(() => (parent ? allRows.filter((r) => r.branch_id === parent.id) : []), [allRows, parent]);
  const [added, setAdded] = useState<string[]>([]);
  const platforms = useMemo(() => {
    const map = new Map<string, { key: string; name: string; isCustom: boolean; businessUrl: string }>();
    if (setupGoogleUrl) map.set("google", { key: "google", name: "Google", isCustom: false, businessUrl: setupGoogleUrl });
    for (const r of businessRows) {
      if (!r.enabled) continue;
      const before = map.get(r.platform_key);
      map.set(r.platform_key, { key: r.platform_key, name: r.name || platformLabel(r.platform_key), isCustom: r.is_custom, businessUrl: before?.businessUrl || urlOf(r) });
    }
    for (const r of [...parentRows, ...ownRows]) if (!map.has(r.platform_key)) map.set(r.platform_key, { key: r.platform_key, name: r.name || platformLabel(r.platform_key), isCustom: r.is_custom, businessUrl: "" });
    for (const key of added) if (!map.has(key)) map.set(key, { key, name: platformLabel(key), isCustom: false, businessUrl: "" });
    return [...map.values()];
  }, [businessRows, ownRows, parentRows, setupGoogleUrl, added]);
  const addable = PRESET_PLATFORMS.filter((x) => !platforms.some((p) => p.key === x.key));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState("");
  const levels = (own: LevelSetting | undefined, up: LevelSetting | undefined) => [{ name: "this location", setting: own }, ...(parent ? [{ name: parent.display_name || parent.name, setting: up }] : [])];

  async function saveLink(p: { key: string; name: string; isCustom: boolean }) {
    const own = ownRows.find((r) => r.platform_key === p.key);
    const url = validateReviewDestinationUrl(drafts[p.key] ?? "");
    if (!url) { toast.error("Enter a public https review link."); return; }
    setBusyKey(p.key);
    const res = own
      ? await supabase.from("review_platforms").update({ direct_review_url: url.toString(), enabled: true }).eq("id", own.id)
      : await supabase.from("review_platforms").insert({ business_id: businessId, branch_id: location.id, platform_key: p.key, name: p.name, is_custom: p.isCustom, profile_url: "", direct_review_url: url.toString(), enabled: true });
    setBusyKey("");
    if (res.error) { toast.error(saveError(res.error)); return; }
    toast.success(`${p.name} link saved for this location`);
    setDrafts((d) => { const { [p.key]: _done, ...rest } = d; return rest; });
    onChanged();
  }
  async function removeLink(own: PlatformRow, name: string) {
    setBusyKey(own.platform_key);
    const { error } = await supabase.from("review_platforms").delete().eq("id", own.id);
    setBusyKey("");
    if (error) toast.error(saveError(error)); else { toast.success(`${name} now uses the inherited link`); onChanged(); }
  }
  // Switched off here means customers of this location never see the platform, not even through an inherited link.
  async function switchOff(p: { key: string; name: string; isCustom: boolean }) {
    const own = ownRows.find((r) => r.platform_key === p.key);
    setBusyKey(p.key);
    const res = own
      ? await supabase.from("review_platforms").update({ enabled: false }).eq("id", own.id)
      : await supabase.from("review_platforms").insert({ business_id: businessId, branch_id: location.id, platform_key: p.key, name: p.name, is_custom: p.isCustom, profile_url: "", direct_review_url: "", enabled: false });
    setBusyKey("");
    if (res.error) toast.error(saveError(res.error)); else { toast.success(`${p.name} is switched off for this location`); onChanged(); }
  }
  async function switchOn(own: PlatformRow, name: string) {
    setBusyKey(own.platform_key);
    // A row with its own link is switched back on; an empty one is removed so the inherited link applies again.
    const res = urlOf(own) ? await supabase.from("review_platforms").update({ enabled: true }).eq("id", own.id) : await supabase.from("review_platforms").delete().eq("id", own.id);
    setBusyKey("");
    if (res.error) toast.error(saveError(res.error)); else { toast.success(`${name} is switched back on for this location`); onChanged(); }
  }
  const [placeId, setPlaceId] = useState(location.google_place_id);
  useEffect(() => {
    setPlaceId(location.google_place_id);
  }, [location.id, location.google_place_id]);
  async function savePlaceId() {
    const id = placeId.trim();
    if (id && !/^[A-Za-z0-9_-]{10,200}$/.test(id)) { toast.error("That doesn't look like a Google Place ID. It is a code such as ChIJ… with no spaces."); return; }
    setBusyKey("place");
    const { error } = await supabase.from("branches").update({ google_place_id: id }).eq("id", location.id);
    if (error) { setBusyKey(""); toast.error(saveError(error)); return; }
    // The Place ID only fills in a Google link when this location has none; a link you already saved is never replaced.
    const own = ownRows.find((r) => r.platform_key === "google");
    let made = false;
    if (id && !own) {
      const res = await supabase.from("review_platforms").insert({ business_id: businessId, branch_id: location.id, platform_key: "google", name: "Google", is_custom: false, profile_url: "", direct_review_url: reviewDestination(id, "", "", "").url, enabled: true });
      if (res.error) { setBusyKey(""); toast.error(saveError(res.error)); return; }
      made = true;
    }
    setBusyKey("");
    toast.success(!id ? "Place ID removed. This location's Google link was left as it is." : made ? "Place ID saved and a Google review link was added for this location. Open it once to check it shows the right listing." : "Place ID saved. This location's existing Google link was left unchanged.");
    onChanged();
  }

  // Social links live on the location itself; leaving one out means "inherit".
  const social = parseSocialOverrides(location.social);
  const parentSocial = parent ? parseSocialOverrides(parent.social) : {};
  const [socialDrafts, setSocialDrafts] = useState<Partial<Record<SocialKey, string>>>({});
  async function saveSocial(key: SocialKey, next: LevelSetting | null, done: string) {
    const { [key]: _old, ...rest } = social;
    setBusyKey(`social-${key}`);
    const { error } = await supabase.from("branches").update({ social: next ? { ...rest, [key]: next } : rest }).eq("id", location.id);
    setBusyKey("");
    if (error) { toast.error(saveError(error)); return; }
    toast.success(done);
    setSocialDrafts((d) => { const { [key]: _done, ...others } = d; return others; });
    onChanged();
  }
  function saveSocialValue(key: SocialKey) {
    const raw = (socialDrafts[key] ?? "").trim();
    if (key === "whatsapp") {
      const n = parseWhatsAppNumber(raw);
      if (!n.ok || !n.value) { toast.error("Enter a valid WhatsApp phone number, not a URL."); return; }
      void saveSocial(key, { mode: "own", value: n.value }, "WhatsApp number saved for this location");
      return;
    }
    if (!/^https:\/\/\S{3,490}$/i.test(raw)) { toast.error("Enter the full link, starting with https://"); return; }
    void saveSocial(key, { mode: "own", value: raw }, `${SOCIAL_LABEL[key]} link saved for this location`);
  }
  const badge = (status: keyof typeof INHERIT_LABEL, from: string) => <Badge variant={status === "own" ? "default" : status === "inherited" ? "secondary" : "outline"}>{status === "inherited" ? `Inherited from ${from}` : INHERIT_LABEL[status]}</Badge>;

  return <>
    <DialogHeader><DialogTitle>Links & social — {location.display_name || location.name}</DialogTitle><DialogDescription>Everything here is optional. Each platform is set on its own: give this location its own link, switch it off here, or leave it to use {parent ? `the link of ${parent.display_name || parent.name}, then your business link` : "your business link"}.</DialogDescription></DialogHeader>
    {location.location_type === "service_area" && location.parent_id && !parent && <p className="rounded-xl bg-surface-alt p-3 text-sm text-muted-foreground">This area's parent location is not active or not shown to customers right now, so it uses your business settings.</p>}
    <div className="grid gap-2 rounded-xl border border-border p-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="grid gap-1.5"><Label htmlFor="loc-place-id">Google Place ID for this location (optional)</Label><Input id="loc-place-id" maxLength={200} value={placeId} onChange={(e) => setPlaceId(e.target.value)} placeholder="ChIJ…" /></div>
        <Button variant="tile" disabled={busyKey === "place" || placeId.trim() === location.google_place_id} onClick={() => void savePlaceId()}>Save Place ID</Button>
      </div>
      <p className="text-xs text-muted-foreground">Only add one if this location has its own Google listing. Leave it empty when it shares your business listing. We don't verify the ID with Google, so open the link once after saving.</p>
    </div>
    <h4 className="font-semibold">Review platforms</h4>
    {!platforms.length && <p className="text-sm text-muted-foreground">No review platform is set up yet. Add one below for this location, or add your business links in Business Setup or Review platforms.</p>}
    <ul className="grid min-w-0 grid-cols-1 gap-4">
      {platforms.map((p) => {
        const own = ownRows.find((r) => r.platform_key === p.key);
        const off = !!own && !own.enabled;
        const state = resolveInherited(levels(rowSetting(own), rowSetting(parentRows.find((r) => r.platform_key === p.key))), p.businessUrl);
        const value = drafts[p.key] ?? (own ? urlOf(own) : "");
        return (
          <li key={p.key} className="grid gap-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{p.name}</p>{badge(state.status, state.from)}</div>
            {state.status === "inherited" && <p className="truncate text-xs text-muted-foreground">Currently opens: {state.value}</p>}
            {state.status === "off" && <p className="text-xs text-muted-foreground">Customers who choose this location are not offered {p.name}{off ? "" : ` (switched off at ${state.from})`}.</p>}
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
              <div className="grid gap-1.5"><Label htmlFor={`loc-link-${p.key}`}>{p.name} link for this location</Label><Input id={`loc-link-${p.key}`} type="url" maxLength={500} placeholder="https://…" value={value} onChange={(e) => setDrafts({ ...drafts, [p.key]: e.target.value })} /></div>
              <Button variant="tile" disabled={busyKey === p.key || !value.trim() || value === (own ? urlOf(own) : "")} onClick={() => void saveLink(p)}>Save</Button>
              {own && !off && <Button variant="ghost" disabled={busyKey === p.key} onClick={() => void removeLink(own, p.name)}>Use inherited link</Button>}
            </div>
            <div>{off && own
              ? <Button size="sm" variant="tile" disabled={busyKey === p.key} onClick={() => void switchOn(own, p.name)}>Switch {p.name} back on here</Button>
              : <Button size="sm" variant="ghost" disabled={busyKey === p.key} onClick={() => void switchOff(p)}>Switch {p.name} off for this location</Button>}</div>
          </li>
        );
      })}
    </ul>
    {addable.length > 0 && <div className="sm:max-w-sm"><SimpleSelect id="loc-add-platform" label="Add another review platform for this location" value="none" onChange={(v) => { if (v !== "none") setAdded((a) => [...a, v]); }} options={[{ value: "none", label: "Choose a platform…" }, ...addable.map((x) => ({ value: x.key, label: x.name }))]} /></div>}

    <h4 className="font-semibold">Social links</h4>
    <ul className="grid min-w-0 grid-cols-1 gap-4">
      {SOCIAL_KEYS.map((key) => {
        const own = social[key];
        const state = resolveInherited(levels(own, parentSocial[key]), businessSocial[key]);
        const saved = own?.mode === "own" ? own.value : "";
        const value = socialDrafts[key] ?? saved;
        const label = SOCIAL_LABEL[key];
        const busyHere = busyKey === `social-${key}`;
        return (
          <li key={key} className="grid gap-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{label}</p>{badge(state.status, state.from)}</div>
            {state.status === "inherited" && <p className="truncate text-xs text-muted-foreground">Currently uses: {state.value}</p>}
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
              <div className="grid gap-1.5"><Label htmlFor={`loc-social-${key}`}>{key === "whatsapp" ? "WhatsApp number for this location" : `${label} link for this location`}</Label><Input id={`loc-social-${key}`} type={key === "whatsapp" ? "tel" : "url"} maxLength={key === "whatsapp" ? 20 : 500} placeholder={key === "whatsapp" ? "+1 555 010 1234" : "https://…"} value={value} onChange={(e) => setSocialDrafts({ ...socialDrafts, [key]: e.target.value })} /></div>
              <Button variant="tile" disabled={busyHere || !value.trim() || value === saved} onClick={() => saveSocialValue(key)}>Save</Button>
              {own?.mode === "own" && <Button variant="ghost" disabled={busyHere} onClick={() => void saveSocial(key, null, `${label} now uses the inherited setting`)}>Use inherited</Button>}
            </div>
            <div>{own?.mode === "off"
              ? <Button size="sm" variant="tile" disabled={busyHere} onClick={() => void saveSocial(key, null, `${label} is switched back on for this location`)}>Switch {label} back on here</Button>
              : <Button size="sm" variant="ghost" disabled={busyHere} onClick={() => void saveSocial(key, { mode: "off" }, `${label} is switched off for this location`)}>Switch {label} off for this location</Button>}</div>
          </li>
        );
      })}
    </ul>
  </>;
}
