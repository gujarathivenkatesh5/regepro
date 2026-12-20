import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  CalendarHeart,
  CheckCircle2,
  Filter,
  Loader2,
  MapPin,
  Megaphone,
  Pause,
  Play,
  Plus,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { SectionCard, Stat } from "@/components/manage/shared";
import { FOOTFALL_TEMPLATES, RADIUS_PRESETS } from "@/lib/footfall-rules";
import {
  evaluateGeofenceTest,
  getFootfallWorkspace,
  recordVerifiedVisit,
  saveAutomationRule,
  saveBranchZone,
  saveCustomerConsent,
  saveCustomerSegment,
  saveFootfallCampaign,
  seedIndianOccasions,
  sendCampaignNotification,
  updateFootfallCampaignStatus,
} from "@/lib/footfall.functions";

type EngineTab =
  | "overview"
  | "campaigns"
  | "proximity"
  | "occasions"
  | "segments"
  | "visits"
  | "automations"
  | "consent";

export function FootfallGrowthEngine({
  businessId,
  canWrite,
}: {
  businessId: string;
  canWrite: boolean;
}) {
  const [tab, setTab] = useState<EngineTab>("overview");
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getFootfallWorkspace);
  const saveZoneFn = useServerFn(saveBranchZone);
  const saveCampFn = useServerFn(saveFootfallCampaign);
  const campStatusFn = useServerFn(updateFootfallCampaignStatus);
  const visitFn = useServerFn(recordVerifiedVisit);
  const geoTestFn = useServerFn(evaluateGeofenceTest);
  const consentFn = useServerFn(saveCustomerConsent);
  const seedOccFn = useServerFn(seedIndianOccasions);
  const segFn = useServerFn(saveCustomerSegment);
  const ruleFn = useServerFn(saveAutomationRule);
  const sendCampFn = useServerFn(sendCampaignNotification);

  const q = useQuery({
    queryKey: ["footfall-engine", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const [campForm, setCampForm] = useState({
    templateKey: "nearby_customer",
    name: "Nearby Customer Campaign",
    offerTitle: "Special in-store benefit today",
    messageBody: "Welcome! You are near {{business_name}}. Visit today and enjoy {{offer}}.",
    radiusMeters: 500,
    branchId: "",
  });
  const [visitForm, setVisitForm] = useState({
    branchId: "",
    customerId: "",
    customerName: "",
    verificationMethod: "staff_scan" as
      "staff_scan" | "customer_qr" | "staff_assisted" | "appointment" | "pos_verified",
    campaignId: "",
    purchaseAmount: "",
  });
  const [zoneForm, setZoneForm] = useState({
    branchId: "",
    proximityEnabled: true,
    radiusMeters: 500,
    welcomeTitle: "Welcome! You are nearby",
    welcomeMessage: "Visit us today and enjoy your loyalty benefits.",
    loyaltyScope: "shared" as "shared" | "branch_only",
    maxAlertsPerWeek: 2,
  });
  const [geoSim, setGeoSim] = useState({
    branchId: "",
    customerId: "",
    lat: "17.3850",
    lng: "78.4867",
  });
  const [geoResult, setGeoResult] = useState<{
    distanceMeters: number;
    radiusMeters: number;
    decision: string;
  } | null>(null);
  const [segForm, setSegForm] = useState({
    name: "VIP Lapsed 30d",
    minVisits: "3",
    inactiveDays: "30",
    optedInOnly: true,
  });
  const [ruleForm, setRuleForm] = useState({
    name: "Win-back after 30 days",
    triggerKey: "inactive" as
      | "enrolled"
      | "first_visit"
      | "repeat_visit"
      | "reward_unlocked"
      | "reward_expiring"
      | "birthday"
      | "anniversary"
      | "inactive"
      | "membership_expiring"
      | "geofence_entry"
      | "referral_converted",
    inactiveDays: "30",
    actionType: "send_in_app" as
      "send_in_app" | "send_email" | "send_sms" | "send_whatsapp" | "issue_points" | "issue_stamps",
    message: "We miss seeing you! Visit us this week for a special loyalty perk.",
  });
  const [conForm, setConForm] = useState({
    customerId: "",
    promoEmail: false,
    promoSms: false,
    promoWhatsapp: false,
    promoPush: false,
    locationPermission: false,
    proximityMarketing: false,
    festivalMessages: true,
    birthday: "",
    anniversary: "",
  });

  async function run(fn: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast.success(okMsg);
      await q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  const d = q.data;
  const m = d?.metrics;
  const branches = d?.branches ?? [];
  const customers = d?.customers ?? [];
  const campaigns = d?.campaigns ?? [];

  function applyTemplate(key: string) {
    const t = FOOTFALL_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    setCampForm({
      ...campForm,
      templateKey: t.key,
      name: t.name,
      offerTitle: t.offer,
      messageBody: t.message,
    });
    setTab("campaigns");
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card p-5">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary">
            <Radio className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              Loyalty, Retention, Proximity &amp; Footfall Growth Engine
            </h2>
            <p className="text-xs text-muted-foreground">
              100% wallet-independent web loyalty core · Apple Wallet &amp; Google Wallet are
              optional delivery channels.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="border-success/40 bg-success/10 text-success">
          <ShieldCheck className="mr-1 size-3.5" /> Works without Wallet keys
        </Badge>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: "overview", label: "Overview & Insights", Icon: Sparkles },
            { id: "campaigns", label: "Campaigns (18)", Icon: Megaphone },
            { id: "proximity", label: "Proximity & Geofences", Icon: MapPin },
            { id: "occasions", label: "Festivals & Occasions", Icon: CalendarHeart },
            { id: "segments", label: "Segments", Icon: Filter },
            { id: "visits", label: "Verified Visits", Icon: Store },
            { id: "automations", label: "Automations", Icon: Zap },
            { id: "consent", label: "Consent & Channels", Icon: Bell },
          ] as const
        ).map(({ id, label, Icon }) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "default" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-3.5" /> {label}
          </Button>
        ))}
      </div>

      {q.isLoading && (
        <div className="grid place-items-center rounded-2xl border border-border bg-card py-10">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      )}
      {q.error && (
        <p role="alert" className="alert-clear-error rounded-xl border p-4 text-sm font-medium">
          {q.error instanceof Error ? q.error.message : "Could not load Footfall Growth Engine."}
        </p>
      )}

      {/* TAB 1: OVERVIEW & INSIGHTS */}
      {tab === "overview" && m && (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat
              label="Verified visits"
              value={m.verifiedVisits}
              hint={`${m.visitsLast7d} in last 7 days`}
            />
            <Stat
              label="Campaign-attributed"
              value={m.attributedVisits}
              hint="Verified visits linked to campaigns"
            />
            <Stat
              label="Active campaigns"
              value={m.activeCampaigns}
              hint={`${campaigns.length} total`}
            />
            <Stat label="Inactive 30d+" value={m.inactive30d} hint="Candidates for win-back" />
            <Stat
              label="Verified revenue"
              value={`₹${m.verifiedRevenue.toFixed(0)}`}
              hint="From POS/purchase amounts only"
            />
          </div>

          <SectionCard
            title="Footfall Growth Recommendations"
            description="Real-time insights computed from your actual visits, redemptions, and consent records — zero fabricated metrics."
          >
            {(d?.recommendations ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Record verified store visits or add customers to unlock personalized footfall
                recommendations.
              </p>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {d!.recommendations.map((rec) => (
                  <article
                    key={rec.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface-alt/70 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold">{rec.title}</p>
                        <Badge variant="outline" className="tabular-nums text-[11px]">
                          {rec.metric}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{rec.reason}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-fit"
                      onClick={() => applyTemplate(rec.templateKey)}
                    >
                      <Sparkles className="size-3.5 text-primary" /> Create campaign
                    </Button>
                  </article>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Branch-Wise Footfall Analytics"
            description="Compares verified physical visits, attributed visits, unique visitors, and verified revenue across locations."
          >
            {(d?.branchStats ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add branches under Organisation → Locations to compare branch footfall.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2">Branch</th>
                      <th className="text-right">Verified visits</th>
                      <th className="text-right">Attributed</th>
                      <th className="text-right">Unique visitors</th>
                      <th className="text-right">Verified revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d!.branchStats.map((b) => (
                      <tr key={b.branchId}>
                        <td className="py-2 font-medium">
                          {b.name}{" "}
                          {b.city && (
                            <span className="text-xs text-muted-foreground">· {b.city}</span>
                          )}
                        </td>
                        <td className="text-right tabular-nums">{b.verifiedVisits}</td>
                        <td className="text-right tabular-nums">{b.attributedVisits}</td>
                        <td className="text-right tabular-nums">{b.uniqueCustomers}</td>
                        <td className="text-right tabular-nums">₹{b.verifiedRevenue.toFixed(0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 2: FOOTFALL CAMPAIGNS (18 TEMPLATES) */}
      {tab === "campaigns" && (
        <SectionCard
          title="Footfall Growth Campaign Builder (18 Templates)"
          description="Launch measurable store-visit campaigns across one branch or all branches. Notifications respect consent and quiet hours."
        >
          <div className="mb-4 flex flex-wrap gap-1.5">
            {FOOTFALL_TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => applyTemplate(t.key)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${campForm.templateKey === t.key ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {t.name}
              </button>
            ))}
          </div>
          {canWrite && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-2">
              <div className="grid gap-1">
                <Label>Campaign name</Label>
                <Input
                  value={campForm.name}
                  onChange={(e) => setCampForm({ ...campForm, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label>Offer title</Label>
                <Input
                  value={campForm.offerTitle}
                  onChange={(e) => setCampForm({ ...campForm, offerTitle: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label>Target branch</Label>
                <select
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={campForm.branchId}
                  onChange={(e) => setCampForm({ ...campForm, branchId: e.target.value })}
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label>Proximity radius (metres)</Label>
                <select
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={campForm.radiusMeters}
                  onChange={(e) =>
                    setCampForm({ ...campForm, radiusMeters: Number(e.target.value) })
                  }
                >
                  {RADIUS_PRESETS.map((r) => (
                    <option key={r} value={r}>
                      {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1 md:col-span-2">
                <Label>
                  Message template (supports {"{{customer_name}}"}, {"{{business_name}}"},{" "}
                  {"{{branch_name}}"}, {"{{offer}}"})
                </Label>
                <Textarea
                  rows={2}
                  value={campForm.messageBody}
                  onChange={(e) => setCampForm({ ...campForm, messageBody: e.target.value })}
                />
              </div>
              <Button
                variant="hero"
                className="w-fit"
                disabled={busy || !campForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      saveCampFn({
                        data: {
                          businessId,
                          templateKey: campForm.templateKey,
                          name: campForm.name.trim(),
                          branchId: campForm.branchId || null,
                          radiusMeters: campForm.radiusMeters,
                          offerTitle: campForm.offerTitle,
                          messageBody: campForm.messageBody,
                          channels: ["in_app", "email"],
                          status: "active",
                        },
                      }).then(() => undefined),
                    "Footfall campaign activated!",
                  )
                }
              >
                <Megaphone className="size-4" /> Activate campaign
              </Button>
            </div>
          )}
          <div className="grid gap-2.5">
            {campaigns.map((c) => (
              <article
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{c.name}</p>
                    <Badge
                      variant={c.status === "active" ? "default" : "secondary"}
                      className="capitalize"
                    >
                      {c.status}
                    </Badge>
                    {c.radius_meters && (
                      <Badge variant="outline" className="text-[11px] tabular-nums">
                        {c.radius_meters}m zone
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{c.offer_title}</p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          sendCampFn({
                            data: { businessId, campaignId: c.id, channel: "in_app" },
                          }).then((r) => {
                            toast.success(`Sent ${r.sentOrQueued} in-app notice(s)`);
                          }),
                        )
                      }
                    >
                      <Send className="size-3.5" /> Send in-app
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          sendCampFn({
                            data: { businessId, campaignId: c.id, channel: "email" },
                          }).then((r) => {
                            toast.success(
                              `Queued ${r.sentOrQueued} email(s); ${r.suppressed} suppressed`,
                            );
                          }),
                        )
                      }
                    >
                      Email opted-in
                    </Button>
                    {c.status === "active" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void run(
                            () =>
                              campStatusFn({
                                data: { businessId, id: c.id, status: "paused" },
                              }).then(() => undefined),
                            "Campaign paused",
                          )
                        }
                      >
                        <Pause className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void run(
                            () =>
                              campStatusFn({
                                data: { businessId, id: c.id, status: "active" },
                              }).then(() => undefined),
                            "Campaign resumed",
                          )
                        }
                      >
                        <Play className="size-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </article>
            ))}
            {campaigns.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Pick any template above to create your first footfall campaign.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 3: PROXIMITY & GEOFENCES */}
      {tab === "proximity" && (
        <SectionCard
          title="Proximity Marketing & Geofence Evaluator"
          description="Standard websites cannot run background geolocation. Alerts fire only via native apps with OS permission, active foreground web permission, or Wallet pass location support — and always check consent, quiet hours, and weekly caps."
        >
          <div className="alert-clear-warning mb-4 rounded-xl border p-3.5 text-xs font-medium">
            <strong>Honest geolocation guarantee:</strong> Geofence entries never count as verified
            store visits, and customers without explicit location permission &amp; proximity consent
            are always suppressed.
          </div>
          {canWrite && branches.length > 0 && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-3">
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={zoneForm.branchId || branches[0]?.id || ""}
                onChange={(e) => setZoneForm({ ...zoneForm, branchId: e.target.value })}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={zoneForm.radiusMeters}
                onChange={(e) => setZoneForm({ ...zoneForm, radiusMeters: Number(e.target.value) })}
              >
                {RADIUS_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    Radius: {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={zoneForm.loyaltyScope}
                onChange={(e) =>
                  setZoneForm({
                    ...zoneForm,
                    loyaltyScope: e.target.value as "shared" | "branch_only",
                  })
                }
              >
                <option value="shared">Shared across all branches</option>
                <option value="branch_only">Restricted to this branch</option>
              </select>
              <Input
                className="md:col-span-2"
                placeholder="Welcome message"
                value={zoneForm.welcomeMessage}
                onChange={(e) => setZoneForm({ ...zoneForm, welcomeMessage: e.target.value })}
              />
              <label className="flex items-center justify-between rounded-lg border border-border bg-card px-3 text-xs">
                <span>Proximity active</span>
                <Switch
                  checked={zoneForm.proximityEnabled}
                  onCheckedChange={(c) => setZoneForm({ ...zoneForm, proximityEnabled: c })}
                />
              </label>
              <Button
                variant="hero"
                className="w-fit"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      saveZoneFn({
                        data: {
                          businessId,
                          ...zoneForm,
                          branchId: zoneForm.branchId || branches[0]?.id || "",
                        },
                      }).then(() => undefined),
                    "Branch geofence zone saved!",
                  )
                }
              >
                Save zone
              </Button>
            </div>
          )}

          {branches.length > 0 && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border bg-card p-4 md:grid-cols-5">
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={geoSim.branchId || branches[0]?.id || ""}
                onChange={(e) => setGeoSim({ ...geoSim, branchId: e.target.value })}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={geoSim.customerId}
                onChange={(e) => setGeoSim({ ...geoSim, customerId: e.target.value })}
              >
                <option value="">Any / anonymous</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Latitude"
                value={geoSim.lat}
                onChange={(e) => setGeoSim({ ...geoSim, lat: e.target.value })}
              />
              <Input
                placeholder="Longitude"
                value={geoSim.lng}
                onChange={(e) => setGeoSim({ ...geoSim, lng: e.target.value })}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    geoTestFn({
                      data: {
                        businessId,
                        branchId: geoSim.branchId || branches[0]?.id || "",
                        customerId: geoSim.customerId || null,
                        lat: Number(geoSim.lat),
                        lng: Number(geoSim.lng),
                        source: "manual_test",
                      },
                    }).then((r) => {
                      setGeoResult(r);
                    }),
                  )
                }
              >
                Test geofence gate
              </Button>
              {geoResult && (
                <p className="md:col-span-5 text-xs font-medium">
                  Distance: <span className="tabular-nums">{geoResult.distanceMeters}m</span> (zone{" "}
                  {geoResult.radiusMeters}m) → Decision:{" "}
                  <Badge variant={geoResult.decision === "eligible" ? "default" : "secondary"}>
                    {geoResult.decision}
                  </Badge>
                </p>
              )}
            </div>
          )}

          <ul className="divide-y divide-border text-xs">
            {(d?.geofenceEvents ?? []).slice(0, 10).map((ev) => (
              <li key={ev.id} className="flex items-center justify-between py-2">
                <span>
                  {ev.source} · {ev.distance_meters}m away
                </span>
                <Badge variant={ev.decision === "eligible" ? "default" : "outline"}>
                  {ev.decision}
                </Badge>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {/* TAB 4: FESTIVALS & OCCASIONS */}
      {tab === "occasions" && (
        <SectionCard
          title="Special Occasion & Indian Festival Calendar"
          description="Editable festival and occasion wishes respecting customer festival opt-in preferences."
          actions={
            canWrite ? (
              <Button
                size="sm"
                variant="hero"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    seedOccFn({ data: { businessId } }).then((r) => {
                      toast.success(`Added ${r.added} Indian festival occasion(s)!`);
                    }),
                  )
                }
              >
                <Plus /> Load Indian festivals
              </Button>
            ) : undefined
          }
        >
          <div className="grid gap-2 md:grid-cols-2">
            {(d?.occasions ?? []).map((o) => (
              <article
                key={o.id}
                className="rounded-xl border border-border bg-surface-alt/60 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-sm">{o.name}</p>
                  <Badge variant="outline" className="tabular-nums text-[11px]">
                    {String(o.day).padStart(2, "0")}/{String(o.month).padStart(2, "0")}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{o.message_template}</p>
                {o.reward_offer && (
                  <p className="mt-1 text-xs font-medium text-primary">Offer: {o.reward_offer}</p>
                )}
              </article>
            ))}
          </div>
          {(d?.occasions ?? []).length === 0 && (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Click &ldquo;Load Indian festivals&rdquo; to populate the editable occasion calendar.
            </p>
          )}
        </SectionCard>
      )}

      {/* TAB 5: SEGMENTS */}
      {tab === "segments" && (
        <SectionCard
          title="Dynamic Customer Segments"
          description="Build reusable multi-condition targeting audiences for retention and footfall campaigns."
        >
          {canWrite && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-5">
              <Input
                placeholder="Segment name"
                value={segForm.name}
                onChange={(e) => setSegForm({ ...segForm, name: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Min visits"
                value={segForm.minVisits}
                onChange={(e) => setSegForm({ ...segForm, minVisits: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Inactive days"
                value={segForm.inactiveDays}
                onChange={(e) => setSegForm({ ...segForm, inactiveDays: e.target.value })}
              />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={segForm.optedInOnly}
                  onChange={(e) => setSegForm({ ...segForm, optedInOnly: e.target.checked })}
                />{" "}
                Opted-in only
              </label>
              <Button
                variant="hero"
                disabled={busy || !segForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      segFn({
                        data: {
                          businessId,
                          name: segForm.name.trim(),
                          minVisits: segForm.minVisits ? Number(segForm.minVisits) : null,
                          inactiveDays: segForm.inactiveDays ? Number(segForm.inactiveDays) : null,
                          optedInOnly: segForm.optedInOnly,
                        },
                      }).then(() => undefined),
                    "Segment saved!",
                  )
                }
              >
                Save segment
              </Button>
            </div>
          )}
          <div className="grid gap-2 md:grid-cols-3">
            {(d?.segments ?? []).map((s) => (
              <article key={s.id} className="rounded-xl border border-border bg-card p-3.5 text-xs">
                <p className="text-sm font-semibold">{s.name}</p>
                <p className="mt-1 text-muted-foreground">{JSON.stringify(s.rules)}</p>
              </article>
            ))}
          </div>
        </SectionCard>
      )}

      {/* TAB 6: VERIFIED VISITS */}
      {tab === "visits" && (
        <SectionCard
          title="Verified Physical Store Visits"
          description="Every check-in records verification method, branch, staff member, and optional campaign/purchase attribution."
        >
          {canWrite && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-6">
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={visitForm.customerId}
                onChange={(e) => setVisitForm({ ...visitForm, customerId: e.target.value })}
              >
                <option value="">Walk-in guest</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Guest name"
                value={visitForm.customerName}
                onChange={(e) => setVisitForm({ ...visitForm, customerName: e.target.value })}
              />
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={visitForm.branchId}
                onChange={(e) => setVisitForm({ ...visitForm, branchId: e.target.value })}
              >
                <option value="">Main store</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={visitForm.verificationMethod}
                onChange={(e) =>
                  setVisitForm({
                    ...visitForm,
                    verificationMethod: e.target.value as
                      | "staff_scan"
                      | "customer_qr"
                      | "staff_assisted"
                      | "appointment"
                      | "pos_verified",
                  })
                }
              >
                <option value="staff_scan">Staff QR scan</option>
                <option value="customer_qr">Customer QR scan</option>
                <option value="staff_assisted">Staff check-in</option>
                <option value="appointment">Appointment</option>
                <option value="pos_verified">POS verified</option>
              </select>
              <Input
                type="number"
                placeholder="Bill amount ₹"
                value={visitForm.purchaseAmount}
                onChange={(e) => setVisitForm({ ...visitForm, purchaseAmount: e.target.value })}
              />
              <Button
                variant="hero"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      visitFn({
                        data: {
                          businessId,
                          branchId: visitForm.branchId || null,
                          customerId: visitForm.customerId || null,
                          customerName: visitForm.customerName.trim(),
                          verificationMethod: visitForm.verificationMethod,
                          campaignId: visitForm.campaignId || null,
                          purchaseAmount: visitForm.purchaseAmount
                            ? Number(visitForm.purchaseAmount)
                            : null,
                        },
                      }).then(() =>
                        setVisitForm({ ...visitForm, customerName: "", purchaseAmount: "" }),
                      ),
                    "Verified visit logged!",
                  )
                }
              >
                <CheckCircle2 className="size-3.5" /> Check in
              </Button>
            </div>
          )}
          <ul className="divide-y divide-border text-xs">
            {(d?.visits ?? []).slice(0, 15).map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>{v.customer_name || "Guest"}</strong> ·{" "}
                  {v.verification_method.replace(/_/g, " ")}{" "}
                  {v.purchase_amount ? `· ₹${v.purchase_amount}` : ""}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {new Date(v.visited_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {/* TAB 7: AUTOMATION RULES */}
      {tab === "automations" && (
        <SectionCard
          title="Event-Based Retention Automation Rules"
          description="Configure automated journeys (welcome, first visit, inactive win-back, birthday, anniversary, reward expiry, geofence entry)."
        >
          {canWrite && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-4">
              <Input
                placeholder="Rule name"
                value={ruleForm.name}
                onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
              />
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={ruleForm.triggerKey}
                onChange={(e) =>
                  setRuleForm({
                    ...ruleForm,
                    triggerKey: e.target.value as typeof ruleForm.triggerKey,
                  })
                }
              >
                <option value="enrolled">Customer enrolled</option>
                <option value="first_visit">First visit</option>
                <option value="repeat_visit">Repeat visit</option>
                <option value="reward_unlocked">Reward unlocked</option>
                <option value="reward_expiring">Reward expiring</option>
                <option value="birthday">Birthday approaching</option>
                <option value="anniversary">Anniversary approaching</option>
                <option value="inactive">Customer inactive</option>
                <option value="membership_expiring">Membership expiring</option>
                <option value="geofence_entry">Geofence entry</option>
                <option value="referral_converted">Referral converted</option>
              </select>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={ruleForm.actionType}
                onChange={(e) =>
                  setRuleForm({
                    ...ruleForm,
                    actionType: e.target.value as typeof ruleForm.actionType,
                  })
                }
              >
                <option value="send_in_app">Send in-app notification</option>
                <option value="send_email">Send email</option>
                <option value="send_sms">Send SMS (when connected)</option>
                <option value="send_whatsapp">Send WhatsApp (when connected)</option>
                <option value="issue_points">Issue bonus points</option>
                <option value="issue_stamps">Issue bonus stamps</option>
              </select>
              <Button
                variant="hero"
                disabled={busy || !ruleForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      ruleFn({
                        data: {
                          businessId,
                          name: ruleForm.name.trim(),
                          triggerKey: ruleForm.triggerKey,
                          inactiveDays:
                            ruleForm.triggerKey === "inactive"
                              ? Number(ruleForm.inactiveDays) || 30
                              : null,
                          actionType: ruleForm.actionType,
                          message: ruleForm.message,
                        },
                      }).then(() => undefined),
                    "Automation rule created!",
                  )
                }
              >
                <Activity className="size-3.5" /> Add rule
              </Button>
            </div>
          )}
          <div className="grid gap-2">
            {(d?.automationRules ?? []).map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-sm">{r.name}</p>
                  <p className="text-muted-foreground">
                    When: {r.trigger_key} → {r.action_type}
                  </p>
                </div>
                <Badge variant={r.enabled ? "default" : "secondary"}>
                  {r.enabled ? "Active" : "Off"}
                </Badge>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* TAB 8: CONSENT & NOTIFICATION CHANNELS */}
      {tab === "consent" && d && (
        <div className="grid gap-4">
          <SectionCard
            title="Channel & Wallet Integration Status"
            description="Missing external providers or Wallet credentials never block core web loyalty operations."
          >
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              {Object.entries(d.channels).map(([ch, info]) => (
                <div
                  key={ch}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-alt/60 p-3 text-xs"
                >
                  <span className="capitalize font-medium">{ch.replace(/_/g, " ")}</span>
                  <Badge variant={info.configured ? "default" : "outline"}>
                    {info.configured ? "Ready" : "Optional"}
                  </Badge>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Customer Consent & Occasion Dates"
            description="Privacy-first explicit opt-in tracking aligned with Indian TRAI & WhatsApp messaging requirements."
          >
            {canWrite && customers.length > 0 && (
              <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
                <div className="grid gap-2 md:grid-cols-3">
                  <select
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={conForm.customerId || customers[0]?.id || ""}
                    onChange={(e) => setConForm({ ...conForm, customerId: e.target.value })}
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="date"
                    aria-label="Birthday"
                    value={conForm.birthday}
                    onChange={(e) => setConForm({ ...conForm, birthday: e.target.value })}
                  />
                  <Input
                    type="date"
                    aria-label="Anniversary"
                    value={conForm.anniversary}
                    onChange={(e) => setConForm({ ...conForm, anniversary: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoEmail}
                      onChange={(e) => setConForm({ ...conForm, promoEmail: e.target.checked })}
                    />{" "}
                    Promo email
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoSms}
                      onChange={(e) => setConForm({ ...conForm, promoSms: e.target.checked })}
                    />{" "}
                    Promo SMS
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoWhatsapp}
                      onChange={(e) => setConForm({ ...conForm, promoWhatsapp: e.target.checked })}
                    />{" "}
                    Promo WhatsApp
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.locationPermission}
                      onChange={(e) =>
                        setConForm({ ...conForm, locationPermission: e.target.checked })
                      }
                    />{" "}
                    Location permission
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.proximityMarketing}
                      onChange={(e) =>
                        setConForm({ ...conForm, proximityMarketing: e.target.checked })
                      }
                    />{" "}
                    Proximity offers
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.festivalMessages}
                      onChange={(e) =>
                        setConForm({ ...conForm, festivalMessages: e.target.checked })
                      }
                    />{" "}
                    Festival wishes
                  </label>
                </div>
                <Button
                  variant="hero"
                  className="w-fit"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        consentFn({
                          data: {
                            businessId,
                            ...conForm,
                            customerId: conForm.customerId || customers[0]?.id || "",
                            birthday: conForm.birthday || null,
                            anniversary: conForm.anniversary || null,
                          },
                        }).then(() => undefined),
                      "Customer consent saved!",
                    )
                  }
                >
                  Save consent
                </Button>
              </div>
            )}
            <ul className="mt-4 divide-y divide-border text-xs">
              {(d.notifications ?? []).slice(0, 10).map((n) => (
                <li key={n.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate">
                    <strong>{n.channel}</strong> · {n.recipient} · {n.subject}
                  </span>
                  <Badge
                    variant={
                      n.status === "sent" || n.status === "delivered"
                        ? "default"
                        : n.status === "failed"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {n.status}
                  </Badge>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
