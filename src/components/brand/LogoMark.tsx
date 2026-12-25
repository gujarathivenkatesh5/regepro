import { useId } from "react";
import { BRAND } from "@/lib/brand";

export type LogoMarkVariant = "theme" | "brand" | "mono";

/**
 * Official ReviewGeniePro icon (chat bubble, star, growth arrow).
 * - `theme` (default): adapts automatically to every Light/Dark mode and colour palette via CSS tokens.
 * - `brand`: fixed cyan-to-blue gradient and navy bubble for brand-locked surfaces.
 * - `mono`: single-colour cutout using `currentColor` for print, stamps, or tinted headers.
 */
export function LogoMark({
  className = "size-8",
  title,
  variant = "theme",
}: {
  className?: string;
  title?: string;
  variant?: LogoMarkVariant;
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `rgp-g-${uid}`;
  const maskId = `rgp-m-${uid}`;

  if (variant === "brand") {
    return (
      <svg
        viewBox="18 25 250 250"
        className={className}
        role={title ? "img" : undefined}
        aria-hidden={title ? undefined : true}
        aria-label={title}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={BRAND.colors.cyan} />
            <stop offset="100%" stopColor={BRAND.colors.blue} />
          </linearGradient>
        </defs>
        <rect x="18" y="25" width="250" height="250" rx="64" fill={`url(#${gradId})`} />
        <rect x="57" y="65" width="172" height="139" rx="35" fill={BRAND.colors.navy} />
        <path d="M91 180v49l58-49H91z" fill={BRAND.colors.navy} />
        <path d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z" fill={BRAND.colors.cyan} />
        <path d="M111 181l34-32 24 21 44-51" fill="none" stroke={BRAND.colors.white} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M194 119l20-7-3 21" fill="none" stroke={BRAND.colors.white} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (variant === "mono") {
    return (
      <svg
        viewBox="18 25 250 250"
        className={className}
        role={title ? "img" : undefined}
        aria-hidden={title ? undefined : true}
        aria-label={title}
      >
        <defs>
          <mask id={maskId}>
            <rect x="18" y="25" width="250" height="250" rx="64" fill="#fff" />
            <rect x="57" y="65" width="172" height="139" rx="35" fill="#000" />
            <path d="M91 180v49l58-49H91z" fill="#000" />
            <path d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z" fill="#fff" />
            <path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#000" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M194 119l20-7-3 21" fill="none" stroke="#000" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M194 119l20-7-3 21" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
          </mask>
        </defs>
        <rect x="18" y="25" width="250" height="250" rx="64" fill="currentColor" mask={`url(#${maskId})`} />
      </svg>
    );
  }

  return (
    <svg
      viewBox="18 25 250 250"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect
        x="18"
        y="25"
        width="250"
        height="250"
        rx="64"
        style={{ fill: "var(--primary)" }}
      />
      <rect
        x="57"
        y="65"
        width="172"
        height="139"
        rx="35"
        style={{ fill: "var(--primary-foreground)" }}
      />
      <path d="M91 180v49l58-49H91z" style={{ fill: "var(--primary-foreground)" }} />
      <path
        d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z"
        style={{ fill: "var(--primary)" }}
      />
      <path
        d="M111 181l34-32 24 21 44-51"
        fill="none"
        strokeWidth="25"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: "var(--primary-foreground)" }}
      />
      <path
        d="M194 119l20-7-3 21"
        fill="none"
        strokeWidth="25"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: "var(--primary-foreground)" }}
      />
      <path
        d="M111 181l34-32 24 21 44-51"
        fill="none"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: "var(--primary)" }}
      />
      <path
        d="M194 119l20-7-3 21"
        fill="none"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: "var(--primary)" }}
      />
    </svg>
  );
}
