import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import sanitizeHtml from "sanitize-html";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "announcements.json");
const MAX_ANNOUNCEMENTS = 100;
const MAX_TITLE = 160;
const MAX_HTML = 200_000;

let db = { version: 1, announcements: [], seen: {} };

function cleanVisibility(value) {
	if (!value) return null;
	const date = new Date(String(value));
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isVisible(item, now = Date.now()) {
	if (!item?.active) return false;
	if (item.visibleFrom && new Date(item.visibleFrom).getTime() > now) return false;
	if (item.visibleUntil && new Date(item.visibleUntil).getTime() <= now) return false;
	return true;
}

export function announcementState(item, now = Date.now()) {
	if (!item?.active) return "hidden";
	if (item.visibleFrom && new Date(item.visibleFrom).getTime() > now) return "scheduled";
	if (item.visibleUntil && new Date(item.visibleUntil).getTime() <= now) return "expired";
	return "active";
}

function cleanHtml(value) {
	return sanitizeHtml(String(value || ""), {
		allowedTags: [
			"p", "br", "b", "strong", "i", "em", "u", "s", "strike",
			"ul", "ol", "li", "h2", "h3", "blockquote", "a", "img",
			"code", "pre", "span", "hr", "audio", "source", "details",
			"summary", "div",
		],
		allowedAttributes: {
			a: ["href", "title", "target", "rel"],
			img: ["src", "alt", "title", "width", "height", "loading"],
			span: [],
			audio: [
				"src",
				"controls",
				"preload",
				"data-song-title",
				"data-song-artist",
				"data-song-lyrics",
			],
			source: ["src", "type"],
			details: ["class", "open"],
			summary: ["class"],
			div: ["class"],
			pre: ["class"],
		},
		allowedSchemes: ["http", "https", "mailto"],
		allowedSchemesByTag: { img: ["http", "https", "data"] },
		allowProtocolRelative: false,
		transformTags: {
			a: (tagName, attribs) => ({
				tagName: "a",
				attribs: {
					...attribs,
					target: "_blank",
					rel: "noopener noreferrer",
				},
			}),
			img: (tagName, attribs) => {
				const next = { ...attribs, loading: "lazy" };
				// Solo imagenes incrustadas seguras; nada de data:text/html.
				if (
					next.src &&
					/^data:/i.test(next.src) &&
					!/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(next.src)
				) {
					delete next.src;
				}
				return { tagName: "img", attribs: next };
			},
		},
	});
}

function normalize(raw) {
	const announcements = Array.isArray(raw?.announcements)
		? raw.announcements
				.filter((item) => item && typeof item.id === "string")
				.map((item) => ({
					id: item.id,
					title: String(item.title || "").slice(0, MAX_TITLE),
					html: cleanHtml(item.html || ""),
					active: item.active !== false,
					author: String(item.author || "sistema").slice(0, 64),
					visibleFrom: cleanVisibility(item.visibleFrom),
					visibleUntil: cleanVisibility(item.visibleUntil),
					createdAt: item.createdAt || new Date().toISOString(),
					updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
				}))
		: [];
	const seen = {};
	if (raw?.seen && typeof raw.seen === "object") {
		for (const [user, ids] of Object.entries(raw.seen)) {
			if (!Array.isArray(ids)) continue;
			const unique = [...new Set(ids.filter((id) => typeof id === "string"))];
			if (unique.length) seen[String(user).toLowerCase()] = unique;
		}
	}
	return { version: 1, announcements, seen };
}

function load() {
	try {
		if (!fs.existsSync(FILE)) {
			save();
			return;
		}
		db = normalize(JSON.parse(fs.readFileSync(FILE, "utf8")));
	} catch (err) {
		console.error("No se pudo cargar announcements.json:", err.message);
		db = { version: 1, announcements: [], seen: {} };
	}
}

function save() {
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = `${FILE}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, FILE);
	} catch (err) {
		console.error("No se pudo guardar announcements.json:", err.message);
	}
}

export function flushAnnouncements() {
	save();
}

function pruneSeen() {
	const ids = new Set(db.announcements.map((item) => item.id));
	for (const user of Object.keys(db.seen)) {
		const next = db.seen[user].filter((id) => ids.has(id));
		if (next.length) db.seen[user] = next;
		else delete db.seen[user];
	}
}

export function listAnnouncements() {
	return db.announcements
		.slice()
		.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function getAnnouncement(id) {
	return db.announcements.find((item) => item.id === String(id || "")) || null;
}

export function unseenAnnouncements(username) {
	const key = String(username || "").toLowerCase();
	const seen = new Set(db.seen[key] || []);
	const now = Date.now();
	return listAnnouncements()
		.filter((item) => isVisible(item, now) && !seen.has(item.id))
		.map((item) => ({
			id: item.id,
			title: item.title,
			html: item.html,
			createdAt: item.createdAt,
			author: item.author,
			visibleFrom: item.visibleFrom,
			visibleUntil: item.visibleUntil,
		}));
}

export function markAnnouncementsSeen(username, ids) {
	const key = String(username || "").toLowerCase();
	if (!key) return { ok: false, error: "forbidden" };
	const valid = new Set(db.announcements.map((item) => item.id));
	const next = new Set(db.seen[key] || []);
	for (const id of Array.isArray(ids) ? ids : []) {
		if (valid.has(String(id))) next.add(String(id));
	}
	if (next.size) db.seen[key] = [...next];
	else delete db.seen[key];
	save();
	return { ok: true };
}

export function createAnnouncement({
	title,
	html,
	active,
	author,
	visibleFrom = null,
	visibleUntil = null,
}) {
	const cleanTitle = String(title || "").trim().slice(0, MAX_TITLE);
	const cleanBody = cleanHtml(html).slice(0, MAX_HTML);
	if (!cleanTitle && !cleanBody) return { error: "empty" };
	const now = new Date().toISOString();
	const item = {
		id: crypto.randomUUID(),
		title: cleanTitle,
		html: cleanBody,
		active: active !== false,
		author: String(author || "sistema").slice(0, 64),
		visibleFrom: cleanVisibility(visibleFrom),
		visibleUntil: cleanVisibility(visibleUntil),
		createdAt: now,
		updatedAt: now,
	};
	db.announcements.unshift(item);
	if (db.announcements.length > MAX_ANNOUNCEMENTS) {
		db.announcements = db.announcements.slice(0, MAX_ANNOUNCEMENTS);
		pruneSeen();
	}
	save();
	return { ok: true, announcement: item };
}

export function updateAnnouncement(
	id,
	{ title, html, active, resetSeen = true, visibleFrom, visibleUntil },
) {
	const item = getAnnouncement(id);
	if (!item) return { error: "notfound" };
	const cleanTitle = String(title || "").trim().slice(0, MAX_TITLE);
	const cleanBody = cleanHtml(html).slice(0, MAX_HTML);
	if (!cleanTitle && !cleanBody) return { error: "empty" };
	item.title = cleanTitle;
	item.html = cleanBody;
	item.active = active !== false;
	if (visibleFrom !== undefined) item.visibleFrom = cleanVisibility(visibleFrom);
	if (visibleUntil !== undefined) item.visibleUntil = cleanVisibility(visibleUntil);
	item.updatedAt = new Date().toISOString();
	if (resetSeen) {
		for (const user of Object.keys(db.seen)) {
			db.seen[user] = db.seen[user].filter((value) => value !== item.id);
			if (!db.seen[user].length) delete db.seen[user];
		}
	}
	save();
	return { ok: true, announcement: item };
}

export function deleteAnnouncement(id) {
	const key = String(id || "");
	const before = db.announcements.length;
	db.announcements = db.announcements.filter((item) => item.id !== key);
	if (db.announcements.length === before) return { error: "notfound" };
	pruneSeen();
	save();
	return { ok: true };
}

export function toggleAnnouncement(id, active) {
	const item = getAnnouncement(id);
	if (!item) return { error: "notfound" };
	item.active = !!active;
	item.updatedAt = new Date().toISOString();
	save();
	return { ok: true, announcement: item };
}

export function setAnnouncementVisibility(id, { visibleFrom, visibleUntil } = {}) {
	const item = getAnnouncement(id);
	if (!item) return { error: "notfound" };
	item.visibleFrom = cleanVisibility(visibleFrom);
	item.visibleUntil = cleanVisibility(visibleUntil);
	item.updatedAt = new Date().toISOString();
	save();
	return { ok: true, announcement: item };
}

export { isVisible as isAnnouncementVisible };

load();
