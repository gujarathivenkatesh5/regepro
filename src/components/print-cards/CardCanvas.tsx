import { useMemo, useRef } from "react";
import { type CardDesign, type CardElement, type CardData, keepInside } from "@/lib/print-card/model";
import { type ResolvedImage, type Urls, pageBox, renderSideSvg } from "@/lib/print-card/svg";
import { browserMeasure } from "@/lib/print-card/export";

type Props = {
  design: CardDesign;
  side: "front" | "back";
  w: number;
  h: number;
  data: CardData;
  urls: Urls;
  images: Record<string, ResolvedImage>;
  guides: boolean;
  rounded: boolean;
  zoom: number;
  actualSize: boolean;
  rotate: number;
  selectedId?: string | null;
  editable?: boolean;
  /** Snap moves to a grid and to the design's centre lines. */
  snap?: boolean;
  onSelect?: (id: string | null) => void;
  onChange?: (el: CardElement, commit: boolean) => void;
  label?: string;
};

/** Card preview: the exact SVG used for exports, with a drag/resize layer on top in the editor. */
export function CardCanvas(p: Props) {
  const box = pageBox(p.w, p.h, p.design, { bleed: p.guides, cropMarks: false });
  const side = p.side === "front" ? p.design.front : p.design.back;
  const svg = useMemo(
    () =>
      renderSideSvg({
        design: p.design, side, w: p.w, h: p.h, data: p.data, urls: p.urls, images: p.images, measure: browserMeasure,
        mode: { bleed: p.guides, cropMarks: false, guides: p.guides, rounded: !p.guides && p.rounded }, pxWidth: 1000,
      }),
    [p.design, side, p.w, p.h, p.data, p.urls, p.images, p.guides, p.rounded],
  );
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: "move" | "resize"; sx: number; sy: number; el: CardElement; last: CardElement; scale: number; moved: boolean } | null>(null);
  const editable = !!p.editable && p.rotate === 0;
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  function start(e: React.PointerEvent, el: CardElement, mode: "move" | "resize") {
    if (!editable) return;
    e.stopPropagation();
    p.onSelect?.(el.id);
    if (el.locked) return;
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: el.id, mode, sx: e.clientX, sy: e.clientY, el, last: el, scale: box.w / rect.width, moved: false };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) * d.scale;
    const dy = (e.clientY - d.sy) * d.scale;
    if (Math.abs(dx) + Math.abs(dy) < 0.05) return;
    d.moved = true;
    const square = d.el.type === "qr" || d.el.type === "nfc" || d.el.type === "ai_brain" || d.el.type === "nfc_zone";
    const next =
      d.mode === "move"
        ? snapMove({ ...d.el, x: d.el.x + dx, y: d.el.y + dy }, p.w, p.h, !!p.snap)
        : square
          ? { ...d.el, w: d.el.w + Math.max(dx, dy), h: d.el.h + Math.max(dx, dy) }
          : { ...d.el, w: d.el.w + dx, h: d.el.h + dy };
    d.last = keepInside(round(next), p.w, p.h, p.design.safeMm, p.design.bleedMm);
    p.onChange?.(d.last, false);
  }
  function end() {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) p.onChange?.(d.last, true);
  }

  const width = p.actualSize ? `${box.w}mm` : `${Math.round(p.zoom * 100)}%`;
  return (
    <div className="overflow-auto rounded-xl border border-border bg-muted/40 p-4" onPointerDown={() => editable && p.onSelect?.(null)}>
      <div className="mx-auto" style={{ width, maxWidth: p.actualSize || p.zoom > 1 ? "none" : "100%", transform: p.rotate ? `rotate(${p.rotate}deg)` : undefined, transition: "transform .2s" }}>
        <div ref={wrap} className="relative select-none shadow-lg" style={{ aspectRatio: `${box.w} / ${box.h}` }} aria-label={p.label ?? `Card ${p.side}`} role="img">
          <div className="absolute inset-0 [&>svg]:block [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
          {editable &&
            side.elements.map((el) =>
              el.hidden ? null : (
                <div
                  key={el.id}
                  data-testid={`el-${el.name}`}
                  className={`absolute touch-none ${el.locked ? "cursor-not-allowed" : "cursor-move"} ${p.selectedId === el.id ? "outline outline-2 outline-primary" : "hover:outline hover:outline-1 hover:outline-primary/50"}`}
                  style={{ left: pct(el.x - box.x, box.w), top: pct(el.y - box.y, box.h), width: pct(Math.max(el.w, 0.8), box.w), height: pct(Math.max(el.h, 0.8), box.h), ...(el.rotation ? { transform: `rotate(${el.rotation}deg)` } : {}) }}
                  onPointerDown={(e) => start(e, el, "move")}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  title={el.name}
                >
                  {p.selectedId === el.id && !el.locked && (
                    <span
                      className="absolute -bottom-1.5 -right-1.5 size-3 cursor-nwse-resize rounded-sm border border-background bg-primary"
                      onPointerDown={(e) => start(e, el, "resize")}
                      onPointerMove={move}
                      onPointerUp={end}
                      onPointerCancel={end}
                      aria-label={`Resize ${el.name}`}
                    />
                  )}
                </div>
              ),
            )}
        </div>
      </div>
    </div>
  );
}

/** Grid step that suits the design size (0.5 mm on cards, coarser on posters and banners). */
export function snapStep(w: number, h: number) {
  const long = Math.max(w, h);
  return long <= 150 ? 0.5 : long <= 600 ? 1 : long <= 1500 ? 5 : 10;
}

/** Snaps an element's position to the grid, and its centre/edges to the design's centre lines when close. */
export function snapMove(el: CardElement, w: number, h: number, on: boolean): CardElement {
  if (!on) return el;
  const step = snapStep(w, h);
  const near = step * 2;
  let x = Math.round(el.x / step) * step;
  let y = Math.round(el.y / step) * step;
  if (Math.abs(el.x + el.w / 2 - w / 2) < near) x = w / 2 - el.w / 2;
  if (Math.abs(el.y + el.h / 2 - h / 2) < near) y = h / 2 - el.h / 2;
  return { ...el, x, y };
}

function round(el: CardElement): CardElement {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { ...el, x: r(el.x), y: r(el.y), w: r(el.w), h: r(el.h) };
}
