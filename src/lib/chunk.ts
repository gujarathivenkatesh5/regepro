/** Splits an array into fixed-size chunks (default 40 keeps UUID `.in(...)` queries safely below Nginx/PostgREST 4 KB URI limits). */
export function chunkIds<T>(items: readonly T[], size = 40): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}
