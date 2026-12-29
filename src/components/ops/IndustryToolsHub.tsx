import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowUpRight, Briefcase, Plus, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import {
  getOpsWorkspace,
  saveIndustryRecord,
  toggleBusinessOpsModule,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import { INDUSTRY_MODULES, type IndustryKey } from "@/lib/ops-suite-rules";
import { useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

export function IndustryToolsHub({
  businessId,
  onNavigate,
}: {
  businessId: string;
  onNavigate?: (tab: string) => void;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const [selected, setSelected] = useState<IndustryKey>("retail");
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveRecFn = useServerFn(saveIndustryRecord);
  const statusFn = useServerFn(updateIndustryRecordStatus);
  const toggleFn = useServerFn(toggleBusinessOpsModule);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const def = INDUSTRY_MODULES.find((m) => m.key === selected) ?? INDUSTRY_MODULES[0]!;
  const flagMap = new Map((q.data?.moduleFlags ?? []).map((f) => [f.module_key, f.enabled]));
  const isEnabled = flagMap.get(selected) ?? true;
  const records = (q.data?.industryRecords ?? []).filter((r) => r.industry_key === selected);

  const [form, setForm] = useState({
    recordType: def.recordTypes[0]?.key ?? "work_order",
    title: "",
    amount: "",
    dueDate: "",
    extraTag: "",
    notes: "",
  });

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {INDUSTRY_MODULES.map((m) => (
          <Button
            key={m.key}
            size="sm"
            variant={selected === m.key ? "hero" : "outline"}
            onClick={() => {
              setSelected(m.key);
              setForm({
                recordType: m.recordTypes[0]?.key ?? "general",
                title: "",
                amount: "",
                dueDate: "",
                extraTag: "",
                notes: "",
              });
            }}
          >
            <Briefcase className="size-3.5" /> {m.title}
          </Button>
        ))}
      </div>

      <SectionCard
        title={def.title}
        description={def.subtitle}
        actions={
          <Button
            size="sm"
            variant={isEnabled ? "outline" : "hero"}
            disabled={busy}
            onClick={() =>
              void run(
                () => toggleFn({ data: { businessId, moduleKey: def.key, enabled: !isEnabled } }),
                `${def.title} ${isEnabled ? "hidden" : "enabled"} for this business`,
              )
            }
          >
            {isEnabled ? "Disable module" : "Enable module"}
          </Button>
        }
      >
        {def.privacyNote && (
          <div className="alert-clear-warning mb-3 flex items-start gap-2 rounded-xl p-3 text-xs">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <p>{def.privacyNote}</p>
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {def.existingLinks.map((lnk) => (
            <Button
              key={lnk.tab}
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate?.(lnk.tab)}
            >
              Open {lnk.label} <ArrowUpRight className="size-3" />
            </Button>
          ))}
        </div>

        <div className="grid gap-2 rounded-xl border border-border bg-muted/20 p-3 md:grid-cols-7">
          <select
            className="h-9 rounded-md border border-border bg-background px-2 text-xs md:col-span-2"
            value={form.recordType}
            onChange={(e) => setForm({ ...form, recordType: e.target.value })}
          >
            {def.recordTypes.map((rt) => (
              <option key={rt.key} value={rt.key}>
                {rt.label}
              </option>
            ))}
          </select>
          <Input
            className="md:col-span-2"
            placeholder="Record title / reference"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Input
            type="number"
            placeholder={`Amount (${bizLocale.symbol})`}
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
          <Input
            type="date"
            aria-label="Due date"
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          />
          <Button
            type="button"
            variant="hero"
            disabled={busy || !form.title.trim()}
            onClick={() =>
              void run(
                () =>
                  saveRecFn({
                    data: {
                      businessId,
                      industryKey: selected,
                      recordType: form.recordType,
                      title: form.title.trim(),
                      amount: Number(form.amount) || 0,
                      dueDate: form.dueDate || null,
                      extraTag: form.extraTag,
                      notes: form.notes,
                    },
                  }).then(() =>
                    setForm({ ...form, title: "", amount: "", dueDate: "", extraTag: "", notes: "" }),
                  ),
                `${def.title} record added`,
              )
            }
          >
            <Plus className="size-3.5" /> Add
          </Button>
        </div>

        <div className="mt-4 space-y-2 text-xs">
          {records.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
              No {def.title.toLowerCase()} records yet. Add your first operational entry above.
            </p>
          ) : (
            records.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold">{r.title}</span>
                    <Badge variant="outline" className="capitalize">
                      {r.record_type.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground tabular-nums">
                    {bizLocale.format(Number(r.amount))} · {r.created_at.slice(0, 10)}
                  </p>
                </div>
                <select
                  className="h-7 rounded border border-border bg-background px-2 text-xs"
                  value={r.status}
                  onChange={(e) =>
                    void run(
                      () =>
                        statusFn({
                          data: {
                            businessId,
                            id: r.id,
                            status: e.target.value as
                              "open" | "in_progress" | "approved" | "completed" | "cancelled",
                          },
                        }),
                      "Status updated",
                    )
                  }
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In progress</option>
                  <option value="approved">Approved</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}

export function IndustryToolsScreen(props: ModuleScreenProps) {
  return (
    <IndustryToolsHub
      businessId={props.businessId}
      {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})}
    />
  );
}
