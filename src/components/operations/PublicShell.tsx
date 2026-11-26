import type * as React from "react";
import { Brand } from "@/components/Brand";

/** Simple branded frame for the customer-facing order, booking, stay and gallery pages. */
export function PublicShell({ business, title, children }: { business: { name: string; logo_url: string; location: string } | null; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-3xl px-4 py-6">
        <header className="flex items-center gap-3">
          {business?.logo_url ? <img src={business.logo_url} alt="" className="size-12 rounded-xl object-cover" /> : null}
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-bold">{business?.name || "Business"}</h1>
            <p className="text-sm text-muted-foreground">{title}{business?.location ? ` · ${business.location}` : ""}</p>
          </div>
        </header>
        <div className="mt-6">{children}</div>
        <footer className="mt-10 flex justify-center opacity-70"><Brand small /></footer>
      </main>
    </div>
  );
}

export function NotAvailable({ text }: { text: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="glass max-w-md rounded-3xl p-8 text-center">
        <h1 className="font-display text-2xl font-bold">Not available</h1>
        <p className="mt-2 text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
