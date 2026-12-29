import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { distAction, type DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { DIST_VIEWS, LEAD_VIEWS, buildRows, funnel, type DistRow, type DistViewId, type LeadViewId } from "@/lib/bulk-qr/distribution";
import type { BulkBrand } from "@/lib/bulk-qr/rules";
import { NativeSelect, Stat, can, useDistribution, useRefreshDistribution } from "./shared";
import { RevokedRecords } from "@/components/revoked/RevokedRecords";
import { DistributionTable } from "./DistributionTable";
import { QrHistory, RecordDialog } from "./RecordDialog";
import { BatchManager, CampaignManager, TemplateManager } from "./Groups";
import { RecipientManager } from "./Recipients";
import { LeadsSection } from "./Leads";
import { NotificationsSection, NotificationSettings } from "./Notifications";

export type HubFocus = { section: string; lead?: string; qr?: string; n: number };
const DIST_SECTIONS: { id: string; label: string }[] = [
  { id: "overview", label: "Distribution Overview" }, { id: "view:all", label: "All Distributions" }, { id: "create", label: "Create Distribution" },
  { id: "view:unassigned", label: "Bulk Distribution" }, { id: "campaigns", label: "Campaign Management" }, { id: "batches", label: "Batch Management" },
  { id: "recipients", label: "Recipient Management" }, { id: "view:queue", label: "Distribution Queue" }, { id: "view:pending", label: "Pending Distributions" },
  { id: "view:successful", label: "Successful Distributions" }, { id: "view:failed", label: "Failed Distributions" }, { id: "view:opened", label: "Opened Invitations" },
  { id: "view:recalled", label: "Recalled Invitations" }, { id: "view:expired", label: "Expired Invitations" },
  { id: "view:archived", label: "Archived Distributions" }, { id: "history", label: "QR Distribution History" }, { id: "analytics", label: "Distribution Analytics" },
  { id: "settings", label: "Distribution Settings" }, { id: "templates", label: "Message Templates" },
];

export function DistributionHub({ brand, focus }: { brand: BulkBrand; focus?: HubFocus }) {
  const q = useDistribution();
  const [section, setSection] = useState("overview"); const [leadFocus, setLeadFocus] = useState<string | undefined>(); const [qrFocus, setQrFocus] = useState<string | undefined>();
  useEffect(() => { if (focus) { setSection(focus.section); setLeadFocus(focus.lead); setQrFocus(focus.qr); } }, [focus]);
  const rows = useMemo(() => (q.data ? buildRows({ inventory: q.data.inventory, records: q.data.records, batches: q.data.batches, campaigns: q.data.campaigns, opens: q.data.opens }) : []), [q.data]);
  if (q.isLoading) return <p>Loading distribution records…</p>;
  if (q.error || !q.data) return <div role="alert"><p className="text-destructive">{q.error?.message ?? "Distribution records unavailable"}</p><Button variant="outline" onClick={() => void q.refetch()}>Retry</Button></div>;
  const data = q.data;
  const open = (link: string | null) => {
    if (!link) return;
    const [kind, id] = link.split(":");
    if (kind === "lead" && id) { setLeadFocus(id); setSection("lead:all"); }
    else if (kind === "qr" && id) { setQrFocus(id); setSection("history"); }
    else if (kind === "campaign") setSection("campaigns");
  };
  // Sections follow the admin's permissions; the server re-checks every action.
  const SECTION_NEEDS: Record<string, string[]> = { create: ["bulk.recipients.manage"], "view:unassigned": ["bulk.distribute", "bulk.recipients.manage"], recipients: ["bulk.recipients.manage"], analytics: ["bulk.reports.view"], settings: ["bulk.notifications.view"], templates: ["bulk.settings.manage"] };
  const allowed = (id: string) => (SECTION_NEEDS[id] ?? []).length === 0 || (SECTION_NEEDS[id] ?? []).some((p) => can(data, p));
  const groups: [string, { id: string; label: string }[]][] = [
    ["Distribution", DIST_SECTIONS.filter((i) => allowed(i.id))],
    ...(can(data, "bulk.leads.view") || can(data, "bulk.leads.manage") ? [["Leads & Business Acquisition", LEAD_VIEWS.map((v) => ({ id: `lead:${v.id}`, label: v.label }))] as [string, { id: string; label: string }[]]] : []),
    ...(can(data, "revoked.view") ? [["Revoked & Recalled", [{ id: "revoked", label: "Revoked & Recalled" }]] as [string, { id: string; label: string }[]]] : []),
    ...(can(data, "bulk.notifications.view") ? [["Admin notifications", [{ id: "notifications", label: "Notification Center" }]] as [string, { id: string; label: string }[]]] : []),
  ];
  const label = groups.flatMap(([, items]) => items).find((i) => i.id === section)?.label ?? "";
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside
        aria-label="Distribution sections"
        className="rounded-xl border border-sidebar-border bg-sidebar p-3 text-sidebar-foreground lg:self-start"
      >
        <div className="lg:hidden">
          <Label htmlFor="dist-section" className="sr-only">
            Distribution section
          </Label>
          <select
            id="dist-section"
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-card-foreground"
            value={section}
            onChange={(e) => setSection(e.target.value)}
          >
            {groups.map(([g, items]) => (
              <optgroup key={g} label={g}>
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <nav className="hidden max-h-[78vh] space-y-4 overflow-y-auto pr-1 lg:block">
          {groups.map(([g, items]) => (
            <div key={g}>
              <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/65">
                {g}
              </p>
              <div className="space-y-0.5">
                {items.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    aria-current={section === i.id ? "page" : undefined}
                    onClick={() => setSection(i.id)}
                    className={`block w-full rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                      section === i.id
                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/80 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground"
                    }`}
                  >
                    {i.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      <section className="min-w-0 space-y-4" aria-label={label}>
        <div className="rounded-2xl border border-border bg-card px-5 py-3.5 shadow-sm">
          <h2 className="font-display text-xl font-semibold tracking-tight">{label}</h2>
        </div>
        {section === "overview" && <Overview rows={rows} data={data} />}
        {section.startsWith("view:") && (
          <ViewSection
            id={section.slice(5) as DistViewId}
            rows={rows}
            data={data}
            brand={brand}
          />
        )}
        {section === "create" && <CreateDistribution rows={rows} data={data} />}
        {section === "campaigns" && <CampaignManager rows={rows} data={data} />}
        {section === "batches" && <BatchManager rows={rows} data={data} />}
        {section === "recipients" && <RecipientManager data={data} rows={rows} />}
        {section === "history" && <HistorySection rows={rows} data={data} initial={qrFocus} />}
        {section === "analytics" && <Analytics rows={rows} data={data} />}
        {section === "settings" && <NotificationSettings />}
        {section === "templates" && <TemplateManager data={data} brand={brand} />}
        {section.startsWith("lead:") && (
          <LeadsSection
            view={section.slice(5) as LeadViewId}
            data={data}
            focus={leadFocus}
            onFocusDone={() => setLeadFocus(undefined)}
          />
        )}
        {section === "notifications" && can(data, "bulk.notifications.view") && (
          <NotificationsSection onOpen={open} />
        )}
        {section === "revoked" && can(data, "revoked.view") && <RevokedRecords scope="bulk" />}
      </section>
    </div>
  );
}

function ViewSection({ id, rows, data, brand }: { id: DistViewId; rows: DistRow[]; data: DistributionData; brand: BulkBrand }) {
  const view = DIST_VIEWS.find((v) => v.id === id) ?? DIST_VIEWS[0];
  const list = rows.filter((r) => view.test(r));
  return <DistributionTable key={id} rows={list} data={data} brand={brand} emptyText={`No records in “${view.label}”.`} />;
}

function Overview({ rows, data }: { rows: DistRow[]; data: DistributionData }) {
  const [campaign, setCampaign] = useState(""); const [batch, setBatch] = useState(""); const [qr, setQr] = useState(""); const [channel, setChannel] = useState(""); const [recipient, setRecipient] = useState(""); const [product, setProduct] = useState(""); const [state, setState] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const list = rows.filter((r) => (!campaign || r.campaign?.id === campaign) && (!batch || r.batch_id === batch) && (!qr || r.qr_id.toLowerCase().includes(qr.toLowerCase()))
    && (!channel || r.record?.channel === channel) && (!recipient || `${r.record?.name ?? ""} ${r.record?.contact ?? ""}`.toLowerCase().includes(recipient.toLowerCase()))
    && (!product || r.product === product) && (!state || r.state === state) && (!from || r.created_at >= from) && (!to || r.created_at.slice(0, 10) <= to));
  const f = funnel(list, data.events, data.leads, data.nfcRequests.filter((n) => n.kind === "nfc" && list.some((r) => r.id === n.inventory_id)).length);
  const batches = new Set(list.map((r) => r.batch_id));
  const live = list.filter((r) => r.state !== "deleted");
  const cards: [string, number | string, string?][] = [
    ["Total QR batches", batches.size], ["Total QR codes generated", f.generated], ["Available QR codes", live.filter((r) => r.state === "unassigned").length, "Unassigned and unclaimed"],
    ["Assigned QR codes", live.filter((r) => !!r.record).length], ["Distributed QR codes", f.distributed, "Shared at least once or claimed"], ["Pending distribution", live.filter((r) => r.state === "pending").length],
    ["Successfully shared", live.filter((r) => (r.record?.send_count ?? 0) > 0).length, "Manual shares recorded by admins"], ["Failed distribution", live.filter((r) => r.state === "failed").length],
    ["Invitations opened", f.opened], ["QR scans", f.scans, "Engagement only — not leads"], ["Registrations started", f.registrationStarts], ["Leads captured", f.capturedLeads, "Contact details submitted"],
    ["Free Basic activations", f.freeBasic], ["Smart AI activations", f.smartSelected], ["Trial activations", f.trials], ["Paid conversions", f.paid],
    ["Expired invitations", f.expired], ["Paused distributions", live.filter((r) => r.state === "paused").length], ["Recalled invitations", list.filter((r) => r.state === "recalled").length],
    ["Archived distributions", list.filter((r) => r.state === "archived").length], ["Revoked invitations", data.counts.revoked, "Kept separately under Revoked & Recalled — never in active totals"],
  ];
  const hasFilters = !!(campaign || batch || qr || channel || recipient || product || state || from || to);
  const clearFilters = () => {
    setCampaign(""); setBatch(""); setQr(""); setChannel(""); setRecipient("");
    setProduct(""); setState(""); setFrom(""); setTo("");
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Filter distribution metrics
          </p>
          {hasFilters && (
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <NativeSelect id="ov-campaign" label="Campaign" value={campaign} onChange={setCampaign}><option value="">All</option>{data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
          <NativeSelect id="ov-batch" label="Batch" value={batch} onChange={setBatch}><option value="">All</option>{data.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect>
          <div><Label htmlFor="ov-qr" className="text-xs">QR ID</Label><Input id="ov-qr" className="h-9" value={qr} onChange={(e) => setQr(e.target.value)} /></div>
          <NativeSelect id="ov-channel" label="Channel" value={channel} onChange={setChannel}><option value="">All</option>{["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect>
          <div><Label htmlFor="ov-recipient" className="text-xs">Recipient</Label><Input id="ov-recipient" className="h-9" value={recipient} onChange={(e) => setRecipient(e.target.value)} /></div>
          <NativeSelect id="ov-product" label="Product" value={product} onChange={setProduct}><option value="">All</option><option value="basic">Free Basic</option><option value="smart">Smart AI</option></NativeSelect>
          <NativeSelect id="ov-state" label="Status" value={state} onChange={setState}><option value="">All</option>{["unassigned", "pending", "shared", "opened", "failed", "paused", "archived", "recalled", "expired", "activated"].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
          <div><Label htmlFor="ov-from" className="text-xs">Generated from</Label><Input id="ov-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><Label htmlFor="ov-to" className="text-xs">Generated to</Label><Input id="ov-to" type="date" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {cards.map(([l, v, h]) => <Stat key={l} label={l} value={v} {...(h ? { hint: h } : {})} />)}
      </div>
    </div>
  );
}

function Analytics({ rows, data }: { rows: DistRow[]; data: DistributionData }) {
  const [by, setBy] = useState<"campaign" | "batch">("campaign"); const [state, setState] = useState(""); const [district, setDistrict] = useState(""); const [city, setCity] = useState("");
  const leads = data.leads.filter((l) => (!state || l.state.toLowerCase().includes(state.toLowerCase())) && (!district || l.district.toLowerCase().includes(district.toLowerCase())) && (!city || l.city.toLowerCase().includes(city.toLowerCase())));
  const groups = by === "campaign" ? data.campaigns.map((c) => ({ id: c.id, name: c.name, rows: rows.filter((r) => r.campaign?.id === c.id) })) : data.batches.map((b) => ({ id: b.id, name: b.name, rows: rows.filter((r) => r.batch_id === b.id) }));
  const stats = groups.map((g) => ({ ...g, f: funnel(g.rows, data.events, leads, data.nfcRequests.filter((n) => n.kind === "nfc" && g.rows.some((r) => r.id === n.inventory_id)).length) })).sort((a, b) => b.f.registered - a.f.registered || b.f.paid - a.f.paid);
  const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <NativeSelect id="an-by" label="Group by" value={by} onChange={(v) => setBy(v as "campaign" | "batch")}><option value="campaign">Campaign</option><option value="batch">Batch</option></NativeSelect>
          <div><Label htmlFor="an-state" className="text-xs">Lead state</Label><Input id="an-state" className="h-9" value={state} onChange={(e) => setState(e.target.value)} /></div>
          <div><Label htmlFor="an-district" className="text-xs">District</Label><Input id="an-district" className="h-9" value={district} onChange={(e) => setDistrict(e.target.value)} /></div>
          <div><Label htmlFor="an-city" className="text-xs">City</Label><Input id="an-city" className="h-9" value={city} onChange={(e) => setCity(e.target.value)} /></div>
        </div>
        <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          Open rate = invitations opened ÷ distributed. Lead rate = leads with contact details ÷ opened. Registration rate = businesses registered ÷ opened. Paid rate = paying customers ÷ registered. Scans never count as leads.
        </p>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>{["Name", "Generated", "Distributed", "Opened", "Scans", "Reg. starts", "Leads", "Registered", "Free Basic", "Smart AI", "Trials", "Paid", "NFC", "Abandoned", "Expired", "Open %", "Lead %", "Reg. %", "Paid %"].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {stats.map((s) => (
              <tr key={s.id} className="transition-colors hover:bg-muted/30">
                <td className="px-3 py-2.5 font-medium">{s.name}</td>
                {[s.f.generated, s.f.distributed, s.f.opened, s.f.scans, s.f.registrationStarts, s.f.capturedLeads, s.f.registered, s.f.freeBasic, s.f.smartSelected, s.f.trials, s.f.paid, s.f.nfcRequests, s.f.abandoned, s.f.expired].map((v, i) => <td key={i} className="px-3 py-2.5 tabular-nums">{v}</td>)}
                <td className="px-3 py-2.5 tabular-nums">{pct(s.f.rates.openRate)}</td>
                <td className="px-3 py-2.5 tabular-nums">{pct(s.f.rates.leadRate)}</td>
                <td className="px-3 py-2.5 tabular-nums">{pct(s.f.rates.registrationRate)}</td>
                <td className="px-3 py-2.5 font-semibold tabular-nums">{pct(s.f.rates.paidRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HistorySection({ rows, data, initial }: { rows: DistRow[]; data: DistributionData; initial: string | undefined }) {
  const [search, setSearch] = useState(""); const [picked, setPicked] = useState<string | undefined>(initial); const [open, setOpen] = useState<DistRow | null>(null);
  useEffect(() => { setPicked(initial); }, [initial]);
  const matches = search.trim() ? rows.filter((r) => r.qr_id.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 20) : [];
  const row = rows.find((r) => r.id === picked);
  return <div className="space-y-3">
    <div className="max-w-sm"><Label htmlFor="hist-search">Find a QR ID</Label><Input id="hist-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="BGOS-…" /></div>
    {matches.length > 0 && <ul className="flex flex-wrap gap-1">{matches.map((m) => <li key={m.id}><Button size="sm" variant={m.id === picked ? "default" : "outline"} onClick={() => setPicked(m.id)}>{m.qr_id}</Button></li>)}</ul>}
    {row ? <div className="space-y-2 rounded-md border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-mono">{row.qr_id}</p><Button size="sm" variant="outline" onClick={() => setOpen(row)}>Open record</Button></div><QrHistory id={row.id} /></div> : <p className="text-sm text-muted-foreground">Search for a QR ID to see every generation, share, open, registration, change, recall, revoke and deletion event.</p>}
    <RecordDialog row={open} data={data} onClose={() => setOpen(null)} />
  </div>;
}

function CreateDistribution({ rows, data }: { rows: DistRow[]; data: DistributionData }) {
  const run = useServerFn(distAction); const refresh = useRefreshDistribution();
  const available = rows.filter((r) => r.state === "unassigned" && (r.campaign?.status ?? "active") === "active");
  const [qr, setQr] = useState(""); const [contact, setContact] = useState(""); const [form, setForm] = useState({ name: "", contact: "", email: "", channel: "whatsapp", message: "", notes: "" }); const [busy, setBusy] = useState(false); const [done, setDone] = useState("");
  const chosen = qr || available[0]?.id || "";
  function pickContact(id: string) { setContact(id); const c = data.contacts.find((x) => x.id === id); if (c) setForm((f) => ({ ...f, name: c.name || c.business_name, contact: c.mobile, email: c.email })); }
  async function submit() {
    if (!chosen) return;
    setBusy(true); setDone("");
    try {
      const out = await run({ data: { action: "edit", createOnly: true, ids: [chosen], payload: { name: form.name, contact: form.contact, email: form.email, channel: form.channel as "whatsapp", message: form.message, notes: form.notes } } });
      if (out.results[0]?.outcome !== "processed") throw new Error(out.results[0]?.reason || "Not created");
      const label = rows.find((r) => r.id === chosen)?.qr_id ?? "QR";
      setForm({ name: "", contact: "", email: "", channel: "whatsapp", message: "", notes: "" }); setQr(""); setContact(""); await refresh();
      setDone(`Distribution created for ${label}. Share it from All Distributions or the Distribution Queue.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not create the distribution"); } finally { setBusy(false); }
  }
  if (!available.length)
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
        No unassigned QR codes in active campaigns. Generate a new batch first.
      </div>
    );
  return (
    <form
      className="grid max-w-3xl gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
    <NativeSelect id="create-qr" label={`QR code (${available.length > 500 ? `first 500 of ${available.length}` : available.length} available)`} value={chosen} onChange={setQr}>{available.slice(0, 500).map((r) => <option key={r.id} value={r.id}>{[r.qr_id, r.campaign?.name].filter(Boolean).join(" · ")}</option>)}</NativeSelect>
    <NativeSelect id="create-contact" label="From recipient directory (optional)" value={contact} onChange={pickContact}><option value="">Type details instead</option>{data.contacts.filter((c) => !c.opted_out).map((c) => <option key={c.id} value={c.id}>{[c.name || c.business_name, c.mobile || c.email].filter(Boolean).join(" · ") || "Unnamed"}</option>)}</NativeSelect>
    <div><Label htmlFor="create-name">Recipient name</Label><Input id="create-name" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
    <div><Label htmlFor="create-mobile">Contact number</Label><Input id="create-mobile" type="tel" value={form.contact} maxLength={255} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></div>
    <div><Label htmlFor="create-email">Email</Label><Input id="create-email" type="email" value={form.email} maxLength={255} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
    <NativeSelect id="create-channel" label="Channel" value={form.channel} onChange={(v) => setForm({ ...form, channel: v })}>{["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect>
    <div className="sm:col-span-2"><Label htmlFor="create-message">Message (optional — the campaign template is used when empty)</Label><Textarea id="create-message" value={form.message} maxLength={2000} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
    <div className="sm:col-span-2"><Label htmlFor="create-notes">Internal notes</Label><Textarea id="create-notes" value={form.notes} maxLength={2000} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
    <div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create distribution"}</Button>{done && <p role="status" className="mt-2 text-sm">{done}</p>}</div>
    </form>
  );
}
