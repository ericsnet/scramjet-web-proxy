import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROXYHUB_BUILD_DIR = path.join(__dirname, "public", "games", "proxyhub");
const PROXYHUB_DATA_DIR = path.join(__dirname, "data", "proxyhub");
const UPSTREAM_ORIGIN = String(process.env.PROXYHUB_UPSTREAM || "https://playobsidian.com").replace(/\/+$/, "");

function upstreamUrl(pathname) {
	const url = new URL(UPSTREAM_ORIGIN);
	url.pathname = pathname;
	return url;
}

export function proxyhubJson(filename, cacheSeconds = 300) {
	return (req, res) => {
		const file = path.join(PROXYHUB_DATA_DIR, filename);
		fs.readFile(file, "utf8", (err, text) => {
			if (err) {
				return res.status(404).json({ error: "notfound" });
			}
			res.set("Cache-Control", `public, max-age=${cacheSeconds}`);
			res.type("application/json").send(text);
		});
	};
}

function copyHeaders(upstream, res) {
	const names = [
		"content-type",
		"content-length",
		"content-range",
		"accept-ranges",
		"cache-control",
		"etag",
		"last-modified",
	];
	for (const name of names) {
		const value = upstream.headers.get(name);
		if (value != null) res.setHeader(name, value);
	}
	res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
	res.setHeader("X-Content-Type-Options", "nosniff");
}

async function pipeUpstream(req, res, next, pathname) {
	if (req.method !== "GET" && req.method !== "HEAD") return next();
	const target = upstreamUrl(pathname);
	const queryIndex = req.url.indexOf("?");
	if (queryIndex >= 0) target.search = req.url.slice(queryIndex);
	if (target.origin !== new URL(UPSTREAM_ORIGIN).origin) {
		return res.status(400).type("text/plain").send("Bad upstream URL");
	}
	const headers = { accept: req.headers.accept || "*/*", "accept-encoding": "identity" };
	if (req.headers.range) headers.range = req.headers.range;
	if (req.headers["if-none-match"]) headers["if-none-match"] = req.headers["if-none-match"];
	if (req.headers["if-modified-since"]) headers["if-modified-since"] = req.headers["if-modified-since"];
	const ac = new AbortController();
	res.on("close", () => {
		if (!res.writableEnded) ac.abort();
	});
	let upstream;
	try {
		upstream = await fetch(target, {
			method: req.method,
			headers,
			redirect: "follow",
			signal: ac.signal,
		});
	} catch (err) {
		if (req.destroyed) return;
		console.error("[proxyhub] upstream error:", err?.message || err);
		return res.status(502).type("text/plain").send("ProxyHub upstream no disponible");
	}
	res.status(upstream.status);
	copyHeaders(upstream, res);
	if (req.method === "HEAD" || !upstream.body) {
		return res.end();
	}
	const nodeStream = Readable.fromWeb(upstream.body);
	nodeStream.on("error", () => {
		try { res.destroy(); } catch {}
	});
	nodeStream.pipe(res);
}

export function proxyhubCdn(req, res, next) {
	const suffix = req.url.startsWith("/") ? req.url : `/${req.url}`;
	const pathOnly = suffix.split("?")[0];
	if (!pathOnly.startsWith("/") || pathOnly.includes("..") || pathOnly.startsWith("//")) {
		return res.status(400).type("text/plain").send("Bad path");
	}
	return pipeUpstream(req, res, next, `/cdn${pathOnly}`);
}

export async function proxyhubDownload(req, res) {
	const id = String(req.params.id || "");
	if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id)) return res.status(400).json({ error: "bad-id" });
	const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
	try {
		const target = upstreamUrl(`/api/download/${encodeURIComponent(id)}`);
		if (qs) target.search = qs;
		const upstream = await fetch(target, {
			headers: { accept: "application/json", "accept-encoding": "identity" },
		});
		if (!upstream.ok) {
			return res.status(upstream.status).json({ error: "upstream" });
		}
		const json = await upstream.json();
		if (Array.isArray(json?.files)) {
			for (const file of json.files) {
				if (typeof file?.url === "string" && file.url.startsWith("/cdn/")) {
					file.url = `/games/proxyhub${file.url}`;
				}
			}
		}
		res.set("Cache-Control", "no-store");
		res.json(json);
	} catch (err) {
		console.error("[proxyhub] download error:", err?.message || err);
		res.status(502).json({ error: "upstream" });
	}
}
