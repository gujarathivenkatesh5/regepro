import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useSavedDraft } from "@/hooks/use-saved-draft";

it("preserves unsaved edits on query refresh and resets them for a different business", () => {
  const { result, rerender } = renderHook(({ scope, saved }) => useSavedDraft(scope, "", saved), { initialProps: { scope: "100001", saved: "original" } });
  act(() => result.current[1]("unsaved"));
  rerender({ scope: "100001", saved: "refreshed" });
  expect(result.current[0]).toBe("unsaved");
  rerender({ scope: "100002", saved: "other business" });
  expect(result.current[0]).toBe("other business");
});