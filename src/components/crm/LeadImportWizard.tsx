import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { downloadCsvFile } from "@/lib/csv-tools";
import {
  analyzeImportColumns,
  buildMappedRecords,
  buildXlsxBlob,
  deleteMappingTemplate,
  detectImportSource,
  IMPORT_FIELD_OPTIONS,
  LEAD_IMPORT_SOURCES,
  loadMappingTemplates,
  matchesDuplicateLead,
  MAX_UNIVERSAL_IMPORT_ROWS,
  mergeLeadCustomNonDestructive,
  parseImportFile,
  rebuildImportTableWithHeaderMode,
  saveMappingTemplate,
  triggerBlobDownload,
  type ColumnAnalysis,
  type DuplicatePolicy,
  type ImportMappingTemplate,
  type ImportTable,
  type ImportTargetField,
  type LeadImportSourceKey,
  type MappedImportRow,
} from "@/lib/crm-lead-import";
import { markLeadDncCustom } from "@/lib/crm-lead-assistant";
import { checkDncMatches, restoreLeads } from "@/lib/crm-leads.functions";
import { aiAlignImportColumns } from "@/lib/crm.functions";
import { sourceLabel } from "@/lib/crm-rules";

type Lead = Tables<"leads">;
type WizardStep = "upload" | "map" | "preview" | "done";

type ImportResult = {
  created: number;
  merged: number;
  restored: number;
  skippedDuplicates: number;
  skippedDeleted: number;
  skippedInvalid: number;
  incompleteImported: number;
  failed: number;
  truncated: number;
  dncPreserved: number;
  unmappedColumns: string[];
  issues: { rowNumber: number; name: string; status: string; reason: string }[];
};

const CONFIDENCE_VARIANT: Record<ColumnAnalysis["confidence"], "secondary" | "outline" | "destructive"> = {
  high: "secondary",
  medium: "outline",
  ambiguous: "destructive",
  custom: "outline",
};

const CONFIDENCE_LABEL: Record<ColumnAnalysis["confidence"], string> = {
  high: "High",
  medium: "Medium",
  ambiguous: "Review",
  custom: "Custom",
};

