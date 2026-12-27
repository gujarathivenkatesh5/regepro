import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Printer, QrCode, RefreshCw, Search, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { can, type PermissionSet } from "@/lib/people-rules";
import { errorText } from "@/components/people/usePeopleRefs";
import { EmployeeQrDialog, type QrStaff } from "./EmployeeQrDialog";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { openStaffCardPrint, STAFF_CARD_CALL, STAFF_CARD_TEXTS, staffArtTextColors, staffCardTextColor, type StaffCardColors } from "@/lib/staff-qr-card";
import { FixedTextColors } from "@/components/print-cards/TextColors";
import { appreciationLink, summarize, visibleRows } from "@/lib/appreciation-rules";
import { publicOrigin } from "@/lib/public-origin";

type Settings = { enabled: boolean; staff_can_view: boolean; staff_see_customer_name: boolean; allow_multiple: boolean; intro_text: string };
const DEFAULTS: Settings = { enabled: true, staff_can_view: true, staff_see_customer_name: false, allow_multiple: true, intro_text: "" };

export function AppreciationQrTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const manage = can(perms, "appreciation.manage") || can(perms, "staff.manage");
  const key = ["appreciation-qr", businessId];
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [staff, stats, settings, biz, reviews, history] = await Promise.all([
        supabase.from("staff_members").select("id, full_name, display_name, designation, job_title, status, appreciation_code, appreciation_enabled, photo_url, show_photo").eq("business_id", businessId).is("deleted_at", null).neq("status", "revoked").order("full_name"),
        supabase.from("appreciation_qr_stats").select("staff_id, scans, last_scan_at").eq("business_id", businessId),
        supabase.from("appreciation_settings").select("*").eq("business_id", businessId).maybeSingle(),
        supabase.from("businesses").select("name, bid, logo_url").eq("id", businessId).maybeSingle(),
        // Only returned to people allowed to see appreciation; others just don't see the counts.
        supabase.from("staff_appreciations").select("staff_id, rating, status").eq("business_id", businessId).limit(5000),
        supabase.from("staff_qr_codes").select("staff_id, status, created_at").eq("business_id", businessId).limit(5000),
      ]);
      if (staff.error) throw staff.error;
      if (stats.error) throw stats.error;
      if (settings.error) throw settings.error;
      if (biz.error) throw biz.error;
      if (history.error) throw history.error;
      return {
        staff: staff.data, stats: stats.data ?? [], settings: (settings.data as Settings | null) ?? DEFAULTS,
        business: biz.data ?? { name: "", bid: "", logo_url: "" },
        reviews: reviews.data ?? [], history: history.data ?? [],
      };
    },
  });
  const [q, setQ] = useState("");
  const [qr, setQr] = useState<QrStaff | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<Settings>(DEFAULTS);
  useEffect(() => { if (data) setForm(data.settings); }, [data]);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const platformLine = platformQrLine(useBrand().settings);

  async function setQrState(id: string, enabled: boolean, regenerate: boolean) {
    if (regenerate && !confirm("Make a new QR code? The old printed code stops working.")) return;
    setBusy(id);
    const { error } = await supabase.rpc("set_appreciation_qr", { _staff_id: id, _enabled: enabled, _regenerate: regenerate });
    setBusy(null);
    if (error) toast.error(errorText(error)); else { toast.success(regenerate ? "New QR code made" : enabled ? "QR switched on" : "QR switched off"); refresh(); }
  }

  async function saveSettings() {
    setBusy("settings");
    const { error } = await supabase.from("appreciation_settings").upsert({ business_id: businessId, ...form, intro_text: form.intro_text.trim() });
    setBusy(null);
    if (error) toast.error(errorText(error)); else { toast.success("Settings saved"); refresh(); }
  }

  const [cardColors, setCardColors] = useState<StaffCardColors>({});
  function printAll(people: { name: string; role: string; code: string; photo?: string }[]) {
    if (!data || people.length === 0) return;
    const biz = data.business;
    const ok = openStaffCardPrint(people.map((p) => ({
      name: p.name, role: p.role, photo: p.photo ?? "", businessName: biz.name, logoUrl: biz.logo_url, colors: cardColors,
      design: {
        url: appreciationLink(publicOrigin(), p.code), colour: "#111827", message: STAFF_CARD_CALL,
        bid: biz.name.slice(0, 40), businessName: p.name, logoUrl: biz.logo_url, showLogo: !!biz.logo_url, platformLine,
        textColors: staffArtTextColors(cardColors),
      },
    })), { title: "Staff review QR codes", columns: 2 });
    if (!ok) toast.error("Allow pop-ups to print");
  }

  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const reviewStats = new Map<string, ReturnType<typeof summarize>>();
  for (const id of new Set(data.reviews.map((r) => r.staff_id).filter((x): x is string => !!x))) {
    reviewStats.set(id, summarize(visibleRows(data.reviews.filter((r) => r.staff_id === id)).map((r) => ({ rating: r.rating, helpfulness: null, service_quality: null, staff_behavior: null, professionalism: null, communication: null, satisfaction: null }))));
  }
  const codeCount = new Map<string, number>();
  for (const h of data.history) if (h.staff_id) codeCount.set(h.staff_id, (codeCount.get(h.staff_id) ?? 0) + 1);
  const scans = new Map(data.stats.map((s) => [s.staff_id, s.scans]));
  const list = data.staff.filter((s) => `${s.full_name} ${s.display_name} ${s.designation} ${s.job_title}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-6">
      <SectionCard title="Employee appreciation QR codes" description="Every employee has a personal QR code. Customers scan it to thank that person — the review is linked to them automatically.">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search staff" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search staff" />
          </div>
          <Button size="sm" variant="glass" disabled={list.every((s) => !s.appreciation_enabled)}
            onClick={() => printAll(list.filter((s) => s.appreciation_enabled).map((s) => ({ name: s.display_name || s.full_name, role: s.designation || s.job_title, code: s.appreciation_code, photo: s.show_photo ? s.photo_url : "" })))}>
            <Printer /> Print all shown
          </Button>
        </div>
        <details className="mb-3 rounded-xl border border-border p-3" data-testid="staff-cards-colours">
          <summary className="cursor-pointer text-sm font-medium">Card text colours</summary>
          <div className="mt-3">
            <FixedTextColors
              idPrefix="staff-cards"
              texts={STAFF_CARD_TEXTS}
              colors={cardColors}
              resolve={(k) => staffCardTextColor(cardColors, k)}
              onChange={setCardColors}
              note="Used for every printed staff QR card and in each person's QR window. The QR code, background and border stay as they are."
            />
          </div>
        </details>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{data.staff.length ? "No one matches." : "Add staff first (People → Staff). Each person gets a QR code automatically."}</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {list.map((s) => {
              const name = s.display_name || s.full_name;
              const role = s.designation || s.job_title;
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {role || "No designation yet"} · {scans.get(s.id) ?? 0} scans
                      {reviewStats.has(s.id) && <> · {reviewStats.get(s.id)!.count} reviews · <Star className="inline size-3 fill-star text-star" /> {reviewStats.get(s.id)!.average ?? "—"}</>}
                      {(codeCount.get(s.id) ?? 0) > 1 && <> · code replaced {(codeCount.get(s.id) ?? 1) - 1}×</>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!s.appreciation_enabled && <Badge variant="secondary">Off</Badge>}
                    {s.status === "inactive" && <Badge variant="outline">Inactive staff</Badge>}
                    <Button size="sm" variant="glass" disabled={!s.appreciation_enabled} onClick={() => setQr({ name, designation: role, code: s.appreciation_code, photo: s.show_photo ? s.photo_url : "" })}><QrCode /> QR code</Button>
                    {manage && (
                      <>
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Switch checked={s.appreciation_enabled} disabled={busy === s.id} onCheckedChange={(v) => setQrState(s.id, v, false)} aria-label={`QR on for ${name}`} /> On
                        </label>
                        <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => setQrState(s.id, s.appreciation_enabled, true)}><RefreshCw /> New code</Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Set each person's designation and photo in People → Staff → Edit. Inactive staff's pages stop accepting messages; removed staff disappear.</p>
      </SectionCard>

      {can(perms, "appreciation.manage") && (
        <SectionCard title="Appreciation settings" actions={<Button size="sm" variant="hero" disabled={busy === "settings"} onClick={saveSettings}>{busy === "settings" && <Loader2 className="animate-spin" />} Save</Button>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              ["enabled", "Accept staff appreciation", "Switching off closes every employee appreciation page."],
              ["allow_multiple", "Customers can thank several people at once", "Up to 5 team members, each chosen by the customer."],
              ["staff_can_view", "Employees see their own appreciation", "In their 'My work' page."],
              ["staff_see_customer_name", "Show customer names to employees", "Phone numbers and emails are never shown to employees."],
            ] as const).map(([k, label, hint]) => (
              <label key={k} className="flex items-start justify-between gap-3 rounded-xl border border-border p-3 text-sm">
                <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
                <Switch checked={form[k]} onCheckedChange={(v) => setForm({ ...form, [k]: v })} aria-label={label} />
              </label>
            ))}
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="ap-intro">Message on the appreciation page (optional)</Label>
              <Textarea id="ap-intro" maxLength={300} value={form.intro_text} onChange={(e) => setForm({ ...form, intro_text: e.target.value })} placeholder="Did our team make your visit better? Tell us who helped you." />
            </div>
          </div>
        </SectionCard>
      )}

      {qr && <EmployeeQrDialog staff={qr} business={data.business} colors={cardColors} onColorsChange={setCardColors} onClose={() => setQr(null)} />}
    </div>
  );
}
