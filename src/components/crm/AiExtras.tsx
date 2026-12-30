import { useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  History,
  Loader2,
  Phone,
  Plus,
  Save,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import {
  isConsumerResolvedType,
  isDraftOutOfDate,
  isOrgResolvedType,
  MAX_CUSTOM_ACTION_INSTRUCTION_LEN,
  type AmbiguousFieldFlag,
  type CrmCustomAction,
  type CrmCustomActionKind,
  type CrmSavedMix,
  type LeadAiB2bExtras,
  type LeadAiB2cExtras,
  type LeadDraftEntry,
  type ResolvedLeadType,
  type SelectablePhone,
} from "@/lib/crm-lead-assistant";
import { getEntityModelMeta } from "@/lib/crm-rules";
import { languageLabel } from "@/lib/language-script";
import { cn } from "@/lib/utils";

/** Confirmation prompt shown after opening WhatsApp — logs activity ONLY on explicit Yes (B.1). */
export function DidYouSendItBanner({
  busy,
  onYes,
  onNo,
}: {
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 text-xs"
    >
      <span className="font-medium text-foreground">
        Did you send it in WhatsApp?
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="hero"
          disabled={busy}
          className="min-h-8 px-2.5 text-xs"
          onClick={onYes}
        >
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
          Yes, log it
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          className="min-h-8 px-2.5 text-xs"
          onClick={onNo}
        >
          No
        </Button>
      </div>
    </div>
  );
}

const ORG_INPUT_FIELD_KEYS = new Set([
  "business name",
  "category",
  "subcategory",
  "products",
  "services",
  "contact person",
  "role",
  "decision maker",
  "website",
  "year established",
  "opening hours",
  "ratings",
  "ratings per platform",
  "company size",
  "budget",
  "buying timeline",
  "current solution",
]);

const CONSUMER_INPUT_FIELD_KEYS = new Set([
  "need",
  "preferred time",
  "budget",
  "past purchases",
  "visits",
  "loyalty",
]);

/** Editable draft-only overrides for the type chosen in Details, multi-phone picker, ambiguous warnings, and removable custom fields. */
export function LeadTypeInputsSection({
  recordKind = "lead",
  resolvedType,
  leadTypeConfirmed,
  b2c,
  b2b,
  phones,
  selectedPhone,
  ambiguousFlags,
  customFieldKeys,
  excludedCustomKeys,
  canEdit,
  savingConfirm,
  onChangeB2c,
  onChangeB2b,
  onSelectPhone,
  onResolveAmbiguous,
  onToggleCustomKey,
  onSaveToCrm,
}: {
  recordKind?: "lead" | "customer";
  resolvedType: ResolvedLeadType;
  leadTypeConfirmed: boolean;
  b2c: LeadAiB2cExtras;
  b2b: LeadAiB2bExtras;
  phones: SelectablePhone[];
  selectedPhone: string;
  ambiguousFlags: AmbiguousFieldFlag[];
  customFieldKeys: string[];
  excludedCustomKeys: string[];
  canEdit: boolean;
  savingConfirm: boolean;
  onChangeB2c: (patch: Partial<LeadAiB2cExtras>) => void;
  onChangeB2b: (patch: Partial<LeadAiB2bExtras>) => void;
  onSelectPhone: (num: string) => void;
  onResolveAmbiguous: (field: string) => void;
  onToggleCustomKey: (key: string) => void;
  onSaveToCrm: () => void;
}) {
  const effectiveType: ResolvedLeadType = resolvedType;
  const activeMeta = effectiveType === "unclear" ? null : getEntityModelMeta(effectiveType);
  const showConsumerExtras = isConsumerResolvedType(effectiveType);
  const showOrgExtras = isOrgResolvedType(effectiveType);
  const typeFieldLabel = recordKind === "customer" ? "Customer type" : "Lead type";
  const dedupeKeys = showOrgExtras
    ? ORG_INPUT_FIELD_KEYS
    : showConsumerExtras
      ? CONSUMER_INPUT_FIELD_KEYS
      : null;
  const visibleCustomFieldKeys = dedupeKeys
    ? customFieldKeys.filter((k) => !dedupeKeys.has(k.trim().toLowerCase().replace(/_/g, " ")))
    : customFieldKeys;

  return (
    <div className="grid gap-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-foreground">{typeFieldLabel}:</span>
          {effectiveType === "unclear" ? (
            <Badge variant="outline" className="border-warning/50 bg-warning-container/60 text-[10px] text-foreground">
              Unconfirmed
            </Badge>
          ) : (
            <Badge variant="secondary" className="text-[10px]">
              {activeMeta?.shortLabel ?? effectiveType}
              {!leadTypeConfirmed ? " (auto)" : ""}
            </Badge>
          )}
          <span className="text-[11px] text-muted-foreground">
            Change in Details → {typeFieldLabel}
          </span>
        </div>
        {canEdit && (showConsumerExtras || showOrgExtras) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={savingConfirm}
            className="min-h-8 gap-1 px-2.5 text-[11px]"
            onClick={onSaveToCrm}
          >
            {savingConfirm ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
            Save edits to CRM
          </Button>
        )}
      </div>
      {activeMeta && (
        <p className="-mt-1 text-[11px] text-muted-foreground">{activeMeta.description}</p>
      )}

      {/* D.8: Multi-phone picker — does not modify stored primary number */}
      {phones.length > 1 && (
        <div className="grid gap-1.5 rounded-lg border border-border/70 bg-secondary/20 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <Phone className="size-3.5 text-primary" aria-hidden />
            <span>Phone to use in this draft (stored primary stays unchanged)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {phones.map((p, idx) => {
              const hasPrimary = phones.some((x) => x.isPrimary);
              const active = selectedPhone
                ? selectedPhone === p.number
                : hasPrimary
                  ? p.isPrimary
                  : idx === 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!canEdit}
                  aria-pressed={active}
                  onClick={() => onSelectPhone(p.number)}
                  className={cn(
                    "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:border-primary/45",
                  )}
                >
                  <span>{p.label}:</span>
                  <span className="font-mono">{p.number}</span>
                  {p.isWhatsapp && <span className="text-[9px] opacity-85">WA</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* D.9: Ambiguous imported values excluded from AI until corrected/confirmed */}
      {ambiguousFlags.length > 0 && (
        <div className="grid gap-1.5 rounded-lg border border-warning/50 bg-warning-container/40 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <AlertTriangle className="size-3.5 text-warning" aria-hidden />
            <span>Ambiguous values excluded from AI until checked</span>
          </div>
          <ul className="space-y-1">
            {ambiguousFlags.map((flag, i) => (
              <li key={`${flag.field}-${i}`} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-foreground/90">
                  <strong className="capitalize">{flag.field.replace(/_/g, " ")}:</strong> {flag.reason}
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-8 px-2.5 text-[10px]"
                    onClick={() => onResolveAmbiguous(flag.field)}
                  >
                    Mark corrected
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* D.3–D.6: Conditional consumer/employee vs org/partner extras (switching type deletes nothing!) */}
      {showConsumerExtras && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["need", "Need / request"],
              ["preferredTime", "Preferred time"],
              ["budget", "Budget (internal)"],
              ["pastPurchases", "Past purchases"],
              ["visits", "Visits"],
              ["loyalty", "Loyalty"],
            ] as const
          ).map(([k, lbl]) => (
            <div key={k} className="grid gap-1">
              <Label htmlFor={`ai-b2c-${k}`} className="text-[11px] text-muted-foreground">
                {lbl}
              </Label>
              <Input
                id={`ai-b2c-${k}`}
                className="h-9 text-base sm:text-xs"
                disabled={!canEdit}
                value={b2c[k] ?? ""}
                onChange={(e) => onChangeB2c({ [k]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}

      {showOrgExtras && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["businessName", "Business name"],
              ["category", "Category"],
              ["subcategory", "Subcategory"],
              ["products", "Products"],
              ["services", "Services"],
              ["contactPerson", "Contact person"],
              ["role", "Role"],
              ["decisionMaker", "Decision maker"],
              ["website", "Website"],
              ["yearEstablished", "Year established"],
              ["openingHours", "Opening hours"],
              ["ratingsByPlatform", "Ratings per platform"],
              ["companySize", "Company size"],
              ["budget", "Budget (internal)"],
              ["buyingTimeline", "Buying timeline"],
              ["currentSolution", "Current solution"],
            ] as const
          ).map(([k, lbl]) => (
            <div key={k} className="grid gap-1">
              <Label htmlFor={`ai-b2b-${k}`} className="text-[11px] text-muted-foreground">
                {lbl}
              </Label>
              <Input
                id={`ai-b2b-${k}`}
                className="h-9 text-base sm:text-xs"
                disabled={!canEdit}
                value={b2b[k] ?? ""}
                onChange={(e) => onChangeB2b({ [k]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}

      {effectiveType === "unclear" && (
        <p className="rounded-lg border border-border/70 bg-secondary/20 p-2.5 text-[11px] text-muted-foreground">
          {typeFieldLabel} is not set yet — select it in <strong>Details → {typeFieldLabel}</strong> for tailored AI drafts. Until then, the AI uses neutral wording and shared contact details only.
        </p>
      )}

      {/* D.10: Removable custom fields for this draft (deduped against editable inputs above) */}
      {visibleCustomFieldKeys.length > 0 && (
        <div className="grid gap-1.5 border-t border-border/60 pt-2">
          <span className="text-[11px] font-semibold text-foreground">
            Custom fields included in draft (click to toggle)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {visibleCustomFieldKeys.map((k) => {
              const excluded = excludedCustomKeys.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  disabled={!canEdit}
                  aria-pressed={!excluded}
                  onClick={() => onToggleCustomKey(k)}
                  className={cn(
                    "inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    excluded
                      ? "border-border bg-background text-muted-foreground line-through"
                      : "border-primary/35 bg-primary/10 text-primary",
                  )}
                >
                  <span>{k}</span>
                  {excluded ? <Plus className="size-2.5" /> : <X className="size-2.5" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Saved named mixes (F.2) and owner/manager custom actions manager (F.3). */
export function SavedMixesAndCustomActions({
  savedMixes,
  customActions,
  selectedTasks,
  canManage,
  onApplyMix,
  onSaveMix,
  onRenameMix,
  onDeleteMix,
  onSaveCustomAction,
  onDeleteCustomAction,
}: {
  savedMixes: CrmSavedMix[];
  customActions: CrmCustomAction[];
  selectedTasks: string[];
  canManage: boolean;
  onApplyMix: (mix: CrmSavedMix) => void;
  onSaveMix: (name: string) => Promise<void>;
  onRenameMix: (mix: CrmSavedMix, name: string) => Promise<void>;
  onDeleteMix: (id: string) => Promise<void>;
  onSaveCustomAction: (input: {
    id?: string;
    name: string;
    instruction: string;
    kind: CrmCustomActionKind;
  }) => Promise<void>;
  onDeleteCustomAction: (id: string) => Promise<void>;
}) {
  const [mixName, setMixName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [actName, setActName] = useState("");
  const [actKind, setActKind] = useState<CrmCustomActionKind>("message");
  const [actInstruction, setActInstruction] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="grid gap-4 text-xs">
      {/* Saved mixes */}
      <div className="grid gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Bookmark className="size-3.5 text-primary" aria-hidden />
          <span>Saved mixes ({savedMixes.length})</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-9 max-w-[220px] text-base sm:text-xs"
            placeholder="Name for current selection…"
            value={mixName}
            onChange={(e) => setMixName(e.target.value)}
            maxLength={60}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !mixName.trim() || selectedTasks.length === 0}
            className="min-h-9 text-xs"
            onClick={async () => {
              setBusy(true);
              try {
                await onSaveMix(mixName.trim());
                setMixName("");
              } catch {
                // Error toast is handled by caller.
              } finally {
                setBusy(false);
              }
            }}
          >
            Save mix ({selectedTasks.length})
          </Button>
        </div>
        {savedMixes.length > 0 && (
          <ul className="space-y-1.5">
            {savedMixes.map((mix) => (
              <li
                key={mix.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
              >
                {renamingId === mix.id ? (
                  <div className="flex flex-1 flex-wrap items-center gap-1.5">
                    <Input
                      className="h-9 max-w-[200px] text-base sm:text-xs"
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      maxLength={60}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy || !renameText.trim()}
                      className="min-h-9 text-[11px]"
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onRenameMix(mix, renameText.trim());
                          setRenamingId(null);
                        } catch {
                          // Error toast is handled by caller.
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-9 text-[11px]"
                      onClick={() => setRenamingId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onApplyMix(mix)}
                    >
                      <span className="truncate font-medium">{mix.name}</span>
                      <Badge variant="outline" className="text-[10px] tabular-nums">
                        {mix.tasks.length} items
                      </Badge>
                    </button>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-8 min-w-8 px-2 text-[10px]"
                        onClick={() => {
                          setRenamingId(mix.id);
                          setRenameText(mix.name);
                        }}
                      >
                        Rename
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete mix ${mix.name}`}
                        className="min-h-8 min-w-8 px-2 text-[10px] text-destructive"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onDeleteMix(mix.id);
                          } catch {
                            // Error toast is handled by caller.
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Custom actions (manage only) */}
      {canManage && (
        <div className="grid gap-2 border-t border-border/60 pt-3">
          <p className="font-semibold text-foreground">
            Custom actions ({customActions.length}) — owner/admin/CRM manage only
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
            <Input
              className="h-9 text-base sm:text-xs"
              placeholder="Action name (e.g. Festival greeting)"
              value={actName}
              onChange={(e) => setActName(e.target.value)}
              maxLength={60}
            />
            <SimpleSelect
              id="custom-action-kind"
              value={actKind}
              onChange={(v) => setActKind(v as CrmCustomActionKind)}
              options={[
                { value: "message", label: "Message" },
                { value: "call", label: "Call" },
                { value: "plan", label: "Plan" },
                { value: "analyse", label: "Analyse" },
              ]}
            />
          </div>
          <Textarea
            rows={2}
            className="text-base sm:text-xs"
            placeholder="Instruction for this custom action (DNC, honesty & safety rules always override it)…"
            maxLength={MAX_CUSTOM_ACTION_INSTRUCTION_LEN}
            value={actInstruction}
            onChange={(e) => setActInstruction(e.target.value)}
          />
          <div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !actName.trim() || actInstruction.trim().length < 5}
              className="min-h-8 text-xs"
              onClick={async () => {
                setBusy(true);
                try {
                  await onSaveCustomAction({
                    name: actName.trim(),
                    instruction: actInstruction.trim(),
                    kind: actKind,
                  });
                  setActName("");
                  setActInstruction("");
                } catch {
                  // Error toast is handled by caller.
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Plus className="size-3.5" /> Add custom action
            </Button>
          </div>
          {customActions.length > 0 && (
            <ul className="space-y-1.5">
              {customActions.map((act) => (
                <li
                  key={act.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-border bg-background p-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-foreground">{act.name}</span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {act.kind}
                      </Badge>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                      {act.instruction}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete custom action ${act.name}`}
                    className="min-h-8 min-w-8 px-2 text-destructive"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onDeleteCustomAction(act.id);
                      } catch {
                        // Error toast is handled by caller.
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Per-lead draft history list with Out of date badges and thumbs up/down (F.5, F.8). */
export function DraftHistorySection({
  drafts,
  currentRecordUpdatedAt,
  isDnc,
  canEdit = true,
  onLoadDraft,
  onRateDraft,
}: {
  drafts: LeadDraftEntry[];
  currentRecordUpdatedAt: string | undefined;
  isDnc: boolean;
  canEdit?: boolean;
  onLoadDraft: (draft: LeadDraftEntry) => void;
  onRateDraft: (draftId: string, thumb: "up" | "down" | null) => void;
}) {
  if (!drafts.length) {
    return (
      <p className="text-xs text-muted-foreground">
        No saved drafts for this lead yet. Generated drafts appear here automatically (drafts are never counted as contacts).
      </p>
    );
  }
  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
      {drafts.map((d) => {
        const outOfDate = isDraftOutOfDate(d.recordUpdatedAt, currentRecordUpdatedAt);
        return (
          <li
            key={d.id}
            className="grid gap-1.5 rounded-lg border border-border bg-background p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <History className="size-3 text-muted-foreground" aria-hidden />
                <span className="font-medium text-foreground">
                  {d.customActionName || d.tasks.join(", ")}
                </span>
                <Badge variant="outline" className="text-[10px]">
                  {languageLabel(d.language)}
                </Badge>
                {outOfDate && (
                  <Badge variant="outline" className="border-warning/50 bg-warning-container/60 text-[10px] text-foreground">
                    Out of date
                  </Badge>
                )}
                {(isDnc || d.isDnc) && (
                  <Badge variant="destructive" className="text-[10px]">
                    Sending disabled (DNC)
                  </Badge>
                )}
              </div>
              <span className="text-[10px] tabular-nums text-muted-foreground">
                {new Date(d.createdAt).toLocaleString()}
              </span>
            </div>
            <p className="line-clamp-3 whitespace-pre-wrap text-[11px] text-muted-foreground">
              {d.text}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-8 px-2.5 text-[10px]"
                onClick={() => onLoadDraft(d)}
              >
                Load draft
              </Button>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={d.thumb === "up" ? "secondary" : "ghost"}
                  aria-label="Thumbs up"
                  aria-pressed={d.thumb === "up"}
                  disabled={!canEdit}
                  className="min-h-8 min-w-8 p-0"
                  onClick={() => onRateDraft(d.id, d.thumb === "up" ? null : "up")}
                >
                  <ThumbsUp className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={d.thumb === "down" ? "secondary" : "ghost"}
                  aria-label="Thumbs down"
                  aria-pressed={d.thumb === "down"}
                  disabled={!canEdit}
                  className="min-h-8 min-w-8 p-0"
                  onClick={() => onRateDraft(d.id, d.thumb === "down" ? null : "down")}
                >
                  <ThumbsDown className="size-3.5" />
                </Button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
