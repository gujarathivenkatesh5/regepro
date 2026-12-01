import { useSyncExternalStore } from "react";

/** A value shared by every screen in this browser tab until reload (not saved anywhere). */
export function createSessionStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const set = (next: T) => { value = next; listeners.forEach((l) => l()); };
  const get = () => value;
  return function useSessionStore(): [T, (next: T) => void] {
    return [useSyncExternalStore(subscribe, get, () => initial), set];
  };
}
