import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, Clock, Copy, Layers, MapPin, Plus, Sparkles, Trash2, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  createDraftDaysFromSpecBlueprint,
  findBlueprintForCategory,
  getCategorySpecialisation,
  UNIVERSAL_MULTI_DAY_PRESETS,
} from "@/lib/business-category-specialisation";
import { formatMoney, parseStrictDecimal, roundMoney } from "@/lib/crm-rules";
import {
  ALL_SUGGESTED_SERVICE_ROLES,
  nextDraftUid,
  UNIVERSAL_SERVICE_ROLE_PRESETS,
  type MultiSessionDraftDay,
  type MultiSessionDraftLine,
  type MultiSessionDraftSession,
} from "@/lib/multi-session-quote";
import { findPrice, inferItemTypeFromSource, type PriceItem } from "@/lib/quote-rules";
import { PriceListPicker } from "./PriceListPicker";

type TeamMember = { id: string; full_name: string };

function emptyLine(
  name = "",
  serviceRole = "",
  unit = "service",
  itemType: "service" | "product" | "package" = "service",
): MultiSessionDraftLine {
  return {
    id: nextDraftUid("ln"),
    name,
    itemType,
    serviceRole,
    description: "",
    qty: "1",
    unit,
    price: "",
    estimatedCost: "",
    tax: "18",
    productId: null,
    assignedStaffIds: [],
    assignedStaffNames: [],
    resources: [],
  };
}

function emptySession(index: number): MultiSessionDraftSession {
  return {
    id: nextDraftUid("ses"),
    sessionName: `Session ${index}`,
    sessionType: "",
    startTime: "09:00",
    endTime: "13:00",
    location: "",
    notes: "",
    lines: [emptyLine()],
  };
}

/**
 * Universal Multi-Day / Multi-Session Builder & Estimator used inside QuotationsTab.
 * Supports arbitrary industries (multi-day events, photo/video shoots, decor & catering,
 * bridal courses, clinical care plans, construction/interior phases, workshops, IT rollouts,
 * and completely custom workflows) with per-session deliverables, team assignment, and cost margin.
 */
