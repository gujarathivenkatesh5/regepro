import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { QrCode } from "lucide-react";
import { Brand } from "@/components/Brand";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { resolveSmartLink } from "@/lib/smart-connect.functions";
import { RESOLVE_MESSAGES, type ResolveState } from "@/lib/smart-connect";

// Permanent link printed on QR codes and stored on NFC smart chips: records the visit, then opens the current destination.
export const Route = createFileRoute("/s/$code")({
  staticData: { sitemap: false },
  validateSearch: z.object({ via: z.enum(["qr", "nfc"]).optional() }),
  loaderDeps: ({ search }) => ({ via: search.via ?? "qr" }),
  loader: async ({ params, deps }) => {
    const res = await resolveSmartLink({ data: { code: params.code, via: deps.via } });
    if (res.state === "active" && res.to) throw redirect({ href: res.to });
    return { state: res.state as Exclude<ResolveState, "active"> | "active" };
  },
  head: () => ({
    meta: [
      { title: "Opening… — Business Growth OS" },
      { name: "description", content: "Opening the page linked to this QR code or NFC tag." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Opening… — Business Growth OS" },
      { property: "og:description", content: "Opening the page linked to this QR code or NFC tag." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SmartLinkPage,
});

function SmartLinkPage() {
  const { state } = Route.useLoaderData();
  const msg = state === "active" ? RESOLVE_MESSAGES.inactive : RESOLVE_MESSAGES[state];
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="glass max-w-md rounded-3xl p-8 text-center">
        <div className="mb-4 flex justify-center"><Brand /></div>
        <QrCode className="mx-auto size-10 text-primary" aria-hidden />
        <h1 className="mt-3 font-display text-2xl font-bold">{msg.title}</h1>
        <p className="mt-2 text-muted-foreground">{msg.text}</p>
        <PlatformSupportCta />
      </div>
    </main>
  );
}
