import type { CSSProperties, ReactNode } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { copyText } from "@/components/review/copy-text";
import { luminance, readableTextOn } from "@/lib/theme";

const HEX = /^#[0-9a-f]{6}$/i;

/** Plain card surface used by every customer card page. */
export const CARD = "rounded-2xl border border-border bg-card p-4";

/** The business's own card colour as the accent; a colour that would vanish on the card surface falls back to the app accent. */
export function cardAccent(
  color: string | null | undefined,
): { frame: CSSProperties; fill: CSSProperties; tint: CSSProperties; bar: CSSProperties } | null {
  if (!color || !HEX.test(color)) return null;
  const lum = luminance(color);
  if (lum < 0.04 || lum > 0.85) return null;
  return {
    frame: { borderColor: `color-mix(in oklab, ${color} 55%, transparent)` },
    fill: { backgroundColor: color, color: readableTextOn(color) },
    tint: { backgroundColor: `color-mix(in oklab, ${color} 22%, transparent)` },
    bar: { backgroundColor: color },
  };
}

/** The card itself: logo, title, subtitle, an optional pill, then the card's own content (stamps, balance, offer). */
export function CardFace({
  title,
  subtitle,
  eyebrow,
  pill,
  aside,
  color,
  logoUrl,
  label = "Your card",
  children,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  pill?: string;
  aside?: ReactNode;
  color?: string | null;
  logoUrl?: string | null;
  label?: string;
  children?: ReactNode;
}) {
  const accent = cardAccent(color);
  return (
    <section
      aria-label={label}
      className="grid gap-4 rounded-2xl border border-primary/35 bg-card p-5 shadow-[var(--shadow-card)]"
      style={accent?.frame}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl && (
            <img
              src={logoUrl}
              alt=""
              className="size-11 shrink-0 rounded-xl border border-border bg-surface-alt object-contain p-1"
            />
          )}
          <div className="min-w-0">
            {eyebrow && (
              <p className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground">
                {eyebrow}
              </p>
            )}
            <h2 className="truncate text-base font-semibold">{title}</h2>
            {subtitle && (
              <p className="truncate text-[13px] leading-[18px] text-muted-foreground tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {pill ? (
          <span
            className="shrink-0 rounded-full bg-primary/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-foreground tabular-nums"
            style={accent?.tint}
          >
            {pill}
          </span>
        ) : (
          aside
        )}
      </div>
      {children}
    </section>
  );
}

/** The big figure on a balance, pack or voucher card. */
export function CardFigure({
  value,
  unit,
  note,
}: {
  value: ReactNode;
  unit?: string;
  note?: string;
}) {
  return (
    <div>
      <p className="text-3xl font-bold tracking-tight tabular-nums">
        {value}
        {unit && <span className="text-base font-normal text-muted-foreground"> {unit}</span>}
      </p>
      {note && <p className="mt-1 text-[13px] leading-[18px] text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Counter QR code with the card code and a copy button. */
export function CounterCode({
  heading,
  qr,
  alt,
  code,
  note,
  size = "size-48",
  children,
}: {
  heading: string;
  qr: string;
  alt: string;
  code: string;
  note?: ReactNode;
  size?: string;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="Counter QR code"
      className="grid justify-items-center gap-3 rounded-2xl border border-border/80 bg-card p-6 text-center shadow-[var(--shadow-card)]"
    >
      <p className="text-sm font-semibold">{heading}</p>
      {qr ? (
        <img
          src={qr}
          alt={alt}
          className={`${size} rounded-2xl bg-white p-3 ring-1 ring-border/40`}
        />
      ) : (
        <div className={`${size} animate-pulse rounded-2xl bg-muted`} />
      )}
      <div className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-surface-alt py-1 pl-3 pr-1">
        <span className="code-text text-sm font-medium">{code}</span>
        <button
          type="button"
          aria-label="Copy card code"
          className="grid size-9 place-items-center rounded-md text-primary transition-colors duration-150 hover:bg-primary/15"
          onClick={async () => {
            if (await copyText(code)) toast.success("Card code copied");
            else toast.error("Could not copy the code");
          }}
        >
          <Copy className="size-4" aria-hidden />
        </button>
      </div>
      {note && <p className="max-w-xs text-[11px] leading-4 text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

/** Dated activity list shown under a card. */
export function CardActivity({
  title,
  items,
}: {
  title: string;
  items: { text: string; at: string }[];
}) {
  return (
    <section className={`${CARD} grid gap-1`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {items.map((h, i) => (
            <li key={`${h.at}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
              <span className="min-w-0 truncate">{h.text}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {new Date(h.at).toLocaleDateString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
