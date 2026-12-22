import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const webpush = require("web-push");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "push.json");
const MAX_PER_USER = 5;
const MAX_SUBSCRIPTIONS = 5000;

let db = { vapid: null, subscriptions: [] };

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	const tmp = `${FILE}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, FILE);
}

function load() {
	try {
		if (!fs.existsSync(FILE)) return;
		const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
		db = {
			vapid:
				data.vapid && data.vapid.publicKey && data.vapid.privateKey
					? { publicKey: data.vapid.publicKey, privateKey: data.vapid.privateKey }
					: null,
			subscriptions: (Array.isArray(data.subscriptions) ? data.subscriptions : []).filter(
				(entry) => entry && isAllowedPushEndpoint(entry.endpoint),
			),
		};
	} catch (err) {
		console.error("No se pudo cargar push.json:", err.message);
	}
}

function ensureKeys() {
	if (db.vapid) return;
	db.vapid = webpush.generateVAPIDKeys();
	save();
}

function configure() {
	ensureKeys();
	webpush.setVapidDetails(
		process.env.VAPID_SUBJECT || "mailto:admin@localhost",
		db.vapid.publicKey,
		db.vapid.privateKey,
	);
}

function sameUser(a, b) {
	return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

// Solo se aceptan endpoints de los servicios push conocidos. Rechaza
// además destinos loopback/privados/link-local aunque estuvieran en la lista.
const PUSH_EXACT_HOSTS = new Set([
	"fcm.googleapis.com",
	"updates.push.services.mozilla.com",
	"web.push.apple.com",
]);
const PUSH_HOST_SUFFIXES = [
	".notify.bing.com",
	".push.apple.com",
	".notify.windows.com",
	".push.services.mozilla.com",
	".push.samsungosp.com",
];

function isPrivateOrLoopbackHost(hostname) {
	const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
	if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home")) {
		return true;
	}
	if (!net.isIP(host)) return false;
	if (host.includes(":")) {
		const lower = host.toLowerCase();
		if (lower === "::1" || lower === "::") return true;
		if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true; // fc00::/7
		if (/^fe[89ab][0-9a-f]:/.test(lower)) return true; // fe80::/10
		return false;
	}
	const parts = host.split(".").map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
	if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
	if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
	if (parts[0] === 192 && parts[1] === 168) return true;
	if (parts[0] === 169 && parts[1] === 254) return true;
	if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT 100.64/10
	return false;
}

function isAllowedPushEndpoint(endpoint) {
	let parsed;
	try {
		parsed = new URL(String(endpoint || ""));
	} catch {
		return false;
	}
	if (parsed.protocol !== "https:") return false;
	if (parsed.username || parsed.password) return false;
	if (parsed.port && parsed.port !== "443") return false;
	const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
	if (!host || isPrivateOrLoopbackHost(host)) return false;
	if (PUSH_EXACT_HOSTS.has(host)) return true;
	return PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

function cleanSubscription(input) {
	const endpoint = String(input?.endpoint || "").trim().slice(0, 2048);
	let parsed;
	try {
		parsed = new URL(endpoint);
	} catch {
		return null;
	}
	if (parsed.protocol !== "https:") return null;
	if (!isAllowedPushEndpoint(endpoint)) return null;
	const p256dh = String(input?.keys?.p256dh || "").trim().slice(0, 512);
	const auth = String(input?.keys?.auth || "").trim().slice(0, 256);
	if (!p256dh || !auth) return null;
	return { endpoint, keys: { p256dh, auth } };
}

function labelFor(userAgent) {
	const ua = String(userAgent || "").slice(0, 160);
	if (/iPhone|iPad|iPod/i.test(ua)) return "iPhone / iPad";
	if (/Android/i.test(ua)) return /Firefox/i.test(ua) ? "Android · Firefox" : "Android · Chrome";
	if (/Firefox/i.test(ua)) return "Firefox";
	if (/Edg\//i.test(ua)) return "Edge";
	if (/Chrome/i.test(ua)) return "Chrome";
	if (/Safari/i.test(ua)) return "Safari";
	return "Navegador";
}

function trim() {
	if (db.subscriptions.length <= MAX_SUBSCRIPTIONS) return;
	db.subscriptions = db.subscriptions.slice(db.subscriptions.length - MAX_SUBSCRIPTIONS);
}

export function pushPublicKey() {
	ensureKeys();
	return db.vapid.publicKey;
}

export function subscribe({
	username,
	deviceId = "",
	subscription,
	userAgent = "",
} = {}) {
	const clean = cleanSubscription(subscription);
	if (!clean) return { error: "invalid" };
	if (!username) return { error: "forbidden" };
	const device = String(deviceId || "").slice(0, 120);

	// Un dispositivo pertenece a una sola cuenta: al entrar otra persona,
	// se retiran las suscripciones anteriores de ese navegador. Las demás
	// suscripciones del mismo usuario (otros dispositivos) se conservan.
	if (device) {
		db.subscriptions = db.subscriptions.filter(
			(entry) => entry.deviceId !== device,
		);
	}
	// El mismo endpoint solo puede estar una vez.
	db.subscriptions = db.subscriptions.filter(
		(entry) => entry.endpoint !== clean.endpoint,
	);

	const mine = db.subscriptions.filter((entry) => sameUser(entry.username, username));
	if (mine.length >= MAX_PER_USER) {
		const oldest = mine.sort(
			(a, b) => new Date(a.createdAt) - new Date(b.createdAt),
		)[0];
		db.subscriptions = db.subscriptions.filter((entry) => entry.id !== oldest.id);
	}

	const entry = {
		id: crypto.randomBytes(8).toString("hex"),
		username,
		deviceId: device,
		endpoint: clean.endpoint,
		keys: clean.keys,
		label: labelFor(userAgent),
		userAgent: String(userAgent || "").slice(0, 200),
		createdAt: new Date().toISOString(),
		lastSeen: new Date().toISOString(),
	};
	db.subscriptions.push(entry);
	trim();
	save();
	return { ok: true, id: entry.id };
}

export function claimDevice({ deviceId, username } = {}) {
	const device = String(deviceId || "");
	if (!device || !username) return { removed: 0 };
	const before = db.subscriptions.length;
	db.subscriptions = db.subscriptions.filter(
		(entry) => entry.deviceId !== device || sameUser(entry.username, username),
	);
	const removed = before - db.subscriptions.length;
	if (removed) save();
	return { removed };
}

export function unsubscribe({ username, endpoint = "", id = "" } = {}) {
	const before = db.subscriptions.length;
	db.subscriptions = db.subscriptions.filter((entry) => {
		if (!sameUser(entry.username, username)) return true;
		if (id && entry.id === String(id)) return false;
		if (endpoint && entry.endpoint === String(endpoint)) return false;
		return true;
	});
	const removed = before - db.subscriptions.length;
	if (removed) save();
	return { removed };
}

export function unsubscribeDevice({ deviceId, username } = {}) {
	const device = String(deviceId || "");
	const before = db.subscriptions.length;
	db.subscriptions = db.subscriptions.filter(
		(entry) =>
			entry.deviceId !== device || !sameUser(entry.username, username),
	);
	const removed = before - db.subscriptions.length;
	if (removed) save();
	return { removed };
}

export function unsubscribeAll(username) {
	const before = db.subscriptions.length;
	db.subscriptions = db.subscriptions.filter(
		(entry) => !sameUser(entry.username, username),
	);
	const removed = before - db.subscriptions.length;
	if (removed) save();
	return { removed };
}

export function removeSubscriptionsExcept(allowedUsernames) {
	const allowed = new Set(
		[...(allowedUsernames || [])].map((name) => String(name).toLowerCase()),
	);
	const before = db.subscriptions.length;
	db.subscriptions = db.subscriptions.filter((entry) =>
		allowed.has(String(entry.username || "").toLowerCase()),
	);
	const removed = before - db.subscriptions.length;
	if (removed) save();
	return removed;
}

export function listSubscriptions(username, currentDevice = "") {
	return db.subscriptions
		.filter((entry) => sameUser(entry.username, username))
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
		.map((entry) => ({
			id: entry.id,
			label: entry.label,
			createdAt: entry.createdAt,
			lastSeen: entry.lastSeen,
			current: Boolean(currentDevice) && entry.deviceId === currentDevice,
		}));
}

export function subscriptionCount(username) {
	return db.subscriptions.filter((entry) => sameUser(entry.username, username)).length;
}

export async function sendToUser(username, payload) {
	const targets = db.subscriptions.filter((entry) => sameUser(entry.username, username));
	if (!targets.length) return { sent: 0, removed: 0 };
	let sent = 0;
	let removed = 0;
	const body = JSON.stringify(payload);
	await Promise.all(
		targets.map(async (entry) => {
			if (!isAllowedPushEndpoint(entry.endpoint)) {
				db.subscriptions = db.subscriptions.filter((item) => item.id !== entry.id);
				removed += 1;
				return;
			}
			try {
				await webpush.sendNotification(
					{ endpoint: entry.endpoint, keys: entry.keys },
					body,
					{ TTL: 600, urgency: "high" },
				);
				sent += 1;
				entry.lastSeen = new Date().toISOString();
			} catch (err) {
				if (err?.statusCode === 404 || err?.statusCode === 410) {
					db.subscriptions = db.subscriptions.filter((item) => item.id !== entry.id);
					removed += 1;
				} else {
					console.error(
						`Push falló (${err?.statusCode || "sin código"}):`,
						String(err?.body || err?.message || err).slice(0, 200),
					);
				}
			}
		}),
	);
	if (removed) save();
	return { sent, removed };
}

export function flushPush() {
	save();
}

load();
configure();
