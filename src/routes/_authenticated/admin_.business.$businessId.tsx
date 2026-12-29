import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, CreditCard, Gauge, Loader2, ShieldCheck, Trash2, Users } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { BusinessIdentifiers } from "@/components/ids/BusinessIdentifiers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { BusinessAccountControl } from "@/components/admin/BusinessAccountControl";
import { errorMessage } from "@/lib/db";
import { formatInr } from "@/lib/billing-rules";
import { FEATURE_KEYS, LIMIT_KEYS, meter } from "@/lib/entitlements";
import { businessPlanAdmin, saveBusinessOverride } from "@/lib/plans-admin.functions";

export const Route = createFileRoute("/_authenticated/admin_/business/$businessId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Business control — ReviewGeniePro Admin" },
      {
        name: "description",
        content:
          "Plan, custom plan, limits, features, usage, payments, staff and activity for one business.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Business control — ReviewGeniePro Admin" },
      {
        property: "og:description",
        content:
          "Plan, custom plan, limits, features, usage, payments, staff and activity for one business.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BusinessControlPage,
});

type Ent = {
  features: Record<string, boolean>;
  limits: Record<string, number | null>;
  usage: Record<string, number>;
  plan_name: string;
  expires_at: string | null;
};
const toIso = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : null);

function accountBadgeVariant(status: string): "success" | "warning" | "destructive" | "secondary" {
  if (status === "active") return "success";
  if (status === "pending") return "warning";
  if (status === "suspended") return "destructive";
  return "secondary";
}

function subscriptionBadgeVariant(status: string): "success" | "warning" | "destructive" | "secondary" {
  if (status === "active") return "success";
  if (status === "demo") return "warning";
  if (status === "expired") return "destructive";
  return "secondary";
}

function paymentBadgeVariant(status: string): "success" | "warning" | "destructive" | "secondary" {
  if (status === "paid") return "success";
  if (status === "pending") return "warning";
  if (status === "failed") return "destructive";
  return "secondary";
}

