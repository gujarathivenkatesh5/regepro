import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  BOOT_KEY, DEFAULT_APPEARANCE, STORAGE_KEY, appearanceAttrs, customColorVars, parseAppearance, resolveMode, safeThemeFontVar,
  type Appearance, type BusinessThemeChoice,
} from "@/lib/theme";

type Ctx = {
  /** The saved choice. */
  appearance: Appearance;
  /** "light" or "dark" actually on screen right now. */
  resolved: "light" | "dark";
  /** Save and apply (device + account when signed in). */
  save: (next: Appearance) => void;
  /** Show a choice on screen without saving it (settings preview). Pass null to go back to the saved one. */
  preview: (next: Appearance | null) => void;
  /** A business's customer page shows that business's theme while mounted; null goes back to the visitor's own. */
  setBusinessTheme: (theme: BusinessThemeChoice | null) => void;
};

const ThemeContext = createContext<Ctx | null>(null);
const MEDIA = "(prefers-color-scheme: dark)";
let appliedVarNames: string[] = [];

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia(MEDIA).matches;
}

/** Puts an appearance on <html>: light/dark class, data-* attributes, fonts, effects, and custom colours. */
function applyToDocument(a: Appearance, bt?: BusinessThemeChoice | null): "light" | "dark" {
  const root = document.documentElement;
  const mode = resolveMode(a.mode, systemDark());
  root.classList.toggle("dark", mode === "dark");
  root.classList.toggle("light", mode === "light");
  root.style.colorScheme = mode;
  for (const [k, v] of Object.entries(appearanceAttrs(a))) root.setAttribute(`data-${k}`, v);
  const SAFE_EFFECTS = new Set(["flat", "shadow", "elevated", "glass", "gradient", "minimal"]);
  if (bt?.effect && SAFE_EFFECTS.has(bt.effect)) {
    root.setAttribute("data-effect", bt.effect);
  } else {
    root.removeAttribute("data-effect");
  }
  const vars = { ...customColorVars(a.custom, a.sidebar, mode) };
  const sans = safeThemeFontVar(bt?.fontFamily);
  const display = safeThemeFontVar(bt?.headingFont);
  if (sans) vars["--font-sans"] = sans;
  if (display) vars["--font-display"] = display;
  for (const name of appliedVarNames) if (!(name in vars)) root.style.removeProperty(name);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  appliedVarNames = Object.keys(vars);
  // Keep standalone PWA status-bar / notch backdrop synced seamlessly with active surface colour.
  const computedBg =
    (typeof window !== "undefined" ? getComputedStyle(root).backgroundColor : "") ||
    (mode === "dark" ? "#12131B" : "#FBF8FF");
  root.style.backgroundColor = computedBg;
  const metaTheme =
    typeof document !== "undefined"
      ? document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      : null;
  if (metaTheme) {
    const customSurface = mode === "dark" ? a.custom?.card ?? a.custom?.background : a.custom?.card ?? a.custom?.background;
    const validHex = typeof customSurface === "string" && /^#[0-9a-f]{6}$/i.test(customSurface) ? customSurface : null;
    metaTheme.setAttribute("content", validHex ?? (mode === "dark" ? "#12131B" : "#FFFFFF"));
  }
  return mode;
}

function storeLocally(a: Appearance) {
  try {
    const varsLight = customColorVars(a.custom, a.sidebar, "light");
    const varsDark = customColorVars(a.custom, a.sidebar, "dark");
    const mode = resolveMode(a.mode, systemDark());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
    localStorage.setItem(
      BOOT_KEY,
      JSON.stringify({
        mode: a.mode,
        attrs: appearanceAttrs(a),
        vars: mode === "dark" ? varsDark : varsLight,
        varsLight,
        varsDark,
      }),
    );
  } catch {
    // Private browsing / storage full: the theme still applies for this visit.
  }
}

function readLocal(): Appearance {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<Appearance>(DEFAULT_APPEARANCE);
  const [previewing, setPreviewing] = useState<Appearance | null>(null);
  const [businessTheme, setBusinessTheme] = useState<BusinessThemeChoice | null>(null);
  const [resolved, setResolved] = useState<"light" | "dark">("dark");
  const [ready, setReady] = useState(false);
  const userIdRef = useRef<string | null>(null);

  // Device choice first (already painted by the head script), then the account's saved choice once signed in.
  useEffect(() => {
    setAppearance(readLocal());
    setReady(true);
    let cancelled = false;
    async function loadFor(userId: string | null) {
      userIdRef.current = userId;
      if (!userId) return;
      const { data, error } = await supabase.from("user_preferences").select("appearance").eq("user_id", userId).maybeSingle();
      if (cancelled || error || !data) return;
      const fromAccount = parseAppearance(data.appearance);
      storeLocally(fromAccount);
      setAppearance(fromAccount);
    }
    void supabase.auth
      .getSession()
      .then(({ data }) => loadFor(data.session?.user.id ?? null))
      .catch(() => undefined);
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") void loadFor(session?.user.id ?? null);
    });
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, []);

  const shown = useMemo(
    () =>
      previewing ??
      (businessTheme
        ? {
            ...DEFAULT_APPEARANCE,
            mode: businessTheme.mode,
            palette: (businessTheme.palette as Appearance["palette"]) || "default",
            custom: businessTheme.custom ?? {},
            radius: businessTheme.radius ?? DEFAULT_APPEARANCE.radius,
            sidebar: businessTheme.sidebar ?? DEFAULT_APPEARANCE.sidebar,
          }
        : appearance),
    [previewing, businessTheme, appearance],
  );
  useEffect(() => {
    // Until the device choice is read, keep what the head script already painted.
    if (!ready) return;
    const activeBiz = previewing ? null : businessTheme;
    setResolved(applyToDocument(shown, activeBiz));
    if (shown.mode !== "system") return;
    const mq = window.matchMedia(MEDIA);
    const onChange = () => setResolved(applyToDocument(shown, activeBiz));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [shown, previewing, businessTheme, ready]);

  const save = useCallback((next: Appearance) => {
    const clean = parseAppearance(next);
    setAppearance(clean);
    setPreviewing(null);
    storeLocally(clean);
    const userId = userIdRef.current;
    if (!userId) return;
    void supabase
      .from("user_preferences")
      .upsert({ user_id: userId, appearance: clean as unknown as NonNullable<Json>, updated_at: new Date().toISOString() })
      .then(({ error }) => {
        if (error) toast.error("Your theme is saved on this device, but couldn't be saved to your account.");
      });
  }, []);

  const value = useMemo<Ctx>(() => ({ appearance, resolved, save, preview: setPreviewing, setBusinessTheme }), [appearance, resolved, save]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Ctx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
