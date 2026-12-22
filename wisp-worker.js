import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import {
	server as wisp,
	logging as wispLogging,
	packet as wispPacket,
} from "@mercuryworkshop/wisp-js/server";
import { getSettings } from "./settings.js";
import { getUser, activeSessionExists } from "./auth.js";
import { isAdminRole, isStaffRole } from "./roles.js";
import { checkHostPolicy, groupRulesForUser, isUserScheduleOpen } from "./host-policy.js";
import { verifyWispToken } from "./wisp-token.js";
import { isMfaEnabled } from "./mfa.js";
import { isBanned, isUserBanned, isDeviceBanned } from "./security.js";
import { panicUntil } from "./panic.js";
import { normalizeIp } from "./ip.js";

const PORT = Math.max(1, Number(process.env.WISP_PORT) || 3031);
const HOST = String(process.env.WISP_HOST || "127.0.0.1");
const STATUS_TOKEN = String(process.env.WISP_STATUS_TOKEN || "");
const CREATOR_MAX_STREAMS = 1_000_000;
const CREATOR_MAX_CONNECTIONS = 1_000_000;
const LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3, none: 4 };
wispLogging.set_level(
	LOG_LEVELS[String(process.env.WISP_LOG_LEVEL || "error").toLowerCase()] ?? 3,
);

wisp.options.allow_direct_ip = false;
wisp.options.allow_udp_streams = false;
wisp.options.stream_limit_total = 128;
wisp.options.stream_limit_per_host = 64;
wisp.options.dns_ttl = 600;
wisp.options.dns_cache_size = 8192;
wisp.options.hostname_whitelist = null;
wisp.options.hostname_blacklist = null;
wisp.options.port_blacklist = [
	[22, 22],
	[23, 23],
	[25, 25],
	[53, 53],
	[110, 110],
	[135, 135],
	[137, 139],
	[143, 143],
	[445, 445],
	[465, 465],
	[587, 587],
	[993, 993],
	[995, 995],
	[1433, 1433],
	[1521, 1521],
	[2049, 2049],
	[2375, 2375],
	[3306, 3306],
	[3389, 3389],
	[5432, 5432],
	[5900, 5900],
	[6379, 6379],
	[11211, 11211],
	[27017, 27017],
];

const connections = new Map();
const activeSockets = new Map(); // username lower -> Set<{ socket, username, device, ip }>
const streams = new Map();
const limits = new Map();
const buckets = new Map();

function keyFor(name) {
	return String(name || "").toLowerCase();
}

function cookieFromRequest(req, name) {
	for (const part of String(req.headers.cookie || "").split(";")) {
		const index = part.indexOf("=");
		if (index < 0) continue;
		if (part.slice(0, index).trim() !== name) continue;
		const raw = part.slice(index + 1).trim();
		try {
			return decodeURIComponent(raw);
		} catch {
			return raw;
		}
	}
	return "";
}

function deviceIdFromRequest(req) {
	const raw = cookieFromRequest(req, "__Host-pw_device") || cookieFromRequest(req, "pw_device");
	const [id] = String(raw || "").split(".");
	return /^[a-f0-9]{32}$/i.test(id || "") ? id : "";
}

// Los límites se calculan siempre con los ajustes y grupo actuales, nunca
// con los que quedaron congelados en el token hace horas.
function effectiveLimits(username) {
	const user = getUser(username);
	if (!user) return { streams: 1, connections: 1, bandwidthKbps: 0 };
	if (user.role === "creator") {
		return {
			streams: CREATOR_MAX_STREAMS,
			connections: CREATOR_MAX_CONNECTIONS,
			bandwidthKbps: 0,
		};
	}
	const group = groupRulesForUser(user);
	const rules = group?.rules || {};
	const settings = getSettings();
	const choose = (override, fallback, min, max) => {
		const value = Number(override) || 0;
		if (!value) return fallback;
		return Math.min(max, Math.max(min, value));
	};
	return {
		bandwidthKbps: choose(
			rules.bandwidthKbps,
			Math.max(0, Number(settings.proxyBandwidthPerUserKbps) || 0),
			256,
			100000,
		),
		streams: choose(
			rules.maxStreams,
			Math.max(8, Number(settings.proxyMaxStreamsPerUser) || 64),
			8,
			128,
		),
		connections: choose(
			rules.maxConnections,
			Math.max(1, Number(settings.proxyMaxConnectionsPerUser) || 6),
			1,
			10,
		),
	};
}

function policyDenied(user, { ip = "", device = "" } = {}) {
	if (!user || user.testUser || user.effectivelyBlocked) return true;
	if (isUserBanned(user.username)) return true;
	const address = normalizeIp(ip || "");
	if (address && isBanned(address)) return true;
	if (device && (isDeviceBanned(device) || panicUntil(device))) return true;
	const settings = getSettings();
	if (isStaffRole(user.role) && !settings.proxyAllowStaffBrowsing) return true;
	if (settings.maintenanceMode && !isAdminRole(user.role)) return true;
	if (settings.quarantineMode && !isAdminRole(user.role)) return true;
	if (user.mustChangePassword) return true;
	if (
		settings.requireMfaForStaff &&
		isStaffRole(user.role) &&
		!isMfaEnabled(user.username)
	) {
		return true;
	}
	if (!isAdminRole(user.role) && !isUserScheduleOpen(user, settings.timezone)) return true;
	return false;
}

