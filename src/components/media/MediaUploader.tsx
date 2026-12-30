import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Link2, Loader2, RefreshCw, SlidersHorizontal, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LogoAdjustDialog } from "@/components/media/LogoAdjustDialog";
import { formatBytes, validateExternalImageUrl, type MediaCategory } from "@/lib/media-rules";
import { registerExternalMediaUrl, uploadMediaAsset } from "@/lib/media.functions";

export type UploadedAsset = {
  id: string;
  url: string;
  thumbUrl: string;
  original_filename: string;
  file_size: number;
  width: number | null;
  height: number | null;
};

/**
 * Reusable VPS Media Uploader: drag-and-drop, browse, mobile camera/gallery,
 * preview, retry, replace, clear, size & dimension display.
 */
export function MediaUploader({
  businessId,
  category = "general",
  accessType = "public",
  label = "Upload image",
  value,
  disabled = false,
  adjustAsLogo,
  allowUrl,
  persistUrl = false,
  urlInputId,
  urlInputLabel,
  urlPlaceholder = "Or paste https:// image URL (saves storage)",
  onUploaded,
  onClear,
}: {
  businessId: string | null;
  category?: MediaCategory;
  accessType?: "public" | "private";
  label?: string;
  value?: string;
  disabled?: boolean;
  /** Shows an interactive "Adjust" dialog for cropping, zooming, padding, rotating & background fill. Defaults to true when category === "logo". */
  adjustAsLogo?: boolean;
  /** Allows pasting an external public https:// image URL without uploading binary files to storage. */
  allowUrl?: boolean;
  /** Registers external https:// URLs as 0-byte media rows in vps_media_assets (for galleries/libraries needing a UUID). */
  persistUrl?: boolean;
  urlInputId?: string;
  urlInputLabel?: string;
  urlPlaceholder?: string;
  onUploaded: (asset: UploadedAsset) => void;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const uploadFn = useServerFn(uploadMediaAsset);
  const registerUrlFn = useServerFn(registerExternalMediaUrl);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<UploadedAsset | null>(null);
  const [urlDraft, setUrlDraft] = useState(() => (value && /^https:\/\//i.test(value) ? value : ""));
  const canAdjustLogo = adjustAsLogo ?? category === "logo";
  const canUseUrl = allowUrl ?? (accessType !== "private" && category !== "document");
  const isExternalValue = Boolean(value && /^https:\/\//i.test(value));

  useEffect(() => {
    if (!value) setUrlDraft("");
    else if (/^https:\/\//i.test(value)) setUrlDraft(value);
  }, [value]);

  async function applyExternalUrl() {
    setError("");
    const check = validateExternalImageUrl(urlDraft);
    if (!check.ok) {
      setError(check.error);
      toast.error(check.error);
      return;
    }
    if (persistUrl) {
      setBusy(true);
      try {
        const res = (await registerUrlFn({
          data: {
            businessId,
            url: check.url,
            category,
            altText: check.filename.replace(/\.[^.]+$/, ""),
          },
        })) as UploadedAsset;
        setMeta(res);
        onUploaded(res);
        toast.success("Image URL linked (0 B storage used)");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Could not link image URL";
        setError(msg);
        toast.error(msg);
      } finally {
        setBusy(false);
      }
      return;
    }
    const asset: UploadedAsset = {
      id: "external-url",
      url: check.url,
      thumbUrl: check.url,
      original_filename: check.filename,
      file_size: 0,
      width: null,
      height: null,
    };
    setMeta(asset);
    onUploaded(asset);
    toast.success("Image URL applied (0 B stored)");
  }

  async function processFile(file: File) {
    setError("");
    setLastFile(file);
    if (file.size > 20 * 1024 * 1024) {
      setError("File exceeds 20 MB limit.");
      return;
    }
    setBusy(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = (await uploadFn({
        data: {
          businessId,
          originalFilename: file.name,
          base64,
          category,
          accessType,
        },
      })) as UploadedAsset;
      setMeta(res);
      onUploaded(res);
      toast.success("Image uploaded (WebP & thumbnails ready)");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (disabled) return;
          const f = e.dataTransfer.files?.[0];
          if (f) void processFile(f);
        }}
        className={`grid gap-2.5 rounded-xl border border-dashed p-3.5 transition-colors ${dragging ? "border-primary bg-primary/10" : "border-border bg-surface-alt/60"}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {value ? (
              <img
                src={value}
                alt=""
                className="size-12 shrink-0 rounded-lg border border-border bg-card object-contain p-0.5"
              />
            ) : (
              <div className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{label}</p>
              <p className="text-xs text-muted-foreground">
                {isExternalValue
                  ? "External image URL · 0 B storage"
                  : meta
                    ? `${formatBytes(meta.file_size)}${meta.width && meta.height ? ` · ${meta.width}×${meta.height}px` : ""}`
                    : canUseUrl
                      ? "Upload JPEG/PNG/WebP/SVG or paste an https:// image URL"
                      : "JPEG, PNG, WebP, GIF, SVG, or PDF · Drag & drop or tap to browse"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processFile(f);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || disabled}
              onClick={() => inputRef.current?.click()}
            >
              {value ? "Replace" : "Choose file"}
            </Button>
            {canAdjustLogo && value && !disabled && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setAdjustOpen(true)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden /> Adjust
              </Button>
            )}
            {value && onClear && !disabled && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Remove image"
                onClick={() => {
                  setMeta(null);
                  setUrlDraft("");
                  onClear();
                }}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        </div>
        {canUseUrl && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
            <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <Input
              id={urlInputId}
              type="url"
              aria-label={urlInputLabel ?? `${label} URL`}
              placeholder={urlPlaceholder}
              disabled={busy || disabled}
              value={urlDraft}
              maxLength={1000}
              onChange={(e) => {
                setUrlDraft(e.target.value);
                if (error) setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  void applyExternalUrl();
                }
              }}
              className="h-8 min-w-[160px] flex-1 bg-background/80 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || disabled || !urlDraft.trim()}
              onClick={() => void applyExternalUrl()}
              className="min-h-8 shrink-0 text-xs"
            >
              Use URL
            </Button>
          </div>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="alert-clear-error flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
        >
          <span>{error}</span>
          {lastFile && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void processFile(lastFile)}
            >
              <RefreshCw className="size-3" /> Retry
            </Button>
          )}
        </div>
      )}
      {canAdjustLogo && value && (
        <LogoAdjustDialog
          open={adjustOpen}
          onOpenChange={setAdjustOpen}
          logoUrl={value}
          onApply={(adjustedDataUrl) => {
            onUploaded({
              id: meta?.id ?? "adjusted-logo",
              url: adjustedDataUrl,
              thumbUrl: adjustedDataUrl,
              original_filename: meta?.original_filename ?? "logo-adjusted.webp",
              file_size: Math.round((adjustedDataUrl.length * 3) / 4),
              width: 512,
              height: 512,
            });
            toast.success("Logo adjusted — save to apply everywhere");
          }}
        />
      )}
    </div>
  );
}
