import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getUser } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FEATURES_FILE = path.join(DATA_DIR, "user-features.json");

let db = { features: {}, trials: {} };

function load() {
	try {
		if (!fs.existsSync(FEATURES_FILE)) {
			save();
			return;
		}
		const parsed = JSON.parse(fs.readFileSync(FEATURES_FILE, "utf8"));
		db = {
			features: parsed?.features && typeof parsed.features === "object" ? parsed.features : {},
			trials: parsed?.trials && typeof parsed.trials === "object" ? parsed.trials : {},
		};
	} catch {
		db = { features: {}, trials: {} };
	}
}

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	const tmp = `${FEATURES_FILE}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, FEATURES_FILE);
}

function userKey(username) {
	return String(username || "").toLowerCase();
}

function isAdminLike(user) {
	if (!user) return false;
	if (user.role === "creator" || user.role === "admin") return true;
	return Array.isArray(user.roles) && user.roles.some((role) => role === "creator" || role === "admin");
}

export function hasFeature(username, key) {
	const user = getUser(username);
	if (isAdminLike(user)) return true;
	const features = db.features[userKey(username)] || {};
	if (features[key]?.grantedAt) {
		if (!features[key].expiresAt || new Date(features[key].expiresAt).getTime() > Date.now()) return true;
	}
	const trial = db.trials[userKey(username)]?.[key];
	if (trial?.until && new Date(trial.until).getTime() > Date.now()) return true;
	return false;
}

// Feature publicitaria: el creador la tiene siempre; admin/moderador no la
// heredan automáticamente (solo tienen bloqueo parcial por rol).
export function hasNoAds(username) {
	const user = getUser(username);
	if (!user) return false;
	const isCreator =
		user.role === "creator" ||
		(Array.isArray(user.roles) && user.roles.includes("creator"));
	if (isCreator) return true;
	const entry = db.features[userKey(username)]?.no_ads;
	if (!entry?.grantedAt) return false;
	if (!entry.expiresAt) return true;
	return new Date(entry.expiresAt).getTime() > Date.now();
}

export function featureExpiresAt(username, key) {
	const entry = db.features[userKey(username)]?.[key];
	return entry?.expiresAt || null;
}

export function grantFeature(username, key, actor = "", expiresAt = null) {
	const name = String(username || "").trim();
	if (!name || !getUser(name)) return { error: "invalid-user" };
	if (!key) return { error: "invalid-key" };
	const entry = {
		grantedAt: new Date().toISOString(),
		grantedBy: String(actor || "").slice(0, 64),
	};
	if (expiresAt) entry.expiresAt = String(expiresAt);
	db.features[userKey(name)] = db.features[userKey(name)] || {};
	db.features[userKey(name)][key] = entry;
	save();
	return { ok: true };
}

export function revokeFeature(username, key, actor = "") {
	const name = String(username || "").trim();
	db.features[userKey(name)] = db.features[userKey(name)] || {};
	delete db.features[userKey(name)][key];
	save();
	return { ok: true };
}

export function hasUsedTrial(username, key) {
	return Boolean(db.trials[userKey(username)]?.[key]?.used);
}

export function requestTrial(username, key, hours = 48) {
	const name = String(username || "").trim();
	if (!name || !getUser(name)) return { error: "invalid-user" };
	if (!key) return { error: "invalid-key" };
	db.trials[userKey(name)] = db.trials[userKey(name)] || {};
	if (db.trials[userKey(name)][key]?.used) return { error: "already-used" };
	const until = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
	db.trials[userKey(name)][key] = { used: true, until, requestedAt: new Date().toISOString() };
	save();
	return { ok: true, until };
}

export function trialUntil(username, key) {
	return db.trials[userKey(username)]?.[key]?.until || null;
}

export function listFeatureUsers(key) {
	const out = [];
	for (const [username, features] of Object.entries(db.features)) {
		if (features?.[key]?.grantedAt) out.push({ username, ...features[key] });
	}
	return out;
}

export function listTrialUsers(key) {
	const out = [];
	for (const [username, trials] of Object.entries(db.trials)) {
		if (trials?.[key]) out.push({ username, ...trials[key] });
	}
	return out;
}

load();
