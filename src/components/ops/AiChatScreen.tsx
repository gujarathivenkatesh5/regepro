// AI Chat: saved, private conversations with the business assistants. Every answer goes through the
// central AI router on the server; conversations are visible only to the person who started them.
import { useMemo, useRef, useState, useEffect } from "react";
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Copy, Download, Loader2, MessageSquarePlus, Pencil, Pin, PinOff, RefreshCw, Search, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { copyText } from "@/components/review/copy-text";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { has, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { regenerateChatReply, sendChatMessage } from "@/lib/studio.functions";
import { STUDIO_ASSISTANTS, type StudioAssistant } from "@/lib/studio-prompts";
import { chatToMarkdown, sortConversations, type ChatConversation, type ChatMessage } from "@/lib/ai-chat-rules";
import { languageLabel } from "@/lib/language-script";

const LANGS = ["English", "Hindi", "Telugu", "Tamil", "Kannada", "Marathi", "Bengali", "Gujarati", "Malayalam"];

function Markdown({ text }: { text: string }) {
  return <div className="chat-md max-w-none break-words text-sm text-foreground">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline">{children}</a>,
      pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
      table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
    }}>{text}</ReactMarkdown>
  </div>;
}

function CodeBlock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  return <div className="relative">
    <Button size="sm" variant="ghost" className="absolute right-1 top-1 min-h-7 px-2 text-xs" onClick={async () => { if (await copyText(ref.current?.innerText ?? "")) toast.success("Code copied"); else toast.error("Could not copy"); }}><Copy className="size-3" /> Copy</Button>
    <pre ref={ref} className="overflow-x-auto rounded-md bg-muted p-3 pr-16 text-xs">{children}</pre>
  </div>;
}

