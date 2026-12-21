import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { resolveHttpRedirect } from "./lib/url-redirects.server";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next, request }) => {
  // Managed email endpoints verify their own callers and preserve their responses.
  if (new URL(request.url).pathname.startsWith("/lovable/")) return next();
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Server-side URL Redirect Manager: returns genuine HTTP 301/302/307/308 before SSR/404.
// Fails open and never intercepts /api, /lovable, /auth, /admin, /manage, /dashboard, or assets.
const redirectMiddleware = createMiddleware().server(async ({ next, request }) => {
  const redirectResponse = await resolveHttpRedirect(request);
  if (redirectResponse) return redirectResponse;
  return next();
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// requestMiddleware runs on every request; functionMiddleware only on server functions, where
// client sendContext is unvalidated input. Append to these arrays, never replace them.
// Self-hosted setup uses functionMiddleware: [attachSupabaseAuth] for bearer tokens required by
// requireSupabaseAuth server functions.
export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, redirectMiddleware, csrfMiddleware],
}));
