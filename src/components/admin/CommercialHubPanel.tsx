import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Gift, Megaphone, Percent, Plus, Sparkles, Tag } from "lucide-react";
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
  listCommercialHub,
  saveCustomDeal,
  saveMarketingPlan,
  savePlatformDiscount,
  toggleDiscountStatus,
} from "@/lib/commercial.functions";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { MARKETING_LIMITS } from "@/lib/marketing-limits";

/** Centralized Master Admin panel for Vouchers, Unified Stacking Discounts, Marketing Plans, Custom Deals, and Plan Price History. */
export function CommercialHubPanel({ section }: { section?: "vouchers" | "discounts" | "marketing" | "deals" } = {}) {
  const qc = useQueryClient();
  const fetchHub = useServerFn(listCommercialHub);
  const runCreateVouchers = useServerFn(createVouchers);
  const runSaveDiscount = useServerFn(savePlatformDiscount);
  const runToggleDiscount = useServerFn(toggleDiscountStatus);
  const runSaveMarketingPlan = useServerFn(saveMarketingPlan);
  const runAssignMarketingPlan = useServerFn(assignMarketingPlan);
  const runSaveDeal = useServerFn(saveCustomDeal);

  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["commercial-hub"], queryFn: () => fetchHub() });

  const [vName, setVName] = useState("");
  const [vPrefix, setVPrefix] = useState("GIFT");
  const [vRupees, setVRupees] = useState("500");
  const [vCount, setVCount] = useState("1");
  const [vBiz, setVBiz] = useState("");

  const [dName, setDName] = useState("");
  const [dCategory, setDCategory] = useState<"seasonal" | "festival" | "agency" | "enterprise" | "renewal" | "loyalty">("seasonal");
  const [dValue, setDValue] = useState("15");
  const [dStackable, setDStackable] = useState(false);
  const [dAuto, setDAuto] = useState(true);

  const [mpId, setMpId] = useState("");
  const [mpName, setMpName] = useState("");
  const [mpTier, setMpTier] = useState<"starter" | "growth" | "professional" | "premium" | "enterprise" | "custom">("growth");
  const [mpPrice, setMpPrice] = useState("2999");
  const [mpLimits, setMpLimits] = useState({ voucher: "", coupon: "", campaign: "", qr: "", reach: "" });
  const [assignBiz, setAssignBiz] = useState("");
  const [assignPlanId, setAssignPlanId] = useState("");

  const [dealBiz, setDealBiz] = useState("");
  const [dealTitle, setDealTitle] = useState("");
  const [dealPrice, setDealPrice] = useState("9999");
  const [dealCycle, setDealCycle] = useState<"monthly" | "quarterly" | "half_yearly" | "annual" | "lifetime">("annual");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["commercial-hub"] });

  const createVoucherMut = useMutation({
    mutationFn: () => {
      const trimmedBiz = vBiz.trim();
      if (trimmedBiz && !BUSINESS_ID_RE.test(trimmedBiz)) {
        return Promise.reject(new Error("Target business ID must be a valid business ID (or leave blank for any business)."));
      }
      return runCreateVouchers({
        data: {
          prefix: vPrefix.trim() || "GIFT",
          name: vName.trim(),
          voucherKind: "gift",
          discountType: "fixed",
          valueRupees: Number(vRupees) || 0,
          percentValue: null,
          maxUses: 1,
          count: Math.max(1, Math.min(50, Number(vCount) || 1)),
          targetBusinessId: trimmedBiz || null,
          expiresAt: null,
        },
      });
    },
    onSuccess: (r) => {
      toast.success(`Generated ${r.created.length} voucher(s)`);
      setVName("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveDiscountMut = useMutation({
    mutationFn: () =>
      runSaveDiscount({
        data: {
          name: dName.trim(),
          discountCategory: dCategory,
          discountType: "percent",
          discountValue: Number(dValue) || 0,
          maxDiscountRupees: null,
          minOrderRupees: 0,
          autoApply: dAuto,
          stackable: dStackable,
          priority: 10,
          validUntil: null,
        },
      }),
    onSuccess: () => {
      toast.success("Discount rule saved");
      setDName("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const toggleDiscountMut = useMutation({
    mutationFn: (p: { id: string; status: "active" | "paused" | "archived" }) => runToggleDiscount({ data: p }),
    onSuccess: () => { toast.success("Discount status updated"); invalidate(); },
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

  const saveDealMut = useMutation({
    mutationFn: () =>
      runSaveDeal({
        data: {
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
      toast.success("Custom pricing deal saved");
      setDealTitle("");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground py-8">Loading commercial hub…</p>;
  if (error) return (
    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive space-y-2">
      <p>{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );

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
            <CardHeader><CardTitle className="text-base">Generate Vouchers (Single or Bulk)</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-5 gap-3 items-end">
              <div><Label>Name</Label><Input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Holiday Gift Credit" /></div>
              <div><Label>Prefix</Label><Input value={vPrefix} onChange={(e) => setVPrefix(e.target.value)} placeholder="GIFT" /></div>
              <div><Label>Value (₹)</Label><Input type="number" value={vRupees} onChange={(e) => setVRupees(e.target.value)} /></div>
              <div><Label>Quantity (1–50)</Label><Input type="number" value={vCount} onChange={(e) => setVCount(e.target.value)} /></div>
              <div><Label>Business ID (optional)</Label><BusinessIdInput value={vBiz} onResolve={setVBiz} /></div>
              <div className="sm:col-span-5">
                <Button disabled={!vName.trim() || createVoucherMut.isPending} onClick={() => createVoucherMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />Generate Voucher(s)
                </Button>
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
                </div>
                <div className="flex items-center gap-2">
                  <span>Balance: <strong>{formatInr(Number(v.remaining_paise))}</strong> / {formatInr(Number(v.value_paise))}</span>
                  <Badge variant={v.status === "active" ? "default" : "secondary"}>{v.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="discounts" className="space-y-4 mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Create Unified Discount Rule</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-4 gap-3 items-end">
              <div><Label>Discount Name</Label><Input value={dName} onChange={(e) => setDName(e.target.value)} placeholder="Agency Partner 20%" /></div>
              <div>
                <Label>Category</Label>
                <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={dCategory} onChange={(e) => setDCategory(e.target.value as typeof dCategory)}>
                  <option value="seasonal">Seasonal</option>
                  <option value="festival">Festival</option>
                  <option value="agency">Agency Partner</option>
                  <option value="enterprise">Enterprise Contract</option>
                  <option value="renewal">Renewal</option>
                  <option value="loyalty">Loyalty</option>
                </select>
              </div>
              <div><Label>Percent (%)</Label><Input type="number" value={dValue} onChange={(e) => setDValue(e.target.value)} /></div>
              <div className="flex items-center gap-4 pb-2">
                <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={dAuto} onCheckedChange={(c) => setDAuto(c === true)} />Auto-apply</label>
                <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={dStackable} onCheckedChange={(c) => setDStackable(c === true)} />Stackable</label>
              </div>
              <div className="sm:col-span-4">
                <Button disabled={!dName.trim() || saveDiscountMut.isPending} onClick={() => saveDiscountMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />Save Discount
                </Button>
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
                  <Badge variant="secondary">{d.discount_value}%</Badge>
                  {d.stackable && <Badge variant="outline">Stackable</Badge>}
                  {d.auto_apply && <Badge variant="outline">Auto</Badge>}
                </div>
                <Button size="sm" variant="outline" onClick={() => toggleDiscountMut.mutate({ id: d.id, status: d.status === "active" ? "paused" : "active" })}>
                  {d.status === "active" ? "Pause" : "Activate"}
                </Button>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="marketing" className="space-y-4 mt-4">
          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Marketing Plan</CardTitle><CardDescription>Separate from software subscription plans.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div><Label>Plan ID</Label><Input value={mpId} onChange={(e) => setMpId(e.target.value)} placeholder="growth_mkt" /></div>
                  <div><Label>Name</Label><Input value={mpName} onChange={(e) => setMpName(e.target.value)} placeholder="Growth Marketing" /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>Tier</Label>
                    <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={mpTier} onChange={(e) => setMpTier(e.target.value as typeof mpTier)}>
                      <option value="starter">Starter</option>
                      <option value="growth">Growth</option>
                      <option value="professional">Professional</option>
                      <option value="premium">Premium</option>
                      <option value="enterprise">Enterprise</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div><Label>Monthly Price (₹)</Label><Input type="number" value={mpPrice} onChange={(e) => setMpPrice(e.target.value)} /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">{MARKETING_LIMITS.map((key) => <div key={key}><Label htmlFor={`mp-${key}`} className="capitalize">{key} limit</Label><Input id={`mp-${key}`} type="number" min="0" placeholder="Uncapped" value={mpLimits[key]} onChange={(e) => setMpLimits({ ...mpLimits, [key]: e.target.value })} /></div>)}</div>
                <Button disabled={!mpId.trim() || !mpName.trim() || saveMpMut.isPending} onClick={() => saveMpMut.mutate()}>
                  <Sparkles className="h-4 w-4 mr-1.5" />Save Marketing Plan
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Assign Marketing Plan to Business</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div><Label>Business ID</Label><BusinessIdInput value={assignBiz} onResolve={setAssignBiz} /></div>
                <div>
                  <Label>Marketing Plan</Label>
                  <select className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm" value={assignPlanId} onChange={(e) => setAssignPlanId(e.target.value)}>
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

          <div className="divide-y divide-border border border-border rounded-md">{marketingPlans.map((m) => <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><strong>{m.name}</strong><p className="text-muted-foreground">Vouchers {m.voucher_limit ?? "Uncapped"} · Coupons {m.coupon_limit ?? "Uncapped"} · Campaigns {m.campaign_limit ?? "Uncapped"} · QR {m.qr_limit ?? "Uncapped"}</p></div><Button variant="outline" size="sm" onClick={() => { setMpId(m.id); setMpName(m.name); setMpTier(m.tier as typeof mpTier); setMpPrice(String(m.monthly_price)); setMpLimits({ voucher: m.voucher_limit === null ? "" : String(m.voucher_limit), coupon: m.coupon_limit === null ? "" : String(m.coupon_limit), campaign: m.campaign_limit === null ? "" : String(m.campaign_limit), qr: m.qr_limit === null ? "" : String(m.qr_limit), reach: m.reach_limit === null ? "" : String(m.reach_limit) }); }}>Edit</Button></div>)}</div>
          <div className="rounded-xl border border-border divide-y divide-border bg-card">
            {assignments.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">No businesses assigned to a marketing plan yet.</p>
            ) : assignments.map((a) => (
              <div key={a.id} className="p-3.5 flex items-center justify-between text-sm">
                <span>Business <strong>#{a.business_id}</strong> → {(a.marketing_plans as { name?: string } | null)?.name ?? a.marketing_plan_id}</span>
                <Badge>{a.status}</Badge>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="deals" className="space-y-4 mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Create Account-Specific Custom Deal</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-4 gap-3 items-end">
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
              <div><Label>Custom Price (₹)</Label><Input type="number" value={dealPrice} onChange={(e) => setDealPrice(e.target.value)} /></div>
              <div className="sm:col-span-4">
                <Button disabled={!dealTitle.trim() || saveDealMut.isPending} onClick={() => saveDealMut.mutate()}>
                  <Plus className="h-4 w-4 mr-1.5" />Create Custom Deal
                </Button>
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
                </div>
                <span className="font-semibold">{formatInr(Number(d.custom_price_paise))}</span>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}