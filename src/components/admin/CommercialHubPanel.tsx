import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Gift, Megaphone, Percent, Plus, Share2, Sparkles, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
  assignMarketingPlan,
  createVouchers,
  deleteCustomDeal,
  deleteMarketingPlan,
  deletePlatformDiscount,
  deletePlatformVoucher,
  listCommercialHub,
  redeemVoucherAdmin,
  removeMarketingAssignment,
  saveCustomDeal,
  saveMarketingPlan,
  savePlatformDiscount,
  setCustomDealStatus,
  setMarketingAssignmentStatus,
  setMarketingPlanStatus,
  setPlatformVoucherStatus,
  toggleDiscountStatus,
  updatePlatformVoucher,
} from "@/lib/commercial.functions";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { MARKETING_LIMITS } from "@/lib/marketing-limits";
import { ShareOfferDialog } from "@/components/admin/ShareOfferDialog";
import type { OfferShareDetails } from "@/lib/offer-share";

/** Centralized Master Admin panel for Vouchers, Unified Stacking Discounts, Marketing Plans, Custom Deals, and Plan Price History. */
export function CommercialHubPanel({ section }: { section?: "vouchers" | "discounts" | "marketing" | "deals" } = {}) {
  const qc = useQueryClient();
  const fetchHub = useServerFn(listCommercialHub);
  const runCreateVouchers = useServerFn(createVouchers);
  const runUpdateVoucher = useServerFn(updatePlatformVoucher);
  const runSetVoucherStatus = useServerFn(setPlatformVoucherStatus);
  const runDeleteVoucher = useServerFn(deletePlatformVoucher);
  const runRedeemVoucher = useServerFn(redeemVoucherAdmin);
  const runSaveDiscount = useServerFn(savePlatformDiscount);
  const runToggleDiscount = useServerFn(toggleDiscountStatus);
  const runDeleteDiscount = useServerFn(deletePlatformDiscount);
  const runSaveMarketingPlan = useServerFn(saveMarketingPlan);
  const runSetMpStatus = useServerFn(setMarketingPlanStatus);
  const runDeleteMp = useServerFn(deleteMarketingPlan);
  const runAssignMarketingPlan = useServerFn(assignMarketingPlan);
  const runSetMpAssignStatus = useServerFn(setMarketingAssignmentStatus);
  const runRemoveMpAssign = useServerFn(removeMarketingAssignment);
  const runSaveDeal = useServerFn(saveCustomDeal);
  const runSetDealStatus = useServerFn(setCustomDealStatus);
  const runDeleteDeal = useServerFn(deleteCustomDeal);

  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["commercial-hub"], queryFn: () => fetchHub() });

  const [vEditId, setVEditId] = useState<string | null>(null);
  const [vDiscountType, setVDiscountType] = useState<"fixed" | "percent">("fixed");
  const [vKind, setVKind] = useState<"gift" | "compensation" | "partner" | "promotional">("gift");
  const [vName, setVName] = useState("");
  const [vPrefix, setVPrefix] = useState("GIFT");
  const [vCustomCode, setVCustomCode] = useState("");
  const [vRupees, setVRupees] = useState("500");
  const [vPercent, setVPercent] = useState("10");
  const [vCount, setVCount] = useState("1");
  const [vBiz, setVBiz] = useState("");
  const [vMaxUses, setVMaxUses] = useState("1");
  const [vExpiresAt, setVExpiresAt] = useState("");
  const [shareOffer, setShareOffer] = useState<OfferShareDetails | null>(null);
  const [rvCode, setRvCode] = useState("");
  const [rvOrder, setRvOrder] = useState("");
  const [rvBiz, setRvBiz] = useState("");
  const [rvRef, setRvRef] = useState("");

  const [dEditId, setDEditId] = useState<string | null>(null);
  const [dType, setDType] = useState<"percent" | "fixed">("percent");
  const [dName, setDName] = useState("");
  const [dCategory, setDCategory] = useState<"seasonal" | "festival" | "early_bird" | "new_user" | "agency" | "enterprise" | "renewal" | "loyalty">("new_user");
  const [dValue, setDValue] = useState("15");
  const [dMaxRupees, setDMaxRupees] = useState("");
  const [dMinOrder, setDMinOrder] = useState("0");
  const [dPlans, setDPlans] = useState("");
  const [dPriority, setDPriority] = useState("10");
  const [dValidUntil, setDValidUntil] = useState("");
  const [dStackable, setDStackable] = useState(false);
  const [dAuto, setDAuto] = useState(true);

  const [mpId, setMpId] = useState("");
  const [mpName, setMpName] = useState("");
  const [mpTier, setMpTier] = useState<"starter" | "growth" | "professional" | "premium" | "enterprise" | "custom">("growth");
  const [mpPrice, setMpPrice] = useState("2999");
  const [mpLimits, setMpLimits] = useState({ voucher: "", coupon: "", campaign: "", qr: "", reach: "" });
  const [assignBiz, setAssignBiz] = useState("");
  const [assignPlanId, setAssignPlanId] = useState("");

  const [dealEditId, setDealEditId] = useState<string | null>(null);
  const [dealBiz, setDealBiz] = useState("");
  const [dealTitle, setDealTitle] = useState("");
  const [dealPrice, setDealPrice] = useState("9999");
  const [dealCycle, setDealCycle] = useState<"monthly" | "quarterly" | "half_yearly" | "annual" | "lifetime">("annual");

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["growth-admin"] });
    void qc.invalidateQueries({ queryKey: ["plan-prices"] });
    void qc.invalidateQueries({ queryKey: ["my-growth"] });
    return qc.invalidateQueries({ queryKey: ["commercial-hub"] });
  };

  const resetVoucherForm = () => { setVEditId(null); setVDiscountType("fixed"); setVKind("gift"); setVName(""); setVPrefix("GIFT"); setVCustomCode(""); setVRupees("500"); setVPercent("10"); setVCount("1"); setVBiz(""); setVMaxUses("1"); setVExpiresAt(""); };

  const createVoucherMut = useMutation({
    mutationFn: () => {
      const trimmedBiz = vBiz.trim();
      if (trimmedBiz && !BUSINESS_ID_RE.test(trimmedBiz)) {
        return Promise.reject(new Error("Target business ID must be a valid business ID (or leave blank for any business)."));
      }
      const expiresIso = vExpiresAt ? `${vExpiresAt}T23:59:59+05:30` : null;
      if (vEditId) {
        return runUpdateVoucher({
          data: {
            id: vEditId,
            name: vName.trim(),
            voucherKind: vKind,
            discountType: vDiscountType,
            valueRupees: vDiscountType === "fixed" ? Number(vRupees) || 0 : 0,
            percentValue: vDiscountType === "percent" ? Number(vPercent) || 0 : null,
            maxUses: Math.max(1, Math.floor(Number(vMaxUses) || 1)),
            targetBusinessId: trimmedBiz || null,
            expiresAt: expiresIso,
          },
        }).then(() => ({ created: [] as { id: string; code: string }[], updated: true, expiresIso }));
      }
      const qty = Math.max(1, Math.min(50, Number(vCount) || 1));
      return runCreateVouchers({
        data: {
          prefix: vPrefix.trim() || "GIFT",
          ...(qty === 1 && vCustomCode.trim() ? { customCode: vCustomCode.trim() } : {}),
          name: vName.trim(),
          voucherKind: vKind,
          discountType: vDiscountType,
          valueRupees: vDiscountType === "fixed" ? Number(vRupees) || 0 : 0,
          percentValue: vDiscountType === "percent" ? Number(vPercent) || 0 : null,
          maxUses: Math.max(1, Math.floor(Number(vMaxUses) || 1)),
          count: qty,
          targetBusinessId: trimmedBiz || null,
          expiresAt: expiresIso,
        },
      }).then((r) => ({ ...r, updated: false, expiresIso }));
    },
    onSuccess: (r) => {
      toast.success(r.updated ? "Voucher updated" : `Generated ${r.created.length} ${vKind === "gift" ? "gift card(s)" : "voucher(s)"}`);
      if (!r.updated && r.created.length === 1 && r.created[0]) {
        const valLabel = vDiscountType === "percent" ? `${Number(vPercent) || 0}% off` : `${formatInr(Math.round((Number(vRupees) || 0) * 100))} off`;
        setShareOffer({
          code: r.created[0].code,
          title: vName.trim(),
          valueLabel: valLabel,
          kind: vKind === "gift" ? "gift" : "voucher",
          expiresAt: r.expiresIso,
        });
      }
      resetVoucherForm();
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const voucherStatusMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "paused" | "expired" | "archived" }) => runSetVoucherStatus({ data: p }),
    onSuccess: () => { toast.success("Voucher status updated"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const deleteVoucherMut = useMutation({
    mutationFn: (id: string) => runDeleteVoucher({ data: { id, force: Boolean(data?.isMasterAdmin) } }),
    onSuccess: () => { toast.success("Voucher deleted"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const redeemVoucherMut = useMutation({
    mutationFn: () => {
      const trimmedBiz = rvBiz.trim();
      if (trimmedBiz && !BUSINESS_ID_RE.test(trimmedBiz)) {
        return Promise.reject(new Error("Enter a valid business ID or leave blank."));
      }
      return runRedeemVoucher({ data: { code: rvCode.trim(), orderRupees: Number(rvOrder) || 0, businessId: trimmedBiz || null, reference: rvRef.trim() } });
    },
    onSuccess: (r) => {
      toast.success(`Voucher applied: ${formatInr(r.discountPaise)} off (remaining ${formatInr(r.remainingPaise)})`);
      setRvCode(""); setRvOrder(""); setRvRef("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveDiscountMut = useMutation({
    mutationFn: () =>
      runSaveDiscount({
        data: {
          ...(dEditId ? { id: dEditId } : {}),
          name: dName.trim(),
          discountCategory: dCategory,
          discountType: dType,
          discountValue: Number(dValue) || 0,
          maxDiscountRupees: dMaxRupees.trim() ? Math.max(0, Number(dMaxRupees) || 0) : null,
          minOrderRupees: Math.max(0, Number(dMinOrder) || 0),
          eligiblePlanIds: dPlans.split(",").map((s) => s.trim()).filter(Boolean),
          autoApply: dAuto,
          stackable: dStackable,
          priority: Math.max(1, Math.min(100, Math.floor(Number(dPriority) || 10))),
          validUntil: dValidUntil ? `${dValidUntil}T23:59:59+05:30` : null,
        },
      }),
    onSuccess: () => {
      toast.success(dEditId ? "Discount rule updated" : "Discount rule saved");
      setDEditId(null);
      setDName("");
      setDMaxRupees("");
      setDMinOrder("0");
      setDPlans("");
      setDPriority("10");
      setDValidUntil("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const toggleDiscountMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "paused" | "expired" | "archived" }) => runToggleDiscount({ data: p }),
    onSuccess: () => { toast.success("Discount status updated"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const deleteDiscountMut = useMutation({
    mutationFn: (id: string) => runDeleteDiscount({ data: { id } }),
    onSuccess: () => { toast.success("Discount deleted"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveMpMut = useMutation({
    mutationFn: () =>
      runSaveMarketingPlan({
        data: {
          id: mpId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_"),
          name: mpName.trim(),
          tier: mpTier,
          description: "",
          monthlyPrice: Number(mpPrice) || 0,
          annualPrice: null,
          features: ["campaigns", "landing_pages", "qr_promotions", "lead_capture"],
          isPublic: true,
          limits: { voucher: mpLimits.voucher ? Number(mpLimits.voucher) : null, coupon: mpLimits.coupon ? Number(mpLimits.coupon) : null, campaign: mpLimits.campaign ? Number(mpLimits.campaign) : null, qr: mpLimits.qr ? Number(mpLimits.qr) : null, reach: mpLimits.reach ? Number(mpLimits.reach) : null },
        },
      }),
    onSuccess: () => {
      toast.success("Marketing plan saved");
      setMpId("");
      setMpName("");
      setMpLimits({ voucher: "", coupon: "", campaign: "", qr: "", reach: "" });
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const mpStatusMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "inactive" | "archived" }) => runSetMpStatus({ data: p }),
    onSuccess: () => { toast.success("Marketing plan status updated"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const deleteMpMut = useMutation({
    mutationFn: (id: string) => runDeleteMp({ data: { id, force: Boolean(data?.isMasterAdmin) } }),
    onSuccess: () => { toast.success("Marketing plan deleted"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const assignMpMut = useMutation({
    mutationFn: () =>
      runAssignMarketingPlan({
        data: { businessId: assignBiz.trim(), marketingPlanId: assignPlanId.trim(), customPrice: null, expiresAt: null, notes: "" },
      }),
    onSuccess: () => {
      toast.success("Marketing plan assigned to business");
      setAssignBiz("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const mpAssignStatusMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "paused" | "expired" | "cancelled" }) => runSetMpAssignStatus({ data: p }),
    onSuccess: () => { toast.success("Assignment updated"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const removeMpAssignMut = useMutation({
    mutationFn: (id: string) => runRemoveMpAssign({ data: { id } }),
    onSuccess: () => { toast.success("Assignment removed"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveDealMut = useMutation({
    mutationFn: () =>
      runSaveDeal({
        data: {
          ...(dealEditId ? { id: dealEditId } : {}),
          businessId: BUSINESS_ID_RE.test(dealBiz.trim()) ? dealBiz.trim() : null,
          title: dealTitle.trim(),
          planId: null,
          billingCycle: dealCycle,
          customPriceRupees: Number(dealPrice) || 0,
          discountPercent: 0,
          validUntil: null,
          notes: "",
        },
      }),
    onSuccess: () => {
      toast.success(dealEditId ? "Custom pricing deal updated" : "Custom pricing deal saved");
      setDealEditId(null);
      setDealTitle("");
      setDealBiz("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const dealStatusMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "used" | "expired" | "cancelled" }) => runSetDealStatus({ data: p }),
    onSuccess: () => { toast.success("Deal status updated"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const deleteDealMut = useMutation({
    mutationFn: (id: string) => runDeleteDeal({ data: { id, force: Boolean(data?.isMasterAdmin) } }),
    onSuccess: () => { toast.success("Custom deal deleted"); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground py-8">Loading commercial hub…</p>;
  if (error) return (
    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive space-y-2">
      <p>{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );

  const isMasterAdmin = Boolean(data?.isMasterAdmin);
  const vouchers = data?.vouchers ?? [];
  const discounts = data?.discounts ?? [];
  const marketingPlans = data?.marketingPlans ?? [];
  const assignments = data?.assignments ?? [];
  const deals = data?.deals ?? [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><CardHeader className="pb-2"><CardDescription>Active Vouchers</CardDescription><CardTitle className="text-2xl">{vouchers.filter((v) => v.status === "active").length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Active Discounts</CardDescription><CardTitle className="text-2xl">{discounts.filter((d) => d.status === "active").length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Marketing Plans</CardDescription><CardTitle className="text-2xl">{marketingPlans.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Custom Deals</CardDescription><CardTitle className="text-2xl">{deals.filter((d) => d.status === "active").length}</CardTitle></CardHeader></Card>
      </div>

      <Tabs defaultValue={section ?? "vouchers"} className="space-y-4">
        <div className={section ? "hidden" : "overflow-x-auto pb-1"}>
          <TabsList className="min-w-full sm:min-w-0">
            <TabsTrigger value="vouchers"><Gift className="size-3.5" />Vouchers &amp; Credits</TabsTrigger>
            <TabsTrigger value="discounts"><Percent className="size-3.5" />Unified Discounts</TabsTrigger>
            <TabsTrigger value="marketing"><Megaphone className="size-3.5" />Marketing Plans</TabsTrigger>
            <TabsTrigger value="deals"><Tag className="size-3.5" />Custom Deals</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="vouchers" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{vEditId ? "Edit Voucher / Gift Card" : "Generate Vouchers & Gift Cards (Single or Bulk)"}</CardTitle>
              <CardDescription>Owners can apply generated codes at signup (works with free trial) or on Plan &amp; billing — deducted before Razorpay opens and debited only after verified payment. Click Share on any row to send a Gift Card PNG, QR, WhatsApp or Email.</CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
              <div><Label>Name</Label><Input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Holiday Gift Card" /></div>
              <div>
                <Label>Category</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={vKind} onChange={(e) => setVKind(e.target.value as typeof vKind)}>
                  <option value="gift">Gift Card</option>
                  <option value="promotional">Promotional Voucher</option>
                  <option value="partner">Partner Voucher</option>
                  <option value="compensation">Compensation Credit</option>
                </select>
              </div>
              <div>
                <Label>Type</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={vDiscountType} onChange={(e) => setVDiscountType(e.target.value as "fixed" | "percent")}>
                  <option value="fixed">Fixed ₹</option>
                  <option value="percent">Percent %</option>
                </select>
              </div>
              {vDiscountType === "percent"
                ? <div><Label>Percent (%)</Label><Input type="number" min={1} max={100} value={vPercent} onChange={(e) => setVPercent(e.target.value)} /></div>
                : <div><Label>Value (₹)</Label><Input type="number" min={1} value={vRupees} onChange={(e) => setVRupees(e.target.value)} /></div>}
              <div><Label>Max Uses</Label><Input type="number" min={1} value={vMaxUses} onChange={(e) => setVMaxUses(e.target.value)} /></div>
              {!vEditId && <div><Label>Quantity (1–50)</Label><Input type="number" min={1} max={50} value={vCount} onChange={(e) => setVCount(e.target.value)} /></div>}
              {!vEditId && <div><Label>Prefix</Label><Input value={vPrefix} onChange={(e) => setVPrefix(e.target.value.toUpperCase())} placeholder="GIFT" /></div>}
              {!vEditId && (Number(vCount) || 1) === 1 && <div><Label>Custom code (opt.)</Label><Input value={vCustomCode} onChange={(e) => setVCustomCode(e.target.value.toUpperCase())} placeholder="GIFT500" /></div>}
              <div><Label>Expiry date (opt.)</Label><Input type="date" value={vExpiresAt} onChange={(e) => setVExpiresAt(e.target.value)} /></div>
              <div className="sm:col-span-2"><Label>Business ID (optional)</Label><BusinessIdInput value={vBiz} onResolve={setVBiz} /></div>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2">
                <Button disabled={!vName.trim() || createVoucherMut.isPending} onClick={() => createVoucherMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />{vEditId ? "Save Changes" : vKind === "gift" ? "Generate Gift Card(s)" : "Generate Voucher(s)"}
                </Button>
                {vEditId && <Button variant="ghost" onClick={resetVoucherForm}>Cancel</Button>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Redeem Gift Voucher (Admin)</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div><Label>Voucher Code</Label><Input value={rvCode} onChange={(e) => setRvCode(e.target.value.toUpperCase())} placeholder="GIFT-XXXX" /></div>
              <div><Label>Order Amount (₹)</Label><Input type="number" min={1} value={rvOrder} onChange={(e) => setRvOrder(e.target.value)} /></div>
              <div><Label>Business ID (optional)</Label><BusinessIdInput value={rvBiz} onResolve={setRvBiz} /></div>
              <div><Label>Reference</Label><Input value={rvRef} onChange={(e) => setRvRef(e.target.value)} placeholder="INV-101" /></div>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button variant="outline" disabled={!rvCode.trim() || !(Number(rvOrder) > 0) || redeemVoucherMut.isPending} onClick={() => redeemVoucherMut.mutate()}>Apply Voucher</Button>
              </div>
            </CardContent>
          </Card>

          <div className="rounded-xl border border-border divide-y divide-border bg-card">
            {vouchers.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">No vouchers generated yet.</p>
            ) : vouchers.map((v) => (
              <div key={v.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-mono font-semibold mr-2">{v.code}</span>
                  <span className="text-muted-foreground">{v.name}</span>
                  {v.target_business_id && <Badge variant="outline" className="ml-2">Biz #{v.target_business_id}</Badge>}
                  <div className="text-xs text-muted-foreground mt-0.5">{v.discount_type === "percent" ? <>Discount: <strong>{v.percent_value}%</strong></> : <>Balance: <strong>{formatInr(Number(v.remaining_paise))}</strong> / {formatInr(Number(v.value_paise))}</>} · Used {v.used_count}/{v.max_uses}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="capitalize">{v.voucher_kind === "gift" ? "Gift Card" : v.voucher_kind}</Badge>
                  <Badge variant={v.status === "active" ? "success" : v.status === "paused" ? "warning" : "outline"} className="capitalize">{v.status}</Badge>
                  <Button
                    size="sm"
                    variant="hero"
                    onClick={() =>
                      setShareOffer({
                        code: v.code,
                        title: v.name,
                        valueLabel: v.discount_type === "percent" ? `${Number(v.percent_value ?? 0)}% off` : `${formatInr(Number(v.remaining_paise))} off`,
                        kind: v.voucher_kind === "gift" ? "gift" : "voucher",
                        expiresAt: v.expires_at,
                      })
                    }
                  >
                    <Share2 className="size-3.5" />Share
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setVEditId(v.id); setVDiscountType(v.discount_type as "fixed" | "percent"); setVKind(v.voucher_kind as "gift" | "compensation" | "partner" | "promotional"); setVName(v.name); setVRupees(String(Number(v.value_paise) / 100)); setVPercent(String(v.percent_value ?? 10)); setVMaxUses(String(v.max_uses)); setVBiz(v.target_business_id ?? ""); setVExpiresAt(v.expires_at ? v.expires_at.slice(0, 10) : ""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>
                  {v.status === "active" && <Button size="sm" variant="outline" disabled={voucherStatusMut.isPending} onClick={() => voucherStatusMut.mutate({ id: v.id, status: "paused" })}>Pause</Button>}
                  {v.status !== "active" && v.status !== "exhausted" && <Button size="sm" variant="outline" disabled={voucherStatusMut.isPending} onClick={() => voucherStatusMut.mutate({ id: v.id, status: "active" })}>Activate</Button>}
                  {v.status !== "archived" && <Button size="sm" variant="ghost" disabled={voucherStatusMut.isPending} onClick={() => { if (window.confirm(`Revoke & archive voucher ${v.code}?`)) voucherStatusMut.mutate({ id: v.id, status: "archived" }); }}>Revoke</Button>}
                  <Button size="sm" variant="destructive" disabled={deleteVoucherMut.isPending} onClick={() => { if (window.confirm(isMasterAdmin && v.used_count > 0 ? `Force delete redeemed code ${v.code}? A snapshot is saved in Audit Logs.` : `Permanently delete voucher ${v.code}?`)) deleteVoucherMut.mutate(v.id); }}>{isMasterAdmin && v.used_count > 0 ? "Force delete" : "Delete"}</Button>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="discounts" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{dEditId ? "Edit Discount Rule" : "Create Unified Discount Rule"}</CardTitle>
              <CardDescription>Auto-apply rules deduct directly before Razorpay checkout. Use &ldquo;New Users Only&rdquo; or &ldquo;Early Bird&rdquo; to reward unpaid/trial accounts on their first plan payment.</CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div><Label>Discount Name</Label><Input value={dName} onChange={(e) => setDName(e.target.value)} placeholder="New User Launch 20%" /></div>
              <div>
                <Label>Category</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={dCategory} onChange={(e) => setDCategory(e.target.value as typeof dCategory)}>
                  <option value="new_user">New Users Only</option>
                  <option value="early_bird">Early Bird (First Payment)</option>
                  <option value="seasonal">Seasonal</option>
                  <option value="festival">Festival</option>
                  <option value="agency">Agency Partner</option>
                  <option value="enterprise">Enterprise Contract</option>
                  <option value="renewal">Renewal</option>
                  <option value="loyalty">Loyalty</option>
                </select>
              </div>
              <div>
                <Label>Type</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={dType} onChange={(e) => setDType(e.target.value as "percent" | "fixed")}>
                  <option value="percent">Percent %</option>
                  <option value="fixed">Fixed ₹</option>
                </select>
              </div>
              <div><Label>{dType === "fixed" ? "Amount (₹)" : "Percent (%)"}</Label><Input type="number" min={0} max={dType === "percent" ? 100 : undefined} value={dValue} onChange={(e) => setDValue(e.target.value)} /></div>
              <div><Label>Max discount (₹, opt.)</Label><Input type="number" min={0} value={dMaxRupees} onChange={(e) => setDMaxRupees(e.target.value)} placeholder="No cap" /></div>
              <div><Label>Min order (₹)</Label><Input type="number" min={0} value={dMinOrder} onChange={(e) => setDMinOrder(e.target.value)} /></div>
              <div><Label>Plan IDs (opt., comma)</Label><Input value={dPlans} onChange={(e) => setDPlans(e.target.value)} placeholder="starter, growth, pro" /></div>
              <div><Label>Valid until (opt.)</Label><Input type="date" value={dValidUntil} onChange={(e) => setDValidUntil(e.target.value)} /></div>
              <div><Label>Priority (1 = first)</Label><Input type="number" min={1} max={100} value={dPriority} onChange={(e) => setDPriority(e.target.value)} /></div>
              <div className="flex items-center gap-4 pb-2 sm:col-span-2">
                <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={dAuto} onCheckedChange={(c) => setDAuto(c === true)} />Auto-apply at checkout</label>
                <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={dStackable} onCheckedChange={(c) => setDStackable(c === true)} />Stackable</label>
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2">
                <Button disabled={!dName.trim() || saveDiscountMut.isPending} onClick={() => saveDiscountMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />{dEditId ? "Save Changes" : "Save Discount"}
                </Button>
                {dEditId && <Button variant="ghost" onClick={() => { setDEditId(null); setDType("percent"); setDName(""); setDMaxRupees(""); setDMinOrder("0"); setDPlans(""); setDPriority("10"); setDValidUntil(""); }}>Cancel</Button>}
              </div>
            </CardContent>
          </Card>

          <div className="rounded-xl border border-border divide-y divide-border bg-card">
            {discounts.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">No platform discounts configured yet.</p>
            ) : discounts.map((d) => (
              <div key={d.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{d.name}</span>
                  <Badge variant="outline">{d.discount_category}</Badge>
                  <Badge variant="secondary">{d.discount_type === "fixed" ? `₹${d.discount_value}` : `${d.discount_value}%`}</Badge>
                  <Badge variant={d.status === "active" ? "success" : d.status === "paused" ? "warning" : "outline"} className="capitalize">{d.status}</Badge>
                  {d.stackable && <Badge variant="outline">Stackable</Badge>}
                  {d.auto_apply && <Badge variant="outline">Auto</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => { setDEditId(d.id); setDType(d.discount_type as "percent" | "fixed"); setDName(d.name); setDCategory(d.discount_category as typeof dCategory); setDValue(String(d.discount_value)); setDMaxRupees(d.max_discount_paise != null ? String(Number(d.max_discount_paise) / 100) : ""); setDMinOrder(String(Number(d.min_order_paise ?? 0) / 100)); setDPlans((d.eligible_plan_ids ?? []).join(", ")); setDPriority(String(d.priority ?? 10)); setDValidUntil(d.valid_until ? d.valid_until.slice(0, 10) : ""); setDAuto(d.auto_apply); setDStackable(d.stackable); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>
                  <Button size="sm" variant="outline" disabled={toggleDiscountMut.isPending} onClick={() => toggleDiscountMut.mutate({ id: d.id, status: d.status === "active" ? "paused" : "active" })}>
                    {d.status === "active" ? "Pause" : "Activate"}
                  </Button>
                  {d.status !== "archived" && <Button size="sm" variant="ghost" disabled={toggleDiscountMut.isPending} onClick={() => toggleDiscountMut.mutate({ id: d.id, status: "archived" })}>Archive</Button>}
                  <Button size="sm" variant="destructive" disabled={deleteDiscountMut.isPending} onClick={() => { if (window.confirm(`Permanently delete discount "${d.name}"?`)) deleteDiscountMut.mutate(d.id); }}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="marketing" className="space-y-4 mt-4">
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Marketing Plan</CardTitle><CardDescription>Separate from software subscription plans.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0"><Label>Plan ID</Label><Input value={mpId} onChange={(e) => setMpId(e.target.value)} placeholder="growth_mkt" /></div>
                  <div className="min-w-0"><Label>Name</Label><Input value={mpName} onChange={(e) => setMpName(e.target.value)} placeholder="Growth Marketing" /></div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <Label>Tier</Label>
                    <select className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={mpTier} onChange={(e) => setMpTier(e.target.value as typeof mpTier)}>
                      <option value="starter">Starter</option>
                      <option value="growth">Growth</option>
                      <option value="professional">Professional</option>
                      <option value="premium">Premium</option>
                      <option value="enterprise">Enterprise</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div className="min-w-0"><Label>Monthly Price (₹)</Label><Input type="number" value={mpPrice} onChange={(e) => setMpPrice(e.target.value)} /></div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">{MARKETING_LIMITS.map((key) => <div key={key} className="min-w-0"><Label htmlFor={`mp-${key}`} className="capitalize">{key} limit</Label><Input id={`mp-${key}`} type="number" min="0" placeholder="Uncapped" value={mpLimits[key]} onChange={(e) => setMpLimits({ ...mpLimits, [key]: e.target.value })} /></div>)}</div>
                <Button disabled={!mpId.trim() || !mpName.trim() || saveMpMut.isPending} onClick={() => saveMpMut.mutate()}>
                  <Sparkles className="h-4 w-4 mr-1.5" />Save Marketing Plan
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Assign Marketing Plan to Business</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="min-w-0"><Label>Business ID</Label><BusinessIdInput value={assignBiz} onResolve={setAssignBiz} /></div>
                <div className="min-w-0">
                  <Label>Marketing Plan</Label>
                  <select className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={assignPlanId} onChange={(e) => setAssignPlanId(e.target.value)}>
                    <option value="">Select a marketing plan…</option>
                    {marketingPlans.map((m) => <option key={m.id} value={m.id}>{m.name} (₹{m.monthly_price}/mo)</option>)}
                  </select>
                </div>
                <Button disabled={!BUSINESS_ID_RE.test(assignBiz.trim()) || !assignPlanId || assignMpMut.isPending} onClick={() => assignMpMut.mutate()}>
                  Assign Plan
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="divide-y divide-border border border-border rounded-md">
            {marketingPlans.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <strong>{m.name}</strong> <Badge variant={m.status === "active" ? "success" : m.status === "inactive" ? "warning" : "outline"} className="ml-1 capitalize">{m.status}</Badge>
                  <p className="text-muted-foreground">Vouchers {m.voucher_limit ?? "Uncapped"} · Coupons {m.coupon_limit ?? "Uncapped"} · Campaigns {m.campaign_limit ?? "Uncapped"} · QR {m.qr_limit ?? "Uncapped"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => { setMpId(m.id); setMpName(m.name); setMpTier(m.tier as typeof mpTier); setMpPrice(String(m.monthly_price)); setMpLimits({ voucher: m.voucher_limit === null ? "" : String(m.voucher_limit), coupon: m.coupon_limit === null ? "" : String(m.coupon_limit), campaign: m.campaign_limit === null ? "" : String(m.campaign_limit), qr: m.qr_limit === null ? "" : String(m.qr_limit), reach: m.reach_limit === null ? "" : String(m.reach_limit) }); }}>Edit</Button>
                  <Button variant="outline" size="sm" disabled={mpStatusMut.isPending} onClick={() => mpStatusMut.mutate({ id: m.id, status: m.status === "active" ? "inactive" : "active" })}>{m.status === "active" ? "Pause" : "Activate"}</Button>
                  {m.status !== "archived" && <Button variant="ghost" size="sm" disabled={mpStatusMut.isPending} onClick={() => mpStatusMut.mutate({ id: m.id, status: "archived" })}>Archive</Button>}
                  <Button variant="destructive" size="sm" disabled={deleteMpMut.isPending} onClick={() => { if (window.confirm(`Delete marketing plan "${m.name}"?`)) deleteMpMut.mutate(m.id); }}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-border divide-y divide-border bg-card">
            {assignments.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">No businesses assigned to a marketing plan yet.</p>
            ) : assignments.map((a) => (
              <div key={a.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>Business <strong>#{a.business_id}</strong> → {(a.marketing_plans as { name?: string } | null)?.name ?? a.marketing_plan_id}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={a.status === "active" ? "success" : a.status === "paused" ? "warning" : "outline"} className="capitalize">{a.status}</Badge>
                  <Button variant="outline" size="sm" disabled={mpAssignStatusMut.isPending} onClick={() => mpAssignStatusMut.mutate({ id: a.id, status: a.status === "active" ? "paused" : "active" })}>{a.status === "active" ? "Pause" : "Resume"}</Button>
                  {a.status !== "cancelled" && <Button variant="ghost" size="sm" disabled={mpAssignStatusMut.isPending} onClick={() => mpAssignStatusMut.mutate({ id: a.id, status: "cancelled" })}>Cancel</Button>}
                  <Button variant="destructive" size="sm" disabled={removeMpAssignMut.isPending} onClick={() => { if (window.confirm(`Remove marketing plan from business #${a.business_id}?`)) removeMpAssignMut.mutate(a.id); }}>Remove</Button>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="deals" className="space-y-4 mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">{dealEditId ? "Edit Custom Deal" : "Create Account-Specific Custom Deal"}</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div><Label>Deal Title</Label><Input value={dealTitle} onChange={(e) => setDealTitle(e.target.value)} placeholder="Enterprise Annual Contract" /></div>
              <div><Label>Business ID (optional)</Label><BusinessIdInput value={dealBiz} onResolve={setDealBiz} /></div>
              <div>
                <Label>Billing Cycle</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={dealCycle} onChange={(e) => setDealCycle(e.target.value as typeof dealCycle)}>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="half_yearly">Half-Yearly</option>
                  <option value="annual">Annual</option>
                  <option value="lifetime">Lifetime</option>
                </select>
              </div>
              <div><Label>Custom Price (₹)</Label><Input type="number" min={0} value={dealPrice} onChange={(e) => setDealPrice(e.target.value)} /></div>
              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2">
                <Button disabled={!dealTitle.trim() || saveDealMut.isPending} onClick={() => saveDealMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />{dealEditId ? "Save Changes" : "Create Custom Deal"}
                </Button>
                {dealEditId && <Button variant="ghost" onClick={() => { setDealEditId(null); setDealTitle(""); setDealBiz(""); }}>Cancel</Button>}
              </div>
            </CardContent>
          </Card>

          <div className="rounded-xl border border-border divide-y divide-border bg-card">
            {deals.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">No custom pricing deals created yet.</p>
            ) : deals.map((d) => (
              <div key={d.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-medium mr-2">{d.title}</span>
                  {d.business_id && <Badge variant="outline">Biz #{d.business_id}</Badge>}
                  <Badge variant="secondary" className="ml-2">{d.billing_cycle}</Badge>
                  <Badge variant={d.status === "active" ? "success" : d.status === "cancelled" ? "destructive" : "outline"} className="ml-2 capitalize">{d.status}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold mr-2">{formatInr(Number(d.custom_price_paise))}</span>
                  <Button size="sm" variant="outline" onClick={() => { setDealEditId(d.id); setDealTitle(d.title); setDealBiz(d.business_id ?? ""); setDealCycle(d.billing_cycle as typeof dealCycle); setDealPrice(String(Number(d.custom_price_paise) / 100)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>
                  {d.status === "active" ? <Button size="sm" variant="ghost" disabled={dealStatusMut.isPending} onClick={() => dealStatusMut.mutate({ id: d.id, status: "cancelled" })}>Cancel</Button> : d.status === "cancelled" ? <Button size="sm" variant="outline" disabled={dealStatusMut.isPending} onClick={() => dealStatusMut.mutate({ id: d.id, status: "active" })}>Reactivate</Button> : null}
                  <Button size="sm" variant="destructive" disabled={deleteDealMut.isPending} onClick={() => { if (window.confirm(`Permanently delete custom deal "${d.title}"?`)) deleteDealMut.mutate(d.id); }}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>
      <ShareOfferDialog offer={shareOffer} open={!!shareOffer} onOpenChange={(v) => { if (!v) setShareOffer(null); }} />
    </div>
  );
}