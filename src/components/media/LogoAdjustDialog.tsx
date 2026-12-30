// Reusable interactive Logo Adjustment Studio dialog.
// Works anywhere a business owner uploads, previews, or edits a logo:
// - Drag directly on the canvas to reposition, scroll to zoom
// - Controls: Zoom, Position X/Y, Rotate, Flip H/V, Safe Padding, Fit (contain/cover),
//   Background fill (transparent/white/dark/custom), Shape preview & optional bake, Output size
// - Draft mode (`onApply(dataUrl)`) OR Direct save mode (`businessId` updates businesses.logo_url immediately).
import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Crosshair,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { validateExternalImageUrl } from "@/lib/media-rules";
import {
  DEFAULT_LOGO_ADJUST,
  drawLogoOnCanvas,
  loadLogoImage,
  renderAdjustedLogoDataUrl,
  type LogoAdjustParams,
  type LogoOutputSize,
  type LogoShape,
} from "@/lib/logo-adjust";
import { cn } from "@/lib/utils";

const CHECKER_STYLE = {
  backgroundImage:
    "linear-gradient(45deg, hsl(var(--muted)) 25%, transparent 25%), linear-gradient(-45deg, hsl(var(--muted)) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, hsl(var(--muted)) 75%), linear-gradient(-45deg, transparent 75%, hsl(var(--muted)) 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
} as const;

const BG_PRESETS = [
  { id: "transparent", label: "Transparent" },
  { id: "white", label: "White" },
  { id: "dark", label: "Dark" },
] as const;

