// Browser-only work runs when a person selects a file, never during SSR.
export type ImageKind = "logo" | "design" | "avatar";
export const IMAGE_LIMITS = {
  logo: { side: 512, bytes: 50 * 1024, quality: 0.82, inputBytes: 5 * 1024 * 1024 },
  design: { side: 1600, bytes: 250 * 1024, quality: 0.88, inputBytes: 40_000_000 },
  avatar: { side: 256, bytes: 50 * 1024, quality: 0.82, inputBytes: 5 * 1024 * 1024 },
} as const;

export function imageInputProblem(file: Pick<File, "type" | "size">, kind: ImageKind): string | null {
  const types = kind === "logo"
    ? ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]
    : ["image/png", "image/jpeg", "image/webp"];
  if (!types.includes(file.type)) return "Choose a supported image file.";
  if (file.size === 0) return "That image is empty.";
  if (file.size > IMAGE_LIMITS[kind].inputBytes) return kind === "design" ? "Use an image under 40 MB." : "Use an image under 5 MB.";
  return null;
}

export function imageDimensions(width: number, height: number, side: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width * height > 64_000_000) {
    throw new Error("Choose an image with valid dimensions under 64 megapixels.");
  }
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function compressImage(file: File, kind: ImageKind): Promise<Blob> {
  const problem = imageInputProblem(file, kind);
  if (problem) throw new Error(problem);
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Couldn't read that image."));
      img.src = url;
    });
    const limits = IMAGE_LIMITS[kind];
    let size = imageDimensions(image.naturalWidth, image.naturalHeight, limits.side);
    const cropSide = Math.min(image.naturalWidth, image.naturalHeight);
    if (kind === "avatar") size = { width: Math.min(256, cropSide), height: Math.min(256, cropSide) };
    const canvas = document.createElement("canvas");
    for (let attempt = 0; attempt < 7; attempt++) {
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser couldn't prepare the image.");
      if (kind === "avatar") {
        context.drawImage(image, (image.naturalWidth - cropSide) / 2, (image.naturalHeight - cropSide) / 2,
          cropSide, cropSide, 0, 0, size.width, size.height);
      } else context.drawImage(image, 0, 0, size.width, size.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        (value) => value ? resolve(value) : reject(new Error("Couldn't prepare the image.")),
        "image/webp", Math.max(0.55, limits.quality - attempt * 0.05),
      ));
      // Browsers without WebP encoding return PNG; preserve its real MIME type.
      if (blob.size <= limits.bytes) return blob;
      size = { width: Math.max(1, Math.round(size.width * 0.8)), height: Math.max(1, Math.round(size.height * 0.8)) };
    }
    throw new Error("This image is still too large after compression. Choose a simpler or smaller image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function compressedDataUrl(file: File, kind: ImageKind): Promise<string> {
  const blob = await compressImage(file, kind);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Couldn't prepare the logo."));
    reader.onerror = () => reject(new Error("Couldn't prepare the logo."));
    reader.readAsDataURL(blob);
  });
}

export const compressLogo = (file: File) => compressedDataUrl(file, "logo");
export const compressAvatar = (file: File) => compressedDataUrl(file, "avatar");
export const compressDesignAsset = (file: File) => compressImage(file, "design");