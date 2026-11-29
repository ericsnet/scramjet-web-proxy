import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import {
	server as wisp,
	logging as wispLogging,
	packet as wispPacket,
} from "@mercuryworkshop/wisp-js/server";
import { getSettings } from "./settings.js";
import { getUser } from "./auth.js";
import { isAdminRole, isStaffRole } from "./roles.js";
import { checkHostPolicy, isUserScheduleOpen } from "./host-policy.js";
import { verifyWispToken } from "./wisp-token.js";

const PORT = Math.max(1, Number(process.env.WISP_PORT) || 3031);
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
const streams = new Map();
const limits = new Map();
const buckets = new Map();

function keyFor(name) {
	return String(name || "").toLowerCase();
}

function readLimits(username, payload) {
	return {
		streams: Math.max(1, Number(payload?.s) || 64),
		connections: Math.max(1, Number(payload?.c) || 6),
		bandwidthKbps: Math.max(0, Number(payload?.b) || 0),
	};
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
		const limit = limits.get(key) || { streams: 64, bandwidthKbps: 0 };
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

const server = http.createServer((req, res) => {
	if (req.url === "/status") {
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
	if (match) token = decodeURIComponent(match[1]);
	if (!token) {
		try {
			token = new URL(req.url, "http://localhost").searchParams.get("token") || "";
		} catch {}
	}
	const payload = verifyWispToken(token);
	if (!payload) return deny(socket, "401 Unauthorized");
	const user = getUser(payload.u);
	if (!user || user.effectivelyBlocked) return deny(socket, "401 Unauthorized");

	const settings = getSettings();
	if (
		(isStaffRole(user.role) && !settings.proxyAllowStaffBrowsing) ||
		(settings.maintenanceMode && !isAdminRole(user.role)) ||
		(settings.quarantineMode && !isAdminRole(user.role)) ||
		user.mustChangePassword ||
		(!isAdminRole(user.role) && !isUserScheduleOpen(user, settings.timezone))
	) {
		return deny(socket, "401 Unauthorized");
	}

	const key = keyFor(user.username);
	const limit = readLimits(user.username, payload);
	limits.set(key, limit);
	if ((connections.get(key) || 0) >= limit.connections) {
		return deny(socket, "503 Service Unavailable");
	}
	connections.set(key, (connections.get(key) || 0) + 1);
	socket.once("close", () => {
		connections.set(key, Math.max(0, (connections.get(key) || 1) - 1));
	});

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

server.listen(PORT, "0.0.0.0", () => {
	console.log(`Wisp worker escuchando en :${PORT}`);
});

function shutdown() {
	server.close(() => process.exit(0));
	setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
