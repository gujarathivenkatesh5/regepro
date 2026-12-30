import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SectionCard } from "./shared";
import { actOnAiBatch, aiBatchHistory, aiBatchProviders, startAiBatch, testAiBatchCandidate, uploadAiBatch } from "@/lib/ai-batch.functions";
import { parseAiKeyImport, type ParsedAiKey } from "@/lib/ai-key-import";
import { maskKey } from "@/lib/ai-features";
import { emitLiveSync } from "@/lib/live-sync";
import { sanitizeErrorText } from "@/lib/db-errors";

type Preview = ParsedAiKey & { id: number; providerId: string; selected: boolean; test: "Untested" | "Connected" | "Failed"; testError?: string };
const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

/** Shared scoped importer. Raw input lives only in memory until encrypted ingestion finishes. */
export function AiBulkImport({ businessId }: { businessId?: string }) {
  const scope = businessId ? { businessId } : {};
  const qc = useQueryClient();
  const providersFn = useServerFn(aiBatchProviders); const historyFn = useServerFn(aiBatchHistory);
  const start = useServerFn(startAiBatch); const upload = useServerFn(uploadAiBatch); const action = useServerFn(actOnAiBatch); const test = useServerFn(testAiBatchCandidate);
  const providers = useQuery({ queryKey: ["ai-batch-providers", businessId], queryFn: () => providersFn({ data: scope }) });
  const history = useQuery({ queryKey: ["ai-batch-history", businessId], queryFn: () => historyFn({ data: scope }), refetchInterval: (query) => query.state.data?.some((job) => ["queued", "processing"].includes(job.status)) ? 5000 : false });
  const [paste, setPaste] = useState(""); const [defaultProvider, setDefaultProvider] = useState("");
  const [rows, setRows] = useState<Preview[]>([]); const [issues, setIssues] = useState<string[]>([]);
  const [fileName, setFileName] = useState(""); const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0); const [jobId, setJobId] = useState<string | null>(null);
  const [previewPage, setPreviewPage] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = useQuery({ queryKey: ["ai-batch-detail", businessId, detailId], enabled: !!detailId, queryFn: () => historyFn({ data: { ...scope, ...(detailId ? { jobId: detailId } : {}) } }), refetchInterval: (query) => query.state.data?.some((job) => ["queued", "processing"].includes(job.status)) ? 5000 : false });
  const choices = providers.data ?? [];
  const change = (id: number, values: Partial<Preview>) => setRows((old) => old.map((row) => row.id === id ? { ...row, ...values } : row));

  function parse(text: string, name: string) {
    const parsed = parseAiKeyImport(text, name);
    setFileName(name); setPaste(""); setJobId(null); setProgress(0); setPreviewPage(0);
    setIssues(parsed.issues.map((issue) => `Row ${issue.line}: ${issue.reason}`));
    setRows(parsed.items.map((row, index) => {
      const hinted = row.provider ?? (/^sk-ant-/.test(row.key) ? "Anthropic" : /^AIza/.test(row.key) ? "Gemini" : /^gsk_/.test(row.key) ? "Groq" : row.label.replace(/_API_KEY.*$/i, ""));
      const match = choices.filter((provider) => provider.id === hinted || provider.name.toLowerCase() === hinted.toLowerCase() || (hinted === "Anthropic" && provider.protocol === "anthropic") || (hinted === "Gemini" && provider.protocol === "gemini"));
      return { ...row, id: index, providerId: defaultProvider || (match.length === 1 ? match[0]?.id ?? "" : ""), selected: true, test: "Untested" };
    }));
  }

  async function testRows(selected: Preview[]) {
    const queue = selected.filter((r) => Boolean(r.providerId));
    if (!queue.length) {
      toast.info("Map a provider for at least one row before testing.");
      return;
    }
    setBusy(true);
    let passed = 0;
    let failed = 0;
    try {
      for (let i = 0; i < queue.length; i += 4) {
        const batch = queue.slice(i, i + 4);
        await Promise.all(batch.map(async (row) => {
          try {
            const result = await test({ data: { ...scope, providerId: row.providerId, label: row.label, key: row.key } });
            if (result.ok) {
              passed++;
              change(row.id, { test: "Connected", testError: "" });
            } else {
              failed++;
              change(row.id, { test: "Failed", testError: ("error" in result && result.error) ? sanitizeErrorText(String(result.error)).slice(0, 140) : "Connection failed" });
            }
          } catch (e) {
            failed++;
            change(row.id, { test: "Failed", testError: e instanceof Error ? sanitizeErrorText(e.message).slice(0, 140) : "Connection failed" });
          }
        }));
      }
      if (failed === 0) toast.success(`${passed} key(s) connected successfully.`);
      else toast.warning(`${passed} connected · ${failed} failed (review errors in the table).`);
    } catch { toast.error("Connection testing could not be completed."); }
    finally { setBusy(false); }
  }

  async function ingest() {
    if (busy || !rows.length || rows.some((row) => !row.providerId || !row.label.trim())) return;
    setBusy(true);
    let current = jobId;
    try {
      if (!current) { const job = await start({ data: { ...scope, count: rows.length, fileName } }); current = job.id; setJobId(current); }
      for (let offset = progress; offset < rows.length; offset += 50) {
        const result = await upload({ data: { ...scope, jobId: current, offset, items: rows.slice(offset, offset + 50).map((row) => ({ providerId: row.providerId, label: row.label, key: row.key })) } });
        setProgress(result.uploaded);
      }
      // The entire upload is durable before confirmation; closing during upload still needs the source file.
      await action({ data: { ...scope, jobId: current, action: "confirm" } });
      setRows([]); setPaste(""); setJobId(null); setProgress(0); setDetailId(current);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ai-batch-history", businessId] }),
        qc.invalidateQueries({ queryKey: ["ai-batch-detail", businessId] }),
        qc.invalidateQueries({ queryKey: ["ai-setup"] }),
        qc.invalidateQueries({ queryKey: ["ai-diagnostics"] }),
        qc.invalidateQueries({ queryKey: ["ai-overview"] }),
        qc.invalidateQueries({ queryKey: ["ai-model-speed"] }),
        qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-models", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] }),
        qc.invalidateQueries({ queryKey: ["ai-branches", businessId] }),
        qc.invalidateQueries({ queryKey: ["ai-onboarding", businessId] }),
      ]);
      emitLiveSync({ ...(businessId ? { businessId } : {}), domains: ["ai"] });
      toast.success("Import submitted. Auto-discovery checks imported keys; review key & model status next.");
    } catch { toast.error("Import could not finish. Retry to resume the encrypted upload."); }
    finally { setBusy(false); }
  }

  async function jobAction(id: string, kind: "confirm" | "cancel") {
    setBusy(true);
    try {
      await action({ data: { ...scope, jobId: id, action: kind } });
      await Promise.all([
        history.refetch(),
        detail.refetch(),
        qc.invalidateQueries({ queryKey: ["ai-setup"] }),
        qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-models", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] }),
      ]);
      emitLiveSync({ ...(businessId ? { businessId } : {}), domains: ["ai"] });
    }
    catch { toast.error("The import action could not be completed."); }
    finally { setBusy(false); }
  }

  const shownRows = rows.slice(previewPage * 50, previewPage * 50 + 50);
  return <SectionCard title="Bulk import API keys">
    {providers.error ? <p role="alert" className="text-destructive">Provider access could not be loaded.</p> : <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Import default provider" className={selectClass} disabled={busy || !!jobId} value={defaultProvider} onChange={(e) => setDefaultProvider(e.target.value)}><option value="">Detect or map each provider</option>{choices.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}</select>
        <Input aria-label="API key import file" className="max-w-sm" type="file" accept=".txt,.csv,.json,.env" disabled={busy || !!jobId} onChange={async (e) => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) { toast.error("The upload size limit is 5 MB. Split larger files."); return; }
          try { parse(await file.text(), file.name); } catch { toast.error("The file could not be read."); }
        }} />
      </div>
      {!rows.length && <><Textarea aria-label="Paste API keys" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} autoComplete="off" /><Button className="justify-self-start" variant="outline" disabled={!paste.trim() || busy} onClick={() => parse(paste, "pasted.txt")}><FileUp /> Preview</Button></>}
      {issues.length > 0 && <p className="text-sm text-destructive">{issues.slice(0, 20).join(" · ")}</p>}
      {rows.length > 0 && <>
        <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => void testRows(rows.filter((row) => row.selected))}><RefreshCw /> Test selected</Button><Button variant="outline" disabled={busy} onClick={() => void testRows(rows)}>Test all</Button><Button variant="hero" disabled={busy || rows.some((row) => !row.providerId || !row.label.trim())} onClick={() => void ingest()}>{busy ? <Loader2 className="animate-spin" /> : <FileUp />} {jobId ? "Resume upload" : "Confirm import"}</Button></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm tabular-nums"><thead className="text-left text-muted-foreground"><tr><th>Select</th><th>Provider</th><th>Label</th><th>Credential</th><th>Validation</th><th>Connection</th><th /></tr></thead><tbody>{shownRows.map((row) => <tr key={row.id} className="border-t border-border"><td><Checkbox aria-label={`Select row ${row.id + 1}`} checked={row.selected} onCheckedChange={(checked) => change(row.id, { selected: !!checked })} /></td><td><select aria-label={`Provider row ${row.id + 1}`} className={selectClass} disabled={busy || !!jobId} value={row.providerId} onChange={(e) => change(row.id, { providerId: e.target.value, test: "Untested" })}><option value="">Choose provider</option>{choices.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}</select></td><td><Input aria-label={`Label row ${row.id + 1}`} disabled={busy || !!jobId} value={row.label} maxLength={80} onChange={(e) => change(row.id, { label: e.target.value })} /></td><td>{maskKey(row.key.slice(-4))}</td><td>{row.providerId && row.label.trim() ? "Valid" : "Mapping needed"}</td><td>{row.test}{row.testError ? <span className="block max-w-[200px] truncate text-[11px] text-destructive" title={row.testError}>{row.testError}</span> : null}</td><td><Button variant="ghost" size="icon" aria-label={`Remove row ${row.id + 1}`} disabled={busy || !!jobId} onClick={() => setRows((old) => old.filter((item) => item.id !== row.id))}><Trash2 /></Button></td></tr>)}</tbody></table></div>
        <div className="flex items-center gap-3 text-sm tabular-nums"><Button variant="outline" disabled={previewPage === 0} onClick={() => setPreviewPage((page) => page - 1)}>Previous</Button><span>{rows.length} rows · {progress} securely uploaded</span><Button variant="outline" disabled={(previewPage + 1) * 50 >= rows.length} onClick={() => setPreviewPage((page) => page + 1)}>Next</Button></div>
      </>}
    </div>}
    <div className="mt-4 border-t border-border pt-3"><h3 className="font-medium">Import history</h3>{history.error ? <p role="alert" className="text-destructive">Import history unavailable.</p> : history.data?.map((job) => <div key={job.id} className="flex flex-wrap items-center gap-2 border-b border-border py-2 text-sm tabular-nums"><span>{job.file_name || "Key import"} · {job.status} · {job.imported} imported · {job.duplicates} duplicates · {job.failed} failed</span><Button variant="ghost" size="sm" onClick={() => setDetailId(job.id)}>Results</Button>{["partial", "paused"].includes(job.status) && <Button variant="outline" disabled={busy} onClick={() => void jobAction(job.id, "confirm")}>Retry</Button>}{["uploading", "queued", "processing", "paused", "partial"].includes(job.status) && <Button variant="ghost" disabled={busy} onClick={() => void jobAction(job.id, "cancel")}>Cancel</Button>}{job.safe_error && <p className="text-destructive">{job.safe_error}</p>}</div>)}</div>
    {detail.data?.[0] && <div className="mt-3 grid max-h-72 gap-1 overflow-y-auto text-xs">{detail.data[0].records.map((row) => <p key={row.row_number}>{row.label} · {maskKey(row.last4)} · {row.status}{row.safe_error ? ` · ${row.safe_error}` : ""}</p>)}</div>}
  </SectionCard>;
}