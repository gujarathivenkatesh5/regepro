import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ExternalShortcut } from "@/components/ids/RecordIdBadge";
import { CENTER_CATEGORIES, credentialHealth } from "@/lib/dev-shortcuts";
import { testCredential, type CredentialSummary } from "@/lib/credentials.functions";
import { CATEGORY_ICONS, HealthBadge, fmtDate } from "./shared";

const OAUTH_APP_PROVIDERS = new Set([
  "google_profile",
  "meta",
  "instagram",
  "threads",
  "linkedin",
  "youtube",
  "tiktok",
  "x",
  "pinterest",
  "whatsapp",
]);

const PERMISSION_FOR: Record<string, string> = {
  "ai-providers": "AI & API configuration",
  webhooks: "Manage webhooks",
  "custom-apis": "Manage API credentials",
  "payment-gateways": "Platform billing (admin)",
};

export function CategoriesPanel({
  businessId,
  credentials,
  isAdmin = false,
  onChanged,
}: {
  businessId: string | null;
  credentials: CredentialSummary[];
  isAdmin?: boolean;
  onChanged: () => void;
}) {
  const [q, setQ] = useState("");
  const test = useServerFn(testCredential);
  const [busy, setBusy] = useState<string | null>(null);
  const list = useMemo(
    () =>
      CENTER_CATEGORIES.filter(
        (c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q.toLowerCase()),
      ),
    [q],
  );

  return (
    <div className="space-y-4">
      <Input
        placeholder="Search integrations…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="max-w-sm"
        aria-label="Search integrations"
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map((c) => {
          const Icon = CATEGORY_ICONS[c.icon] ?? CATEGORY_ICONS["code"]!;
          const creds = c.provider
            ? credentials.filter((x) => x.provider === c.provider && !x.revoked_at)
            : [];
          const best = creds.find((x) => x.status === "ok") ?? creds[0];
          const health = best ? credentialHealth(best) : "none";
          return (
            <Card key={c.id}>
              <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-2">
                <span className="rounded-md bg-muted p-2">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <CardTitle className="text-base">{c.name}</CardTitle>
                  <p className="text-xs text-muted-foreground">{c.description}</p>
                </div>
                {c.provider ? <HealthBadge health={health} /> : null}
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex flex-wrap gap-x-3">
                  {c.console && (
                    <ExternalShortcut
                      href={c.console}
                      label="Developer console"
                      description={c.name}
                    />
                  )}
                  <ExternalShortcut
                    href={c.docs}
                    label="Docs"
                    description={`${c.name} documentation`}
                  />
                </div>
                {best && (
                  <p className="text-xs text-muted-foreground">
                    {best.label || best.provider} · {best.scope} · last success{" "}
                    {fmtDate(best.last_success_at)}
                  </p>
                )}
                {isAdmin ? (
                  <p className="text-xs text-muted-foreground">
                    Master Admin access enabled — configure once for all businesses (platform) or
                    per individual business.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Needs:{" "}
                    {PERMISSION_FOR[c.id] ??
                      (c.provider ? "Manage API credentials" : "Business manager")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {c.workspaceTab && businessId && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/manage/$businessId"
                        params={{ businessId }}
                        search={{ tab: c.workspaceTab }}
                      >
                        Open settings
                      </Link>
                    </Button>
                  )}
                  {isAdmin && c.provider && OAUTH_APP_PROVIDERS.has(c.provider) && (
                    <Button asChild size="sm" variant="default">
                      <Link
                        to="/api-center"
                        search={{
                          tab: "oauth",
                          ...(businessId ? { business: businessId } : {}),
                        }}
                      >
                        Configure OAuth API
                      </Link>
                    </Button>
                  )}
                  {!isAdmin && c.provider === "google_profile" && (
                    <Button asChild size="sm" variant="default">
                      <Link
                        to="/api-center"
                        search={{
                          tab: "accounts",
                          ...(businessId ? { business: businessId } : {}),
                        }}
                      >
                        Connect Google account
                      </Link>
                    </Button>
                  )}
                  {(c.provider || isAdmin) && c.provider !== "google_profile" && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/api-center"
                        search={{
                          tab: "credentials",
                          ...(c.provider ? { provider: c.provider } : {}),
                          ...(businessId ? { business: businessId } : {}),
                        }}
                      >
                        {best
                          ? "Manage credentials"
                          : isAdmin
                            ? "Set up credential"
                            : "Add credentials"}
                      </Link>
                    </Button>
                  )}
                  {best && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy === best.id}
                      onClick={async () => {
                        setBusy(best.id);
                        try {
                          const r = await test({ data: { id: best.id } });
                          (r.ok ? toast.success : r.tested ? toast.error : toast.info)(r.message);
                          onChanged();
                        } catch (e) {
                          toast.error((e as Error).message);
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      {busy === best.id ? "Testing…" : "Test connection"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
