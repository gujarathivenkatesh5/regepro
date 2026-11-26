// Staff task and announcement helpers. The database enforces the same limits (staff_tasks_guard,
// update_my_task, mark_announcement). Pure helpers, covered by src/test/task-rules.test.ts.

export type TaskStatus = "todo" | "in_progress" | "done" | "approved" | "cancelled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type ChecklistItem = { text: string; done: boolean };

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "approved", label: "Approved" },
  { value: "cancelled", label: "Cancelled" },
];
export const TASK_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];
export const TASK_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "customer", label: "Customer" },
  { value: "sales", label: "Sales" },
  { value: "marketing", label: "Marketing" },
  { value: "service", label: "Service" },
  { value: "admin", label: "Admin" },
] as const;

export function statusLabel(s: string): string {
  return TASK_STATUSES.find((x) => x.value === s)?.label ?? s;
}

/** Statuses the assigned staff member may pick. Approval and cancelling stay with managers. */
export function staffStatusOptions(current: TaskStatus): TaskStatus[] {
  if (current === "approved" || current === "cancelled") return [];
  return ["todo", "in_progress", "done"];
}

/** Open (not finished) and past its due date, in the business's local date. */
export function isOverdue(t: { status: string; due_date: string | null }, today: string): boolean {
  return !!t.due_date && t.due_date < today && (t.status === "todo" || t.status === "in_progress");
}

/** Needs a manager: marked done on a task that requires approval. */
export function awaitingApproval(t: { status: string; needs_approval: boolean }): boolean {
  return t.needs_approval && t.status === "done";
}

/** Checklist from stored JSON; drops malformed items. */
export function parseChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is { text: unknown; done?: unknown } => !!x && typeof x === "object" && "text" in x)
    .map((x) => ({ text: String(x.text).slice(0, 200), done: x.done === true }))
    .filter((x) => x.text.trim().length > 0)
    .slice(0, 30);
}

/** Checklist lines typed one per line into a box. */
export function checklistFromText(text: string, previous: ChecklistItem[] = []): ChecklistItem[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 30).map((t) => ({
    text: t.slice(0, 200), done: previous.find((p) => p.text === t.slice(0, 200))?.done ?? false,
  }));
}

export function checklistProgress(items: ChecklistItem[]): { done: number; total: number; percent: number } {
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, percent: items.length ? Math.round((done / items.length) * 100) : 0 };
}

const PRI: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const ST: Record<string, number> = { in_progress: 0, todo: 1, done: 2, approved: 3, cancelled: 4 };
/** Open work first, then by priority, then earliest due date (no due date last). */
export function sortTasks<T extends { status: string; priority: string; due_date: string | null; created_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    (ST[a.status] ?? 9) - (ST[b.status] ?? 9)
    || (PRI[a.priority] ?? 9) - (PRI[b.priority] ?? 9)
    || (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31")
    || b.created_at.localeCompare(a.created_at));
}

/** Read / acknowledged counts for an announcement against the people it was meant for. */
export function readSummary(audience: number, reads: { acknowledged_at: string | null }[]) {
  return { audience, read: reads.length, acknowledged: reads.filter((r) => r.acknowledged_at).length, unread: Math.max(0, audience - reads.length) };
}
