import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Archive,
  Copy,
  Download,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { distAction, saveContact } from "@/lib/bulk-qr/distribution.functions";
import {
  buildRows,
  chunk,
  fillTemplate,
  mergeOutcomes,
  type BulkOutcome,
  type DistRow,
} from "@/lib/bulk-qr/distribution";
import { invitationMessage, type BulkBrand } from "@/lib/bulk-qr/rules";
import { csvDownload } from "@/lib/bulk-qr/downloads";
import { ContactImport } from "./ContactImport";
import { ACTION_INFO } from "./distribution/DistributionTable";
import { RecordDialog } from "./distribution/RecordDialog";
import {
  ConfirmDialog,
  DistributionQueryError,
  NativeSelect,
  OutcomeDialog,
  StateBadge,
  can,
  fmt,
  useDistribution,
  useRefreshDistribution,
  useShareLinks,
} from "./distribution/shared";

const CHANNELS = ["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"] as const;
type Channel = (typeof CHANNELS)[number];
type BulkActionKey =
  | "send"
  | "pause"
  | "resume"
  | "recall"
  | "archive"
  | "restore"
  | "delete";

const blankAdd = {
  qrId: "",
  contactId: "",
  name: "",
  contact: "",
  email: "",
  channel: "whatsapp" as Channel,
  message: "",
  notes: "",
  saveToDirectory: true,
};

