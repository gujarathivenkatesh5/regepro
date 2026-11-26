import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { resolveRecordId } from "@/lib/quick-nav.functions";
import { BUSINESS_SECTIONS, isBusinessSection, businessSectionPath, recordPath } from "@/lib/route-builder";
import type { EntityType } from "@/lib/public-ids";

// /dashboard/businesses/<ID>/<section> opens the matching tab of the business workspace.
export const Route = createFileRoute("/_authenticated/dashboard_/$collection/$recordId_/$section")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Opening section — ReviewGeniePro" },
      { name: "description", content: "Opens a business section from its permanent ID." },
      { property: "og:title", content: "Opening section — ReviewGeniePro" },
      { property: "og:description", content: "Opens a business section from its permanent ID." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SectionRedirect,
});

function SectionRedirect() {
  const { collection, recordId, section } = Route.useParams();
  const navigate = useNavigate();
  const resolve = useServerFn(resolveRecordId);
  const { data, isLoading } = useQuery({ queryKey: ["record-resolve", recordId], queryFn: () => resolve({ data: { q: recordId } }) });

  useEffect(() => {
    if (!data) return;
    if (data.entity_type !== "business") { navigate({ href: recordPath(data.entity_type as EntityType, data.public_id), replace: true }); return; }
    if (!isBusinessSection(section)) { navigate({ href: recordPath("business", data.public_id), replace: true }); return; }
    // A legacy ID or wrong collection first gets the canonical section address.
    const canonical = businessSectionPath(data.public_id, section);
    if (canonical !== `/dashboard/${collection}/${recordId}/${section}`) { navigate({ href: canonical, replace: true }); return; }
    navigate({ to: "/manage/$businessId", params: { businessId: data.entity_key }, search: { tab: BUSINESS_SECTIONS[section] }, replace: true });
  }, [data, collection, recordId, section, navigate]);

  return (
    <div className="min-h-screen bg-background"><AppHeader />
      <main className="mx-auto max-w-6xl space-y-3 px-4 py-6">
        {isLoading || data ? <p className="text-sm text-muted-foreground">Opening…</p> : (
          <>
            <p className="text-sm">No business you can access uses this ID.</p>
            <Button asChild variant="outline"><Link to="/dashboard">Back to dashboard</Link></Button>
          </>
        )}
      </main>
    </div>
  );
}
