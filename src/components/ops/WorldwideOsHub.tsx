import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSignature,
  Globe2,
  Inbox,
  Loader2,
  MessageSquarePlus,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Repeat,
  Save,
  Send,
  Trash2,
  Zap,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SectionCard } from "@/components/manage/shared";
import { GlobalTaxCalculatorPanel } from "./GlobalTaxCalculatorPanel";
import { has, useBusinessCategoryMeta, type ModuleProps } from "./common";
import { errorMessage } from "@/lib/db";
import { invitationOrigin } from "@/lib/public-origin";
import { getBlueprintAssetHints } from "@/lib/universal-ops-rules";
import {
  formatGlobalMoney,
  getTaxPreset,
  GLOBAL_TAX_PRESETS,
  type TaxSystem,
} from "@/lib/global-tax-rules";
import {
  buildAccountingCsv,
  buildEmbedWidgets,
  buildTallyXml,
  CANNED_REPLIES,
  OMNI_CHANNELS,
  type BillingCadence,
  type OmniChannel,
} from "@/lib/worldwide-os-rules";
import {
  createInboxConversation,
  createPortalDocument,
  createRecurringPlan,
  deleteInboxConversation,
  deletePortalDocument,
  deleteRecurringPlan,
  getGlobalSettings,
  getInboxMessages,
  listAutomationPlaybooks,
  listInboxConversations,
  listPortalDocuments,
  listRecurringPlans,
  loadAccountingExportData,
  markPortalDocPaid,
  runRecurringCycle,
  saveGlobalSettings,
  sendInboxMessage,
  setInboxStatus,
  setRecurringStatus,
  toggleAutomationPlaybook,
  updateInboxConversation,
  updatePortalDocument,
  updateRecurringPlan,
  type ConversationRow,
  type PortalDocRow,
  type RecurringPlanRow,
} from "@/lib/worldwide-os.functions";

