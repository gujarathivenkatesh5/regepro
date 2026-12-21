import { useEffect, useState } from "react";
import { parseWhatsAppNumber, whatsappFieldValue } from "@/lib/whatsapp";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, ExternalLink, KeyRound, Save, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { getBulkBrand, getManagedQr, revokeManageLink, rotateManageLink, saveManagedBusiness, type ManagedQr } from "@/lib/bulk-qr/functions";
import { destinationPayload, type BulkBrand } from "@/lib/bulk-qr/rules";
import { downloadQrSet } from "@/lib/bulk-qr/downloads";
import { invitationOrigin } from "@/lib/public-origin";
import { BulkIdentity } from "./Branding";
import { QrPreview } from "./CustomerDashboard";

/** Passwordless management page. The secret key travels in the URL fragment (#k=…), so it never reaches server logs or referrers. */
export function ManageLinkPage() {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { const k = new URLSearchParams(window.location.hash.slice(1)).get("k") ?? ""; setKey(/^[a-f0-9]{64}$/.test(k) ? k : ""); };
    read(); window.addEventListener("hashchange", read); return () => window.removeEventListener("hashchange", read);
  }, []);
  const load = useServerFn(getManagedQr), loadBrand = useServerFn(getBulkBrand);
  const brand = useQuery({ queryKey: ["bulk-brand"], queryFn: () => loadBrand() });
  const managed = useQuery({ queryKey: ["bulk-manage", key], enabled: !!key, retry: false, queryFn: () => load({ data: { key: key! } }) });
  if (key === null || brand.isLoading || (key && managed.isLoading)) return <main className="mx-auto max-w-3xl px-5 py-10"><p>Opening your management page…</p></main>;
  if (brand.error || !brand.data) return <main className="mx-auto max-w-3xl px-5 py-10"><p role="alert">This page could not be loaded. Please try again.</p></main>;
  if (!key || managed.error || !managed.data) return <main className="mx-auto max-w-3xl px-5 py-10"><BulkIdentity brand={brand.data} /><h1 className="mt-8 text-2xl font-semibold">This management link is not valid</h1><p className="mt-2 text-muted-foreground">It may have expired, been replaced or been switched off. Call our support team to verify your business and get a new link.</p><PlatformSupportCta /></main>;
  return <Managed keyValue={key} data={managed.data} brand={brand.data} onKey={(k) => { window.location.hash = `k=${k}`; setKey(k); }} onRevoked={() => { window.location.hash = ""; setKey(""); }} />;
}

