import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { COMPANY } from "@/lib/company";
import { brandSocialImageMeta } from "@/lib/seo";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <h1 className="pt-10 text-4xl font-extrabold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {COMPANY.lastUpdated}</p>
        <div className="mt-8 grid gap-6 leading-relaxed text-muted-foreground [&_h2]:mt-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-1">
          {children}
          <section>
            <h2>Contact</h2>
            <p>{COMPANY.brand} is operated by {COMPANY.proprietor} (proprietor), {COMPANY.city}, {COMPANY.region}, {COMPANY.country}.</p>
            <p>Email: <a className="text-primary hover:underline" href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a> · Phone: <a className="text-primary hover:underline" href="tel:+918885288817">{COMPANY.phone}</a></p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function legalHead(path: string, title: string, desc: string) {
  return {
    meta: [
      { title: `${title} | ${COMPANY.brand}` }, { name: "description", content: desc },
      { property: "og:title", content: `${title} | ${COMPANY.brand}` }, { property: "og:description", content: desc },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [{ rel: "canonical", href: `https://reviewgeniepro.in${path}` }],
  };
}
