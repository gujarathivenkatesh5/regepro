import type * as React from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";

/** Simple branded frame for the customer-facing order, booking, stay and gallery pages. */
export function PublicShell({ business, title, children }: { business: { name: string; logo_url: string; location: string } | null; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-3xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <header className="flex items-center gap-3">
          {business?.logo_url ? <img src={business.logo_url} alt="" className="size-12 rounded-xl border border-border bg-card object-contain p-0.5" /> : null}
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-bold">{business?.name || "Business"}</h1>
            <p className="text-sm text-muted-foreground">{title}{business?.location ? ` · ${business.location}` : ""}</p>
          </div>
        </header>
        <div className="mt-6">{children}</div>
        <PlatformSupportCta />
      </main>
    </div>
  );
}

export function NotAvailable({ text }: { text: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-[max(1rem,env(safe-area-inset-left))] py-[max(1rem,env(safe-area-inset-top))]">
      <div className="glass max-w-md rounded-3xl p-8 text-center">
        <h1 className="font-display text-2xl font-bold">Not available</h1>
        <p className="mt-2 text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

import { formatMoneyIntl } from "@/lib/world-locale";

export const formatMoney = (n: number, currency = "INR") => formatMoneyIntl(n, currency);
export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
