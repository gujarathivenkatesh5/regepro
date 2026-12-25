import { useEffect, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { RecordIdBadge, ExternalShortcut } from "@/components/ids/RecordIdBadge";
import { VerificationBadge, fmtDate } from "@/components/api-center/shared";
import { getRecordDetail } from "@/lib/quick-nav.functions";
import { ENTITY_TYPES, entityLabel, normalisePublicId, type EntityType } from "@/lib/public-ids";
import { BUSINESS_SECTION_IDS, businessSectionPath, recordPath, workspaceTarget } from "@/lib/route-builder";
import { publicOrigin } from "@/lib/public-origin";

export const Route = createFileRoute("/_authenticated/dashboard_/$collection/$recordId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Record — ReviewGeniePro" },
      { name: "description", content: "Record details with its permanent ID, direct link and related records." },
      { property: "og:title", content: "Record — ReviewGeniePro" },
      { property: "og:description", content: "Record details with its permanent ID, direct link and related records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RecordPage,
});

const INTEGRATION_LINKS: Partial<Record<EntityType, { href: string; label: string }[]>> = {
  business: [{ href: "https://business.google.com/", label: "Google Business Profile" }, { href: "https://search.google.com/search-console/", label: "Search Console" }],
  location: [{ href: "https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder", label: "Place ID Finder" }, { href: "https://console.cloud.google.com/google/maps-apis", label: "Maps Platform" }],
  api_config: [{ href: "https://console.cloud.google.com/apis/credentials", label: "Google API Credentials" }],
};

