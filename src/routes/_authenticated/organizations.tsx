import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Building, Loader2, Network, Plus } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/db";

export const Route = createFileRoute("/_authenticated/organizations")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Agencies & enterprises — ReviewGeniePro" },
      { name: "description", content: "Run an agency with client businesses or an enterprise with many locations and departments." },
      { property: "og:title", content: "Agencies & enterprises — ReviewGeniePro" },
      { property: "og:description", content: "Run an agency with client businesses or an enterprise with many locations and departments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrganizationsPage,
});

function OrganizationsPage() {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["my-orgs"],
    queryFn: async () => { const { data, error } = await supabase.rpc("my_organizations"); if (error) throw error; return data ?? []; },
  });
  useEffect(() => { void supabase.rpc("accept_org_invites").then(({ data }) => { if (Number(data) > 0) { toast.success("Invitation accepted"); void qc.invalidateQueries({ queryKey: ["my-orgs"] }); } }); }, [qc]);
  const [tab, setTab] = useState("list");
  const [f, setF] = useState({ name: "", kind: "agency", email: "", phone: "" }); const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("create_organization", { _name: f.name, _kind: f.kind, _contact_email: f.email, _phone: f.phone });
      if (error) throw error;
      toast.success("Created"); setF({ name: "", kind: "agency", email: "", phone: "" }); await qc.invalidateQueries({ queryKey: ["my-orgs"] });
      setTab("list");
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <div className="min-h-dvh bg-background"><AppHeader />
      <main className="mx-auto grid max-w-5xl gap-6 pt-8 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
        <div><h1 className="text-3xl font-bold">Agencies & enterprises</h1><p className="text-muted-foreground">An agency manages client businesses once each owner approves. An enterprise runs many locations with departments and regional managers.</p></div>
        <Tabs value={tab} onValueChange={setTab} className="grid gap-4">
          <div className="overflow-x-auto pb-1">
            <TabsList className="min-w-full sm:min-w-0">
              <TabsTrigger value="list">
                <Building className="size-3.5" /> My organizations ({data?.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="create">
                <Plus className="size-3.5" /> Create new
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="list" className="mt-0">
            {isLoading ? <Loader2 className="animate-spin" /> : error ? (
              <div className="space-y-2">
                <p className="text-sm text-destructive">{errorMessage(error)}</p>
                <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">{data?.map((o) => (
                <Link key={o.id} to="/organizations/$orgId" params={{ orgId: o.id }} className="glass flex items-start gap-3 rounded-2xl p-4 hover:border-primary">
                  {o.kind === "agency" ? <Network className="size-6 shrink-0 text-primary" /> : <Building className="size-6 shrink-0 text-primary" />}
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{o.name}</p><p className="truncate font-mono text-xs text-muted-foreground">{o.public_id}</p>
                    <p className="mt-1 tabular-nums text-sm text-muted-foreground">{o.clients} businesses · {o.members} people</p></div>
                  <div className="grid shrink-0 justify-items-end gap-1"><Badge variant="secondary" className="capitalize">{o.role}</Badge>{o.status !== "active" && <Badge variant="destructive">{o.status}</Badge>}<ArrowRight className="size-4" /></div>
                </Link>))}
                {!data?.length && (
                  <div className="glass flex flex-col items-start gap-3 rounded-2xl p-6 sm:col-span-2">
                    <p className="text-sm text-muted-foreground">You aren't part of an agency or enterprise yet.</p>
                    <Button variant="hero" size="sm" onClick={() => setTab("create")}><Plus className="size-4" /> Create agency or enterprise</Button>
                  </div>
                )}
              </div>
            )}
          </TabsContent>
          <TabsContent value="create" className="mt-0">
            <section className="glass rounded-2xl p-5">
              <h2 className="text-lg font-semibold">Create an agency or enterprise</h2>
              <p className="text-sm text-muted-foreground">You'll get a permanent ID (AGY-… or ENT-…) to share with clients.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-4 sm:items-end">
                <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="org-name">Name</Label><Input id="org-name" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="org-kind">Type</Label><select id="org-kind" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="agency">Agency</option><option value="enterprise">Enterprise</option></select></div>
                <div className="grid gap-1.5"><Label htmlFor="org-phone">Phone</Label><Input id="org-phone" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
                <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="org-email">Contact email (optional)</Label><Input id="org-email" type="email" maxLength={255} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
                <Button variant="hero" disabled={busy || f.name.trim().length < 2} onClick={() => void create()}><Plus /> Create</Button>
              </div>
            </section>
          </TabsContent>
        </Tabs>
        <p className="text-sm text-muted-foreground">Want to earn by referring businesses? <Link to="/affiliate" className="text-primary underline">Join the affiliate programme</Link>.</p>
      </main>
    </div>
  );
}
