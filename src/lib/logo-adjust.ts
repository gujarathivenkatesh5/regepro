// Universal Logo Adjustment Engine (pure math, validation & browser canvas export).
// Shared by LogoAdjustDialog, Review Page, QR Posters, Public Links QR, Staff Cards,
// Setup, Overview, Profile, Growth Expansion, and Bulk QR Activation.

export const LOGO_SHAPES = ["rounded", "circle", "square"] as const;
export type LogoShape = (typeof LOGO_SHAPES)[number];

export const LOGO_FITS = ["contain", "cover"] as const;
export type LogoFit = (typeof LOGO_FITS)[number];

export const LOGO_SIZES = ["sm", "md", "lg", "xl"] as const;
export type LogoSize = (typeof LOGO_SIZES)[number];

export const LOGO_PADDINGS = ["none", "sm", "md", "lg"] as const;
export type LogoPadding = (typeof LOGO_PADDINGS)[number];

export const LOGO_BGS = ["auto", "transparent", "white", "dark"] as const;
export type LogoBg = (typeof LOGO_BGS)[number];

export const LOGO_OUTPUT_SIZES = [256, 512, 768] as const;
export type LogoOutputSize = (typeof LOGO_OUTPUT_SIZES)[number];

/** Maximum encoded image bytes when baking adjusted logos as data URLs for businesses.logo_url. */
export const LOGO_ADJUST_MAX_BYTES = 85 * 1024;

export type LogoAdjustParams = {
  /** Multiplier relative to fitted base size (0.5 .. 3.0). */
  zoom: number;
  /** Horizontal pan offset as percentage of canvas side (-100 .. 100). */
  offsetX: number;
  /** Vertical pan offset as percentage of canvas side (-100 .. 100). */
  offsetY: number;
  /** Rotation in degrees (-180 .. 180). */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  /** Inner safe margin on each side as percentage of canvas side (0 .. 35). */
  padding: number;
  fit: LogoFit;
  /** Canvas background fill: "transparent", "white", "dark", or #rrggbb hex. */
  bg: string;
  /** Preview shape (and exported clip mask when `bakeShape` is true). */
  shape: LogoShape;
  /** When true, rounded/circle mask is permanently clipped into the saved image pixels. */
  bakeShape: boolean;
  outputSize: LogoOutputSize;
};

export const DEFAULT_LOGO_ADJUST: LogoAdjustParams = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  padding: 6,
  fit: "contain",
  bg: "transparent",
  shape: "rounded",
  bakeShape: false,
  outputSize: 512,
};

const HEX_6_RE = /^#[0-9a-f]{6}$/i;

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeLogoBg(raw: string | null | undefined): string {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "transparent" || v === "white" || v === "dark") return v;
  if (HEX_6_RE.test(v)) return v;
  return "transparent";
}

export function resolveLogoBgHex(bg: string | null | undefined): string | null {
  const n = normalizeLogoBg(bg);
  if (n === "transparent") return null;
  if (n === "white") return "#ffffff";
  if (n === "dark") return "#0f172a";
  return n;
}

export function parseLogoAdjust(raw: Partial<LogoAdjustParams> | null | undefined): LogoAdjustParams {
  const d = DEFAULT_LOGO_ADJUST;
  if (!raw || typeof raw !== "object") return { ...d };
  const fit: LogoFit = raw.fit === "cover" ? "cover" : "contain";
  const shape: LogoShape =
    raw.shape === "circle" || raw.shape === "square" || raw.shape === "rounded"
      ? raw.shape
      : d.shape;
  const outputSize: LogoOutputSize =
    raw.outputSize === 256 || raw.outputSize === 512 || raw.outputSize === 768
      ? raw.outputSize
      : d.outputSize;
  return {
    zoom: clamp(Number(raw.zoom ?? d.zoom), 0.5, 3, d.zoom),
    offsetX: clamp(Number(raw.offsetX ?? d.offsetX), -100, 100, d.offsetX),
    offsetY: clamp(Number(raw.offsetY ?? d.offsetY), -100, 100, d.offsetY),
    rotation: clamp(Number(raw.rotation ?? d.rotation), -180, 180, d.rotation),
    flipH: Boolean(raw.flipH),
    flipV: Boolean(raw.flipV),
    padding: clamp(Number(raw.padding ?? d.padding), 0, 35, d.padding),
    fit,
    bg: normalizeLogoBg(raw.bg),
    shape,
    bakeShape: Boolean(raw.bakeShape),
    outputSize,
  };
}

