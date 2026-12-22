import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "access-tokens.json");

const tokens = new Map();
const byHash = new Map();
let saveTimer = null;
let dirty = false;

// Retención acotada: los tokens expirados/revocados viejos se podan y el
// número total de registros retenidos tiene un tope duro.
const MAX_RETAINED_TOKENS = 5000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function pruneTokens() {
	const now = Date.now();
	let changed = false;
	for (const [id, record] of [...tokens]) {
		if (record.status === "active" && Number(record.expiresAt) && Number(record.expiresAt) <= now) {
			record.status = "expired";
			record.closedAt = record.closedAt || new Date(Number(record.expiresAt)).toISOString();
			changed = true;
		}
		if (record.status === "active") continue;
		const closedAt = Date.parse(record.revokedAt || record.closedAt || "") || Number(record.expiresAt) || 0;
		if (closedAt && now - closedAt > RETENTION_MS) {
			tokens.delete(id);
			byHash.delete(record.hash);
			changed = true;
		}
	}
	if (tokens.size > MAX_RETAINED_TOKENS) {
		const sorted = [...tokens.values()].sort((a, b) => {
			const aActive = a.status === "active" ? 1 : 0;
			const bActive = b.status === "active" ? 1 : 0;
			if (aActive !== bActive) return aActive - bActive;
			return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
		});
		for (const record of sorted) {
			if (tokens.size <= MAX_RETAINED_TOKENS) break;
			tokens.delete(record.id);
			byHash.delete(record.hash);
			changed = true;
		}
	}
	return changed;
}

function hashToken(token) {
	return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function load() {
	try {
		const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
		const list = Array.isArray(raw) ? raw : Array.isArray(raw?.tokens) ? raw.tokens : [];
		for (const record of list) {
			if (!record || !record.id || !record.hash) continue;
			tokens.set(record.id, record);
			byHash.set(record.hash, record.id);
		}
		if (pruneTokens()) dirty = true;
	} catch {}
}

function saveNow() {
	if (saveTimer) {
		clearTimeout(saveTimer);
		saveTimer = null;
	}
	dirty = false;
	pruneTokens();
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = FILE + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify({ tokens: [...tokens.values()] }, null, 2), {
			mode: 0o600,
		});
		fs.renameSync(tmp, FILE);
	} catch (err) {
		console.error("[access-tokens] no se pudo guardar:", err.message);
	}
}

function scheduleSave() {
	dirty = true;
	if (saveTimer) return;
	saveTimer = setTimeout(saveNow, 2000);
	if (saveTimer.unref) saveTimer.unref();
}

function normalizeStatus(record) {
	if (!record) return "missing";
	if (record.status !== "active") return record.status;
	if (Number(record.expiresAt) && Number(record.expiresAt) <= Date.now()) {
		record.status = "expired";
		record.closedAt = record.closedAt || new Date().toISOString();
		scheduleSave();
		return "expired";
	}
	return "active";
}

export function createAccessToken({
	sessionId,
	username,
	deviceId = "",
	ip = "",
	userAgent = "",
	expiresAt = 0,
} = {}) {
	pruneTokens();
	const raw = crypto.randomBytes(32).toString("base64url");
	const id = crypto.randomBytes(8).toString("hex");
	const now = Date.now();
	const expiry = Number(expiresAt) || now + 24 * 60 * 60 * 1000;
	const record = {
		id,
		hash: hashToken(raw),
		username: String(username || "").slice(0, 64),
		sessionId: String(sessionId || "").slice(0, 32),
		deviceId: String(deviceId || "").slice(0, 80),
		ip: String(ip || "").slice(0, 64),
		userAgent: String(userAgent || "").slice(0, 200),
		createdAt: new Date(now).toISOString(),
		lastSeenAt: new Date(now).toISOString(),
		lastPath: "",
		lastMethod: "",
		expiresAt: expiry,
		status: "active",
		revokedAt: null,
		closedAt: null,
		reason: "",
	};
	tokens.set(id, record);
	byHash.set(record.hash, id);
	saveNow();
	return { raw, record };
}

export function lookupAccessToken(raw) {
	if (!raw) return null;
	const id = byHash.get(hashToken(raw));
	if (!id) return null;
	const record = tokens.get(id) || null;
	normalizeStatus(record);
	return record;
}

export function verifyAccessToken(raw) {
	const record = lookupAccessToken(raw);
	return normalizeStatus(record) === "active" ? record : null;
}

export function touchAccessToken(record, { path: target = "", method = "", ip = "", userAgent = "", expiresAt = 0 } = {}) {
	if (!record || record.status !== "active") return;
	const now = Date.now();
	const lastSeen = new Date(record.lastSeenAt || 0).getTime();
	const nextPath = String(target || "").slice(0, 300);
	const changed =
		!lastSeen ||
		now - lastSeen > 30_000 ||
		nextPath !== (record.lastPath || "") ||
		String(ip || "") !== (record.ip || "");
	if (!changed) return;
	record.lastSeenAt = new Date(now).toISOString();
	if (nextPath) record.lastPath = nextPath;
	record.lastMethod = String(method || "").slice(0, 12);
	if (ip) record.ip = String(ip).slice(0, 64);
	if (userAgent) record.userAgent = String(userAgent).slice(0, 200);
	if (Number(expiresAt) > Number(record.expiresAt)) record.expiresAt = Number(expiresAt);
	scheduleSave();
}

export function revokeAccessToken(id, reason = "revoked") {
	const record = tokens.get(String(id || ""));
	if (!record) return null;
	if (record.status === "active") {
		record.status = "revoked";
		record.revokedAt = new Date().toISOString();
		record.closedAt = record.closedAt || record.revokedAt;
		record.reason = String(reason || "revoked").slice(0, 120);
		scheduleSave();
	}
	return record;
}

export function revokeSessionTokens(sessionId, reason = "session-closed") {
	const wanted = String(sessionId || "");
	const removed = [];
	for (const record of tokens.values()) {
		if (record.sessionId !== wanted || record.status !== "active") continue;
		record.status = reason === "expired" ? "expired" : "revoked";
		record.revokedAt = new Date().toISOString();
		record.closedAt = record.closedAt || record.revokedAt;
		record.reason = String(reason || "session-closed").slice(0, 120);
		removed.push(record);
	}
	if (removed.length) scheduleSave();
	return removed;
}

export function sessionHasAccessToken(sessionId) {
	const wanted = String(sessionId || "");
	for (const record of tokens.values()) if (record.sessionId === wanted) return true;
	return false;
}

export function activeAccessTokenForSession(sessionId) {
	const wanted = String(sessionId || "");
	for (const record of tokens.values()) {
		if (record.sessionId === wanted && normalizeStatus(record) === "active") return record;
	}
	return null;
}

export function listAccessTokens({ limit = 300 } = {}) {
	return [...tokens.values()]
		.map((record) => ({ ...record, status: normalizeStatus(record) }))
		.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
		.slice(0, Math.max(1, Number(limit) || 300));
}

export function getAccessToken(id) {
	return tokens.get(String(id || "")) || null;
}

export function flushAccessTokens() {
	if (dirty || saveTimer) saveNow();
}

load();
if (dirty) saveNow();
