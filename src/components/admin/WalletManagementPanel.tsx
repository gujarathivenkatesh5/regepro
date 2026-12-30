import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Lock,
  Plus,
  Search,
  Trash2,
  Unlock,
  Unlink,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  bulkWalletAction,
  createWalletItem,
  deleteWalletItem,
  getWalletFormOptions,
  getWalletItemDetail,
  listAllWallets,
  setWalletItemHold,
  unlinkWalletItem,
  updateWalletItem,
  type UnifiedWalletRow,
} from "@/lib/wallet-management.functions";
import {
  CARD_EVENT_LABEL,
  WALLET_KIND_LABEL,
  walletAdminMessage,
  type WalletKind,
} from "@/lib/wallet-admin";
import { emitLiveSync } from "@/lib/live-sync";

const KIND_FILTERS = [
  { value: "all", label: "All wallets" },
  { value: "card", label: "Stamp cards" },
  { value: "pack", label: "Visit packs" },
  { value: "voucher", label: "Personal vouchers" },
  { value: "account", label: "Balance & Memberships" },
  { value: "spin", label: "Spin-to-Win" },
  { value: "challenge", label: "Streak challenges" },
  { value: "gift", label: "Gifts & Prizes" },
] as const;

const STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "frozen", label: "On hold" },
  { value: "inactive", label: "Cancelled / Refunded" },
  { value: "expired", label: "Expired" },
  { value: "in_wallet", label: "Saved in Apple/Google Wallet" },
  { value: "reward_ready", label: "Reward ready" },
] as const;

