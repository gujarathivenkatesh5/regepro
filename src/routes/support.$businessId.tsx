import { useState, type FormEvent } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { LifeBuoy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { createSupportTicket, getSupportPage } from "@/lib/ops-public.functions";

export const Route = createFileRoute("/support/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [page, businessTheme] = await Promise.all([
      getSupportPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return page ? { ...page, businessTheme, resolvedBusinessId: resolvedId } : null;
  },
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `Help & support — ${loaderData.business}` : "Help & support", "Find answers or send a support request."),
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: SupportPage,
});

function SupportPage() {
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = data?.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, data?.businessTheme);
  const create = useServerFn(createSupportTicket);
  const [f, setF] = useState({ name: "", email: "", phone: "", subject: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [token, setToken] = useState<string | null>(null);
  if (!data) return <Unavailable what="Support" />;
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try { setToken(await create({ data: { businessId: resolvedId, ...f } })); } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't send"); }
    setBusy(false);
  }
  return (
    <PublicShell title={data.business} subtitle="Help & support">
      {data.articles.length > 0 && (
        <section className="glass grid gap-2 rounded-2xl p-5">
          <h2 className="font-semibold">Common questions</h2>
          {data.articles.map((a) => <details key={a.id} className="rounded-xl border border-border px-3 py-2"><summary className="cursor-pointer text-sm font-medium">{a.title}</summary><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{a.body}</p></details>)}
        </section>
      )}
      {token ? (
        <div className="glass rounded-2xl p-6 text-center"><LifeBuoy className="mx-auto h-10 w-10 text-primary" /><p className="mt-2 font-semibold">Request received</p>
          <p className="text-sm text-muted-foreground">Bookmark your private ticket page to follow replies.</p>
          <Button asChild variant="hero" className="mt-3"><Link to="/ticket/$token" params={{ token }}>Open my ticket</Link></Button></div>
      ) : (
        <form onSubmit={submit} className="glass grid gap-3 rounded-2xl p-5">
          <h2 className="font-semibold">Send a request</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="s-name">Name</Label><Input id="s-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="s-phone">Mobile</Label><Input id="s-phone" inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="s-email">Email</Label><Input id="s-email" type="email" maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="s-sub">Subject</Label><Input id="s-sub" required maxLength={200} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="s-desc">Details</Label><Textarea id="s-desc" rows={4} maxLength={5000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          </div>
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send request</Button>
        </form>
      )}
    </PublicShell>
  );
}