export function MultiSessionQuoteBuilder({
  days,
  onChange,
  team,
  priceList,
  currency,
  disabled,
  onApplyDefaultTitle,
  businessId,
  businessType,
  industryCategory,
}: {
  days: MultiSessionDraftDay[];
  onChange: (days: MultiSessionDraftDay[]) => void;
  team: TeamMember[];
  priceList: PriceItem[];
  currency: string;
  disabled: boolean;
  onApplyDefaultTitle?: (title: string) => void;
  businessId?: string | undefined;
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}) {
  const qc = useQueryClient();
  const resolvedBusinessId = useMemo(() => {
    if (businessId) return businessId;
    const activeQueries = qc.getQueryCache().findAll({
      predicate: (q) =>
        Array.isArray(q.queryKey) &&
        (q.queryKey[0] === "crm-refs" ||
          q.queryKey[0] === "quotations" ||
          q.queryKey[0] === "business-category-meta" ||
          q.queryKey[0] === "business-capabilities" ||
          q.queryKey[0] === "business-locale") &&
        typeof q.queryKey[1] === "string" &&
        q.queryKey[1].trim().length > 0 &&
        q.getObserversCount() > 0,
    });
    const sorted = [...activeQueries].sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
    const hit = sorted[0]?.queryKey?.[1];
    if (typeof hit === "string") return hit;
    if (typeof window !== "undefined") {
      const m = /^\/manage\/([^/?#]+)/.exec(window.location.pathname);
      if (m?.[1]) return decodeURIComponent(m[1]);
    }
    return undefined;
  }, [businessId, qc]);

  const metaQ = useQuery({
    queryKey: ["business-category-meta", resolvedBusinessId ?? ""],
    enabled:
      Boolean(resolvedBusinessId) &&
      businessType === undefined &&
      industryCategory === undefined,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("businesses")
        .select("business_type, industry_category, custom_business_type_name, name")
        .eq("id", resolvedBusinessId!)
        .maybeSingle();
      if (error) return null;
      return data;
    },
  });

  const spec = useMemo(
    () =>
      getCategorySpecialisation(
        businessType ?? metaQ.data?.business_type ?? null,
        industryCategory ??
          (metaQ.data?.industry_category || metaQ.data?.custom_business_type_name || null),
      ),
    [
      businessType,
      industryCategory,
      metaQ.data?.business_type,
      metaQ.data?.industry_category,
      metaQ.data?.custom_business_type_name,
    ],
  );

  const defaultBlueprintId =
    spec.multiDayBlueprintPresets[0]?.id ?? UNIVERSAL_MULTI_DAY_PRESETS[0]?.id ?? "custom_schedule";
  const [manualBlueprintId, setManualBlueprintId] = useState<string | null>(null);
  const blueprintId = manualBlueprintId ?? defaultBlueprintId;
  const [startDate, setStartDate] = useState<string>("");
  const [rolePresetGroup, setRolePresetGroup] = useState<string>("specialized");
  const [staffPickerLineId, setStaffPickerLineId] = useState<string | null>(null);
  const [resourceInputs, setResourceInputs] = useState<Record<string, string>>({});

  const suggestedRoles =
    rolePresetGroup === "specialized"
      ? spec.teamRolePresets
      : rolePresetGroup === "all"
        ? ALL_SUGGESTED_SERVICE_ROLES.slice(0, 12)
        : (UNIVERSAL_SERVICE_ROLE_PRESETS.find((g) => g.group === rolePresetGroup)?.roles ??
          spec.teamRolePresets);

  const universalExtraPresets = useMemo(() => {
    const specIds = new Set(spec.multiDayBlueprintPresets.map((b) => b.id));
    return UNIVERSAL_MULTI_DAY_PRESETS.filter((b) => !specIds.has(b.id));
  }, [spec.multiDayBlueprintPresets]);

  function updateDay(dayId: string, patch: Partial<MultiSessionDraftDay>) {
    onChange(days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)));
  }

  function removeDay(dayId: string) {
    onChange(
      days
        .filter((d) => d.id !== dayId)
        .map((d, idx) => ({ ...d, dayNumber: idx + 1 })),
    );
  }

  function addDay(afterDayId?: string) {
    const newDay: MultiSessionDraftDay = {
      id: nextDraftUid("day"),
      dayNumber: days.length + 1,
      dayLabel: `Day ${days.length + 1}`,
      dayDate: "",
      endDate: "",
      location: "",
      sessions: [emptySession(1)],
    };
    if (!afterDayId) {
      onChange([...days, newDay]);
      return;
    }
    const idx = days.findIndex((d) => d.id === afterDayId);
    const next = [...days];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, newDay);
    onChange(next.map((d, i) => ({ ...d, dayNumber: i + 1 })));
  }

  function duplicateDay(day: MultiSessionDraftDay) {
    const nextNo = days.length + 1;
    onChange([
      ...days,
      {
        ...day,
        id: nextDraftUid("day"),
        dayNumber: nextNo,
        dayLabel: `${day.dayLabel} (Copy)`,
        dayDate: day.dayDate,
        ...(day.endDate ? { endDate: day.endDate } : {}),
        sessions: day.sessions.map((s) => ({
          ...s,
          id: nextDraftUid("ses"),
          lines: s.lines.map((l) => ({ ...l, id: nextDraftUid("ln") })),
        })),
      },
    ]);
  }

  function duplicateSession(dayId: string, ses: MultiSessionDraftSession) {
    onChange(
      days.map((d) => {
        if (d.id !== dayId) return d;
        const copy: MultiSessionDraftSession = {
          ...ses,
          id: nextDraftUid("ses"),
          sessionName: `${ses.sessionName} (Copy)`,
          lines: ses.lines.map((l) => ({ ...l, id: nextDraftUid("ln") })),
        };
        const idx = d.sessions.findIndex((s) => s.id === ses.id);
        const nextSessions = [...d.sessions];
        nextSessions.splice(idx >= 0 ? idx + 1 : nextSessions.length, 0, copy);
        return { ...d, sessions: nextSessions };
      }),
    );
  }

  function updateSession(dayId: string, sesId: string, patch: Partial<MultiSessionDraftSession>) {
    onChange(
      days.map((d) =>
        d.id !== dayId
          ? d
          : { ...d, sessions: d.sessions.map((s) => (s.id === sesId ? { ...s, ...patch } : s)) },
      ),
    );
  }

  function addSession(dayId: string) {
    onChange(
      days.map((d) =>
        d.id !== dayId
          ? d
          : { ...d, sessions: [...d.sessions, emptySession(d.sessions.length + 1)] },
      ),
    );
  }

  function removeSession(dayId: string, sesId: string) {
    onChange(
      days.map((d) => {
        if (d.id !== dayId) return d;
        return { ...d, sessions: d.sessions.filter((s) => s.id !== sesId) };
      }),
    );
  }

  function updateLine(
    dayId: string,
    sesId: string,
    lineId: string,
    patch: Partial<MultiSessionDraftLine>,
  ) {
    onChange(
      days.map((d) =>
        d.id !== dayId
          ? d
          : {
              ...d,
              sessions: d.sessions.map((s) =>
                s.id !== sesId
                  ? s
                  : {
                      ...s,
                      lines: s.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
                    },
              ),
            },
      ),
    );
  }

  function applyCatalogItemToLine(
    dayId: string,
    sesId: string,
    line: MultiSessionDraftLine,
    hit: PriceItem,
  ) {
    const switched =
      line.productId !== hit.productId ||
      line.name.trim().toLowerCase() !== hit.name.trim().toLowerCase();
    updateLine(dayId, sesId, line.id, {
      name: hit.name,
      itemType: hit.itemType ?? inferItemTypeFromSource(hit.source),
      serviceRole: line.serviceRole || hit.name.trim(),
      price: hit.price > 0 || switched || !line.price ? String(hit.price) : line.price,
      description: switched || !line.description ? hit.description : line.description,
      unit: switched || !line.unit ? hit.unit || (hit.itemType === "product" ? "pcs" : "service") : line.unit,
      tax: switched ? (hit.tax == null ? line.tax || "0" : String(hit.tax)) : hit.tax == null ? line.tax : String(hit.tax),
      productId: hit.productId,
    });
  }

  function pickPriceForLine(dayId: string, sesId: string, line: MultiSessionDraftLine, name: string) {
    const hit = findPrice(priceList, name);
    if (hit) {
      applyCatalogItemToLine(dayId, sesId, line, { ...hit, name });
    } else {
      updateLine(dayId, sesId, line.id, { name, productId: null });
    }
  }

  function addRoleOrCustomLine(
    dayId: string,
    sesId: string,
    roleName = "",
    itemType: "service" | "product" | "package" = "service",
  ) {
    onChange(
      days.map((d) => {
        if (d.id !== dayId) return d;
        return {
          ...d,
          sessions: d.sessions.map((s) => {
            if (s.id !== sesId) return s;
            const hit = roleName ? findPrice(priceList, roleName) : undefined;
            const hasOnlyBlank = s.lines.length === 1 && !s.lines[0]!.name.trim();
            const defaultUnit =
              hit?.unit || (itemType === "product" ? "pcs" : itemType === "package" ? "package" : roleName ? "unit" : "service");
            const created = emptyLine(roleName, roleName, defaultUnit, hit?.itemType ?? itemType);
            if (hit) {
              created.price = String(hit.price);
              created.description = hit.description;
              created.tax = hit.tax == null ? "0" : String(hit.tax);
              created.productId = hit.productId;
            }
            return {
              ...s,
              lines: hasOnlyBlank ? [created] : [...s.lines, created],
            };
          }),
        };
      }),
    );
  }

  function removeLine(dayId: string, sesId: string, lineId: string) {
    onChange(
      days.map((d) =>
        d.id !== dayId
          ? d
          : {
              ...d,
              sessions: d.sessions.map((s) => {
                if (s.id !== sesId) return s;
                const filtered = s.lines.filter((l) => l.id !== lineId);
                return { ...s, lines: filtered.length ? filtered : [emptyLine()] };
              }),
            },
      ),
    );
  }

  function toggleLineStaff(
    dayId: string,
    sesId: string,
    line: MultiSessionDraftLine,
    member: TeamMember,
  ) {
    const exists = line.assignedStaffIds.includes(member.id);
    const nextIds = exists
      ? line.assignedStaffIds.filter((id) => id !== member.id)
      : [...line.assignedStaffIds, member.id];
    const nextNames = nextIds.map(
      (id) => team.find((t) => t.id === id)?.full_name ?? "Team member",
    );
    updateLine(dayId, sesId, line.id, {
      assignedStaffIds: nextIds,
      assignedStaffNames: nextNames,
    });
  }

  function addResourceToLine(dayId: string, sesId: string, line: MultiSessionDraftLine) {
    const raw = (resourceInputs[line.id] ?? "").trim().slice(0, 60);
    if (!raw) return;
    if (!line.resources.some((r) => r.toLowerCase() === raw.toLowerCase())) {
      updateLine(dayId, sesId, line.id, { resources: [...line.resources, raw] });
    }
    setResourceInputs((prev) => ({ ...prev, [line.id]: "" }));
  }

  function applyBlueprint(targetId?: string) {
    const bp = findBlueprintForCategory(targetId ?? blueprintId, spec);
    const next = createDraftDaysFromSpecBlueprint(bp, startDate);
    onChange(next);
    if (bp.defaultTitle && onApplyDefaultTitle) {
      onApplyDefaultTitle(bp.defaultTitle);
    }
  }

  const totalsSummary = (() => {
    let clientSub = 0;
    let internalCost = 0;
    let lineCount = 0;
    for (const d of days) {
      for (const s of d.sessions) {
        for (const l of s.lines) {
          if (!l.name.trim()) continue;
          lineCount += 1;
          const q = parseStrictDecimal(l.qty) ?? 0;
          const p = parseStrictDecimal(l.price) ?? 0;
          const c = parseStrictDecimal(l.estimatedCost) ?? 0;
          clientSub += roundMoney(q * p);
          internalCost += roundMoney(q * c);
        }
      }
    }
    clientSub = roundMoney(clientSub);
    internalCost = roundMoney(internalCost);
    const margin = roundMoney(clientSub - internalCost);
    const marginPct = clientSub > 0 ? Math.round((margin / clientSub) * 1000) / 10 : 0;
    return { clientSub, internalCost, margin, marginPct, lineCount };
  })();

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="gap-1 font-medium">
            Specialized for {spec.icon} {spec.sectorBadge}
          </Badge>
          <span className="text-muted-foreground">{spec.summary}</span>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {spec.projectNoun} · {spec.dayNoun} · {spec.sessionNoun}
        </span>
      </div>

      {!disabled && (
        <div className="grid gap-2 rounded-xl border border-primary/25 bg-primary/[0.03] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Sparkles className="size-3.5 text-primary" />
              <span>
                {spec.icon} {spec.sectorBadge} Templates &amp; Universal Blueprints (fully editable)
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Quick roles palette:</span>
              <select
                aria-label="Service role preset group"
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                value={rolePresetGroup}
                onChange={(e) => setRolePresetGroup(e.target.value)}
              >
                <option value="specialized">
                  {spec.icon} {spec.sectorBadge} Roles
                </option>
                <option value="all">All industries</option>
                {UNIVERSAL_SERVICE_ROLE_PRESETS.map((g) => (
                  <option key={g.group} value={g.group}>
                    {g.group}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_150px_auto]">
            <select
              aria-label="Multi-day quotation template"
              className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              value={blueprintId}
              onChange={(e) => setManualBlueprintId(e.target.value)}
            >
              <optgroup label={`${spec.icon} ${spec.sectorBadge} Templates`}>
                {spec.multiDayBlueprintPresets.map((bp) => (
                  <option key={bp.id} value={bp.id}>
                    {bp.label} — {bp.audience}
                  </option>
                ))}
              </optgroup>
              {universalExtraPresets.length > 0 && (
                <optgroup label="Universal & Other Industry Templates">
                  {universalExtraPresets.map((bp) => (
                    <option key={bp.id} value={bp.id}>
                      {bp.label} — {bp.audience}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <Input
              aria-label="Day 1 start date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              title="Optional start date to auto-fill Day 1, Day 2, Day 3 dates"
            />
            <Button type="button" size="sm" variant="glass" onClick={() => applyBlueprint()}>
              <Layers className="size-3.5" /> Load Industry Template
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Recommended templates:</span>
            {spec.multiDayBlueprintPresets.map((bp) => (
              <button
                key={bp.id}
                type="button"
                onClick={() => {
                  setManualBlueprintId(bp.id);
                  applyBlueprint(bp.id);
                }}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                  blueprintId === bp.id
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted-foreground hover:border-primary hover:text-foreground"
                }`}
              >
                {bp.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Per-day and per-session builder cards */}
      <div className="grid gap-3">
        {days.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">
            <span>No days or phases added yet. Add a custom day/phase or load a template above.</span>
            {!disabled && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="hero" onClick={() => addDay()}>
                  <Plus className="size-3.5" /> Add Day / Phase
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyBlueprint()}>
                  Load Template
                </Button>
              </div>
            )}
          </div>
        )}
        {days.map((day, dIdx) => {
          const dayPrice = roundMoney(
            day.sessions.reduce(
              (acc, s) =>
                acc +
                s.lines.reduce(
                  (la, l) =>
                    la +
                    (l.name.trim()
                      ? roundMoney((parseStrictDecimal(l.qty) ?? 0) * (parseStrictDecimal(l.price) ?? 0))
                      : 0),
                  0,
                ),
              0,
            ),
          );
          return (
            <section
              key={day.id}
              className="grid gap-3 rounded-xl border border-border bg-surface-alt/25 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono text-xs">
                    Day {dIdx + 1}
                  </Badge>
                  <Input
                    aria-label={`Day ${dIdx + 1} label`}
                    className="h-8 w-52 font-medium"
                    maxLength={100}
                    disabled={disabled}
                    placeholder={`e.g. ${spec.dayNoun} 1`}
                    value={day.dayLabel}
                    onChange={(e) => updateDay(day.id, { dayLabel: e.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    <Calendar className="size-3.5 text-muted-foreground" aria-hidden />
                    <Input
                      aria-label={`Day ${dIdx + 1} date`}
                      type="date"
                      className="h-8 w-36 text-xs"
                      disabled={disabled}
                      title="Start / single date"
                      value={day.dayDate}
                      onChange={(e) => updateDay(day.id, { dayDate: e.target.value })}
                    />
                    <span className="text-[11px] text-muted-foreground">to</span>
                    <Input
                      aria-label={`Day ${dIdx + 1} end date`}
                      type="date"
                      className="h-8 w-36 text-xs"
                      disabled={disabled}
                      title="Optional custom end date (for multi-day phases)"
                      value={day.endDate ?? ""}
                      onChange={(e) => updateDay(day.id, { endDate: e.target.value })}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <MapPin className="size-3.5 text-muted-foreground" aria-hidden />
                    <Input
                      aria-label={`Day ${dIdx + 1} venue or site`}
                      className="h-8 w-44 text-xs"
                      maxLength={160}
                      disabled={disabled}
                      placeholder="Venue / site address"
                      value={day.location}
                      onChange={(e) => updateDay(day.id, { location: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="tabular-nums text-xs">
                    {formatMoney(dayPrice, currency)}
                  </Badge>
                  {!disabled && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-8 px-2 text-xs"
                        onClick={() => addSession(day.id)}
                      >
                        <Plus className="size-3" /> Add session
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        title="Duplicate day"
                        aria-label={`Duplicate Day ${dIdx + 1}`}
                        onClick={() => duplicateDay(day)}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive"
                        title="Remove day"
                        aria-label={`Remove Day ${dIdx + 1}`}
                        onClick={() => removeDay(day.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid gap-2.5">
                {day.sessions.length === 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                    <span>No sessions on this day yet.</span>
                    {!disabled && (
                      <Button type="button" size="sm" variant="outline" onClick={() => addSession(day.id)}>
                        <Plus className="size-3" /> Add session
                      </Button>
                    )}
                  </div>
                )}
                {day.sessions.map((ses, sIdx) => (
                  <div
                    key={ses.id}
                    className="grid gap-2.5 rounded-lg border border-border bg-card/80 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">
                          Session {sIdx + 1}
                        </span>
                        <Input
                          aria-label={`Day ${dIdx + 1} Session ${sIdx + 1} name`}
                          className="h-8 w-44 text-xs font-medium"
                          maxLength={120}
                          disabled={disabled}
                          placeholder={`e.g. ${spec.sessionNoun}`}
                          value={ses.sessionName}
                          onChange={(e) =>
                            updateSession(day.id, ses.id, { sessionName: e.target.value })
                          }
                        />
                        <Input
                          aria-label={`Day ${dIdx + 1} Session ${sIdx + 1} type`}
                          className="h-8 w-32 text-xs"
                          maxLength={80}
                          disabled={disabled}
                          placeholder={`e.g. ${spec.multiDayBlueprintPresets[0]?.days[0]?.sessions[0]?.sessionType || "Stage / Phase"}`}
                          value={ses.sessionType}
                          onChange={(e) =>
                            updateSession(day.id, ses.id, { sessionType: e.target.value })
                          }
                        />
                        <Input
                          aria-label={`Day ${dIdx + 1} Session ${sIdx + 1} custom date`}
                          type="date"
                          className="h-8 w-36 text-xs"
                          disabled={disabled}
                          title="Optional custom date for this session (overrides Day date)"
                          value={ses.sessionDate ?? ""}
                          onChange={(e) =>
                            updateSession(day.id, ses.id, { sessionDate: e.target.value })
                          }
                        />
                        <div className="flex items-center gap-1 text-xs">
                          <Clock className="size-3 text-muted-foreground" aria-hidden />
                          <Input
                            aria-label={`Session ${sIdx + 1} start time`}
                            type="time"
                            className="h-8 w-28 text-xs"
                            disabled={disabled}
                            value={ses.startTime}
                            onChange={(e) =>
                              updateSession(day.id, ses.id, { startTime: e.target.value })
                            }
                          />
                          <span>–</span>
                          <Input
                            aria-label={`Session ${sIdx + 1} end time`}
                            type="time"
                            className="h-8 w-28 text-xs"
                            disabled={disabled}
                            value={ses.endTime}
                            onChange={(e) =>
                              updateSession(day.id, ses.id, { endTime: e.target.value })
                            }
                          />
                        </div>
                        <Input
                          aria-label={`Session ${sIdx + 1} location`}
                          className="h-8 w-36 text-xs"
                          maxLength={160}
                          disabled={disabled}
                          placeholder="Room / bay / venue"
                          value={ses.location}
                          onChange={(e) =>
                            updateSession(day.id, ses.id, { location: e.target.value })
                          }
                        />
                      </div>
                      {!disabled && (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            title="Duplicate session"
                            aria-label={`Duplicate ${ses.sessionName}`}
                            onClick={() => duplicateSession(day.id, ses)}
                          >
                            <Copy className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-destructive"
                            title="Remove session"
                            aria-label={`Remove ${ses.sessionName}`}
                            onClick={() => removeSession(day.id, ses.id)}
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Session line items (products, services, packages, crew roles, deliverables) */}
                    <div className="grid gap-2">
                      {ses.lines.map((line, lIdx) => {
                        const qNum = parseStrictDecimal(line.qty) ?? 0;
                        const pNum = parseStrictDecimal(line.price) ?? 0;
                        const lineAmt = roundMoney(qNum * pNum);
                        const staffOpen = staffPickerLineId === line.id;
                        return (
                          <div
                            key={line.id}
                            className="grid gap-1.5 rounded-lg border border-border/70 bg-background/60 p-2 text-xs"
                          >
                            <div className="grid gap-1.5 sm:grid-cols-[88px_minmax(170px,1.5fr)_minmax(100px,1fr)_58px_64px_86px_86px_58px_auto] sm:items-center">
                              <select
                                aria-label={`Line ${lIdx + 1} item type`}
                                className="h-8 rounded-md border border-input bg-background px-1.5 text-xs"
                                disabled={disabled}
                                value={line.itemType ?? "service"}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, {
                                    itemType: e.target.value as "service" | "product" | "package",
                                  })
                                }
                              >
                                <option value="service">Service</option>
                                <option value="product">Product</option>
                                <option value="package">Package</option>
                              </select>
                              <div className="flex min-w-0 items-center gap-1">
                                <Input
                                  aria-label={`Line ${lIdx + 1} service or deliverable`}
                                  className="h-8 min-w-0 flex-1 text-xs"
                                  list="qt-price-list"
                                  maxLength={160}
                                  disabled={disabled}
                                  placeholder="Product, service or deliverable *"
                                  value={line.name}
                                  onChange={(e) =>
                                    pickPriceForLine(day.id, ses.id, line, e.target.value)
                                  }
                                />
                                {!disabled && priceList.length > 0 && (
                                  <PriceListPicker
                                    items={priceList}
                                    currency={currency}
                                    selectedName={line.name}
                                    buttonLabel=""
                                    onSelect={(hit) =>
                                      applyCatalogItemToLine(day.id, ses.id, line, hit)
                                    }
                                  />
                                )}
                              </div>
                              <Input
                                aria-label={`Line ${lIdx + 1} custom role`}
                                className="h-8 text-xs"
                                maxLength={80}
                                disabled={disabled}
                                placeholder="Category / Role"
                                value={line.serviceRole}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, {
                                    serviceRole: e.target.value,
                                  })
                                }
                              />
                              <Input
                                aria-label={`Line ${lIdx + 1} quantity`}
                                className="h-8 text-xs tabular-nums"
                                inputMode="decimal"
                                disabled={disabled}
                                placeholder="Qty"
                                value={line.qty}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, { qty: e.target.value })
                                }
                              />
                              <Input
                                aria-label={`Line ${lIdx + 1} unit`}
                                className="h-8 text-xs"
                                maxLength={20}
                                disabled={disabled}
                                placeholder="unit"
                                value={line.unit}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, { unit: e.target.value })
                                }
                              />
                              <Input
                                aria-label={`Line ${lIdx + 1} client rate`}
                                className="h-8 text-xs tabular-nums"
                                inputMode="decimal"
                                disabled={disabled}
                                placeholder="Rate"
                                value={line.price}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, { price: e.target.value })
                                }
                              />
                              <Input
                                aria-label={`Line ${lIdx + 1} internal cost estimate`}
                                className="h-8 text-xs tabular-nums"
                                inputMode="decimal"
                                disabled={disabled}
                                placeholder="Est. cost"
                                title="Internal estimated cost per unit (never shown on client quote)"
                                value={line.estimatedCost}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, {
                                    estimatedCost: e.target.value,
                                  })
                                }
                              />
                              <Input
                                aria-label={`Line ${lIdx + 1} tax percent`}
                                className="h-8 text-xs tabular-nums"
                                inputMode="decimal"
                                disabled={disabled}
                                placeholder="Tax%"
                                value={line.tax}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, { tax: e.target.value })
                                }
                              />
                              <div className="flex items-center justify-end gap-1">
                                <span className="font-semibold tabular-nums">
                                  {formatMoney(lineAmt, currency)}
                                </span>
                                {!disabled && (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="size-7"
                                    aria-label={`Remove line ${line.name || lIdx + 1}`}
                                    onClick={() => removeLine(day.id, ses.id, line.id)}
                                  >
                                    <X className="size-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {/* Description, team assignment & resources bar */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Input
                                aria-label={`Line ${lIdx + 1} notes`}
                                className="h-7 min-w-[160px] flex-1 text-[11px]"
                                maxLength={300}
                                disabled={disabled}
                                placeholder={
                                  spec.businessType === "photography_videography"
                                    ? "Notes / deliverables (e.g. Raw photos + highlight film, album sheets)"
                                    : "Notes / scope / deliverables"
                                }
                                value={line.description}
                                onChange={(e) =>
                                  updateLine(day.id, ses.id, line.id, {
                                    description: e.target.value,
                                  })
                                }
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant={line.assignedStaffIds.length > 0 ? "secondary" : "outline"}
                                className="h-7 px-2 text-[11px]"
                                disabled={disabled && line.assignedStaffIds.length === 0}
                                onClick={() =>
                                  setStaffPickerLineId(staffOpen ? null : line.id)
                                }
                              >
                                <Users className="size-3" />
                                {line.assignedStaffIds.length > 0
                                  ? `${line.assignedStaffIds.length} assigned`
                                  : "Assign team"}
                              </Button>
                              {!disabled && (
                                <div className="flex items-center gap-1">
                                  <Input
                                    aria-label={`Add resource for line ${lIdx + 1}`}
                                    className="h-7 w-32 text-[11px]"
                                    maxLength={60}
                                    placeholder="+ Resource / kit"
                                    value={resourceInputs[line.id] ?? ""}
                                    onChange={(e) =>
                                      setResourceInputs((prev) => ({
                                        ...prev,
                                        [line.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        addResourceToLine(day.id, ses.id, line);
                                      }
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-[11px]"
                                    onClick={() => addResourceToLine(day.id, ses.id, line)}
                                  >
                                    Add
                                  </Button>
                                </div>
                              )}
                            </div>

                            {(line.assignedStaffNames.length > 0 || line.resources.length > 0) && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {line.assignedStaffNames.map((n, idx) => (
                                  <Badge key={`st-${idx}-${n}`} variant="secondary" className="text-[10px]">
                                    Team: {n}
                                  </Badge>
                                ))}
                                {line.resources.map((res) => (
                                  <Badge key={`rs-${res}`} variant="outline" className="gap-1 text-[10px]">
                                    {res}
                                    {!disabled && (
                                      <button
                                        type="button"
                                        aria-label={`Remove resource ${res}`}
                                        onClick={() =>
                                          updateLine(day.id, ses.id, line.id, {
                                            resources: line.resources.filter((x) => x !== res),
                                          })
                                        }
                                      >
                                        ×
                                      </button>
                                    )}
                                  </Badge>
                                ))}
                              </div>
                            )}

                            {staffOpen && !disabled && (
                              <div className="grid gap-1.5 rounded-lg border border-border bg-card p-2 sm:grid-cols-3">
                                {team.length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground sm:col-span-3">
                                    No active staff members found. Add staff in Team &amp; Roles first.
                                  </p>
                                ) : (
                                  team.map((m) => {
                                    const checked = line.assignedStaffIds.includes(m.id);
                                    return (
                                      <label
                                        key={m.id}
                                        className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-[11px] hover:bg-accent"
                                      >
                                        <Checkbox
                                          checked={checked}
                                          onCheckedChange={() =>
                                            toggleLineStaff(day.id, ses.id, line, m)
                                          }
                                        />
                                        <span className="truncate">{m.full_name}</span>
                                      </label>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {!disabled && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="glass"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => addRoleOrCustomLine(day.id, ses.id, "", "service")}
                        >
                          <Plus className="size-3" /> Add custom service
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => addRoleOrCustomLine(day.id, ses.id, "", "product")}
                        >
                          <Plus className="size-3" /> Add custom product
                        </Button>
                        {suggestedRoles.slice(0, 10).map((role) => (
                          <button
                            key={role}
                            type="button"
                            onClick={() => addRoleOrCustomLine(day.id, ses.id, role, "service")}
                            className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
                          >
                            + {role}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {!disabled && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => addSession(day.id)}
                  >
                    <Plus className="size-3.5" /> Add session to {day.dayLabel || `Day ${dIdx + 1}`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-xs"
                    onClick={() => addDay(day.id)}
                  >
                    <Plus className="size-3.5" /> Insert Day after
                  </Button>
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {!disabled && (
          <Button type="button" size="sm" variant="outline" onClick={() => addDay()}>
            <Plus className="size-3.5" /> Add Day / Phase
          </Button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-1.5 text-xs tabular-nums">
          <span>
            <b>{days.length}</b> day(s) ·{" "}
            <b>{days.reduce((n, d) => n + d.sessions.length, 0)}</b> session(s) ·{" "}
            <b>{totalsSummary.lineCount}</b> line(s)
          </span>
          <span className="text-muted-foreground">|</span>
          <span>
            Est. internal cost: <b>{formatMoney(totalsSummary.internalCost, currency)}</b>
          </span>
          <span>
            Projected margin:{" "}
            <b className={totalsSummary.margin < 0 ? "text-destructive" : "text-success"}>
              {formatMoney(totalsSummary.margin, currency)} ({totalsSummary.marginPct}%)
            </b>
          </span>
        </div>
      </div>
    </div>
  );
}
