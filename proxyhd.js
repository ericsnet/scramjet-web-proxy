import http from "node:http";

export const PROXYHD_UPSTREAM = "127.0.0.1";
export const PROXYHD_PORT = Number(process.env.PROXYHD_PORT || 3046);

export function proxyhdHttpProxy(req, res, username = "", role = "") {
  const targetPath = req.originalUrl || `/peliculas${req.url || "/"}`;
  const headers = { ...req.headers, host: `${PROXYHD_UPSTREAM}:${PROXYHD_PORT}` };
  const originalHost = String(req.headers.host || "").trim();
  if (originalHost) headers["x-forwarded-host"] = originalHost;
  headers["x-forwarded-proto"] =
    String(req.headers["x-forwarded-proto"] || (req.socket?.encrypted ? "https" : "http")).split(",")[0].trim();
  delete headers["accept-encoding"];
  delete headers["x-proxyhd-user"];
  delete headers["x-proxyhd-role"];
  const cleanUser = String(username || "").trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "");
  if (cleanUser) headers["x-proxyhd-user"] = cleanUser;
  const cleanRole = String(role || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (cleanRole) headers["x-proxyhd-role"] = cleanRole;
  const upstream = http.request(
    {
      hostname: PROXYHD_UPSTREAM,
      port: PROXYHD_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      res.statusCode = upstreamRes.statusCode || 502;
      for (const [key, value] of Object.entries(upstreamRes.headers)) {
        if (value != null) res.setHeader(key, value);
      }
      if (upstreamRes.headers["content-type"]?.includes("text/html")) {
        res.setHeader("Cache-Control", "no-store");
      }
      upstreamRes.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    console.error("[proxyhd] proxy error:", error?.message || error);
    if (!res.headersSent) {
      res.statusCode = 502;
      if (typeof res.type === "function") {
        res.type("text/plain").send("ProxyHD no disponible");
      } else {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("ProxyHD no disponible");
      }
    } else {
      res.destroy();
    }
  });
  if (req.method === "GET" || req.method === "HEAD") {
    upstream.end();
    return;
  }
  if (req.readableEnded && req.body !== undefined) {
    try {
      upstream.end(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
    } catch {
      upstream.end();
    }
    return;
  }
  req.pipe(upstream);
}
