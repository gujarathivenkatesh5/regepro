import { useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Check, Copy, Download, Instagram, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { invitationOrigin } from "@/lib/public-origin";
import { readableTextOn } from "@/lib/theme";

const SOURCES = [
  { id: "poster", label: "Poster" },
  { id: "table_tent", label: "Table tent" },
  { id: "story", label: "Instagram story" },
  { id: "website", label: "Website widget" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "email", label: "Email" },
] as const;

function esc(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEmbedWidgets(opts: {
  businessName: string;
  headline: string;
  url: string;
  accent: string;
}) {
  const accent = /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#1C2AC8";
  const ink = readableTextOn(accent);
  const font = "font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
  const cta = "Get our loyalty card";
  const link = (style: string, inside: string) =>
    `<a href="${esc(opts.url)}" target="_blank" rel="noopener" style="${style}">${inside}</a>`;

  return [
    {
      id: "card",
      label: "Card",
      html: link(
        `display:block;max-width:340px;border-radius:16px;overflow:hidden;background:${accent};color:${ink};text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.18);${font}`,
        `<span style="display:block;padding:16px 18px 6px;font-weight:700;font-size:16px">${esc(opts.businessName)}</span>` +
          `<span style="display:block;padding:0 18px 16px;font-size:14px;opacity:.92">${esc(opts.headline)} &rarr;</span>`,
      ),
    },
    {
      id: "button",
      label: "Button",
      html: link(
        `display:inline-block;padding:12px 22px;border-radius:10px;background:${accent};color:${ink};font-weight:600;font-size:15px;text-decoration:none;${font}`,
        esc(cta),
      ),
    },
    {
      id: "outline",
      label: "Outline",
      html: link(
        `display:inline-block;padding:10px 20px;border-radius:10px;border:2px solid ${accent};color:${accent};background:transparent;font-weight:600;font-size:15px;text-decoration:none;${font}`,
        esc(cta),
      ),
    },
    {
      id: "banner",
      label: "Banner",
      html: link(
        `display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 20px;border-radius:12px;background:#1A1B24;color:#FFFFFF;text-decoration:none;font-size:14px;${font}`,
        `<span><strong>${esc(opts.businessName)}</strong> &middot; ${esc(opts.headline)}</span>` +
          `<span style="padding:8px 14px;border-radius:8px;background:${accent};color:${ink};font-weight:600;white-space:nowrap">Join</span>`,
      ),
    },
    {
      id: "corner",
      label: "Corner",
      html: link(
        `position:fixed;right:20px;bottom:20px;z-index:2147483000;display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;background:${accent};color:${ink};font-weight:600;font-size:14px;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.25);${font}`,
        `&#9733; ${esc(cta)}`,
      ),
    },
  ];
}

async function downloadStoryPng(opts: {
  businessName: string;
  programName: string;
  headline: string;
  url: string;
  accent: string;
  logoUrl?: string | null;
}) {
  const w = 1080;
  const h = 1920;
  const accent = /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#1C2AC8";
  const ink = readableTextOn(accent);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable in this browser.");

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, "#12131B");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative rings
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 3;
  for (let r = 240; r <= 720; r += 160) {
    ctx.beginPath();
    ctx.arc(w / 2, 420, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Optional logo card
  if (opts.logoUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => res(el);
        el.onerror = rej;
        el.src = opts.logoUrl!;
      });
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.beginPath();
      ctx.roundRect(w / 2 - 110, 170, 220, 220, 44);
      ctx.fill();
      const ratio = Math.min(180 / img.naturalWidth, 180 / img.naturalHeight);
      const iw = img.naturalWidth * ratio;
      const ih = img.naturalHeight * ratio;
      ctx.drawImage(img, w / 2 - iw / 2, 280 - ih / 2, iw, ih);
    } catch {
      // Skip logo if cross-origin prevents canvas export.
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = ink === "#000000" ? "#FFFFFF" : ink;
  ctx.font = "600 44px system-ui, -apple-system, sans-serif";
  ctx.fillText(opts.businessName.slice(0, 32), w / 2, 480);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 68px system-ui, -apple-system, sans-serif";
  const words = opts.headline.slice(0, 80).split(/\s+/);
  let line = "";
  let y = 620;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 860 && line) {
      ctx.fillText(line, w / 2, y);
      line = word;
      y += 84;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, w / 2, y);

  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.font = "500 38px system-ui, -apple-system, sans-serif";
  ctx.fillText(opts.programName.slice(0, 42), w / 2, y + 72);

  // White QR tile
  const qrUrl = await QRCode.toDataURL(opts.url, { width: 520, margin: 2, errorCorrectionLevel: "M" });
  const qrImg = await new Promise<HTMLImageElement>((res, rej) => {
    const el = new Image();
    el.onload = () => res(el);
    el.onerror = rej;
    el.src = qrUrl;
  });
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(w / 2 - 280, 960, 560, 560, 42);
  ctx.fill();
  ctx.drawImage(qrImg, w / 2 - 245, 995, 490, 490);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 42px system-ui, -apple-system, sans-serif";
  ctx.fillText("Scan to collect your loyalty card", w / 2, 1620);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = "500 30px system-ui, -apple-system, sans-serif";
  ctx.fillText("Powered by ReviewGeniePro", w / 2, 1810);

  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${opts.businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "loyalty"}-story.png`;
  a.click();
}

/** StampPass 1.4.0 Share Kit: 1080×1920 Instagram Story image + 5 website embed widgets + ?src= links. */
export function CardShareKit({
  businessName,
  programId,
  programName,
  reward,
  accentColor,
  logoUrl,
}: {
  businessName: string;
  programId: string;
  programName: string;
  reward: string;
  accentColor: string;
  logoUrl?: string | null;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyStory, setBusyStory] = useState(false);

  const origin =
    typeof window !== "undefined" ? invitationOrigin() : "https://reviewgeniepro.in";
  const joinUrl = (src: string) => `${origin}/join/${programId}?src=${encodeURIComponent(src)}`;
  const headline = reward ? `Collect stamps for ${reward}` : `Join ${programName}`;
  const widgets = buildEmbedWidgets({
    businessName,
    headline,
    url: joinUrl("website"),
    accent: accentColor,
  });

  function trackKitShare(channel: string) {
    void recordLoyaltyShareEvent({
      data: { programId, event: "share_click", channel, source: channel },
    }).catch(() => undefined);
  }

  function copy(id: string, text: string, msg: string) {
    trackKitShare(id.replace(/^(src-|story-)/, ""));
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedId(id);
        toast.success(msg);
        window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
      })
      .catch(() => toast.error("Could not copy automatically. Select and copy manually."));
  }

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/60 p-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Instagram className="size-4 text-primary" aria-hidden /> Instagram Story Graphic (1080×1920)
          </p>
          <p className="text-xs text-muted-foreground">
            Includes your brand colour, headline, and live QR tracked with <code className="font-mono">?src=story</code>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="hero"
            disabled={busyStory}
            onClick={() => {
              trackKitShare("story_png");
              setBusyStory(true);
              void downloadStoryPng({
                businessName,
                programName,
                headline,
                url: joinUrl("story"),
                accent: accentColor,
                logoUrl: logoUrl ?? null,
              })
                .then(() => toast.success("Instagram Story PNG downloaded"))
                .catch((e) => toast.error(e instanceof Error ? e.message : "Could not generate image"))
                .finally(() => setBusyStory(false));
            }}
          >
            <Download className="size-4" /> {busyStory ? "Generating…" : "Download Story PNG"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => copy("story-link", joinUrl("story"), "Story link copied")}
          >
            {copiedId === "story-link" ? <Check className="size-4" /> : <Link2 className="size-4" />} Copy story link
          </Button>
        </div>
      </div>

      <div className="grid gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Tracked Join Links (by Channel)
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SOURCES.map((s) => (
            <div
              key={s.id}
              className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
            >
              <span className="truncate font-medium">{s.label}</span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 px-2"
                onClick={() => copy(`src-${s.id}`, joinUrl(s.id), `${s.label} link copied`)}
              >
                {copiedId === `src-${s.id}` ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} Copy
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          5 Website Embed Widgets (No scripts required)
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map((w) => (
            <div
              key={w.id}
              className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{w.label}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2"
                  onClick={() => copy(`w-${w.id}`, w.html, `${w.label} HTML copied`)}
                >
                  {copiedId === `w-${w.id}` ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} Copy HTML
                </Button>
              </div>
              <pre className="max-h-20 overflow-x-auto rounded-md bg-surface-alt p-2 font-mono text-[10px] leading-relaxed text-muted-foreground">
                {w.html}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
