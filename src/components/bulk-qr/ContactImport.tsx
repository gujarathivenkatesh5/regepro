import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { assignBulkContacts } from "@/lib/bulk-qr/functions";
import { splitContactRows, type ContactRowError } from "@/lib/bulk-qr/batch-input";
import { downloadSampleCsv, parseCsvObjectsSmart } from "@/lib/csv-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ContactImport({ available, onDone }: { available: { id: string; qr_id: string }[]; onDone: () => void }) {
  const assign = useServerFn(assignBulkContacts);
  const [rows, setRows] = useState<{ name: string; contact: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState<"whatsapp" | "sms" | "email">("whatsapp");
  const [invalid, setInvalid] = useState<ContactRowError[]>([]);

  async function submit() {
    setBusy(true);
    let assigned = 0;
    try {
      if (rows.length > available.length) {
        throw new Error("Not enough unassigned invitations. Generate additional QR codes first.");
      }
      for (let offset = 0; offset < rows.length; offset += 500) {
        const chunk = rows.slice(offset, offset + 500).map((r, i) => {
          const qr = available[offset + i];
          if (!qr) throw new Error("Invitation unavailable");
          return { ...r, id: qr.id };
        });
        const result = await assign({ data: { rows: chunk, channel } });
        assigned += result.assigned;
      }
      toast.success(`${assigned} recipients assigned unique invitations`);
      setRows([]);
      onDone();
    } catch (e) {
      setError(`${assigned} assigned. ${e instanceof Error ? e.message : "Assignment failed"}`);
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Contact-list distribution</h2>
        <Button type="button" size="sm" variant="ghost" className="min-h-7 gap-1 px-2 text-xs" onClick={() => downloadSampleCsv("bulkQrContacts")}>
          <Download className="size-3.5" /> Sample CSV
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <Label htmlFor="bulk-contact-csv">CSV contacts: name/business, phone/contact/email</Label>
          <Input
            id="bulk-contact-csv"
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setError("");
              if (file.size > 2_000_000) {
                setError("Contact CSV must be under 2 MB");
                return;
              }
              const { headers, objects, hasHeaderRow } = parseCsvObjectsSmart(await file.text());
              if (!objects.length || objects.length > 5000) {
                setError("Upload a CSV with 1–5,000 contact rows.");
                return;
              }
              const split = splitContactRows(objects, channel);
              setInvalid(split.invalid);
              setRows(split.valid.map(({ name, contact }) => ({ name, contact })));
              if (!hasHeaderRow && split.valid.length) {
                toast.info("No header row detected — auto-assigned columns from row values.");
              }
              if (!split.valid.length) {
                const cols = headers.length ? ` Found columns: ${headers.slice(0, 8).join(", ")}.` : "";
                setError(`No valid ${channel === "email" ? "email" : "phone"} contacts found.${cols} Fix the rows listed below and upload again.`);
              }
            }}
          />
        </div>
        <div className="min-w-0">
          <Label htmlFor="bulk-contact-channel">Distribution channel</Label>
          <select
            id="bulk-contact-channel"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value as typeof channel);
              setRows([]);
              setInvalid([]);
            }}
          >
            <option value="whatsapp">WhatsApp — manual sharing</option>
            <option value="sms">SMS — export handoff</option>
            <option value="email">Email — export handoff</option>
          </select>
        </div>
      </div>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      {invalid.length > 0 && (
        <div className="rounded-md border border-destructive/40 p-3 text-sm">
          <p className="font-medium">
            {invalid.length} row{invalid.length === 1 ? "" : "s"} skipped
            {rows.length ? ` — ${rows.length} valid contact${rows.length === 1 ? "" : "s"} ready` : ""}:
          </p>
          <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-muted-foreground">
            {invalid.slice(0, 200).map((r) => (
              <li key={r.row}>Row {r.row}: {r.reason}</li>
            ))}
          </ul>
          {invalid.length > 200 && <p className="mt-1 text-muted-foreground">…and {invalid.length - 200} more</p>}
        </div>
      )}
      {rows.length > 0 && <p className="text-sm tabular-nums">{rows.length} contacts · {available.length} available invitations</p>}
      <Button disabled={busy || !rows.length} onClick={() => void submit()}>
        {busy ? "Assigning…" : "Assign unique invitations"}
      </Button>
    </section>
  );
}