export function LogoAdjustDialog({
  open,
  onOpenChange,
  logoUrl,
  businessId,
  title = "Adjust logo",
  description = "Drag to position, zoom, rotate, pad, or add a background. Saved logo updates everywhere across your review page, QR posters, digital card, and prints.",
  saveLabel,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  logoUrl: string;
  /** When provided and `onApply` is omitted, saves directly to businesses.logo_url and syncs caches. */
  businessId?: string;
  title?: string;
  description?: string;
  saveLabel?: string;
  onApply?: (adjustedDataUrl: string) => void | Promise<void>;
}) {
  const qc = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; startOx: number; startOy: number } | null>(null);

  const [sourceUrl, setSourceUrl] = useState(logoUrl);
  const [linkInput, setLinkInput] = useState("");
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useState<LogoAdjustParams>({ ...DEFAULT_LOGO_ADJUST });
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    if (!open) return;
    setSourceUrl(logoUrl);
    setLinkInput(/^https:\/\//i.test(logoUrl) ? logoUrl : "");
    setParams({ ...DEFAULT_LOGO_ADJUST });
    setLoadError("");
  }, [open, logoUrl]);

  useEffect(() => {
    if (!open || !sourceUrl) {
      setImgEl(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setLoadError("");
    void loadLogoImage(sourceUrl)
      .then((img) => {
        if (!alive) return;
        setImgEl(img);
      })
      .catch((err) => {
        if (!alive) return;
        setImgEl(null);
        setLoadError(err instanceof Error ? err.message : "Couldn't load that image.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, sourceUrl]);

  useEffect(() => {
    if (!open || !imgEl || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const size = 280;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLogoOnCanvas(ctx, imgEl, size, params, { forceShapeMask: true });
    try {
      setPreviewUrl(canvas.toDataURL("image/png"));
    } catch {
      setPreviewUrl("");
    }
  }, [open, imgEl, params]);

  const update = <K extends keyof LogoAdjustParams>(key: K, value: LogoAdjustParams[K]) =>
    setParams((cur) => ({ ...cur, [key]: value }));

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (!imgEl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      startOx: params.offsetX,
      startOy: params.offsetY,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dxPct = ((e.clientX - dragRef.current.x) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - dragRef.current.y) / Math.max(1, rect.height)) * 100;
    setParams((cur) => ({
      ...cur,
      offsetX: Math.round(Math.min(100, Math.max(-100, dragRef.current!.startOx + dxPct))),
      offsetY: Math.round(Math.min(100, Math.max(-100, dragRef.current!.startOy + dyPct))),
    }));
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  function onWheel(e: WheelEvent<HTMLCanvasElement>) {
    if (!imgEl) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    setParams((cur) => ({
      ...cur,
      zoom: Math.round(Math.min(3, Math.max(0.5, cur.zoom + delta)) * 100) / 100,
    }));
  }

  function pickLocalFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (PNG, JPG, WebP, GIF, or SVG).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Please use a logo file under 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSourceUrl(reader.result);
        setParams({ ...DEFAULT_LOGO_ADJUST });
      }
    };
    reader.onerror = () => toast.error("Couldn't read that file.");
    reader.readAsDataURL(file);
  }

  async function applyExternalLogoUrl() {
    const check = validateExternalImageUrl(linkInput);
    if (!check.ok) {
      toast.error(check.error);
      return;
    }
    setSaving(true);
    try {
      if (onApply) {
        await onApply(check.url);
      } else if (businessId) {
        const { error } = await supabase
          .from("businesses")
          .update({ logo_url: check.url })
          .eq("id", businessId);
        if (error) throw new Error(error.message);
        await invalidateBusinessConfig(qc, businessId, ["setup", "profile"]);
        toast.success("Logo URL saved (0 B storage used)");
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save logo URL");
    } finally {
      setSaving(false);
    }
  }

  async function applyAndSave() {
    if (!sourceUrl || !imgEl) return;
    setSaving(true);
    try {
      const adjusted = await renderAdjustedLogoDataUrl(sourceUrl, params);
      if (onApply) {
        await onApply(adjusted);
      } else if (businessId) {
        const { error } = await supabase
          .from("businesses")
          .update({ logo_url: adjusted })
          .eq("id", businessId);
        if (error) throw new Error(error.message);
        await invalidateBusinessConfig(qc, businessId, ["setup", "profile"]);
        toast.success("Adjusted logo saved across all pages & QR codes");
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save adjusted logo");
    } finally {
      setSaving(false);
    }
  }

  const isCustomHex = /^#[0-9a-f]{6}$/i.test(params.bg);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-3xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" aria-hidden />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
          {/* Interactive Canvas + Mini Previews */}
          <div className="grid gap-3 content-start">
            <div
              className={cn(
                "relative mx-auto grid size-[280px] max-w-full place-items-center overflow-hidden border border-border shadow-inner",
                params.shape === "circle"
                  ? "rounded-full"
                  : params.shape === "rounded"
                    ? "rounded-3xl"
                    : "rounded-lg",
              )}
              style={CHECKER_STYLE}
            >
              {loading ? (
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              ) : imgEl ? (
                <canvas
                  ref={canvasRef}
                  aria-label="Interactive logo preview — drag to position"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  onWheel={onWheel}
                  className="size-[280px] max-w-full cursor-grab touch-none active:cursor-grabbing"
                />
              ) : (
                <div className="grid place-items-center gap-2 p-4 text-center text-xs text-muted-foreground">
                  <p>{loadError || "Upload a logo to begin adjusting."}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) pickLocalFile(f);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="size-3.5" aria-hidden /> {sourceUrl ? "Change file" : "Upload logo"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setParams({ ...DEFAULT_LOGO_ADJUST })}
              >
                <RotateCcw className="size-3.5" aria-hidden /> Reset
              </Button>
            </div>
            <div className="grid gap-1.5 rounded-xl border border-border/70 bg-secondary/15 p-2.5">
              <Label htmlFor="logo-adjust-url" className="text-[11px] text-muted-foreground">
                Or paste https:// logo URL (0 B storage)
              </Label>
              <div className="flex flex-wrap gap-1.5">
                <Input
                  id="logo-adjust-url"
                  type="url"
                  placeholder="https://example.com/logo.png"
                  value={linkInput}
                  maxLength={1000}
                  onChange={(e) => setLinkInput(e.target.value)}
                  className="h-8 min-w-0 flex-1 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!linkInput.trim() || saving}
                  onClick={() => {
                    const check = validateExternalImageUrl(linkInput);
                    if (!check.ok) { toast.error(check.error); return; }
                    setSourceUrl(check.url);
                    setParams({ ...DEFAULT_LOGO_ADJUST });
                  }}
                  className="min-h-8 text-xs"
                >
                  Preview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!linkInput.trim() || saving}
                  onClick={() => void applyExternalLogoUrl()}
                  className="min-h-8 text-xs"
                >
                  Use URL
                </Button>
              </div>
            </div>

            {previewUrl && (
              <div className="rounded-xl border border-border/70 bg-secondary/25 p-2.5">
                <p className="mb-2 text-center text-[11px] font-medium text-muted-foreground">
                  Live preview across surfaces
                </p>
                <div className="flex items-center justify-center gap-2.5">
                  <div className="text-center">
                    <img
                      src={previewUrl}
                      alt="Circle preview"
                      className="size-10 rounded-full border border-border object-contain"
                      style={CHECKER_STYLE}
                    />
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">Circle</span>
                  </div>
                  <div className="text-center">
                    <img
                      src={previewUrl}
                      alt="Rounded preview"
                      className="size-10 rounded-xl border border-border object-contain"
                      style={CHECKER_STYLE}
                    />
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">Card</span>
                  </div>
                  <div className="text-center">
                    <img
                      src={previewUrl}
                      alt="Light surface preview"
                      className="size-10 rounded-lg border border-border object-contain p-0.5"
                      style={{ backgroundColor: "#ffffff" }}
                    />
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">Light</span>
                  </div>
                  <div className="text-center">
                    <img
                      src={previewUrl}
                      alt="Dark surface preview"
                      className="size-10 rounded-lg border border-border object-contain p-0.5"
                      style={{ backgroundColor: "#0f172a" }}
                    />
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">Dark</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Adjustment Controls */}
          <div className="grid min-w-0 gap-3.5 content-start text-sm">
            {/* Shape & Fit */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label className="text-xs">Frame shape</Label>
                <div className="grid grid-cols-3 gap-1">
                  {(["rounded", "circle", "square"] as LogoShape[]).map((sh) => (
                    <Button
                      key={sh}
                      type="button"
                      size="sm"
                      variant={params.shape === sh ? "default" : "outline"}
                      className="min-h-8 px-2 text-xs capitalize"
                      onClick={() => update("shape", sh)}
                    >
                      {sh}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">Fit mode</Label>
                <div className="grid grid-cols-2 gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={params.fit === "contain" ? "default" : "outline"}
                    className="min-h-8 px-2 text-xs"
                    onClick={() => update("fit", "contain")}
                  >
                    Fit full logo
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={params.fit === "cover" ? "default" : "outline"}
                    className="min-h-8 px-2 text-xs"
                    onClick={() => update("fit", "cover")}
                  >
                    Fill frame
                  </Button>
                </div>
              </div>
            </div>

            {/* Zoom */}
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="la-zoom">Zoom / scale</Label>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {Math.round(params.zoom * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-8 shrink-0"
                  aria-label="Zoom out"
                  onClick={() => update("zoom", Math.max(0.5, Math.round((params.zoom - 0.1) * 100) / 100))}
                >
                  <ZoomOut className="size-3.5" />
                </Button>
                <input
                  id="la-zoom"
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.02}
                  value={params.zoom}
                  onChange={(e) => update("zoom", Number(e.target.value))}
                  className="w-full accent-primary"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-8 shrink-0"
                  aria-label="Zoom in"
                  onClick={() => update("zoom", Math.min(3, Math.round((params.zoom + 0.1) * 100) / 100))}
                >
                  <ZoomIn className="size-3.5" />
                </Button>
              </div>
            </div>

            {/* Position X & Y */}
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="la-x">Horizontal</Label>
                  <span className="font-mono tabular-nums text-muted-foreground">{params.offsetX}%</span>
                </div>
                <input
                  id="la-x"
                  type="range"
                  min={-100}
                  max={100}
                  step={1}
                  value={params.offsetX}
                  onChange={(e) => update("offsetX", Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
              <div className="grid gap-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="la-y">Vertical</Label>
                  <span className="font-mono tabular-nums text-muted-foreground">{params.offsetY}%</span>
                </div>
                <input
                  id="la-y"
                  type="range"
                  min={-100}
                  max={100}
                  step={1}
                  value={params.offsetY}
                  onChange={(e) => update("offsetY", Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {/* Safe Margin / Padding */}
            <div className="grid gap-1">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="la-pad">Safe margin / padding</Label>
                <span className="font-mono tabular-nums text-muted-foreground">{params.padding}%</span>
              </div>
              <input
                id="la-pad"
                type="range"
                min={0}
                max={35}
                step={1}
                value={params.padding}
                onChange={(e) => update("padding", Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            {/* Rotation & Flip */}
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <Label htmlFor="la-rot">Rotate ({params.rotation}°)</Label>
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-7 px-2 text-xs"
                    onClick={() => update("rotation", ((params.rotation - 90 + 540) % 360) - 180)}
                  >
                    <RotateCcw className="size-3" /> -90°
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-7 px-2 text-xs"
                    onClick={() => update("rotation", ((params.rotation + 90 + 540) % 360) - 180)}
                  >
                    <RotateCw className="size-3" /> +90°
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={params.flipH ? "default" : "outline"}
                    className="min-h-7 px-2 text-xs"
                    aria-pressed={params.flipH}
                    onClick={() => update("flipH", !params.flipH)}
                  >
                    <FlipHorizontal2 className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={params.flipV ? "default" : "outline"}
                    className="min-h-7 px-2 text-xs"
                    aria-pressed={params.flipV}
                    onClick={() => update("flipV", !params.flipV)}
                  >
                    <FlipVertical2 className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-7 px-2 text-xs"
                    onClick={() => {
                      update("offsetX", 0);
                      update("offsetY", 0);
                      update("rotation", 0);
                    }}
                  >
                    <Crosshair className="size-3" /> Center
                  </Button>
                </div>
              </div>
              <input
                id="la-rot"
                type="range"
                min={-180}
                max={180}
                step={1}
                value={params.rotation}
                onChange={(e) => update("rotation", Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            {/* Background Fill */}
            <div className="grid gap-1.5">
              <Label className="text-xs">Background fill</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {BG_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    size="sm"
                    variant={params.bg === preset.id ? "default" : "outline"}
                    className="min-h-8 text-xs"
                    onClick={() => update("bg", preset.id)}
                  >
                    {preset.label}
                  </Button>
                ))}
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2 text-xs">
                  <Input
                    type="color"
                    aria-label="Custom logo background color"
                    value={isCustomHex ? params.bg : "#ffffff"}
                    onChange={(e) => update("bg", e.target.value)}
                    className="h-5 w-6 cursor-pointer border-0 p-0"
                  />
                  <span>Custom</span>
                </label>
              </div>
            </div>

            {/* Bake Shape & Export Size */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2 text-xs font-medium">
                <span>Crop image to {params.shape} shape</span>
                <Switch
                  className="shrink-0"
                  checked={params.bakeShape}
                  onCheckedChange={(v) => update("bakeShape", v)}
                  disabled={params.shape === "square"}
                />
              </label>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-secondary/20 px-3 py-1.5 text-xs">
                <Label htmlFor="la-out" className="text-xs">Quality</Label>
                <select
                  id="la-out"
                  className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                  value={params.outputSize}
                  onChange={(e) => update("outputSize", Number(e.target.value) as LogoOutputSize)}
                >
                  <option value={256}>Compact (256px)</option>
                  <option value={512}>Standard (512px)</option>
                  <option value={768}>Sharp (768px)</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="hero"
            disabled={!imgEl || saving || Boolean(loadError)}
            onClick={() => void applyAndSave()}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {saveLabel || (onApply ? "Apply adjustments" : "Save logo everywhere")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Drop-in trigger button opening LogoAdjustDialog for any business or draft logo. */
export function LogoAdjustButton({
  logoUrl,
  businessId,
  label = "Adjust logo",
  variant = "outline",
  size = "sm",
  className,
  onApply,
}: {
  logoUrl: string;
  businessId?: string;
  label?: string;
  variant?: "outline" | "ghost" | "secondary" | "glass";
  size?: "sm" | "default";
  className?: string;
  onApply?: (adjustedDataUrl: string) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={!logoUrl}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className="size-3.5" aria-hidden />
        <span>{label}</span>
      </Button>
      <LogoAdjustDialog
        open={open}
        onOpenChange={setOpen}
        logoUrl={logoUrl}
        {...(businessId ? { businessId } : {})}
        {...(onApply ? { onApply } : {})}
      />
    </>
  );
}
