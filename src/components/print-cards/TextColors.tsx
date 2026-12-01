import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type CardDesign, type CardElement, TEXT_ROLES, contrastRatio, designColours, hexToRgb, normaliseHex, rgbToHex, roleLabel, textContrastIssues, textRole,
} from "@/lib/print-card/model";

export const PRESET_COLOURS = ["#000000", "#111827", "#374151", "#6b7280", "#ffffff", "#b91c1c", "#ea580c", "#d4af37", "#15803d", "#0e7490", "#1d4ed8", "#7c3aed"];

/** Colour picker + HEX + RGB + preset/brand swatches + reset. Changes only the one colour it is given. */
export function ColorField({ id, label, value, onChange, defaultValue, brand = [] }: {
  id: string;
  label: string;
  value: string;
  onChange: (hex: string) => void;
  defaultValue?: string | undefined;
  brand?: string[];
}) {
  const hex = normaliseHex(value) ?? "#000000";
  const [draft, setDraft] = useState(hex);
  useEffect(() => setDraft(hex), [hex]);
  const [r, g, b] = hexToRgb(hex);
  const setRgb = (i: 0 | 1 | 2, v: string) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    const next: [number, number, number] = [r, g, b];
    next[i] = n;
    onChange(rgbToHex(...next));
  };
  const def = defaultValue ? normaliseHex(defaultValue) : null;
  return (
    <div className="grid gap-1.5" data-testid={`color-${id}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Label htmlFor={`${id}-hex`} className="min-w-0 truncate text-xs">{label}</Label>
        {def && def !== hex && (
          <Button size="sm" variant="ghost" className="h-6 shrink-0 px-2 text-xs" onClick={() => onChange(def)} aria-label={`Reset ${label} to default`}>
            <RotateCcw className="size-3" /> Reset
          </Button>
        )}
      </div>
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-2">
        <Input type="color" className="h-9 w-10 p-1" aria-label={`${label} colour picker`} value={hex} onChange={(e) => onChange(e.target.value)} />
        <Input
          id={`${id}-hex`}
          aria-label={`${label} HEX`}
          value={draft}
          maxLength={7}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = normaliseHex(e.target.value);
            if (n && e.target.value.replace("#", "").length === 6) onChange(n);
          }}
          onBlur={() => {
            const n = normaliseHex(draft);
            if (n) onChange(n);
            else setDraft(hex);
          }}
          className="font-mono text-xs"
        />
      </div>
      <div className="grid grid-cols-3 gap-1">
        {(["R", "G", "B"] as const).map((c, i) => (
          <Input key={c} type="number" min={0} max={255} aria-label={`${label} ${c}`} value={[r, g, b][i]} onChange={(e) => setRgb(i as 0 | 1 | 2, e.target.value)} className="h-8 text-xs" />
        ))}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={`${label} swatches`}>
        {[...new Set([...brand, ...PRESET_COLOURS])].slice(0, 20).map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={`Use ${c} for ${label}`}
            onClick={() => onChange(c)}
            className={`size-5 rounded border ${c === hex ? "ring-2 ring-primary ring-offset-1" : "border-border"}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}

type Item = { side: "front" | "back"; el: CardElement };

/** Every text element of the card with its own colour (and button background), plus readability warnings. */
export function TextColorsPanel({ design, doubleSided, w, h, onChange, extraSwatches = [] }: { design: CardDesign; doubleSided: boolean; w: number; h: number; onChange: (d: CardDesign) => void; extraSwatches?: string[] }) {
  const brand = useMemo(() => [...new Set([...extraSwatches, ...designColours(design)])], [design, extraSwatches]);
  const issues = useMemo(() => new Map(textContrastIssues(design, w, h, doubleSided).map((i) => [i.id, i])), [design, w, h, doubleSided]);
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const side of doubleSided ? (["front", "back"] as const) : (["front"] as const))
      for (const el of design[side].elements) if (el.type === "text" || el.type === "platform") out.push({ side, el });
    const order = (el: CardElement) => TEXT_ROLES.findIndex((r) => r.key === textRole(el));
    return out.sort((a, b) => order(a.el) - order(b.el) || (a.side === b.side ? 0 : a.side === "front" ? -1 : 1));
  }, [design, doubleSided]);

  function patch(side: "front" | "back", id: string, p: Partial<CardElement>) {
    onChange({ ...design, [side]: { ...design[side], elements: design[side].elements.map((e) => (e.id === id ? { ...e, ...p } : e)) } });
  }
  function resetAll() {
    const side = (k: "front" | "back") => ({ ...design[k], elements: design[k].elements.map((e) => ((e.type === "text" || e.type === "platform") && e.defaultColor ? { ...e, color: e.defaultColor } : e)) });
    onChange({ ...design, front: side("front"), back: side("back") });
  }

  if (!items.length) return <p className="text-sm text-muted-foreground">This card has no text yet. Add text from the Design tab.</p>;
  return (
    <div className="space-y-3" data-testid="text-colours">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="min-w-0 text-xs text-muted-foreground">Each text has its own colour. QR, card background, button and border colours are not changed here.</p>
        <Button size="sm" variant="glass" className="shrink-0" onClick={resetAll}><RotateCcw /> Reset all</Button>
      </div>
      {issues.size > 0 && (
        <p className="flex gap-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="size-4 shrink-0" /> {issues.size} text {issues.size === 1 ? "is" : "are"} hard to read on {issues.size === 1 ? "its" : "their"} background.</p>
      )}
      <ul className="space-y-3">
        {items.map(({ side, el }) => {
          const issue = issues.get(el.id);
          const role = roleLabel(textRole(el));
          return (
            <li key={el.id} className={`space-y-2 rounded-xl border p-3 ${issue ? "border-amber-500/60" : "border-border"}`}>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{role} <span className="font-normal text-muted-foreground">· {side === "front" ? "Front" : "Back"}</span></p>
                <p className="truncate text-xs text-muted-foreground">{el.type === "platform" ? el.name : el.text || el.name}</p>
              </div>
              <ColorField id={`${side}-${el.id}`} label={`${role} colour`} value={el.color || "#000000"} defaultValue={el.defaultColor} brand={brand} onChange={(c) => patch(side, el.id, { color: c })} />
              {el.type === "text" && el.bgColor !== undefined && (
                <ColorField id={`${side}-${el.id}-btn`} label="Button background" value={el.bgColor} brand={brand} onChange={(c) => patch(side, el.id, { bgColor: c })} />
              )}
              {issue && <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Contrast {issue.ratio}:1 — needs at least {issue.needed}:1 to be easy to read.</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Colour list for fixed-layout prints (staff QR cards, stock sheets): one colour per text on a known background. */
export function FixedTextColors<K extends string>({ idPrefix, texts, colors, resolve, onChange, background = "#ffffff", note }: {
  idPrefix: string;
  texts: readonly { key: K; label: string; fallback: string }[];
  colors: Partial<Record<K, string>>;
  resolve: (key: K) => string;
  onChange: (next: Partial<Record<K, string>>) => void;
  background?: string;
  note: string;
}) {
  const brand = useMemo(() => [...new Set(Object.values(colors).filter((c): c is string => typeof c === "string"))], [colors]);
  return (
    <div className="space-y-3" data-testid={`${idPrefix}-text-colours`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="min-w-0 text-xs text-muted-foreground">{note}</p>
        <Button size="sm" variant="glass" className="shrink-0" disabled={Object.keys(colors).length === 0} onClick={() => onChange({})}><RotateCcw /> Reset all</Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {texts.map((t) => {
          const value = resolve(t.key);
          const ratio = contrastRatio(value, background);
          return (
            <div key={t.key} className="space-y-1">
              <ColorField id={`${idPrefix}-${t.key}`} label={`${t.label} colour`} value={value} defaultValue={t.fallback} brand={brand} onChange={(c) => onChange({ ...colors, [t.key]: c })} />
              {ratio < 4.5 && <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Hard to read on the white card ({Math.round(ratio * 10) / 10}:1, aim for 4.5:1).</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