function connectionStillAllowed(username, device) {
	const user = getUser(username);
	return !policyDenied(user, { device });
}

function trackSocket(username, socket, device, ip, sessionId = "") {
	const key = keyFor(username);
	let set = activeSockets.get(key);
	if (!set) {
		set = new Set();
		activeSockets.set(key, set);
	}
	const entry = { socket, username, device, ip, sessionId };
	set.add(entry);
	socket.once("close", () => {
		set.delete(entry);
		if (!set.size) activeSockets.delete(key);
	});
}

async function throttle(username, bytes, bandwidthKbps) {
	const kbps = Math.max(0, Number(bandwidthKbps) || 0);
	const amount = Math.max(0, Number(bytes) || 0);
	if (!kbps || !amount) return;
	const rate = kbps * 125;
	const burst = Math.max(64 * 1024, rate);
	const key = keyFor(username);
	let bucket = buckets.get(key);
	if (!bucket) {
		bucket = { tokens: burst, last: Date.now(), chain: Promise.resolve() };
		buckets.set(key, bucket);
	}
	const task = bucket.chain.then(async () => {
		const now = Date.now();
		const elapsed = Math.max(0, now - bucket.last) / 1000;
		bucket.tokens = Math.min(burst, bucket.tokens + elapsed * rate);
		bucket.last = now;
		if (bucket.tokens >= amount) {
			bucket.tokens -= amount;
			return;
		}
		const waitMs = Math.ceil(((amount - bucket.tokens) / rate) * 1000);
		bucket.tokens = 0;
		bucket.last = now + waitMs;
		await new Promise((resolve) => setTimeout(resolve, waitMs));
	});
	bucket.chain = task.catch(() => {});
	await task;
}

function patchStream(stream, username, bandwidthKbps) {
	const socket = stream?.socket;
	if (!socket || socket.__workerPatched) return;
	socket.__workerPatched = true;
	const recv = typeof socket.recv === "function" ? socket.recv.bind(socket) : null;
	const send = typeof socket.send === "function" ? socket.send.bind(socket) : null;
	if (recv) {
		socket.recv = async (...args) => {
			const data = await recv(...args);
			const bytes = data?.length || data?.byteLength || 0;
			if (bytes) await throttle(username, bytes, bandwidthKbps);
			return data;
		};
	}
	if (send) {
		socket.send = async (data) => {
			const bytes = data?.length || data?.byteLength || 0;
			if (bytes) await throttle(username, bytes, bandwidthKbps);
			return send(data);
		};
	}
}

function instrumentWisp() {
	if (!wisp.ServerConnection?.prototype || !wisp.ServerStream?.prototype) return;
	const connection = wisp.ServerConnection.prototype;
	const stream = wisp.ServerStream.prototype;
	if (connection.__workerPatched) return;
	connection.__workerPatched = true;

	const setup = connection.setup;
	connection.setup = function (...args) {
		if (this.ws) {
			const mb = Math.max(1, Math.min(32, Number(getSettings().proxyWispBufferMB) || 4));
			this.ws.send_buffer_size = mb * 1024 * 1024;
		}
		return setup.apply(this, args);
	};

	const createStream = connection.create_stream;
	connection.create_stream = function (streamId, type, hostname, port) {
		const username = this.username;
		const key = keyFor(username);
		const current = getUser(username);
		if (!current || policyDenied(current, { device: this.__device || "" })) {
			try {
				this.send_close_packet(streamId, wispPacket.close_reasons.ConnThrottled);
			} catch {}
			return;
		}
		const fresh = effectiveLimits(username);
		limits.set(key, fresh);
		const limit = fresh;
		if ((streams.get(key) || 0) >= limit.streams) {
			try {
				this.send_close_packet(streamId, wispPacket.close_reasons.ConnThrottled);
			} catch {}
			return;
		}
		streams.set(key, (streams.get(key) || 0) + 1);
		let result;
		try {
			result = createStream.apply(this, arguments);
		} catch (error) {
			streams.set(key, Math.max(0, (streams.get(key) || 1) - 1));
			throw error;
		}
		if (!result) {
			streams.set(key, Math.max(0, (streams.get(key) || 1) - 1));
			return result;
		}
		patchStream(result, username, limit.bandwidthKbps);
		return result;
	};

	const closeStream = connection.close_stream;
	connection.close_stream = function (streamId) {
		const key = keyFor(this.username);
		const existed = !!this.streams[streamId];
		const result = closeStream.apply(this, arguments);
		if (existed) streams.set(key, Math.max(0, (streams.get(key) || 1) - 1));
		return result;
	};

	const putData = stream.put_data;
	stream.put_data = function (data) {
		return putData.apply(this, arguments);
	};
}

instrumentWisp();

