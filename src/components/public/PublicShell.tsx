import type { ReactNode } from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";

export function PublicShell({ title, subtitle, children, wide, mark }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean; mark?: ReactNode }) {
  return (
    <div className="min-h-dvh pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-[max(2rem,env(safe-area-inset-top))]">
      <main className={`mx-auto grid gap-4 ${wide ? "max-w-5xl" : "max-w-md"}`}>
        <header className="grid justify-items-center gap-2 text-center">
          {mark}
          <div className="grid gap-1">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            {subtitle && <p className="text-[13px] leading-[18px] text-muted-foreground">{subtitle}</p>}
          </div>
        </header>
        {children}
        <PlatformSupportCta />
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
