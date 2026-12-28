import { createFileRoute } from "@tanstack/react-router";

// Apple PassKit web service (device registration and latest-pass delivery). Every pass call is checked against the
// pass's own private authentication token; nothing here returns customer data beyond the customer's own pass.
type Ctx = { request: Request; params: { _splat?: string } };

async function handle(method: "GET" | "POST" | "DELETE", { request, params }: Ctx): Promise<Response> {
  const parts = (params._splat ?? "").split("/").filter(Boolean);
  if (parts[0] !== "v1") return new Response(null, { status: 404 });
  if (method === "POST" && parts[1] === "log") return new Response(null, { status: 200 });
  const { appleConfig } = await import("@/lib/wallet-config.server");
  const a = appleConfig();
  if (!a) return new Response(null, { status: 503 });
  const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
  const token = /^ApplePass (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const authed = async (serial: string) => {
    if (!token || !/^[A-Za-z0-9]{1,64}$/.test(serial)) return null;
    const { data } = await sa.from("wallet_passes").select("card_id, auth_token, status, updated_at").eq("platform", "apple").eq("serial", serial).maybeSingle();
    if (!data || !data.auth_token || data.auth_token.length !== token.length) return null;
    let diff = 0; for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ data.auth_token.charCodeAt(i);
    return diff === 0 ? data : null;
  };

  // /v1/devices/{device}/registrations/{passType}[/{serial}]
  if (parts[1] === "devices" && parts[3] === "registrations" && parts[4] === a.passTypeId) {
    const device = parts[2] ?? "";
    if (!/^[A-Za-z0-9]{1,128}$/.test(device)) return new Response(null, { status: 400 });
    const serial = parts[5];
    if (serial && (method === "POST" || method === "DELETE")) {
      if (!(await authed(serial))) return new Response(null, { status: 401 });
      if (method === "DELETE") { await sa.from("apple_wallet_devices").delete().eq("device_library_id", device).eq("serial", serial); return new Response(null, { status: 200 }); }
      const body = (await request.json().catch(() => ({}))) as { pushToken?: unknown };
      const pushToken = typeof body.pushToken === "string" && /^[A-Fa-f0-9]{16,200}$/.test(body.pushToken) ? body.pushToken : null;
      if (!pushToken) return new Response(null, { status: 400 });
      const { data: had } = await sa.from("apple_wallet_devices").select("serial").eq("device_library_id", device).eq("serial", serial).maybeSingle();
      await sa.from("apple_wallet_devices").upsert({ device_library_id: device, serial, pass_type_id: a.passTypeId, push_token: pushToken }, { onConflict: "device_library_id,serial" });
      return new Response(null, { status: had ? 200 : 201 });
    }
    if (!serial && method === "GET") {
      const { chunkIds } = await import("@/lib/chunk");
      const { data: regs } = await sa.from("apple_wallet_devices").select("serial").eq("device_library_id", device).limit(500);
      const serials = (regs ?? []).map((r) => r.serial);
      if (!serials.length) return new Response(null, { status: 204 });
      const since = new URL(request.url).searchParams.get("passesUpdatedSince");
      const validSince = since && !Number.isNaN(Date.parse(since)) ? since : null;
      const changed: { serial: string; updated_at: string }[] = [];
      for (const chunk of chunkIds(serials, 40)) {
        let q = sa.from("wallet_passes").select("serial, updated_at").eq("platform", "apple").in("serial", chunk);
        if (validSince) q = q.gt("updated_at", validSince);
        const { data: part } = await q;
        if (part?.length) changed.push(...part);
      }
      if (!changed.length) return new Response(null, { status: 204 });
      const last = changed.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), changed[0]!.updated_at);
      return Response.json({ serialNumbers: changed.map((r) => r.serial), lastUpdated: last });
    }
  }

  // /v1/passes/{passType}/{serial}
  if (method === "GET" && parts[1] === "passes" && parts[2] === a.passTypeId && parts[3]) {
    const p = await authed(parts[3]);
    if (!p) return new Response(null, { status: 401 });
    if (p.status !== "active") return new Response(null, { status: 410 });
    const ims = request.headers.get("if-modified-since");
    if (ims && !Number.isNaN(Date.parse(ims)) && Math.floor(Date.parse(p.updated_at) / 1000) <= Math.floor(Date.parse(ims) / 1000)) return new Response(null, { status: 304 });
    const w = await import("@/lib/wallet.server");
    const card = await w.loadWalletCard(sa as never, { id: p.card_id });
    if (!card) return new Response(null, { status: 410 });
    const { data: owner } = await sa.from("loyalty_cards").select("business_id").eq("id", card.id).single();
    const { data: listed } = owner ? await sa.rpc("business_publicly_listed", { _business_id: owner.business_id }) : { data: false };
    if (listed !== true) return new Response(null, { status: 410 });
    const { buildPkpass, loadSigner } = await import("@/lib/apple-wallet.server");
    const bytes = await buildPkpass(w.buildApplePassJson(card, { passTypeId: a.passTypeId, teamId: a.teamId, serial: parts[3], authToken: p.auth_token ?? "", webServiceURL: `${w.siteOrigin()}/api/public/passkit`, cardUrl: w.cardUrl(card.code) }), loadSigner(a));
    return new Response(bytes, { headers: { "content-type": "application/vnd.apple.pkpass", "last-modified": new Date(p.updated_at).toUTCString(), "cache-control": "no-store" } });
  }
  return new Response(null, { status: 404 });
}

export const Route = createFileRoute("/api/public/passkit/$")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: (c) => handle("GET", c as Ctx),
      POST: (c) => handle("POST", c as Ctx),
      DELETE: (c) => handle("DELETE", c as Ctx),
    },
  },
});
