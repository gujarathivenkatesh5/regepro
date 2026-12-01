import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/review/copy-text";

/** Plain steps for writing a card's link to an NFC chip. The app never claims a chip was written. */
export function NfcGuide({ url }: { url: string }) {
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-xs leading-relaxed">
      <p className="text-sm font-medium">How to encode the NFC chip</p>
      <p className="text-muted-foreground">The printed card has no NFC by itself. It works only with an NFC chip (sticker or inlay) embedded in or stuck to the card — ask your printer for NFC PVC cards with an NTAG213, NTAG215 or NTAG216 chip.</p>
      <ol className="list-decimal space-y-1 pl-4">
        <li>Install an NFC writing app on an NFC-capable phone (for example NFC Tools on Android or iPhone XS and newer).</li>
        <li>Choose <b>Write</b> → <b>Add a record</b> → <b>URL / URI</b>, and paste the link below.</li>
        <li>Tap <b>Write</b> and hold the phone against the chip location until the app confirms.</li>
        <li>Test it: lock the phone screen off and on, then tap the card — the link should open.</li>
        <li>Only after testing, you may <b>lock</b> the chip (read-only) in the app. Locking is permanent.</li>
      </ol>
      {url ? (
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1">{url}</code>
          <Button size="sm" variant="glass" onClick={async () => { if (await copyText(url)) toast.success("NFC link copied"); }}><Copy /> Copy</Button>
        </div>
      ) : (
        <p className="text-muted-foreground">This card has no NFC link.</p>
      )}
      <p className="text-muted-foreground">This screen only prepares the link and instructions. A chip is encoded only when your phone or NFC writer confirms it.</p>
    </div>
  );
}
