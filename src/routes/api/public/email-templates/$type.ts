// Public GoTrue HTML template endpoint for self-hosted GOTRUE_MAILER_TEMPLATES_*.
// Contains zero secrets or user data — only branded HTML shells with Go template placeholders.
import { createFileRoute } from "@tanstack/react-router";
import { renderGoTrueTemplate } from "@/lib/email.server";

export const Route = createFileRoute("/api/public/email-templates/$type")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ params }) => {
        const rendered = await renderGoTrueTemplate(params.type);
        if (!rendered) {
          return new Response("Template not found", { status: 404 });
        }
        return new Response(rendered.html, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=300",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});
