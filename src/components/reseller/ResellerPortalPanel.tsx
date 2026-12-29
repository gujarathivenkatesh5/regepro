import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { invitationOrigin } from "@/lib/public-origin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SectionCard, Stat } from "@/components/manage/shared";
import { errorMessage } from "@/lib/db";
import {
  buildResellerPitch,
  calculateResellerEconomics,
  domainVerificationRecords,
  formatPaise,
  pipelineSummary,
  RESELLER_STAGES,
  type ResellerStage,
} from "@/lib/reseller-rules";
import {
  deleteResellerLead,
  deleteResellerPlan,
  getResellerWorkspace,
  saveResellerBranding,
  saveResellerLead,
  saveResellerPlan,
  sendResellerPitchEmail,
  updateResellerLeadStage,
  verifyResellerDomain,
} from "@/lib/reseller.functions";

export function ResellerPortalPanel({ groupId, isAdmin }: { groupId: string; isAdmin: boolean }) {
  const loadFn = useServerFn(getResellerWorkspace);
  const saveBrandFn = useServerFn(saveResellerBranding);
  const verifyDomFn = useServerFn(verifyResellerDomain);
  const savePlanFn = useServerFn(saveResellerPlan);
  const delPlanFn = useServerFn(deleteResellerPlan);
  const saveLeadFn = useServerFn(saveResellerLead);
  const stageFn = useServerFn(updateResellerLeadStage);
  const delLeadFn = useServerFn(deleteResellerLead);
  const pitchFn = useServerFn(sendResellerPitchEmail);

  const q = useQuery({
    queryKey: ["reseller-workspace", groupId],
    queryFn: () => loadFn({ data: { groupId } }),
  });

  const [sub, setSub] = useState<"brand" | "plans" | "pipeline">("brand");
  const [busy, setBusy] = useState(false);

  const [brand, setBrand] = useState({
    whiteLabelName: "",
    brandColor: "#26D9E8",
    logoUrl: "",
    brandRules: "",
    customDomain: "",
    hidePoweredBy: false,
    supportEmail: "",
    supportWhatsapp: "",
    termsUrl: "",
    privacyUrl: "",
    welcomeMessage: "",
    smtpFromName: "",
    smtpFromEmail: "",
    defaultCurrency: "INR",
  });

  const [newPlan, setNewPlan] = useState({
    name: "",
    description: "",
    monthlyRupees: "1499",
    annualRupees: "14990",
    wholesaleRupees: "299",
    aiCredits: "500",
    locations: "1",
    badge: "Popular",
    featuresText:
      "AI Review Helper\nLoyalty Stamp Cards\nStaff QR Scorecards\nPrivate Feedback Inbox",
  });

  const [newLead, setNewLead] = useState({
    businessName: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    city: "",
    category: "Restaurant",
    monthlyRupees: "1499",
    notes: "",
  });

  useEffect(() => {
    if (!q.data) return;
    const { org, settings } = q.data;
    setBrand({
      whiteLabelName: org.white_label_name || "",
      brandColor: org.brand_color || "#26D9E8",
      logoUrl: org.logo_url || "",
      brandRules: org.brand_rules || "",
      customDomain: settings?.custom_domain || "",
      hidePoweredBy: settings?.hide_powered_by ?? false,
      supportEmail: settings?.support_email || org.contact_email || "",
      supportWhatsapp: settings?.support_whatsapp || org.phone || "",
      termsUrl: settings?.terms_url || "",
      privacyUrl: settings?.privacy_url || "",
      welcomeMessage: settings?.welcome_message || "",
      smtpFromName: settings?.smtp_from_name || "",
      smtpFromEmail: settings?.smtp_from_email || "",
      defaultCurrency: settings?.default_currency || "INR",
    });
  }, [q.data]);

  if (q.isLoading)
    return <div className="h-48 animate-pulse rounded-2xl border border-border bg-card" />;
  if (q.error || !q.data)
    return (
      <p className="text-sm text-destructive">
        {q.error instanceof Error ? q.error.message : "Could not load reseller workspace."}
      </p>
    );

  const { org, settings, plans, leads, activeClients } = q.data;
  const currency = settings?.default_currency || "INR";
  const avgRetail =
    plans.length > 0
      ? Math.round(plans.reduce((s, p) => s + p.monthly_price_paise, 0) / plans.length)
      : 149900;
  const econ = calculateResellerEconomics({
    retailMonthlyPaise: avgRetail,
    wholesaleMonthlyPaise: settings?.wholesale_per_seat_paise ?? 29900,
    activeClients,
    seatLimit: settings?.seat_limit ?? 10,
  });
  const pipe = pipelineSummary(leads);
  const dnsRecords = settings?.custom_domain
    ? domainVerificationRecords(settings.custom_domain, settings.domain_verify_token)
    : [];
  const agencyDisplay = brand.whiteLabelName || org.name;
  const storefrontPath = `/agency/${org.public_id}`;
  const storefrontUrl =
    typeof window !== "undefined" ? `${invitationOrigin()}${storefrontPath}` : storefrontPath;

  async function saveBrand() {
    setBusy(true);
    try {
      await saveBrandFn({ data: { groupId, ...brand } });
      toast.success("White-label branding & domain settings saved");
      void q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save branding");
    } finally {
      setBusy(false);
    }
  }

  async function verifyDomain() {
    setBusy(true);
    try {
      const r = await verifyDomFn({ data: { groupId } });
      if (r.ok) toast.success("Custom domain verified via DNS TXT!");
      else toast.error(r.error || "Domain verification failed");
      void q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Verification error");
    } finally {
      setBusy(false);
    }
  }

  async function addPlan() {
    setBusy(true);
    try {
      await savePlanFn({
        data: {
          groupId,
          name: newPlan.name.trim(),
          description: newPlan.description.trim(),
          monthlyPricePaise: Math.max(0, Math.round(Number(newPlan.monthlyRupees || 0) * 100)),
          annualPricePaise: Math.max(0, Math.round(Number(newPlan.annualRupees || 0) * 100)),
          wholesaleCostPaise: Math.max(0, Math.round(Number(newPlan.wholesaleRupees || 0) * 100)),
          includedAiCredits: Math.max(0, Math.round(Number(newPlan.aiCredits || 0))),
          includedLocations: Math.max(1, Math.round(Number(newPlan.locations || 1))),
          badge: newPlan.badge.trim(),
          features: newPlan.featuresText
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 12),
          active: true,
        },
      });
      toast.success("Reseller plan created");
      setNewPlan({ ...newPlan, name: "", description: "" });
      void q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save plan");
    } finally {
      setBusy(false);
    }
  }

  async function addLead() {
    setBusy(true);
    try {
      await saveLeadFn({
        data: {
          groupId,
          businessName: newLead.businessName.trim(),
          contactName: newLead.contactName.trim(),
          contactEmail: newLead.contactEmail.trim(),
          contactPhone: newLead.contactPhone.trim(),
          city: newLead.city.trim(),
          category: newLead.category.trim(),
          estimatedMrrPaise: Math.max(0, Math.round(Number(newLead.monthlyRupees || 0) * 100)),
          notes: newLead.notes.trim(),
          stage: "prospect",
        },
      });
      toast.success("Lead added to pipeline");
      setNewLead({
        ...newLead,
        businessName: "",
        contactName: "",
        contactEmail: "",
        contactPhone: "",
        notes: "",
      });
      void q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add lead");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {/* Live Reseller Economics KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Seats used"
          value={`${econ.seatsUsed}/${settings?.seat_limit ?? 10}`}
          hint={`${econ.seatsRemaining} remaining`}
        />
        <Stat label="Estimated MRR" value={formatPaise(econ.grossMrrPaise, currency)} />
        <Stat
          label="Net Profit / mo"
          value={formatPaise(econ.netProfitMrrPaise, currency)}
          hint={`${econ.marginPercent}% margin`}
        />
        <Stat label="Projected ARR" value={formatPaise(econ.projectedArrPaise, currency)} />
        <Stat
          label="Open Pipeline"
          value={formatPaise(pipe.openMrrPaise, currency)}
          hint={`${pipe.totalLeads} leads · ${pipe.winRatePercent}% win`}
        />
      </div>
      <div className="rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">Client seat utilization</span>
          <span className="tabular-nums text-muted-foreground">{econ.utilizationPercent}%</span>
        </div>
        <Progress value={econ.utilizationPercent} className="mt-1.5" />
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={sub === "brand" ? "default" : "outline"}
          onClick={() => setSub("brand")}
        >
          <Globe className="size-4" /> White-Label &amp; Custom Domain
        </Button>
        <Button
          size="sm"
          variant={sub === "plans" ? "default" : "outline"}
          onClick={() => setSub("plans")}
        >
          <Sparkles className="size-4" /> Retail Plans &amp; Margins ({plans.length})
        </Button>
        <Button
          size="sm"
          variant={sub === "pipeline" ? "default" : "outline"}
          onClick={() => setSub("pipeline")}
        >
          <Send className="size-4" /> Sales Pipeline &amp; Pitch ({leads.length})
        </Button>
      </div>

      {/* Tab 1: White-Label Branding & Custom Domain */}
      {sub === "brand" && (
        <SectionCard
          title="White-Label Branding & Custom Domain"
          description="Sell ReviewGeniePro under your own agency brand, sender identity, and verified custom domain."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(storefrontUrl)
                    .then(() => toast.success("Storefront link copied"))
                }
              >
                <Copy className="size-3.5" /> Copy storefront link
              </Button>
              <Button size="sm" variant="ghost" asChild>
                <a href={storefrontUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-3.5" /> Preview
                </a>
              </Button>
            </div>
          }
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>White-label brand name</Label>
              <Input
                value={brand.whiteLabelName}
                onChange={(e) => setBrand({ ...brand, whiteLabelName: e.target.value })}
                placeholder="e.g. RankBoost Growth OS"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Brand color (hex)</Label>
              <div className="flex gap-2">
                <Input
                  value={brand.brandColor}
                  onChange={(e) => setBrand({ ...brand, brandColor: e.target.value })}
                  placeholder="#26D9E8"
                  disabled={!isAdmin}
                />
                <input
                  type="color"
                  aria-label="Color picker"
                  className="h-9 w-12 rounded-md border border-border bg-card p-1"
                  value={/^#[0-9a-fA-F]{6}$/.test(brand.brandColor) ? brand.brandColor : "#26D9E8"}
                  onChange={(e) => setBrand({ ...brand, brandColor: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Support email</Label>
              <Input
                type="email"
                value={brand.supportEmail}
                onChange={(e) => setBrand({ ...brand, supportEmail: e.target.value })}
                placeholder="support@youragency.com"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Support WhatsApp</Label>
              <Input
                value={brand.supportWhatsapp}
                onChange={(e) => setBrand({ ...brand, supportWhatsapp: e.target.value })}
                placeholder="+1 555 010 1234"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Branded email sender name</Label>
              <Input
                value={brand.smtpFromName}
                onChange={(e) => setBrand({ ...brand, smtpFromName: e.target.value })}
                placeholder={agencyDisplay}
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Branded email reply/from address</Label>
              <Input
                type="email"
                value={brand.smtpFromEmail}
                onChange={(e) => setBrand({ ...brand, smtpFromEmail: e.target.value })}
                placeholder="hello@youragency.com"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5 md:col-span-2">
              <Label>Custom logo URL (https:// or data URI)</Label>
              <Input
                value={brand.logoUrl}
                onChange={(e) => setBrand({ ...brand, logoUrl: e.target.value })}
                placeholder="https://youragency.com/logo.png"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Terms of service URL (https://)</Label>
              <Input
                type="url"
                value={brand.termsUrl}
                onChange={(e) => setBrand({ ...brand, termsUrl: e.target.value })}
                placeholder="https://youragency.com/terms"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Privacy policy URL (https://)</Label>
              <Input
                type="url"
                value={brand.privacyUrl}
                onChange={(e) => setBrand({ ...brand, privacyUrl: e.target.value })}
                placeholder="https://youragency.com/privacy"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5 md:col-span-2">
              <Label>Client welcome message</Label>
              <Textarea
                rows={2}
                value={brand.welcomeMessage}
                onChange={(e) => setBrand({ ...brand, welcomeMessage: e.target.value })}
                placeholder="Welcome to your growth dashboard!"
                disabled={!isAdmin}
              />
            </div>
            <div className="grid gap-1.5 md:col-span-2">
              <Label>Brand voice &amp; guidelines</Label>
              <Textarea
                rows={3}
                value={brand.brandRules}
                onChange={(e) => setBrand({ ...brand, brandRules: e.target.value })}
                placeholder="Tone, banned words, visual rules, and client messaging notes…"
                disabled={!isAdmin}
              />
            </div>
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <input
                type="checkbox"
                checked={brand.hidePoweredBy}
                onChange={(e) => setBrand({ ...brand, hidePoweredBy: e.target.checked })}
                disabled={!isAdmin}
              />
              Hide "Powered by ReviewGeniePro" on white-label client pages
            </label>
          </div>

          <div className="mt-5 grid gap-3 rounded-xl border border-border bg-secondary/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="size-4 text-primary" />
                <h3 className="text-sm font-semibold">Custom Domain</h3>
              </div>
              <Badge
                variant={settings?.domain_status === "verified" ? "default" : "outline"}
                className="capitalize"
              >
                {settings?.domain_status ?? "none"}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              <Input
                value={brand.customDomain}
                onChange={(e) => setBrand({ ...brand, customDomain: e.target.value })}
                placeholder="app.youragency.com"
                className="min-w-[220px] flex-1"
                disabled={!isAdmin}
              />
              {isAdmin && (
                <Button
                  variant="outline"
                  onClick={() => void verifyDomain()}
                  disabled={busy || !settings?.custom_domain}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Verify DNS
                </Button>
              )}
            </div>
            {settings?.domain_last_error && (
              <p className="text-xs text-destructive">{settings.domain_last_error}</p>
            )}
            {dnsRecords.length > 0 && (
              <div className="grid gap-2">
                {dnsRecords.map((rec) => (
                  <div
                    key={rec.type}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="mr-2 font-mono font-semibold text-primary">{rec.type}</span>
                      <span className="font-mono">{rec.host}</span> →{" "}
                      <span className="break-all font-mono text-muted-foreground">{rec.value}</span>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Copy ${rec.type} value`}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(rec.value)
                          .then(() => toast.success("Copied DNS value"))
                      }
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="mt-4">
              <Button variant="hero" onClick={() => void saveBrand()} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Save white-label &amp; domain
                settings
              </Button>
            </div>
          )}
        </SectionCard>
      )}

      {/* Tab 2: Retail Plans & Profit Margin Calculator */}
      {sub === "plans" && (
        <SectionCard
          title="Custom Retail Plans & Margin Calculator"
          description="Bundle ReviewGeniePro features under your own pricing tiers and instantly see net margin per client."
        >
          {isAdmin && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-secondary/20 p-4">
              <h3 className="text-sm font-semibold">Create a Reseller Plan</h3>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Input
                  placeholder="Plan name (e.g. Growth)"
                  value={newPlan.name}
                  onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
                />
                <Input
                  placeholder="Badge (e.g. Popular)"
                  value={newPlan.badge}
                  onChange={(e) => setNewPlan({ ...newPlan, badge: e.target.value })}
                />
                <Input
                  placeholder="Monthly price"
                  type="number"
                  value={newPlan.monthlyRupees}
                  onChange={(e) => setNewPlan({ ...newPlan, monthlyRupees: e.target.value })}
                />
                <Input
                  placeholder="Annual price"
                  type="number"
                  value={newPlan.annualRupees}
                  onChange={(e) => setNewPlan({ ...newPlan, annualRupees: e.target.value })}
                />
                <Input
                  placeholder="Wholesale cost"
                  type="number"
                  value={newPlan.wholesaleRupees}
                  onChange={(e) => setNewPlan({ ...newPlan, wholesaleRupees: e.target.value })}
                />
                <Input
                  placeholder="AI credits / mo"
                  type="number"
                  value={newPlan.aiCredits}
                  onChange={(e) => setNewPlan({ ...newPlan, aiCredits: e.target.value })}
                />
                <Input
                  placeholder="Included locations"
                  type="number"
                  min={1}
                  value={newPlan.locations}
                  onChange={(e) => setNewPlan({ ...newPlan, locations: e.target.value })}
                />
                <Input
                  placeholder="Short plan description"
                  value={newPlan.description}
                  onChange={(e) => setNewPlan({ ...newPlan, description: e.target.value })}
                />
              </div>
              <Textarea
                rows={2}
                placeholder="One feature per line…"
                value={newPlan.featuresText}
                onChange={(e) => setNewPlan({ ...newPlan, featuresText: e.target.value })}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Profit per client:{" "}
                  <strong className="text-foreground">
                    {formatPaise(
                      (Number(newPlan.monthlyRupees || 0) - Number(newPlan.wholesaleRupees || 0)) *
                        100,
                      currency,
                    )}
                    /mo
                  </strong>
                </span>
                <Button
                  variant="hero"
                  size="sm"
                  disabled={busy || !newPlan.name.trim()}
                  onClick={() => void addPlan()}
                >
                  <Plus /> Add plan
                </Button>
              </div>
            </div>
          )}

          {plans.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No custom plans created yet. Add your first white-label package above!
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {plans.map((p) => {
                const margin =
                  p.monthly_price_paise > 0
                    ? Math.round(
                        ((p.monthly_price_paise - p.wholesale_cost_paise) / p.monthly_price_paise) *
                          1000,
                      ) / 10
                    : 0;
                return (
                  <article
                    key={p.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-5"
                  >
                    <div className="grid gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-semibold">{p.name}</h4>
                        {p.badge && <Badge variant="outline">{p.badge}</Badge>}
                      </div>
                      <p className="font-display text-2xl font-bold tabular-nums">
                        {formatPaise(p.monthly_price_paise, currency)}
                        <span className="text-xs font-normal text-muted-foreground">/mo</span>
                      </p>
                      {p.annual_price_paise > 0 && (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Annual: {formatPaise(p.annual_price_paise, currency)}/yr · {p.included_locations} location{p.included_locations === 1 ? "" : "s"}
                        </p>
                      )}
                      {p.description && (
                        <p className="text-xs text-muted-foreground">{p.description}</p>
                      )}
                      <p className="text-xs text-success tabular-nums">
                        Net profit:{" "}
                        {formatPaise(p.monthly_price_paise - p.wholesale_cost_paise, currency)}/mo (
                        {margin}% margin)
                      </p>
                      <ul className="mt-1 grid gap-1 text-xs text-muted-foreground">
                        {p.features.map((f) => (
                          <li key={f}>• {f}</li>
                        ))}
                      </ul>
                    </div>
                    {isAdmin && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="justify-self-end text-destructive"
                        onClick={() =>
                          void delPlanFn({ data: { groupId, id: p.id } })
                            .then(() => q.refetch())
                            .catch((e) => toast.error(errorMessage(e)))
                        }
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Tab 3: Sales Pipeline & Automated Outreach Pitch Generator */}
      {sub === "pipeline" && (
        <SectionCard
          title="Reseller Sales Pipeline & Pitch Generator"
          description="Track local business prospects, generate instant WhatsApp/email ROI pitches, and send pitches right from your agency portal."
        >
          {isAdmin && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-secondary/20 p-4">
              <h3 className="text-sm font-semibold">Add Prospect</h3>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <Input
                  placeholder="Business name *"
                  value={newLead.businessName}
                  onChange={(e) => setNewLead({ ...newLead, businessName: e.target.value })}
                />
                <Input
                  placeholder="Contact name"
                  value={newLead.contactName}
                  onChange={(e) => setNewLead({ ...newLead, contactName: e.target.value })}
                />
                <Input
                  placeholder="Contact email"
                  type="email"
                  value={newLead.contactEmail}
                  onChange={(e) => setNewLead({ ...newLead, contactEmail: e.target.value })}
                />
                <Input
                  placeholder="City"
                  value={newLead.city}
                  onChange={(e) => setNewLead({ ...newLead, city: e.target.value })}
                />
                <Input
                  placeholder="Category (e.g. Salon)"
                  value={newLead.category}
                  onChange={(e) => setNewLead({ ...newLead, category: e.target.value })}
                />
                <Input
                  placeholder="Est. MRR"
                  type="number"
                  value={newLead.monthlyRupees}
                  onChange={(e) => setNewLead({ ...newLead, monthlyRupees: e.target.value })}
                />
                <Input
                  placeholder="WhatsApp / phone"
                  value={newLead.contactPhone}
                  onChange={(e) => setNewLead({ ...newLead, contactPhone: e.target.value })}
                />
                <Button
                  variant="hero"
                  disabled={busy || !newLead.businessName.trim()}
                  onClick={() => void addLead()}
                >
                  <Plus /> Add lead
                </Button>
              </div>
              <Textarea
                rows={2}
                placeholder="Notes (e.g. follow-up date, current rating, pain points)…"
                value={newLead.notes}
                onChange={(e) => setNewLead({ ...newLead, notes: e.target.value })}
              />
            </div>
          )}

          {leads.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No reseller prospects yet. Add your first local business prospect above to generate
              &amp; send branded pitches!
            </p>
          ) : (
            <div className="grid gap-2.5">
              {leads.map((lead) => {
                const pitch = buildResellerPitch({
                  agencyName: agencyDisplay,
                  businessName: lead.business_name,
                  city: lead.city,
                  category: lead.category,
                  monthlyPricePaise: lead.estimated_mrr_paise,
                  currency,
                  contactName: lead.contact_name,
                });
                return (
                  <article
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{lead.business_name}</p>
                        <Badge variant="outline" className="tabular-nums text-xs">
                          {formatPaise(lead.estimated_mrr_paise, currency)}/mo
                        </Badge>
                        {lead.last_pitched_at && (
                          <span className="text-[11px] text-muted-foreground">
                            Pitched {new Date(lead.last_pitched_at).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {[lead.contact_name, lead.contact_email, lead.city, lead.category]
                          .filter(Boolean)
                          .join(" · ") || "No contact details yet"}
                      </p>
                      {lead.notes && (
                        <p className="mt-1 text-xs text-muted-foreground/90">{lead.notes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Stage for ${lead.business_name}`}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                        value={lead.stage}
                        disabled={!isAdmin}
                        onChange={(e) =>
                          void stageFn({
                            data: { groupId, id: lead.id, stage: e.target.value as ResellerStage },
                          }).then(() => q.refetch())
                        }
                      >
                        {RESELLER_STAGES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(pitch.whatsappText)
                            .then(() => toast.success("WhatsApp pitch copied!"))
                        }
                      >
                        <Copy className="size-3.5" /> Copy pitch
                      </Button>
                      {isAdmin && lead.contact_email && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() =>
                            void pitchFn({ data: { groupId, leadId: lead.id } })
                              .then((r) => {
                                toast.success(
                                  r.queued
                                    ? "Pitch email queued via BullMQ!"
                                    : r.fallbackUsed
                                      ? `Pitch email sent via ${r.provider?.toUpperCase() ?? "fallback"} provider!`
                                      : "Pitch email sent!",
                                );
                                void q.refetch();
                              })
                              .catch((e) =>
                                toast.error(
                                  `${e instanceof Error ? e.message : "Could not send pitch email"} Use Copy pitch instead.`,
                                ),
                              )
                          }
                        >
                          <Mail className="size-3.5" /> Email pitch
                        </Button>
                      )}
                      {isAdmin && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${lead.business_name}`}
                          onClick={() =>
                            void delLeadFn({ data: { groupId, id: lead.id } })
                              .then(() => q.refetch())
                              .catch((e) => toast.error(errorMessage(e)))
                          }
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