/**
 * Pure aspect-ratio-preserving image placement rectangle.
 * Prevents stretching non-square logos across posters, QR codes, and cards.
 */
export function computeLogoRect(
  natW: number,
  natH: number,
  boxW: number,
  boxH: number,
  fit: LogoFit = "contain",
): { x: number; y: number; w: number; h: number } {
  if (!Number.isFinite(natW) || !Number.isFinite(natH) || natW <= 0 || natH <= 0) {
    return { x: 0, y: 0, w: boxW, h: boxH };
  }
  if (!Number.isFinite(boxW) || !Number.isFinite(boxH) || boxW <= 0 || boxH <= 0) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  const scale =
    fit === "cover"
      ? Math.max(boxW / natW, boxH / natH)
      : Math.min(boxW / natW, boxH / natH);
  const w = natW * scale;
  const h = natH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export function drawRoundedClip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: LogoShape,
) {
  ctx.beginPath();
  if (shape === "circle") {
    const r = Math.min(w, h) / 2;
    ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
  } else if (shape === "rounded") {
    const r = Math.min(w, h) * 0.2;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
}

/** Draws an HTMLImageElement onto a square canvas context using LogoAdjustParams. */
export function drawLogoOnCanvas(
  ctx: CanvasRenderingContext2D,
  img: { naturalWidth: number; naturalHeight: number } & CanvasImageSource,
  size: number,
  rawParams: Partial<LogoAdjustParams>,
  opts?: { forceShapeMask?: boolean },
) {
  const p = parseLogoAdjust(rawParams);
  ctx.clearRect(0, 0, size, size);
  ctx.save();

  const shouldClip = Boolean(opts?.forceShapeMask || p.bakeShape);
  if (shouldClip && p.shape !== "square") {
    drawRoundedClip(ctx, 0, 0, size, size, p.shape);
    ctx.clip();
  }

  const fill = resolveLogoBgHex(p.bg);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, size, size);
  }

  const padPx = (p.padding / 100) * size;
  const inner = Math.max(8, size - padPx * 2);
  const rect = computeLogoRect(img.naturalWidth, img.naturalHeight, inner, inner, p.fit);

  ctx.translate(size / 2 + (p.offsetX / 100) * size, size / 2 + (p.offsetY / 100) * size);
  if (p.rotation !== 0) {
    ctx.rotate((p.rotation * Math.PI) / 180);
  }
  ctx.scale((p.flipH ? -1 : 1) * p.zoom, (p.flipV ? -1 : 1) * p.zoom);
  ctx.drawImage(img, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
  ctx.restore();
}

export function loadLogoImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          src.startsWith("https://")
            ? "This external logo link blocks editing in the browser (CORS). Upload the image file directly to adjust it."
            : "Couldn't load that logo image.",
        ),
      );
    img.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Couldn't encode adjusted logo."));
    reader.onerror = () => reject(new Error("Couldn't encode adjusted logo."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Browser-only: renders the adjusted logo to a clean compressed WebP (alpha-safe) or PNG data URL
 * so it saves safely in businesses.logo_url and works without CORS across PDFs, QR posters, and web pages.
 */
export async function renderAdjustedLogoDataUrl(
  src: string,
  rawParams: Partial<LogoAdjustParams>,
): Promise<string> {
  const p = parseLogoAdjust(rawParams);
  const img = await loadLogoImage(src);
  const canvas = document.createElement("canvas");
  let side: number = p.outputSize;
  const preferredMime = "image/webp";

  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't edit the logo.");
    drawLogoOnCanvas(ctx, img, side, p);

    const quality = Math.max(0.62, 0.9 - attempt * 0.06);
    let blob: Blob;
    try {
      blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error("Couldn't export adjusted logo."))),
          preferredMime,
          quality,
        ),
      );
    } catch {
      throw new Error(
        "This external logo link blocks saving edits (CORS). Upload the image file directly to adjust it.",
      );
    }

    if (blob.size <= LOGO_ADJUST_MAX_BYTES || attempt === 5) {
      return blobToDataUrl(blob);
    }
    side = Math.max(192, Math.round(side * 0.8));
  }

  throw new Error("Adjusted logo is still too large. Try a simpler image or smaller output size.");
}