const PAGE = 50;
const n = (v: number | undefined) => Number(v ?? 0).toLocaleString("en-IN");
const when = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : "—");
const esc = (v: unknown) => {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`;
};
const rowKey = (r: { kind: WalletKind; id: string }) => `${r.kind}:${r.id}`;

/**
 * Unified Customer Wallet Management console:
 * - Master Admin (`businessId` omitted): full Add, Edit/Manage, Hold/Activate, Unlink, Delete & Bulk controls over ALL businesses and ALL 4 wallet types.
 * - Business Owner (`businessId` set): same full controls scoped strictly to their business.
 */
export function WalletManagementPanel({
  canManage,
  businessId,
  isMaster = false,
}: {
  canManage: boolean;
  businessId?: string;
  isMaster?: boolean;
}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listAllWallets);
  const holdFn = useServerFn(setWalletItemHold);
  const deleteFn = useServerFn(deleteWalletItem);
  const bulkFn = useServerFn(bulkWalletAction);

  const [q, setQ] = useState("");
  const [business, setBusiness] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [applied, setApplied] = useState({ q: "", business: "", kind: "all", status: "all" });
  const [page, setPage] = useState(0);
  const [openItem, setOpenItem] = useState<{ kind: WalletKind; id: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const queryKey = ["unified-wallets", businessId ?? "all", applied, page];
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey,
    placeholderData: keepPreviousData,
    queryFn: () =>
      listFn({
        data: {
          ...(businessId ? { businessId } : {}),
          kind: applied.kind as "all" | WalletKind,
          status: applied.status as
            | "all"
            | "active"
            | "frozen"
            | "inactive"
            | "expired"
            | "in_wallet"
            | "reward_ready",
          business: businessId ? "" : applied.business,
          q: applied.q,
          limit: PAGE,
          offset: page * PAGE,
        },
      }),
  });

  const refresh = async () => {
    emitLiveSync({
      businessId: businessId ?? null,
      domains: ["loyalty", "admin", "notifications"],
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["unified-wallets"] }),
      qc.invalidateQueries({ queryKey: ["admin-wallets"] }),
      qc.invalidateQueries({ queryKey: ["admin-wallet-status"] }),
      qc.invalidateQueries({ queryKey: ["admin-loyalty-overview"] }),
      qc.invalidateQueries({ queryKey: ["business-wallet-passes"] }),
      qc.invalidateQueries({ queryKey: ["card-holders"] }),
      qc.invalidateQueries({ queryKey: ["visit-packs"] }),
      qc.invalidateQueries({ queryKey: ["customer-vouchers"] }),
      qc.invalidateQueries({ queryKey: ["loyalty-accounts"] }),
      qc.invalidateQueries({ queryKey: ["footfall-engine"] }),
      qc.invalidateQueries({ queryKey: ["spin-cards"] }),
      qc.invalidateQueries({ queryKey: ["challenge-cards"] }),
      qc.invalidateQueries({ queryKey: ["loyalty-gifts"] }),
      qc.invalidateQueries({ queryKey: ["wallet-cards"] }),
      qc.invalidateQueries({ queryKey: ["stamp-cards"] }),
      qc.invalidateQueries({ queryKey: ["stamppass-suite"] }),
      qc.invalidateQueries({ queryKey: ["loyalty"] }),
      qc.invalidateQueries({ queryKey: ["owner-wallet-status"] }),
      qc.invalidateQueries({ queryKey: ["loyalty-counter-terminals"] }),
    ]);
  };

  const run = (next?: Partial<typeof applied>) => {
    setPage(0);
    setSelected(new Set());
    setApplied({ q: q.trim(), business: business.trim(), kind, status, ...next });
  };

  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);
  const s = data?.summary;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const shownKeys = useMemo(() => rows.map(rowKey), [rows]);
  const selectedItems = useMemo(
    () =>
      rows
        .filter((r) => selected.has(rowKey(r)))
        .map((r) => ({ kind: r.kind, id: r.id, code: r.code })),
    [rows, selected],
  );
  const allShownSelected = shownKeys.length > 0 && shownKeys.every((k) => selected.has(k));

  function toggleRow(r: UnifiedWalletRow) {
    const k = rowKey(r);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  function toggleAllShown() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allShownSelected) {
        for (const k of shownKeys) next.delete(k);
      } else {
        for (const k of shownKeys.slice(0, 100)) next.add(k);
      }
      return next;
    });
  }

  async function quickHold(r: UnifiedWalletRow, hold: boolean) {
    const reason = window.prompt(
      hold
        ? `Reason to put ${r.code} on hold (min 3 characters):`
        : `Reason to activate ${r.code} / release hold (min 3 characters):`,
      hold ? "Put on hold by manager" : "Activated by manager",
    );
    if (!reason || reason.trim().length < 3) return;
    try {
      await holdFn({ data: { kind: r.kind, id: r.id, hold, reason: reason.trim() } });
      toast.success(hold ? `${r.code} put on hold` : `${r.code} activated`);
      await refresh();
    } catch (e) {
      toast.error(walletAdminMessage(e));
    }
  }

  async function quickDelete(r: UnifiedWalletRow) {
    if (
      !window.confirm(
        `Permanently delete ${WALLET_KIND_LABEL[r.kind]} ${r.code} (${r.name})? History is snapshotted in Audit Logs.`,
      )
    )
      return;
    const reason = window.prompt("Reason for deletion (min 3 characters):", "Removed from Wallet Management");
    if (!reason || reason.trim().length < 3) return;
    try {
      await deleteFn({ data: { kind: r.kind, id: r.id, reason: reason.trim() } });
      toast.success(`Deleted ${r.code}`);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(rowKey(r));
        return next;
      });
      await refresh();
    } catch (e) {
      toast.error(walletAdminMessage(e));
    }
  }

  async function runBulk(action: "hold" | "activate" | "delete") {
    if (selectedItems.length === 0) return;
    const verb = action === "hold" ? "put on hold" : action === "activate" ? "activate" : "permanently delete";
    if (
      !window.confirm(
        `${action === "delete" ? "Permanently delete" : action === "hold" ? "Put on hold" : "Activate"} ${selectedItems.length} selected wallet item(s)?`,
      )
    )
      return;
    const reason = window.prompt(
      `Reason to ${verb} ${selectedItems.length} wallet item(s) (min 3 characters):`,
      `Bulk ${action} from Wallet Management`,
    );
    if (!reason || reason.trim().length < 3) return;
    setBulkBusy(true);
    try {
      const res = await bulkFn({
        data: {
          action,
          reason: reason.trim(),
          items: selectedItems.map(({ kind: k, id }) => ({ kind: k, id })),
        },
      });
      toast.success(
        `${res.ok} succeeded${res.failed ? `, ${res.failed} failed` : ""}${res.errors[0] ? ` — ${walletAdminMessage(res.errors[0])}` : ""}`,
      );
      setSelected(new Set());
      await refresh();
    } catch (e) {
      toast.error(walletAdminMessage(e));
    } finally {
      setBulkBusy(false);
    }
  }

  const exportCsv = () => {
    const head = [
      "Type",
      "Business ID",
      "Business",
      "Programme / Title",
      "Customer",
      "Mobile (masked)",
      "Code",
      "Balance / Usage",
      "Status",
      "In Wallet",
      "Expiry",
      "Created",
    ];
    const lines = rows.map((r) =>
      [
        WALLET_KIND_LABEL[r.kind],
        r.bid ?? r.business_id,
        r.business_name,
        r.program_name,
        r.name,
        r.phone_masked,
        r.code,
        r.balance_label,
        r.status_label,
        r.in_wallet ? "yes" : "no",
        r.expires_at ?? "",
        r.created_at,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${[head.map(esc).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `customer-wallets-page-${page + 1}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">
              {businessId ? "All Customer Wallets & Loyalty Cards" : "Customer Wallet Management"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {businessId
                ? "Add, edit, hold, activate, unlink, or delete your business's stamp cards, visit packs, personal vouchers, and balance/membership cards in one place."
                : `Full ${isMaster ? "Master Admin" : "admin"} control across every business and every wallet type — add, edit, hold, activate, unlink, or permanently delete. Every change is audit-logged.`}
            </p>
          </div>
          {canManage && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add wallet item
            </Button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ["Total wallets", s?.total],
              ["Stamp cards", s?.cards],
              ["Visit packs", s?.packs],
              ["Vouchers", s?.vouchers],
              ["Balance cards", s?.accounts],
              ["Spin passes", s?.spin],
              ["Challenges", s?.challenge],
              ["Gifts / Prizes", s?.gifts],
              ["On hold", s?.frozen],
              ["In Wallet app", s?.in_wallet],
            ] as const
          ).map(([label, v]) => (
            <div key={label} className="rounded-xl border border-border p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-semibold tabular-nums">{v === undefined ? "…" : n(v)}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="glass rounded-2xl p-5">
        <form
          className={`grid grid-cols-1 gap-3 ${businessId ? "md:grid-cols-[minmax(0,2fr)_11rem_11rem_auto]" : "md:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(11rem,1fr)_10.5rem_10.5rem_auto]"}`}
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <Input
            className={businessId ? undefined : "md:col-span-2 lg:col-span-1"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, mobile, code or programme"
            aria-label="Search wallets"
          />
          {!businessId && (
            <Input
              value={business}
              onChange={(e) => setBusiness(e.target.value)}
              placeholder="Business ID (optional)"
              aria-label="Business ID"
            />
          )}
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v);
              run({ kind: v });
            }}
          >
            <SelectTrigger aria-label="Wallet type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KIND_FILTERS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              run({ status: v });
            }}
          >
            <SelectTrigger aria-label="Wallet status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit">
            <Search /> Search
          </Button>
        </form>

        {error ? (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {walletAdminMessage(error)}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? "Loading…"
                : `${n(data?.total ?? 0)} wallet item${data?.total === 1 ? "" : "s"}${isFetching ? " · updating…" : ""}`}
            </p>
            {canManage && rows.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  onChange={toggleAllShown}
                  aria-label="Select all shown wallet items"
                />
                Select all shown
              </label>
            )}
            {canManage && selectedItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void runBulk("hold")}
                >
                  <Lock className="size-3.5" /> Hold ({selectedItems.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void runBulk("activate")}
                >
                  <Unlock className="size-3.5" /> Activate ({selectedItems.length})
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={bulkBusy}
                  onClick={() => void runBulk("delete")}
                >
                  <Trash2 className="size-3.5" /> Delete ({selectedItems.length})
                </Button>
              </div>
            )}
          </div>
          <Button variant="glass" size="sm" onClick={exportCsv} disabled={!rows.length}>
            <Download /> Export page (CSV)
          </Button>
        </div>

        <ul className="mt-3 divide-y divide-border">
          {rows.map((r) => {
            const k = rowKey(r);
            return (
              <li
                key={k}
                className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
              >
                {canManage ? (
                  <input
                    type="checkbox"
                    checked={selected.has(k)}
                    onChange={() => toggleRow(r)}
                    aria-label={`Select ${r.code}`}
                    className="mt-1 sm:mt-0"
                  />
                ) : (
                  <span className="hidden sm:block" />
                )}
                <button
                  type="button"
                  onClick={() => setOpenItem({ kind: r.kind, id: r.id })}
                  className="min-w-0 text-left hover:opacity-80"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium">{r.name}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {WALLET_KIND_LABEL[r.kind]}
                    </Badge>
                    {r.frozen && <Badge variant="destructive">On hold</Badge>}
                    {!r.frozen && (r.raw_status === "revoked" || r.raw_status === "refunded") && (
                      <Badge variant="secondary">{r.status_label}</Badge>
                    )}
                    {r.in_wallet && <Badge variant="secondary">Wallet</Badge>}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <span className="font-mono">{r.code}</span>
                    {r.phone_masked ? ` · ${r.phone_masked}` : ""} · {r.balance_label} ·{" "}
                    {r.program_name}
                    {!businessId ? ` · ${r.business_name}${r.bid ? ` (${r.bid})` : ""}` : ""}
                  </p>
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOpenItem({ kind: r.kind, id: r.id })}
                  >
                    Open
                  </Button>
                  {canManage && (
                    <>
                      {r.kind !== "gift" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title={r.frozen ? "Activate / Release hold" : "Put on hold"}
                          aria-label={r.frozen ? `Activate ${r.code}` : `Hold ${r.code}`}
                          onClick={() => void quickHold(r, !r.frozen)}
                        >
                          {r.frozen ? <Unlock className="size-4" /> : <Lock className="size-4" />}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        title="Delete permanently"
                        aria-label={`Delete ${r.code}`}
                        onClick={() => void quickDelete(r)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
          {data && rows.length === 0 && (
            <li className="py-6 text-center text-sm text-muted-foreground">
              No wallet items match these filters.
            </li>
          )}
        </ul>

        {pages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button variant="glass" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {page + 1} of {pages}
            </span>
            <Button
              variant="glass"
              size="sm"
              disabled={page + 1 >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>

      {adding && (
        <AddWalletItemDialog
          businessId={businessId}
          onClose={() => setAdding(false)}
          onCreated={async (created) => {
            setAdding(false);
            await refresh();
            setOpenItem({ kind: created.kind, id: created.id });
          }}
        />
      )}

      <Dialog
        open={openItem !== null}
        onOpenChange={(o) => {
          if (!o) setOpenItem(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {openItem && (
            <WalletDetailDialogBody
              kind={openItem.kind}
              id={openItem.id}
              businessId={businessId}
              canManage={canManage}
              onSelectItem={(next) => setOpenItem(next)}
              onChanged={refresh}
              onDeleted={() => {
                setOpenItem(null);
                void refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddWalletItemDialog({
  businessId,
  onClose,
  onCreated,
}: {
  businessId?: string | undefined;
  onClose: () => void;
  onCreated: (item: { kind: WalletKind; id: string; code: string }) => Promise<void>;
}) {
  const loadOptions = useServerFn(getWalletFormOptions);
  const createFn = useServerFn(createWalletItem);
  const optQ = useQuery({
    queryKey: ["wallet-form-options", businessId ?? "all"],
    queryFn: () => loadOptions({ data: businessId ? { businessId } : {} }),
  });

  const [kind, setKind] = useState<WalletKind>("card");
  const [biz, setBiz] = useState(businessId ?? "");
  const [programId, setProgramId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [stamps, setStamps] = useState("0");
  const [rewards, setRewards] = useState("0");
  const [visitsTotal, setVisitsTotal] = useState("10");
  const [pricePaid, setPricePaid] = useState("0");
  const [title, setTitle] = useState("");
  const [voucherKind, setVoucherKind] = useState<"discount" | "reward">("discount");
  const [discountType, setDiscountType] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("10");
  const [reward, setReward] = useState("");
  const [minOrder, setMinOrder] = useState("0");
  const [maxUses, setMaxUses] = useState("1");
  const [terms, setTerms] = useState("");
  const [initialBalance, setInitialBalance] = useState("0");
  const [tier, setTier] = useState("");
  const [expires, setExpires] = useState("");
  const [reason, setReason] = useState("Added from Wallet Management");

  const selectedBiz = businessId ?? biz;
  useEffect(() => {
    if (!businessId && !biz && optQ.data?.businesses[0]) {
      setBiz(optQ.data.businesses[0].id);
    }
  }, [businessId, biz, optQ.data]);

  const matchingPrograms = useMemo(() => {
    const all = (optQ.data?.programs ?? []).filter((p) => p.business_id === selectedBiz);
    if (kind === "card") return all.filter((p) => p.card_type === "stamp");
    if (kind === "pack") return all.filter((p) => p.card_type === "visit_pack");
    if (kind === "account") {
      return all.filter((p) =>
        ["points", "prepaid", "gift", "membership", "rewards", "cashback", "custom"].includes(
          p.card_type,
        ),
      );
    }
    return [];
  }, [optQ.data, selectedBiz, kind]);

  useEffect(() => {
    if (kind !== "voucher") {
      setProgramId(matchingPrograms[0]?.id ?? "");
    }
  }, [kind, selectedBiz, matchingPrograms]);

  const selectedProg = matchingPrograms.find((p) => p.id === programId);

  const m = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          kind,
          businessId: selectedBiz,
          ...(kind !== "voucher" && programId ? { programId } : {}),
          name: name.trim(),
          phone: phone.trim(),
          reason: reason.trim() || "Added from Wallet Management",
          stamps: Number(stamps) || 0,
          rewardsAvailable: Number(rewards) || 0,
          visitsTotal: Number(visitsTotal) || 10,
          pricePaid: Number(pricePaid) || 0,
          title: title.trim(),
          voucherKind,
          discountType,
          value: Number(value) || 0,
          reward: reward.trim(),
          minOrder: Number(minOrder) || 0,
          maxUses: Number(maxUses) || 1,
          terms: terms.trim(),
          initialBalance: Number(initialBalance) || 0,
          tier: tier || selectedProg?.account_tiers?.[0] || "",
          expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Created ${WALLET_KIND_LABEL[res.kind]} (${res.code})`);
      await onCreated(res);
    },
    onError: (e) => toast.error(walletAdminMessage(e)),
  });

  const missingProgram = kind !== "voucher" && !programId;

  return (
    <Dialog open onOpenChange={(o) => !o && !m.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add wallet item</DialogTitle>
          <DialogDescription>
            Create a stamp card, visit pack, personal voucher, or balance/membership card directly.
          </DialogDescription>
        </DialogHeader>
        {optQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading businesses &amp; programmes…</p>
        ) : optQ.error ? (
          <p className="text-sm text-destructive">{walletAdminMessage(optQ.error)}</p>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <div className="grid gap-1">
              <Label htmlFor="aw-kind">Wallet type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as WalletKind)}>
                <SelectTrigger id="aw-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="card">Stamp card</SelectItem>
                  <SelectItem value="pack">Visit pack</SelectItem>
                  <SelectItem value="voucher">Personal voucher</SelectItem>
                  <SelectItem value="account">Balance / Membership card</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {!businessId && (
              <div className="grid gap-1">
                <Label htmlFor="aw-biz">Business</Label>
                <Select value={biz} onValueChange={setBiz}>
                  <SelectTrigger id="aw-biz">
                    <SelectValue placeholder="Choose business" />
                  </SelectTrigger>
                  <SelectContent>
                    {(optQ.data?.businesses ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} {b.bid ? `(${b.bid})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {kind !== "voucher" && (
              <div className="grid gap-1">
                <Label htmlFor="aw-prog">Programme</Label>
                {matchingPrograms.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-2 text-xs text-muted-foreground">
                    No {WALLET_KIND_LABEL[kind].toLowerCase()} programme exists for this business yet. Create one in the business&apos;s Loyalty &amp; Shop setup first.
                  </p>
                ) : (
                  <Select value={programId} onValueChange={setProgramId}>
                    <SelectTrigger id="aw-prog">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {matchingPrograms.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} ({p.card_type}){!p.active ? " · paused" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <Label htmlFor="aw-name">Customer name</Label>
                <Input id="aw-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="aw-phone">Mobile number</Label>
                <Input id="aw-phone" required type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>

            {kind === "card" && (
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-stamps">Initial stamps</Label>
                  <Input id="aw-stamps" type="number" min={0} max={10000} value={stamps} onChange={(e) => setStamps(e.target.value)} />
                </div>
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-rewards">Rewards ready</Label>
                  <Input id="aw-rewards" type="number" min={0} max={1000} value={rewards} onChange={(e) => setRewards(e.target.value)} />
                </div>
              </div>
            )}

            {kind === "pack" && (
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-visits">Total visits</Label>
                  <Input id="aw-visits" type="number" min={1} max={500} value={visitsTotal} onChange={(e) => setVisitsTotal(e.target.value)} />
                </div>
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-price">Price paid</Label>
                  <Input id="aw-price" type="number" min={0} step="0.01" value={pricePaid} onChange={(e) => setPricePaid(e.target.value)} />
                </div>
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-exp">Expiry</Label>
                  <Input id="aw-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
                </div>
              </div>
            )}

            {kind === "voucher" && (
              <div className="grid min-w-0 grid-cols-1 gap-3">
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-title">Voucher title</Label>
                  <Input id="aw-title" required maxLength={80} placeholder="Birthday gift voucher" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-vkind">Offer type</Label>
                    <Select value={voucherKind} onValueChange={(v) => setVoucherKind(v as "discount" | "reward")}>
                      <SelectTrigger id="aw-vkind"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="discount">Discount</SelectItem>
                        <SelectItem value="reward">Free reward</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {voucherKind === "discount" ? (
                    <div className="grid min-w-0 gap-1">
                      <Label htmlFor="aw-dtype">Discount kind</Label>
                      <Select value={discountType} onValueChange={(v) => setDiscountType(v as "percent" | "amount")}>
                        <SelectTrigger id="aw-dtype"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="percent">Percent %</SelectItem>
                          <SelectItem value="amount">Flat amount</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <div className="grid min-w-0 gap-1">
                      <Label htmlFor="aw-rew">Reward text</Label>
                      <Input id="aw-rew" required maxLength={200} value={reward} onChange={(e) => setReward(e.target.value)} />
                    </div>
                  )}
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                  {voucherKind === "discount" && (
                    <div className="grid min-w-0 gap-1">
                      <Label htmlFor="aw-val">Value</Label>
                      <Input id="aw-val" type="number" min={0} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
                    </div>
                  )}
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-min">Min order</Label>
                    <Input id="aw-min" type="number" min={0} value={minOrder} onChange={(e) => setMinOrder(e.target.value)} />
                  </div>
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-uses">Max uses</Label>
                    <Input id="aw-uses" type="number" min={1} max={100} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-vexp">Expiry (optional)</Label>
                    <Input id="aw-vexp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
                  </div>
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-terms">Terms (optional)</Label>
                    <Input id="aw-terms" maxLength={500} value={terms} onChange={(e) => setTerms(e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {kind === "account" && (
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                {selectedProg?.card_type === "membership" ? (
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-tier">Tier</Label>
                    <Select
                      value={tier || selectedProg.account_tiers?.[0] || "Standard"}
                      onValueChange={setTier}
                    >
                      <SelectTrigger id="aw-tier"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(selectedProg.account_tiers ?? ["Standard", "Gold", "VIP"]).map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="grid min-w-0 gap-1">
                    <Label htmlFor="aw-bal">Initial balance / points</Label>
                    <Input id="aw-bal" type="number" min={0} step="0.01" value={initialBalance} onChange={(e) => setInitialBalance(e.target.value)} />
                  </div>
                )}
                <div className="grid min-w-0 gap-1">
                  <Label htmlFor="aw-aexp">Expiry (optional)</Label>
                  <Input id="aw-aexp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
                </div>
              </div>
            )}

            <div className="grid gap-1">
              <Label htmlFor="aw-reason">Reason (recorded in history)</Label>
              <Input id="aw-reason" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" disabled={m.isPending} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={m.isPending || !selectedBiz || missingProgram || !name.trim() || !phone.trim()}>
                {m.isPending ? "Creating…" : "Create wallet item"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

type DetailAction = "edit" | "hold" | "activate" | "unlink" | "delete" | null;

function WalletDetailDialogBody({
  kind,
  id,
  businessId,
  canManage,
  onSelectItem,
  onChanged,
  onDeleted,
}: {
  kind: WalletKind;
  id: string;
  businessId?: string | undefined;
  canManage: boolean;
  onSelectItem: (next: { kind: WalletKind; id: string }) => void;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const detailFn = useServerFn(getWalletItemDetail);
  const updateFn = useServerFn(updateWalletItem);
  const holdFn = useServerFn(setWalletItemHold);
  const unlinkFn = useServerFn(unlinkWalletItem);
  const deleteFn = useServerFn(deleteWalletItem);

  const qKey = ["unified-wallet-detail", kind, id];
  const { data, isLoading, error } = useQuery({
    queryKey: qKey,
    queryFn: () => detailFn({ data: { kind, id, ...(businessId ? { businessId } : {}) } }),
  });

  const [action, setAction] = useState<DetailAction>(null);
  const [reason, setReason] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});

  const startEdit = () => {
    if (!data) return;
    const r = data.raw;
    setReason("");
    setForm({
      name: String(r["name"] ?? r["customer_name"] ?? ""),
      phone: String(r["phone"] ?? r["customer_phone"] ?? ""),
      stamps: String(r["stamps"] ?? 0),
      rewards_available: String(r["rewards_available"] ?? 0),
      rewards_redeemed: String(r["rewards_redeemed"] ?? 0),
      visits_total: String(r["visits_total"] ?? 10),
      visits_used: String(r["visits_used"] ?? 0),
      price_paid: String(r["price_paid"] ?? 0),
      title: String(r["title"] ?? ""),
      reward: String(r["reward"] ?? ""),
      min_order: String(r["min_order"] ?? 0),
      terms: String(r["terms"] ?? ""),
      max_uses: String(r["max_uses"] ?? 1),
      used_count: String(r["used_count"] ?? 0),
      balance: String(r["balance"] ?? 0),
      tier: String(r["tier"] ?? ""),
      expires_at: r["expires_at"] ? String(r["expires_at"]).slice(0, 10) : "",
      status: String(r["status"] ?? "active"),
    });
    setAction("edit");
  };

  const act = useMutation({
    mutationFn: async () => {
      const trimmed = reason.trim();
      if (trimmed.length < 3) throw new Error("Write a reason of at least 3 characters.");
      if (action === "hold" || action === "activate") {
        await holdFn({ data: { kind, id, hold: action === "hold", reason: trimmed } });
      } else if (action === "unlink") {
        await unlinkFn({ data: { kind: "card", id, reason: trimmed } });
      } else if (action === "delete") {
        await deleteFn({ data: { kind, id, reason: trimmed } });
      } else if (action === "edit" && data) {
        const patch: Record<string, string | number | null | undefined> = {};
        if (kind === "card") {
          patch["name"] = form["name"]?.trim();
          patch["phone"] = form["phone"]?.trim();
          patch["stamps"] = Number(form["stamps"] ?? 0);
          patch["rewards_available"] = Number(form["rewards_available"] ?? 0);
          patch["rewards_redeemed"] = Number(form["rewards_redeemed"] ?? 0);
        } else if (kind === "pack") {
          patch["name"] = form["name"]?.trim();
          patch["phone"] = form["phone"]?.trim();
          patch["visits_total"] = Number(form["visits_total"] ?? 1);
          patch["visits_used"] = Number(form["visits_used"] ?? 0);
          patch["price_paid"] = Number(form["price_paid"] ?? 0);
          patch["expires_at"] = form["expires_at"] ? new Date(`${form["expires_at"]}T23:59:59`).toISOString() : null;
          patch["status"] = form["status"] === "refunded" ? "refunded" : "active";
        } else if (kind === "voucher") {
          patch["name"] = form["name"]?.trim();
          patch["phone"] = form["phone"]?.trim();
          patch["title"] = form["title"]?.trim();
          patch["reward"] = form["reward"]?.trim();
          patch["min_order"] = Number(form["min_order"] ?? 0);
          patch["terms"] = form["terms"]?.trim();
          patch["max_uses"] = Number(form["max_uses"] ?? 1);
          patch["used_count"] = Number(form["used_count"] ?? 0);
          patch["expires_at"] = form["expires_at"] ? new Date(`${form["expires_at"]}T23:59:59`).toISOString() : null;
          patch["status"] = form["status"] === "revoked" ? "revoked" : "active";
        } else {
          if (data.raw["card_type"] === "membership") {
            patch["tier"] = form["tier"];
          } else {
            patch["balance"] = Number(form["balance"] ?? 0);
          }
          patch["expires_at"] = form["expires_at"] ? new Date(`${form["expires_at"]}T23:59:59`).toISOString() : null;
          patch["status"] = form["status"] === "revoked" ? "revoked" : "active";
        }
        await updateFn({ data: { kind, id, reason: trimmed, patch } });
      }
    },
    onSuccess: async () => {
      if (action === "delete") {
        toast.success("Wallet item deleted");
        onDeleted();
        return;
      }
      toast.success(
        action === "hold"
          ? "Put on hold"
          : action === "activate"
            ? "Activated (hold released)"
            : action === "unlink"
              ? "Removed from wallet account"
              : "Changes saved",
      );
      setAction(null);
      setReason("");
      await qc.invalidateQueries({ queryKey: qKey });
      await onChanged();
    },
    onError: (e) => toast.error(walletAdminMessage(e)),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading wallet details…</p>;
  if (error || !data) {
    return <p className="text-sm text-destructive">{walletAdminMessage(error)}</p>;
  }

  const r = data.raw;
  const allowManage = canManage && data.canManage;
  const canRelease = !data.frozen || data.frozen_scope === "owner" || data.isPlatform || data.isMaster;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <Wallet className="h-5 w-5" />
          <span>{String(r["name"] ?? r["customer_name"] ?? "Customer")}</span>
          <Badge variant="outline">{WALLET_KIND_LABEL[kind]}</Badge>
          {data.frozen && <Badge variant="destructive">On hold</Badge>}
        </DialogTitle>
        <DialogDescription>
          {data.business_name}
          {data.bid ? ` (${data.bid})` : ""} · {data.program_name} · code{" "}
          <span className="font-mono">{data.code}</span>
        </DialogDescription>
      </DialogHeader>

      {data.frozen && (
        <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          On hold since {when(data.frozen_at)} ({data.frozen_scope === "owner" ? "owner hold" : "platform hold"}). Reason:{" "}
          {data.frozen_reason || "—"}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Mobile</dt>
          <dd className="truncate font-medium">{String(r["phone"] ?? r["customer_phone"] ?? "—")}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd className="font-medium">
            {data.frozen ? "On hold" : String(r["status"] ?? "active")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Wallet pass</dt>
          <dd className="font-medium">{data.in_wallet ? "Saved in Wallet" : "Web card"}</dd>
        </div>
        {kind === "card" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Stamps</dt>
              <dd className="font-medium">
                {String(r["stamps"] ?? 0)} / {String(data.program?.["stamps_required"] ?? "?")}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Rewards ready / used</dt>
              <dd className="font-medium">
                {String(r["rewards_available"] ?? 0)} / {String(r["rewards_redeemed"] ?? 0)}
              </dd>
            </div>
          </>
        )}
        {kind === "pack" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Visits used / total</dt>
              <dd className="font-medium">
                {String(r["visits_used"] ?? 0)} / {String(r["visits_total"] ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Price paid</dt>
              <dd className="font-medium">{String(r["price_paid"] ?? 0)}</dd>
            </div>
          </>
        )}
        {kind === "voucher" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Uses used / max</dt>
              <dd className="font-medium">
                {String(r["used_count"] ?? 0)} / {String(r["max_uses"] ?? 1)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Min order</dt>
              <dd className="font-medium">{String(r["min_order"] ?? 0)}</dd>
            </div>
          </>
        )}
        {kind === "account" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Type</dt>
              <dd className="font-medium capitalize">{String(r["card_type"] ?? "account")}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {r["card_type"] === "membership" ? "Tier" : "Balance"}
              </dt>
              <dd className="font-medium">
                {r["card_type"] === "membership"
                  ? String(r["tier"] ?? "—")
                  : String(r["balance"] ?? 0)}
              </dd>
            </div>
          </>
        )}
        {kind === "spin" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Visits balance</dt>
              <dd className="font-medium">
                {String(r["visits_balance"] ?? 0)} / {String(data.program?.["visits_per_spin"] ?? "?")}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Total spins</dt>
              <dd className="font-medium">{String(r["total_spins"] ?? 0)}</dd>
            </div>
          </>
        )}
        {kind === "challenge" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Streak balance</dt>
              <dd className="font-medium">
                {String(r["balance"] ?? 0)} / {String(data.program?.["days"] ?? "?")} days
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Completed</dt>
              <dd className="font-medium">{String(r["completed_count"] ?? 0)}</dd>
            </div>
          </>
        )}
        {kind === "gift" && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Gift / Prize</dt>
              <dd className="font-medium">{String(r["title"] ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Status</dt>
              <dd className="font-medium">{r["redeemed_at"] ? `Collected ${when(String(r["redeemed_at"]))}` : "Ready"}</dd>
            </div>
          </>
        )}
        {data.url && (
          <div>
            <dt className="text-xs text-muted-foreground">Public card link</dt>
            <dd>
              <a
                href={data.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline"
              >
                Open <ExternalLink className="size-3" />
              </a>
            </dd>
          </div>
        )}
      </dl>

      {allowManage ? (
        <div className="grid gap-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap gap-2">
            {kind !== "spin" && kind !== "challenge" && kind !== "gift" && (
              <Button size="sm" variant="outline" onClick={startEdit}>
                Edit / Manage
              </Button>
            )}
            {kind !== "gift" && (data.frozen ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!canRelease}
                onClick={() => {
                  setReason("");
                  setAction("activate");
                }}
              >
                <CheckCircle2 className="size-3.5" /> Activate (release hold)
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setReason("");
                  setAction("hold");
                }}
              >
                <Lock className="size-3.5" /> Put on hold
              </Button>
            ))}
            {kind === "card" && data.in_wallet && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setReason("");
                  setAction("unlink");
                }}
              >
                <Unlink className="size-3.5" /> Remove from wallet
              </Button>
            )}
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setReason("");
                setAction("delete");
              }}
            >
              <Trash2 className="size-3.5" /> Delete permanently
            </Button>
          </div>

          {action && (
            <form
              className="grid gap-3 border-t border-border pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                act.mutate();
              }}
            >
              {action === "edit" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {kind !== "account" && (
                    <>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-name">Name</Label>
                        <Input id="wd-name" value={form["name"] ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-phone">Mobile</Label>
                        <Input id="wd-phone" value={form["phone"] ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                      </div>
                    </>
                  )}
                  {kind === "card" && (
                    <>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-stamps">Stamps</Label>
                        <Input id="wd-stamps" type="number" min={0} max={10000} value={form["stamps"] ?? "0"} onChange={(e) => setForm({ ...form, stamps: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-ra">Rewards ready</Label>
                        <Input id="wd-ra" type="number" min={0} max={1000} value={form["rewards_available"] ?? "0"} onChange={(e) => setForm({ ...form, rewards_available: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-rr">Rewards used</Label>
                        <Input id="wd-rr" type="number" min={0} max={10000} value={form["rewards_redeemed"] ?? "0"} onChange={(e) => setForm({ ...form, rewards_redeemed: e.target.value })} />
                      </div>
                    </>
                  )}
                  {kind === "pack" && (
                    <>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vt">Total visits</Label>
                        <Input id="wd-vt" type="number" min={1} max={500} value={form["visits_total"] ?? "10"} onChange={(e) => setForm({ ...form, visits_total: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vu">Visits used</Label>
                        <Input id="wd-vu" type="number" min={0} max={500} value={form["visits_used"] ?? "0"} onChange={(e) => setForm({ ...form, visits_used: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-pp">Price paid</Label>
                        <Input id="wd-pp" type="number" min={0} step="0.01" value={form["price_paid"] ?? "0"} onChange={(e) => setForm({ ...form, price_paid: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-pexp">Expiry</Label>
                        <Input id="wd-pexp" type="date" value={form["expires_at"] ?? ""} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-pstatus">Status</Label>
                        <Select value={form["status"] ?? "active"} onValueChange={(v) => setForm({ ...form, status: v })}>
                          <SelectTrigger id="wd-pstatus"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="refunded">Refunded</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                  {kind === "voucher" && (
                    <>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vtitle">Title</Label>
                        <Input id="wd-vtitle" value={form["title"] ?? ""} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vrew">Reward text</Label>
                        <Input id="wd-vrew" value={form["reward"] ?? ""} onChange={(e) => setForm({ ...form, reward: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vmu">Max uses</Label>
                        <Input id="wd-vmu" type="number" min={1} max={100} value={form["max_uses"] ?? "1"} onChange={(e) => setForm({ ...form, max_uses: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vuc">Used count</Label>
                        <Input id="wd-vuc" type="number" min={0} max={100} value={form["used_count"] ?? "0"} onChange={(e) => setForm({ ...form, used_count: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vexp">Expiry</Label>
                        <Input id="wd-vexp" type="date" value={form["expires_at"] ?? ""} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-vstatus">Status</Label>
                        <Select value={form["status"] ?? "active"} onValueChange={(v) => setForm({ ...form, status: v })}>
                          <SelectTrigger id="wd-vstatus"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="revoked">Cancelled</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                  {kind === "account" && (
                    <>
                      {r["card_type"] === "membership" ? (
                        <div className="grid gap-1">
                          <Label htmlFor="wd-tier">Tier</Label>
                          <Input id="wd-tier" value={form["tier"] ?? ""} onChange={(e) => setForm({ ...form, tier: e.target.value })} />
                        </div>
                      ) : (
                        <div className="grid gap-1">
                          <Label htmlFor="wd-bal">Balance / Points</Label>
                          <Input
                            id="wd-bal"
                            type="number"
                            min={0}
                            step="0.01"
                            disabled={r["card_type"] === "points" && !r["customer_id"]}
                            value={form["balance"] ?? "0"}
                            onChange={(e) => setForm({ ...form, balance: e.target.value })}
                          />
                          {r["card_type"] === "points" && !r["customer_id"] && (
                            <p className="text-xs text-muted-foreground">
                              Unlinked points cards cannot adjust balance.
                            </p>
                          )}
                        </div>
                      )}
                      <div className="grid gap-1">
                        <Label htmlFor="wd-aexp">Expiry</Label>
                        <Input id="wd-aexp" type="date" value={form["expires_at"] ?? ""} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="wd-astatus">Status</Label>
                        <Select value={form["status"] ?? "active"} onValueChange={(v) => setForm({ ...form, status: v })}>
                          <SelectTrigger id="wd-astatus"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="revoked">Cancelled</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                </div>
              )}

              {action === "delete" && (
                <p className="text-sm text-destructive">
                  This permanently deletes this {WALLET_KIND_LABEL[kind].toLowerCase()} and its history (a full JSON snapshot is saved in Audit Logs).
                </p>
              )}

              <div className="grid gap-1">
                <Label htmlFor="wd-reason">Reason (min 3 characters; kept in Audit Logs)</Label>
                <Textarea
                  id="wd-reason"
                  rows={2}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setAction(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={action === "delete" ? "destructive" : "default"}
                  disabled={act.isPending || reason.trim().length < 3}
                >
                  {act.isPending ? "Saving…" : action === "delete" ? "Confirm delete" : "Confirm"}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">View-only access for this wallet item.</p>
      )}

      {data.holderCards.length > 0 && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
          <h3 className="text-sm font-semibold">
            Other cards for this customer ({data.holderCards.length})
          </h3>
          <ul className="divide-y divide-border text-xs">
            {data.holderCards.map((hc) => (
              <li key={`${hc.kind}:${hc.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">{hc.label}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {hc.statusLabel}
                    </Badge>
                  </div>
                  <p className="truncate text-muted-foreground">
                    <span className="font-mono">{hc.code}</span> · {hc.balanceLabel}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-8 px-2 text-xs"
                    onClick={() => onSelectItem({ kind: hc.kind, id: hc.id })}
                  >
                    Open
                  </Button>
                  {hc.url && (
                    <a
                      href={hc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-primary hover:bg-muted"
                      aria-label={`Open public card ${hc.code}`}
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold">History</h3>
        <ul className="mt-2 divide-y divide-border text-sm">
          {data.events.map((e) => (
            <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
              <span className="min-w-0 truncate">
                {CARD_EVENT_LABEL[e.kind] ?? e.kind}
                {e.amount !== 0 && e.kind !== "enroll"
                  ? ` · ${e.amount > 0 ? `+${e.amount}` : `−${-e.amount}`}`
                  : ""}
                {e.note ? ` · ${e.note}` : ""}
              </span>
              <span className="text-xs text-muted-foreground">{when(e.created_at)}</span>
            </li>
          ))}
          {data.events.length === 0 && (
            <li className="py-2 text-muted-foreground">No history recorded yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
