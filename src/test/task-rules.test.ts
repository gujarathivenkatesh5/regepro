import { describe, expect, it } from "vitest";
import { awaitingApproval, checklistFromText, checklistProgress, isOverdue, parseChecklist, readSummary, sortTasks, staffStatusOptions } from "@/lib/task-rules";

describe("staff tasks", () => {
  it("staff can only move a task between to do, in progress and done", () => {
    expect(staffStatusOptions("todo")).toEqual(["todo", "in_progress", "done"]);
    expect(staffStatusOptions("approved")).toEqual([]);
    expect(staffStatusOptions("cancelled")).toEqual([]);
  });
  it("overdue only when still open and past the due date", () => {
    expect(isOverdue({ status: "todo", due_date: "2026-11-22" }, "2026-11-23")).toBe(true);
    expect(isOverdue({ status: "done", due_date: "2026-11-22" }, "2026-11-23")).toBe(false);
    expect(isOverdue({ status: "todo", due_date: "2026-11-23" }, "2026-11-23")).toBe(false);
    expect(isOverdue({ status: "todo", due_date: null }, "2026-11-23")).toBe(false);
  });
  it("done tasks that need approval wait for a manager", () => {
    expect(awaitingApproval({ status: "done", needs_approval: true })).toBe(true);
    expect(awaitingApproval({ status: "done", needs_approval: false })).toBe(false);
  });
  it("checklist parsing, editing keeps ticks, progress", () => {
    expect(parseChecklist([{ text: "Clean", done: true }, { bad: 1 }, { text: " " }])).toEqual([{ text: "Clean", done: true }]);
    const prev = [{ text: "Clean", done: true }];
    expect(checklistFromText("Clean\n\nRestock", prev)).toEqual([{ text: "Clean", done: true }, { text: "Restock", done: false }]);
    expect(checklistProgress([{ text: "a", done: true }, { text: "b", done: false }])).toEqual({ done: 1, total: 2, percent: 50 });
  });
  it("sorts open urgent work first", () => {
    const t = (status: string, priority: string, due_date: string | null) => ({ status, priority, due_date, created_at: "2026-11-01" });
    const r = sortTasks([t("done", "urgent", null), t("todo", "low", "2026-11-01"), t("todo", "urgent", "2026-12-01"), t("in_progress", "normal", null)]);
    expect(r.map((x) => `${x.status}/${x.priority}`)).toEqual(["in_progress/normal", "todo/urgent", "todo/low", "done/urgent"]);
  });
  it("announcement read summary", () => {
    expect(readSummary(5, [{ acknowledged_at: "x" }, { acknowledged_at: null }])).toEqual({ audience: 5, read: 2, acknowledged: 1, unread: 3 });
  });
});
