import type { ReactNode } from "react";
import { PlatformPromoFooter } from "@/components/brand/BrandContact";

export function PublicShell({ title, subtitle, children, wide }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen px-4 py-8">
      <main className={`mx-auto grid gap-5 ${wide ? "max-w-5xl" : "max-w-xl"}`}>
        <header className="text-center">
          <h1 className="font-display text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </header>
        {children}
        <PlatformPromoFooter />
      </main>
    </div>
  );
}

export function Unavailable({ what }: { what: string }) {
  return <PublicShell title="Not available"><p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">{what} isn't open right now. Please contact the business directly.</p></PublicShell>;
}

export const publicHead = (title: string, description: string) => ({
  meta: [
    { title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ],
});