export function AiChatScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const send = useServerFn(sendChatMessage);
  const regen = useServerFn(regenerateChatReply);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [assistant, setAssistant] = useState<StudioAssistant>("business");
  const [language, setLanguage] = useState("English");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const bizRef = useRef(businessId);
  useEffect(() => {
    if (bizRef.current !== businessId) {
      bizRef.current = businessId;
      setActiveId(null);
      setSearch("");
      setShowArchived(false);
      setDraft("");
      setEditing(null);
      setRenaming(null);
    }
  }, [businessId]);

  const convKey = ["ai-chat-convs", businessId];
  const convs = useQuery({ queryKey: convKey, queryFn: async () => {
    const { data, error } = await db.from("ai_chat_conversations").select("id, title, assistant, language, pinned, archived, updated_at").eq("business_id", businessId).order("updated_at", { ascending: false }).limit(300);
    if (error) throw error; return (data ?? []) as ChatConversation[];
  } });
  const msgKey = ["ai-chat-msgs", businessId, activeId];
  const msgs = useQuery({ queryKey: msgKey, enabled: !!activeId, queryFn: async () => {
    if (!activeId) return [];
    const { data, error } = await db.from("ai_chat_messages").select("id, role, content, created_at").eq("conversation_id", activeId).order("created_at").limit(500);
    if (error) throw error; return (data ?? []) as ChatMessage[];
  } });
  const active = convs.data?.find((c) => c.id === activeId) ?? null;
  const list = useMemo(() => sortConversations(convs.data ?? [], { search, archived: showArchived }), [convs.data, search, showArchived]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs.data?.length, busy]);
  useEffect(() => { if (active) { setLanguage(active.language); setAssistant(active.assistant as StudioAssistant); } }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!has(perms, "ai.use")) return <p className="glass rounded-2xl p-6 text-sm text-muted-foreground">AI Chat needs the “Use the AI Studio assistants” permission.</p>;

  const refreshConvs = () => qc.invalidateQueries({ queryKey: convKey });
  async function submit(text: string) {
    const message = text.trim(); if (!message || busy) return;
    const reqBiz = businessId;
    const reqConv = activeId;
    setBusy(true);
    const pendingId = `pending-${Date.now()}`;
    if (reqConv) qc.setQueryData<ChatMessage[]>(["ai-chat-msgs", reqBiz, reqConv], (old) => [...(old ?? []), { id: pendingId, role: "user", content: message, created_at: new Date().toISOString() }]);
    setDraft("");
    try {
      const r = await send({ data: { businessId: reqBiz, ...(reqConv ? { conversationId: reqConv } : {}), assistant, language, message } });
      qc.setQueryData<ChatMessage[]>(["ai-chat-msgs", reqBiz, r.conversationId], (old) => [...(old ?? []).filter((m) => m.id !== pendingId), r.userMessage, ...(r.reply ? [r.reply] : [])]);
      if (r.error) toast.error(`${r.error} Your message is saved — press Regenerate to try again.`);
      if (!reqConv && bizRef.current === reqBiz) setActiveId(r.conversationId);
      void refreshConvs();
    } catch (e) {
      toast.error(errorMessage(e));
      if (reqConv) void qc.invalidateQueries({ queryKey: ["ai-chat-msgs", reqBiz, reqConv] }); else if (bizRef.current === reqBiz) setDraft(message);
      void refreshConvs();
    }
    if (bizRef.current === reqBiz) setBusy(false);
  }
  async function regenerate(edit?: { id: string; text: string }) {
    if (!activeId || busy) return;
    setBusy(true);
    try {
      const r = await regen({ data: { businessId, conversationId: activeId, language, ...(edit ? { editMessageId: edit.id, newText: edit.text } : {}) } });
      qc.setQueryData<ChatMessage[]>(msgKey, (old) => [...(old ?? []).filter((m) => !r.removed.includes(m.id)).map((m) => (m.id === r.editedId ? { ...m, content: r.editedText } : m)), r.reply]);
      setEditing(null);
    } catch (e) { toast.error(errorMessage(e)); void qc.invalidateQueries({ queryKey: msgKey }); }
    setBusy(false);
  }
  async function update(id: string, values: Partial<Pick<ChatConversation, "title" | "pinned" | "archived">>) {
    const { error } = await db.from("ai_chat_conversations").update(values).eq("id", id).eq("business_id", businessId);
    if (error) toast.error(errorMessage(error)); else void refreshConvs();
  }
  async function remove(id: string) {
    if (!confirm("Delete this conversation for good?")) return;
    const { error } = await db.from("ai_chat_conversations").delete().eq("id", id).eq("business_id", businessId);
    if (error) { toast.error(errorMessage(error)); return; }
    if (activeId === id) setActiveId(null);
    void refreshConvs();
  }
  function exportChat() {
    if (!active || !msgs.data) return;
    const blob = new Blob([chatToMarkdown(active.title, msgs.data)], { type: "text/markdown" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${active.title.replace(/[^\w\- ]+/g, "").slice(0, 40) || "conversation"}.md`; a.click(); URL.revokeObjectURL(a.href);
  }
  const lastAssistant = [...(msgs.data ?? [])].reverse().find((m) => m.role === "assistant");
  const lastMsg = msgs.data?.[msgs.data.length - 1];
  const unanswered = !!lastMsg && lastMsg.role === "user" && !lastMsg.id.startsWith("pending-") && !busy;

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <SectionCard title="Conversations" description="Only you can see your chats.">
        <Button variant="hero" className="mb-3 w-full" onClick={() => { setActiveId(null); setEditing(null); setDraft(""); }}><MessageSquarePlus /> New conversation</Button>
        <div className="relative mb-2"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search conversations" className="pl-8" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Button size="sm" variant="ghost" className="mb-2" onClick={() => setShowArchived((v) => !v)}>{showArchived ? <><ArchiveRestore /> Show active</> : <><Archive /> Show archived</>}</Button>
        {convs.isLoading ? <Loader2 className="animate-spin" /> : convs.error ? <p className="text-sm text-destructive">{errorMessage(convs.error)}</p> : list.length === 0 ? <p className="text-sm text-muted-foreground">{showArchived ? "No archived chats." : search ? "No matching chats." : "No chats yet."}</p> : (
          <ul className="grid max-h-[60vh] gap-1 overflow-y-auto">{list.map((c) => (
            <li key={c.id} className={`group rounded-md border px-2 py-1.5 text-sm ${c.id === activeId ? "border-primary bg-primary/10" : "border-transparent hover:bg-muted"}`}>
              {renaming?.id === c.id ? (
                <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const t = renaming.title.trim(); if (t) void update(c.id, { title: t.slice(0, 120) }); setRenaming(null); }}>
                  <Input autoFocus aria-label="Conversation name" className="h-8" maxLength={120} value={renaming.title} onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} />
                  <Button size="icon" type="submit" variant="ghost" aria-label="Save name" className="size-8"><Send className="size-3" /></Button>
                </form>
              ) : <>
                <button type="button" className="flex w-full min-w-0 items-center gap-1 text-left" onClick={() => { setActiveId(c.id); setEditing(null); }}>
                  {c.pinned && <Pin className="size-3 shrink-0 text-primary" />}<span className="truncate font-medium">{c.title}</span>
                </button>
                <div className="mt-1 flex flex-wrap gap-0.5">
                  <Button size="icon" variant="ghost" className="size-7" aria-label={c.pinned ? "Unpin" : "Pin"} onClick={() => update(c.id, { pinned: !c.pinned })}>{c.pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}</Button>
                  <Button size="icon" variant="ghost" className="size-7" aria-label="Rename" onClick={() => setRenaming({ id: c.id, title: c.title })}><Pencil className="size-3" /></Button>
                  <Button size="icon" variant="ghost" className="size-7" aria-label={c.archived ? "Restore" : "Archive"} onClick={() => update(c.id, { archived: !c.archived })}>{c.archived ? <ArchiveRestore className="size-3" /> : <Archive className="size-3" />}</Button>
                  <Button size="icon" variant="ghost" className="size-7 text-destructive" aria-label="Delete" onClick={() => remove(c.id)}><Trash2 className="size-3" /></Button>
                </div>
              </>}
            </li>))}</ul>
        )}
      </SectionCard>

      <SectionCard title={active?.title ?? "AI Chat"} description={active ? `${STUDIO_ASSISTANTS.find((s) => s.id === active.assistant)?.label ?? "Assistant"} · answers use only your business records and what you write.` : "Pick an assistant and ask anything about your business. Shares the AI Studio limit of 40 questions per person per hour and the plan's AI credits."}
        actions={active ? <Button size="sm" variant="glass" disabled={!msgs.data?.length} onClick={exportChat}><Download /> Export</Button> : undefined}>
        {!active && <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {STUDIO_ASSISTANTS.map((s) => <button key={s.id} type="button" onClick={() => setAssistant(s.id)} className={`rounded-xl border p-3 text-left text-sm ${assistant === s.id ? "border-primary bg-primary/10" : "border-border"}`}><p className="font-medium">{s.label}</p><p className="text-xs text-muted-foreground">{s.hint}</p></button>)}
        </div>}
        <div className="grid min-h-[200px] gap-3">
          {activeId && msgs.isLoading ? <Loader2 className="animate-spin" /> : msgs.error ? <p className="text-sm text-destructive">{errorMessage(msgs.error)}</p> : (msgs.data ?? []).map((m) => (
            <div key={m.id} className={`min-w-0 rounded-xl border p-3 ${m.role === "user" ? "ml-auto max-w-[90%] border-primary/40 bg-primary/5" : "mr-auto w-full border-border"}`}>
              {editing?.id === m.id ? (
                <div className="grid gap-2">
                  <Textarea aria-label="Edit message" rows={3} maxLength={4000} value={editing.text} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} />
                  <div className="flex gap-2"><Button size="sm" variant="hero" disabled={busy || !editing.text.trim()} onClick={() => regenerate(editing)}><Send /> Save & resend</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X /> Cancel</Button></div>
                </div>
              ) : m.role === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <Markdown text={m.content} />}
              {editing?.id !== m.id && !m.id.startsWith("pending-") && <div className="mt-2 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" className="min-h-7 px-2 text-xs" onClick={async () => { if (await copyText(m.content)) toast.success("Copied"); else toast.error("Could not copy"); }}><Copy className="size-3" /> Copy</Button>
                {m.role === "user" && <Button size="sm" variant="ghost" className="min-h-7 px-2 text-xs" disabled={busy} onClick={() => setEditing({ id: m.id, text: m.content })}><Pencil className="size-3" /> Edit</Button>}
                {m.role === "assistant" && m.id === lastAssistant?.id && <>
                  <Button size="sm" variant="ghost" className="min-h-7 px-2 text-xs" disabled={busy} onClick={() => regenerate()}><RefreshCw className="size-3" /> Regenerate</Button>
                  <Button size="sm" variant="ghost" className="min-h-7 px-2 text-xs" disabled={busy} onClick={() => submit("Please continue from where you stopped.")}>Continue</Button>
                </>}
              </div>}
            </div>
          ))}
          {unanswered && <div className="flex items-center gap-2 text-sm text-muted-foreground">No answer yet. <Button size="sm" variant="glass" onClick={() => regenerate()}><RefreshCw /> Regenerate</Button></div>}
          {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Writing an answer…</p>}
          <div ref={endRef} />
        </div>
        <form className="mt-4 grid gap-2" onSubmit={(e) => { e.preventDefault(); void submit(draft); }}>
          <Textarea aria-label="Your message" rows={3} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={STUDIO_ASSISTANTS.find((s) => s.id === assistant)?.hint}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(draft); } }} />
          <div className="flex flex-wrap items-center gap-2">
            <SimpleSelect id="chat-lang" value={language} onChange={setLanguage} className="w-full sm:w-56" options={LANGS.map((l) => ({ value: l, label: languageLabel(l) }))} />
            <Button type="submit" variant="hero" disabled={busy || !draft.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send</Button>
            <span className="text-xs text-muted-foreground">Enter to send · Shift+Enter for a new line</span>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}