function downloadText(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Worldwide All-in-One Business OS Hub:
 * 1. Unified Omnichannel Inbox
 * 2. Client Portal, Proposals & Audit-Trailed E-Signatures
 * 3. Recurring Billing & Dunning
 * 4. Automation Playbooks & Embeddable Website Widgets
 * 5. Global Tax/Currency Settings & Accounting Exports (QuickBooks, Xero, Tally XML, CSV)
 */
export function WorldwideOsHub({
  businessId,
  perms,
  hideHeading = false,
}: ModuleProps & { hideHeading?: boolean | undefined }) {
  const canInbox =
    !perms || perms.all || has(perms, "crm.view", "crm.own", "crm.manage", "quotes.manage", "marketing.manage");
  const canInboxWrite =
    !perms || perms.all || has(perms, "crm.own", "crm.manage", "quotes.manage", "marketing.manage");
  const canPortal =
    !perms ||
    perms.all ||
    has(perms, "crm.view", "crm.own", "crm.manage", "quotes.manage", "finance.view", "finance.manage");
  const canPortalWrite =
    !perms || perms.all || has(perms, "crm.manage", "quotes.manage", "finance.manage");
  const canRecurring = !perms || perms.all || has(perms, "finance.view", "finance.manage");
  const canRecurringWrite = !perms || perms.all || has(perms, "finance.manage");
  const canAutomations =
    !perms ||
    perms.all ||
    has(perms, "marketing.manage", "integrations.manage", "workflows.manage", "crm.manage");
  const canAutomationsWrite =
    !perms || perms.all || has(perms, "marketing.manage", "integrations.manage", "workflows.manage");
  const canGlobal = !perms || perms.all || has(perms, "finance.view", "finance.manage");
  const canGlobalWrite = !perms || perms.all || has(perms, "finance.manage");

  const defaultTab = canInbox
    ? "inbox"
    : canPortal
      ? "portal"
      : canRecurring
        ? "recurring"
        : canAutomations
          ? "automations"
          : "global";

  return (
    <div className="space-y-4">
      {hideHeading ? (
        <p className="text-sm text-muted-foreground">
          Unified customer inbox, e-sign proposals &amp; contracts, recurring billing,
          automation playbooks, embeddable widgets, tax regimes, and accounting exports.
        </p>
      ) : (
        <div className="glass rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <Inbox className="size-5 text-primary" /> Inbox, portal &amp; billing
              </h2>
              <p className="text-sm text-muted-foreground">
                Unified customer inbox, e-sign proposals &amp; contracts, recurring billing,
                automation playbooks, embeddable widgets, tax regimes, and accounting exports.
              </p>
            </div>
          </div>
        </div>
      )}

      <Tabs defaultValue={defaultTab} className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="min-w-full sm:min-w-0">
            {canInbox && (
              <TabsTrigger value="inbox">
                <Inbox className="size-3.5" /> Unified Inbox
              </TabsTrigger>
            )}
            {canPortal && (
              <TabsTrigger value="portal">
                <FileSignature className="size-3.5" /> Client Portal &amp; E-Sign
              </TabsTrigger>
            )}
            {canRecurring && (
              <TabsTrigger value="recurring">
                <Repeat className="size-3.5" /> Recurring Billing
              </TabsTrigger>
            )}
            {canAutomations && (
              <TabsTrigger value="automations">
                <Zap className="size-3.5" /> Automations &amp; Widgets
              </TabsTrigger>
            )}
            {canGlobal && (
              <TabsTrigger value="global">
                <Globe2 className="size-3.5" /> Tax &amp; Accounting
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        {canInbox && (
          <TabsContent value="inbox">
            <InboxPanel businessId={businessId} canWrite={canInboxWrite} />
          </TabsContent>
        )}
        {canPortal && (
          <TabsContent value="portal">
            <PortalPanel businessId={businessId} canWrite={canPortalWrite} />
          </TabsContent>
        )}
        {canRecurring && (
          <TabsContent value="recurring">
            <RecurringPanel businessId={businessId} canWrite={canRecurringWrite} />
          </TabsContent>
        )}
        {canAutomations && (
          <TabsContent value="automations">
            <AutomationsAndWidgetsPanel businessId={businessId} canWrite={canAutomationsWrite} />
          </TabsContent>
        )}
        {canGlobal && (
          <TabsContent value="global">
            <GlobalTaxAndAccountingPanel businessId={businessId} canWrite={canGlobalWrite} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

// ---------- 1. Unified Omnichannel Inbox ----------
function InboxPanel({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listInboxConversations);
  const createFn = useServerFn(createInboxConversation);
  const msgFn = useServerFn(getInboxMessages);
  const sendFn = useServerFn(sendInboxMessage);
  const statusFn = useServerFn(setInboxStatus);
  const updateFn = useServerFn(updateInboxConversation);
  const deleteFn = useServerFn(deleteInboxConversation);

  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [direction, setDirection] = useState<"outbound" | "note">("outbound");
  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    customer_name: "",
    customer_contact: "",
    channel: "whatsapp" as OmniChannel,
    subject: "",
    body: "",
  });
  const [editTarget, setEditTarget] = useState<ConversationRow | null>(null);
  const [editForm, setEditForm] = useState({
    customer_name: "",
    customer_contact: "",
    subject: "",
    status: "open" as ConversationRow["status"],
  });
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ConversationRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const convsQ = useQuery({
    queryKey: ["omni-convs", businessId],
    queryFn: () => listFn({ data: { businessId } }),
  });

  const convs = (convsQ.data ?? []).filter(
    (c) => channelFilter === "all" || c.channel === channelFilter,
  );
  const active: ConversationRow | undefined = convs.find((c) => c.id === selectedId) ?? convs[0];

  const msgsQ = useQuery({
    queryKey: ["omni-msgs", businessId, active?.id],
    enabled: Boolean(active?.id),
    queryFn: () => msgFn({ data: { businessId, conversationId: active!.id } }),
  });

  async function submitNew(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await createFn({ data: { businessId, ...newForm } });
      setNewForm({
        customer_name: "",
        customer_contact: "",
        channel: "whatsapp",
        subject: "",
        body: "",
      });
      setNewOpen(false);
      setSelectedId(res.id);
      await qc.invalidateQueries({ queryKey: ["omni-convs", businessId] });
      toast.success("Conversation logged");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function sendReply() {
    if (!active || !reply.trim()) return;
    try {
      await sendFn({
        data: { businessId, conversationId: active.id, direction, body: reply.trim() },
      });
      setReply("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["omni-msgs", businessId, active.id] }),
        qc.invalidateQueries({ queryKey: ["omni-convs", businessId] }),
      ]);
      toast.success(
        "Internal note saved — external WhatsApp/SMS/Email sending isn't connected yet",
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function openEdit(conv: ConversationRow) {
    setEditTarget(conv);
    setEditForm({
      customer_name: conv.customer_name,
      customer_contact: conv.customer_contact,
      subject: conv.subject,
      status: conv.status,
    });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setEditBusy(true);
    try {
      await updateFn({
        data: {
          businessId,
          conversationId: editTarget.id,
          customer_name: editForm.customer_name,
          customer_contact: editForm.customer_contact,
          subject: editForm.subject,
          status: editForm.status,
        },
      });
      setEditTarget(null);
      await qc.invalidateQueries({ queryKey: ["omni-convs", businessId] });
      toast.success("Conversation updated");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      const deletedId = deleteTarget.id;
      await deleteFn({ data: { businessId, conversationId: deletedId } });
      setDeleteTarget(null);
      if (selectedId === deletedId) setSelectedId(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["omni-convs", businessId] }),
        qc.invalidateQueries({ queryKey: ["omni-msgs", businessId, deletedId] }),
      ]);
      toast.success("Conversation deleted");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <SectionCard
      title="Unified omnichannel inbox"
      description="Log internal WhatsApp, SMS, Email, Instagram, Facebook, Web Chat, and Review threads and notes. External WhatsApp/SMS/Email sending isn't connected yet."
      actions={
        canWrite ? (
          <Button type="button" size="sm" variant="hero" onClick={() => setNewOpen((v) => !v)}>
            <MessageSquarePlus /> New thread
          </Button>
        ) : undefined
      }
    >
      {canWrite && newOpen && (
        <form
          onSubmit={submitNew}
          className="mb-4 grid gap-2.5 rounded-xl border border-dashed border-border bg-surface-alt/40 p-3.5 sm:grid-cols-2"
        >
          <Input
            required
            placeholder="Customer name *"
            value={newForm.customer_name}
            onChange={(e) => setNewForm({ ...newForm, customer_name: e.target.value })}
          />
          <Input
            placeholder="Phone / email / handle"
            value={newForm.customer_contact}
            onChange={(e) => setNewForm({ ...newForm, customer_contact: e.target.value })}
          />
          <select
            aria-label="Channel"
            className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
            value={newForm.channel}
            onChange={(e) => setNewForm({ ...newForm, channel: e.target.value as OmniChannel })}
          >
            {OMNI_CHANNELS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <Input
            placeholder="Subject (optional)"
            value={newForm.subject}
            onChange={(e) => setNewForm({ ...newForm, subject: e.target.value })}
          />
          <Textarea
            required
            rows={2}
            className="sm:col-span-2"
            placeholder="First message *"
            value={newForm.body}
            onChange={(e) => setNewForm({ ...newForm, body: e.target.value })}
          />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="hero">
              Create thread
            </Button>
          </div>
        </form>
      )}

      <div className="mb-3 flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant={channelFilter === "all" ? "hero" : "outline"}
          onClick={() => setChannelFilter("all")}
        >
          All
        </Button>
        {OMNI_CHANNELS.map((c) => (
          <Button
            key={c.id}
            type="button"
            size="sm"
            variant={channelFilter === c.id ? "hero" : "outline"}
            onClick={() => setChannelFilter(c.id)}
          >
            {c.label}
          </Button>
        ))}
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[300px_1fr]">
        <div className="max-h-[420px] min-w-0 space-y-2 overflow-y-auto rounded-xl border border-border p-2">
          {convsQ.error ? (
            <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs">
              <span>{errorMessage(convsQ.error)}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void convsQ.refetch()}>
                Retry
              </Button>
            </div>
          ) : convsQ.isLoading ? (
            <Loader2 className="m-4 size-5 animate-spin text-primary" />
          ) : convs.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">
              No conversations yet. Click “New thread” to start.
            </p>
          ) : (
            convs.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full rounded-xl border p-2.5 text-left text-xs transition-colors ${
                  active?.id === c.id
                    ? "border-primary bg-primary/10"
                    : "border-transparent hover:bg-accent"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-semibold">{c.customer_name}</span>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {c.channel}
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-muted-foreground">{c.last_message_preview}</p>
                <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                  <span className="capitalize">{c.status}</span>
                  {c.unread_count > 0 && (
                    <Badge className="h-4 px-1.5 text-[10px]">{c.unread_count}</Badge>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border bg-surface-alt/30 p-3">
          {!active ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Select a conversation to reply or add an internal note.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{active.customer_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {active.channel.toUpperCase()}
                    {active.customer_contact ? ` · ${active.customer_contact}` : ""}
                    {active.subject ? ` · ${active.subject}` : ""}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(active)}
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void statusFn({
                          data: {
                            businessId,
                            conversationId: active.id,
                            status: active.status === "resolved" ? "open" : "resolved",
                          },
                        })
                          .then(() => qc.invalidateQueries({ queryKey: ["omni-convs", businessId] }))
                          .catch((e) => toast.error(errorMessage(e)))
                      }
                    >
                      <CheckCircle2 className="size-3.5" />{" "}
                      {active.status === "resolved" ? "Reopen" : "Resolve"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(active)}
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                )}
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto py-1">
                {msgsQ.error && (
                  <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs">
                    <span>{errorMessage(msgsQ.error)}</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => void msgsQ.refetch()}>
                      Retry
                    </Button>
                  </div>
                )}
                {(msgsQ.data ?? []).map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-2.5 text-sm ${
                      m.direction === "note"
                        ? "border border-warning/40 bg-warning/10"
                        : m.direction === "outbound"
                          ? "ml-6 bg-primary/15"
                          : "mr-6 border border-border bg-card"
                    }`}
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {m.direction === "note" ? "Internal note" : m.sender_name || m.direction} ·{" "}
                      {new Date(m.created_at).toLocaleString()}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>
              {canWrite && (
              <div className="grid gap-2 border-t border-border/60 pt-2">
                <div className="flex flex-wrap gap-1.5">
                  {CANNED_REPLIES.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => setReply(c.text)}
                      className="min-h-7 rounded-md border border-border px-2 py-1.5 text-[11px] text-muted-foreground hover:bg-accent"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Message type"
                    className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs sm:w-auto"
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as "outbound" | "note")}
                  >
                    <option value="outbound">Reply (internal log)</option>
                    <option value="note">Internal note</option>
                  </select>
                  <Input
                    className="min-w-[160px] flex-1"
                    placeholder="Type an internal note or logged reply…"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void sendReply()}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    disabled={!reply.trim()}
                    onClick={sendReply}
                  >
                    <Send /> Save
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Internal note saved — external WhatsApp/SMS/Email sending isn't connected yet.
                </p>
              </div>
              )}
            </>
          )}
        </div>
      </div>

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open && !editBusy) setEditTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Edit conversation</DialogTitle>
            <DialogDescription>
              Update contact details, subject, or workflow status for this thread.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="inbox-edit-name">Customer name</Label>
              <Input
                id="inbox-edit-name"
                required
                value={editForm.customer_name}
                onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inbox-edit-contact">Contact</Label>
              <Input
                id="inbox-edit-contact"
                placeholder="Phone / email / handle"
                value={editForm.customer_contact}
                onChange={(e) => setEditForm({ ...editForm, customer_contact: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inbox-edit-subject">Subject</Label>
              <Input
                id="inbox-edit-subject"
                placeholder="Subject (optional)"
                value={editForm.subject}
                onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inbox-edit-status">Status</Label>
              <select
                id="inbox-edit-status"
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
                value={editForm.status}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    status: e.target.value as ConversationRow["status"],
                  })
                }
              >
                <option value="open">Open</option>
                <option value="pending">Pending</option>
                <option value="resolved">Resolved</option>
                <option value="spam">Spam</option>
              </select>
            </div>
            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={editBusy}
                onClick={() => setEditTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="hero" disabled={editBusy}>
                {editBusy && <Loader2 className="animate-spin" />} Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteTarget(null);
        }}
        title={
          deleteTarget
            ? `Delete thread with ${deleteTarget.customer_name}?`
            : "Delete conversation?"
        }
        description="This permanently deletes this conversation thread and all of its messages."
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={() => confirmDelete()}
      />
    </SectionCard>
  );
}

// ---------- 2. Client Portal & E-Signatures ----------
function PortalPanel({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const catMeta = useBusinessCategoryMeta(businessId);
  const assetHints = getBlueprintAssetHints(catMeta.defaultBlueprintKeys);
  const listFn = useServerFn(listPortalDocuments);
  const createFn = useServerFn(createPortalDocument);
  const updateFn = useServerFn(updatePortalDocument);
  const deleteFn = useServerFn(deletePortalDocument);
  const paidFn = useServerFn(markPortalDocPaid);
  const [f, setF] = useState({
    doc_type: "proposal" as "proposal" | "contract" | "waiver" | "payment_link",
    title: "",
    customer_name: "",
    customer_email: "",
    amount: "",
    currency: "INR",
    body: "",
    expires_at: "",
  });
  const [editDoc, setEditDoc] = useState<PortalDocRow | null>(null);
  const [editForm, setEditForm] = useState({
    title: "",
    customer_name: "",
    customer_email: "",
    amount: "",
    currency: "INR",
    body: "",
    expires_at: "",
    status: "sent" as "draft" | "sent" | "expired" | "cancelled",
  });
  const [editBusy, setEditBusy] = useState(false);
  const [deleteDoc, setDeleteDoc] = useState<PortalDocRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const q = useQuery({
    queryKey: ["portal-docs", businessId],
    queryFn: () => listFn({ data: { businessId } }),
  });

  function openEdit(d: PortalDocRow) {
    if (d.status === "signed" || d.status === "paid") return;
    setEditDoc(d);
    setEditForm({
      title: d.title,
      customer_name: d.customer_name,
      customer_email: d.customer_email,
      amount: String(d.amount ?? 0),
      currency: d.currency || "INR",
      body: d.body,
      expires_at: d.expires_at ? d.expires_at.slice(0, 10) : "",
      status:
        d.status === "draft" ||
        d.status === "sent" ||
        d.status === "expired" ||
        d.status === "cancelled"
          ? d.status
          : "sent",
    });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editDoc) return;
    const parsedAmount = editForm.amount.trim() === "" ? 0 : Number(editForm.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      toast.error("Enter a valid non-negative amount.");
      return;
    }
    setEditBusy(true);
    try {
      await updateFn({
        data: {
          businessId,
          id: editDoc.id,
          title: editForm.title,
          customer_name: editForm.customer_name,
          customer_email: editForm.customer_email,
          amount: parsedAmount,
          currency: editForm.currency.trim().toUpperCase(),
          body: editForm.body,
          expires_at: editForm.expires_at || null,
          status: editForm.status,
        },
      });
      setEditDoc(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["portal-docs", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
      toast.success("Portal document updated");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteDoc) return;
    setDeleteBusy(true);
    try {
      await deleteFn({ data: { businessId, id: deleteDoc.id } });
      setDeleteDoc(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["portal-docs", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
      toast.success("Portal document deleted");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await createFn({
        data: {
          businessId,
          ...f,
          amount: Number(f.amount) || 0,
          expires_at: f.expires_at || null,
        },
      });
      const url = `${invitationOrigin()}/portal/${res.token}`;
      void navigator.clipboard?.writeText(url).catch(() => undefined);
      toast.success("Document created & share link copied!");
      setF({
        doc_type: "proposal",
        title: "",
        customer_name: "",
        customer_email: "",
        amount: "",
        currency: f.currency,
        body: "",
        expires_at: "",
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["portal-docs", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Create proposal, contract, waiver, or payment link"
        description="Generates a private /portal/<token> link where customers sign electronically (SHA-256 audit hash)."
      >
        <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-3">
          <div className="grid gap-1">
            <Label htmlFor="pd-create-type" className="text-[11px] font-medium text-muted-foreground">
              Document type
            </Label>
            <select
              id="pd-create-type"
              aria-label="Document type"
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              value={f.doc_type}
              onChange={(e) => setF({ ...f, doc_type: e.target.value as typeof f.doc_type })}
            >
              <option value="proposal">Proposal</option>
              <option value="contract">Contract / Agreement</option>
              <option value="waiver">Consent / Waiver</option>
              <option value="payment_link">Payment Request Link</option>
            </select>
          </div>
          <div className="grid gap-1 sm:col-span-2">
            <Label htmlFor="pd-create-title" className="text-[11px] font-medium text-muted-foreground">
              Document title *
            </Label>
            <Input
              id="pd-create-title"
              required
              placeholder={`Title (e.g. ${assetHints.docTitleExample}) *`}
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="pd-create-cust" className="text-[11px] font-medium text-muted-foreground">
              Customer name *
            </Label>
            <Input
              id="pd-create-cust"
              required
              placeholder="Customer name *"
              value={f.customer_name}
              onChange={(e) => setF({ ...f, customer_name: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="pd-create-email" className="text-[11px] font-medium text-muted-foreground">
              Customer email
            </Label>
            <Input
              id="pd-create-email"
              type="email"
              placeholder="Customer email"
              value={f.customer_email}
              onChange={(e) => setF({ ...f, customer_email: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
            <div className="grid gap-1">
              <Label htmlFor="pd-create-amt" className="text-[11px] font-medium text-muted-foreground">
                Amount
              </Label>
              <Input
                id="pd-create-amt"
                inputMode="decimal"
                placeholder="Amount"
                value={f.amount}
                onChange={(e) => setF({ ...f, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="pd-create-cur" className="text-[11px] font-medium text-muted-foreground">
                Currency
              </Label>
              <Input
                id="pd-create-cur"
                maxLength={3}
                className="uppercase"
                value={f.currency}
                onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })}
              />
            </div>
          </div>
          <div className="grid gap-1 sm:col-span-3">
            <Label htmlFor="pd-create-body" className="text-[11px] font-medium text-muted-foreground">
              Scope of work, terms or waiver text
            </Label>
            <Textarea
              id="pd-create-body"
              rows={3}
              placeholder="Scope of work, terms, deliverables, or waiver text…"
              value={f.body}
              onChange={(e) => setF({ ...f, body: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Label htmlFor="pd-exp" className="shrink-0 text-xs">
              Expires
            </Label>
            <Input
              id="pd-exp"
              type="date"
              className="max-w-xs"
              value={f.expires_at}
              onChange={(e) => setF({ ...f, expires_at: e.target.value })}
            />
          </div>
          <Button type="submit" variant="hero" disabled={!canWrite}>
            <FileSignature /> Create &amp; copy link
          </Button>
        </form>
      </SectionCard>

      <SectionCard title={`Sent documents (${q.data?.length ?? 0})`}>
        {q.error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(q.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        ) : (q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No portal documents yet.</p>
        ) : (
          <TooltipProvider delayDuration={200}>
            <div className="space-y-2">
              {q.data!.map((d) => {
                const link = `${invitationOrigin()}/portal/${d.token}`;
                return (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold">{d.title}</span>
                        <Badge variant="outline" className="shrink-0 text-[10px] capitalize">
                          {d.doc_type.replace("_", " ")}
                        </Badge>
                        <Badge
                          variant={
                            d.status === "signed" || d.status === "paid" ? "default" : "secondary"
                          }
                          className="shrink-0 text-[10px] capitalize"
                        >
                          {d.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {d.customer_name}
                        {d.amount > 0 ? ` · ${formatGlobalMoney(d.amount, d.currency)}` : ""}
                        {d.signer_name ? ` · Signed by ${d.signer_name}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard?.writeText(link);
                          toast.success("Portal link copied");
                        }}
                      >
                        <Copy className="size-3.5" /> Copy link
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <a href={link} target="_blank" rel="noreferrer">
                          <ExternalLink className="size-3.5" /> Open
                        </a>
                      </Button>
                      {canWrite && d.status !== "signed" && d.status !== "paid" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(d)}
                        >
                          <Pencil className="size-3.5" /> Edit
                        </Button>
                      )}
                      {canWrite && d.status !== "paid" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void paidFn({ data: { businessId, id: d.id } })
                              .then(() => {
                                toast.success("Marked paid");
                                return Promise.all([
                                  qc.invalidateQueries({ queryKey: ["portal-docs", businessId] }),
                                  qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
                                  qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
                                  qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
                                ]);
                              })
                              .catch((e) => toast.error(errorMessage(e)))
                          }
                        >
                          Mark paid
                        </Button>
                      )}
                      {canWrite && (d.status === "paid" ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              className="inline-flex"
                              tabIndex={0}
                              title="Paid portal documents are linked to invoices and cannot be deleted."
                            >
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled
                                className="text-muted-foreground"
                                aria-label="Paid portal documents cannot be deleted"
                              >
                                <Trash2 className="size-3.5" /> Delete
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            Paid portal documents are linked to invoices and cannot be deleted.
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteDoc(d)}
                        >
                          <Trash2 className="size-3.5" /> Delete
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </TooltipProvider>
        )}
      </SectionCard>

      <Dialog
        open={Boolean(editDoc)}
        onOpenChange={(open) => {
          if (!open && !editBusy) setEditDoc(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit portal document</DialogTitle>
            <DialogDescription>
              Update unsigned and unpaid document terms, expiry, or cancel the request.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="pd-edit-title">Title</Label>
              <Input
                id="pd-edit-title"
                required
                value={editForm.title}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-name">Customer name</Label>
              <Input
                id="pd-edit-name"
                required
                value={editForm.customer_name}
                onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-email">Customer email</Label>
              <Input
                id="pd-edit-email"
                type="email"
                value={editForm.customer_email}
                onChange={(e) => setEditForm({ ...editForm, customer_email: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-amount">Amount</Label>
              <Input
                id="pd-edit-amount"
                inputMode="decimal"
                value={editForm.amount}
                onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-currency">Currency (ISO 4217)</Label>
              <Input
                id="pd-edit-currency"
                maxLength={3}
                className="uppercase"
                required
                value={editForm.currency}
                onChange={(e) =>
                  setEditForm({ ...editForm, currency: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-expires">Expires</Label>
              <Input
                id="pd-edit-expires"
                type="date"
                value={editForm.expires_at}
                onChange={(e) => setEditForm({ ...editForm, expires_at: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pd-edit-status">Status</Label>
              <select
                id="pd-edit-status"
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
                value={editForm.status}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    status: e.target.value as "draft" | "sent" | "expired" | "cancelled",
                  })
                }
              >
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="pd-edit-body">Scope / terms / waiver text</Label>
              <Textarea
                id="pd-edit-body"
                rows={4}
                value={editForm.body}
                onChange={(e) => setEditForm({ ...editForm, body: e.target.value })}
              />
            </div>
            <DialogFooter className="gap-2 pt-2 sm:col-span-2">
              <Button
                type="button"
                variant="ghost"
                disabled={editBusy}
                onClick={() => setEditDoc(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="hero" disabled={editBusy}>
                {editBusy && <Loader2 className="animate-spin" />} Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(deleteDoc)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteDoc(null);
        }}
        title={deleteDoc ? `Delete "${deleteDoc.title}"?` : "Delete portal document?"}
        description="This permanently removes the portal document and invalidates its share link."
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={() => confirmDelete()}
      />
    </div>
  );
}

// ---------- 3. Recurring Billing ----------
function RecurringPanel({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listRecurringPlans);
  const createFn = useServerFn(createRecurringPlan);
  const updateFn = useServerFn(updateRecurringPlan);
  const deleteFn = useServerFn(deleteRecurringPlan);
  const runFn = useServerFn(runRecurringCycle);
  const statusFn = useServerFn(setRecurringStatus);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({
    customer_name: "",
    customer_email: "",
    title: "",
    amount: "",
    currency: "INR",
    tax_rate: "0",
    cadence: "monthly" as BillingCadence,
    next_bill_date: today,
    dunning_days: "3",
  });
  const [editPlan, setEditPlan] = useState<RecurringPlanRow | null>(null);
  const [editForm, setEditForm] = useState({
    title: "",
    customer_name: "",
    customer_email: "",
    amount: "",
    currency: "INR",
    tax_rate: "0",
    cadence: "monthly" as BillingCadence,
    next_bill_date: today,
    dunning_days: "3",
  });
  const [editBusy, setEditBusy] = useState(false);
  const [deletePlan, setDeletePlan] = useState<RecurringPlanRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const q = useQuery({
    queryKey: ["recurring-plans", businessId],
    queryFn: () => listFn({ data: { businessId } }),
  });

  function openEdit(p: RecurringPlanRow) {
    setEditPlan(p);
    setEditForm({
      title: p.title,
      customer_name: p.customer_name,
      customer_email: p.customer_email,
      amount: String(p.amount),
      currency: p.currency || "INR",
      tax_rate: String(p.tax_rate ?? 0),
      cadence: p.cadence,
      next_bill_date: p.next_bill_date,
      dunning_days: String(p.dunning_days ?? 3),
    });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editPlan) return;
    const amount = Number(editForm.amount);
    const taxRate = editForm.tax_rate.trim() === "" ? 0 : Number(editForm.tax_rate);
    const dunningDays =
      editForm.dunning_days.trim() === "" ? 0 : Number(editForm.dunning_days);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Amount must be greater than zero.");
      return;
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      toast.error("Tax rate must be between 0 and 100.");
      return;
    }
    if (!Number.isInteger(dunningDays) || dunningDays < 0 || dunningDays > 60) {
      toast.error("Dunning days must be a whole number from 0 to 60.");
      return;
    }
    setEditBusy(true);
    try {
      await updateFn({
        data: {
          businessId,
          id: editPlan.id,
          title: editForm.title,
          customer_name: editForm.customer_name,
          customer_email: editForm.customer_email,
          amount,
          currency: editForm.currency.trim().toUpperCase(),
          tax_rate: taxRate,
          cadence: editForm.cadence,
          next_bill_date: editForm.next_bill_date,
          dunning_days: dunningDays,
        },
      });
      setEditPlan(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["recurring-plans", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
      toast.success("Recurring billing plan updated");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deletePlan) return;
    setDeleteBusy(true);
    try {
      await deleteFn({ data: { businessId, id: deletePlan.id } });
      setDeletePlan(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["recurring-plans", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
      toast.success("Recurring billing plan deleted");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await createFn({
        data: {
          businessId,
          ...f,
          amount: Number(f.amount),
          tax_rate: Number(f.tax_rate) || 0,
          dunning_days: Number(f.dunning_days) || 3,
        },
      });
      setF({ ...f, customer_name: "", customer_email: "", title: "", amount: "" });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["recurring-plans", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
      toast.success("Recurring billing plan created");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Add recurring retainer / AMC / membership"
        description="Schedule repeating invoices with multi-currency amounts, tax rates, and overdue dunning windows."
      >
        {q.error && (
          <div role="alert" className="alert-clear-error border mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
            <span>{errorMessage(q.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        )}
        <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-cust" className="text-[11px] font-medium text-muted-foreground">
              Customer name *
            </Label>
            <Input
              id="rec-plan-cust"
              required
              placeholder="Customer name *"
              value={f.customer_name}
              onChange={(e) => setF({ ...f, customer_name: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-title" className="text-[11px] font-medium text-muted-foreground">
              Plan / retainer title *
            </Label>
            <Input
              id="rec-plan-title"
              required
              placeholder="Plan title *"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-amt" className="text-[11px] font-medium text-muted-foreground">
              Billing amount *
            </Label>
            <Input
              id="rec-plan-amt"
              required
              inputMode="decimal"
              placeholder="Amount *"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-cad" className="text-[11px] font-medium text-muted-foreground">
              Billing cadence
            </Label>
            <select
              id="rec-plan-cad"
              aria-label="Billing cadence"
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              value={f.cadence}
              onChange={(e) => setF({ ...f, cadence: e.target.value as BillingCadence })}
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-cur" className="text-[11px] font-medium text-muted-foreground">
              Currency
            </Label>
            <Input
              id="rec-plan-cur"
              maxLength={3}
              className="uppercase"
              placeholder="Currency"
              value={f.currency}
              onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-tax" className="text-[11px] font-medium text-muted-foreground">
              Tax %
            </Label>
            <Input
              id="rec-plan-tax"
              inputMode="decimal"
              placeholder="Tax %"
              value={f.tax_rate}
              onChange={(e) => setF({ ...f, tax_rate: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-plan-next" className="text-[11px] font-medium text-muted-foreground">
              Next billing date
            </Label>
            <Input
              id="rec-plan-next"
              type="date"
              value={f.next_bill_date}
              onChange={(e) => setF({ ...f, next_bill_date: e.target.value })}
            />
          </div>
          <Button type="submit" variant="hero" disabled={!canWrite}>
            <Repeat /> Create plan
          </Button>
        </form>
      </SectionCard>

      <SectionCard title={`Active & paused plans (${q.data?.length ?? 0})`}>
        {q.error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(q.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        ) : (q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No recurring billing plans yet.</p>
        ) : (
          <div className="space-y-2">
            {q.data!.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {p.title}{" "}
                    <Badge
                      variant={p.status === "active" ? "default" : "outline"}
                      className="ml-1 text-[10px] capitalize"
                    >
                      {p.status}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {p.customer_name} · {formatGlobalMoney(p.amount, p.currency)} / {p.cadence} ·
                    Next: {p.next_bill_date} · {p.cycles_completed} cycle(s) billed
                  </p>
                </div>
                {canWrite && (
                <div className="flex flex-wrap gap-1.5">
                  {p.status === "active" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      onClick={() =>
                        void runFn({ data: { businessId, id: p.id } })
                          .then((res) => {
                            toast.success(
                              `Cycle #${res.cycles} recorded · Next bill ${res.nextDate}`,
                            );
                            return Promise.all([
                              qc.invalidateQueries({ queryKey: ["recurring-plans", businessId] }),
                              qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
                              qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
                              qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
                            ]);
                          })
                          .catch((e) => toast.error(errorMessage(e)))
                      }
                    >
                      <RefreshCw className="size-3.5" /> Record cycle
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void statusFn({
                        data: {
                          businessId,
                          id: p.id,
                          status: p.status === "active" ? "paused" : "active",
                        },
                      })
                        .then(() =>
                          Promise.all([
                            qc.invalidateQueries({ queryKey: ["recurring-plans", businessId] }),
                            qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
                            qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
                            qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
                          ]),
                        )
                        .catch((e) => toast.error(errorMessage(e)))
                    }
                  >
                    {p.status === "active" ? (
                      <>
                        <Pause className="size-3.5" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="size-3.5" /> Resume
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(p)}
                  >
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setDeletePlan(p)}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <Dialog
        open={Boolean(editPlan)}
        onOpenChange={(open) => {
          if (!open && !editBusy) setEditPlan(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit recurring billing plan</DialogTitle>
            <DialogDescription>
              Update schedule, pricing, tax rate, and dunning window for future cycles.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="rec-edit-title">Plan title</Label>
              <Input
                id="rec-edit-title"
                required
                value={editForm.title}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-customer">Customer name</Label>
              <Input
                id="rec-edit-customer"
                required
                value={editForm.customer_name}
                onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-email">Customer email</Label>
              <Input
                id="rec-edit-email"
                type="email"
                value={editForm.customer_email}
                onChange={(e) => setEditForm({ ...editForm, customer_email: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-amount">Amount</Label>
              <Input
                id="rec-edit-amount"
                required
                inputMode="decimal"
                value={editForm.amount}
                onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-currency">Currency (ISO 4217)</Label>
              <Input
                id="rec-edit-currency"
                maxLength={3}
                className="uppercase"
                required
                value={editForm.currency}
                onChange={(e) =>
                  setEditForm({ ...editForm, currency: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-tax">Tax %</Label>
              <Input
                id="rec-edit-tax"
                inputMode="decimal"
                value={editForm.tax_rate}
                onChange={(e) => setEditForm({ ...editForm, tax_rate: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-cadence">Cadence</Label>
              <select
                id="rec-edit-cadence"
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
                value={editForm.cadence}
                onChange={(e) =>
                  setEditForm({ ...editForm, cadence: e.target.value as BillingCadence })
                }
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-next-date">Next bill date</Label>
              <Input
                id="rec-edit-next-date"
                type="date"
                required
                value={editForm.next_bill_date}
                onChange={(e) => setEditForm({ ...editForm, next_bill_date: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rec-edit-dunning">Dunning days</Label>
              <Input
                id="rec-edit-dunning"
                inputMode="numeric"
                value={editForm.dunning_days}
                onChange={(e) => setEditForm({ ...editForm, dunning_days: e.target.value })}
              />
            </div>
            <DialogFooter className="gap-2 pt-2 sm:col-span-2">
              <Button
                type="button"
                variant="ghost"
                disabled={editBusy}
                onClick={() => setEditPlan(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="hero" disabled={editBusy}>
                {editBusy && <Loader2 className="animate-spin" />} Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(deletePlan)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeletePlan(null);
        }}
        title={deletePlan ? `Delete "${deletePlan.title}"?` : "Delete recurring plan?"}
        description="Deleting this recurring plan stops future scheduled cycles while preserving any previously issued invoices."
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={() => confirmDelete()}
      />
    </div>
  );
}

// ---------- 4. Automations & Embeddable Widgets ----------
function AutomationsAndWidgetsPanel({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listAutomationPlaybooks);
  const toggleFn = useServerFn(toggleAutomationPlaybook);
  const widgets = buildEmbedWidgets(invitationOrigin(), businessId);

  const q = useQuery({
    queryKey: ["auto-playbooks", businessId],
    queryFn: () => listFn({ data: { businessId } }),
  });

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Worldwide automation playbooks"
        description="Save your playbook toggle preferences for missed calls, reviews, no-shows, win-backs, overdue invoices, and birthdays. Automated execution isn't connected yet."
      >
        {q.error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(q.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        ) : q.isLoading ? (
          <Loader2 className="size-5 animate-spin text-primary" />
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(q.data ?? []).map((pb) => (
              <div
                key={pb.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{pb.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Trigger: <span className="font-mono">{pb.trigger_event}</span> ·{" "}
                      {pb.channel.toUpperCase()} · Delay: {pb.delay_minutes}m
                    </p>
                  </div>
                  <Switch
                    checked={pb.enabled}
                    disabled={!canWrite}
                    onCheckedChange={(v) =>
                      void toggleFn({ data: { businessId, id: pb.id, enabled: v } })
                        .then(() => {
                          toast.success(
                            `${pb.title}: Saved preference — automated execution isn't connected yet`,
                          );
                          return qc.invalidateQueries({ queryKey: ["auto-playbooks", businessId] });
                        })
                        .catch((e) => toast.error(errorMessage(e)))
                    }
                  />
                </div>
                <p className="rounded-lg border border-border/60 bg-card p-2 text-xs text-muted-foreground">
                  {pb.template_body}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Saved preference — automated execution isn't connected yet.
                </p>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Embeddable website widgets"
        description="Copy and paste onto WordPress, Shopify, Webflow, Wix, or any custom website."
      >
        <div className="grid gap-3">
          {widgets.map((w) => (
            <div
              key={w.id}
              className="grid min-w-0 gap-2 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Code2 className="size-4 text-primary" /> {w.title}
                  </p>
                  <p className="text-xs text-muted-foreground">{w.description}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(w.snippet);
                    toast.success(`${w.title} code copied!`);
                  }}
                >
                  <Copy className="size-3.5" /> Copy embed code
                </Button>
              </div>
              <pre className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-border bg-card p-2 font-mono text-[11px] text-muted-foreground">
                {w.snippet}
              </pre>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

// ---------- 5. Global Tax Settings & Accounting Exports ----------
function GlobalTaxAndAccountingPanel({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const getFn = useServerFn(getGlobalSettings);
  const saveFn = useServerFn(saveGlobalSettings);
  const exportFn = useServerFn(loadAccountingExportData);
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ["global-settings", businessId],
    queryFn: () => getFn({ data: { businessId } }),
  });

  const [draft, setDraft] = useState<{
    country_iso: string;
    currency: string;
    tax_system: TaxSystem;
    tax_label: string;
    tax_rate: string;
    tax_inclusive: boolean;
    tax_id_label: string;
    tax_id_value: string;
    invoice_title: string;
    rtl_enabled: boolean;
  } | null>(null);

  const cur = draft ?? {
    country_iso: q.data?.country_iso ?? "IN",
    currency: q.data?.currency ?? "INR",
    tax_system: q.data?.tax_system ?? "gst",
    tax_label: q.data?.tax_label ?? "GST",
    tax_rate: String(q.data?.tax_rate ?? 18),
    tax_inclusive: q.data?.tax_inclusive ?? true,
    tax_id_label: q.data?.tax_id_label ?? "GSTIN",
    tax_id_value: q.data?.tax_id_value ?? "",
    invoice_title: q.data?.invoice_title ?? "Tax Invoice",
    rtl_enabled: q.data?.rtl_enabled ?? false,
  };

  async function save() {
    setBusy(true);
    try {
      await saveFn({
        data: {
          businessId,
          country_iso: cur.country_iso,
          currency: cur.currency.toUpperCase(),
          tax_system: cur.tax_system,
          tax_label: cur.tax_label,
          tax_rate: Number(cur.tax_rate) || 0,
          tax_inclusive: cur.tax_inclusive,
          tax_id_label: cur.tax_id_label,
          tax_id_value: cur.tax_id_value,
          invoice_title: cur.invoice_title,
          default_language: "en",
          rtl_enabled: cur.rtl_enabled,
        },
      });
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["global-settings", businessId] });
      toast.success("Global tax & currency settings saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function runExport(kind: "generic" | "quickbooks" | "xero" | "tally") {
    try {
      const payload = await exportFn({ data: { businessId } });
      if (kind === "tally") {
        downloadText(
          `tally-vouchers-${businessId}.xml`,
          buildTallyXml(payload.businessName, payload.invoices),
          "application/xml",
        );
      } else {
        downloadText(
          `${kind}-journal-${businessId}.csv`,
          buildAccountingCsv(kind, payload.invoices, payload.expenses),
          "text/csv",
        );
      }
      toast.success(
        `Exported ${payload.invoices.length} invoice(s) & ${payload.expenses.length} expense(s) for ${kind.toUpperCase()}`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Saved business tax & currency profile"
        description="Persisted per business for invoices, quotes, recurring billing, and international exports."
      >
        {q.error && (
          <div role="alert" className="alert-clear-error mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(q.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="gs-country">Country preset</Label>
            <select
              id="gs-country"
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              value={cur.country_iso}
              onChange={(e) => {
                const p = getTaxPreset(e.target.value);
                setDraft({
                  country_iso: p.countryIso,
                  currency: p.currency,
                  tax_system: p.taxSystem,
                  tax_label: p.taxLabel,
                  tax_rate: String(p.standardRate),
                  tax_inclusive: p.defaultInclusive,
                  tax_id_label: p.taxIdLabel,
                  tax_id_value: cur.tax_id_value,
                  invoice_title: p.invoiceTitle,
                  rtl_enabled: Boolean(p.rtl),
                });
              }}
            >
              {GLOBAL_TAX_PRESETS.map((p) => (
                <option key={p.countryIso} value={p.countryIso}>
                  {p.countryName} ({p.currency})
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gs-cur">Currency (ISO 4217)</Label>
            <Input
              id="gs-cur"
              maxLength={3}
              className="uppercase"
              value={cur.currency}
              onChange={(e) => setDraft({ ...cur, currency: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gs-rate">{cur.tax_label} rate (%)</Label>
            <Input
              id="gs-rate"
              inputMode="decimal"
              value={cur.tax_rate}
              onChange={(e) => setDraft({ ...cur, tax_rate: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gs-id">{cur.tax_id_label}</Label>
            <Input
              id="gs-id"
              placeholder={`Enter ${cur.tax_id_label}`}
              value={cur.tax_id_value}
              onChange={(e) => setDraft({ ...cur, tax_id_value: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gs-inv">Invoice title</Label>
            <Input
              id="gs-inv"
              value={cur.invoice_title}
              onChange={(e) => setDraft({ ...cur, invoice_title: e.target.value })}
            />
          </div>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
            <span>RTL invoice layout</span>
            <Switch
              checked={cur.rtl_enabled}
              onCheckedChange={(v) => setDraft({ ...cur, rtl_enabled: v })}
            />
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <Button type="button" size="sm" variant="hero" disabled={busy || !canWrite} onClick={save}>
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Save global profile
          </Button>
        </div>
      </SectionCard>

      <SectionCard
        title="Double-entry accounting exports"
        description="One-click live exports generated from your issued invoices and recorded expenses."
      >
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void runExport("quickbooks")}>
            <Download className="size-4" /> QuickBooks CSV
          </Button>
          <Button type="button" variant="outline" onClick={() => void runExport("xero")}>
            <Download className="size-4" /> Xero CSV
          </Button>
          <Button type="button" variant="outline" onClick={() => void runExport("generic")}>
            <Download className="size-4" /> Double-Entry Journal CSV
          </Button>
          <Button type="button" variant="outline" onClick={() => void runExport("tally")}>
            <Download className="size-4" /> Tally XML
          </Button>
        </div>
      </SectionCard>

      <GlobalTaxCalculatorPanel defaultCurrency={cur.currency} />
    </div>
  );
}
