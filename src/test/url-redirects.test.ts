import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyDeviceCategory,
  DEFAULT_REDIRECT_SETTINGS,
  exportRedirectsCsv,
  extractReferrerHost,
  isReservedSystemPath,
  matchRedirectRule,
  parseRedirectsCsv,
  simulateRedirect,
  validateRedirectRule,
  type RedirectDomainRecord,
  type UrlRedirectRule,
} from "@/lib/url-redirects";

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

const PLATFORM_DOMAINS: RedirectDomainRecord[] = [
  {
    id: "d1",
    domain: "reviewgeniepro.app",
    scope: "platform",
    business_id: null,
    path_prefix: "/",
    allow_external_destinations: true,
    verified: true,
    max_redirects: 50000,
    notes: "",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "d2",
    domain: "shop.acme.com",
    scope: "business",
    business_id: "BIZ123",
    path_prefix: "/",
    allow_external_destinations: false,
    verified: true,
    max_redirects: 500,
    notes: "",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "d3",
    domain: "unverified.acme.com",
    scope: "business",
    business_id: "BIZ123",
    path_prefix: "/",
    allow_external_destinations: false,
    verified: false,
    max_redirects: 500,
    notes: "",
    created_at: "2026-01-01T00:00:00Z",
  },
];

const mkRule = (overrides: Partial<UrlRedirectRule>): UrlRedirectRule => ({
  id: overrides.id ?? "r1",
  business_id: overrides.business_id ?? null,
  source_domain: overrides.source_domain ?? "reviewgeniepro.app",
  source_path: overrides.source_path ?? "/old-page",
  destination_url: overrides.destination_url ?? "/new-page",
  status_code: overrides.status_code ?? 301,
  match_type: overrides.match_type ?? "exact",
  preserve_query: overrides.preserve_query ?? true,
  normalize_trailing_slash: overrides.normalize_trailing_slash ?? true,
  case_sensitive: overrides.case_sensitive ?? false,
  allow_external: overrides.allow_external ?? false,
  enabled: overrides.enabled ?? true,
  priority: overrides.priority ?? 100,
  visits_count: overrides.visits_count ?? 0,
  error_count: overrides.error_count ?? 0,
  notes: overrides.notes ?? "",
  created_at: overrides.created_at ?? "2026-01-01T00:00:00Z",
});

describe("URL redirect matching & specificity", () => {
  it("supports exact, prefix, wildcard, all 4 HTTP codes, query preservation & trailing slashes", () => {
    const rules: UrlRedirectRule[] = [
      mkRule({ id: "r1", source_path: "/old-page", destination_url: "/new-page", status_code: 301 }),
      mkRule({ id: "r2", source_path: "/offers/2025", destination_url: "/offers/2026", match_type: "prefix", status_code: 302 }),
      mkRule({ id: "r3", source_path: "/old-category/*", destination_url: "/new-category/*", match_type: "wildcard", status_code: 308 }),
      mkRule({ id: "r4", source_path: "/temp-form", destination_url: "/new-form", status_code: 307 }),
      mkRule({ id: "r5", source_path: "/disabled", destination_url: "/elsewhere", enabled: false }),
    ];

    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/old-page/", "?ref=qr")).toMatchObject({
      statusCode: 301,
      location: "/new-page?ref=qr",
    });
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/OLD-PAGE")).toMatchObject({
      statusCode: 301,
      location: "/new-page",
    });
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/offers/2025/summer", "?utm=email")).toMatchObject({
      statusCode: 302,
      location: "/offers/2026/summer?utm=email",
    });
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/old-category/shoes/red")).toMatchObject({
      statusCode: 308,
      location: "/new-category/shoes/red",
    });
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/temp-form")?.statusCode).toBe(307);
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/disabled")).toBeNull();
  });

  it("ranks exact > prefix > wildcard and respects case sensitivity", () => {
    const rules: UrlRedirectRule[] = [
      mkRule({ id: "w", source_path: "/blog/*", destination_url: "/news/*", match_type: "wildcard" }),
      mkRule({ id: "p", source_path: "/blog/2025", destination_url: "/archive/2025", match_type: "prefix" }),
      mkRule({ id: "e", source_path: "/blog/2025/launch", destination_url: "/launch", match_type: "exact" }),
      mkRule({ id: "c", source_path: "/CaseSensitive", destination_url: "/exact-case", case_sensitive: true }),
    ];
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/blog/2025/launch")?.location).toBe("/launch");
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/blog/2025/post")?.location).toBe("/archive/2025/post");
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/blog/intro")?.location).toBe("/news/intro");
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/casesensitive")).toBeNull();
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/CaseSensitive")?.location).toBe("/exact-case");
  });

  it("never overrides protected system routes even if present in rule list", () => {
    const rules = [
      mkRule({ id: "sys1", source_path: "/api/health", destination_url: "/evil" }),
      mkRule({ id: "sys2", source_path: "/auth", destination_url: "/evil" }),
      mkRule({ id: "sys3", source_path: "/lovable/email/auth/webhook", destination_url: "/evil" }),
      mkRule({ id: "sys4", source_path: "/admin", destination_url: "/evil" }),
    ];
    expect(isReservedSystemPath("/api/health")).toBe(true);
    expect(isReservedSystemPath("/auth")).toBe(true);
    expect(isReservedSystemPath("/lovable/email/auth/webhook")).toBe(true);
    expect(isReservedSystemPath("/manage/BIZ1")).toBe(true);
    expect(isReservedSystemPath("/_serverFn/abc")).toBe(true);
    expect(isReservedSystemPath("/old-page")).toBe(false);
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/api/health")).toBeNull();
    expect(matchRedirectRule(rules, "reviewgeniepro.app", "/auth")).toBeNull();
  });
});

