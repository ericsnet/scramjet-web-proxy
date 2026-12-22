import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getSettings } from "./settings.js";
import { canAssignRole, canManageRole, normalizeRoleList } from "./roles.js";
import { pruneVaults } from "./vault.js";
import { removeSubscriptionsExcept } from "./push.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
let BACKUP_DIR = process.env.BACKUP_DIR || "/var/backups/proxy";
const KEY_FILE =
	process.env.BACKUP_KEY_FILE || path.join(DATA_DIR, "backup.key");

function ensureDir() {
	try {
		fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
	} catch {
		BACKUP_DIR = path.join(__dirname, "backups");
		fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
	}
}

function usersMap() {
	try {
		return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "users.json"), "utf8"))
			.users || {};
	} catch {
		return {};
	}
}

function groupsList() {
	try {
		const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "groups.json"), "utf8"));
		return Array.isArray(data.groups) ? data.groups : [];
	} catch {
		return [];
	}
}

function backupKey() {
	if (!fs.existsSync(KEY_FILE)) {
		fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true, mode: 0o700 });
		fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString("hex"), {
			mode: 0o600,
		});
	}
	const raw = fs.readFileSync(KEY_FILE, "utf8").trim();
	if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
	if (raw.length >= 32) return crypto.createHash("sha256").update(raw).digest();
	throw new Error("Clave de backup no válida.");
}

function encrypt(payload) {
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", backupKey(), iv);
	const data = Buffer.concat([
		cipher.update(JSON.stringify(payload), "utf8"),
		cipher.final(),
	]);
	return Buffer.concat([Buffer.from("WPB1"), iv, cipher.getAuthTag(), data]);
}

function decrypt(buffer) {
	if (buffer.subarray(0, 4).toString() !== "WPB1" || buffer.length < 32) {
		throw new Error("Formato de backup no válido.");
	}
	const iv = buffer.subarray(4, 16);
	const tag = buffer.subarray(16, 32);
	const decipher = crypto.createDecipheriv("aes-256-gcm", backupKey(), iv);
	decipher.setAuthTag(tag);
	const data = Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]);
	return JSON.parse(data.toString("utf8"));
}

function sanitizedUsers() {
	const source = usersMap();
	const out = {};
	for (const [name, user] of Object.entries(source)) {
		out[name] = {
			role: user.role,
			roles: Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role],
			blocked: !!user.blocked,
			blockedUntil: user.blockedUntil || null,
			mustChangePassword: !!user.mustChangePassword,
			createdAt: user.createdAt || null,
			lang: user.lang || "",
			schedule: user.schedule || null,
			blockedSites: Array.isArray(user.blockedSites) ? user.blockedSites : [],
			siteMessages:
				user.siteMessages && typeof user.siteMessages === "object"
					? user.siteMessages
					: {},
			unblockOverrides: Array.isArray(user.unblockOverrides)
				? user.unblockOverrides
				: [],
			group: user.group || "",
			groupOnboarded: !!user.groupOnboarded,
			groupRules: user.groupRules !== false,
		};
	}
	return out;
}

function fileStamp(date = new Date()) {
	const pad = (n) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
		date.getDate(),
	)}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

export function pruneBackups() {
	ensureDir();
	const settings = getSettings();
	const days = Math.max(1, Number(settings.backupRetentionDays) || 14);
	const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
	for (const name of fs.readdirSync(BACKUP_DIR)) {
		if (!name.endsWith(".enc")) continue;
		const full = path.join(BACKUP_DIR, name);
		try {
			if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full);
		} catch {}
	}
}

export function createBackup(reason = "manual") {
	ensureDir();
	const payload = {
		version: 2,
		sanitized: true,
		exportedAt: new Date().toISOString(),
		reason,
		users: sanitizedUsers(),
		settings: getSettings(),
		groups: groupsList(),
	};
	const encrypted = encrypt(payload);
	let name = `backup-${fileStamp()}.json.enc`;
	let full = path.join(BACKUP_DIR, name);
	let counter = 1;
	while (fs.existsSync(full)) {
		name = `backup-${fileStamp()}-${counter}.json.enc`;
		full = path.join(BACKUP_DIR, name);
		counter++;
	}
	fs.writeFileSync(full, encrypted, { mode: 0o600 });
	pruneBackups();
	return { name, size: fs.statSync(full).size, exportedAt: payload.exportedAt };
}

