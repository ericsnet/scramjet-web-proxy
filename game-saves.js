import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const SAVES_DIR = path.join(DATA_DIR, "game-saves");
export const MAX_SAVE_BYTES = 1024 * 1024;

fs.mkdirSync(SAVES_DIR, { recursive: true, mode: 0o700 });

function safeUserDir(username) {
	const clean = String(username || "")
		.toLowerCase()
		.replace(/[^a-z0-9_-]/g, "_")
		.slice(0, 80);
	return clean || "unknown";
}

function safeGameId(gameId) {
	const clean = String(gameId || "")
		.toLowerCase()
		.replace(/[^a-z0-9_-]/g, "_")
		.slice(0, 80);
	return clean || "unknown";
}

function saveFile(username, gameId) {
	const dir = path.join(SAVES_DIR, safeUserDir(username));
	return path.join(dir, `${safeGameId(gameId)}.json`);
}

function readSave(file) {
	try {
		if (!fs.existsSync(file)) return null;
		const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
		if (!parsed || typeof parsed !== "object") return null;
		const version = Number.isInteger(parsed.version) && parsed.version > 0 ? parsed.version : 0;
		if (!version || !parsed.data || typeof parsed.data !== "object") return null;
		return {
			data: parsed.data,
			version,
			updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
		};
	} catch {
		return null;
	}
}

function writeSave(file, record) {
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(record), { mode: 0o600 });
	fs.renameSync(tmp, file);
}

export function getGameSave(username, gameId) {
	const current = readSave(saveFile(username, gameId));
	if (!current) {
		return { ok: true, data: null, version: 0, updatedAt: null };
	}
	return { ok: true, ...current };
}

export function putGameSave({ username, gameId, data, baseVersion, userAgent = "" }) {
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		return { error: "invalid-data" };
	}
	let serialized;
	try {
		serialized = JSON.stringify(data);
	} catch {
		return { error: "invalid-data" };
	}
	if (Buffer.byteLength(serialized, "utf8") > MAX_SAVE_BYTES) {
		return { error: "too-large" };
	}
	const base = Number(baseVersion);
	if (!Number.isInteger(base) || base < 0) {
		return { error: "invalid-version" };
	}
	const file = saveFile(username, gameId);
	const current = readSave(file);
	const currentVersion = current?.version || 0;
	if (base !== currentVersion) {
		return {
			error: "conflict",
			current: current
				? { data: current.data, version: current.version, updatedAt: current.updatedAt }
				: { data: null, version: 0, updatedAt: null },
		};
	}
	const record = {
		data,
		version: currentVersion + 1,
		updatedAt: new Date().toISOString(),
		updatedBy: String(userAgent || "").slice(0, 160),
	};
	writeSave(file, record);
	return { ok: true, version: record.version, updatedAt: record.updatedAt };
}

export function deleteGameSave(username, gameId, baseVersion) {
	const file = saveFile(username, gameId);
	const current = readSave(file);
	const currentVersion = current?.version || 0;
	const base = Number(baseVersion);
	if (!Number.isInteger(base) || base !== currentVersion) {
		return { error: "conflict", current: current ? { ...current } : { data: null, version: 0, updatedAt: null } };
	}
	try {
		if (fs.existsSync(file)) fs.unlinkSync(file);
	} catch {
		return { error: "storage" };
	}
	return { ok: true, version: currentVersion + 1 };
}
