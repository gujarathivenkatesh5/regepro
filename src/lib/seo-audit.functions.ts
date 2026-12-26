import { BUSINESS_ID_RE } from "@/lib/business-id";
// Website audit: fetches up to 25 pages of a public site (robots.txt respected, private addresses blocked,
// size and time limits), stores findings, and turns each problem into a Repair Centre item.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requirePermission } from "./perm.server";
import { analyzeHtml, auditScore, isPublicHttpUrl, pageFindings, robotsAllows, siteFindings, type Finding, type PageFacts } from "./seo-audit";

const MAX_PAGES = 25;
const MAX_BYTES = 2_000_000;
const UA = "BusinessGrowthOS-Audit/1.0 (+site audit requested by the business owner)";

async function get(url: string, timeoutMs = 8000): Promise<{ status: number; text: string; ms: number; finalUrl: string } | null> {
  if (!isPublicHttpUrl(url)) return null;
  const started = Date.now();
  try {
    let current = url;
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetch(current, { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,text/plain;q=0.8" }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const next = new URL(res.headers.get("location")!, current).toString();
        if (!isPublicHttpUrl(next)) return null;
        current = next; continue;
      }
      const reader = res.body?.getReader();
      let size = 0; const chunks: Uint8Array[] = [];
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          size += value.length; chunks.push(value);
          if (size > MAX_BYTES) { await reader.cancel(); break; }
        }
      }
      const buf = new Uint8Array(size); let off = 0;
      for (const c of chunks) { buf.set(c.subarray(0, Math.min(c.length, size - off)), off); off += c.length; if (off >= size) break; }
      return { status: res.status, text: new TextDecoder().decode(buf), ms: Date.now() - started, finalUrl: current };
    }
    return null;
  } catch { return null; }
}

/** The homepage must show the business's name or phone before more pages are fetched, so the checker cannot be pointed at someone else's site. */
function siteMentionsBusiness(html: string, marks: { name: string; phones: string[] }): boolean {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").toLowerCase().replace(/\s+/g, " ");
  const name = marks.name.toLowerCase().replace(/\s+/g, " ").trim();
  if (name.length >= 3 && text.includes(name)) return true;
  const digits = html.replace(/\D/g, "");
  return marks.phones.some((p) => { const d = p.replace(/\D/g, "").slice(-10); return d.length >= 8 && digits.includes(d); });
}