describe("validation, security, domain isolation, loops & chains", () => {
  const platformCtx = {
    scope: "platform" as const,
    authorizedDomains: PLATFORM_DOMAINS,
    settings: DEFAULT_REDIRECT_SETTINGS,
  };
  const bizCtx = {
    scope: "business" as const,
    businessId: "BIZ123",
    businessBid: "BIZ-ABCD1234",
    authorizedDomains: PLATFORM_DOMAINS,
    settings: DEFAULT_REDIRECT_SETTINGS,
  };

  it("blocks self-redirects, circular loops, long chains, duplicates, and dangerous schemes", () => {
    expect(
      validateRedirectRule({ source_path: "/a", destination_url: "/a", status_code: 301, match_type: "exact" }, [], platformCtx).ok,
    ).toBe(false);
    expect(
      validateRedirectRule({ source_path: "/a", destination_url: "javascript:alert(1)", status_code: 301, match_type: "exact" }, [], platformCtx).ok,
    ).toBe(false);
    expect(
      validateRedirectRule({ source_path: "/api/foo", destination_url: "/bar", status_code: 301, match_type: "exact" }, [], platformCtx).ok,
    ).toBe(false);

    // Loop: /a -> /b exists, adding /b -> /a must fail
    const loopRes = validateRedirectRule(
      { source_domain: "reviewgeniepro.app", source_path: "/b", destination_url: "/a", status_code: 301, match_type: "exact" },
      [mkRule({ id: "r1", source_path: "/a", destination_url: "/b" })],
      platformCtx,
    );
    expect(loopRes.ok).toBe(false);
    expect(loopRes.errors.join(" ")).toContain("loop");

    // Duplicate source check
    const dupRes = validateRedirectRule(
      { source_domain: "reviewgeniepro.app", source_path: "/a", destination_url: "/c", status_code: 301, match_type: "exact" },
      [mkRule({ id: "r1", source_path: "/a", destination_url: "/b" })],
      platformCtx,
    );
    expect(dupRes.ok).toBe(false);
    expect(dupRes.errors.join(" ")).toContain("Duplicate");

    // Long chain (> 5 hops) blocked
    const chain = [
      mkRule({ id: "c1", source_path: "/p1", destination_url: "/p2" }),
      mkRule({ id: "c2", source_path: "/p2", destination_url: "/p3" }),
      mkRule({ id: "c3", source_path: "/p3", destination_url: "/p4" }),
      mkRule({ id: "c4", source_path: "/p4", destination_url: "/p5" }),
      mkRule({ id: "c5", source_path: "/p5", destination_url: "/p6" }),
    ];
    const longChain = validateRedirectRule(
      { source_domain: "reviewgeniepro.app", source_path: "/p0", destination_url: "/p1", status_code: 301, match_type: "exact" },
      chain,
      platformCtx,
    );
    expect(longChain.ok).toBe(false);
    expect(longChain.errors.join(" ")).toContain("maximum allowed");
  });

  it("enforces tenant domain & namespace ownership and blocks unauthorized external redirects", () => {
    // Allowed: business namespace on shared platform domain
    expect(
      validateRedirectRule(
        { source_path: "/p/BIZ123/old-promo", destination_url: "/p/BIZ123/new-promo", status_code: 301, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(true);

    // Allowed: verified custom domain owned by this business
    expect(
      validateRedirectRule(
        { source_domain: "shop.acme.com", source_path: "/old-sale", destination_url: "/new-sale", status_code: 301, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(true);

    // Blocked: root path on shared platform domain
    expect(
      validateRedirectRule(
        { source_domain: "reviewgeniepro.app", source_path: "/pricing", destination_url: "/p/BIZ123/offer", status_code: 301, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(false);

    // Blocked: another business's namespace
    expect(
      validateRedirectRule(
        { source_path: "/p/OTHER999/page", destination_url: "/p/BIZ123/page", status_code: 301, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(false);

    // Blocked: unverified custom domain
    expect(
      validateRedirectRule(
        { source_domain: "unverified.acme.com", source_path: "/old", destination_url: "/new", status_code: 301, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(false);

    // Blocked: external destination without admin approval
    expect(
      validateRedirectRule(
        { source_path: "/p/BIZ123/out", destination_url: "https://external.example.org/x", status_code: 302, match_type: "exact" },
        [],
        bizCtx,
      ).ok,
    ).toBe(false);
  });

  it("traces multi-hop simulations cleanly", () => {
    const sim = simulateRedirect(
      [
        mkRule({ id: "1", source_path: "/step1", destination_url: "/step2", status_code: 301 }),
        mkRule({ id: "2", source_path: "/step2", destination_url: "/done", status_code: 302 }),
      ],
      "https://reviewgeniepro.app/step1?a=1",
    );
    expect(sim.matched).toBe(true);
    expect(sim.hops).toHaveLength(2);
    expect(sim.finalUrl).toBe("/done?a=1");
    expect(sim.loopDetected).toBe(false);
  });
});

describe("CSV import/export, privacy helpers & platform wiring invariants", () => {
  it("parses CSV redirects and neutralizes formula injection on export", () => {
    const csv = `source_domain,source_path,destination_url,status_code,match_type,notes
reviewgeniepro.app,/old-1,/new-1,301,exact,=SUM(A1)
reviewgeniepro.app,/cat/*,/items/*,308,wildcard,Category move`;
    const rows = parseRedirectsCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ source_path: "/old-1", destination_url: "/new-1", status_code: 301, match_type: "exact" });
    expect(rows[1]).toMatchObject({ source_path: "/cat/*", destination_url: "/items/*", status_code: 308, match_type: "wildcard" });

    const exported = exportRedirectsCsv([mkRule({ notes: "=HYPERLINK(\"http://evil\")" })]);
    expect(exported).toContain("\"'=HYPERLINK");
  });

  it("classifies devices and strips referrer paths for visitor privacy", () => {
    expect(classifyDeviceCategory("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("mobile");
    expect(classifyDeviceCategory("Mozilla/5.0 (iPad; CPU OS 17_0)")).toBe("tablet");
    expect(classifyDeviceCategory("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe("desktop");
    expect(classifyDeviceCategory("Googlebot/2.1")).toBe("bot");
    expect(extractReferrerHost("https://www.google.com/search?q=secret-query")).toBe("www.google.com");
    expect(extractReferrerHost("javascript:alert(1)")).toBe("");
  });

  it("wires middleware, migration, dynamic deploy-host registration, permissions, and dashboards end-to-end", () => {
    expect(read("src/start.ts")).toContain("redirectMiddleware");
    expect(read("infra/vps/scripts/migrate-db.sh")).toContain("21-url-redirect-manager.sql");
    expect(read("infra/vps/scripts/migrate-db.sh")).toContain("deploy_host");
    expect(read("src/lib/url-redirects.ts")).toContain("resolveDefaultRedirectHost");
    expect(read("src/lib/url-redirects.ts")).not.toContain("reviewgeniepro.app");
    expect(read("src/components/redirects/RedirectManagerPanel.tsx")).not.toContain("reviewgeniepro.app");
    expect(read("src/lib/platform-admin.ts")).toContain('"redirects"');
    expect(read("src/lib/module-catalog.ts")).not.toContain('m("redirects"');
    expect(read("src/lib/people-rules.ts")).toContain('"redirects.manage"');
    expect(read("src/routes/_authenticated/admin.tsx")).toContain('value="redirects"');
    expect(read("src/routes/_authenticated/manage.$businessId.tsx")).not.toContain('current === "redirects"');
  });
});
