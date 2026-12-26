import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { Brand } from "@/components/Brand";
import { brandQuery } from "@/hooks/use-brand";
import { BUILT_IN_QR, brandVcard, cleanCampaignCode, resolveBrandDestination, type BrandSettings } from "@/lib/brand-contact";

// Scan target for our company's own QR codes: counts the scan, then opens WhatsApp / call / contact page / saved contact.
export const Route = createFileRoute("/go/$code")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Opening… — ReviewGeniePro" },
      { name: "description", content: "Connecting you with the ReviewGeniePro team." },
      { property: "og:title", content: "Contact the ReviewGeniePro team" },
      { property: "og:description", content: "Scan to call, WhatsApp or save the ReviewGeniePro contact." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GoPage,
});

function downloadVcard(s: BrandSettings) {
  const blob = new Blob([brandVcard(s, window.location.origin)], { type: "text/vcard" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `${s.brand_name}.vcf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function GoPage() {
  const { code: raw } = Route.useParams();
  const navigate = useNavigate();
  const [vcard, setVcard] = useState<BrandSettings | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadErr, setLoadErr] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setVcard(null);
    setMissing(false);
    setLoadErr(false);
    (async () => {
      const code = cleanCampaignCode(raw);
      const settings = await brandQuery.queryFn();
      let dest: string | null = BUILT_IN_QR.some((b) => b.code === code) ? code : null;
      let campaign = "";
      if (!dest) {
        const { data, error } = await supabase.from("brand_campaigns").select("code, destination").eq("code", code).eq("active", true).maybeSingle();
        if (error) throw error;
        if (data) { dest = data.destination; campaign = data.code; }
      }
      if (cancelled) return;
      // Wait briefly so external navigations (WhatsApp / tel: / mailto:) don't abort the scan log.
      await Promise.race([
        supabase.rpc("track_brand_event", { _kind: "qr_scan", _campaign: (campaign || code).slice(0, 60), _page: "/go" }).then(() => undefined, () => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 450)),
      ]);
      if (!dest) { setMissing(true); return; }
      const r = resolveBrandDestination(dest, settings, campaign);
      if (r.kind === "external") window.location.replace(r.href);
      else if (r.kind === "vcard") { setVcard(settings); downloadVcard(settings); }
      else if (r.href.startsWith("/contact")) void navigate({ to: "/contact", search: campaign ? { src: campaign } : {}, replace: true });
      else if (r.href.startsWith("/register")) void navigate({ to: "/register", search: campaign ? { src: campaign } : {}, replace: true });
      else void navigate({ to: "/", replace: true });
    })().catch(() => {
      if (!cancelled) setLoadErr(true);
    });
    return () => { cancelled = true; };
  }, [raw, navigate]);

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="glass max-w-sm rounded-2xl p-8 text-center">
        <Brand />
        {vcard ? (
          <>
            <p className="mt-4 text-muted-foreground">Save our contact to your phone.</p>
            <Button className="mt-4" variant="hero" onClick={() => downloadVcard(vcard)}><Download /> Save Our Contact</Button>
          </>
        ) : loadErr ? (
          <>
            <p role="alert" className="mt-4 text-sm text-destructive">Couldn&apos;t open this link right now.</p>
            <Button asChild className="mt-4" variant="hero"><Link to="/contact">Contact Our Team</Link></Button>
          </>
        ) : missing ? (
          <>
            <p className="mt-4 text-muted-foreground">This QR code is no longer active.</p>
            <Button asChild className="mt-4" variant="hero"><Link to="/contact">Contact Our Team</Link></Button>
          </>
        ) : (
          <p className="mt-4 flex items-center justify-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Connecting you with our team…</p>
        )}
      </div>
    </div>
  );
}
