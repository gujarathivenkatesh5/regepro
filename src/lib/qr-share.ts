export function buildWhatsAppShareUrl(url: string, title?: string): string {
  const text = title ? `${title}\nScan this QR code or open: ${url}` : `Scan this QR code to access: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg" = "image/png", quality = 0.92): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function downloadCanvasImage(canvas: HTMLCanvasElement, baseName: string, format: "png" | "jpg"): Promise<boolean> {
  const mime = format === "jpg" ? "image/jpeg" : "image/png";
  const blob = await canvasToBlob(canvas, mime);
  if (!blob) return false;
  downloadBlob(blob, `${baseName}.${format}`);
  return true;
}

export async function copyCanvasImage(canvas: HTMLCanvasElement): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") return false;
  const blob = await canvasToBlob(canvas, "image/png");
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function shareQrAsset(args: {
  canvas?: HTMLCanvasElement | null;
  url: string;
  title: string;
  text: string;
  fileName?: string;
}): Promise<{ shared: boolean; method: "file" | "link" | "none" }> {
  if (typeof navigator === "undefined" || !navigator.share) return { shared: false, method: "none" };

  if (args.canvas) {
    const blob = await canvasToBlob(args.canvas, "image/png");
    if (blob && typeof File !== "undefined") {
      const file = new File([blob], `${args.fileName || "qr-code"}.png`, { type: "image/png" });
      const shareData: ShareData = { title: args.title, text: args.text, url: args.url, files: [file] };
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share(shareData);
          return { shared: true, method: "file" };
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return { shared: true, method: "file" };
        }
      }
    }
  }

  try {
    await navigator.share({ title: args.title, text: args.text, url: args.url });
    return { shared: true, method: "link" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return { shared: true, method: "link" };
    return { shared: false, method: "none" };
  }
}