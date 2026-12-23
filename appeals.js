import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "appeals.json");

let db = { appeals: [] };

function load() {
	try {
		if (!fs.existsSync(FILE)) return;
		const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
		if (Array.isArray(data.appeals)) db.appeals = data.appeals;
	} catch {
		db = { appeals: [] };
	}
}

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	const tmp = `${FILE}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, FILE);
}

function clean(value, max = 2000) {
	return String(value ?? "").trim().slice(0, max);
}

export function listAppeals() {
	return db.appeals
		.slice()
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
		.map((appeal) => ({ ...appeal, replies: [...(appeal.replies || [])] }));
}

export function getAppeal(id) {
	return db.appeals.find((appeal) => appeal.id === String(id || "")) || null;
}

export function listAppealsForUser(username) {
	const wanted = String(username || "").toLowerCase();
	return db.appeals
		.filter((appeal) => String(appeal.username || "").toLowerCase() === wanted)
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
		.map((appeal) => ({ ...appeal, replies: [...(appeal.replies || [])] }));
}

export function createAppeal(username, message) {
	const name = clean(username, 64);
	const text = clean(message, 2000);
	if (!name || !text) return { error: "invalid" };
	const existing = db.appeals.find(
		(appeal) =>
			String(appeal.username || "").toLowerCase() === name.toLowerCase() &&
			appeal.status === "open",
	);
	if (existing) {
		existing.messages = Array.isArray(existing.messages) ? existing.messages : [];
		existing.messages.push({ by: name, text, at: new Date().toISOString() });
		existing.updatedAt = new Date().toISOString();
		save();
		return { appeal: { ...existing } };
	}
	const now = new Date().toISOString();
	const appeal = {
		id: crypto.randomBytes(8).toString("hex"),
		username: name,
		status: "open",
		createdAt: now,
		updatedAt: now,
		messages: [{ by: name, text, at: now }],
		replies: [],
	};
	db.appeals.unshift(appeal);
	save();
	return { appeal: { ...appeal } };
}

export function addReply(id, by, text) {
	const appeal = getAppeal(id);
	if (!appeal) return { error: "notfound" };
	const cleanText = clean(text, 2000);
	if (!cleanText) return { error: "empty" };
	appeal.replies = Array.isArray(appeal.replies) ? appeal.replies : [];
	appeal.replies.push({ by: clean(by, 64), text: cleanText, at: new Date().toISOString() });
	appeal.updatedAt = new Date().toISOString();
	save();
	return { appeal: { ...appeal } };
}

export function setAppealStatus(id, status) {
	const appeal = getAppeal(id);
	if (!appeal) return { error: "notfound" };
	if (!["open", "closed"].includes(status)) return { error: "invalid" };
	appeal.status = status;
	appeal.updatedAt = new Date().toISOString();
	save();
	return { appeal: { ...appeal } };
}

load();
