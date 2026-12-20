// Minimal zero-dependency loopback gateway for local development (mirrors Nginx :8080 routing).
// Routes:
//   /rest/v1/*    -> local PostgREST (127.0.0.1:3001)
//   /auth/v1/*    -> local GoTrue    (127.0.0.1:9999)
//   /storage/v1/* -> local Node app  (127.0.0.1:3000)
import http from "node:http";

const PORT = Number(process.env["LOCAL_GATEWAY_PORT"] ?? 8080);

function targetFor(urlPath) {
  if (urlPath.startsWith("/rest/v1/")) return { host: "127.0.0.1", port: 3001, path: urlPath.slice("/rest/v1".length) || "/" };
  if (urlPath.startsWith("/auth/v1/")) return { host: "127.0.0.1", port: 9999, path: urlPath.slice("/auth/v1".length) || "/" };
  if (urlPath.startsWith("/storage/v1/")) return { host: "127.0.0.1", port: 3000, path: urlPath };
  return null;
}

const server = http.createServer((req, res) => {
  // CORS headers for local browser requests from http://127.0.0.1:3000
  const origin = req.headers.origin;
  if (origin && (origin === "http://127.0.0.1:3000" || origin === "http://localhost:3000")) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-credentials", "true");
    res.setHeader("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD");
    res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] || "authorization,apikey,content-type,prefer,x-client-info,x-upsert,range");
    res.setHeader("access-control-expose-headers", "content-range,x-total-count");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const target = targetFor(req.url || "/");
  if (!target) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  const proxyReq = http.request(
    {
      hostname: target.host,
      port: target.port,
      path: target.path,
      method: req.method,
      headers: { ...req.headers, host: `${target.host}:${target.port}` },
    },
    (proxyRes) => {
      const headers = { ...proxyRes.headers };
      delete headers["access-control-allow-origin"];
      delete headers["access-control-allow-credentials"];
      res.writeHead(proxyRes.statusCode || 502, headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on("error", (err) => {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Upstream unavailable", detail: err.message }));
  });

  req.pipe(proxyReq);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[local-gateway] Listening on http://127.0.0.1:${PORT}`);
});
