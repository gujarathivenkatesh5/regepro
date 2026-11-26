import { useEffect, useRef, useState, type SetStateAction } from "react";

/** Query refreshes may initialize a form, but never replace an unsaved edit. */
export function useSavedDraft<T>(scope: string, fallback: T, saved: T | undefined) {
  const [value, update] = useState(fallback);
  const dirty = useRef(false);
  const previousScope = useRef(scope);
  useEffect(() => {
    if (previousScope.current !== scope) { dirty.current = false; previousScope.current = scope; }
    if (!dirty.current) update(saved ?? fallback);
  }, [scope, saved, fallback]);
  const setValue = (next: SetStateAction<T>) => { dirty.current = true; update(next); };
  const markSaved = (next: T) => { dirty.current = false; update(next); };
  return [value, setValue, markSaved] as const;
}