function Managed({ keyValue, data, brand, onKey, onRevoked }: { keyValue: string; data: ManagedQr; brand: BulkBrand; onKey: (k: string) => void; onRevoked: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveManagedBusiness), rotate = useServerFn(rotateManageLink), revoke = useServerFn(revokeManageLink);
  const b = data.business;
  const [d, setD] = useState({ name: b.name, description: b.description, phone: b.phone, address: b.address, website: b.website, whatsapp: whatsappFieldValue(b.whatsapp) });
  const url = destinationPayload({ qrId: data.qrId, destination: data.destination, googleUrl: data.googleUrl }, invitationOrigin());
  const saveMut = useMutation({ mutationFn: () => { const wa = parseWhatsAppNumber(d.whatsapp); if (!wa.ok) throw new Error(wa.error); return save({ data: { key: keyValue, ...d, whatsapp: wa.value } }); }, onSuccess: () => { toast.success("Business webpage updated"); void qc.invalidateQueries({ queryKey: ["bulk-manage", keyValue] }); }, onError: (e: Error) => toast.error(e.message) });
  const rotateMut = useMutation({ mutationFn: () => rotate({ data: { key: keyValue } }), onSuccess: (r) => { onKey(r.key); toast.success("New link created. The old link no longer works — save this page's new address."); }, onError: (e: Error) => toast.error(e.message) });
  const revokeMut = useMutation({ mutationFn: () => revoke({ data: { key: keyValue } }), onSuccess: () => { toast.success("This management link is switched off"); onRevoked(); }, onError: (e: Error) => toast.error(e.message) });
  const active = data.status === "activated" && b.accountStatus === "active";
  return (
    <main className="mx-auto max-w-4xl px-5 py-8">
      <BulkIdentity brand={brand} />
      <h1 className="mt-7 text-3xl font-semibold">{b.name}</h1>
      <p className="mt-1 font-mono text-xs text-muted-foreground">{b.bid} · {data.qrId}</p>
      <div className="mt-6 grid gap-7 md:grid-cols-[1fr_280px]">
        <div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-muted-foreground">Product</dt><dd>{data.product === "basic" ? "Free Basic Business QR" : "Smart AI Review QR"}</dd></div>
            <div><dt className="text-muted-foreground">QR status</dt><dd>{active ? "Active" : "Switched off — contact support"}</dd></div>
            <div><dt className="text-muted-foreground">Plan</dt><dd>{data.product === "basic" ? "Free forever · no AI credits" : data.trialStarted ? `Free trial until ${b.trialEnds ?? "—"} · no automatic charge` : "Paid features locked until a plan is bought"}</dd></div>
            <div><dt className="text-muted-foreground">This link expires</dt><dd>{new Date(data.expiresAt).toLocaleDateString("en-IN")}</dd></div>
          </dl>
          <a href={url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 break-all text-primary underline"><ExternalLink className="size-4" />{data.destination === "google" ? "Open Google Review destination" : "Open my business webpage"}</a>
          {data.destination === "webpage" && active && (
            <form className="mt-6 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); saveMut.mutate(); }}>
              <h2 className="text-lg font-semibold sm:col-span-2">Edit business webpage</h2>
              {([["name", "Business name"], ["phone", "Business mobile"], ["whatsapp", "Business WhatsApp"], ["website", "Website (https://)"]] as const).map(([k, label]) => <div key={k}><Label htmlFor={`manage-${k}`}>{label}</Label><Input id={`manage-${k}`} type={k === "phone" || k === "whatsapp" ? "tel" : "text"} inputMode={k === "phone" || k === "whatsapp" ? "tel" : undefined} placeholder={k === "whatsapp" ? "Phone number, e.g. +91 98765 43210" : undefined} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></div>)}
              <div className="sm:col-span-2"><Label htmlFor="manage-address">Business address</Label><Textarea id="manage-address" value={d.address} onChange={(e) => setD({ ...d, address: e.target.value })} /></div>
              <div className="sm:col-span-2"><Label htmlFor="manage-description">Description</Label><Textarea id="manage-description" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></div>
              <Button type="submit" disabled={saveMut.isPending}><Save />{saveMut.isPending ? "Saving…" : "Save webpage"}</Button>
            </form>
          )}
        </div>
        <div>
          <QrPreview url={url} qrId={data.qrId} brand={brand} />
          <div className="mt-3 flex gap-2"><Button variant="outline" onClick={() => void downloadQrSet([{ qrId: data.qrId, url }], brand, "png")}><Download />PNG</Button><Button variant="outline" onClick={() => void downloadQrSet([{ qrId: data.qrId, url }], brand, "pdf")}><Download />PDF</Button></div>
        </div>
      </div>
      <section className="mt-10 rounded-lg border border-border p-4">
        <h2 className="flex items-center gap-2 font-semibold"><KeyRound className="size-4" />Link security</h2>
        <p className="mt-1 text-sm text-muted-foreground">Anyone with this page's address can edit your webpage. Replace it if you shared it by mistake; switch it off when you no longer need it. Your QR code keeps working either way.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(window.location.href).then(() => toast.success("Link copied"), () => toast.error("Copy failed")); }}><Copy />Copy this link</Button>
          <Button variant="outline" disabled={rotateMut.isPending} onClick={() => rotateMut.mutate()}><KeyRound />Replace with a new link</Button>
          <Button variant="destructive" disabled={revokeMut.isPending} onClick={() => { if (window.confirm("Switch off this management link? You will need support to get a new one.")) revokeMut.mutate(); }}><ShieldOff />Switch off this link</Button>
        </div>
      </section>
      <PlatformSupportCta />
    </main>
  );
}
