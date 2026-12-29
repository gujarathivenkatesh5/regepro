import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import {
  DOC_CATEGORIES, HR_BUCKET, categoryLabel, checkHrFile, downloadName, expiryState, formatBytes, hrFilePath,
} from "@/lib/hr-documents";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { errorText } from "./usePeopleRefs";

type Doc = Tables<"staff_documents">;
const today = () => new Date().toISOString().slice(0, 10);

async function openFile(d: Doc) {
  // Download through the signed-in session so no reusable link is ever handed out.
  const { data, error } = await supabase.storage.from(HR_BUCKET).download(d.file_path);
  if (error || !data) { toast.error("Couldn't open this file — you may not have access"); return; }
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url; a.download = downloadName(d.file_name, d.title, d.mime_type);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function ExpiryBadge({ d }: { d: Doc }) {
  const st = expiryState(d.expires_on, today());
  if (st === "expired") return <Badge variant="destructive">Expired {d.expires_on}</Badge>;
  if (st === "expiring") return <Badge variant="secondary">Expires {d.expires_on}</Badge>;
  if (st === "valid") return <span className="text-xs text-muted-foreground">Valid till {d.expires_on}</span>;
  return null;
}

/** Staff self-view: only documents the business shared with them. */
export function MyDocumentsTab({ staffId }: { staffId: string }) {
  const { data: docs = [], error, isLoading, refetch } = useQuery({
    queryKey: ["my-hr-docs", staffId],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_documents").select("*").eq("staff_id", staffId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  return (
    <SectionCard title="My documents" description="Documents your employer has shared with you. Only you and your HR managers can open them.">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>{errorText(error)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : docs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No documents shared with you yet.</p>
      ) : (
        <ul className="grid gap-2">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 p-3">
              <FileText className="size-5 shrink-0 text-primary" />
              <div className="min-w-[160px] flex-1">
                <p className="truncate font-medium">{d.title}</p>
                <p className="truncate text-xs text-muted-foreground">{categoryLabel(d.category)} · {formatBytes(d.size_bytes)} · added {d.created_at.slice(0, 10)}</p>
              </div>
              <ExpiryBadge d={d} />
              <Button size="sm" variant="glass" onClick={() => void openFile(d)}><Download /> Download</Button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

/** Owner / HR view: pick a staff member, upload, share, download and delete their documents. */
export function HrDocumentsTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const staffQ = useQuery({
    queryKey: ["hr-staff", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_members").select("id, full_name, job_title, status").eq("business_id", businessId).is("deleted_at", null).order("full_name");
      if (error) throw error;
      return data;
    },
  });
  const docsQ = useQuery({
    queryKey: ["hr-docs", businessId],
    queryFn: async () =>
      readAllPages((from, to) =>
        supabase
          .from("staff_documents")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
  });
  const staff = staffQ.data ?? [];
  const docs = docsQ.data ?? [];
  const isLoading = docsQ.isLoading;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["hr-docs", businessId] });
  const [staffId, setStaffId] = useState("all");
  const t = today();
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.full_name ?? "Former staff";
  const shown = useMemo(() => (staffId === "all" ? docs : docs.filter((d) => d.staff_id === staffId)), [docs, staffId]);
  const expired = docs.filter((d) => expiryState(d.expires_on, t) === "expired").length;
  const expiring = docs.filter((d) => expiryState(d.expires_on, t) === "expiring").length;

  async function toggleShare(d: Doc, v: boolean) {
    const { error } = await supabase.from("staff_documents").update({ visible_to_staff: v }).eq("id", d.id);
    if (error) toast.error(errorText(error)); else refresh();
  }
  async function remove(d: Doc) {
    if (!confirm(`Delete "${d.title}"? This cannot be undone.`)) return;
    // Delete DB row FIRST so a failed delete never leaves a dangling row pointing to a purged file.
    const { error } = await supabase.from("staff_documents").delete().eq("id", d.id).eq("business_id", businessId);
    if (error) { toast.error(errorText(error)); return; }
    const { error: e1 } = await supabase.storage.from(HR_BUCKET).remove([d.file_path]);
    if (e1) toast.warning(`Document removed, but storage cleanup failed: ${errorText(e1)}`);
    else toast.success("Document deleted");
    refresh();
  }

  if (staffQ.error || docsQ.error) {
    return (
      <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
        <span>{errorText(staffQ.error ?? docsQ.error)}</span>
        <Button size="sm" variant="outline" onClick={() => { void staffQ.refetch(); void docsQ.refetch(); }}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Documents" value={isLoading ? "…" : docs.length} />
        <Stat label="Shared with staff" value={docs.filter((d) => d.visible_to_staff).length} />
        <Stat label="Expiring in 30 days" value={expiring} />
        <Stat label="Expired" value={expired} />
      </div>

      <UploadCard businessId={businessId} staff={staff} defaultStaff={staffId === "all" ? "" : staffId} onDone={refresh} />

      <SectionCard title="HR documents" description="Private files for each person. Only owners, managers and roles with “Manage HR documents” can see them; staff see only files you share with them.">
        <SimpleSelect id="hr-filter" label="Show" value={staffId} onChange={setStaffId} className="mb-3 max-w-xs" options={[{ value: "all", label: "Everyone" }, ...staff.map((s) => ({ value: s.id, label: s.full_name }))]} />
        {shown.length === 0 ? <p className="text-sm text-muted-foreground">No documents yet.</p> : (
          <ul className="grid gap-2">
            {shown.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 p-3">
                <FileText className="size-5 shrink-0 text-primary" />
                <div className="min-w-[160px] flex-1">
                  <p className="truncate font-medium">{d.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{nameOf(d.staff_id)} · {categoryLabel(d.category)} · {formatBytes(d.size_bytes)} · {d.created_at.slice(0, 10)}</p>
                </div>
                <ExpiryBadge d={d} />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch className="shrink-0" checked={d.visible_to_staff} onCheckedChange={(v) => void toggleShare(d, v)} aria-label={`Share ${d.title} with staff member`} /> Staff can see
                </label>
                <Button size="sm" variant="glass" onClick={() => void openFile(d)} aria-label={`Download ${d.title}`}><Download /></Button>
                <Button size="sm" variant="ghost" onClick={() => void remove(d)} aria-label={`Delete ${d.title}`}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function UploadCard({ businessId, staff, defaultStaff, onDone }: { businessId: string; staff: { id: string; full_name: string }[]; defaultStaff: string; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ staff: "", title: "", category: "other", expires: "", share: false });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const who = f.staff || defaultStaff;

  async function upload() {
    if (!who) { toast.error("Choose a staff member"); return; }
    if (!file) { toast.error("Choose a file"); return; }
    const bad = checkHrFile(file);
    if (bad) { toast.error(bad); return; }
    setBusy(true);
    const path = hrFilePath(businessId, who, file.type, crypto.randomUUID());
    const up = await supabase.storage.from(HR_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) { setBusy(false); toast.error(errorText(up.error)); return; }
    const { error } = await supabase.from("staff_documents").insert({
      business_id: businessId, staff_id: who, title: (f.title.trim() || file.name).slice(0, 120), category: f.category,
      file_path: path, file_name: file.name.slice(0, 200), mime_type: file.type, size_bytes: file.size,
      visible_to_staff: f.share, expires_on: f.expires || null,
    });
    setBusy(false);
    if (error) { await supabase.storage.from(HR_BUCKET).remove([path]); toast.error(errorText(error)); return; }
    toast.success("Document uploaded");
    setF({ ...f, title: "", expires: "" }); setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    onDone();
  }

  return (
    <SectionCard title="Upload a document" description="PDF, photo, Word, Excel or text — up to 10 MB.">
      <div className="grid gap-3 md:grid-cols-2">
        <SimpleSelect id="hr-staff" label="Staff member" value={who || "__none"} onChange={(v) => setF({ ...f, staff: v === "__none" ? "" : v })} options={[{ value: "__none", label: "Choose…" }, ...staff.map((s) => ({ value: s.id, label: s.full_name }))]} />
        <SimpleSelect id="hr-cat" label="Type" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={DOC_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))} />
        <div className="grid gap-1.5"><Label htmlFor="hr-title">Title</Label><Input id="hr-title" maxLength={120} placeholder="e.g. Aadhaar card" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="grid gap-1.5"><Label htmlFor="hr-exp">Expiry date (optional)</Label><Input id="hr-exp" type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></div>
        <div className="grid gap-1.5"><Label htmlFor="hr-file">File</Label><Input id="hr-file" ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><Switch className="shrink-0" checked={f.share} onCheckedChange={(v) => setF({ ...f, share: v })} aria-label="Staff member can see this document" /> Staff member can see and download it</label>
      </div>
      <Button variant="hero" className="mt-3" disabled={busy} onClick={() => void upload()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload</Button>
    </SectionCard>
  );
}