function BusinessControlPage() {
  const { businessId } = Route.useParams();
  const qc = useQueryClient();
  const get = useServerFn(businessPlanAdmin);
  const saveOv = useServerFn(saveBusinessOverride);
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-business", businessId],
    queryFn: () => get({ data: { businessId } }),
  });
  const [ov, setOv] = useState({
    kind: "limit" as "limit" | "feature",
    key: "staff",
    value: "",
    unlimited: false,
    enabled: true,
    until: "",
    reason: "",
  });
  const reload = () => {
    void qc.invalidateQueries({ queryKey: ["admin-business", businessId] });
  };
  async function run(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  if (isLoading)
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <Loader2 className="animate-spin" />
        </main>
      </div>
    );
  if (error || !data)
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <p className="text-destructive">{errorMessage(error)}</p>
        </main>
      </div>
    );
  const b = data.business;
  const a = data.assignment;
  const ent = data.entitlements as unknown as Ent | null;
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-8">
        <Link
          to="/admin"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Admin dashboard
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">{b.name || "Unnamed business"}</h1>
            <BusinessIdentifiers id={b.id} bid={b.bid} compact />
            <p className="break-words font-mono text-sm text-muted-foreground">
              {[b.city, b.state].filter(Boolean).join(", ") || "—"} · {b.phone || "no phone"} ·{" "}
              <span className="break-all">{b.business_email || "no email"}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant={accountBadgeVariant(b.account_status)}>{b.account_status}</Badge>
            <Badge variant={subscriptionBadgeVariant(b.subscription_status)}>
              Subscription: {b.subscription_status}
            </Badge>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Account status, setup state, subscription, plan management, and owner login are all
          managed together below. View-As lives in Admin → Directory &amp; View-As.
        </p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Plan in force"
            value={ent?.plan_name ?? a?.plan_id ?? "trial"}
            hint={
              a?.expires_at
                ? `Ends ${new Date(a.expires_at).toLocaleDateString("en-IN")}`
                : "No end date"
            }
          />
          <Stat
            label="Paid until"
            value={b.paid_until ? new Date(b.paid_until).toLocaleDateString("en-IN") : "—"}
          />
          <Stat
            label="Staff (active)"
            value={`${data.staff.filter((s) => s.status !== "revoked").length}${ent?.limits["staff"] != null ? ` / ${ent.limits["staff"]}` : ""}`}
          />
          <Stat
            label="Payments"
            value={formatInr(
              data.payments
                .filter((p) => p.status === "paid")
                .reduce((s, p) => s + p.amount_paise, 0),
            )}
          />
        </div>

        <Tabs defaultValue="account" className="grid gap-4">
          <div className="overflow-x-auto pb-1">
            <TabsList className="min-w-full sm:min-w-0">
              <TabsTrigger value="account">
                <ShieldCheck className="size-3.5" /> Account &amp; Plan
              </TabsTrigger>
              <TabsTrigger value="limits">
                <Gauge className="size-3.5" /> Usage &amp; Limits
              </TabsTrigger>
              <TabsTrigger value="billing">
                <CreditCard className="size-3.5" /> Billing &amp; Payments ({data.payments.length})
              </TabsTrigger>
              <TabsTrigger value="staff">
                <Users className="size-3.5" /> Staff &amp; Activity ({data.staff.length})
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="account" className="mt-0 grid gap-4">
            <BusinessAccountControl businessId={businessId} onSaved={reload} />
          </TabsContent>

          <TabsContent value="limits" className="mt-0 grid gap-4">
            {ent && (
              <SectionCard
                title="Usage & access"
                description="What this business can use right now, after overrides and plan."
              >
            <div className="grid gap-3 sm:grid-cols-2">
              {LIMIT_KEYS.filter((l) => l.key in ent.usage).map((l) => {
                const m = meter(ent.usage[l.key] ?? 0, ent.limits[l.key] ?? null);
                return (
                  <div key={l.key} className="grid gap-1 text-sm">
                    <div className="flex justify-between">
                      <span>{l.label}</span>
                      <span className="text-muted-foreground">{m.label}</span>
                    </div>
                    {m.limit !== null && <Progress value={m.percent} />}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {FEATURE_KEYS.map((f) => (
                <StatusBadge
                  key={f.key}
                  value={ent.features[f.key] ? "active" : "inactive"}
                  label={f.label}
                />
              ))}
            </div>
          </SectionCard>
        )}

        <SectionCard
          title="Limits for this business"
          description="Raise or lower one limit, optionally until a date. Lowering a limit never removes existing staff or data. Feature, AI and integration switches are changed in Access Control."
          actions={
            <Button size="sm" variant="glass" asChild>
              <Link to="/admin" search={{ tab: "access", business: businessId }}>
                Open in Access Control
              </Link>
            </Button>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2 sm:items-end lg:grid-cols-3">
            <select
              aria-label="Override type"
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              value={ov.kind}
              onChange={(e) =>
                setOv({
                  ...ov,
                  kind: e.target.value as "limit" | "feature",
                  key: e.target.value === "limit" ? "staff" : "ai",
                })
              }
            >
              <option value="limit">Limit</option>
              <option value="feature">Feature</option>
            </select>
            <select
              aria-label="Which"
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              value={ov.key}
              onChange={(e) => setOv({ ...ov, key: e.target.value })}
            >
              {(ov.kind === "limit" ? LIMIT_KEYS : FEATURE_KEYS).map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
            {ov.kind === "limit" ? (
              <div className="flex items-center gap-2">
                <Input
                  aria-label="New limit"
                  inputMode="numeric"
                  disabled={ov.unlimited}
                  value={ov.value}
                  onChange={(e) => setOv({ ...ov, value: e.target.value })}
                />
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={ov.unlimited}
                    onChange={(e) => setOv({ ...ov, unlimited: e.target.checked })}
                  />
                  ∞
                </label>
              </div>
            ) : (
              <select
                aria-label="On or off"
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
                value={ov.enabled ? "on" : "off"}
                onChange={(e) => setOv({ ...ov, enabled: e.target.value === "on" })}
              >
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            )}
            <Input
              aria-label="Until (optional)"
              type="date"
              value={ov.until}
              onChange={(e) => setOv({ ...ov, until: e.target.value })}
            />
            <Input
              aria-label="Reason"
              placeholder="Reason"
              maxLength={300}
              value={ov.reason}
              onChange={(e) => setOv({ ...ov, reason: e.target.value })}
            />
            <Button
              variant="hero"
              onClick={() =>
                void run(
                  () =>
                    saveOv({
                      data: {
                        businessId,
                        kind: ov.kind,
                        key: ov.key,
                        valueInt:
                          ov.kind === "limit" && !ov.unlimited && ov.value.trim()
                            ? Math.max(0, Math.floor(Number(ov.value)))
                            : null,
                        unlimited: ov.kind === "limit" && ov.unlimited,
                        enabled: ov.kind === "feature" ? ov.enabled : null,
                        reason: ov.reason,
                        expiresAt: toIso(ov.until),
                      },
                    }),
                  "Override saved",
                )
              }
            >
              Save
            </Button>
          </div>
          {data.overrides.length > 0 && (
            <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <tbody>
                {data.overrides.map((o) => {
                  const expired = o.expires_at && Date.parse(o.expires_at) <= Date.now();
                  return (
                    <tr key={o.id} className="border-t border-border">
                      <td className="py-1.5">
                        {o.kind === "limit"
                          ? LIMIT_KEYS.find((l) => l.key === o.key)?.label
                          : (FEATURE_KEYS.find((f) => f.key === o.key)?.label ?? o.key)}
                      </td>
                      <td>
                        {o.kind === "limit"
                          ? o.unlimited
                            ? "Unlimited"
                            : o.value_int
                          : o.enabled
                            ? "On"
                            : "Off"}
                      </td>
                      <td className="text-xs text-muted-foreground">
                        {o.expires_at
                          ? `${expired ? "Ended" : "Until"} ${new Date(o.expires_at).toLocaleDateString("en-IN")}`
                          : "No end"}
                        {o.reason ? ` · ${o.reason}` : ""}
                      </td>
                      <td className="text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove override"
                          onClick={() =>
                            void run(
                              () =>
                                saveOv({
                                  data: {
                                    businessId,
                                    kind: o.kind as "limit" | "feature",
                                    key: o.key,
                                    remove: true,
                                  },
                                }),
                              "Override removed",
                            )
                          }
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
          </SectionCard>
          </TabsContent>

          <TabsContent value="billing" className="mt-0 grid gap-4 lg:grid-cols-2">
          <SectionCard title="Subscription history">
            {data.history.length ? (
              <ul className="grid gap-1 text-sm">
                {data.history.map((h) => (
                  <li key={h.id} className="flex min-w-0 flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {h.action}
                      {h.plan_id ? ` · ${h.plan_id}` : ""}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {new Date(h.created_at).toLocaleString("en-IN")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No changes yet.</p>
            )}
          </SectionCard>
          <SectionCard title="Payments">
            {data.payments.length ? (
              <ul className="grid gap-1 text-sm">
                {data.payments.map((p) => (
                  <li key={p.id} className="flex min-w-0 flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {new Date(p.created_at).toLocaleDateString("en-IN")} · {p.plan_id} ·{" "}
                      {p.months}m
                    </span>
                    <span className="shrink-0">
                      {formatInr(p.amount_paise)}{" "}
                      <Badge variant={paymentBadgeVariant(p.status)}>{p.status}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No payments.</p>
            )}
          </SectionCard>
          </TabsContent>

          <TabsContent value="staff" className="mt-0 grid gap-4 lg:grid-cols-2">
          <SectionCard title="Staff">
            {data.staff.length ? (
              <ul className="grid gap-1 text-sm">
                {data.staff.map((s) => (
                  <li key={s.id} className="flex min-w-0 flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">{s.full_name}</span>
                    <StatusBadge
                      value={s.status === "active" ? "active" : "inactive"}
                      label={s.status}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No staff.</p>
            )}
          </SectionCard>
          <SectionCard title="Recent activity">
            {data.activity.length ? (
              <ul className="grid gap-1 text-sm">
                {data.activity.map((x) => (
                  <li key={x.id} className="flex min-w-0 flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">{x.action}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {new Date(x.created_at).toLocaleString("en-IN")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No activity.</p>
            )}
          </SectionCard>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
