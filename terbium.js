import http from "node:http";
import { hasFeature } from "./features.js";

export const TERBIUM_UPSTREAM = "127.0.0.1";
export const TERBIUM_PORT = Number(process.env.TERBIUM_PORT || 3045);

export function terbiumAccess(req, res, next) {
	if (!req.user) return res.status(401).type("text/plain").send("Unauthorized");
	if (req.user.role === "creator" || req.user.role === "admin" || hasFeature(req.user.username, "terbium")) return next();
	return res.status(403).type("text/plain").send("Terbium no está activado para esta cuenta.");
}

export function terbiumHttpProxy(req, res) {
	res.setHeader("X-Terbium-Proxy", "1");
	console.error("[terbium] req.url=", JSON.stringify(req.url), "originalUrl=", JSON.stringify(req.originalUrl));
	const upstream = http.request(
		{
			hostname: TERBIUM_UPSTREAM,
			port: TERBIUM_PORT,
			path: req.url.startsWith("/terbium") ? req.url : `/terbium${req.url === "/" ? "/" : req.url}`,
			method: req.method,
			headers: { ...req.headers, host: `127.0.0.1:${TERBIUM_PORT}` },
		},
		(upstreamRes) => {
			res.status(upstreamRes.statusCode || 502);
			for (const [key, value] of Object.entries(upstreamRes.headers)) {
				if (value != null) res.setHeader(key, value);
			}
			const isHtml = String(upstreamRes.headers["content-type"] || "").includes("text/html");
			if (!isHtml) {
				upstreamRes.pipe(res);
				return;
			}
			const chunks = [];
			upstreamRes.on("data", (chunk) => chunks.push(chunk));
			upstreamRes.on("end", () => {
				let html = Buffer.concat(chunks).toString("utf8");
				const snippet = `<style>
.panic-button-form{position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:45;margin:0}
.panic-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:9px 14px;border:1px solid color-mix(in srgb,#e88b8b 45%,transparent);border-radius:999px;background:color-mix(in srgb,#e88b8b 12%,#16191d);color:#e88b8b;font:inherit;font-size:11.5px;font-weight:700;cursor:pointer;box-shadow:0 6px 18px rgba(15,23,42,.07);transition:background .2s cubic-bezier(.22,.61,.36,1),border-color .2s cubic-bezier(.22,.61,.36,1)}
.panic-button:hover{border-color:#e88b8b;background:color-mix(in srgb,#e88b8b 20%,#16191d);color:#f2f4f6}
.panic-button svg{width:14px;height:14px;display:block;flex:none}
.panic-button:active{transform:translateY(1px)}
</style>
<form method="post" action="/api/panic" class="panic-button-form" data-zone="panic">
  <button class="panic-button" type="submit" title="Redirigir este dispositivo a Classroom durante 5 minutos" aria-label="Pánico">
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 21h20Z"/><path d="M12 9v5M12 18h.01"/></svg>
    <span>Pánico</span>
  </button>
</form>
<link rel="stylesheet" href="/island/styles.css">
<link rel="stylesheet" href="/css/island.css">
<link rel="stylesheet" href="/css/localify-page.css">
<link rel="stylesheet" href="/css/announcements.css">
<script src="/busy.js"></script>
<script type="module" src="/island/boot.js"></script>
<script src="/island/now-playing.js" defer></script>
<script src="/announcements.js" defer></script>
<script src="/session-guard.js" defer></script>`;
				if (/<\/body>/i.test(html)) {
					html = html.replace(/<\/body>/i, snippet + "</body>");
				} else {
					html += snippet;
				}
				res.type("text/html").send(html);
			});
			upstreamRes.on("error", (error) => {
				if (!res.headersSent) res.status(502).type("text/plain").send("Terbium no disponible");
				else res.destroy();
			});
		},
	);
	upstream.on("error", (err) => {
		console.error("[terbium] proxy error:", err?.message || err);
		if (!res.headersSent) res.status(502).type("text/plain").send("Terbium no disponible");
		else res.destroy();
	});
	req.pipe(upstream);
}

export function terbiumUpgrade(req, socket, head) {
	if (!req.url || !req.url.startsWith("/terbium/")) return false;
	const upstream = http.request({
		hostname: TERBIUM_UPSTREAM,
		port: TERBIUM_PORT,
		path: req.url.startsWith("/terbium") ? req.url : `/terbium${req.url === "/" ? "/" : req.url}`,
		method: req.method,
		headers: req.headers,
	});
	upstream.on("upgrade", (upstreamRes, upstreamSocket, upstreamHead) => {
		socket.write(`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}\r\n`);
		for (const [key, value] of Object.entries(upstreamRes.headers)) {
			socket.write(`${key}: ${value}\r\n`);
		}
		socket.write("\r\n");
		if (upstreamHead && upstreamHead.length) socket.write(upstreamHead);
		if (head && head.length) upstreamSocket.write(head);
		upstreamSocket.pipe(socket);
		socket.pipe(upstreamSocket);
	});
	upstream.on("error", () => socket.destroy());
	upstream.end();
	return true;
}
