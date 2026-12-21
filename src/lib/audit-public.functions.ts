// Public, SSRF-safe single-page Local Presence & Google Review Readiness audit.
// Reuses pure HTML analysis rules from src/lib/seo-audit.ts and public host checks from src/lib/ai-providers.server.ts.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { analyzeHtml, auditScore, isPublicHttpUrl, pageFindings, type Finding } from "./seo-audit";

const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 6_000;
const UA = "ReviewGeniePro-PresenceCheck/1.0 (+free public audit)";

const inputSchema = z.object({
  businessName: z.string().trim().min(2, "Enter your business name").max(120),
  city: z.string().trim().max(100).default(""),
  category: z.string().trim().max(80).default(""),
  website: z.string().trim().max(300).default(""),
  reviewCount: z.number().int().min(0).max(1_000_000).default(0),
  rating: z.number().min(0).max(5).default(0),
});

export type PresenceCheckResult = {
  overallScore: number;
  reviewScore: number;
  websiteScore: number | null;
  websiteChecked: boolean;
  websiteError: string | null;
  websiteUrl: string | null;
  findings: Finding[];
  checklist: { label: string; ok: boolean; tip: string }[];
  projection: {
    currentReviews: number;
    currentRating: number;
    projectedReviews90d: number;
    projectedMonthlyReviews: number;
    projectedRating90d: number;
  };
};

async function fetchPublicHomepage(rawUrl: string): Promise<{ url: string; html: string; status: number; ms: number }> {
  let current = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  if (!isPublicHttpUrl(current)) throw new Error("Enter a public website address like https://yourbusiness.com");
  const { assertPublicHost } = await import("./ai-providers.server");
  const started = Date.now();
  for (let hop = 0; hop < 3; hop++) {
    const parsed = new URL(current);
    await assertPublicHost(parsed.hostname);
    const res = await fetch(current, {
      redirect: "manual",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = new URL(res.headers.get("location")!, current).toString();
      if (!isPublicHttpUrl(next)) throw new Error("Website redirected to a private or unsupported address.");
      current = next;
      continue;
    }
    const reader = res.body?.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        size += value.length;
        chunks.push(value);
        if (size > MAX_BYTES) {
          await reader.cancel();
          break;
        }
      }
    }
    const buf = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      buf.set(c.subarray(0, Math.min(c.length, size - off)), off);
      off += c.length;
      if (off >= size) break;
    }
    return { url: current, html: new TextDecoder().decode(buf), status: res.status, ms: Date.now() - started };
  }
  throw new Error("Website redirected too many times.");
}

function computeReviewScore(reviewCount: number, rating: number): number {
  const countPoints = Math.min(50, Math.round((Math.log10(reviewCount + 1) / Math.log10(251)) * 50));
  const ratingPoints = rating > 0 ? Math.min(50, Math.round((rating / 5) * 50)) : 0;
  return Math.max(0, Math.min(100, countPoints + ratingPoints));
}

function computeProjection(reviewCount: number, rating: number) {
  // Conservative benchmark for local businesses adopting QR + AI-assisted review collection.
  const monthlyAdded = reviewCount < 25 ? 18 : reviewCount < 100 ? 28 : 40;
  const added90d = monthlyAdded * 3;
  const projectedReviews90d = reviewCount + added90d;
  const effectiveCurrent = rating > 0 ? rating : 4.2;
  const expectedNewRating = 4.7;
  const projectedRating90d = Math.min(
    4.9,
    Math.round(((reviewCount * effectiveCurrent + added90d * expectedNewRating) / Math.max(1, projectedReviews90d)) * 10) / 10,
  );
  return {
    currentReviews: reviewCount,
    currentRating: rating,
    projectedReviews90d,
    projectedMonthlyReviews: monthlyAdded,
    projectedRating90d,
  };
}

export const runPublicPresenceAudit = createServerFn({ method: "POST" })
  .inputValidator((d: z.input<typeof inputSchema>) => inputSchema.parse(d))
  .handler(async ({ data }): Promise<PresenceCheckResult> => {
    const reviewScore = computeReviewScore(data.reviewCount, data.rating);
    const projection = computeProjection(data.reviewCount, data.rating);
    let websiteScore: number | null = null;
    let websiteChecked = false;
    let websiteError: string | null = null;
    let websiteUrl: string | null = null;
    let findings: Finding[] = [];

    if (data.website.trim()) {
      try {
        const { getRequestIP } = await import("@tanstack/react-start/server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
        const visitor = crypto.createHash("sha256").update(`public-audit:${ip}`).digest("hex");
        const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
          _visitor: visitor,
          _action: "public-audit",
          _limit: 10,
          _minutes: 10,
        });
        if (allowed.error) {
          console.error("[runPublicPresenceAudit] rate limit error", allowed.error);
          websiteError = "Website check is temporarily unavailable. Please try again.";
        } else if (!allowed.data) {
          websiteError = "Too many website checks right now. Please wait a few minutes.";
        } else {
          const fetched = await fetchPublicHomepage(data.website.trim());
          const facts = analyzeHtml(fetched.url, fetched.html, fetched.status, fetched.ms);
          findings = pageFindings(facts);
          websiteScore = auditScore(findings);
          websiteChecked = true;
          websiteUrl = fetched.url;
        }
      } catch (e) {
        websiteError = e instanceof Error ? e.message : "Could not reach that website right now.";
      }
    }

    const overallScore =
      websiteScore !== null ? Math.round(reviewScore * 0.55 + websiteScore * 0.45) : reviewScore;

    const hasHttps = websiteChecked && !!websiteUrl?.startsWith("https://");
    const hasLocalSchema = findings.every((f) => f.category !== "Structured data");
    const hasMobileTag = findings.every((f) => f.category !== "Mobile");

    const checklist = [
      {
        label: "Strong Google review volume (50+ reviews)",
        ok: data.reviewCount >= 50,
        tip: data.reviewCount >= 50 ? "Great base! Keep fresh weekly reviews flowing with table/counter QR codes." : "Place a QR review stand at billing and send a WhatsApp follow-up link after every visit.",
      },
      {
        label: "Healthy star rating (4.3+ stars)",
        ok: data.rating >= 4.3,
        tip: data.rating >= 4.3 ? "Above the local trust threshold where customers compare options." : "Route unhappy feedback to a private inbox so issues are fixed fast while happy customers post publicly.",
      },
      {
        label: "Active website checked over HTTPS",
        ok: hasHttps,
        tip: websiteChecked ? (hasHttps ? "Your site serves over secure HTTPS." : "Switch your website to HTTPS so visitors and Google trust it.") : "Add a mobile-friendly landing page or website linked from your Google Business Profile.",
      },
      {
        label: "Mobile-friendly page setup",
        ok: websiteChecked && hasMobileTag,
        tip: websiteChecked && hasMobileTag ? "Mobile viewport tag detected." : "Most local searches happen on phones — ensure your landing page has a proper mobile viewport.",
      },
      {
        label: "LocalBusiness structured data (schema)",
        ok: websiteChecked && hasLocalSchema,
        tip: websiteChecked && hasLocalSchema ? "Structured data detected for search engines." : "Add LocalBusiness JSON-LD schema so Google reads your name, city, hours, and phone clearly.",
      },
    ];

    return {
      overallScore,
      reviewScore,
      websiteScore,
      websiteChecked,
      websiteError,
      websiteUrl,
      findings: findings.slice(0, 12),
      checklist,
      projection,
    };
  });
