// Pure helpers for AI Chat: ordering/filtering the conversation list and exporting a conversation.
export type ChatConversation = { id: string; title: string; assistant: string; language: string; pinned: boolean; archived: boolean; updated_at: string };
export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; created_at: string };

/** Active or archived chats only, matching the search, pinned first, then most recently updated. */
export function sortConversations(list: ChatConversation[], opts: { search: string; archived: boolean }): ChatConversation[] {
  const q = opts.search.trim().toLowerCase();
  return list
    .filter((c) => c.archived === opts.archived && (!q || c.title.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

export function chatToMarkdown(title: string, messages: ChatMessage[]): string {
  return [`# ${title}`, "", ...messages.flatMap((m) => [`## ${m.role === "user" ? "You" : "AI"} — ${new Date(m.created_at).toLocaleString("en-IN")}`, "", m.content, ""])].join("\n");
}
