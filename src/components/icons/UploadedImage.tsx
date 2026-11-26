import { useState } from "react";
import { AppIcon } from "@/components/icons/AppIcon";
import type { IconCategory } from "@/lib/icon-registry";

export type ImageVariant = "logo" | "product" | "photo" | "banner";

/**
 * Displays actual uploaded images (PNG/JPG/WebP/data URLs) without distortion.
 * - Logos and products use object-contain so nothing is cropped or stretched.
 * - Photos and banners use object-cover with centered positioning.
 * - Missing or broken images fall back to a theme-aware SVG icon (never an emoji).
 */
export function UploadedImage({
  src, alt, variant = "photo", fallbackIcon = "nav.dashboard", fallbackCategory, className = "", imgClassName = "",
}: {
  src: string | null | undefined;
  alt: string;
  variant?: ImageVariant;
  fallbackIcon?: string;
  fallbackCategory?: IconCategory;
  className?: string;
  imgClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const fit = variant === "logo" || variant === "product" ? "object-contain p-1" : "object-cover";

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center overflow-hidden bg-muted/60 text-muted-foreground ${className}`} role="img" aria-label={alt}>
        <AppIcon id={fallbackIcon} {...(fallbackCategory ? { category: fallbackCategory } : {})} size={24} />
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-center overflow-hidden ${className}`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`h-full w-full object-center ${fit} ${imgClassName}`}
      />
    </div>
  );
}