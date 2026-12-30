import { useServerFn } from "@tanstack/react-start";
import { correctPoints } from "@/lib/loyalty-corrections.functions";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { correctionReasonProblem, correctionMessage } from "@/lib/loyalty-corrections";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Award,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  Gift,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { BusinessPromotionsPanel } from "./BusinessPromotionsPanel";
import { StampCards } from "@/components/loyalty/StampCards";
import { StampPassSuite } from "@/components/loyalty/StampPassSuite";
import { LoyaltyCounterTerminals } from "@/components/loyalty/LoyaltyCounterTerminals";
import { BusinessWalletPassesPanel } from "@/components/loyalty/BusinessWalletPassesPanel";
import { FootfallGrowthEngine } from "@/components/loyalty/FootfallGrowthEngine";
import { LoyaltyCardsHub } from "@/components/loyalty/CardWizard";
import { VisitPacks } from "@/components/loyalty/VisitPacks";
import { LoyaltyAccounts } from "@/components/loyalty/LoyaltyAccounts";
import { CustomerVouchers } from "@/components/loyalty/CustomerVouchers";
import { MediaUploader } from "@/components/media/MediaUploader";
import { ShareLink } from "@/components/operations/ShareLink";
import { has, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { readAllPages } from "@/lib/complete-read";
import { loyaltyAccess } from "@/lib/loyalty-access";
import { counterTerminalState } from "@/lib/loyalty-counter-qr";
import { listLoyaltyCounters } from "@/lib/loyalty-counter-qr.functions";
import { limitAwareMessage } from "@/lib/loyalty-stamps";
import { formatMoney } from "@/lib/crm-rules";
import { whatsappReminder } from "@/lib/operations";
import { tierFor } from "@/lib/ops-rules";
import { Textarea } from "@/components/ui/textarea";
import { IMAGE_URL_ERROR, isImageUrl } from "@/lib/digital-shop";

type Loyalty = {
  enabled: boolean;
  points_per_100: number;
  point_value: number;
  referral_points: number;
  tiers: { name: string; min: number }[];
};
const LDEFAULT: Loyalty = {
  enabled: false,
  points_per_100: 1,
  point_value: 1,
  referral_points: 100,
  tiers: [
    { name: "Silver", min: 0 },
    { name: "Gold", min: 500 },
    { name: "Platinum", min: 2000 },
  ],
};

export function LoyaltyScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const access = loyaltyAccess(perms);
  const write = access.manage;
  const currency = useCurrency(businessId);
  const listCountersFn = useServerFn(listLoyaltyCounters);
  const { data, error, refetch } = useQuery({
    queryKey: ["loyalty", businessId],
    queryFn: async () => {
      const [s, ptsRows, custRows, led] = await Promise.all([
        db.from("loyalty_settings").select("*").eq("business_id", businessId).maybeSingle(),
        readAllPages<Row>((from, to) =>
          db
            .from("customer_points")
            .select("*")
            .eq("business_id", businessId)
            .order("customer_id")
            .range(from, to),
        ),
        readAllPages<{ id: string; name: string; phone: string }>((from, to) =>
          db
            .from("customers")
            .select("id, name, phone")
            .eq("business_id", businessId)
            .order("name")
            .order("id")
            .range(from, to),
        ),
        db
          .from("loyalty_ledger")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(200),
      ]);
      for (const result of [s, led]) if (result.error) throw result.error;
      return {
        s: (s.data as Loyalty | null) ?? LDEFAULT,
        pts: ptsRows,
        cust: custRows,
        led: (led.data ?? []) as Row[],
      };
    },
  });
  const countersQ = useQuery({
    queryKey: ["loyalty-counter-terminals", businessId],
    enabled: access.read || access.manage,
    queryFn: () => listCountersFn({ data: { businessId } }),
  });
  const pendingRefQ = useQuery({
    queryKey: ["loyalty-pending-referrals", businessId],
    enabled: access.read || access.referrals || access.manage,
    queryFn: async () => {
      const [r1, r2] = await Promise.all([
        db
          .from("referrals")
          .select("id", { count: "exact", head: true })
          .eq("business_id", businessId)
          .eq("status", "pending"),
        db
          .from("loyalty_referrals")
          .select("id", { count: "exact", head: true })
          .eq("business_id", businessId)
          .eq("status", "pending"),
      ]);
      return {
        referrals: r1.error ? 0 : Number(r1.count ?? 0),
        stampReferrals: r2.error ? 0 : Number(r2.count ?? 0),
      };
    },
  });
  const [edit, setEdit] = useState<Loyalty | null>(null);
  const [saving, setSaving] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberTier, setMemberTier] = useState("all");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerKind, setLedgerKind] = useState<"all" | "earn" | "redeem">("all");
  useEffect(() => {
    setEdit(null);
  }, [businessId]);
  const [tab, setTab] = useState("overview");
  const [syncing, setSyncing] = useState(false);
  const { hash: routerHash } = useLocation();

  // Support deep links from CardWizard and navigation shortcuts (#stamp-cards, #visit-packs, etc.).
  useEffect(() => {
    const syncHash = () => {
      const h = (routerHash || (typeof window === "undefined" ? "" : window.location.hash)).replace(
        /^#/,
        "",
      );
      if (h === "stamp-cards") setTab("stamps");
      else if (h === "visit-packs" || h === "personal-vouchers" || h === "balance-cards")
        setTab("balances");
      else if (h === "points-programme") setTab("settings");
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [routerHash]);

  async function syncAll() {
    setSyncing(true);
    try {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["loyalty", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-counter-terminals", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamppass-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["footfall-engine", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamp-referrals", businessId] }),
        qc.invalidateQueries({ queryKey: ["card-holders", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-accounts", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-drafts", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-loyalty-limits", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-customer-picker", businessId] }),
        qc.invalidateQueries({ queryKey: ["visit-packs", businessId] }),
        qc.invalidateQueries({ queryKey: ["customer-vouchers", businessId] }),
        qc.invalidateQueries({ queryKey: ["biz-promotions", businessId] }),
        qc.invalidateQueries({ queryKey: ["business-wallet-passes", businessId] }),
        qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] }),
        qc.invalidateQueries({ queryKey: ["records", "referrals", businessId] }),
        qc.invalidateQueries({ queryKey: ["records", "vouchers", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-pending-referrals", businessId] }),
      ]);
      toast.success("All loyalty modules synced");
    } finally {
      setSyncing(false);
    }
  }

  if (error) {
    return (
      <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }
  if (!data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const rawS = edit ?? data.s;
  const s: Loyalty = {
    ...LDEFAULT,
    ...rawS,
    tiers: Array.isArray(rawS.tiers) ? rawS.tiers : LDEFAULT.tiers,
  };
  const custById = new Map(data.cust.map((c) => [c.id, c]));
  const balancesByCustomerId = new Map(
    data.pts.map((p) => [String(p["customer_id"]), Number(p["balance"] ?? 0)]),
  );
  const activeCounterCount = (countersQ.data?.terminals ?? []).filter(
    (t) => counterTerminalState(t) === "active",
  ).length;
  const pendingRefCount = pendingRefQ.data?.referrals ?? 0;
  const pendingStampRefCount = pendingRefQ.data?.stampReferrals ?? 0;
  const memberTerm = memberSearch.trim().toLowerCase();
  const sortedMembers = [...data.pts].sort((a, b) => Number(b["balance"]) - Number(a["balance"]));
  const filteredMembers = sortedMembers.filter((p) => {
    const cid = String(p["customer_id"]);
    const cust = custById.get(cid);
    const tier = tierFor(Number(p["lifetime"]), s.tiers);
    if (memberTier !== "all" && tier !== memberTier) return false;
    if (!memberTerm) return true;
    return [cust?.name ?? "", cust?.phone ?? "", tier].some((v) =>
      v.toLowerCase().includes(memberTerm),
    );
  });
  const shownMembers = filteredMembers.slice(0, 50);
  const ledgerTerm = ledgerSearch.trim().toLowerCase();
  const filteredLedger = data.led.filter((l) => {
    const ptsVal = Number(l["points"] ?? 0);
    if (ledgerKind === "earn" && ptsVal <= 0) return false;
    if (ledgerKind === "redeem" && ptsVal >= 0) return false;
    if (!ledgerTerm) return true;
    const cid = l["customer_id"] ? String(l["customer_id"]) : "";
    const cust = cid ? custById.get(cid) : undefined;
    return [
      cust?.name ?? (cid ? "Customer" : "Deleted customer"),
      cust?.phone ?? "",
      String(l["reason"] ?? ""),
      String(l["reference"] ?? ""),
    ].some((v) => v.toLowerCase().includes(ledgerTerm));
  });
  async function save() {
    if (!write || saving) return;
    setSaving(true);
    try {
      const cleaned = {
        ...s,
        points_per_100: Math.max(0, Number(s.points_per_100) || 0),
        point_value: Math.max(0, Number(s.point_value) || 0),
        referral_points: Math.max(0, Math.round(Number(s.referral_points) || 0)),
        tiers: s.tiers
          .filter((t) => t.name.trim())
          .map((t) => ({ name: t.name.trim(), min: Math.max(0, Math.round(Number(t.min) || 0)) }))
          .sort((a, b) => a.min - b.min),
      };
      const { error } = await db.from("loyalty_settings").upsert({
        business_id: businessId,
        ...cleaned,
      });
      if (error) toast.error(errorMessage(error));
      else {
        toast.success("Programme settings saved");
        setEdit(null);
        await qc.invalidateQueries({ queryKey: ["loyalty", businessId] });
      }
    } finally {
      setSaving(false);
    }
  }
  const canAdjustPoints = access.manage || access.correct || access.earn || access.redeem;
  const activeMembers = data.pts.filter((p) => Number(p["balance"]) > 0).length;
  const outstanding = data.pts.reduce((a, p) => a + Number(p["balance"]), 0);
  const accessList: { label: string; ok: boolean }[] = [
    { label: "View", ok: access.read },
    { label: "Enrol", ok: access.enrol },
    { label: "Earn", ok: access.earn },
    { label: "Redeem", ok: access.redeem },
    { label: "Sell", ok: access.sell },
    { label: "Correct", ok: access.correct },
    { label: "Referrals", ok: access.referrals },
    { label: "Manage", ok: access.manage },
  ];

  return (
    <div className="space-y-5">
      {/* Hero Header */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={s.enabled ? "default" : "outline"} className="gap-1">
              <Sparkles className="size-3" /> {s.enabled ? "Points Programme Live" : "Points Paused"}
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <ShieldCheck className="size-3" />{" "}
              {access.manage ? "Full Manager Access" : "Role-Scoped Access"}
            </Badge>
          </div>
          <Button type="button" size="sm" variant="outline" disabled={syncing} onClick={() => void syncAll()}>
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} /> Sync all
          </Button>
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <Gift className="size-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Loyalty &amp; Referrals
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Live counter QR, stamp cards, spin wheels, prepaid wallets, proximity campaigns,
                vouchers &amp; referrals — synced in one workspace.
              </p>
            </div>
          </div>
          {canAdjustPoints && (
            <Button type="button" variant="hero" size="sm" onClick={() => setAdjust(true)}>
              <Award className="size-4" /> Add / redeem points
            </Button>
          )}
        </div>
      </div>

      {/* Hero KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-border shadow-sm">
          <CardContent className="flex items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Points outstanding</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">{outstanding}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatMoney(outstanding * s.point_value, currency)} liability
              </p>
            </div>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <Award className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card className="border-border shadow-sm">
          <CardContent className="flex items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Active members</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">{activeMembers}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {data.cust.length} total customers
              </p>
            </div>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-success/25 bg-success/10 text-success">
              <Users className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card className="border-border shadow-sm">
          <CardContent className="flex items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Earn rate</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                {s.points_per_100} pts
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                per {formatMoney(100, currency)} spent
              </p>
            </div>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-info/25 bg-info/10 text-info">
              <TrendingUp className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card className="border-border shadow-sm">
          <CardContent className="flex items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Referral reward</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                {s.referral_points} pts
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Status: {s.enabled ? "Active" : "Paused"}
              </p>
            </div>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-warning/25 bg-warning/10 text-warning">
              <Gift className="size-4" />
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Tabbed Workspace */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <div className="relative">
          <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5 pr-8 md:flex-wrap md:pr-1.5">
            <TabsTrigger
              value="overview"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <LayoutGrid className="size-3.5" /> Overview &amp; Access
            </TabsTrigger>
            <TabsTrigger
              value="counter"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <QrCode className="size-3.5" /> Live Counter QR
              {activeCounterCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 px-1.5 text-[10px] tabular-nums"
                  aria-label={`${activeCounterCount} live QR counters`}
                >
                  {activeCounterCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="stamps"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Sparkles className="size-3.5" /> Stamp &amp; Pass Suite
              {pendingStampRefCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 px-1.5 text-[10px] tabular-nums"
                  aria-label={`${pendingStampRefCount} pending stamp referrals`}
                >
                  {pendingStampRefCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="balances"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Wallet className="size-3.5" /> Packs, Wallets &amp; Vouchers
            </TabsTrigger>
            <TabsTrigger
              value="proximity"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <MapPin className="size-3.5" /> Proximity &amp; Growth
            </TabsTrigger>
            <TabsTrigger
              value="wallets"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Wallet className="size-3.5" /> Wallet Passes
            </TabsTrigger>
            <TabsTrigger
              value="referrals"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Users className="size-3.5" /> Referrals &amp; Promos
              {pendingRefCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 px-1.5 text-[10px] tabular-nums"
                  aria-label={`${pendingRefCount} pending referrals`}
                >
                  {pendingRefCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="settings"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Settings2 className="size-3.5" /> Points &amp; Tiers
            </TabsTrigger>
          </TabsList>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-px right-px w-8 rounded-r-[11px] bg-gradient-to-l from-card to-transparent md:hidden"
          />
        </div>

        {/* OVERVIEW & ACCESS */}
        <TabsContent value="overview" className="mt-0 space-y-4">
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="size-4 text-primary" /> Your Loyalty &amp; Referrals
                permissions
              </CardTitle>
              <CardDescription className="text-xs">
                Server functions and database RLS enforce these exact staff role permissions.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {accessList.map((a) => (
                <Badge
                  key={a.label}
                  variant={a.ok ? "default" : "outline"}
                  className={a.ok ? "gap-1" : "gap-1 opacity-50"}
                >
                  {a.ok ? <Check className="size-3" aria-hidden="true" /> : <Minus className="size-3" aria-hidden="true" />}
                  {a.label}
                </Badge>
              ))}
            </CardContent>
          </Card>

          <LoyaltyCardsHub businessId={businessId} canWrite={write} onOpenTab={setTab} />

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard
              title="Top members"
              actions={
                canAdjustPoints ? (
                  <Button type="button" size="sm" variant="hero" onClick={() => setAdjust(true)}>
                    <Award /> Add / redeem points
                  </Button>
                ) : undefined
              }
            >
              {data.pts.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">No points yet.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <div className="relative min-w-44 flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input
                        aria-label="Search top members"
                        placeholder="Search member name or phone…"
                        className="h-8 pl-8 pr-7 text-xs"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                      />
                      {memberSearch && (
                        <button
                          type="button"
                          aria-label="Clear member search"
                          onClick={() => setMemberSearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    {s.tiers.length > 0 && (
                      <select
                        aria-label="Filter members by tier"
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        value={memberTier}
                        onChange={(e) => setMemberTier(e.target.value)}
                      >
                        <option value="all">All tiers</option>
                        {s.tiers
                          .filter((t) => t.name.trim())
                          .map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.name}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                  {(memberTerm || memberTier !== "all" || data.pts.length > 50) && (
                    <p className="text-[11px] text-muted-foreground">
                      Showing {shownMembers.length} of {filteredMembers.length} matching members
                      {filteredMembers.length !== data.pts.length ? ` (${data.pts.length} total)` : ""}
                    </p>
                  )}
                  {shownMembers.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                      <span>No members match your filter.</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-6 px-2 text-xs"
                        onClick={() => {
                          setMemberSearch("");
                          setMemberTier("all");
                        }}
                      >
                        Clear
                      </Button>
                    </div>
                  ) : (
                    <ul className="max-h-96 divide-y divide-border overflow-y-auto pr-1 text-sm">
                      {shownMembers.map((p) => {
                        const cid = String(p["customer_id"]);
                        const cust = custById.get(cid);
                        return (
                          <li key={cid} className="flex justify-between gap-2 py-2">
                            <span className="min-w-0 truncate">
                              {cust?.name ?? "Customer"}{" "}
                              <span className="text-xs text-muted-foreground">
                                {cust?.phone ? `· ${cust.phone} ` : ""}·{" "}
                                {tierFor(Number(p["lifetime"]), s.tiers)}
                              </span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {String(p["balance"])} pts
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Recent points history"
              description={
                data.led.length >= 200
                  ? "Showing latest 200 changes. History is immutable — add a correcting entry instead."
                  : "History is immutable — add a correcting entry instead."
              }
            >
              {data.led.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">No activity yet.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <div className="relative min-w-44 flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input
                        aria-label="Search points history"
                        placeholder="Search customer, reason or ref…"
                        className="h-8 pl-8 pr-7 text-xs"
                        value={ledgerSearch}
                        onChange={(e) => setLedgerSearch(e.target.value)}
                      />
                      {ledgerSearch && (
                        <button
                          type="button"
                          aria-label="Clear history search"
                          onClick={() => setLedgerSearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    <select
                      aria-label="Filter points direction"
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                      value={ledgerKind}
                      onChange={(e) => setLedgerKind(e.target.value as "all" | "earn" | "redeem")}
                    >
                      <option value="all">All entries</option>
                      <option value="earn">Earned / added (+)</option>
                      <option value="redeem">Redeemed / deducted (-)</option>
                    </select>
                  </div>
                  {(ledgerTerm || ledgerKind !== "all") && (
                    <p className="text-[11px] text-muted-foreground">
                      Showing {filteredLedger.length} of {data.led.length} entries
                    </p>
                  )}
                  {filteredLedger.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                      <span>No matching points entries.</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-6 px-2 text-xs"
                        onClick={() => {
                          setLedgerSearch("");
                          setLedgerKind("all");
                        }}
                      >
                        Clear
                      </Button>
                    </div>
                  ) : (
                    <ul className="max-h-96 divide-y divide-border overflow-y-auto pr-1 text-sm">
                      {filteredLedger.map((l) => {
                        const cid = l["customer_id"] ? String(l["customer_id"]) : "";
                        const custName = cid
                          ? (custById.get(cid)?.name ?? "Customer")
                          : "Deleted customer";
                        return (
                          <li key={l.id} className="flex justify-between gap-2 py-2">
                            <span className="min-w-0 truncate">
                              {new Date(String(l["created_at"])).toLocaleDateString()} · {custName} ·{" "}
                              {String(l["reason"])}
                              {l["reference"] ? ` · ${String(l["reference"])}` : ""}
                            </span>
                            <span
                              className={`shrink-0 font-semibold tabular-nums ${Number(l["points"]) < 0 ? "text-destructive" : "text-success"}`}
                            >
                              {Number(l["points"]) > 0 ? "+" : ""}
                              {String(l["points"])}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </SectionCard>
          </div>
        </TabsContent>

        {/* LIVE COUNTER QR */}
        <TabsContent value="counter" className="mt-0">
          <LoyaltyCounterTerminals businessId={businessId} canWrite={write} />
        </TabsContent>

        {/* STAMP & PASS SUITE */}
        <TabsContent value="stamps" className="mt-0 space-y-4">
          <div id="stamp-cards" className="scroll-mt-20">
            <StampCards businessId={businessId} canWrite={write} access={access} />
          </div>
          <StampPassSuite businessId={businessId} canWrite={write} />
        </TabsContent>

        {/* PACKS, WALLETS & VOUCHERS */}
        <TabsContent value="balances" className="mt-0 space-y-4">
          <div id="balance-cards" className="scroll-mt-20">
            <LoyaltyAccounts businessId={businessId} access={access} currency={currency} />
          </div>
          <div id="visit-packs" className="scroll-mt-20">
            <VisitPacks
              businessId={businessId}
              canWrite={write}
              access={access}
              currency={currency}
            />
          </div>
          <div id="personal-vouchers" className="scroll-mt-20">
            <CustomerVouchers
              businessId={businessId}
              canWrite={write}
              canRedeemAtCounter={access.redeem}
              canCorrect={access.correct}
              currency={currency}
            />
          </div>
          <RecordTable
            businessId={businessId}
            table="vouchers"
            title="Vouchers & coupons"
            canWrite={write}
            order={{ column: "created_at" }}
            currency={currency}
            onChanged={() => {
              void qc.invalidateQueries({ queryKey: ["customer-vouchers", businessId] });
              void qc.invalidateQueries({ queryKey: ["loyalty", businessId] });
            }}
            fields={[
              { key: "code", label: "Code", required: true, list: true, max: 30 },
              { key: "description", label: "Description", list: true },
              {
                key: "discount_type",
                label: "Type",
                type: "select",
                options: opts([
                  ["percent", "Percent off"],
                  ["amount", "Amount off"],
                ]),
                required: true,
                default: "percent",
                list: true,
              },
              { key: "value", label: "Value", type: "number", required: true, list: true },
              { key: "min_order", label: "Minimum order", type: "money", default: 0 },
              { key: "valid_from", label: "Valid from", type: "date" },
              { key: "valid_until", label: "Valid until", type: "date", list: true },
              { key: "max_uses", label: "Max uses (blank = unlimited)", type: "number" },
              { key: "used_count", label: "Used", list: true, form: false },
              { key: "active", label: "Active", type: "bool", default: true, list: true },
            ]}
            transform={(v) => {
              const code = String(v["code"]).toUpperCase().replace(/\s+/g, "");
              if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return "Code: 3–30 letters/numbers";
              if (v["discount_type"] === "percent" && Number(v["value"]) > 100)
                return "Percent can't be over 100";
              return { ...v, code };
            }}
          />
        </TabsContent>

        {/* PROXIMITY & GROWTH */}
        <TabsContent value="proximity" className="mt-0">
          <FootfallGrowthEngine businessId={businessId} canWrite={write} />
        </TabsContent>

        {/* BUSINESS WALLET PASSES */}
        <TabsContent value="wallets" className="mt-0">
          <BusinessWalletPassesPanel businessId={businessId} canManage={write} />
        </TabsContent>

        {/* REFERRALS & PROMOS */}
        <TabsContent value="referrals" className="mt-0 space-y-4">
          <RecordTable
            businessId={businessId}
            table="referrals"
            title="Referrals"
            description="Mark a referral as rewarded to give the referrer their points."
            canWrite={access.referrals}
            order={{ column: "created_at" }}
            onChanged={() => {
              void qc.invalidateQueries({ queryKey: ["loyalty", businessId] });
              void qc.invalidateQueries({ queryKey: ["loyalty-accounts", businessId] });
              void qc.invalidateQueries({ queryKey: ["stamp-referrals", businessId] });
              void qc.invalidateQueries({ queryKey: ["loyalty-pending-referrals", businessId] });
            }}
            fields={[
              {
                key: "referrer_customer_id",
                label: "Referred by",
                type: "ref",
                ref: { table: "customers", label: "name" },
                required: true,
                list: true,
              },
              { key: "referred_name", label: "New person", required: true, list: true },
              { key: "referred_phone", label: "Their phone", type: "phone", list: true },
              {
                key: "converted_customer_id",
                label: "Became customer",
                type: "ref",
                ref: { table: "customers", label: "name" },
              },
              {
                key: "status",
                label: "Status",
                type: "select",
                options: opts([
                  ["pending", "Pending"],
                  ["converted", "Converted"],
                  ["rewarded", "Rewarded"],
                  ["cancelled", "Cancelled"],
                ]),
                required: true,
                default: "pending",
                list: true,
              },
              {
                key: "reward_points",
                label: "Reward points (0 = programme default)",
                type: "number",
                default: 0,
              },
            ]}
          />
          <BusinessPromotionsPanel businessId={businessId} />
        </TabsContent>

        {/* POINTS & TIERS SETTINGS */}
        <TabsContent value="settings" className="mt-0">
          <div id="points-programme" className="scroll-mt-20">
            <SectionCard
              title="Loyalty programme"
              description="Customers earn points automatically when an invoice linked to them is fully paid. Points never go below zero."
            >
              <div className="grid gap-3">
                <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
                  Programme is on
                  <Switch
                    disabled={!write}
                    checked={s.enabled}
                    onCheckedChange={(c) => setEdit({ ...s, enabled: c })}
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="ly-earn">Points per {formatMoney(100, currency)} spent</Label>
                    <Input
                      id="ly-earn"
                      disabled={!write}
                      inputMode="decimal"
                      value={s.points_per_100}
                      onChange={(e) =>
                        setEdit({ ...s, points_per_100: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ly-val">Value of 1 point</Label>
                    <Input
                      id="ly-val"
                      disabled={!write}
                      inputMode="decimal"
                      value={s.point_value}
                      onChange={(e) => setEdit({ ...s, point_value: Number(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ly-ref">Points per successful referral</Label>
                    <Input
                      id="ly-ref"
                      disabled={!write}
                      inputMode="numeric"
                      value={s.referral_points}
                      onChange={(e) =>
                        setEdit({ ...s, referral_points: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                </div>
                <p className="text-sm font-medium">Tiers (by lifetime points)</p>
                {s.tiers.map((t, i) => (
                  <div key={i} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-[1fr_120px_40px]">
                    <Input
                      aria-label="Tier name"
                      disabled={!write}
                      value={t.name}
                      onChange={(e) =>
                        setEdit({
                          ...s,
                          tiers: s.tiers.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        })
                      }
                    />
                    <Input
                      aria-label="From points"
                      disabled={!write}
                      inputMode="numeric"
                      value={t.min}
                      onChange={(e) =>
                        setEdit({
                          ...s,
                          tiers: s.tiers.map((x, j) =>
                            j === i ? { ...x, min: Number(e.target.value) || 0 } : x,
                          ),
                        })
                      }
                    />
                    {write && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Remove tier"
                        onClick={() => setEdit({ ...s, tiers: s.tiers.filter((_, j) => j !== i) })}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
                {write && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="glass"
                      onClick={() => setEdit({ ...s, tiers: [...s.tiers, { name: "", min: 0 }] })}
                    >
                      <Plus /> Add tier
                    </Button>
                    <Button type="button" size="sm" variant="hero" disabled={saving} onClick={save}>
                      {saving && <Loader2 className="animate-spin" />} Save programme
                    </Button>
                  </div>
                )}
              </div>
            </SectionCard>
          </div>
        </TabsContent>
      </Tabs>

      {adjust && (
        <AdjustDialog
          businessId={businessId}
          customers={data.cust}
          balances={balancesByCustomerId}
          onClose={() => setAdjust(false)}
          onSaved={() => void syncAll()}
        />
      )}
    </div>
  );
}

function AdjustDialog({
  businessId,
  customers,
  balances,
  onClose,
  onSaved,
}: {
  businessId: string;
  customers: { id: string; name: string; phone: string }[];
  balances?: Map<string, number>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({ customer: "", kind: "adjust", points: "", note: "" });
  const [custSearch, setCustSearch] = useState("");
  const correct = useServerFn(correctPoints);
  const [requestId] = useState(() => crypto.randomUUID());

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
    );
  }, [customers, custSearch]);
  const selectedCustomer = useMemo(
    () => (f.customer ? customers.find((c) => c.id === f.customer) ?? null : null),
    [customers, f.customer],
  );
  const visibleCustomers = filteredCustomers.slice(0, 40);

  const mutation = useMutation({
    mutationFn: () =>
      correct({
        data: {
          businessId,
          customerId: f.customer,
          points: f.kind === "redeem" ? -Math.abs(Number(f.points)) : Number(f.points),
          reason: f.note,
          requestId,
        },
      }),
    onSuccess: () => {
      toast.success("Points updated; correction history kept");
      onSaved();
      onClose();
    },
    onError: (e) => toast.error(correctionMessage(e)),
  });
  const busy = mutation.isPending;
  function save() {
    const ptsNum = Number(f.points);
    if (!f.customer || !Number.isInteger(ptsNum) || !ptsNum) {
      toast.error("Pick a customer and whole points");
      return;
    }
    if (f.kind === "signup" && ptsNum <= 0) {
      toast.error("Sign-up bonus must be positive points");
      return;
    }
    const problem = correctionReasonProblem(f.note);
    if (problem) {
      toast.error(problem);
      return;
    }
    mutation.mutate();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add or redeem points</DialogTitle>
          <DialogDescription>Redeeming more than the balance is refused.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="la-c-search">Customer</Label>
            {selectedCustomer ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{selectedCustomer.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {selectedCustomer.phone || "No phone"}
                    {balances ? ` · ${balances.get(selectedCustomer.id) ?? 0} pts` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-7 px-2 text-xs"
                  onClick={() => setF({ ...f, customer: "" })}
                >
                  Change
                </Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    id="la-c-search"
                    aria-label="Search customer"
                    placeholder={`Search ${customers.length} customer${customers.length === 1 ? "" : "s"} by name or phone…`}
                    className="pl-8 pr-8"
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                  />
                  {custSearch && (
                    <button
                      type="button"
                      aria-label="Clear customer search"
                      onClick={() => setCustSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                <div
                  role="listbox"
                  aria-label="Matching customers"
                  className="max-h-44 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card"
                >
                  {visibleCustomers.length === 0 ? (
                    <p className="p-3 text-center text-xs text-muted-foreground">
                      No customers match &ldquo;{custSearch}&rdquo;.
                    </p>
                  ) : (
                    visibleCustomers.map((c) => {
                      const pts = balances?.get(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          role="option"
                          aria-selected={f.customer === c.id}
                          onClick={() => setF({ ...f, customer: c.id })}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-accent"
                        >
                          <span className="min-w-0 truncate">
                            <span className="font-medium text-foreground">{c.name}</span>
                            {c.phone ? (
                              <span className="text-muted-foreground"> · {c.phone}</span>
                            ) : null}
                          </span>
                          {pts !== undefined && (
                            <span className="shrink-0 text-muted-foreground tabular-nums">
                              {pts} pts
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
                {filteredCustomers.length > 40 && (
                  <p className="text-[11px] text-muted-foreground">
                    Showing first 40 of {filteredCustomers.length} matches — type a name or phone
                    to narrow.
                  </p>
                )}
              </>
            )}
          </div>
          <SimpleSelect
            id="la-k"
            label="Type"
            value={f.kind}
            onChange={(v) => setF({ ...f, kind: v })}
            options={opts([
              ["adjust", "Add / correct (+ or −)"],
              ["redeem", "Redeem"],
              ["signup", "Sign-up bonus"],
            ])}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="la-p">Points</Label>
            <Input
              id="la-p"
              inputMode="numeric"
              value={f.points}
              onChange={(e) => setF({ ...f, points: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="la-n">Correction reason (required)</Label>
            <Input
              id="la-n"
              maxLength={300}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="hero" disabled={busy} onClick={save}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Shop = {
  enabled: boolean;
  accept_cod: boolean;
  allow_pickup: boolean;
  min_order: number;
  delivery_note: string;
  shop_name: string;
  description: string;
  cover_url: string;
  whatsapp_enquiry: boolean;
  allow_orders: boolean;
  seo_title: string;
  seo_description: string;
};
const SHOP_DEFAULTS: Shop = {
  enabled: false,
  accept_cod: true,
  allow_pickup: true,
  min_order: 0,
  delivery_note: "",
  shop_name: "",
  description: "",
  cover_url: "",
  whatsapp_enquiry: true,
  allow_orders: true,
  seo_title: "",
  seo_description: "",
};
const ORDER_STATUS = opts([
  ["new", "New"],
  ["confirmed", "Confirmed"],
  ["packed", "Packed"],
  ["shipped", "Out for delivery"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
]);

const NEXT_FULFILMENT_STEP: Record<string, { next: string; label: string }> = {
  new: { next: "confirmed", label: "Confirm" },
  confirmed: { next: "packed", label: "Pack" },
  packed: { next: "shipped", label: "Ship" },
  shipped: { next: "delivered", label: "Deliver" },
};
const ORDER_STATUS_LABEL: Record<string, string> = {
  new: "New",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function ShopScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const currency = useCurrency(businessId);
  const write = has(perms, "shop.manage");
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["shop-settings", businessId],
    queryFn: async () => {
      const { data: row, error: e } = await db.from("shop_settings").select("*").eq("business_id", businessId).maybeSingle();
      if (e) throw e;
      return (row as Shop | null) ?? SHOP_DEFAULTS;
    },
  });
  const { data: visibleProducts = 0, isError: visibleProductsError } = useQuery({
    queryKey: ["shop-visible-products-count", businessId],
    queryFn: async () => {
      const { count, error: cErr } = await db
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId)
        .eq("active", true)
        .eq("show_in_shop", true);
      if (cErr) throw cErr;
      return count ?? 0;
    },
  });
  const [edit, setEdit] = useState<Shop | null>(null);
  const [saving, setSaving] = useState(false);
  const [progressingOrderId, setProgressingOrderId] = useState<string | null>(null);
  useEffect(() => {
    setEdit(null);
  }, [businessId]);
  const s = edit ?? data;
  async function save() {
    if (!s || saving) return;
    if (s.cover_url.trim() && !isImageUrl(s.cover_url)) {
      toast.error(IMAGE_URL_ERROR);
      return;
    }
    setSaving(true);
    try {
      const { error } = await db.from("shop_settings").upsert({ business_id: businessId, ...s });
      if (error) toast.error(errorMessage(error));
      else {
        toast.success("Saved");
        setEdit(null);
        await qc.invalidateQueries({ queryKey: ["shop-settings", businessId] });
      }
    } finally {
      setSaving(false);
    }
  }
  async function advanceOrder(row: Row, nextStatus: string, label: string, reload: () => void) {
    if (!write || progressingOrderId) return;
    setProgressingOrderId(row.id);
    try {
      const { error: updErr } = await db
        .from("shop_orders")
        .update({ status: nextStatus })
        .eq("id", row.id)
        .eq("business_id", businessId);
      if (updErr) {
        toast.error(errorMessage(updErr));
        return;
      }
      toast.success(`Order #${String(row["number"] ?? "")} updated: ${label}`);
      emitLiveSync({ businessId, domains: ["ops", "calendar"] });
      reload();
    } finally {
      setProgressingOrderId(null);
    }
  }

  const readiness = s
    ? [
        {
          label: "Shop open",
          ok: s.enabled,
          hint: s.enabled ? "Visible to customers" : "Switch on Shop is open",
        },
        {
          label: ">=1 visible product",
          ok: !visibleProductsError && visibleProducts >= 1,
          hint: visibleProductsError
            ? "Could not check products"
            : visibleProducts >= 1
              ? `${visibleProducts} listed`
              : "Enable Show in online shop on a product",
        },
        {
          label: "Cover image",
          ok: Boolean(s.cover_url.trim()),
          hint: s.cover_url.trim() ? "Banner configured" : "Upload or paste banner URL",
        },
        {
          label: "Delivery/pickup configured",
          ok: s.accept_cod || s.allow_pickup,
          hint:
            s.accept_cod || s.allow_pickup
              ? [s.accept_cod ? "Delivery" : "", s.allow_pickup ? "Pickup" : ""]
                  .filter(Boolean)
                  .join(" & ")
              : "Enable Delivery or Pickup",
        },
      ]
    : [];
  const readyCount = readiness.filter((item) => item.ok).length;

  return (
    <div className="grid gap-4">
      {error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
          <span>{errorMessage(error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      {isLoading && !s && <div className="glass h-48 animate-pulse rounded-2xl" />}
      {s && (
        <SectionCard
          title="Digital Shop"
          description="Products, services and digital products marked “Show in online shop” appear here. Orders take stock when confirmed and put it back if cancelled. Payment is cash on delivery or at pickup. Upload images directly or paste public https:// links."
          actions={
            <Button asChild size="sm" variant="glass">
              <a href={`/shop/${businessId}`} target="_blank" rel="noreferrer">
                <ExternalLink /> Open shop
              </a>
            </Button>
          }
        >
          <div className="mb-4 space-y-3">
            <ShareLink
              path={`/shop/${businessId}`}
              label="Online shop link & QR"
              fileName={`shop-${businessId}-qr`}
            />

            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">Storefront readiness</span>
                <Badge variant={readyCount === readiness.length ? "success" : "secondary"} className="text-[11px]">
                  {readyCount}/{readiness.length} ready
                </Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {readiness.map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                      item.ok ? "border-success/30 bg-success-container/40" : "border-border bg-card"
                    }`}
                  >
                    {item.ok ? (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                    ) : (
                      <Circle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{item.label}</p>
                      <p className="text-[11px] text-muted-foreground">{item.hint}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {!perms.all && (
              <div className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning-container/60 px-3 py-2 text-xs text-foreground">
                <Lock className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                <span>
                  Storefront settings are locked — only the business owner or a full-access manager can edit shop configuration.
                  {write ? " You can still share the shop QR link and progress orders below." : ""}
                </span>
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
              Shop is open
              <Switch
                className="shrink-0"
                disabled={!perms.all}
                checked={s.enabled}
                onCheckedChange={(c) => setEdit({ ...s, enabled: c })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
              Delivery (cash)
              <Switch
                className="shrink-0"
                disabled={!perms.all}
                checked={s.accept_cod}
                onCheckedChange={(c) => setEdit({ ...s, accept_cod: c })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
              Pickup
              <Switch
                className="shrink-0"
                disabled={!perms.all}
                checked={s.allow_pickup}
                onCheckedChange={(c) => setEdit({ ...s, allow_pickup: c })}
              />
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-min">Minimum order</Label>
              <Input
                id="sh-min"
                disabled={!perms.all}
                inputMode="decimal"
                value={s.min_order}
                onChange={(e) => setEdit({ ...s, min_order: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sh-note">Delivery note</Label>
              <Input
                id="sh-note"
                disabled={!perms.all}
                maxLength={500}
                value={s.delivery_note}
                onChange={(e) => setEdit({ ...s, delivery_note: e.target.value })}
              />
            </div>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Take orders (cart)
              <Switch
                disabled={!perms.all}
                checked={s.allow_orders}
                onCheckedChange={(c) => setEdit({ ...s, allow_orders: c })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              WhatsApp enquiries
              <Switch
                disabled={!perms.all}
                checked={s.whatsapp_enquiry}
                onCheckedChange={(c) => setEdit({ ...s, whatsapp_enquiry: c })}
              />
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-name">Shop name (optional)</Label>
              <Input
                id="sh-name"
                disabled={!perms.all}
                maxLength={120}
                placeholder="Uses your business name"
                value={s.shop_name}
                onChange={(e) => setEdit({ ...s, shop_name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-3">
              <Label htmlFor="sh-desc">Shop description</Label>
              <Textarea
                id="sh-desc"
                disabled={!perms.all}
                maxLength={2000}
                rows={2}
                value={s.description}
                onChange={(e) => setEdit({ ...s, description: e.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:col-span-3">
              <Label htmlFor="sh-cover">Online store cover banner</Label>
              <MediaUploader
                businessId={businessId}
                category="branding"
                label="Upload store cover banner"
                urlInputId="sh-cover"
                urlPlaceholder="Or paste https://example.com/images/cover.jpg"
                value={s.cover_url || ""}
                disabled={!perms.all}
                onUploaded={(a) => setEdit({ ...s, cover_url: a.url })}
                onClear={() => setEdit({ ...s, cover_url: "" })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-seo-t">Search title</Label>
              <Input
                id="sh-seo-t"
                disabled={!perms.all}
                maxLength={120}
                value={s.seo_title}
                onChange={(e) => setEdit({ ...s, seo_title: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sh-seo-d">Search description</Label>
              <Input
                id="sh-seo-d"
                disabled={!perms.all}
                maxLength={300}
                value={s.seo_description}
                onChange={(e) => setEdit({ ...s, seo_description: e.target.value })}
              />
            </div>
            {!s.allow_orders && (
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Ordering is off: customers see your catalogue and can only send enquiries.
              </p>
            )}
          </div>
          {perms.all && (
            <Button type="button" size="sm" variant="hero" className="mt-3" disabled={saving} onClick={save}>
              {saving && <Loader2 className="animate-spin" />} Save shop settings
            </Button>
          )}
        </SectionCard>
      )}
      <RecordTable
        businessId={businessId}
        table="shop_orders"
        title="Orders"
        currency={currency}
        canWrite={write}
        canDelete={false}
        order={{ column: "created_at" }}
        search={["number", "customer_name", "phone"]}
        filters={[{ key: "status", label: "Status", options: ORDER_STATUS }]}
        rowActions={(r, reload) => {
          const status = String(r["status"] ?? "");
          const step = NEXT_FULFILMENT_STEP[status];
          const statusLabel = ORDER_STATUS_LABEL[status] ?? status;
          const shopTitle = s?.shop_name?.trim() || "our shop";
          const waMsg = `Hello ${String(r["customer_name"] ?? "Customer")}, update on your order #${String(r["number"] ?? "")} from ${shopTitle}: status is now "${statusLabel}". Total: ${formatMoney(Number(r["total"] ?? 0), currency)}.`;
          const waUrl = whatsappReminder(String(r["phone"] ?? ""), waMsg);
          return (
            <span className="inline-flex flex-wrap items-center gap-1">
              {write && step && (
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  className="min-h-7 px-2 text-xs"
                  disabled={progressingOrderId === r.id}
                  onClick={() => void advanceOrder(r, step.next, step.label, reload)}
                >
                  {progressingOrderId === r.id && <Loader2 className="size-3 animate-spin" />}
                  {step.label}
                </Button>
              )}
              {status !== "cancelled" && (
                <CopyOrderReviewLinkButton
                  businessId={businessId}
                  orderId={r.id}
                  source="shop_orders"
                  orderLabel={String(r["number"] ?? "")}
                />
              )}
              {waUrl ? (
                <Button type="button" size="sm" variant="ghost" className="min-h-7 px-2 text-xs" asChild>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Send WhatsApp update to ${String(r["customer_name"] ?? "customer")}`}
                  >
                    <MessageCircle className="size-3.5 text-success" /> WhatsApp
                  </a>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-7 px-2 text-xs"
                  disabled
                  title="Customer phone required for WhatsApp update"
                >
                  <MessageCircle className="size-3.5" /> WhatsApp
                </Button>
              )}
            </span>
          );
        }}
        stats={(rows) => [
          { label: "New", value: rows.filter((r) => r["status"] === "new").length },
          {
            label: "To deliver",
            value: rows.filter((r) =>
              ["confirmed", "packed", "shipped"].includes(String(r["status"])),
            ).length,
          },
          {
            label: "Sales (delivered)",
            value: formatMoney(
              rows
                .filter((r) => r["status"] === "delivered")
                .reduce((a, r) => a + Number(r["total"]), 0),
              currency,
            ),
          },
        ]}
        fields={[
          { key: "number", label: "No.", list: true, form: false },
          { key: "created_at", label: "Placed", type: "datetime", list: true, form: false },
          { key: "customer_name", label: "Customer", required: true, list: true },
          { key: "phone", label: "Phone", type: "phone", list: true },
          {
            key: "items",
            label: "Items",
            list: true,
            form: false,
            render: (r) =>
              ((r["items"] as { name: string; qty: number }[]) ?? [])
                .map((i) => `${i.qty}× ${i.name}`)
                .join(", "),
          },
          { key: "total", label: "Total", type: "money", list: true, form: false },
          { key: "fulfilment", label: "Delivery", list: true, form: false },
          { key: "address", label: "Address", type: "textarea" },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: ORDER_STATUS,
            required: true,
            list: true,
          },
          {
            key: "payment_status",
            label: "Payment",
            type: "select",
            options: opts([
              ["unpaid", "Unpaid"],
              ["paid", "Paid"],
              ["refunded", "Refunded"],
            ]),
            required: true,
            list: true,
          },
          {
            key: "customer_id",
            label: "Linked customer",
            type: "ref",
            ref: { table: "customers", label: "name" },
          },
          { key: "notes", label: "Notes", type: "textarea" },
        ]}
      />
    </div>
  );
}
