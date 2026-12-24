import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw, SlidersHorizontal, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoAdjustDialog } from "@/components/media/LogoAdjustDialog";
import { formatBytes, type MediaCategory } from "@/lib/media-rules";
import { uploadMediaAsset } from "@/lib/media.functions";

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
  onUploaded: (asset: UploadedAsset) => void;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const uploadFn = useServerFn(uploadMediaAsset);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<UploadedAsset | null>(null);
  const canAdjustLogo = adjustAsLogo ?? category === "logo";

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
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4 transition-colors ${dragging ? "border-primary bg-primary/10" : "border-border bg-surface-alt/60"}`}
      >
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
              {meta
                ? `${formatBytes(meta.file_size)}${meta.width && meta.height ? ` · ${meta.width}×${meta.height}px` : ""}`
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
                onClear();
              }}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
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