// ---------- Non-destructive live display helpers (used on /r/:id & Live Preview) ----------

export type LogoDisplayConfig = {
  logoShape: LogoShape;
  logoFit: LogoFit;
  logoSize: LogoSize;
  logoPadding: LogoPadding;
  logoBg: LogoBg;
  logoBorder: boolean;
  logoShadow: boolean;
  logoZoom: number;
  logoOffsetX: number;
  logoOffsetY: number;
};

export const DEFAULT_LOGO_DISPLAY: LogoDisplayConfig = {
  logoShape: "rounded",
  logoFit: "contain",
  logoSize: "md",
  logoPadding: "none",
  logoBg: "auto",
  logoBorder: true,
  logoShadow: true,
  logoZoom: 100,
  logoOffsetX: 0,
  logoOffsetY: 0,
};

export function logoShapeClass(shape: LogoShape): string {
  switch (shape) {
    case "circle":
      return "rounded-full";
    case "square":
      return "rounded-lg";
    case "rounded":
    default:
      return "rounded-3xl";
  }
}

export function logoSizeClass(size: LogoSize, compact = false): string {
  if (compact) {
    switch (size) {
      case "sm":
        return "size-11";
      case "lg":
        return "size-18";
      case "xl":
        return "size-22";
      case "md":
      default:
        return "size-14";
    }
  }
  switch (size) {
    case "sm":
      return "size-16 sm:size-20";
    case "lg":
      return "size-24 sm:size-28";
    case "xl":
      return "size-28 sm:size-36";
    case "md":
    default:
      return "size-20 sm:size-24";
  }
}

export function logoPaddingClass(padding: LogoPadding): string {
  switch (padding) {
    case "sm":
      return "p-1.5";
    case "md":
      return "p-2.5";
    case "lg":
      return "p-3.5";
    case "none":
    default:
      return "p-0";
  }
}

export function logoBgStyle(bg: LogoBg): { backgroundColor?: string } {
  switch (bg) {
    case "transparent":
      return { backgroundColor: "transparent" };
    case "white":
      return { backgroundColor: "#ffffff" };
    case "dark":
      return { backgroundColor: "#0f172a" };
    case "auto":
    default:
      return {};
  }
}

export function logoBgClass(bg: LogoBg): string {
  return bg === "auto" ? "bg-card" : "";
}

export function logoFrameClasses(cfg: LogoDisplayConfig, compact = false): string {
  return [
    "mx-auto overflow-hidden",
    logoSizeClass(cfg.logoSize, compact),
    logoShapeClass(cfg.logoShape),
    logoPaddingClass(cfg.logoPadding),
    logoBgClass(cfg.logoBg),
    cfg.logoBorder ? "border border-border/80" : "border-0",
    cfg.logoShadow ? "shadow-glow ring-4 ring-primary/10" : "shadow-none",
  ]
    .filter(Boolean)
    .join(" ");
}

export function logoImageStyle(cfg: Pick<LogoDisplayConfig, "logoFit" | "logoZoom" | "logoOffsetX" | "logoOffsetY">): {
  objectFit: LogoFit;
  transform: string;
} {
  const z = clamp(Number(cfg.logoZoom ?? 100), 70, 160, 100) / 100;
  const x = clamp(Number(cfg.logoOffsetX ?? 0), -30, 30, 0);
  const y = clamp(Number(cfg.logoOffsetY ?? 0), -30, 30, 0);
  return {
    objectFit: cfg.logoFit === "cover" ? "cover" : "contain",
    transform: `translate(${x}%, ${y}%) scale(${z})`,
  };
}
