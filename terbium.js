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
			upstreamRes.pipe(res);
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