function RecordPage() {
  const { collection, recordId } = Route.useParams();
  const navigate = useNavigate();
  const fetchDetail = useServerFn(getRecordDetail);
  const { data, isLoading, error } = useQuery({ queryKey: ["record", recordId], queryFn: () => fetchDetail({ data: { id: recordId } }) });

  // Legacy IDs and wrong collections redirect once to the canonical address; canonical IDs never redirect, so no loops.
  const canonical = data ? recordPath(data.record.entity_type as EntityType, data.record.public_id) : null;
  useEffect(() => {
    if (canonical && canonical !== `/dashboard/${collection}/${recordId}`) navigate({ href: canonical, replace: true });
  }, [canonical, collection, recordId, navigate]);

  if (isLoading) return <Shell><p className="text-sm text-muted-foreground">Loading record…</p></Shell>;
  if (error) return <Shell><p className="text-sm text-destructive">Couldn't load this record. Try again.</p></Shell>;
  if (!data) return (
    <Shell>
      <Card><CardContent className="space-y-2 p-6">
        <h1 className="text-lg font-semibold">Record not found</h1>
        <p className="text-sm text-muted-foreground">No record you have access to uses the ID <span className="font-mono">{normalisePublicId(recordId) || recordId}</span>.</p>
        <Button asChild variant="outline"><Link to="/dashboard">Back to dashboard</Link></Button>
      </CardContent></Card>
    </Shell>
  );

  const r = data.record;
  const type = r.entity_type as EntityType;
  const target = workspaceTarget(r);
  const typeLabel = entityLabel(type);

  return (
    <Shell>
      <Breadcrumb><BreadcrumbList>
        <BreadcrumbItem><BreadcrumbLink asChild><Link to="/dashboard">Dashboard</Link></BreadcrumbLink></BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem><span className="capitalize text-muted-foreground">{ENTITY_TYPES[type]?.collection.replace(/-/g, " ")}</span></BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem><BreadcrumbPage className="font-mono">{r.public_id}</BreadcrumbPage></BreadcrumbItem>
      </BreadcrumbList></Breadcrumb>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{typeLabel}</Badge>{r.retired && <Badge variant="outline">Retired</Badge>}</div>
          <h1 className="text-2xl font-semibold tracking-tight">{r.label || typeLabel}</h1>
          <RecordIdBadge publicId={r.public_id} />
          <p className="break-all font-mono text-xs text-muted-foreground">{publicOrigin()}{canonical}</p>
        </div>
        {!r.retired && (
          <Button asChild>
            <WorkspaceLink target={target} />
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Details</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row k="Type" v={typeLabel} />
            <Row k={r.entity_type === "business" ? "Record reference" : "Public ID"} v={<span className="font-mono">{r.public_id}</span>} />
            <Row k="Created" v={fmtDate(r.created_at)} />
            {data.parent && <Row k="Parent" v={<a className="text-primary hover:underline" href={recordPath(data.parent.entity_type as EntityType, data.parent.public_id)}>{data.parent.label ?? entityLabel(data.parent.entity_type)} <span className="font-mono text-xs">({data.parent.public_id})</span></a>} />}
            {data.owners.length > 0 && <Row k="Assigned owners" v={data.owners.join(", ")} />}
          </CardContent>
        </Card>
        {type === "business" && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Sections</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {BUSINESS_SECTION_IDS.map((s) => <Button key={s} asChild size="sm" variant="outline"><a href={businessSectionPath(r.public_id, s)}>{s.replace(/-/g, " ")}</a></Button>)}
            </CardContent>
          </Card>
        )}
        {data.related.length > 0 && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Related records</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 text-sm">
              {data.related.map((x) => <div key={x.entity_type} className="flex justify-between rounded-md border border-border px-2 py-1"><span>{entityLabel(x.entity_type)}</span><span className="font-medium">{x.count}</span></div>)}
            </CardContent>
          </Card>
        )}
        {data.linkedBusinesses.length > 0 && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Client businesses</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              {data.linkedBusinesses.map((b) => <div key={b.public_id}><a className="text-primary hover:underline" href={recordPath("business", b.public_id)}>{b.label ?? b.public_id}</a> <span className="font-mono text-xs text-muted-foreground">{b.public_id}</span></div>)}
            </CardContent>
          </Card>
        )}
        {(type === "business" || data.places.length > 0) && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Google Place IDs</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {data.places.length === 0 && <p className="text-muted-foreground">No Place IDs saved.</p>}
              {data.places.map((p) => <div key={p.place_id} className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0 flex-1 truncate">{p.label || p.place_id}</span><VerificationBadge status={p.verification_status} /></div>)}
              {r.business_id && <Button asChild size="sm" variant="outline"><Link to="/api-center" search={{ tab: "places", business: r.business_id }}>Manage Place IDs</Link></Button>}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Integration & API shortcuts</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {(INTEGRATION_LINKS[type] ?? []).map((l) => <ExternalShortcut key={l.href} href={l.href} label={l.label} />)}
            <Link className="text-primary hover:underline" to="/api-center" search={{ tab: "credentials", ...(r.business_id ? { business: r.business_id } : {}) }}>API settings</Link>
            <Link className="text-primary hover:underline" to="/api-center" search={{ tab: "health", ...(r.business_id ? { business: r.business_id } : {}) }}>Integration health</Link>
          </CardContent>
        </Card>
        <Card className="md:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-base">History</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {data.history.length === 0 && <p className="text-muted-foreground">{data.historyNote || "No history recorded yet."}</p>}
            {data.history.map((h, i) => <div key={i} className="flex flex-wrap gap-2 border-b border-border py-1 last:border-0"><span className="text-xs text-muted-foreground">{fmtDate(h.at)}</span><span className="font-medium">{h.action}</span><span className="break-all text-xs text-muted-foreground">{h.detail}</span></div>)}
          </CardContent>
        </Card>
      </div>
    </Shell>
  );
}

function WorkspaceLink({ target }: { target: ReturnType<typeof workspaceTarget> }) {
  const label = <>Open working screen <ArrowRight /></>;
  switch (target.to) {
    case "/manage/$businessId": return <Link to={target.to} params={target.params} search={target.search}>{label}</Link>;
    case "/organizations/$orgId": return <Link to={target.to} params={target.params}>{label}</Link>;
    case "/invoice/$invoiceId": return <Link to={target.to} params={target.params}>{label}</Link>;
    case "/api-center": return <Link to={target.to} search={target.search}>{label}</Link>;
    case "/account": return <Link to="/account">{label}</Link>;
    default: return <Link to="/dashboard">{label}</Link>;
  }
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span><span className="text-right">{v}</span></div>;
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-background"><AppHeader /><main className="mx-auto max-w-6xl space-y-4 px-4 py-6">{children}</main></div>;
}
