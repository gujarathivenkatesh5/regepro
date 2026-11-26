import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExternalShortcut } from "@/components/ids/RecordIdBadge";
import { CENTER_CATEGORIES, credentialHealth } from "@/lib/dev-shortcuts";
import type { CredentialSummary } from "@/lib/credentials.functions";
import { HealthBadge, fmtDate, type CenterBusiness, type CenterOrg } from "./shared";

export function HealthPanel({ credentials, businesses, orgs, businessId }: { credentials: CredentialSummary[]; businesses: CenterBusiness[]; orgs: CenterOrg[]; businessId: string | null }) {
  const docsFor = (provider: string) => CENTER_CATEGORIES.find((c) => c.provider === provider)?.docs;
  const counts = credentials.reduce<Record<string, number>>((m, c) => { const h = credentialHealth(c); m[h] = (m[h] ?? 0) + 1; return m; }, {});
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(["ok", "failed", "untested", "expiring", "revoked"] as const).map((k) => (
          <Card key={k}><CardContent className="p-4"><div className="text-2xl font-semibold">{counts[k] ?? 0}</div><HealthBadge health={k} /></CardContent></Card>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Integration health</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <p className="mb-3 text-xs text-muted-foreground">Statuses come only from real tests and real API calls. Nothing is shown as connected until a test succeeds.</p>
          {credentials.length === 0 ? <p className="text-sm text-muted-foreground">No integrations configured yet.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>Integration</TableHead><TableHead>Config ID</TableHead><TableHead>Tenant</TableHead><TableHead>Status</TableHead><TableHead>Last success</TableHead><TableHead>Last test</TableHead><TableHead>Token expiry</TableHead><TableHead>Usage / quota</TableHead><TableHead>Error</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {credentials.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell><div className="font-medium">{c.label || c.provider}</div><div className="text-xs text-muted-foreground">{c.provider}</div></TableCell>
                    <TableCell className="font-mono text-xs">{c.public_id ?? "—"}</TableCell>
                    <TableCell className="text-sm">{c.scope === "platform" ? "Platform" : c.scope === "agency" ? (orgs.find((o) => o.group_id === c.group_id)?.name ?? "Agency") : (businesses.find((b) => b.id === c.business_id)?.name ?? c.business_id)}</TableCell>
                    <TableCell><HealthBadge health={credentialHealth(c)} /></TableCell>
                    <TableCell className="text-xs">{fmtDate(c.last_success_at)}</TableCell>
                    <TableCell className="text-xs">{fmtDate(c.last_test_at)}</TableCell>
                    <TableCell className="text-xs">{fmtDate(c.token_expires_at)}</TableCell>
                    <TableCell className="text-xs">{c.usage_count}{c.quota_limit ? ` / ${c.quota_limit}` : ""}</TableCell>
                    <TableCell className="max-w-48 text-xs text-destructive">{c.last_error || ""}</TableCell>
                    <TableCell className="space-y-1 text-right">
                      <Button asChild size="sm" variant="outline"><Link to="/api-center" search={{ tab: "credentials", ...(businessId ? { business: businessId } : {}) }}>Reconnect</Link></Button>
                      {docsFor(c.provider) && <div><ExternalShortcut href={docsFor(c.provider)!} label="Docs" /></div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