export const runSeoAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), url: z.string().trim().max(300), maxPages: z.number().int().min(1).max(MAX_PAGES).default(10) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await requirePermission(sb, data.businessId, "seo.manage", context.userId);
    const [owner, isMaster] = await Promise.all([
      sb.rpc("can_manage_business", { _business_id: data.businessId }),
      sb.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (isMaster.data !== true && (owner.error || owner.data !== true)) throw new Error("Only the business owner can run website checks.");
    let start = data.url;
    if (!/^https?:\/\//i.test(start)) start = `https://${start}`;
    if (!isPublicHttpUrl(start)) throw new Error("Enter a public website address, like https://yourbusiness.com");
    // Audits only run on the website saved in this business's profile, never on a site the caller names.
    const { data: biz } = await sb.from("businesses").select("website, name, phone, whatsapp").eq("id", data.businessId).maybeSingle();
    const b = (biz ?? {}) as { name?: string | null; phone?: string | null; whatsapp?: string | null };
    const ownerMarks = { name: String(b.name ?? ""), phones: [b.phone, b.whatsapp].map((v) => String(v ?? "")) };
    const host = (u: string) => { try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
    const saved = host(String((biz as { website?: string } | null)?.website ?? "").trim());
    if (!saved) throw new Error("Add your website in the business profile first, then run the check.");
    if (host(start) !== saved) throw new Error("You can only check the website saved in your business profile.");
    try { const { assertPublicHost } = await import("./ai-providers.server"); await assertPublicHost(new URL(start).hostname); } catch { throw new Error("That website address isn't allowed."); }
    const { count } = await sb.from("seo_audits" as never).select("id", { count: "exact", head: true }).eq("business_id", data.businessId).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 5) throw new Error("You can run 5 audits an hour. Please try again later.");
    const { data: row, error } = await sb.from("seo_audits" as never).insert({ business_id: data.businessId, url: start, status: "running" } as never).select("id").single();
    if (error) throw new Error(error.message);
    const auditId = (row as { id: string }).id;
    try {
      const origin = new URL(start).origin;
      const [robots, sitemap] = await Promise.all([get(`${origin}/robots.txt`, 5000), get(`${origin}/sitemap.xml`, 5000)]);
      const robotsTxt = robots && robots.status < 400 ? robots.text : "";
      const queue = [start]; const seen = new Set<string>(); const pages: PageFacts[] = [];
      while (queue.length && pages.length < data.maxPages) {
        const url = queue.shift()!;
        const key = url.replace(/\/$/, "");
        if (seen.has(key)) continue;
        seen.add(key);
        if (robotsTxt && !robotsAllows(robotsTxt, new URL(url).pathname)) continue;
        const r = await get(url);
        if (!r) { if (pages.length === 0) throw new Error("Couldn't open that website. Check the address and that it is online."); continue; }
        if (pages.length === 0 && !siteMentionsBusiness(r.text, ownerMarks)) throw new Error("We couldn't confirm this website belongs to your business. Make sure your homepage shows your business name or phone number.");
        const facts = analyzeHtml(r.finalUrl, r.text, r.status, r.ms);
        pages.push(facts);
        for (const l of facts.internalLinks) if (!/\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|mp3|css|js|xml)(\?|$)/i.test(l) && queue.length < 200) queue.push(l);
      }
      const titles = new Map<string, number>();
      for (const p of pages) if (p.title) titles.set(p.title, (titles.get(p.title) ?? 0) + 1);
      const findings: Finding[] = [
        ...siteFindings({ robotsTxt: !!robotsTxt, sitemap: !!sitemap && sitemap.status < 400 && /<(urlset|sitemapindex)/i.test(sitemap.text), duplicateTitles: [...titles].filter(([, n]) => n > 1).map(([t]) => t) }),
        ...pages.flatMap(pageFindings),
      ];
      const score = auditScore(findings);
      const high = findings.filter((f) => f.severity === "high").length;
      const summary = `${pages.length} page(s) checked · ${findings.length} issue(s), ${high} serious · score ${score}/100`;
      const upd = await sb.from("seo_audits" as never).update({ status: "done", score, pages_checked: pages.length, findings: findings.slice(0, 400), summary } as never).eq("id", auditId);
      if (upd.error) throw new Error("Couldn't save the SEO audit results. Please try again.");
      // One repair item per distinct problem (title), skipping ones already open from earlier audits.
      const { data: open } = await sb.from("repair_items" as never).select("title").eq("business_id", data.businessId).in("status", ["open", "approved"]);
      const have = new Set(((open ?? []) as { title: string }[]).map((o) => o.title));
      const grouped = new Map<string, Finding & { count: number }>();
      for (const f of findings) { const g = grouped.get(f.title); if (g) g.count++; else grouped.set(f.title, { ...f, count: 1 }); }
      const items = [...grouped.values()].filter((g) => !have.has(g.title)).slice(0, 60).map((g) => ({
        business_id: data.businessId, source: "audit", audit_id: auditId, title: g.title.slice(0, 200),
        detail: `${g.detail}${g.count > 1 ? ` (on ${g.count} pages)` : g.url ? ` (${g.url})` : ""}`.slice(0, 2000), category: g.category, severity: g.severity, fix: g.fix.slice(0, 2000),
      }));
      if (items.length) {
        const ins = await sb.from("repair_items" as never).insert(items as never);
        if (ins.error) throw new Error("Couldn't save the SEO repair items. Please try again.");
      }
      return { auditId, score, pages: pages.length, findings: findings.length, newRepairItems: items.length };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Audit failed";
      await sb.from("seo_audits" as never).update({ status: "failed", error: msg.slice(0, 500) } as never).eq("id", auditId);
      throw new Error(msg);
    }
  });
