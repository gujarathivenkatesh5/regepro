import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Copy, ExternalLink, QrCode, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PRESET_PLATFORMS, reviewDestinationTrackingCounts, validateReviewDestinationUrl } from "@/lib/review-platforms";
import { readAllPages } from "@/lib/complete-read";
import { errorMessage } from "@/lib/db";
import { copyText } from "@/components/review/copy-text";
import { invitationOrigin } from "@/lib/public-origin";

type PlatformRow = Tables<"review_platforms">;
type BranchOption = { id: string; name: string };
type ClickEvent = { event: string; source: string; destination_id: string };

export function ReviewDestinationManager({ businessId, rows, onChanged }: { businessId: string; rows: PlatformRow[]; onChanged: () => void }) {
  const qc = useQueryClient();
  const { data: business } = useQuery({
    queryKey: ["review-destination-business", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("businesses").select("bid").eq("id", businessId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const { data: branches = [] } = useQuery({
    queryKey: ["review-destination-branches", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("branches").select("id, name").eq("business_id", businessId).eq("is_active", true).is("deleted_at", null).is("archived_at", null).order("position");
      if (error) throw error;
      return (data ?? []) as BranchOption[];
    },
  });
  const { data: clicks = [], error: clicksError } = useQuery({
    queryKey: ["review-destination-clicks", businessId],
    queryFn: async () => {
      return await readAllPages((from, to) => supabase.from("growth_events").select("event, source, destination_id").eq("business_id", businessId).in("event", ["review_destination_click", "review_platform_open"]).order("created_at", { ascending: false }).order("id").range(from, to)) as ClickEvent[];
    },
  });
  const options = useMemo(() => {
    const names = new Map(PRESET_PLATFORMS.map((platform) => [platform.key, platform.name]));
    for (const row of rows) if (row.is_custom) names.set(row.platform_key, row.name);
    return [...names].map(([value, label]) => ({ value, label }));
  }, [rows]);
  const [platformKey, setPlatformKey] = useState("google");
  const [branchId, setBranchId] = useState("__all__");
  const [url, setUrl] = useState("");
  const [displayLabel, setDisplayLabel] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const selectedBranchId = branchId === "__all__" ? "" : branchId;
  const selected = rows.find((row) => row.platform_key === platformKey && (row.branch_id ?? "") === selectedBranchId) ?? null;

  useEffect(() => {
    setUrl(selected?.direct_review_url || selected?.profile_url || "");
    setDisplayLabel(selected?.display_label ?? "");
    setSortOrder(String(selected?.sort_order ?? 0));
    setIsDefault(selected?.is_default ?? false);
  }, [
    selected?.id,
    selected?.updated_at,
    selected?.direct_review_url,
    selected?.profile_url,
    selected?.display_label,
    selected?.sort_order,
    selected?.is_default,
  ]);

  async function saveDestination() {
    const validUrl = validateReviewDestinationUrl(url);
    if (!validUrl) { toast.error("Enter a public HTTPS review link."); return; }
    const platform = options.find((option) => option.value === platformKey);
    if (!platform) { toast.error("Choose a review platform."); return; }
    const order = Number(sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 10000) { toast.error("Display order must be between 0 and 10,000."); return; }
    setBusy(true);
    const values = {
      branch_id: selectedBranchId || null,
      direct_review_url: validUrl.toString(),
      display_label: displayLabel.trim().slice(0, 100),
      sort_order: order,
      is_default: isDefault,
      enabled: true,
    };
    const result = selected
      ? await supabase.from("review_platforms").update(values).eq("id", selected.id).eq("business_id", businessId)
      : await supabase.from("review_platforms").insert({
        business_id: businessId,
        platform_key: platformKey,
        name: platform.label,
        is_custom: platformKey.startsWith("c-"),
        profile_url: "",
        ...values,
      });
    setBusy(false);
    if (result.error) { toast.error(errorMessage(result.error)); return; }
    toast.success("Review destination saved");
    onChanged();
  }

  async function createQr(destination: PlatformRow | null) {
    if (!business?.bid) { toast.error("This business does not have a public review link yet."); return; }
    const label = destination
      ? [destination.display_label || destination.name, branches.find((branch) => branch.id === destination.branch_id)?.name].filter(Boolean).join(" · ")
      : "All review destinations";
    const code = `review-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
    const { error } = await supabase.from("review_qr_codes").insert({
      business_id: businessId,
      kind: "review_destination",
      label: label.slice(0, 80),
      code,
      destination_id: destination?.id ?? null,
    });
    if (error) { toast.error(errorMessage(error)); return; }
    void Promise.all([
      qc.invalidateQueries({ queryKey: ["qr-codes", businessId] }),
      qc.invalidateQueries({ queryKey: ["review-qr-panel", businessId] }),
    ]);
    toast.success("QR created. Download it from Staff QR & invitations.");
  }

  async function copyPublicLink() {
    if (!business?.bid) return;
    const url = `${invitationOrigin()}/review-destinations/${encodeURIComponent(business.bid)}`;
    if (await copyText(url)) toast.success("Review page link copied");
  }

  const linkedRows = rows.filter((row) => !!row.direct_review_url || !!row.profile_url);
  return (
    <section className="grid gap-4 border-t border-border pt-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold">Public review destinations</h3><p className="mt-1 text-sm text-muted-foreground">Add links for each platform and location. A customer who picks a location is sent to that location's link. QR scans and destination clicks are counted separately.</p></div>
        {business?.bid && <div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => void copyPublicLink()}><Copy /> Copy link</Button><Button asChild variant="glass" size="sm"><Link to="/review-destinations/$bid" params={{ bid: business.bid }}><ExternalLink /> Open public page</Link></Button></div>}
      </header>

      {business?.bid && <Button className="w-fit" size="sm" variant="hero" onClick={() => void createQr(null)}><QrCode /> Create page QR</Button>}

      <div className="grid gap-3 md:grid-cols-2">
        <SimpleSelect id="review-destination-platform" label="Platform" value={platformKey} onChange={setPlatformKey} options={options} />
        <SimpleSelect id="review-destination-branch" label="Location" value={branchId} onChange={setBranchId} options={[{ value: "__all__", label: "All locations" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} />
        <div className="grid gap-1.5"><Label htmlFor="review-destination-url">Direct review link</Label><Input id="review-destination-url" type="url" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
        <div className="grid gap-1.5"><Label htmlFor="review-destination-label">Display label (optional)</Label><Input id="review-destination-label" maxLength={100} value={displayLabel} onChange={(e) => setDisplayLabel(e.target.value)} placeholder="Google Reviews · Downtown" /></div>
        <div className="grid gap-1.5"><Label htmlFor="review-destination-order">Display order</Label><Input id="review-destination-order" type="number" min="0" max="10000" step="1" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></div>
        <label className="flex h-9 cursor-pointer items-center justify-between gap-3 rounded-md border border-input bg-surface-alt/40 px-3 text-sm sm:self-end"><span className="truncate font-medium">Preferred destination</span><Switch checked={isDefault} onCheckedChange={setIsDefault} className="shrink-0" aria-label="Make this a preferred destination" /></label>
      </div>
      <Button className="w-fit" variant="glass" disabled={busy || !url.trim()} onClick={() => void saveDestination()}>{busy ? "Saving…" : <><Save /> Save destination</>}</Button>

      {linkedRows.length > 0 && <ul className="divide-y divide-border/70 rounded-xl border border-border/70 bg-surface-alt/25">
        {linkedRows.map((row) => {
          const branch = branches.find((item) => item.id === row.branch_id)?.name;
          const count = reviewDestinationTrackingCounts(clicks, row.id);
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm">
            <div className="min-w-0 flex-1 space-y-0.5"><p className="truncate font-medium">{row.display_label || row.name}{branch ? ` · ${branch}` : ""}</p><p className="truncate text-xs text-muted-foreground">{row.direct_review_url || row.profile_url}</p><p className="text-xs text-muted-foreground tabular-nums">{clicksError ? "Click history unavailable" : `${count.opens} open attempts · ${count.legacyClicks} legacy clicks`}</p></div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Switch checked={row.enabled} className="shrink-0" aria-label={`Show ${row.display_label || row.name}`} onCheckedChange={async (enabled) => { const { error } = await supabase.from("review_platforms").update({ enabled }).eq("id", row.id).eq("business_id", businessId); if (error) toast.error(errorMessage(error)); else onChanged(); }} />
              {business?.bid && <Button size="sm" variant="ghost" onClick={() => void createQr(row)}><QrCode /> QR</Button>}
            </div>
          </li>;
        })}
      </ul>}
    </section>
  );
}