export function ClaimsManager({
  brand,
  availableForCsv,
  onOpenDirectory,
  onAnyChange,
}: {
  brand: BulkBrand;
  availableForCsv: { id: string; qr_id: string }[];
  onOpenDirectory: () => void;
  onAnyChange: () => void;
}) {
  const distQ = useDistribution();
  const run = useServerFn(distAction);
  const saveDirContact = useServerFn(saveContact);
  const refresh = useRefreshDistribution();
  const shareLinks = useShareLinks();

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");
  const [showCsv, setShowCsv] = useState(true);
  const [limit, setLimit] = useState(100);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const [manageRow, setManageRow] = useState<DistRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState(blankAdd);
  const [pendingBulk, setPendingBulk] = useState<BulkActionKey | null>(null);
  const [outcome, setOutcome] = useState<BulkOutcome | null>(null);
  const [outcomeTitle, setOutcomeTitle] = useState("");

  const data = distQ.data;
  const allRows = useMemo(
    () =>
      data
        ? buildRows({
            inventory: data.inventory,
            records: data.records,
            batches: data.batches,
            campaigns: data.campaigns,
            opens: data.opens,
          })
        : [],
    [data],
  );

  // Only rows with a distribution record belong in Distribution & claims
  const claimRows = useMemo(() => allRows.filter((r) => !!r.record), [allRows]);
  const availableQrs = useMemo(
    () =>
      allRows.filter(
        (r) => r.state === "unassigned" && (r.campaign?.status ?? "active") === "active",
      ),
    [allRows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return claimRows.filter((r) => {
      if (stateFilter !== "all" && r.state !== stateFilter) return false;
      if (channelFilter !== "all" && r.record?.channel !== channelFilter) return false;
      if (productFilter === "unassigned" && r.product) return false;
      if (productFilter === "basic" && r.product !== "basic") return false;
      if (productFilter === "smart" && r.product !== "smart") return false;
      if (
        q &&
        !`${r.qr_id} ${r.record?.name ?? ""} ${r.record?.contact ?? ""} ${r.record?.email ?? ""} ${r.batch?.name ?? ""} ${r.campaign?.name ?? ""}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [claimRows, search, stateFilter, channelFilter, productFilter]);

  const selectedIds = [...selected].filter((id) => filtered.some((r) => r.id === id));
  const hasFilters =
    search.trim() !== "" ||
    stateFilter !== "all" ||
    channelFilter !== "all" ||
    productFilter !== "all";
  const shown = filtered.slice(0, limit);
  const allShownSelected =
    shown.length > 0 && shown.every((r) => selected.has(r.id));

  const toggle = (id: string, on: boolean) =>
    setSelected((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function refreshAll() {
    await refresh();
    onAnyChange();
  }

  function messageFor(row: DistRow, url: string, ch?: string) {
    const channel = ch || row.record?.channel || "whatsapp";
    const tpl = row.campaign
      ? data?.campaigns.find((c) => c.id === row.campaign?.id)?.templates[channel]
      : undefined;
    return (
      row.record?.message ||
      (tpl
        ? fillTemplate(tpl, {
            name: row.record?.name ?? "",
            link: url,
            brand: brand.name,
            cta: brand.cta,
          })
        : invitationMessage(url, brand, row.record?.name ?? ""))
    );
  }

  async function exportMessages(ids: string[]) {
    if (!ids.length) return;
    setBusy(true);
    try {
      const links = await shareLinks(ids);
      const byId = new Map(claimRows.map((r) => [r.id, r]));
      csvDownload("activation-distribution.csv", [
        ["QR ID", "Recipient", "Contact", "Email", "Channel", "Activation link", "Message"],
        ...links.map((l) => {
          const r = byId.get(l.id);
          return [
            l.qrId,
            r?.record?.name ?? "",
            r?.record?.contact ?? "",
            r?.record?.email ?? "",
            r?.record?.channel ?? "",
            l.url,
            r ? messageFor(r, l.url) : invitationMessage(l.url, brand),
          ];
        }),
      ]);
      toast.success(`Exported ${links.length} activation message(s)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not export messages");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const list = selectedIds.length
      ? filtered.filter((r) => selected.has(r.id))
      : filtered;
    csvDownload("distribution-claims.csv", [
      [
        "QR ID",
        "Recipient",
        "Contact",
        "Email",
        "Channel",
        "State",
        "Product",
        "Send count",
        "Last sent",
        "Opens",
        "Salesperson",
        "Batch",
        "Campaign",
        "Notes",
      ],
      ...list.map((r) => [
        r.qr_id,
        r.record?.name ?? "",
        r.record?.contact ?? "",
        r.record?.email ?? "",
        r.record?.channel ?? "",
        r.state,
        r.product ?? "Not selected",
        r.record?.send_count ?? 0,
        r.record?.last_sent_at ?? "",
        r.opens,
        data?.salespeople.find((p) => p.id === r.record?.assigned_to)?.email ?? "",
        r.batch?.name ?? "",
        r.campaign?.name ?? "",
        r.record?.notes ?? "",
      ]),
    ]);
  }

  async function shareOne(row: DistRow, how: "copy" | "whatsapp") {
    const popup = how === "whatsapp" ? window.open("about:blank", "_blank") : null;
    if (popup) popup.opener = null;
    try {
      const out = await run({ data: { action: "send", ids: [row.id], payload: { channel: how } } });
      const res = out.results[0];
      if (!res || res.outcome !== "processed") throw new Error(res?.reason || "Not shared");
      const link = (await shareLinks([row.id]))[0];
      if (!link) throw new Error("Activation link unavailable");
      const msg = messageFor(row, link.url, how);
      if (how === "copy") {
        try {
          await navigator.clipboard.writeText(link.url);
          toast.success(`Link copied for ${row.record?.name || row.qr_id}`);
        } catch {
          window.prompt("Copy activation link", link.url);
        }
      } else {
        const phone = (row.record?.contact ?? "").replace(/\D/g, "");
        const intl = phone.length === 10 ? `91${phone}` : phone;
        const url = `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
        if (popup) popup.location.href = url;
        else window.location.assign(url);
      }
      await refreshAll();
    } catch (e) {
      popup?.close();
      toast.error(e instanceof Error ? e.message : "Sharing failed");
    }
  }

  async function runBulk(action: BulkActionKey) {
    if (!selectedIds.length) return;
    setBusy(true);
    try {
      const results: BulkOutcome[] = [];
      for (const part of chunk(selectedIds, 500)) {
        results.push(await run({ data: { action, ids: part, payload: {} } }));
      }
      const merged = mergeOutcomes(results);
      if (action === "send") {
        const okIds = merged.results.filter((r) => r.outcome === "processed").map((r) => r.id);
        if (okIds.length) await exportMessages(okIds);
      }
      setOutcomeTitle(ACTION_INFO[action].label);
      setOutcome(merged);
      setSelected(new Set());
      await refreshAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk action failed");
    } finally {
      setBusy(false);
      setPendingBulk(null);
    }
  }

  function pickDirectoryContact(id: string) {
    const c = data?.contacts.find((x) => x.id === id);
    setAddForm((f) => ({
      ...f,
      contactId: id,
      name: c ? c.name || c.business_name : f.name,
      contact: c ? c.mobile : f.contact,
      email: c ? c.email : f.email,
      saveToDirectory: id ? false : f.saveToDirectory,
    }));
  }

  async function submitAdd(after: "none" | "copy" | "whatsapp") {
    const qrId = addForm.qrId || availableQrs[0]?.id || "";
    if (!qrId) {
      toast.error("No unassigned QR codes available. Generate a batch first.");
      return;
    }
    if (!addForm.name.trim() && !addForm.contact.trim() && !addForm.email.trim()) {
      toast.error("Enter a recipient name, mobile number, or email.");
      return;
    }
    const popup = after === "whatsapp" ? window.open("about:blank", "_blank") : null;
    if (popup) popup.opener = null;
    setBusy(true);
    try {
      const out = await run({
        data: {
          action: "edit",
          createOnly: true,
          ids: [qrId],
          payload: {
            name: addForm.name.trim(),
            contact: addForm.contact.trim(),
            email: addForm.email.trim(),
            channel: addForm.channel,
            message: addForm.message.trim(),
            notes: addForm.notes.trim(),
          },
        },
      });
      if (out.results[0]?.outcome !== "processed") {
        throw new Error(out.results[0]?.reason || "Could not assign recipient");
      }

      // Optionally keep the recipient in the directory too (silently skip duplicate mobile)
      let dupNote = "";
      if (addForm.saveToDirectory && (addForm.contact.trim() || addForm.email.trim())) {
        try {
          await saveDirContact({
            data: {
              contact: {
                name: addForm.name.trim(),
                mobile: addForm.contact.trim(),
                email: addForm.email.trim(),
                business_name: "",
                city: "",
                notes: addForm.notes.trim(),
                opted_out: false,
              },
            },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          if (msg.toLowerCase().includes("already exists")) {
            dupNote = " (contact already in directory)";
          }
        }
      }

      const assignedQr = availableQrs.find((q) => q.id === qrId);
      if (after === "copy" || after === "whatsapp") {
        await run({ data: { action: "send", ids: [qrId], payload: { channel: after } } });
        const link = (await shareLinks([qrId]))[0];
        if (link) {
          const msg =
            addForm.message.trim() || invitationMessage(link.url, brand, addForm.name.trim());
          if (after === "copy") {
            try {
              await navigator.clipboard.writeText(link.url);
            } catch {
              window.prompt("Copy activation link", link.url);
            }
          } else {
            const phone = addForm.contact.replace(/\D/g, "");
            const intl = phone.length === 10 ? `91${phone}` : phone;
            const url = `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
            if (popup) popup.location.href = url;
            else window.location.assign(url);
          }
        }
      }

      toast.success(
        `Assigned ${assignedQr?.qr_id ?? "QR"} to ${addForm.name.trim() || addForm.contact.trim() || addForm.email.trim()}${dupNote}`,
      );
      setAddOpen(false);
      setAddForm(blankAdd);
      await refreshAll();
    } catch (e) {
      popup?.close();
      toast.error(e instanceof Error ? e.message : "Could not add recipient");
    } finally {
      setBusy(false);
    }
  }

  const canSend = !data || can(data, "bulk.distribute");
  const canPause = !data || can(data, "bulk.pause");
  const canRecall = !data || can(data, "bulk.recall");
  const canArchive = !data || can(data, "bulk.archive");
  const canDelete = !data || can(data, "bulk.delete");

  return (
    <Card className="border-border shadow-sm">
      <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Users className="size-4 text-primary" /> Distribution &amp; claims
            <Badge variant="secondary" className="tabular-nums">
              {claimRows.length} assigned
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              {availableQrs.length} available
            </Badge>
          </CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Add individual recipients, upload CSV lists, share activation links, and manage every
            assigned QR code in one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              setAddForm({ ...blankAdd, qrId: availableQrs[0]?.id ?? "" });
              setAddOpen(true);
            }}
          >
            <UserPlus className="size-3.5" /> Add &amp; assign recipient
          </Button>
          <Button variant="outline" size="sm" onClick={onOpenDirectory}>
            <Users className="size-3.5" /> Manage directory
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!selectedIds.length || busy}
            onClick={() => void exportMessages(selectedIds)}
          >
            <Download className="size-3.5" /> Export selected activation messages
            {selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {distQ.error && (
          <DistributionQueryError error={distQ.error} onRetry={() => void distQ.refetch()} />
        )}
        {/* CSV bulk import section (collapsible, open by default) */}
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Bulk CSV contact import
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-7 px-2 text-xs"
              onClick={() => setShowCsv((v) => !v)}
            >
              {showCsv ? "Hide CSV upload" : "Show CSV upload"}
            </Button>
          </div>
          {showCsv && (
            <ContactImport
              available={availableForCsv}
              onDone={() => void refreshAll()}
            />
          )}
        </div>

        {/* Search & filter bar */}
        <div className="flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
          <div className="min-w-[210px] flex-1">
            <Label htmlFor="claims-search" className="text-xs">
              Search recipient or QR ID
            </Label>
            <div className="relative mt-0.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="claims-search"
                className="h-9 pl-8"
                placeholder="Name, phone, email, BGOS-…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <NativeSelect
            id="claims-state"
            label="Registration state"
            value={stateFilter}
            onChange={setStateFilter}
            className="min-w-[140px]"
          >
            <option value="all">All states</option>
            {[
              "pending",
              "shared",
              "opened",
              "activated",
              "paused",
              "failed",
              "recalled",
              "expired",
              "archived",
              "suspended",
            ].map((s) => (
              <option key={s} value={s}>
                {s[0]!.toUpperCase() + s.slice(1)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            id="claims-channel"
            label="Channel"
            value={channelFilter}
            onChange={setChannelFilter}
            className="min-w-[130px]"
          >
            <option value="all">All channels</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c.replaceAll("_", " ")}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            id="claims-product"
            label="Product"
            value={productFilter}
            onChange={setProductFilter}
            className="min-w-[130px]"
          >
            <option value="all">All products</option>
            <option value="basic">Free Basic</option>
            <option value="smart">Smart AI</option>
            <option value="unassigned">Not selected</option>
          </NativeSelect>
          {hasFilters && (
            <Button
              size="sm"
              variant="ghost"
              className="min-h-9"
              onClick={() => {
                setSearch("");
                setStateFilter("all");
                setChannelFilter("all");
                setProductFilter("all");
              }}
            >
              <X className="size-3.5" /> Clear
            </Button>
          )}
          <Button size="sm" variant="outline" className="min-h-9" onClick={exportCsv}>
            <Download className="size-3.5" /> Export CSV
          </Button>
        </div>

        {/* Bulk action bar when rows are selected */}
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 p-2.5 text-sm">
            <Badge variant="default" className="tabular-nums">
              {selectedIds.length} selected
            </Badge>
            {canSend && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("send")}>
                <Send className="size-3.5" /> Distribute / resend
              </Button>
            )}
            {canPause && (
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("pause")}>
                  <Pause className="size-3.5" /> Pause
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("resume")}>
                  <Play className="size-3.5" /> Resume
                </Button>
              </>
            )}
            {canRecall && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("recall")}>
                <Undo2 className="size-3.5" /> Recall
              </Button>
            )}
            {canArchive && (
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("archive")}>
                  <Archive className="size-3.5" /> Archive
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingBulk("restore")}>
                  <RotateCcw className="size-3.5" /> Restore
                </Button>
              </>
            )}
            {canDelete && (
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => setPendingBulk("delete")}>
                <Trash2 className="size-3.5" /> Delete record
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => setSelected(new Set())}
            >
              Clear selection
            </Button>
          </div>
        )}

        {/* Data table */}
        {distQ.isLoading ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/50" />
            ))}
          </div>
        ) : distQ.error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <span>{distQ.error.message}</span>
            <Button size="sm" variant="outline" onClick={() => void distQ.refetch()}>
              Retry
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center">
            <p className="text-sm font-medium text-foreground">
              {hasFilters ? "No recipients match your filters." : "No recipients assigned yet."}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Click “Add &amp; assign recipient” or upload a CSV list above to get started.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="w-10 p-3">
                      <Checkbox
                        aria-label="Select all visible recipients"
                        checked={allShownSelected}
                        onCheckedChange={(v) =>
                          setSelected(v ? new Set(shown.map((r) => r.id)) : new Set())
                        }
                      />
                    </th>
                    <th className="p-3">Recipient</th>
                    <th className="p-3">QR ID</th>
                    <th className="p-3">Channel</th>
                    <th className="p-3">Registration</th>
                    <th className="p-3">Product</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {shown.map((row) => {
                    const r = row.record!;
                    const salesperson = data?.salespeople.find(
                      (p) => p.id === r.assigned_to,
                    )?.email;
                    return (
                      <tr key={row.id} className="transition-colors hover:bg-muted/30">
                        <td className="p-3">
                          <Checkbox
                            aria-label={`Select ${r.name || row.qr_id}`}
                            checked={selected.has(row.id)}
                            onCheckedChange={(v) => toggle(row.id, v === true)}
                          />
                        </td>
                        <td className="min-w-[200px] p-3">
                          <p className="font-medium text-foreground">
                            {r.name || "Unnamed recipient"}
                            {r.contact && (
                              <span className="font-normal text-muted-foreground">
                                {" "}· {r.contact}
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {r.email ? `${r.email} · ` : ""}
                            Sent {r.send_count}×
                            {row.opens > 0 ? ` · ${row.opens} open${row.opens === 1 ? "" : "s"}` : ""}
                            {r.last_sent_at ? ` · Last ${fmt(r.last_sent_at)}` : ""}
                          </p>
                        </td>
                        <td className="p-3">
                          <p className="font-mono text-xs font-medium">{row.qr_id}</p>
                          {(row.campaign?.name || row.batch?.name) && (
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground max-w-[180px]">
                              {row.campaign?.name ?? row.batch?.name}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-xs">
                          <span className="capitalize">
                            {r.channel.replaceAll("_", " ")} · Manual handoff
                          </span>
                          {salesperson && (
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground max-w-[160px]">
                              {salesperson}
                            </p>
                          )}
                        </td>
                        <td className="p-3">
                          <StateBadge state={row.state} />
                        </td>
                        <td className="p-3 text-xs capitalize text-muted-foreground">
                          {row.product === "basic"
                            ? "Free Basic"
                            : row.product === "smart"
                              ? "Smart AI"
                              : "Not selected"}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-9"
                              title="Copy activation link & record share"
                              aria-label={`Copy link for ${row.qr_id}`}
                              disabled={busy}
                              onClick={() => void shareOne(row, "copy")}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-9"
                              title="Share on WhatsApp & record share"
                              aria-label={`WhatsApp ${row.qr_id}`}
                              disabled={busy}
                              onClick={() => void shareOne(row, "whatsapp")}
                            >
                              <MessageCircle className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-9 gap-1.5"
                              onClick={() => setManageRow(row)}
                            >
                              <Settings2 className="size-3.5" /> Manage
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {shown.length} of {filtered.length} recipient record
                {filtered.length === 1 ? "" : "s"}
              </span>
              {filtered.length > shown.length && (
                <Button size="sm" variant="outline" onClick={() => setLimit((n) => n + 100)}>
                  Show 100 more
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>

      {/* Add & assign recipient dialog */}
      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setAddOpen(false);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="size-4 text-primary" /> Add &amp; assign recipient
            </DialogTitle>
            <DialogDescription>
              Assign an available QR invitation to a recipient and optionally share it right away.
            </DialogDescription>
          </DialogHeader>
          {availableQrs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No unassigned QR codes are available in active campaigns. Generate a new QR batch
              first.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <NativeSelect
                id="claim-add-qr"
                label={`QR code (${availableQrs.length > 500 ? `first 500 of ${availableQrs.length}` : availableQrs.length} available)`}
                value={addForm.qrId || availableQrs[0]?.id || ""}
                onChange={(v) => setAddForm((f) => ({ ...f, qrId: v }))}
              >
                {availableQrs.slice(0, 500).map((q) => (
                  <option key={q.id} value={q.id}>
                    {[q.qr_id, q.campaign?.name || "Batch"].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                id="claim-add-dir"
                label="Pick from saved directory (optional)"
                value={addForm.contactId}
                onChange={pickDirectoryContact}
              >
                <option value="">Type new details</option>
                {(data?.contacts ?? [])
                  .filter((c) => !c.opted_out)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {[c.name || c.business_name, c.mobile || c.email].filter(Boolean).join(" · ") || "Unnamed"}
                    </option>
                  ))}
              </NativeSelect>
              <div>
                <Label htmlFor="claim-add-name">Recipient / business name</Label>
                <Input
                  id="claim-add-name"
                  className="mt-1"
                  maxLength={100}
                  value={addForm.name}
                  onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="claim-add-contact">Mobile / WhatsApp number</Label>
                <Input
                  id="claim-add-contact"
                  type="tel"
                  className="mt-1"
                  maxLength={255}
                  value={addForm.contact}
                  onChange={(e) => setAddForm((f) => ({ ...f, contact: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="claim-add-email">Email</Label>
                <Input
                  id="claim-add-email"
                  type="email"
                  className="mt-1"
                  maxLength={255}
                  value={addForm.email}
                  onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
                />
              </div>
              <NativeSelect
                id="claim-add-channel"
                label="Distribution channel"
                value={addForm.channel}
                onChange={(v) => setAddForm((f) => ({ ...f, channel: v as Channel }))}
              >
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c.replaceAll("_", " ")}
                  </option>
                ))}
              </NativeSelect>
              <div className="sm:col-span-2">
                <Label htmlFor="claim-add-msg">
                  Custom message (optional — blank uses campaign template)
                </Label>
                <Textarea
                  id="claim-add-msg"
                  className="mt-1"
                  maxLength={2000}
                  rows={2}
                  value={addForm.message}
                  onChange={(e) => setAddForm((f) => ({ ...f, message: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="claim-add-notes">Internal notes</Label>
                <Textarea
                  id="claim-add-notes"
                  className="mt-1"
                  maxLength={2000}
                  rows={2}
                  value={addForm.notes}
                  onChange={(e) => setAddForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              {!addForm.contactId && (
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <Checkbox
                    checked={addForm.saveToDirectory}
                    onCheckedChange={(v) =>
                      setAddForm((f) => ({ ...f, saveToDirectory: v === true }))
                    }
                  />
                  Also save this contact to the Recipient Directory
                </label>
              )}
            </div>
          )}
          <DialogFooter className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            {availableQrs.length > 0 && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => void submitAdd("copy")}>
                  <Copy className="size-3.5" /> Assign &amp; copy link
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => void submitAdd("whatsapp")}>
                  <MessageCircle className="size-3.5" /> Assign &amp; WhatsApp
                </Button>
                <Button disabled={busy} onClick={() => void submitAdd("none")}>
                  {busy ? "Assigning…" : "Assign recipient"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Full Record Manage dialog (edit, pause, resume, recall, revoke, archive, delete, history) */}
      {data && (
        <RecordDialog
          row={manageRow}
          data={data}
          onClose={() => {
            setManageRow(null);
            onAnyChange();
          }}
        />
      )}

      {/* Bulk action confirmation */}
      <ConfirmDialog
        open={!!pendingBulk}
        title={pendingBulk ? `${ACTION_INFO[pendingBulk].label} (${selectedIds.length} selected)?` : ""}
        description={pendingBulk ? ACTION_INFO[pendingBulk].effect : ""}
        confirmLabel={pendingBulk ? ACTION_INFO[pendingBulk].label : "Confirm"}
        danger={pendingBulk ? !!ACTION_INFO[pendingBulk].danger : false}
        busy={busy}
        onCancel={() => setPendingBulk(null)}
        onConfirm={() => {
          if (pendingBulk) void runBulk(pendingBulk);
        }}
      />

      <OutcomeDialog
        outcome={outcome}
        title={outcomeTitle}
        onClose={() => setOutcome(null)}
      />
    </Card>
  );
}
