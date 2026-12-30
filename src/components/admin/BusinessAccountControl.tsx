import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CalendarPlus,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  UserMinus,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { PlanEditor } from "@/components/plans/PlansAdminPanel";
import { PasswordOnce, type CredentialMailMeta } from "@/components/admin/OwnerAccountDialog";
import {
  ACCOUNT_STATUSES,
  EMAIL_RE,
  type AccountStatus,
  type SubscriptionStatus,
} from "@/lib/review-rules";
import { isMobileLoginEmail } from "@/lib/account-rules";
import { errorMessage } from "@/lib/db";
import { newPlanId } from "@/lib/entitlements";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import {
  createOwnerAccount,
  removeOwnerAccess,
  resetOwnerPassword,
  setCredentialsDelivered,
  updateOwnerAccount,
} from "@/lib/admin.functions";
import {
  assignBusinessPlan,
  businessPlanAdmin,
  updateBusinessControlState,
} from "@/lib/plans-admin.functions";
import { supabase } from "@/integrations/supabase/client";

const toIso = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : null);

/**
 * Single merged control surface for one business:
 * Subscription status & setup state, Plan management, and Owner login — zero duplicates.
 */
export function BusinessAccountControl({
  businessId,
  onSaved,
}: {
  businessId: string;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: isMasterAdmin } = useIsAdmin(user?.id);
  const get = useServerFn(businessPlanAdmin);
  const saveState = useServerFn(updateBusinessControlState);
  const assign = useServerFn(assignBusinessPlan);
  const createOwner = useServerFn(createOwnerAccount);
  const updateOwner = useServerFn(updateOwnerAccount);
  const resetOwner = useServerFn(resetOwnerPassword);
  const removeOwner = useServerFn(removeOwnerAccess);
  const delivered = useServerFn(setCredentialsDelivered);

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-business", businessId],
    queryFn: () => get({ data: { businessId } }),
  });

  const [stateDraft, setStateDraft] = useState<{
    setupCompleted: boolean;
    accountStatus: AccountStatus;
    subscriptionStatus: SubscriptionStatus;
    demoEndDate: string;
  } | null>(null);
  const [planDraft, setPlanDraft] = useState<{
    planId: string;
    until: string;
    interval: "month" | "year" | "custom" | "none";
    price: string;
  } | null>(null);
  const [ownerDraft, setOwnerDraft] = useState<{
    fullName: string;
    email: string;
    mobile: string;
  } | null>(null);
  const [initialPassword, setInitialPassword] = useState("");
  const [sendOwnerMail, setSendOwnerMail] = useState(true);
  const [legacyEmailDraft, setLegacyEmailDraft] = useState<string | null>(null);
  const [shown, setShown] = useState<({ password: string; login: string } & CredentialMailMeta) | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-business", businessId] }),
      qc.invalidateQueries({ queryKey: ["admin-businesses"] }),
    ]);
    onSaved?.();
  };

  async function run(fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await reload();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) {
    return (
      <div className="grid place-items-center py-8">
        <Loader2 className="size-5 animate-spin text-primary" />
      </div>
    );
  }
  if (error || !data) {
    return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  }

  const b = data.business as typeof data.business & { setup_completed?: boolean };
  const a = data.assignment;
  const account = data.ownerAccount;

  const st = stateDraft ?? {
    setupCompleted: !!b.setup_completed,
    accountStatus: b.account_status as AccountStatus,
    subscriptionStatus: b.subscription_status as SubscriptionStatus,
    demoEndDate: b.demo_end_date ?? "",
  };

  const pl = planDraft ?? {
    planId: a?.plan_id ?? "trial",
    until: a?.expires_at ? a.expires_at.slice(0, 10) : "",
    interval: (a?.billing_interval ?? "month") as "month" | "year" | "custom" | "none",
    price: a?.custom_price == null ? "" : String(a.custom_price),
  };

  const ow = ownerDraft ?? {
    fullName: account?.full_name ?? "",
    email:
      account && !isMobileLoginEmail(account.login_email)
        ? account.login_email
        : data.ownerEmail || "",
    mobile: account?.mobile ?? "",
  };

  const legacyEmail = legacyEmailDraft ?? data.ownerEmail;

  return (
    <div className="grid min-w-0 max-w-full grid-cols-1 gap-4">
      {/* 1. Subscription & Setup State */}
      <SectionCard
        title="Subscription & setup state"
        description="Account status, onboarding setup flag, and subscription/demo status for this business."
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">Setup completed</span>
            <Switch
              className="shrink-0"
              checked={st.setupCompleted}
              onCheckedChange={(v) => setStateDraft({ ...st, setupCompleted: v })}
            />
          </label>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-acc-${businessId}`}>Account status</Label>
            <select
              id={`bac-acc-${businessId}`}
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm capitalize"
              value={st.accountStatus}
              onChange={(e) =>
                setStateDraft({ ...st, accountStatus: e.target.value as AccountStatus })
              }
            >
              {ACCOUNT_STATUSES.map((s) => (
                <option key={s} value={s} className="capitalize">
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-sub-${businessId}`}>Subscription status</Label>
            <select
              id={`bac-sub-${businessId}`}
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm capitalize"
              value={st.subscriptionStatus}
              onChange={(e) =>
                setStateDraft({
                  ...st,
                  subscriptionStatus: e.target.value as SubscriptionStatus,
                })
              }
            >
              {(["active", "demo", "expired", "inactive"] as const).map((s) => (
                <option key={s} value={s} className="capitalize">
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-demo-${businessId}`}>Demo end date</Label>
            <Input
              id={`bac-demo-${businessId}`}
              type="date"
              value={st.demoEndDate}
              onChange={(e) => setStateDraft({ ...st, demoEndDate: e.target.value })}
            />
          </div>
        </div>
        <div className="mt-3 flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Only “active” businesses show their public page. Demo end date applies while
            subscription is “demo”.
          </p>
          <Button
            type="button"
            size="sm"
            variant="hero"
            className="min-w-0 max-w-full"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  saveState({
                    data: {
                      businessId,
                      setupCompleted: st.setupCompleted,
                      accountStatus: st.accountStatus,
                      subscriptionStatus: st.subscriptionStatus,
                      demoEndDate: st.demoEndDate || null,
                    },
                  }),
                "Subscription & setup state saved",
              ).then((saved) => { if (saved) setStateDraft(null); })
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Save state
          </Button>
        </div>
      </SectionCard>

      {/* 2. Plan Management */}
      <SectionCard
        title="Plan management"
        description="Assign a standard or custom plan, set its end date, or extend, renew, or cancel it."
        actions={
          <Button type="button" size="sm" variant="glass" onClick={() => setCustomOpen(true)}>
            <Plus /> Custom plan
          </Button>
        }
      >
        <div className="grid min-w-0 max-w-full gap-3 sm:grid-cols-5 sm:items-end">
          <div className="grid min-w-0 gap-1.5 sm:col-span-2">
            <Label htmlFor={`bac-plan-${businessId}`}>Plan</Label>
            <select
              id={`bac-plan-${businessId}`}
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
              value={pl.planId}
              onChange={(e) => setPlanDraft({ ...pl, planId: e.target.value })}
            >
              {data.plans
                .filter((p) => p.status !== "archived" || p.id === a?.plan_id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.is_custom ? " (custom)" : ""}
                    {p.status !== "active" ? ` — ${p.status}` : ""}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-until-${businessId}`}>Ends on (optional)</Label>
            <Input
              id={`bac-until-${businessId}`}
              type="date"
              value={pl.until}
              onChange={(e) => setPlanDraft({ ...pl, until: e.target.value })}
            />
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-int-${businessId}`}>Billing</Label>
            <select
              id={`bac-int-${businessId}`}
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
              value={pl.interval}
              onChange={(e) =>
                setPlanDraft({
                  ...pl,
                  interval: e.target.value as "month" | "year" | "custom" | "none",
                })
              }
            >
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
              <option value="custom">Custom period</option>
              <option value="none">Not billed</option>
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`bac-price-${businessId}`}>Agreed price (₹)</Label>
            <Input
              id={`bac-price-${businessId}`}
              inputMode="decimal"
              value={pl.price}
              onChange={(e) => setPlanDraft({ ...pl, price: e.target.value })}
            />
          </div>
        </div>
        <div className="mt-3 flex min-w-0 max-w-full flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="hero"
            className="min-w-0 max-w-full"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  assign({
                    data: {
                      businessId,
                      action: "assign",
                      planId: pl.planId,
                      expiresAt: toIso(pl.until),
                      billingInterval: pl.interval,
                      customPrice: pl.price.trim() ? Number(pl.price) : null,
                    },
                  }),
                "Plan assigned",
              ).then((saved) => { if (saved) setPlanDraft(null); })
            }
          >
            Save plan
          </Button>
          {a && (
            <>
              <Button
                type="button"
                size="sm"
                variant="glass"
                className="min-w-0 max-w-full"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => assign({ data: { businessId, action: "extend", months: 1 } }),
                    "Extended by 1 month",
                  )
                }
              >
                <CalendarPlus /> +1 month
              </Button>
              <Button
                type="button"
                size="sm"
                variant="glass"
                className="min-w-0 max-w-full"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => assign({ data: { businessId, action: "extend", months: 12 } }),
                    "Extended by 12 months",
                  )
                }
              >
                <CalendarPlus /> +12 months
              </Button>
              <Button
                type="button"
                size="sm"
                variant="glass"
                className="min-w-0 max-w-full"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => assign({ data: { businessId, action: "renew" } }),
                    "Renewed from today",
                  )
                }
              >
                <RotateCcw /> Renew from today
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-w-0 max-w-full text-destructive"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Cancel this plan now? The business falls back to the trial plan; nothing is deleted.",
                    )
                  ) {
                    void run(
                      () => assign({ data: { businessId, action: "cancel" } }),
                      "Plan cancelled",
                    );
                  }
                }}
              >
                <XCircle /> Cancel plan
              </Button>
            </>
          )}
        </div>
      </SectionCard>

      {/* 3. Owner Login */}
      <SectionCard
        title="Owner login"
        description={
          account
            ? "Update owner login details, reset the password, or remove access. Passwords are shown once after creation or reset."
            : "Create an owner login (email or mobile number) or link an existing email."
        }
      >
        {shown && <PasswordOnce {...shown} businessId={businessId} />}
        {isMasterAdmin ? (
          <div className="grid min-w-0 max-w-full gap-3">
            <div className="grid min-w-0 gap-3 sm:grid-cols-3">
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={`bac-ow-name-${businessId}`}>Owner full name</Label>
                <Input
                  id={`bac-ow-name-${businessId}`}
                  maxLength={120}
                  value={ow.fullName}
                  onChange={(e) => setOwnerDraft({ ...ow, fullName: e.target.value })}
                />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={`bac-ow-email-${businessId}`}>Login email</Label>
                <Input
                  id={`bac-ow-email-${businessId}`}
                  type="email"
                  maxLength={255}
                  placeholder="owner@example.com"
                  value={ow.email}
                  onChange={(e) => setOwnerDraft({ ...ow, email: e.target.value })}
                />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={`bac-ow-mobile-${businessId}`}>Login mobile number</Label>
                <Input
                  id={`bac-ow-mobile-${businessId}`}
                  type="tel"
                  maxLength={20}
                  placeholder="98765 43210"
                  value={ow.mobile}
                  onChange={(e) => setOwnerDraft({ ...ow, mobile: e.target.value })}
                />
              </div>
            </div>

            {!account && (
              <div className="grid min-w-0 gap-1.5 sm:max-w-sm">
                <Label htmlFor={`bac-ow-pw-${businessId}`}>Initial password</Label>
                <Input
                  id={`bac-ow-pw-${businessId}`}
                  type="text"
                  autoComplete="off"
                  maxLength={200}
                  placeholder="Leave empty to generate a secure one"
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                />
              </div>
            )}

            {ow.email.trim().includes("@") && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={sendOwnerMail}
                  onCheckedChange={(v) => setSendOwnerMail(v === true)}
                />
                <span>Email login details &amp; temporary password (copy fallback always shown)</span>
              </label>
            )}
            {account && (
              <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                <span>
                  Password:{" "}
                  {account.must_change_password
                    ? "temporary — owner hasn't changed it yet"
                    : "set by the owner"}
                </span>
                <label className="flex items-center gap-2">
                  Credentials delivered
                  <Switch
                    checked={account.credentials_delivered}
                    onCheckedChange={(v) =>
                      void run(() => delivered({ data: { businessId, delivered: v } }))
                    }
                  />
                </label>
              </div>
            )}

            <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2">
              {account ? (
                <>
                  <div className="flex min-w-0 max-w-full flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="glass"
                      className="min-w-0 max-w-full"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const r = await resetOwner({ data: { businessId, sendEmail: sendOwnerMail } });
                          const login = account.mobile
                            ? `${isMobileLoginEmail(account.login_email) ? "" : `${account.login_email} or `}+${account.mobile}`
                            : account.login_email;
                          setShown({
                            password: r.password,
                            login,
                            emailSent: r.emailSent,
                            emailError: r.emailError,
                            emailProvider: r.emailProvider,
                            fallbackUsed: r.fallbackUsed,
                          });
                          if (r.emailSent) toast.success(`New password emailed${r.fallbackUsed ? " via fallback" : ""}`);
                        })
                      }
                    >
                      <KeyRound /> Reset password
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-w-0 max-w-full"
                      disabled={busy}
                      onClick={() =>
                        confirmRemove
                          ? void run(async () => {
                              await removeOwner({ data: { businessId } });
                              setConfirmRemove(false);
                              setOwnerDraft(null);
                            }, "Owner access removed")
                          : setConfirmRemove(true)
                      }
                    >
                      <UserMinus /> {confirmRemove ? "Confirm remove" : "Remove access"}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    className="min-w-0 max-w-full"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => updateOwner({ data: { businessId, owner: ow } }),
                        "Owner details saved",
                      ).then((saved) => { if (saved) setOwnerDraft(null); })
                    }
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <Save />} Save owner details
                  </Button>
                </>
              ) : (
                <>
                  <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                    <Input
                      aria-label="Link existing owner email only"
                      className="h-9 w-full min-w-0 max-w-full sm:w-60"
                      type="email"
                      placeholder="Link email only (no password)"
                      value={legacyEmail}
                      onChange={(e) => setLegacyEmailDraft(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-w-0 max-w-full"
                      disabled={busy}
                      onClick={() => {
                        const e = legacyEmail.trim().toLowerCase();
                        if (e && !EMAIL_RE.test(e)) {
                          toast.error("Enter a valid owner email");
                          return;
                        }
                        void run(async () => {
                          if (e) {
                            const r = await supabase
                              .from("business_owners")
                              .upsert({ business_id: businessId, email: e });
                            if (r.error) throw r.error;
                          } else {
                            const r = await supabase
                              .from("business_owners")
                              .delete()
                              .eq("business_id", businessId);
                            if (r.error) throw r.error;
                          }
                          setLegacyEmailDraft(null);
                        }, "Owner email link updated");
                      }}
                    >
                      Save email link
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    className="min-w-0 max-w-full"
                    disabled={busy || shown !== null}
                    onClick={() =>
                      void run(async () => {
                        const r = await createOwner({
                          data: { businessId, password: initialPassword, sendEmail: sendOwnerMail, owner: ow },
                        });
                        if (r.linkedExisting) {
                          toast.success(
                            "This person already had an account — the business is now linked to it.",
                          );
                          return;
                        }
                        const login = [ow.email.trim(), r.mobile ? `+${r.mobile}` : ""]
                          .filter(Boolean)
                          .join(" or ");
                        setShown({
                          password: r.password ?? "",
                          login,
                          emailSent: r.emailSent,
                          emailError: r.emailError,
                          emailProvider: r.emailProvider,
                          fallbackUsed: r.fallbackUsed,
                        });
                        setInitialPassword("");
                        setOwnerDraft(null);
                        toast.success(r.emailSent ? `Owner login created & emailed${r.fallbackUsed ? " via fallback" : ""}` : "Owner login created");
                      })
                    }
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} Create owner login
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {account
              ? `${account.full_name || account.login_email}${account.mobile ? ` · +${account.mobile}` : ""}`
              : data.ownerEmail || "No owner login linked yet."}{" "}
            — Only Master Admin can create, reset, or remove owner logins.
          </p>
        )}
      </SectionCard>

      {customOpen && (
        <PlanEditor
          isNew
          customBusinessId={businessId}
          onClose={() => setCustomOpen(false)}
          onSaved={() => void reload()}
          initial={{
            id: newPlanId(`c_${businessId}`),
            name: `${b.name || "Business"} custom`,
            description: "",
            position: 100,
            monthly_price: null,
            annual_price: null,
            trial_days: 0,
            status: "active",
            features: null,
            max_staff: null,
            max_branches: null,
            max_departments: null,
            max_ai_drafts_month: null,
            max_ai_requests_month: null,
            max_bookings_month: null,
            max_quotations_month: null,
            max_storage_mb: null,
          }}
        />
      )}
    </div>
  );
}

/** Dialog wrapper for the unified BusinessAccountControl used in Admin → Businesses. */
export function BusinessControlDialog({
  businessId,
  businessName,
  onClose,
}: {
  businessId: string;
  businessName: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="glass max-h-[90dvh] max-w-4xl overflow-y-auto">
        <DialogHeader className="flex min-w-0 max-w-full flex-row flex-wrap items-start justify-between gap-2 pr-8 text-left">
          <div className="min-w-0 max-w-full">
            <DialogTitle>{businessName || `Business #${businessId}`}</DialogTitle>
            <DialogDescription>
              Manage subscription, setup state, plan, and owner login in one place.
            </DialogDescription>
          </div>
          <Button asChild size="sm" variant="outline" className="min-w-0 max-w-full">
            <Link to="/admin/business/$businessId" params={{ businessId }}>
              <ExternalLink /> Full page &amp; history
            </Link>
          </Button>
        </DialogHeader>
        <BusinessAccountControl businessId={businessId} />
      </DialogContent>
    </Dialog>
  );
}
