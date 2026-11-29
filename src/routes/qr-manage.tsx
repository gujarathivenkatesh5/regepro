import { createFileRoute } from "@tanstack/react-router";
import { ManageLinkPage } from "@/components/bulk-qr/ManageLink";

export const Route = createFileRoute("/qr-manage")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Manage your business QR — Business Growth OS" },
      { name: "description", content: "Edit your business webpage and manage your QR with your private link." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Manage your business QR — Business Growth OS" },
      { property: "og:description", content: "Private, passwordless management for your business QR." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManageLinkPage,
});
