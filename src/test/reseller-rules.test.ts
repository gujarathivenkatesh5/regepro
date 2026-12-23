import { describe, expect, it } from "vitest";
import {
  buildResellerPitch,
  calculateResellerEconomics,
  domainVerificationRecords,
  normalizeCustomDomain,
  pipelineSummary,
} from "@/lib/reseller-rules";

describe("SaaS white-label reseller rules", () => {
  it("normalizes and validates custom domains strictly", () => {
    expect(normalizeCustomDomain("https://APP.AgencyBrand.com/login")).toEqual({
      ok: true,
      domain: "app.agencybrand.com",
    });
    expect(normalizeCustomDomain("")).toEqual({ ok: true, domain: "" });
    expect(normalizeCustomDomain("localhost").ok).toBe(false);
    expect(normalizeCustomDomain("127.0.0.1").ok).toBe(false);
    expect(normalizeCustomDomain("agency.local").ok).toBe(false);
    expect(normalizeCustomDomain("not a domain").ok).toBe(false);
  });

  it("generates TXT and CNAME verification records", () => {
    const def = domainVerificationRecords("app.mybrand.com", "rgp-verify-abc123");
    expect(def[1]?.value).toBe("reviewgeniepro.in");

    const recs = domainVerificationRecords("app.mybrand.com", "rgp-verify-abc123", "reviewgeniepro.app");
    expect(recs).toHaveLength(2);
    expect(recs[0]?.type).toBe("TXT");
    expect(recs[0]?.host).toBe("_rgp-verify.app.mybrand.com");
    expect(recs[0]?.value).toBe("rgp-verify-abc123");
    expect(recs[1]?.type).toBe("CNAME");
    expect(recs[1]?.value).toBe("reviewgeniepro.app");
  });

  it("calculates reseller MRR, margin, ARR, and seat utilization accurately", () => {
    const econ = calculateResellerEconomics({
      retailMonthlyPaise: 149900,
      wholesaleMonthlyPaise: 29900,
      activeClients: 10,
      seatLimit: 25,
    });
    expect(econ.grossMrrPaise).toBe(1499000);
    expect(econ.wholesaleCostPaise).toBe(299000);
    expect(econ.netProfitMrrPaise).toBe(1200000);
    expect(econ.projectedArrPaise).toBe(14400000);
    expect(econ.unitProfitPaise).toBe(120000);
    expect(econ.marginPercent).toBe(80.1);
    expect(econ.seatsUsed).toBe(10);
    expect(econ.seatsRemaining).toBe(15);
    expect(econ.utilizationPercent).toBe(40);
  });

  it("summarizes reseller sales pipeline MRR and win rate", () => {
    const summary = pipelineSummary([
      { stage: "prospect", estimated_mrr_paise: 100000 },
      { stage: "trial", estimated_mrr_paise: 200000 },
      { stage: "won", estimated_mrr_paise: 150000 },
      { stage: "lost", estimated_mrr_paise: 50000 },
    ]);
    expect(summary.totalLeads).toBe(4);
    expect(summary.openMrrPaise).toBe(300000);
    expect(summary.wonMrrPaise).toBe(150000);
    expect(summary.winRatePercent).toBe(50);
  });

  it("builds tailored white-label outreach pitches", () => {
    const pitch = buildResellerPitch({
      agencyName: "RankBoost Media",
      businessName: "Spice Garden",
      city: "Hyderabad",
      category: "Restaurant",
      monthlyPricePaise: 149900,
      contactName: "Arjun",
    });
    expect(pitch.subject).toContain("Spice Garden");
    expect(pitch.subject).toContain("RankBoost Media");
    expect(pitch.body).toContain("Hi Arjun,");
    expect(pitch.body).toContain("Hyderabad");
    expect(pitch.whatsappText).toContain("RankBoost Media");
  });
});
