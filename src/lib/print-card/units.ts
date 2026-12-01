// Design dimensions in any unit. Sizes are stored exactly as entered (value + unit) and converted to
// millimetres for drawing; nothing is rounded or clamped silently — out-of-range sizes get a message.
export const UNITS = [
  { key: "mm", label: "Millimetres (mm)", step: 0.1 },
  { key: "cm", label: "Centimetres (cm)", step: 0.01 },
  { key: "in", label: "Inches (in)", step: 0.01 },
  { key: "px", label: "Pixels (px)", step: 1 },
  { key: "pt", label: "Points (pt)", step: 0.5 },
] as const;
export type Unit = (typeof UNITS)[number]["key"];

/** Smallest and largest physical size a design may have (5 mm to 6 m on each side). */
export const MIN_DESIGN_MM = 5;
export const MAX_DESIGN_MM = 6000;
export const MIN_DPI = 72;
export const MAX_DPI = 1200;

export function isUnit(v: unknown): v is Unit {
  return typeof v === "string" && UNITS.some((u) => u.key === v);
}

/** Millimetres for a length in a unit. Pixels need the design's DPI. */
export function toMm(value: number, unit: Unit, dpi = 300): number {
  switch (unit) {
    case "mm": return value;
    case "cm": return value * 10;
    case "in": return value * 25.4;
    case "pt": return (value * 25.4) / 72;
    case "px": return (value * 25.4) / dpi;
  }
}

export function fromMm(mm: number, unit: Unit, dpi = 300): number {
  switch (unit) {
    case "mm": return mm;
    case "cm": return mm / 10;
    case "in": return mm / 25.4;
    case "pt": return (mm * 72) / 25.4;
    case "px": return (mm * dpi) / 25.4;
  }
}

/** Short display of a value in its unit without trailing zeros, e.g. "85.6 mm", "2 in", "1080 px". */
export function formatLength(value: number, unit: Unit): string {
  const digits = unit === "px" ? 0 : unit === "mm" || unit === "pt" ? 2 : 3;
  return `${Number(value.toFixed(digits))} ${unit}`;
}

export function formatSize(w: number, h: number, unit: Unit): string {
  return `${formatLength(w, unit).replace(` ${unit}`, "")} × ${formatLength(h, unit)}`;
}

/** Why a size can't be used, or null. Values are never changed to make them fit. */
export function dimensionProblem(w: number, h: number, unit: Unit, dpi = 300): string | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "Enter a width and height greater than zero.";
  if (!Number.isFinite(dpi) || dpi < MIN_DPI || dpi > MAX_DPI) return `DPI must be between ${MIN_DPI} and ${MAX_DPI}.`;
  const wm = toMm(w, unit, dpi);
  const hm = toMm(h, unit, dpi);
  if (wm < MIN_DESIGN_MM || hm < MIN_DESIGN_MM) return `Designs must be at least ${MIN_DESIGN_MM} mm (${formatLength(fromMm(MIN_DESIGN_MM, unit, dpi), unit)}) on each side.`;
  if (wm > MAX_DESIGN_MM || hm > MAX_DESIGN_MM) return `Designs can be at most ${MAX_DESIGN_MM / 1000} m (${formatLength(fromMm(MAX_DESIGN_MM, unit, dpi), unit)}) on each side.`;
  return null;
}

/** Largest raster export browsers draw reliably; bigger designs get a lower DPI instead of crashing. */
export const MAX_RASTER_SIDE_PX = 12000;
export const MAX_RASTER_PIXELS = 64_000_000;

/** DPI actually used for a PNG/JPG of w × h mm: the chosen DPI, lowered only when the image would be too big. */
export function rasterDpi(wMm: number, hMm: number, dpi: number): number {
  const wIn = wMm / 25.4;
  const hIn = hMm / 25.4;
  const bySide = MAX_RASTER_SIDE_PX / Math.max(wIn, hIn);
  const byArea = Math.sqrt(MAX_RASTER_PIXELS / (wIn * hIn));
  return Math.max(1, Math.floor(Math.min(dpi, bySide, byArea)));
}