function deny(socket, status = "401 Unauthorized") {
	socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nRetry-After: 5\r\n\r\n`);
	socket.destroy();
}

const startedAt = new Date().toISOString();

function statusPayload() {
	let disk = { total: 0, used: 0, free: 0 };
	try {
		const stat = fs.statfsSync("/srv/webproxy-data");
		const total = stat.blocks * stat.bsize;
		const free = stat.bfree * stat.bsize;
		disk = { total, used: total - free, free };
	} catch {}
	return {
		hostname: os.hostname(),
		platform: `${os.type()} ${os.release()}`,
		arch: os.arch(),
		node: process.version,
		uptime: process.uptime(),
		startedAt,
		load: os.loadavg(),
		memTotal: os.totalmem(),
		memFree: os.freemem(),
		disk,
		dataPath: "/srv/webproxy-data",
		port: PORT,
		connections: [...connections.values()].reduce((sum, n) => sum + n, 0),
		streams: [...streams.values()].reduce((sum, n) => sum + n, 0),
	};
}

function statusAuthorized(req) {
	const remote = normalizeIp(req.socket?.remoteAddress || "");
	if (remote === "127.0.0.1" || remote === "::1") return true;
	if (!STATUS_TOKEN) return false;
	const provided = String(req.headers["x-wisp-status-token"] || "");
	const a = Buffer.from(provided);
	const b = Buffer.from(STATUS_TOKEN);
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
	if (req.url === "/status") {
		if (!statusAuthorized(req)) {
			res.writeHead(403, { "content-type": "text/plain", "cache-control": "no-store" });
			res.end("Forbidden");
			return;
		}
		res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
		res.end(JSON.stringify(statusPayload()));
		return;
	}
	if (req.url === "/healthz" || req.url === "/health") {
		res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
		res.end('{"ok":true}');
		return;
	}
	res.writeHead(404, { "content-type": "text/plain" });
	res.end("Not found");
});

server.on("upgrade", (req, socket, head) => {
	if (!req.url || !req.url.startsWith("/wisp/")) return deny(socket, "404 Not Found");
	const origin = req.headers.origin;
	if (!origin) return deny(socket, "403 Forbidden");
	try {
		if (new URL(origin).host !== req.headers.host) return deny(socket, "403 Forbidden");
	} catch {
		return deny(socket, "403 Forbidden");
	}

	let token = "";
	const cookie = String(req.headers.cookie || "");
	const match = cookie.match(/(?:^|;\s*)wisp_token=([^;]+)/);
	if (match) {
		try {
			token = decodeURIComponent(match[1]);
		} catch {
			return deny(socket, "401 Unauthorized");
		}
	}
	if (!token) {
		try {
			token = new URL(req.url, "http://localhost").searchParams.get("token") || "";
		} catch {}
	}
	const payload = verifyWispToken(token);
	if (!payload) return deny(socket, "401 Unauthorized");
	const user = getUser(payload.u);
	if (!user) return deny(socket, "401 Unauthorized");
	// Token ligado a la sesión: si se cerró sesión o cambió la contraseña,
	// el token deja de valer aunque no haya caducado.
	if (!payload.sid || !activeSessionExists(user.username, payload.sid)) {
		return deny(socket, "401 Unauthorized");
	}
	const ip = normalizeIp(req.socket?.remoteAddress || "");
	const device = deviceIdFromRequest(req);
	if (policyDenied(user, { ip, device })) {
		return deny(socket, "401 Unauthorized");
	}

	const key = keyFor(user.username);
	const limit = effectiveLimits(user.username);
	limits.set(key, limit);
	if ((connections.get(key) || 0) >= limit.connections) {
		return deny(socket, "503 Service Unavailable");
	}
	connections.set(key, (connections.get(key) || 0) + 1);
	socket.once("close", () => {
		connections.set(key, Math.max(0, (connections.get(key) || 1) - 1));
	});
	trackSocket(user.username, socket, device, ip, payload.sid);

	wisp.routeRequest(req, socket, head, {
		username: user.username,
		isAdmin: () => isAdminRole(getUser(user.username)?.role),
		isHostBlocked: (hostname) => {
			const current = getUser(user.username);
			if (!current) return true;
			return checkHostPolicy(current, hostname).blocked;
		},
	});
});

// Barrido: cierra conexiones abiertas cuya sesión, cuenta, grupo o política
// ya no permite navegar (antes seguían vivas hasta que el usuario cerrase).
setInterval(() => {
	for (const [key, set] of [...activeSockets]) {
		for (const entry of [...set]) {
			const user = getUser(entry.username);
			const sessionOk =
				!entry.sessionId || activeSessionExists(entry.username, entry.sessionId);
			if (!sessionOk || policyDenied(user, { ip: entry.ip, device: entry.device })) {
				try {
					entry.socket.destroy();
				} catch {}
				set.delete(entry);
			}
		}
		if (!set.size) activeSockets.delete(key);
	}
}, 5000).unref();

server.listen(PORT, HOST, () => {
	console.log(`Wisp worker escuchando en ${HOST}:${PORT}`);
});

function shutdown() {
	server.close(() => process.exit(0));
	setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
