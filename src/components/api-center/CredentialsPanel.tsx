import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Eye, History, KeyRound, Plus, RotateCw, ShieldOff, Zap } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RecordIdBadge, copyText } from "@/components/ids/RecordIdBadge";
import {
  CREDENTIAL_PROVIDERS,
  credentialHealth,
  maskSecret,
  providerFormSpec,
  type MetaField,
  type SecretField,
} from "@/lib/dev-shortcuts";
import {
  credentialEvents,
  revealCredential,
  revokeCredential,
  saveCredential,
  testCredential,
  type CredentialEvent,
  type CredentialSummary,
} from "@/lib/credentials.functions";
import { listOAuthApplications, saveOAuthApplication } from "@/lib/social/functions";
import { OAUTH_PROVIDER_FIELDS } from "@/lib/social/providers";
import { HealthBadge, fmtDate, type CenterBusiness, type CenterOrg } from "./shared";

const GBP_PROVIDER_ID = "google_profile";
const GBP_PROVIDER_LABEL = "Google Business Profile (Google My Business / GBP) — OAuth";
const EXTRA_PROVIDER_LABELS: Record<string, string> = {
  oauth_app_google_profile: "Google Business Profile (OAuth App)",
  owner_oauth_google_profile: "Google Business Profile (Connected Account)",
};

const SECRET_LABEL: Record<SecretField, string> = {
  api_key: "API key",
  client_secret: "Client secret",
  access_token: "Access token",
  refresh_token: "Refresh token",
};
type Form = {
  id?: string;
  scope: "platform" | "agency" | "business";
  targetBusinessId: string;
  groupId: string;
  provider: string;
  label: string;
  environment: "production" | "sandbox";
  client_id: string;
  project_id: string;
  account_id: string;
  redirect_uri: string;
  endpoint: string;
  webhook_url: string;
  scopes: string;
  token_expires_at: string;
  quota_limit: string;
  secrets: Partial<Record<SecretField, string>>;
  rotate: boolean;
};