export function listBackups() {
	ensureDir();
	return fs
		.readdirSync(BACKUP_DIR)
		.filter((name) => name.endsWith(".enc"))
		.map((name) => {
			const full = path.join(BACKUP_DIR, name);
			const stat = fs.statSync(full);
			return {
				name,
				size: stat.size,
				createdAt: stat.mtime.toISOString(),
			};
		})
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export function backupPath(name) {
	const safe = path.basename(String(name || ""));
	if (!safe.endsWith(".enc")) return null;
	const full = path.join(BACKUP_DIR, safe);
	if (!fs.existsSync(full)) return null;
	return full;
}

export function restoreBackup(name, { actorRole = "admin", actorUsername = "" } = {}) {
	const full = backupPath(name);
	if (!full) return { error: "notfound" };
	let data;
	try {
		data = decrypt(fs.readFileSync(full));
	} catch {
		return { error: "invalid" };
	}
	if (
		data.version !== 2 ||
		!data.users ||
		typeof data.users !== "object" ||
		Array.isArray(data.users) ||
		!data.settings ||
		typeof data.settings !== "object"
	) {
		return { error: "invalid" };
	}

	createBackup("before-restore");
	const current = usersMap();
	const exportedAt = new Date(data.exportedAt || 0).getTime();
	const restored = {};
	const skipped = [];
	for (const [name, record] of Object.entries(data.users)) {
		if (!record || typeof record !== "object") continue;
		const previous = current[name] || null;
		// Si la cuenta se creó después de la copia (borrada y recreada),
		// no se le aplica el estado antiguo.
		if (
			previous &&
			Number.isFinite(exportedAt) &&
			exportedAt > 0 &&
			new Date(previous.createdAt || 0).getTime() > exportedAt
		) {
			restored[name] = previous;
			skipped.push({ username: name, reason: "recreated" });
			continue;
		}
		// Las copias antiguas no guardaban `roles`: en ese caso se conservan
		// los roles actuales en vez de degradar a un único rol.
		const storedRoles = Array.isArray(record.roles) && record.roles.length
			? record.roles
			: previous?.roles?.length
				? previous.roles
				: [record.role || "user"];
		const wantedRoles = normalizeRoleList(storedRoles);
		const wantedRole = wantedRoles.includes("creator")
			? "creator"
			: wantedRoles.includes("admin")
				? "admin"
				: wantedRoles.includes("moderator")
					? "moderator"
					: wantedRoles[0] || "user";
		// Restaurar roles o bloqueos exige autoridad suficiente: un admin no
		// revive ni bloquea a otro admin o al creator.
		const privilegeChanged =
			!previous ||
			previous.role !== wantedRole ||
			!!previous.blocked !== !!record.blocked ||
			(previous.roles || []).join(",") !== wantedRoles.join(",");
		if (
			privilegeChanged &&
			actorRole !== "creator" &&
			(!canAssignRole(actorRole, wantedRole) ||
				(previous && !canManageRole(actorRole, previous.role)) ||
				!canManageRole(actorRole, wantedRole))
		) {
			if (previous) restored[name] = previous;
			skipped.push({ username: name, reason: "forbidden" });
			continue;
		}
		if (wantedRole === "creator" && actorRole !== "creator") {
			if (previous) restored[name] = previous;
			skipped.push({ username: name, reason: "forbidden" });
			continue;
		}
		const roles = wantedRoles;
		const role = wantedRole;
		restored[name] = {
			...previous,
			role,
			roles,
			password: previous?.password || "!disabled",
			// MFA y condición de cuenta de prueba nunca se quitan al restaurar.
			mfa: previous?.mfa ?? null,
			testUser: !!previous?.testUser,
			blocked: !!record.blocked,
			blockedUntil: record.blockedUntil || null,
			blockMessage: previous?.blockMessage || "",
			notes: previous?.notes || "",
			mustChangePassword: previous?.password ? !!record.mustChangePassword : true,
			createdAt: record.createdAt || previous?.createdAt || new Date().toISOString(),
			lastLoginAt: previous?.lastLoginAt || null,
			lastSeenAt: previous?.lastSeenAt || null,
			loginCount: previous?.loginCount || 0,
			blockedSites: Array.isArray(record.blockedSites) ? record.blockedSites : [],
			siteMessages:
				record.siteMessages && typeof record.siteMessages === "object"
					? record.siteMessages
					: {},
			unblockOverrides: Array.isArray(record.unblockOverrides)
				? record.unblockOverrides
				: [],
			lang: record.lang || "",
			schedule: record.schedule || null,
			group: typeof record.group === "string" ? record.group : previous?.group || "",
			groupOnboarded:
				record.groupOnboarded !== undefined
					? !!record.groupOnboarded
					: !!previous?.groupOnboarded,
			groupRules:
				record.groupRules !== undefined
					? record.groupRules !== false
					: previous?.groupRules !== false,
		};
	}
	// Conservar cuentas actuales que no están en la copia solo si el actor
	// puede gestionarlas; si no, se dejan como estaban (no se borran).
	for (const [name, previous] of Object.entries(current)) {
		if (restored[name]) continue;
		if (actorRole === "creator" || canManageRole(actorRole, previous.role)) {
			continue;
		}
		restored[name] = previous;
		skipped.push({ username: name, reason: "kept" });
	}
	const write = (file, content) => {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = path.join(DATA_DIR, `${file}.tmp`);
		fs.writeFileSync(tmp, JSON.stringify(content, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, path.join(DATA_DIR, file));
	};
	write("users.json", { users: restored });
	write("settings.json", data.settings);
	if (Array.isArray(data.groups)) write("groups.json", { groups: data.groups });
	const usernames = Object.keys(restored);
	const removedVaults = pruneVaults(usernames);
	const removedPush = removeSubscriptionsExcept(usernames);
	return { ok: true, skipped, removedVaults, removedPush };
}

export function backupCount() {
	try {
		return listBackups().length;
	} catch {
		return 0;
	}
}
