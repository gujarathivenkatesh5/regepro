import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/affiliate/join")({
  staticData: { sitemap: false },
  beforeLoad: () => { throw redirect({ to: "/affiliate-program", statusCode: 301 }); },
});