export function LeadImportWizard({
  open,
  onOpenChange,
  businessId,
  existingLeads,
  deletedLeads = [],
  onImported,
  onDownloadSample,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  existingLeads: Lead[];
  deletedLeads?: Lead[];
  onImported: () => void;
  onDownloadSample: () => void;
}) {
  const qc = useQueryClient();
  const restoreLeadsFn = useServerFn(restoreLeads);
  const checkDncFn = useServerFn(checkDncMatches);
  const aiAlignFn = useServerFn(aiAlignImportColumns);
  const [aiAligning, setAiAligning] = useState(false);
  const [deletedMatchPolicy, setDeletedMatchPolicy] = useState<"skip" | "restore">("skip");
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<WizardStep>("upload");
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);

  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<ImportTable | null>(null);
  const [sourceKey, setSourceKey] = useState<LeadImportSourceKey>("generic");
  const [columns, setColumns] = useState<ColumnAnalysis[]>([]);
  const [mappings, setMappings] = useState<ImportTargetField[]>([]);
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>("merge");
  const [templateName, setTemplateName] = useState("");
  const [templates, setTemplates] = useState<ImportMappingTemplate[]>(() =>
    loadMappingTemplates(businessId),
  );
  const [result, setResult] = useState<ImportResult | null>(null);
  const [previewFilter, setPreviewFilter] = useState<"all" | "warnings" | "duplicates" | "invalid">("all");
  const [previewPage, setPreviewPage] = useState(0);
  const PREVIEW_PAGE_SIZE = 25;

  const resetAll = () => {
    setStep("upload");
    setReading(false);
    setImporting(false);
    setProgress(0);
    setFileName("");
    setTable(null);
    setSourceKey("generic");
    setColumns([]);
    setMappings([]);
    setDuplicatePolicy("merge");
    setDeletedMatchPolicy("skip");
    setTemplateName("");
    setResult(null);
    setPreviewFilter("all");
    setPreviewPage(0);
    setTemplates(loadMappingTemplates(businessId));
  };

  useEffect(() => {
    setTemplates(loadMappingTemplates(businessId));
    setStep("upload");
    setFileName("");
    setTable(null);
    setColumns([]);
    setMappings([]);
    setResult(null);
    setPreviewFilter("all");
    setPreviewPage(0);
  }, [businessId]);

  async function handleFile(file: File) {
    if (reading || importing) return;
    setReading(true);
    try {
      const parsed = await parseImportFile(file);
      if (!parsed.headers.length || !parsed.rows.length) {
        toast.error("No data rows found in this file.");
        return;
      }
      const detectedSource = detectImportSource(parsed.headers, parsed.rows);
      const savedTemplates = loadMappingTemplates(businessId);
      setTemplates(savedTemplates);
      const matchedTpl = savedTemplates.find((t) => t.sourceKey === detectedSource) ?? null;
      const analyzed = analyzeImportColumns(parsed.headers, parsed.rows, matchedTpl);

      setFileName(file.name);
      setTable(parsed);
      setSourceKey(detectedSource);
      setColumns(analyzed);
      setMappings(analyzed.map((c) => c.target));
      setResult(null);
      setStep("map");

      if (parsed.rows.length > MAX_UNIVERSAL_IMPORT_ROWS) {
        toast.warning(
          `File has ${parsed.rows.length.toLocaleString()} rows. Only the first ${MAX_UNIVERSAL_IMPORT_ROWS.toLocaleString()} rows will be imported.`,
        );
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read this file.");
    } finally {
      setReading(false);
    }
  }

  function applyTemplate(tplId: string) {
    if (!table) return;
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    const analyzed = analyzeImportColumns(table.headers, table.rows, tpl);
    setSourceKey(tpl.sourceKey);
    setColumns(analyzed);
    setMappings(analyzed.map((c) => c.target));
    toast.success(`Applied template "${tpl.name}"`);
  }

  function handleSaveTemplate() {
    if (!table) return;
    const name = templateName.trim() || `${sourceLabel(sourceKey)} mapping`;
    const map: Record<string, ImportTargetField> = {};
    table.headers.forEach((h, i) => {
      map[h] = mappings[i] ?? "custom";
    });
    const next = saveMappingTemplate(businessId, { name, sourceKey, mappings: map });
    setTemplates(next);
    setTemplateName("");
    toast.success(`Saved mapping template "${name}"`);
  }

  function handleDeleteTemplate(id: string) {
    const next = deleteMappingTemplate(businessId, id);
    setTemplates(next);
    toast.success("Template deleted");
  }

  function toggleHeaderRowMode() {
    if (!table || !table.allRows?.length) return;
    const nextHasHeader = table.hasHeaderRow === false;
    const rebuilt = rebuildImportTableWithHeaderMode(table, nextHasHeader);
    const detectedSource = detectImportSource(rebuilt.headers, rebuilt.rows);
    const analyzed = analyzeImportColumns(rebuilt.headers, rebuilt.rows, null);
    setTable(rebuilt);
    setSourceKey(detectedSource);
    setColumns(analyzed);
    setMappings(analyzed.map((c) => c.target));
    toast.success(
      nextHasHeader
        ? "Row 1 set as column headers."
        : "Row 1 kept as a data row — columns auto-matched by sample values.",
    );
  }

  async function handleAiAlign() {
    if (!table || aiAligning) return;
    setAiAligning(true);
    try {
      const payloadColumns = columns.map((c) => ({
        index: c.index,
        header: c.header.slice(0, 120),
        detectedType: c.detectedType,
        samples: c.samples.slice(0, 2).map((s) => s.slice(0, 180)),
      }));
      const maxSamplesSent = Math.max(0, ...payloadColumns.map((c) => c.samples.length));
      const res = await aiAlignFn({
        data: {
          businessId,
          hasHeaderRow: table.hasHeaderRow !== false,
          columns: payloadColumns,
        },
      });
      const updates = res.mappings ?? {};
      const count = Object.keys(updates).length;
      if (!count) {
        toast.info("AI kept the current column mappings.");
        return;
      }
      setMappings((prev) =>
        prev.map((cur, idx) => {
          const proposed = updates[idx] as ImportTargetField | undefined;
          return proposed ?? cur;
        }),
      );
      setColumns((prev) =>
        prev.map((c) => {
          const proposed = updates[c.index] as ImportTargetField | undefined;
          if (!proposed) return c;
          if (proposed === "custom") {
            return c.target === "custom"
              ? c
              : { ...c, target: "custom", confidence: "custom", warnings: [] };
          }
          return { ...c, target: proposed, confidence: "medium", warnings: [] };
        }),
      );
      const rowCount = table.rows.length;
      const sampleText =
        maxSamplesSent > 0
          ? `from ${maxSamplesSent} sample${maxSamplesSent === 1 ? "" : "s"}/column`
          : "from column headers";
      toast.success(
        `AI aligned ${count} column${count === 1 ? "" : "s"} ${sampleText} (1 AI call) — applied to all ${rowCount.toLocaleString()} row${rowCount === 1 ? "" : "s"} locally.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't run AI auto-align.");
    } finally {
      setAiAligning(false);
    }
  }

  function swapColumns(idxA: number, idxB: number) {
    setMappings((prev) => {
      const next = [...prev];
      const tmp = next[idxA]!;
      next[idxA] = next[idxB]!;
      next[idxB] = tmp;
      return next;
    });
    toast.success("Swapped column mappings");
  }

  const mappedRecords = useMemo<MappedImportRow[]>(() => {
    if (!table || (step !== "preview" && step !== "done")) return [];
    return buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings,
      sourceKey,
      fileName,
    });
  }, [table, step, mappings, sourceKey, fileName]);

  const previewAnnotated = useMemo(() => {
    if (!mappedRecords.length) return [];
    const seen: { id: string; name: string; phone: string; email: string; custom?: unknown }[] = [];
    return mappedRecords.map((r) => {
      const dup = r.valid ? matchesDuplicateLead(r, existingLeads) : null;
      const deletedDup =
        r.valid && !dup && deletedLeads.length > 0 ? matchesDuplicateLead(r, deletedLeads) : null;
      const inFileDup = r.valid && !dup && !deletedDup ? matchesDuplicateLead(r, seen) : null;
      if (r.valid && !dup && !deletedDup && !inFileDup) {
        seen.push({ id: `tmp-${r.rowNumber}`, name: r.name, phone: r.phone, email: r.email, custom: r.custom });
      }
      return { row: r, dup, deletedDup, inFileDup };
    });
  }, [mappedRecords, existingLeads, deletedLeads]);

  const previewStats = useMemo(() => {
    let valid = 0;
    let invalid = 0;
    let incomplete = 0;
    let existingDup = 0;
    let deletedDup = 0;
    let inFileDup = 0;
    let withWarnings = 0;
    for (const item of previewAnnotated) {
      if (item.row.warnings.length) withWarnings++;
      if (!item.row.valid) {
        invalid++;
        continue;
      }
      if (item.row.warnings.some((w) => /^incomplete\b/i.test(w))) incomplete++;
      if (item.dup) existingDup++;
      else if (item.deletedDup) deletedDup++;
      else if (item.inFileDup) inFileDup++;
      valid++;
    }
    return { valid, invalid, incomplete, existingDup, deletedDup, inFileDup, withWarnings };
  }, [previewAnnotated]);

  const filteredPreview = useMemo(() => {
    switch (previewFilter) {
      case "warnings":
        return previewAnnotated.filter((item) => item.row.warnings.length > 0);
      case "duplicates":
        return previewAnnotated.filter((item) => Boolean(item.dup || item.deletedDup || item.inFileDup));
      case "invalid":
        return previewAnnotated.filter((item) => !item.row.valid);
      default:
        return previewAnnotated;
    }
  }, [previewAnnotated, previewFilter]);

  const previewTotalPages = Math.max(1, Math.ceil(filteredPreview.length / PREVIEW_PAGE_SIZE));
  const clampedPreviewPage = Math.min(previewPage, previewTotalPages - 1);
  const previewSlice = filteredPreview.slice(
    clampedPreviewPage * PREVIEW_PAGE_SIZE,
    (clampedPreviewPage + 1) * PREVIEW_PAGE_SIZE,
  );

  const ambiguousCount = useMemo(
    () => columns.filter((c) => c.confidence === "ambiguous" || c.warnings.length > 0).length,
    [columns],
  );
  const customCount = useMemo(() => mappings.filter((m) => m === "custom").length, [mappings]);

  async function runImport() {
    if (!table || importing) return;
    setImporting(true);
    setProgress(0);
    const allRows = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings,
      sourceKey,
      fileName,
    });
    const unmappedColumns = table.headers.filter((_, idx) => mappings[idx] === "custom");
    const knownLeads: { id: string; name: string; phone: string; email: string; interest: string; notes: string; value: number; custom: unknown }[] =
      existingLeads.map((l) => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        email: l.email,
        interest: l.interest,
        notes: l.notes,
        value: Number(l.value),
        custom: l.custom,
      }));

    let created = 0;
    let merged = 0;
    let restored = 0;
    let skippedDuplicates = 0;
    let skippedDeleted = 0;
    let skippedInvalid = 0;
    let incompleteImported = 0;
    let failed = 0;
    let dncPreserved = 0;
    const issues: ImportResult["issues"] = [];
    const toInsert: MappedImportRow[] = [];
    const toRestoreIds = new Set<string>();
    const toRestoreMerges = new Map<string, MappedImportRow[]>();
    const toMerge: {
      existing: (typeof knownLeads)[number];
      row: MappedImportRow;
      origPhone: string;
      origEmail: string;
      origInterest: string;
      origNotes: string;
    }[] = [];

    for (const r of allRows) {
      if (!r.valid) {
        skippedInvalid++;
        issues.push({ rowNumber: r.rowNumber, name: r.name || "(empty)", status: "skipped_empty", reason: r.invalidReason });
        continue;
      }
      if (r.warnings.some((w) => /^incomplete\b/i.test(w))) {
        incompleteImported++;
      }
      if (r.warnings.length) {
        issues.push({ rowNumber: r.rowNumber, name: r.name, status: "warning", reason: r.warnings.join(" | ") });
      }
      // Honor duplicatePolicy === "create" even when a deleted match exists.
      const deletedMatch =
        duplicatePolicy === "create" || deletedLeads.length === 0
          ? null
          : matchesDuplicateLead(r, deletedLeads);
      const match = duplicatePolicy === "create" ? null : matchesDuplicateLead(r, knownLeads);
      if (match) {
        if (duplicatePolicy === "skip") {
          skippedDuplicates++;
          issues.push({ rowNumber: r.rowNumber, name: r.name, status: "skipped_duplicate", reason: `Matches existing lead "${match.name}"` });
        } else {
          const target = knownLeads.find((k) => k.id === match.id);
          if (target) {
            const origPhone = target.phone;
            const origEmail = target.email;
            const origInterest = target.interest;
            const origNotes = target.notes;
            const mergedCustom = mergeLeadCustomNonDestructive(target.custom, r.custom);
            toMerge.push({
              existing: target,
              row: r,
              origPhone,
              origEmail,
              origInterest,
              origNotes,
            });
            target.custom = mergedCustom;
            if (!target.phone && r.phone) target.phone = r.phone;
            if (!target.email && r.email) target.email = r.email;
            if (!target.interest && r.interest) target.interest = r.interest;
            if (!target.notes && r.notes) target.notes = r.notes;
          }
        }
        continue;
      }
      if (deletedMatch) {
        if (deletedMatchPolicy === "restore") {
          toRestoreIds.add(deletedMatch.id);
          const list = toRestoreMerges.get(deletedMatch.id) ?? [];
          list.push(r);
          toRestoreMerges.set(deletedMatch.id, list);
          issues.push({ rowNumber: r.rowNumber, name: r.name, status: "restored_deleted", reason: `Matched deleted lead "${deletedMatch.name}" — queued for restore & non-destructive merge.` });
        } else {
          skippedDeleted++;
          issues.push({ rowNumber: r.rowNumber, name: r.name, status: "skipped_deleted", reason: `Matched deleted lead "${deletedMatch.name}" (skipped per choice).` });
        }
        continue;
      }
      toInsert.push(r);
      if (duplicatePolicy !== "create") {
        knownLeads.push({
          id: `pending-${r.rowNumber}`,
          name: r.name,
          phone: r.phone,
          email: r.email,
          interest: r.interest,
          notes: r.notes,
          value: r.value,
          custom: r.custom,
        });
      }
    }

    const totalOps = Math.max(1, toInsert.length + toMerge.length + toRestoreIds.size);
    let doneOps = 0;

    const toDncContactPayload = (r: MappedImportRow) => ({
      phone: r.phone,
      email: r.email,
      ...(r.intel.contacts.length
        ? {
            extraContacts: r.intel.contacts.slice(0, 50).map((c) =>
              c.channel === "email" ? { email: c.value } : { phone: c.value },
            ),
          }
        : {}),
    });

    try {
      // C.7: Restore deleted matches explicitly chosen by the user, then merge incoming data non-destructively.
      const restoreArr = [...toRestoreIds];
      const restoredIdSet = new Set<string>();
      for (let i = 0; i < restoreArr.length; i += 200) {
        const chunk = restoreArr.slice(i, i + 200);
        try {
          const res = await restoreLeadsFn({ data: { businessId, leadIds: chunk } });
          restored += res.succeeded;
          failed += res.failed;
          for (const sid of res.succeededIds) restoredIdSet.add(sid);
          for (const err of res.errors) {
            issues.push({ rowNumber: 0, name: err.id, status: "error", reason: `Restore failed: ${err.reason}` });
          }
        } catch (e) {
          failed += chunk.length;
          issues.push({
            rowNumber: 0,
            name: `Restore batch ${i + 1}`,
            status: "error",
            reason: e instanceof Error ? e.message : "Restore failed",
          });
        }
        doneOps += chunk.length;
        setProgress(Math.round((doneOps / totalOps) * 100));
      }

      if (restoredIdSet.size > 0) {
        const restoredList = [...restoredIdSet];
        const freshRows: { id: string; phone: string; email: string; interest: string; notes: string; consent: boolean; custom: Json }[] = [];
        for (let i = 0; i < restoredList.length; i += 100) {
          const chunk = restoredList.slice(i, i + 100);
          const { data: part, error: readErr } = await supabase
            .from("leads")
            .select("id, phone, email, interest, notes, consent, custom")
            .eq("business_id", businessId)
            .in("id", chunk);
          if (readErr) {
            issues.push({
              rowNumber: 0,
              name: `Restored merge read ${i + 1}`,
              status: "error",
              reason: `Restored leads, but couldn't reload rows to merge incoming fields: ${readErr.message}`,
            });
            failed += chunk.length;
            continue;
          }
          freshRows.push(...(part ?? []));
        }
        const freshMap = new Map(freshRows.map((fr) => [fr.id, fr]));
        const restoredMergeInputs = restoredList
          .map((id) => ({ id, fresh: freshMap.get(id), rows: toRestoreMerges.get(id) ?? [] }))
          .filter((x) => Boolean(x.fresh && x.rows.length > 0));
        const dncBlockedRestoredIds = new Set<string>();
        if (restoredMergeInputs.length > 0) {
          try {
            const checkRows = restoredMergeInputs.map((item) => ({
              phone: item.rows[0]?.phone,
              email: item.rows[0]?.email,
              extraContacts: item.rows
                .flatMap((r) => [
                  ...(r.phone ? [{ phone: r.phone }] : []),
                  ...(r.email ? [{ email: r.email }] : []),
                  ...r.intel.contacts.map((c) =>
                    c.channel === "email" ? { email: c.value } : { phone: c.value },
                  ),
                ])
                .slice(0, 50),
            }));
            for (let i = 0; i < checkRows.length; i += 1000) {
              const dncRes = await checkDncFn({
                data: { businessId, contacts: checkRows.slice(i, i + 1000) },
              });
              for (const idx of dncRes.blockedIndices) {
                const target = restoredMergeInputs[i + idx];
                if (target) dncBlockedRestoredIds.add(target.id);
              }
            }
          } catch (e) {
            issues.push({
              rowNumber: 0,
              name: "Restored DNC check",
              status: "error",
              reason: `Restored leads, but couldn't verify DNC holds for incoming contacts: ${e instanceof Error ? e.message : "error"}`,
            });
            failed += restoredMergeInputs.length;
            restoredMergeInputs.length = 0;
          }
        }
        for (const item of restoredMergeInputs) {
          const fresh = item.fresh!;
          let nextCustom: unknown = fresh.custom;
          let nextPhone = fresh.phone;
          let nextEmail = fresh.email;
          let nextInterest = fresh.interest;
          let nextNotes = fresh.notes;
          for (const row of item.rows) {
            nextCustom = mergeLeadCustomNonDestructive(nextCustom, row.custom);
            if (!nextPhone && row.phone) nextPhone = row.phone;
            if (!nextEmail && row.email) nextEmail = row.email;
            if (!nextInterest && row.interest) nextInterest = row.interest;
            if (!nextNotes && row.notes) nextNotes = row.notes;
          }
          const blocked = dncBlockedRestoredIds.has(item.id);
          if (blocked) {
            dncPreserved += 1;
            nextCustom = markLeadDncCustom(nextCustom, "Do Not Contact preserved from incoming/previous record");
          }
          const { error: mergeErr } = await supabase
            .from("leads")
            .update({
              phone: nextPhone,
              email: nextEmail,
              interest: nextInterest,
              notes: nextNotes,
              ...(blocked ? { consent: false } : {}),
              custom: nextCustom as NonNullable<Json>,
            })
            .eq("id", item.id)
            .eq("business_id", businessId);
          if (mergeErr) {
            failed++;
            issues.push({
              rowNumber: item.rows[0]?.rowNumber ?? 0,
              name: item.rows[0]?.name ?? item.id,
              status: "error",
              reason: `Restored, but merging incoming data failed: ${mergeErr.message}`,
            });
          } else {
            merged += item.rows.length;
          }
        }
      }

      // Apply in-file duplicate merges to pending rows BEFORE batch insert so extra/incomplete contacts aren't lost.
      const existingMerges: typeof toMerge = [];
      for (const item of toMerge) {
        if (item.existing.id.startsWith("pending-")) {
          const pendingRow = toInsert.find((p) => `pending-${p.rowNumber}` === item.existing.id);
          if (pendingRow) {
            pendingRow.custom = mergeLeadCustomNonDestructive(pendingRow.custom, item.row.custom);
            if (!pendingRow.phone && item.row.phone) pendingRow.phone = item.row.phone;
            if (!pendingRow.email && item.row.email) pendingRow.email = item.row.email;
            if (!pendingRow.interest && item.row.interest) pendingRow.interest = item.row.interest;
            if (!pendingRow.notes && item.row.notes) pendingRow.notes = item.row.notes;
            merged++;
          } else {
            skippedDuplicates++;
          }
          doneOps += 1;
          setProgress(Math.round((doneOps / totalOps) * 100));
        } else {
          existingMerges.push(item);
        }
      }

      // C.8: Batch DNC check (up to 1,000 rows per scan including primary + all custom.contacts).
      const DNC_BATCH_SIZE = 1000;
      const dncBlockedInsertIndices = new Set<number>();
      const dncFailedInsertIndices = new Set<number>();
      for (let i = 0; i < toInsert.length; i += DNC_BATCH_SIZE) {
        const slice = toInsert.slice(i, i + DNC_BATCH_SIZE);
        try {
          const dncRes = await checkDncFn({
            data: {
              businessId,
              contacts: slice.map(toDncContactPayload),
            },
          });
          for (const idx of dncRes.blockedIndices) dncBlockedInsertIndices.add(i + idx);
        } catch (e) {
          for (let k = 0; k < slice.length; k++) dncFailedInsertIndices.add(i + k);
          failed += slice.length;
          issues.push({
            rowNumber: slice[0]?.rowNumber ?? 0,
            name: `DNC check batch ${i + 1}-${i + slice.length}`,
            status: "error",
            reason: `Could not verify Do Not Contact holds before import: ${e instanceof Error ? e.message : "error"}`,
          });
        }
      }

      type InsertPayloadItem = {
        row: MappedImportRow;
        payload: {
          business_id: string;
          name: string;
          phone: string;
          email: string;
          interest: string;
          value: number;
          source: string;
          notes?: string;
          expected_close?: string;
          consent?: boolean;
          custom: NonNullable<Json>;
        };
      };

      // Chunk-bisection retry so 1 invalid row never fails 199 valid rows in the same batch.
      const insertWithBisect = async (items: InsertPayloadItem[]): Promise<void> => {
        if (!items.length) return;
        const { error } = await supabase.from("leads").insert(items.map((x) => x.payload));
        if (!error) {
          created += items.length;
          return;
        }
        if (items.length === 1) {
          failed += 1;
          issues.push({
            rowNumber: items[0]!.row.rowNumber,
            name: items[0]!.row.name,
            status: "error",
            reason: error.message,
          });
          return;
        }
        const mid = Math.ceil(items.length / 2);
        await insertWithBisect(items.slice(0, mid));
        await insertWithBisect(items.slice(mid));
      };

      for (let i = 0; i < toInsert.length; i += 200) {
        const items: InsertPayloadItem[] = [];
        const sliceEnd = Math.min(toInsert.length, i + 200);
        for (let idx = i; idx < sliceEnd; idx++) {
          if (dncFailedInsertIndices.has(idx)) continue;
          const r = toInsert[idx]!;
          const isBlocked = dncBlockedInsertIndices.has(idx);
          if (isBlocked) dncPreserved += 1;
          const customData = isBlocked
            ? markLeadDncCustom(r.custom, "Do Not Contact preserved from previous record")
            : r.custom;
          items.push({
            row: r,
            payload: {
              business_id: businessId,
              name: r.name,
              phone: r.phone,
              email: r.email,
              interest: r.interest,
              value: r.value,
              source: r.source,
              ...(r.notes ? { notes: r.notes } : {}),
              ...(r.expected_close ? { expected_close: r.expected_close } : {}),
              ...(isBlocked ? { consent: false } : r.consent !== undefined ? { consent: r.consent } : {}),
              custom: customData as NonNullable<Json>,
            },
          });
        }
        await insertWithBisect(items);
        doneOps += sliceEnd - i;
        setProgress(Math.round((doneOps / totalOps) * 100));
      }

      for (const { existing, row, origPhone, origEmail, origInterest, origNotes } of existingMerges) {
        const patch: {
          phone?: string;
          email?: string;
          interest?: string;
          notes?: string;
          custom: NonNullable<Json>;
        } = {
          custom: existing.custom as NonNullable<Json>,
        };
        if (!origPhone && row.phone) patch.phone = row.phone;
        if (!origEmail && row.email) patch.email = row.email;
        if (!origInterest && row.interest) patch.interest = row.interest;
        if (!origNotes && row.notes) patch.notes = row.notes;
        const { error } = await supabase
          .from("leads")
          .update(patch)
          .eq("id", existing.id)
          .eq("business_id", businessId);
        if (error) {
          failed++;
          issues.push({ rowNumber: row.rowNumber, name: row.name, status: "error", reason: error.message });
        } else {
          merged++;
        }
        doneOps += 1;
        setProgress(Math.round((doneOps / totalOps) * 100));
      }

      const finalResult: ImportResult = {
        created,
        merged,
        restored,
        skippedDuplicates,
        skippedDeleted,
        skippedInvalid,
        incompleteImported,
        failed,
        truncated: Math.max(0, table.rows.length - MAX_UNIVERSAL_IMPORT_ROWS),
        dncPreserved,
        unmappedColumns,
        issues,
      };
      setResult(finalResult);
      setStep("done");
      setProgress(100);
      if (failed === 0) {
        toast.success(
          `Imported ${created} new, merged ${merged}${restored ? `, restored ${restored}` : ""}${dncPreserved ? ` (${dncPreserved} DNC hold preserved)` : ""}.`,
        );
      } else {
        toast.error(`Finished with ${failed} error(s). Created ${created}, merged ${merged}, restored ${restored}.`);
      }
      onImported();
      void qc.invalidateQueries({ queryKey: ["leads", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["customers", businessId] });
      void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
      void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
      void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
    } finally {
      setImporting(false);
    }
  }

  async function downloadReport(kind: "csv" | "xlsx") {
    if (!result) return;
    const header = ["Row", "Lead / Batch", "Status", "Details"];
    const rows = [
      ...result.issues.map((i) => [i.rowNumber, i.name, i.status, i.reason]),
      ...(result.unmappedColumns.length
        ? [[0, "Custom / Unmapped columns", "preserved", result.unmappedColumns.join(", ")]]
        : []),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === "csv") {
      downloadCsvFile(`lead-import-report-${stamp}.csv`, header, rows);
    } else {
      const blob = await buildXlsxBlob("Import Report", header, rows);
      triggerBlobDownload(`lead-import-report-${stamp}.xlsx`, blob);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (importing) return;
        if (!next) resetAll();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-primary" />
            Universal Lead Import
          </DialogTitle>
          <DialogDescription>
            Upload CSV, Excel (.xlsx), or JSON exports from any directory or lead grabber. All columns are preserved — zero silent field loss.
          </DialogDescription>
        </DialogHeader>

        {/* Step indicator */}
        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              ["upload", "1. Upload"],
              ["map", "2. Map & validate"],
              ["preview", "3. Preview & dedupe"],
              ["done", "4. Report"],
            ] as const
          ).map(([id, label]) => (
            <Badge key={id} variant={step === id ? "default" : "outline"}>
              {label}
            </Badge>
          ))}
        </div>

        {/* STEP 1: UPLOAD */}
        {step === "upload" && (
          <div className="grid gap-4 py-4">
            <div className="rounded-xl border border-dashed border-border bg-secondary/20 p-8 text-center">
              <Upload className="mx-auto mb-3 size-8 text-primary" />
              <p className="font-medium text-foreground">Drop or choose a lead export file</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Supports CSV, TSV, Excel (.xlsx), and JSON up to {MAX_UNIVERSAL_IMPORT_ROWS.toLocaleString()} rows per import (max 15 MB).
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                aria-label="Choose lead import file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button type="button" variant="hero" disabled={reading} onClick={() => fileRef.current?.click()}>
                  {reading ? <Loader2 className="animate-spin" /> : <Upload />} Choose file
                </Button>
                <Button type="button" variant="outline" onClick={onDownloadSample}>
                  <Download /> Sample CSV
                </Button>
              </div>
            </div>

            {templates.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="mb-2 text-xs font-semibold text-foreground">Saved mapping templates ({templates.length})</p>
                <ul className="grid gap-1.5 text-xs">
                  {templates.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5">
                      <span>
                        <span className="font-medium">{t.name}</span>{" "}
                        <span className="text-muted-foreground">· {sourceLabel(t.sourceKey)}</span>
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive"
                        aria-label={`Delete template ${t.name}`}
                        onClick={() => handleDeleteTemplate(t.id)}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: MAP & VALIDATE */}
        {step === "map" && table && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-secondary/20 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{fileName}</p>
                <p className="text-xs text-muted-foreground">
                  {table.rows.length.toLocaleString()} rows · {table.headers.length} columns · {table.format.toUpperCase()}
                  {table.trailingEmptyCollapsed ? " · trailing empty column collapsed" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <SimpleSelect
                  id="imp-source"
                  label="Detected source"
                  value={sourceKey}
                  onChange={(v) => setSourceKey(v as LeadImportSourceKey)}
                  className="w-48"
                  options={LEAD_IMPORT_SOURCES.map((s) => ({ value: s.key, label: s.label }))}
                />
                {templates.length > 0 && (
                  <SimpleSelect
                    id="imp-tpl"
                    label="Apply template"
                    value=""
                    placeholder="Choose…"
                    onChange={applyTemplate}
                    className="w-44"
                    options={templates.map((t) => ({ value: t.id, label: t.name }))}
                  />
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {table.hasHeaderRow === false && (
                <Badge variant="secondary" className="gap-1">
                  No header row detected — Row 1 kept as data &amp; auto-mapped from row values
                </Badge>
              )}
              {table.allRows && table.allRows.length >= 2 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-8 gap-1 px-2.5 text-xs"
                  onClick={toggleHeaderRowMode}
                >
                  <ArrowLeftRight className="size-3" />
                  {table.hasHeaderRow === false ? "Treat Row 1 as header" : "Treat Row 1 as data"}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-8 gap-1 px-2.5 text-xs"
                title="Uses 1 AI call with up to 2 sample values per column, then applies the mapping to all rows locally."
                disabled={aiAligning}
                onClick={() => void handleAiAlign()}
              >
                {aiAligning ? <Loader2 className="size-3 animate-spin" /> : <Star className="size-3" />}
                {aiAligning ? "Aligning…" : "Auto-align with AI"}
              </Button>
              {ambiguousCount > 0 && (
                <Badge variant="destructive" className="gap-1">
                  <AlertTriangle className="size-3" /> {ambiguousCount} column(s) flagged — please verify
                </Badge>
              )}
              <Badge variant="outline">{customCount} preserved as custom field(s)</Badge>
              <Badge variant="secondary">Every row&apos;s raw payload is stored</Badge>
            </div>

            <div className="max-h-[48vh] overflow-auto rounded-xl border border-border">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                  <tr>
                    <th className="p-2.5">Source column</th>
                    <th className="p-2.5">Samples</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Map to CRM field</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {columns.map((col, idx) => {
                    const current = mappings[idx] ?? "custom";
                    return (
                      <tr key={`${col.header}-${idx}`} className={col.warnings.length ? "bg-warning/5" : ""}>
                        <td className="p-2.5 align-top">
                          <p className="font-medium text-foreground break-words">{col.header}</p>
                          <p className="text-[10px] text-muted-foreground tabular-nums">{col.nonEmptyCount} filled</p>
                        </td>
                        <td className="max-w-[200px] p-2.5 align-top text-muted-foreground">
                          {col.samples.length ? (
                            <p className="line-clamp-2 break-words">{col.samples.join(" · ")}</p>
                          ) : (
                            <span>— (empty)</span>
                          )}
                        </td>
                        <td className="p-2.5 align-top">
                          <Badge variant="outline" className="text-[10px]">{col.detectedType}</Badge>
                        </td>
                        <td className="p-2.5 align-top">
                          <select
                            aria-label={`Map ${col.header}`}
                            className="h-9 w-52 rounded-md border border-input bg-background px-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-xs"
                            value={current}
                            onChange={(e) => {
                              const val = e.target.value as ImportTargetField;
                              setMappings((prev) => prev.map((x, i) => (i === idx ? val : x)));
                            }}
                          >
                            {(["Business", "Contact", "Reputation", "Hours & Media", "Lead", "Other"] as const).map((g) => (
                              <optgroup key={g} label={g}>
                                {IMPORT_FIELD_OPTIONS.filter((o) => o.group === g).map((o) => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                        <td className="p-2.5 align-top">
                          <div className="flex flex-col gap-1">
                            <Badge variant={CONFIDENCE_VARIANT[col.confidence]} className="w-fit text-[10px]">
                              {CONFIDENCE_LABEL[col.confidence]}
                            </Badge>
                            {col.warnings.map((w, wi) => (
                              <p key={wi} className="text-[10px] leading-snug text-warning">{w}</p>
                            ))}
                            {col.suggestedTarget && current !== col.suggestedTarget && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="mt-0.5 min-h-8 w-fit gap-1 px-2 text-[10px]"
                                onClick={() => {
                                  const nextTarget = col.suggestedTarget!;
                                  setMappings((prev) => prev.map((x, i) => (i === idx ? nextTarget : x)));
                                  setColumns((prev) => prev.map((c, i) => (i === idx ? { ...c, target: nextTarget, confidence: "medium", warnings: [] } : c)));
                                }}
                              >
                                Use {IMPORT_FIELD_OPTIONS.find((o) => o.value === col.suggestedTarget)?.label ?? col.suggestedTarget}
                              </Button>
                            )}
                            {col.swapWithIndex !== null && col.swapWithIndex > idx && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="mt-0.5 min-h-8 w-fit gap-1 px-2 text-[10px]"
                                onClick={() => swapColumns(idx, col.swapWithIndex!)}
                              >
                                <ArrowLeftRight className="size-3" /> Swap back
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/20 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  className="h-9 w-full max-w-[220px] text-base sm:w-52 sm:text-xs"
                  placeholder="Template name (e.g. JD Hyderabad)"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
                <Button type="button" size="sm" variant="outline" className="min-h-9 text-xs" onClick={handleSaveTemplate}>
                  <Bookmark className="size-3.5" /> Save mapping
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" onClick={resetAll}>Change file</Button>
                <Button type="button" variant="hero" onClick={() => setStep("preview")}>
                  Preview records
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: PREVIEW & DEDUPE */}
        {step === "preview" && table && (
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{previewStats.valid}</p>
                <p className="text-[11px] text-muted-foreground">Leads to import</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{previewStats.existingDup}</p>
                <p className="text-[11px] text-muted-foreground">Match existing</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{previewStats.deletedDup}</p>
                <p className="text-[11px] text-muted-foreground">Match deleted</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{previewStats.inFileDup}</p>
                <p className="text-[11px] text-muted-foreground">In-file duplicates</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{previewStats.invalid}</p>
                <p className="text-[11px] text-muted-foreground">Empty rows skipped</p>
              </div>
            </div>

            {previewStats.incomplete > 0 && (
              <div className="rounded-xl border border-border bg-secondary/20 px-3 py-2 text-xs text-foreground">
                <b>{previewStats.incomplete}</b> row(s) have incomplete data (missing name, phone, email, or partial value) and will still be imported and flagged for review.
              </div>
            )}

            {previewStats.deletedDup > 0 && duplicatePolicy !== "create" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/45 bg-warning-container/40 p-3">
                <div className="grid gap-1">
                  <Label htmlFor="imp-deleted-policy" className="text-xs font-semibold">
                    Deleted lead matches ({previewStats.deletedDup})
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    These rows match leads in Deleted leads. Choose whether to restore them (keeping stage, history, Do Not Contact holds, and merging new fields non-destructively) or skip them.
                  </p>
                </div>
                <SimpleSelect
                  id="imp-deleted-policy"
                  value={deletedMatchPolicy}
                  onChange={(v) => setDeletedMatchPolicy(v as "skip" | "restore")}
                  className="w-56"
                  options={[
                    { value: "skip", label: "Skip deleted matches" },
                    { value: "restore", label: "Restore & merge deleted matches" },
                  ]}
                />
              </div>
            )}
            {previewStats.deletedDup > 0 && duplicatePolicy === "create" && (
              <div className="rounded-xl border border-border bg-secondary/20 px-3 py-2 text-xs text-foreground">
                <b>{previewStats.deletedDup}</b> row(s) match Deleted leads — because <b>Create separate leads</b> is selected, new leads will be created (Do Not Contact holds are still preserved).
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/20 p-3">
              <div className="grid gap-1">
                <Label htmlFor="imp-dup-policy" className="text-xs font-semibold">Duplicate handling</Label>
                <p className="text-[11px] text-muted-foreground">
                  Merge keeps valid existing values untouched and appends new phones, emails, ratings, and custom fields.
                </p>
              </div>
              <SimpleSelect
                id="imp-dup-policy"
                value={duplicatePolicy}
                onChange={(v) => setDuplicatePolicy(v as DuplicatePolicy)}
                className="w-64"
                options={[
                  { value: "merge", label: "Merge (fill blanks & keep all contacts)" },
                  { value: "skip", label: "Skip duplicates" },
                  { value: "create", label: "Create separate leads" },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["all", `All (${previewAnnotated.length})`],
                    ["warnings", `Warnings (${previewStats.withWarnings})`],
                    [
                      "duplicates",
                      `Duplicates (${previewStats.existingDup + previewStats.deletedDup + previewStats.inFileDup})`,
                    ],
                    ["invalid", `Empty (${previewStats.invalid})`],
                  ] as const
                ).map(([fid, label]) => (
                  <Button
                    key={fid}
                    type="button"
                    size="sm"
                    variant={previewFilter === fid ? "secondary" : "outline"}
                    className="min-h-8 px-2.5 text-[11px]"
                    onClick={() => {
                      setPreviewFilter(fid);
                      setPreviewPage(0);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {filteredPreview.length === 0
                    ? "0 rows"
                    : `${clampedPreviewPage * PREVIEW_PAGE_SIZE + 1}–${Math.min(
                        (clampedPreviewPage + 1) * PREVIEW_PAGE_SIZE,
                        filteredPreview.length,
                      )} of ${filteredPreview.length}`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-8 px-2.5 text-[11px]"
                  disabled={clampedPreviewPage <= 0}
                  onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                >
                  Prev
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-8 px-2.5 text-[11px]"
                  disabled={clampedPreviewPage >= previewTotalPages - 1}
                  onClick={() => setPreviewPage((p) => Math.min(previewTotalPages - 1, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>

            <div className="max-h-[42vh] overflow-auto rounded-xl border border-border">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                  <tr>
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">Lead / Business</th>
                    <th className="p-2.5">Contacts</th>
                    <th className="p-2.5">Location</th>
                    <th className="p-2.5">Reputation</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {previewSlice.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-muted-foreground">
                        No rows match this preview filter.
                      </td>
                    </tr>
                  ) : (
                    previewSlice.map(({ row: r, dup, deletedDup, inFileDup }) => (
                      <tr key={r.rowNumber}>
                        <td className="p-2.5 tabular-nums text-muted-foreground">{r.rowNumber}</td>
                        <td className="p-2.5">
                          <p className="font-medium text-foreground">{r.name || "—"}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {[r.businessCategory, r.intel.products.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}
                          </p>
                        </td>
                        <td className="p-2.5">
                          <p className="text-foreground">{r.phone || r.email || "—"}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {r.phone && r.email ? `${r.email} · ` : ""}
                            {r.intel.contacts.length} contact(s){r.intel.hasWhatsapp ? " · WA listed" : ""}
                          </p>
                        </td>
                        <td className="p-2.5 text-muted-foreground">
                          {[r.intel.city, r.intel.state, r.intel.pincode].filter(Boolean).join(", ") || "—"}
                        </td>
                        <td className="p-2.5 tabular-nums">
                          {r.intel.bestRating !== null || r.intel.totalReviews !== null ? (
                            <span className="inline-flex items-center gap-1">
                              {r.intel.bestRating !== null && (
                                <span className="inline-flex items-center gap-0.5 text-primary">
                                  <Star className="size-3 fill-primary text-primary" /> {r.intel.bestRating}
                                </span>
                              )}
                              {r.intel.totalReviews !== null && (
                                <span className="text-muted-foreground">({r.intel.totalReviews})</span>
                              )}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="p-2.5">
                          {!r.valid ? (
                            <Badge variant="destructive" className="text-[10px]">{r.invalidReason}</Badge>
                          ) : duplicatePolicy === "create" ? (
                            <Badge variant="outline" className="text-[10px]">Create new</Badge>
                          ) : dup || inFileDup ? (
                            <Badge variant="outline" className="text-[10px]">
                              {duplicatePolicy === "merge" ? "Merge" : "Skip dup"}
                            </Badge>
                          ) : deletedDup ? (
                            <Badge variant="outline" className="border-warning/50 bg-warning-container/60 text-[10px] text-foreground">
                              {deletedMatchPolicy === "restore" ? "Restore & merge" : "Skip deleted"}
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[10px]">New</Badge>
                          )}
                          {r.warnings.length > 0 && (
                            <p className="mt-0.5 text-[10px] text-warning">{r.warnings[0]}</p>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {importing && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Importing leads… {progress}%</p>
                <Progress value={progress} />
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" disabled={importing} onClick={() => setStep("map")}>
                Back to mapping
              </Button>
              <Button
                type="button"
                variant="hero"
                disabled={importing || previewStats.valid === 0}
                onClick={() => void runImport()}
              >
                {importing && <Loader2 className="animate-spin" />}
                Import {previewStats.valid.toLocaleString()} lead(s)
              </Button>
            </DialogFooter>
          </div>
        )}

        {/* STEP 4: REPORT */}
        {step === "done" && result && (
          <div className="grid gap-4">
            <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/20 p-4">
              <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">Import complete</p>
                <p className="text-xs text-muted-foreground">
                  Created <b>{result.created}</b> · Merged <b>{result.merged}</b> · Restored <b>{result.restored}</b> · Skipped duplicates <b>{result.skippedDuplicates}</b> · Skipped deleted <b>{result.skippedDeleted}</b> · Skipped empty <b>{result.skippedInvalid}</b> · Failed <b>{result.failed}</b>
                  {result.incompleteImported > 0 ? ` · Incomplete (imported for review): ${result.incompleteImported}` : ""}
                  {result.dncPreserved > 0 ? ` · Do Not Contact holds preserved: ${result.dncPreserved}` : ""}
                  {result.truncated > 0 ? ` · Over limit (not imported): ${result.truncated}` : ""}
                </p>
              </div>
            </div>

            {result.unmappedColumns.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-3 text-xs">
                <p className="font-semibold text-foreground">Custom / unmapped columns preserved ({result.unmappedColumns.length})</p>
                <p className="mt-1 text-muted-foreground">{result.unmappedColumns.join(", ")}</p>
              </div>
            )}

            {result.issues.length > 0 && (
              <div className="max-h-56 overflow-auto rounded-xl border border-border">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                    <tr>
                      <th className="p-2">Row</th>
                      <th className="p-2">Lead</th>
                      <th className="p-2">Status</th>
                      <th className="p-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {result.issues.slice(0, 100).map((it, idx) => (
                      <tr key={idx}>
                        <td className="p-2 tabular-nums text-muted-foreground">{it.rowNumber || "—"}</td>
                        <td className="p-2 font-medium text-foreground">{it.name}</td>
                        <td className="p-2"><Badge variant="outline" className="text-[10px]">{it.status}</Badge></td>
                        <td className="p-2 text-muted-foreground">{it.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => void downloadReport("csv")}>
                <Download /> Report CSV
              </Button>
              <Button type="button" variant="outline" onClick={() => void downloadReport("xlsx")}>
                <FileSpreadsheet /> Report Excel
              </Button>
              <Button type="button" variant="hero" onClick={() => { resetAll(); onOpenChange(false); }}>
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