export function CredentialsPanel({
  businessId,
  businesses,
  orgs,
  isAdmin,
  credentials,
  initialProvider,
  onChanged,
}: {
  businessId: string | null;
  businesses: CenterBusiness[];
  orgs: CenterOrg[];
  isAdmin: boolean;
  credentials: CredentialSummary[];
  initialProvider?: string | undefined;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const save = useServerFn(saveCredential);
  const saveOAuth = useServerFn(saveOAuthApplication);
  const listOAuth = useServerFn(listOAuthApplications);
  const reveal = useServerFn(revealCredential);
  const revoke = useServerFn(revokeCredential);
  const test = useServerFn(testCredential);
  const events = useServerFn(credentialEvents);
  const adminOrgs = orgs.filter(
    (o) => o.access_level === "owner" || o.access_level === "admin" || isAdmin,
  );
  const isKnownCredentialProvider = (p: string) => CREDENTIAL_PROVIDERS.some((x) => x.id === p);
  const unsupportedProvider =
    initialProvider &&
    initialProvider !== GBP_PROVIDER_ID &&
    !isKnownCredentialProvider(initialProvider)
      ? initialProvider
      : null;
  const defaultProvider =
    initialProvider === GBP_PROVIDER_ID
      ? GBP_PROVIDER_ID
      : initialProvider && !unsupportedProvider
        ? initialProvider
        : "google_places";
  const blank: Form = {
    scope: isAdmin && !businessId ? "platform" : businessId ? "business" : "agency",
    targetBusinessId: businessId ?? businesses[0]?.id ?? "",
    groupId: adminOrgs[0]?.group_id ?? "",
    provider: defaultProvider,
    label: "",
    environment: "production",
    client_id: "",
    project_id: "",
    account_id: "",
    redirect_uri: "",
    endpoint: "",
    webhook_url: "",
    scopes: "",
    token_expires_at: "",
    quota_limit: "",
    secrets: {},
    rotate: false,
  };
  const [scopeFilter, setScopeFilter] = useState<"all" | "platform" | "business" | "agency">("all");
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [gbpEnabled, setGbpEnabled] = useState(false);
  const [gbpApproved, setGbpApproved] = useState(false);
  const [gbpHydrated, setGbpHydrated] = useState(false);
  const oauthAppsQ = useQuery({
    queryKey: ["oauth-applications"],
    queryFn: () => listOAuth(),
    enabled: isAdmin && form?.provider === GBP_PROVIDER_ID,
  });
  const gbpApp = oauthAppsQ.data?.find((a) => a.provider === GBP_PROVIDER_ID);
  useEffect(() => {
    if (form?.provider !== GBP_PROVIDER_ID) {
      if (gbpHydrated) setGbpHydrated(false);
      return;
    }
    if (!gbpApp || gbpHydrated) return;
    setForm((prev) =>
      prev && prev.provider === GBP_PROVIDER_ID
        ? {
            ...prev,
            client_id: prev.client_id || gbpApp.clientId,
            redirect_uri: gbpApp.redirectUri,
          }
        : prev,
    );
    setGbpEnabled(gbpApp.enabled);
    setGbpApproved(gbpApp.approved);
    setGbpHydrated(true);
  }, [form?.provider, gbpApp, gbpHydrated]);
  const [revealed, setRevealed] = useState<{
    title: string;
    secrets: Partial<Record<SecretField, string>>;
  } | null>(null);
  const [revoking, setRevoking] = useState<CredentialSummary | null>(null);
  const [log, setLog] = useState<{ title: string; rows: CredentialEvent[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const bizName = (id: string | null) => businesses.find((b) => b.id === id)?.name ?? id ?? "";
  const orgName = (id: string | null) => orgs.find((o) => o.group_id === id)?.name ?? "Agency";

  const edit = (c: CredentialSummary, rotate = false) =>
    setForm({
      id: c.id,
      scope: c.scope as Form["scope"],
      targetBusinessId: c.business_id ?? businessId ?? businesses[0]?.id ?? "",
      groupId: c.group_id ?? "",
      provider: c.provider,
      label: c.label,
      environment: c.environment as Form["environment"],
      client_id: c.client_id,
      project_id: c.project_id,
      account_id: c.account_id,
      redirect_uri: c.redirect_uri,
      endpoint: c.endpoint,
      webhook_url: c.webhook_url,
      scopes: c.scopes.join(", "),
      token_expires_at: c.token_expires_at ? c.token_expires_at.slice(0, 16) : "",
      quota_limit: c.quota_limit ? String(c.quota_limit) : "",
      secrets: {},
      rotate,
    });

  const submit = async () => {
    if (!form) return;
    if (form.provider === GBP_PROVIDER_ID) {
      if (!isAdmin) return;
      if (oauthAppsQ.isPending || oauthAppsQ.isError) {
        toast.error("Wait for existing GBP OAuth settings to load before saving.");
        return;
      }
      if (!form.client_id.trim()) {
        toast.error("Enter the Google OAuth Client ID.");
        return;
      }
      setSaving(true);
      try {
        const res = await saveOAuth({
          data: {
            provider: GBP_PROVIDER_ID,
            clientId: form.client_id.trim(),
            clientSecret: (form.secrets.client_secret ?? "").trim(),
            redirectUri:
              gbpApp?.redirectUri ||
              form.redirect_uri ||
              "https://reviewgeniepro.in/api/public/oauth/google_profile/return",
            enabled: gbpEnabled,
            approved: gbpApproved,
            apiVersion: gbpApp?.apiVersion || "v25.0",
          },
        });
        toast.success(
          res.ready
            ? "Google Business Profile API saved and enabled for business owners."
            : `GBP saved — still needed: ${res.missing.join(", ")}.`,
        );
        setForm(null);
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["oauth-applications"] }),
          qc.invalidateQueries({ queryKey: ["google-status"] }),
        ]);
        onChanged();
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setSaving(false);
      }
      return;
    }
    if (form.scope === "business" && !form.targetBusinessId) {
      toast.error("Choose a business for this individual API credential.");
      return;
    }
    setSaving(true);
    try {
      await save({
        data: {
          ...(form.id ? { id: form.id } : {}),
          scope: form.scope,
          ...(form.scope === "business" && form.targetBusinessId
            ? { businessId: form.targetBusinessId }
            : {}),
          ...(form.scope === "agency" && form.groupId ? { groupId: form.groupId } : {}),
          provider: form.provider,
          label: form.label,
          environment: form.environment,
          client_id: form.client_id,
          project_id: form.project_id,
          account_id: form.account_id,
          redirect_uri: form.redirect_uri,
          endpoint: form.endpoint,
          webhook_url: form.webhook_url,
          scopes: form.scopes
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          token_expires_at: form.token_expires_at
            ? new Date(form.token_expires_at).toISOString()
            : null,
          quota_limit: form.quota_limit ? Number(form.quota_limit) : null,
          secrets: form.secrets,
          rotate: form.rotate,
        },
      });
      toast.success(form.rotate ? "Credential rotated — test it before use" : "Credential saved");
      setForm(null);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const doTest = async (c: CredentialSummary) => {
    setBusy(c.id);
    try {
      const r = await test({ data: { id: c.id } });
      (r.ok ? toast.success : r.tested ? toast.error : toast.info)(r.message);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const visibleCredentials =
    scopeFilter === "all" ? credentials : credentials.filter((c) => c.scope === scopeFilter);
  const countBy = (s: "platform" | "business" | "agency") =>
    credentials.filter((c) => c.scope === s).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" /> API credentials
          </CardTitle>
          <Button
            size="sm"
            onClick={() => setForm(blank)}
            disabled={!businessId && !isAdmin && adminOrgs.length === 0}
          >
            <Plus /> Add credential
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <p className="mb-3 text-xs text-muted-foreground">
            Secrets are encrypted on the server and shown masked. Revealing a value needs the reveal
            permission and is logged. Platform credentials are shared across businesses; individual
            business credentials stay isolated to that business.
          </p>
          {unsupportedProvider && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
              <span>
                {unsupportedProvider === "google_profile" ? (
                  <>
                    <strong>Google Business Profile (GBP)</strong> uses OAuth and is not configured
                    as an API key here.{" "}
                    {isAdmin
                      ? "Open Developer applications to configure the OAuth app."
                      : "Open Connected accounts to connect your business Google profile."}
                  </>
                ) : (
                  <>
                    Provider <strong>{unsupportedProvider}</strong> is not available in the API
                    credential form. Choose a supported provider when adding a credential.
                  </>
                )}
              </span>
              {unsupportedProvider === "google_profile" && (
                <Link
                  to="/api-center"
                  search={{
                    tab: isAdmin ? "oauth" : "accounts",
                    ...(businessId ? { business: businessId } : {}),
                  }}
                  className="font-semibold text-primary underline underline-offset-2"
                >
                  {isAdmin ? "Open Developer applications" : "Open Connected accounts"}
                </Link>
              )}
            </div>
          )}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
            <span>
              <strong>Google Business Profile (Google My Business / GBP)</strong>, Meta, YouTube,
              LinkedIn, and Pinterest use OAuth. You can configure GBP directly from{" "}
              <strong>Add credential</strong> or{" "}
              <strong>{isAdmin ? "Developer applications" : "Connected accounts"}</strong>.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() => setForm({ ...blank, provider: GBP_PROVIDER_ID })}
                >
                  Configure GBP OAuth
                </Button>
              )}
              <Link
                to="/api-center"
                search={{
                  tab: isAdmin ? "oauth" : "accounts",
                  ...(businessId ? { business: businessId } : {}),
                }}
                className="font-semibold text-primary underline underline-offset-2"
              >
                {isAdmin ? "Open Developer applications" : "Open Connected accounts"}
              </Link>
            </div>
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(
              [
                ["all", `All (${credentials.length})`],
                ["platform", `Platform (${countBy("platform")})`],
                ["business", `Individual businesses (${countBy("business")})`],
                ["agency", `Agencies (${countBy("agency")})`],
              ] as const
            ).map(([k, lbl]) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={scopeFilter === k ? "secondary" : "outline"}
                onClick={() => setScopeFilter(k)}
              >
                {lbl}
              </Button>
            ))}
          </div>
          {visibleCredentials.length === 0 ? (
            <p className="text-sm text-muted-foreground">No credentials match this scope yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Config ID</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Secrets</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Usage</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleCredentials.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <div className="font-medium">
                        {c.label ||
                          CREDENTIAL_PROVIDERS.find((p) => p.id === c.provider)?.label ||
                          EXTRA_PROVIDER_LABELS[c.provider] ||
                          c.provider}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {c.provider} · {c.environment}
                      </div>
                    </TableCell>
                    <TableCell>
                      {c.public_id ? (
                        <RecordIdBadge publicId={c.public_id} showOpen={false} />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.scope === "platform"
                        ? "Platform"
                        : c.scope === "agency"
                          ? orgName(c.group_id)
                          : bizName(c.business_id)}
                      <div className="text-xs capitalize text-muted-foreground">
                        {c.scope}-managed
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {Object.keys(c.secret_hints).length
                        ? Object.entries(c.secret_hints).map(([k, v]) => (
                            <div key={k}>
                              {SECRET_LABEL[k as SecretField] ?? k}:{" "}
                              <span className="font-mono">{maskSecret(v)}</span>
                            </div>
                          ))
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <HealthBadge health={credentialHealth(c)} />
                      <div className="text-[11px] text-muted-foreground">
                        tested {fmtDate(c.last_test_at)}
                      </div>
                      {c.token_expires_at && (
                        <div className="text-[11px] text-muted-foreground">
                          expires {fmtDate(c.token_expires_at)}
                        </div>
                      )}
                      {c.last_error && (
                        <div className="max-w-48 text-[11px] text-destructive">{c.last_error}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {c.usage_count}
                      {c.quota_limit ? ` / ${c.quota_limit}` : ""}
                    </TableCell>
                    <TableCell className="text-right">
                      {c.provider.startsWith("oauth_app_") || c.provider.startsWith("owner_oauth_") ? (
                        <div className="flex justify-end gap-1">
                          {isAdmin && c.provider === "oauth_app_google_profile" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setForm({ ...blank, provider: GBP_PROVIDER_ID })}
                            >
                              Manage OAuth
                            </Button>
                          ) : (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                to="/api-center"
                                search={{
                                  tab: isAdmin ? "oauth" : "accounts",
                                  ...(businessId ? { business: businessId } : {}),
                                }}
                              >
                                {isAdmin ? "Developer apps" : "Connected accounts"}
                              </Link>
                            </Button>
                          )}
                        </div>
                      ) : (
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Test connection"
                            aria-label="Test connection"
                            disabled={!!c.revoked_at || busy === c.id}
                            onClick={() => doTest(c)}
                          >
                            <Zap className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Reveal (logged)"
                            aria-label="Reveal secrets"
                            disabled={!!c.revoked_at}
                            onClick={async () => {
                              try {
                                const r = await reveal({ data: { id: c.id } });
                                setRevealed({ title: c.label || c.provider, secrets: r.secrets });
                              } catch (e) {
                                toast.error((e as Error).message);
                              }
                            }}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!!c.revoked_at}
                            onClick={() => edit(c)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Rotate keys"
                            aria-label="Rotate keys"
                            disabled={!!c.revoked_at}
                            onClick={() => edit(c, true)}
                          >
                            <RotateCw className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="History"
                            aria-label="History"
                            onClick={async () => {
                              try {
                                setLog({
                                  title: c.label || c.provider,
                                  rows: await events({ data: { id: c.id } }),
                                });
                              } catch (e) {
                                toast.error((e as Error).message);
                              }
                            }}
                          >
                            <History className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Revoke"
                            aria-label="Revoke"
                            disabled={!!c.revoked_at}
                            onClick={() => setRevoking(c)}
                          >
                            <ShieldOff className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          {(() => {
            const isGbp = form?.provider === GBP_PROVIDER_ID;
            const activeProvider = form
              ? isGbp
                ? { id: GBP_PROVIDER_ID, label: GBP_PROVIDER_LABEL }
                : CREDENTIAL_PROVIDERS.find((p) => p.id === form.provider)
              : undefined;
            const activeSpec = form && !isGbp ? providerFormSpec(form.provider) : undefined;
            return (
              <>
                <DialogHeader>
                  <DialogTitle>
                    {form?.rotate
                      ? `Rotate ${activeProvider?.label ?? "credential"}`
                      : form?.id
                        ? `Edit ${activeProvider?.label ?? "credential"}`
                        : isGbp
                          ? "Google Business Profile (Google My Business / GBP)"
                          : `Add ${activeProvider?.label ?? "credential"}`}
                  </DialogTitle>
                  {isGbp ? (
                    <DialogDescription>
                      {isAdmin
                        ? "Configure the platform Google Business Profile OAuth application. Business owners connect their own Google accounts once enabled and approved."
                        : "Google Business Profile uses per-business OAuth authorization (no API key or shared platform secret)."}
                    </DialogDescription>
                  ) : (
                    activeSpec && <DialogDescription>{activeSpec.note}</DialogDescription>
                  )}
                </DialogHeader>
              </>
            );
          })()}
          {form && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {!form.id && form.provider !== GBP_PROVIDER_ID && (
                  <div>
                    <Label>Owned by</Label>
                    <Select
                      value={form.scope}
                      onValueChange={(v) => setForm({ ...form, scope: v as Form["scope"] })}
                    >
                      <SelectTrigger aria-label="Owned by">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {isAdmin && (
                          <SelectItem value="platform">
                            Platform (shared across businesses)
                          </SelectItem>
                        )}
                        {(businessId || (isAdmin && businesses.length > 0)) && (
                          <SelectItem value="business">
                            {businessId
                              ? `Individual business (${bizName(businessId)})`
                              : "Individual business"}
                          </SelectItem>
                        )}
                        {adminOrgs.length > 0 && (
                          <SelectItem value="agency">An agency / organization</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {!form.id &&
                  form.provider !== GBP_PROVIDER_ID &&
                  form.scope === "business" &&
                  isAdmin &&
                  businesses.length > 0 && (
                  <div>
                    <Label>Business</Label>
                    <Select
                      value={form.targetBusinessId}
                      onValueChange={(v) => setForm({ ...form, targetBusinessId: v })}
                    >
                      <SelectTrigger aria-label="Business">
                        <SelectValue placeholder="Choose business" />
                      </SelectTrigger>
                      <SelectContent>
                        {businesses.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {!form.id && form.provider !== GBP_PROVIDER_ID && form.scope === "agency" && (
                  <div>
                    <Label>Agency</Label>
                    <Select
                      value={form.groupId}
                      onValueChange={(v) => setForm({ ...form, groupId: v })}
                    >
                      <SelectTrigger aria-label="Agency">
                        <SelectValue placeholder="Choose" />
                      </SelectTrigger>
                      <SelectContent>
                        {adminOrgs.map((o) => (
                          <SelectItem key={o.group_id} value={o.group_id}>
                            {o.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div>
                  <Label>Provider</Label>
                  <Select
                    value={form.provider}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        provider: v,
                        client_id: "",
                        project_id: "",
                        account_id: "",
                        redirect_uri: "",
                        endpoint: "",
                        webhook_url: "",
                        scopes: "",
                        token_expires_at: "",
                        quota_limit: "",
                        secrets: {},
                      })
                    }
                    disabled={!!form.id}
                  >
                    <SelectTrigger aria-label="Provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={GBP_PROVIDER_ID}>{GBP_PROVIDER_LABEL}</SelectItem>
                      {CREDENTIAL_PROVIDERS.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {form.provider !== GBP_PROVIDER_ID && (
                  <>
                    <div>
                      <Label htmlFor="c-label">Display name</Label>
                      <Input
                        id="c-label"
                        placeholder="e.g. Production key"
                        value={form.label}
                        onChange={(e) => setForm({ ...form, label: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Environment</Label>
                      <Select
                        value={form.environment}
                        onValueChange={(v) => setForm({ ...form, environment: v as Form["environment"] })}
                      >
                        <SelectTrigger aria-label="Environment">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="production">Production</SelectItem>
                          <SelectItem value="sandbox">Sandbox / test</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}
              </div>

              {form.provider === GBP_PROVIDER_ID ? (
                isAdmin ? (
                  <div className="space-y-4 rounded-xl border border-border bg-muted/25 p-4">
                    <div>
                      <h3 className="text-sm font-semibold">
                        Approved OAuth fields for Google Business Profile (GBP)
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        Saved to the platform OAuth application (`oauth_app_google_profile`). Growth
                        &amp; online presence unlocks for business owners once both switches below
                        are enabled.
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <Label htmlFor="gbp-dlg-client-id">
                          {OAUTH_PROVIDER_FIELDS.google_profile.idLabel}
                          <span className="ml-0.5 text-destructive">*</span>
                        </Label>
                        <Input
                          id="gbp-dlg-client-id"
                          value={form.client_id}
                          placeholder={OAUTH_PROVIDER_FIELDS.google_profile.idPlaceholder}
                          onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                          maxLength={300}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label htmlFor="gbp-dlg-client-secret">
                          {OAUTH_PROVIDER_FIELDS.google_profile.secretLabel}
                        </Label>
                        <Input
                          id="gbp-dlg-client-secret"
                          type="password"
                          autoComplete="new-password"
                          value={form.secrets.client_secret ?? ""}
                          placeholder={
                            gbpApp?.hasSecret
                              ? "Saved securely — leave blank to keep"
                              : OAUTH_PROVIDER_FIELDS.google_profile.secretPlaceholder
                          }
                          onChange={(e) =>
                            setForm({
                              ...form,
                              secrets: { ...form.secrets, client_secret: e.target.value },
                            })
                          }
                          maxLength={4000}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label htmlFor="gbp-dlg-callback">
                          {OAUTH_PROVIDER_FIELDS.google_profile.callbackLabel}
                        </Label>
                        <div className="flex gap-2">
                          <Input
                            id="gbp-dlg-callback"
                            value={
                              gbpApp?.redirectUri ||
                              "https://reviewgeniepro.in/api/public/oauth/google_profile/return"
                            }
                            readOnly
                            className="font-mono text-xs"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label="Copy callback URI"
                            onClick={() =>
                              void copyText(
                                gbpApp?.redirectUri ||
                                  "https://reviewgeniepro.in/api/public/oauth/google_profile/return",
                                "Callback URI copied",
                              )
                            }
                          >
                            <Copy className="size-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                    {oauthAppsQ.isPending && (
                      <p className="text-xs text-muted-foreground">Loading current GBP OAuth settings…</p>
                    )}
                    {oauthAppsQ.isError && (
                      <p role="alert" className="text-xs text-destructive">
                        Could not load existing GBP settings. Refresh before saving.
                      </p>
                    )}
                    {gbpApp && !gbpApp.ready && gbpApp.missing.length > 0 && (
                      <div className="rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
                        <strong>Still needed for owners:</strong> {gbpApp.missing.join(" · ")}
                      </div>
                    )}
                    <div className="space-y-2 border-t border-border/70 pt-3">
                      <label className="flex items-center gap-2 text-sm">
                        <Switch checked={gbpEnabled} onCheckedChange={setGbpEnabled} /> Enable owner
                        consent
                      </label>
                      <label className="flex items-center gap-2 text-sm">
                        <Switch checked={gbpApproved} onCheckedChange={setGbpApproved} /> Required
                        provider approval obtained
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-4 text-sm">
                    <p>
                      <strong>Google Business Profile (Google My Business / GBP)</strong> connects
                      through your own Google account under <strong>Connected accounts</strong> once
                      Master Admin finishes setting up the platform OAuth application.
                    </p>
                    <Button asChild size="sm" variant="default" onClick={() => setForm(null)}>
                      <Link
                        to="/api-center"
                        search={{
                          tab: "accounts",
                          ...(businessId ? { business: businessId } : {}),
                        }}
                      >
                        Open Connected accounts
                      </Link>
                    </Button>
                  </div>
                )
              ) : (() => {
                const spec = providerFormSpec(form.provider);
                const providerLabel =
                  CREDENTIAL_PROVIDERS.find((p) => p.id === form.provider)?.label ?? form.provider;
                const metaValue = (key: MetaField) => form[key];
                const setMeta = (key: MetaField, value: string) =>
                  setForm({ ...form, [key]: value });
                return (
                  <div
                    key={form.provider}
                    className="space-y-4 rounded-xl border border-border bg-muted/25 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">
                          Approved fields for {providerLabel}
                        </h3>
                        <p className="text-[11px] text-muted-foreground">
                          {spec.secrets.length} secret{spec.secrets.length === 1 ? "" : "s"} ·{" "}
                          {spec.fields.length} setting{spec.fields.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <SmartConfigHelper provider={form.provider} />
                    </div>

                    {spec.secrets.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {spec.secrets.map((field) => (
                          <div
                            key={`${form.provider}-${field.key}`}
                            className={field.fullWidth ? "sm:col-span-2" : undefined}
                          >
                            <Label htmlFor={`s-${form.provider}-${field.key}`}>
                              {field.label}
                              {field.required && <span className="ml-0.5 text-destructive">*</span>}
                            </Label>
                            <Input
                              id={`s-${form.provider}-${field.key}`}
                              type="password"
                              autoComplete="off"
                              value={form.secrets[field.key] ?? ""}
                              placeholder={
                                form.id && !form.rotate
                                  ? "Leave empty to keep current"
                                  : (field.placeholder ?? "")
                              }
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  secrets: { ...form.secrets, [field.key]: e.target.value },
                                })
                              }
                            />
                            {field.hint && (
                              <p className="mt-1 text-[11px] text-muted-foreground">{field.hint}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {spec.fields.length > 0 && (
                      <div className="grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-2">
                        {spec.fields.map((field) => {
                          const inputType =
                            field.key === "token_expires_at"
                              ? "datetime-local"
                              : field.key === "quota_limit"
                                ? "number"
                                : "text";
                          return (
                            <div
                              key={`${form.provider}-${field.key}`}
                              className={field.fullWidth ? "sm:col-span-2" : undefined}
                            >
                              <Label htmlFor={`m-${form.provider}-${field.key}`}>
                                {field.label}
                                {field.required && <span className="ml-0.5 text-destructive">*</span>}
                              </Label>
                              <Input
                                id={`m-${form.provider}-${field.key}`}
                                type={inputType}
                                min={field.key === "quota_limit" ? 1 : undefined}
                                value={metaValue(field.key)}
                                placeholder={field.placeholder ?? ""}
                                onChange={(e) => setMeta(field.key, e.target.value)}
                              />
                              {field.hint && (
                                <p className="mt-1 text-[11px] text-muted-foreground">{field.hint}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
              {form.rotate && (
                <p className="text-xs text-muted-foreground">
                  Rotation replaces all saved secret values with the ones entered here. Empty fields
                  are cleared.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {form?.provider === GBP_PROVIDER_ID && !isAdmin ? "Close" : "Cancel"}
            </Button>
            {!(form?.provider === GBP_PROVIDER_ID && !isAdmin) && (
              <Button
                onClick={submit}
                disabled={
                  saving ||
                  (form?.provider === GBP_PROVIDER_ID && (oauthAppsQ.isPending || oauthAppsQ.isError))
                }
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revealed} onOpenChange={(o) => !o && setRevealed(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Secret values · {revealed?.title}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            This reveal has been recorded in the credential history. Close this window when done.
          </p>
          <ul className="space-y-2">
            {Object.entries(revealed?.secrets ?? {}).map(([k, v]) => (
              <li key={k} className="flex items-center gap-2">
                <span className="w-28 text-sm">{SECRET_LABEL[k as SecretField] ?? k}</span>
                <code className="flex-1 break-all rounded bg-muted px-2 py-1 text-xs">{v}</code>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  aria-label="Copy"
                  onClick={() => void copyText(v ?? "", "Copied")}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
            {Object.keys(revealed?.secrets ?? {}).length === 0 && (
              <li className="text-sm text-muted-foreground">No secret values are saved.</li>
            )}
          </ul>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this credential?</AlertDialogTitle>
            <AlertDialogDescription>
              The saved secret values are deleted and the app stops using it. Also revoke the key at
              the provider. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!revoking) return;
                try {
                  await revoke({ data: { id: revoking.id, reason: "" } });
                  toast.success("Credential revoked");
                  onChanged();
                } catch (e) {
                  toast.error((e as Error).message);
                }
                setRevoking(null);
              }}
            >
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!log} onOpenChange={(o) => !o && setLog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Credential history · {log?.title}</DialogTitle>
          </DialogHeader>
          <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
            {(log?.rows ?? []).map((e) => (
              <li key={e.id} className="rounded-md border border-border p-2">
                <span className="font-medium capitalize">{e.action}</span> · {fmtDate(e.created_at)}
                <div className="break-all text-xs text-muted-foreground">{e.detail}</div>
              </li>
            ))}
            {log?.rows.length === 0 && <li className="text-muted-foreground">No events.</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
