import { createFileRoute } from "@tanstack/react-router";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { answerClientApproval, getClientApproval } from "@/lib/approval-public.functions";

export const Route = createFileRoute("/approve/$token")({
  loader: ({ params }) => getClientApproval({ data: { token: params.token } }).catch(() => null),
  head: () => ({
    meta: [
      { title: "Review and approve" },
      { name: "description", content: "Approve this item or ask for changes." },
      { property: "og:title", content: "Review and approve" },
      { property: "og:description", content: "Approve this item or ask for changes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  staticData: { sitemap: false },
  component: ApprovePage,
});

function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function ApprovePage() {
  const { token } = Route.useParams();
  const item = Route.useLoaderData();
  const answer = useServerFn(answerClientApproval);
  const [name, setName] = useState(""); const [comment, setComment] = useState(""); const [busy, setBusy] = useState(false); const [done, setDone] = useState<string | null>(null);
  async function send(approve: boolean) {
    setBusy(true);
    try { await answer({ data: { token, approve, name, comment } }); setDone(approve ? "approved" : "changes_requested"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not send"); }
    setBusy(false);
  }
  const status = done ?? item?.status;
  const safeLink = safeExternalUrl(item?.link);
  return (
    <main className="mx-auto min-h-screen max-w-2xl p-6">
      {!item ? <p className="glass rounded-2xl p-6">This link isn't valid.</p> : (
        <div className="glass grid gap-4 rounded-2xl p-6">
          <p className="text-sm font-medium" style={item.brand_color && /^#[0-9a-f]{3,8}$/i.test(item.brand_color) ? { color: item.brand_color } : undefined}>{item.business}</p>
          <h1 className="font-display text-2xl">{item.title}</h1>
          {item.content && <p className="whitespace-pre-wrap rounded-xl bg-secondary/40 p-4 text-sm">{item.content}</p>}
          {safeLink && <a className="break-all text-sm underline" href={safeLink} target="_blank" rel="noreferrer noopener">Open preview</a>}
          {status !== "pending" ? <p className="text-sm">Thank you — this was {status === "approved" ? "approved" : "sent back with your changes"}.</p> : (
            <div className="grid gap-3">
              <div className="grid gap-1.5"><Label htmlFor="ca-name">Your name</Label><Input id="ca-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="ca-c">Comment (needed if you want changes)</Label><Textarea id="ca-c" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></div>
              <div className="flex flex-wrap gap-2"><Button variant="hero" disabled={busy || !name.trim()} onClick={() => send(true)}>{busy && <Loader2 className="animate-spin" />} Approve</Button><Button variant="glass" disabled={busy || !name.trim() || !comment.trim()} onClick={() => send(false)}>Ask for changes</Button></div>
            </div>
          )}
        </div>
      )}
      <PlatformSupportCta />
    </main>
  );
}
