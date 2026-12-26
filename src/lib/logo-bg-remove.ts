/**
 * Removes a plain white or solid-colored background from a logo data URL / image URL
 * using corner-seeded flood-fill (mirrors StampPass 1.4.0 logo background cleanup).
 * Pure client-side HTML5 Canvas — returns a transparent PNG data URL.
 */
export async function removeSolidLogoBackground(
  src: string,
  tolerance = 36,
): Promise<string> {
  if (typeof document === "undefined") return src;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not load logo image for background removal."));
    el.src = src;
  });

  const maxSide = 512;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Sample average of the four corners as the background colour.
  const corners = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let br = 0;
  let bg = 0;
  let bb = 0;
  let count = 0;
  for (const [cx, cy] of corners) {
    const idx = (cy! * w + cx!) * 4;
    if (data[idx + 3]! > 200) {
      br += data[idx]!;
      bg += data[idx + 1]!;
      bb += data[idx + 2]!;
      count++;
    }
  }
  if (count === 0) return src;
  br = Math.round(br / count);
  bg = Math.round(bg / count);
  bb = Math.round(bb / count);

  const tolSq = tolerance * tolerance * 3;
  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    stack.push(p);
  };

  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }

  while (stack.length > 0) {
    const p = stack.pop()!;
    const i = p * 4;
    const a = data[i + 3]!;
    if (a < 20) continue;
    const dr = data[i]! - br;
    const dg = data[i + 1]! - bg;
    const db = data[i + 2]! - bb;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      data[i + 3] = 0;
      const x = p % w;
      const y = (p - x) / w;
      push(x + 1, y);
      push(x - 1, y);
      push(x, y + 1);
      push(x, y - 1);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL("image/png");
}
