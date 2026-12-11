import { useId } from "react";
import { BRAND } from "@/lib/brand";

/** Official ReviewGeniePro icon (chat bubble, star, growth arrow) drawn from the brand SVG. */
export function LogoMark({ className = "size-8", title }: { className?: string; title?: string }) {
  const g = `rgp-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="18 25 250 250" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs><linearGradient id={g} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={BRAND.colors.cyan} /><stop offset="100%" stopColor={BRAND.colors.blue} /></linearGradient></defs>
      <rect x="18" y="25" width="250" height="250" rx="64" fill={`url(#${g})`} />
      <rect x="57" y="65" width="172" height="139" rx="35" fill={BRAND.colors.navy} />
      <path d="M91 180v49l58-49H91z" fill={BRAND.colors.navy} />
      <path d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z" fill={BRAND.colors.cyan} />
      <path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#FFFFFF" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M194 119l20-7-3 21" fill="none" stroke="#FFFFFF" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
