import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, ExternalLink, RefreshCw, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/components/ids/RecordIdBadge";
import { listOAuthApplications, saveOAuthApplication } from "@/lib/social/functions";
import { OAUTH_PROVIDER_FIELDS, socialProvider } from "@/lib/social/providers";

type AppRow = Awaited<ReturnType<typeof listOAuthApplications>>[number];

export function OAuthApplications() {
  const list = useServerFn(listOAuthApplications);
  const query = useQuery({ queryKey: ["oauth-applications"], queryFn: () => list() });
  if (query.isPending) return <p role="status">Loading developer applications…</p>;
  if (query.error)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
        <Button onClick={() => void query.refetch()}>
          <RefreshCw /> Retry
        </Button>
      </div>
    );
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Platform developer applications</h2>
        <p className="text-sm text-muted-foreground">
          Master Admin configures platform-level OAuth apps here — including{" "}
          <strong>Google Business Profile (Google My Business / GBP)</strong>. Features stay hidden
          from business owners until their required API is configured and approved.
        </p>
      </div>
      <ul className="grid min-w-0 gap-4 md:grid-cols-2">
        {query.data.map((app) => (
          <Application key={app.provider} app={app} changed={() => void query.refetch()} />
        ))}
      </ul>
    </section>
  );
}

function Application({ app, changed }: { app: AppRow; changed: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveOAuthApplication);
  const [clientId, setClientId] = useState(app.clientId);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(app.enabled);
  const [approved, setApproved] = useState(app.approved);
  const [version, setVersion] = useState(app.apiVersion);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const res = await save({
        data: {
          provider: app.provider,
          clientId,
          clientSecret: secret,
          redirectUri: app.redirectUri,
          enabled,
          approved,
          apiVersion: version,
        },
      });
      setSecret("");
      changed();
      if (app.provider === "google_profile") {
        await qc.invalidateQueries({ queryKey: ["google-status"] });
      }
      toast.success(
        res.ready
          ? "Saved and ready for business owners to connect their own accounts."
          : `Saved — still needed before owners can connect: ${res.missing.join(", ")}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save application.");
    } finally {
      setBusy(false);
    }
  }

  const fields = OAUTH_PROVIDER_FIELDS[app.provider];
  const def = socialProvider(app.provider);
  const displayName =
    app.provider === "google_profile"
      ? "Google Business Profile (Google My Business / GBP)"
      : app.name;
  const statusLabel = app.ready
    ? "Ready for owners"
    : app.transport === "managed"
      ? "Connector pending"
      : app.transport === "unavailable"
        ? "Adapter required"
        : "Setup needed";

  return (
    <li className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-medium">{displayName}</h3>
        <Badge variant={app.ready ? "default" : "outline"}>{statusLabel}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{app.approval}</p>
      {app.provider === "google_profile" && (
        <div className="space-y-1 rounded-lg border border-border/80 bg-muted/40 p-2.5 text-xs text-muted-foreground">
          <p>
            <strong>Important:</strong> Server env vars (<code>GOOGLE_OAUTH_CLIENT_ID</code> /{" "}
            <code>GOOGLE_OAUTH_CLIENT_SECRET</code>) only power user sign-in with Google, and{" "}
            <code>GOOGLE_BUSINESS_PROFILE_API_KEY</code> is unused. Save your GBP OAuth Client ID
            and Secret here and turn ON <strong>both switches below</strong> so business owners
            can connect their own accounts under <strong>Connected accounts</strong>.
          </p>
        </div>
      )}
      {!app.ready && app.missing.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs text-foreground">
          <strong>Still required before business owners see this:</strong>{" "}
          {app.missing.join(" · ")}
        </div>
      )}
      <div className="space-y-1">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Approved OAuth scopes
        </p>
        <div className="flex flex-wrap gap-1">
          {def.scopes.map((scope) => (
            <code
              key={scope}
              className="break-all rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground"
            >
              {scope}
            </code>
          ))}
        </div>
      </div>
      <a
        href={app.docs}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
      >
        Provider docs <ExternalLink className="size-3" />
      </a>
      {app.transport === "managed" ? (
        <p className="text-sm">
          Configure this provider in workspace App User Connectors; its owner-consent client is not
          linked yet.
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <Label htmlFor={`${app.provider}-client`}>{fields.idLabel}</Label>
            <Input
              id={`${app.provider}-client`}
              value={clientId}
              placeholder={fields.idPlaceholder}
              onChange={(e) => setClientId(e.target.value)}
              maxLength={300}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${app.provider}-secret`}>{fields.secretLabel}</Label>
            <Input
              id={`${app.provider}-secret`}
              type="password"
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={
                app.hasSecret
                  ? "Saved securely — leave blank to keep"
                  : fields.secretPlaceholder
              }
              maxLength={4000}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${app.provider}-callback`}>{fields.callbackLabel}</Label>
            <div className="flex gap-2">
              <Input
                id={`${app.provider}-callback`}
                value={app.redirectUri}
                readOnly
                className="font-mono text-xs"
              />
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Copy callback URI"
                onClick={() => void copyText(app.redirectUri, "Callback URI copied")}
              >
                <Copy className="size-4" />
              </Button>
            </div>
          </div>
          {fields.supportsApiVersion && (
            <div className="space-y-1">
              <Label htmlFor={`${app.provider}-version`}>Graph API version</Label>
              <Input
                id={`${app.provider}-version`}
                value={version}
                placeholder="v25.0"
                onChange={(e) => setVersion(e.target.value)}
              />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={enabled} onCheckedChange={setEnabled} /> Enable owner consent
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={approved} onCheckedChange={setApproved} /> Required provider approval
            obtained
          </label>
          <Button size="sm" disabled={busy || !clientId.trim()} onClick={() => void submit()}>
            <Save /> Save application
          </Button>
        </>
      )}
    </li>
  );
}
