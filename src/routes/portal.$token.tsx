import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, FileSignature, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { getPublicPortalDocument, signPublicPortalDocument } from "@/lib/worldwide-os.functions";
import { formatGlobalMoney } from "@/lib/global-tax-rules";

export const Route = createFileRoute("/portal/$token")({
  staticData: { sitemap: false },
  loader: ({ params }) => getPublicPortalDocument({ data: { token: params.token } }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.title} — ${loaderData.business_name}` : "Client Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClientPortalPage,
});

function ClientPortalPage() {
  const initial = Route.useLoaderData();
  const { token } = Route.useParams();
  const signFn = useServerFn(signPublicPortalDocument);
  const [doc, setDoc] = useState(initial);
  const [signerName, setSignerName] = useState(initial?.customer_name ?? "");
  const [signerEmail, setSignerEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDoc(initial);
    setSignerName(initial?.customer_name ?? "");
    setSignerEmail("");
    setAgreed(false);
    setBusy(false);
  }, [initial, token]);

  if (!doc) {
    return (
      <main className="mx-auto grid min-h-[70vh] max-w-lg place-items-center px-4 py-12 text-center">
        <div className="glass rounded-2xl p-6">
          <h1 className="text-xl font-bold">Document not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This portal link may have expired or been removed. Please contact the business.
          </p>
        </div>
      </main>
    );
  }

  const isSigned = doc.status === "signed" || doc.status === "paid";

  async function onSign(e: FormEvent) {
    e.preventDefault();
    if (!agreed) {
      toast.error("Please confirm you agree to sign electronically.");
      return;
    }
    setBusy(true);
    try {
      const res = await signFn({
        data: {
          token,
          signerName: signerName.trim(),
          signerEmail: signerEmail.trim(),
          signatureData: `typed:${signerName.trim()}`,
        },
      });
      setDoc((cur) =>
        cur
          ? {
              ...cur,
              status: res.status,
              signer_name: signerName.trim(),
              signature_sha256: res.signature_sha256,
              signed_at: res.signed_at,
            }
          : cur,
      );
      toast.success("Document signed and sealed with SHA-256 audit hash.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign document");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <header className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex min-w-0 items-center gap-3">
          {doc.business_logo && (
            <img
              src={doc.business_logo}
              alt=""
              className="size-11 shrink-0 rounded-xl border border-border bg-card object-contain p-0.5"
            />
          )}
          <div className="min-w-0">
            <p className="truncate text-xs uppercase tracking-wider text-muted-foreground">
              {doc.business_name} · {doc.doc_type.replace("_", " ")}
            </p>
            <h1 className="truncate text-xl font-bold">{doc.title}</h1>
          </div>
        </div>
        <Badge variant={isSigned ? "default" : "secondary"} className="capitalize">
          {doc.status}
        </Badge>
      </header>

      <article className="glass space-y-4 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3 text-sm">
          <span>
            Prepared for: <b>{doc.customer_name}</b>
          </span>
          {doc.amount > 0 && (
            <span className="text-lg font-bold tabular-nums">
              {formatGlobalMoney(doc.amount, doc.currency)}
            </span>
          )}
        </div>
        {doc.body ? (
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {doc.body}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Review the details above and sign electronically below.
          </p>
        )}
        {doc.expires_at && (
          <p className="text-xs text-muted-foreground tabular-nums">
            Valid until {new Date(doc.expires_at).toLocaleDateString()}
          </p>
        )}
      </article>

      {isSigned ? (
        <section className="glass space-y-2 rounded-2xl border-success/30 p-5 text-sm">
          <p className="flex items-center gap-2 font-semibold text-success">
            <CheckCircle2 className="size-5" /> Electronically signed by {doc.signer_name}
          </p>
          {doc.signed_at && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Timestamp: {new Date(doc.signed_at).toUTCString()}
            </p>
          )}
          {doc.signature_sha256 && (
            <p className="flex items-start gap-1.5 break-all font-mono text-[11px] text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" />
              SHA-256: {doc.signature_sha256}
            </p>
          )}
        </section>
      ) : (
        <form onSubmit={onSign} className="glass grid gap-3 rounded-2xl p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <FileSignature className="size-5 text-primary" /> Electronic signature
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="cp-name">Full legal name *</Label>
              <Input
                id="cp-name"
                required
                maxLength={120}
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cp-email">Email (for copy/audit)</Label>
              <Input
                id="cp-email"
                type="email"
                maxLength={200}
                value={signerEmail}
                onChange={(e) => setSignerEmail(e.target.value)}
              />
            </div>
          </div>
          {signerName.trim() && (
            <div className="rounded-xl border border-dashed border-border bg-surface-alt/50 px-4 py-3 font-serif text-2xl italic">
              {signerName.trim()}
            </div>
          )}
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <Checkbox
              className="mt-0.5 shrink-0"
              checked={agreed}
              onCheckedChange={(v) => setAgreed(v === true)}
              aria-label="Agree to electronic signature"
            />
            <span>
              I agree that my typed name constitutes my legally binding electronic signature and will
              be sealed with a SHA-256 audit hash.
            </span>
          </label>
          <Button type="submit" variant="hero" disabled={busy || !signerName.trim()}>
            {busy && <Loader2 className="animate-spin" />} Sign &amp; seal document
          </Button>
        </form>
      )}
    </main>
  );
}
