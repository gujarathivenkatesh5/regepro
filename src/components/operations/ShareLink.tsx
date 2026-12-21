import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy, Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/review/copy-text";
import { invitationOrigin } from "@/lib/public-origin";

/** A customer link with copy, open and QR download — used by every industry tool. */
export function ShareLink({ path, label, fileName }: { path: string; label: string; fileName: string }) {
  const [url, setUrl] = useState(path);
  useEffect(() => { setUrl(`${invitationOrigin()}${path}`); }, [path]);
  async function qr() {
    const data = await QRCode.toDataURL(url, { width: 1000, margin: 2, errorCorrectionLevel: "M" });
    const a = document.createElement("a");
    a.href = data;
    a.download = `${fileName}.png`;
    a.click();
  }
  return (
    <div className="glass flex flex-wrap items-center gap-2 rounded-2xl p-3 text-sm">
      <span className="font-medium">{label}</span>
      <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{url}</code>
      <Button size="sm" variant="ghost" aria-label="Copy link" onClick={async () => { if (await copyText(url)) toast.success("Link copied"); else toast.error("Could not copy the link"); }}><Copy /></Button>
      <Button size="sm" variant="ghost" asChild><a href={path} target="_blank" rel="noreferrer" aria-label="Open link"><ExternalLink /></a></Button>
      <Button size="sm" variant="glass" onClick={qr}><Download /> QR</Button>
    </div>
  );
}

export function errMsg(e: unknown) {
  return e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "Something went wrong";
}
