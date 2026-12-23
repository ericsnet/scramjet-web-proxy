import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getSettings } from "./settings.js";
import { getGroup, listGroups } from "./groups.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "agenda.json");

const MAX_PER_DAY = 10;
const MAX_ENTRIES = 5000;
const FUTURE_DAYS = 730;
const MAX_IMPORT = 500;

export const AGENDA_TYPES = Object.freeze({
	tarea: "Tarea",
	examen: "Examen",
	trabajo: "Trabajo",
	aviso: "Aviso",
});

export const PERSONAL_AGENDA_TYPES = Object.freeze({
	tarea: "Tarea",
	cita: "Cita",
	recado: "Recado",
	compra: "Compra",
	recordatorio: "Recordatorio",
});

export function agendaTypeLabel(type) {
	return AGENDA_TYPES[type] || PERSONAL_AGENDA_TYPES[type] || "Tarea";
}

const DONEABLE_TYPES = new Set(["tarea", "trabajo"]);

export function isDoneableType(type) {
	return DONEABLE_TYPES.has(String(type || ""));
}

export const AGENDA_STATUS = Object.freeze({
	clase: "De la clase",
	confirmada: "Confirmada",
	oficial: "Oficial",
});

const STATUS_RANK = { clase: 0, confirmada: 1, oficial: 2 };

let db = { version: 1, entries: [], deleted: [], subjects: [] };

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	const tmp = `${FILE}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, FILE);
}

function load() {
	try {
		if (!fs.existsSync(FILE)) {
			save();
			return;
		}
		const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
		db = {
			version: 1,
			entries: Array.isArray(data.entries) ? data.entries : [],
			deleted: Array.isArray(data.deleted) ? data.deleted : [],
			subjects: Array.isArray(data.subjects) ? data.subjects.map((item) => String(item || "").trim()).filter(Boolean) : [],
		};
	} catch (err) {
		console.error("No se pudo cargar agenda.json:", err.message);
		db = { version: 1, entries: [] };
	}
}

function timezone() {
	return getSettings().timezone || "Europe/Madrid";
}

export function todayKey(now = Date.now()) {
	try {
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone(),
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(new Date(now));
	} catch {
		return new Date(now).toISOString().slice(0, 10);
	}
}

export function addDays(dateKey, amount) {
	const date = new Date(`${dateKey}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + Number(amount || 0));
	return date.toISOString().slice(0, 10);
}

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export function agendaMonthBounds(month, today = todayKey()) {
	const key = MONTH_KEY.test(String(month || "")) ? String(month) : today.slice(0, 7);
	const [year, monthNumber] = key.split("-").map(Number);
	const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
	const offset = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
	const weeks = Math.ceil((offset + days) / 7);
	const first = `${key}-01`;
	const gridStart = addDays(first, -offset);
	const gridEnd = addDays(gridStart, weeks * 7 - 1);
	return {
		month: key,
		year,
		monthNumber,
		days,
		offset,
		weeks,
		first,
		last: `${key}-${String(days).padStart(2, "0")}`,
		gridStart,
		gridEnd,
	};
}

export function agendaStatusForRole(role) {
	if (role === "creator" || role === "admin") return "oficial";
	if (role === "moderator") return "confirmada";
	return "clase";
}

function isStaff(role) {
	return role === "creator" || role === "admin" || role === "moderator";
}

function canChooseGroup(role) {
	return role === "creator" || role === "admin";
}

function cleanText(value, max) {
	return String(value || "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, max);
}

function cleanLongText(value, max) {
	return String(value || "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function cleanDate(value) {
	let text = String(value || "").trim();
	const spanish = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(text);
	if (spanish) {
		text = `${spanish[3]}-${spanish[2].padStart(2, "0")}-${spanish[1].padStart(2, "0")}`;
	}
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
	const date = new Date(`${text}T12:00:00Z`);
	if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return "";
	return text;
}

function cleanTime(value) {
	const text = String(value || "").trim();
	if (!text) return "";
	const match = /^(\d{1,2}):(\d{2})$/.exec(text);
	if (!match) return "";
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	if (hours > 23 || minutes > 59) return "";
	return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function cleanLink(value) {
	const text = String(value || "").trim().slice(0, 2048);
	if (!text) return "";
	try {
		const url = new URL(text);
		if (!/^https?:$/.test(url.protocol)) return "";
		return url.href;
	} catch {
		return "";
	}
}

function normalizeType(value) {
	const text = String(value || "").trim().toLowerCase();
	if (AGENDA_TYPES[text] || PERSONAL_AGENDA_TYPES[text]) return text;
	for (const [key, label] of Object.entries({ ...AGENDA_TYPES, ...PERSONAL_AGENDA_TYPES })) {
		if (label.toLowerCase() === text) return key;
	}
	return "tarea";
}

export function slugify(value) {
	return String(value || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
}

function uniqueSlug(base, ignoreId = "") {
	const clean = slugify(base) || "entrada";
	let candidate = clean;
	let suffix = 2;
	while (db.entries.some((entry) => entry.id !== ignoreId && entry.slug === candidate)) {
		candidate = `${clean}-${suffix}`.slice(0, 64);
		suffix += 1;
	}
	return candidate;
}

function sortKey(entry) {
	return `${entry.dueDate}T${entry.dueTime || "23:59"}`;
}

function sameUser(a, b) {
	return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

function findEntry(id) {
	return db.entries.find((entry) => entry.id === String(id || "")) || null;
}

function canEdit(entry, viewer, role, viewerGroup = "") {
	if (entry.locked || entry.scope === "concurso") return false;
	if (entry.scope === "personal") return sameUser(entry.createdBy, viewer);
	if (canChooseGroup(role)) return true;
	if (role === "moderator") {
		return Boolean(viewerGroup) && entry.groupId === viewerGroup && entry.status !== "oficial";
	}
	return sameUser(entry.createdBy, viewer) && entry.status === "clase";
}

function decorate(entry, viewer, role, viewerGroup = "") {
	const staff = isStaff(role);
	const personal = entry.scope === "personal";
	const concurso = entry.scope === "concurso";
	const showAuthor = canChooseGroup(role) && !personal && !concurso;
	const verifyScope =
		!personal &&
		!concurso &&
		(canChooseGroup(role) ||
			(role === "moderator" && Boolean(viewerGroup) && entry.groupId === viewerGroup));
	return {
		id: entry.id,
		groupId: entry.groupId,
		scope: entry.scope || "group",
		slug: entry.slug || "",
		createdBy: entry.createdBy,
		personal,
		concurso,
		locked: Boolean(entry.locked) || concurso,
		sourceKey: entry.sourceKey || "",
		subject: entry.subject,
		title: entry.title,
		notes: entry.notes,
		type: entry.type,
		doneable: !entry.locked && !concurso && (personal || isDoneableType(entry.type)),
		dueDate: entry.dueDate,
		dueTime: entry.dueTime,
		link: entry.link,
		status: entry.status,
		createdAt: entry.createdAt,
		updatedAt: entry.updatedAt,
		author: showAuthor ? entry.createdBy : "",
		authorRole: showAuthor ? entry.createdByRole : "",
		done: Object.keys(entry.doneBy || {}).length,
		mine: Boolean(viewer && entry.doneBy && entry.doneBy[viewer]),
		reports: staff && !personal && !concurso ? (entry.reports || []).length : 0,
		canSeeReports: staff && !personal && !concurso,
		reportList: staff && !personal && !concurso
			? (entry.reports || []).map((report) => ({
					username: showAuthor ? report.username : "",
					reason: report.reason,
					at: report.at,
				}))
			: [],
		canEdit: canEdit(entry, viewer, role, viewerGroup),
		canDelete: canEdit(entry, viewer, role, viewerGroup),
		canVerify:
			verifyScope &&
			(STATUS_RANK[entry.status] ?? 0) < (STATUS_RANK[agendaStatusForRole(role)] ?? 0),
	};
}

function duplicateOf(
	{ groupId, scope = "group", owner = "", subject, title, dueDate },
	ignoreId = "",
) {
	const key = `${subject}::${title}`.toLowerCase();
	return (
		db.entries.find((entry) => {
			if (entry.id === ignoreId) return false;
			if (entry.locked || entry.scope === "concurso") return false;
			if ((entry.scope || "group") !== scope) return false;
			if (scope === "personal") {
				if (!sameUser(entry.createdBy, owner)) return false;
			} else if (entry.groupId !== groupId) {
				return false;
			}
			return (
				entry.dueDate === dueDate &&
				`${entry.subject}::${entry.title}`.toLowerCase() === key
			);
		}) || null
	);
}

function personalSlug() {
	let candidate = "";
	do {
		candidate = `personal-${crypto.randomBytes(5).toString("hex")}`;
	} while (db.entries.some((entry) => entry.slug === candidate));
	return candidate;
}

function safeAgendaLink(value) {
	const text = String(value || "").trim().slice(0, 2048);
	if (!text) return "";
	if (/^\/(?!\/)/.test(text)) return text;
	return cleanLink(text);
}

export function upsertConcursoAgendaEntry({
	sourceKey,
	scope = "personal",
	owner = "",
	subject = "Torneo Pvp",
	title,
	notes = "",
	dueDate,
	dueTime = "",
	link = "",
} = {}) {
	const key = String(sourceKey || "").trim().slice(0, 220);
	const kind = scope === "concurso" ? "concurso" : "personal";
	const cleanOwner = kind === "personal" ? String(owner || "").trim() : "";
	if (!key || !cleanOwner && kind === "personal") return { error: "source" };
	const cleanSubject = cleanText(subject, 40) || "Torneo Pvp";
	const cleanTitle = cleanText(title, 120);
	const cleanNotes = cleanLongText(notes, 1000);
	const cleanDueDate = cleanDate(dueDate);
	const cleanDueTime = cleanTime(dueTime);
	const safeLink = safeAgendaLink(link);
	if (!cleanTitle) return { error: "title" };
	if (!cleanDueDate) return { error: "date" };
	let entry = db.entries.find((item) => item.sourceKey === key) || null;
	const now = new Date().toISOString();
	if (!entry) {
		entry = {
			id: crypto.randomBytes(8).toString("hex"),
			groupId: "",
			scope: kind,
			slug:
				kind === "personal"
					? personalSlug()
					: uniqueSlug(`${cleanSubject}-${cleanTitle}`),
			subject: cleanSubject,
			title: cleanTitle,
			notes: cleanNotes,
			type: "aviso",
			dueDate: cleanDueDate,
			dueTime: cleanDueTime,
			link: safeLink,
			createdBy: kind === "personal" ? cleanOwner : "sistema",
			createdByRole: kind === "personal" ? "user" : "sistema",
			createdAt: now,
			updatedAt: now,
			status: kind === "personal" ? "personal" : "oficial",
			doneBy: {},
			reports: [],
			locked: true,
			sourceKey: key,
		};
		db.entries.push(entry);
	} else {
		entry.scope = kind;
		entry.title = cleanTitle;
		entry.subject = cleanSubject;
		entry.notes = cleanNotes;
		entry.dueDate = cleanDueDate;
		entry.dueTime = cleanDueTime;
		entry.link = safeLink;
		entry.locked = true;
		entry.updatedAt = now;
		entry.createdBy = kind === "personal" ? cleanOwner : "sistema";
		entry.createdByRole = kind === "personal" ? "user" : "sistema";
		entry.status = kind === "personal" ? "personal" : "oficial";
	}
	save();
	return { entry: decorate(entry, cleanOwner, "user", "") };
}

export function deleteConcursoAgendaEntries(prefix = "") {
	const clean = String(prefix || "");
	if (!clean) return { removed: 0 };
	const before = db.entries.length;
	db.entries = db.entries.filter(
		(entry) => !String(entry.sourceKey || "").startsWith(clean),
	);
	const removed = before - db.entries.length;
	if (removed) save();
	return { removed };
}

export function listConcursoAgenda() {
	return db.entries
		.filter((entry) => entry.scope === "concurso")
		.sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
		.map((entry) => decorate(entry, "", "user", ""));
}

function createdToday(username) {
	const today = todayKey();
	return db.entries.filter(
		(entry) =>
			!entry.locked &&
			entry.scope !== "concurso" &&
			sameUser(entry.createdBy, username) &&
			todayKey(new Date(entry.createdAt).getTime()) === today,
	).length;
}

function validate(data, { unlimited = false, personal = false } = {}) {
	const subject = cleanText(data.subject, 40) || (personal ? "Personal" : "");
	const title = cleanText(data.title, 120);
	const notes = cleanLongText(data.notes, 1000);
	const type = normalizeType(data.type);
	const dueDate = cleanDate(data.dueDate);
	const dueTime = cleanTime(data.dueTime);
	const link = cleanLink(data.link);
	if (!subject) return { error: "subject" };
	if (!title) return { error: "title" };
	if (!dueDate) return { error: "date" };
	const today = todayKey();
	if (!unlimited && dueDate > addDays(today, FUTURE_DAYS)) return { error: "date-future" };
	if (String(data.link || "").trim() && !link) return { error: "link" };
	return { subject, title, notes, type, dueDate, dueTime, link };
}

export function listAgenda({
	groupId,
	viewer = "",
	role = "user",
	viewerGroup = "",
	show = "all",
	subject = "",
	type = "",
	pastDays = 0,
	rangeStart = "",
	rangeEnd = "",
	includePersonal = false,
} = {}) {
	if (!groupId && !includePersonal) return [];
	const today = todayKey();
	const from = Number(pastDays) > 0 ? addDays(today, -Math.max(1, Number(pastDays))) : "";
	const wantedSubject = String(subject || "").toLowerCase();
	const wantedType = String(type || "");
	return db.entries
		.filter((entry) => {
			if (entry.scope === "personal") {
				return includePersonal && sameUser(entry.createdBy, viewer);
			}
			if (entry.scope === "concurso") return false;
			return entry.groupId === groupId;
		})
		.filter((entry) => {
			if (rangeStart || rangeEnd) {
				if (rangeStart && entry.dueDate < rangeStart) return false;
				if (rangeEnd && entry.dueDate > rangeEnd) return false;
				return true;
			}
			if (show === "upcoming") return entry.dueDate >= today;
			if (show === "past") return entry.dueDate < today && (!from || entry.dueDate >= from);
			return !from || entry.dueDate >= from;
		})
		.filter((entry) => !wantedSubject || entry.subject.toLowerCase() === wantedSubject)
		.filter((entry) => !wantedType || entry.type === wantedType)
		.sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.title.localeCompare(b.title, "es"))
		.map((entry) => decorate(entry, viewer, role, viewerGroup));
}

export function agendaTypes(groupId, viewer = "") {
	const types = new Set();
	for (const entry of db.entries) {
		const personal = entry.scope === "personal";
		if (personal ? sameUser(entry.createdBy, viewer) : entry.groupId === groupId) {
			if (entry.type) types.add(entry.type);
		}
	}
	return [...types];
}

export function listAgendaSubjects() {
	const subjects = new Set((db.subjects || []).map((item) => String(item || "").trim()).filter(Boolean));
	for (const entry of db.entries) {
		const subject = String(entry.subject || "").trim();
		if (subject) subjects.add(subject);
	}
	return [...subjects].sort((a, b) => a.localeCompare(b, "es"));
}

export function addAgendaSubject(name) {
	const clean = cleanText(name, 40);
	if (!clean) return { error: "empty" };
	db.subjects = Array.isArray(db.subjects) ? db.subjects : [];
	if (db.subjects.some((item) => item.toLowerCase() === clean.toLowerCase())) return { error: "exists" };
	db.subjects.push(clean);
	save();
	return { ok: true, subject: clean };
}

export function renameAgendaSubject(oldName, newName) {
	const from = cleanText(oldName, 40);
	const to = cleanText(newName, 40);
	if (!from || !to) return { error: "empty" };
	db.subjects = Array.isArray(db.subjects) ? db.subjects : [];
	const existsInEntries = db.entries.some((entry) => String(entry.subject || "").toLowerCase() === from.toLowerCase());
	const index = db.subjects.findIndex((item) => item.toLowerCase() === from.toLowerCase());
	if (index < 0 && !existsInEntries) return { error: "notfound" };
	if (db.subjects.some((item, i) => i !== index && item.toLowerCase() === to.toLowerCase())) return { error: "exists" };
	if (index >= 0) db.subjects[index] = to;
	else db.subjects.push(to);
	for (const entry of db.entries) {
		if (String(entry.subject || "").toLowerCase() === from.toLowerCase()) entry.subject = to;
	}
	save();
	return { ok: true, subject: to };
}

export function deleteAgendaSubject(name) {
	const target = cleanText(name, 40);
	if (!target) return { error: "empty" };
	db.subjects = Array.isArray(db.subjects) ? db.subjects : [];
	const before = db.subjects.length;
	db.subjects = db.subjects.filter((item) => item.toLowerCase() !== target.toLowerCase());
	const existsInEntries = db.entries.some((entry) => String(entry.subject || "").toLowerCase() === target.toLowerCase());
	if (db.subjects.length === before && !existsInEntries) return { error: "notfound" };
	for (const entry of db.entries) {
		if (String(entry.subject || "").toLowerCase() === target.toLowerCase()) entry.subject = "General";
	}
	save();
	return { ok: true };
}

export function agendaSubjects(groupId, viewer = "") {
	const subjects = new Set(listAgendaSubjects());
	for (const entry of db.entries) {
		const personal = entry.scope === "personal";
		if (personal ? sameUser(entry.createdBy, viewer) : entry.groupId === groupId) {
			if (entry.subject) subjects.add(entry.subject);
		}
	}
	return [...subjects].sort((a, b) => a.localeCompare(b, "es"));
}

export function agendaUpcoming(groupId, limit = 5, now = Date.now(), days = 14, viewer = "") {
	const today = todayKey(now);
	const until = addDays(today, Math.max(1, Number(days) || 14));
	return db.entries
		.filter((entry) => {
			const personal = entry.scope === "personal";
			if (personal) return Boolean(viewer) && sameUser(entry.createdBy, viewer);
			return entry.groupId === groupId;
		})
		.filter((entry) => entry.dueDate >= today && entry.dueDate <= until)
		.sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
		.slice(0, Math.max(1, Math.min(5, Number(limit) || 5)))
		.map((entry) => ({
			id: entry.id,
			slug: entry.slug || "",
			subject: entry.subject,
			title: entry.title,
			type: entry.type,
			dueDate: entry.dueDate,
			dueTime: entry.dueTime,
			status: entry.status,
			personal: entry.scope === "personal",
			locked: Boolean(entry.locked),
			concurso: entry.scope === "concurso",
		}));
}

export function createAgendaEntry({
	viewer,
	role = "user",
	viewerGroup = "",
	groupId,
	scope = "group",
	subject,
	title,
	notes,
	type,
	dueDate,
	dueTime,
	link,
	requestedSlug = "",
	bulk = false,
}) {
	const personal = scope === "personal";
	const cleanGroupId = personal ? "" : String(groupId || "");
	if (!personal) {
		if (!getGroup(cleanGroupId)) return { error: "group" };
		if (!canChooseGroup(role) && cleanGroupId !== String(viewerGroup || "")) {
			return { error: "group" };
		}
	}
	const unlimited = canChooseGroup(role);
	if (!unlimited && db.entries.length >= MAX_ENTRIES) return { error: "limit" };
	if (!bulk && !unlimited && createdToday(viewer) >= MAX_PER_DAY) {
		return { error: "rate" };
	}
	const data = validate(
		{ subject, title, notes, type, dueDate, dueTime, link },
		{ unlimited, personal },
	);
	if (data.error) return { error: data.error };
	let slug = "";
	if (personal) {
		slug = personalSlug();
	} else if (String(requestedSlug || "").trim()) {
		slug = slugify(requestedSlug);
		if (!slug) return { error: "slug" };
		if (db.entries.some((entry) => entry.slug === slug)) return { error: "slug-taken" };
	} else {
		slug = uniqueSlug(`${data.subject}-${data.title}`);
	}
	const duplicate = duplicateOf({
		groupId: cleanGroupId,
		scope: personal ? "personal" : "group",
		owner: viewer,
		subject: data.subject,
		title: data.title,
		dueDate: data.dueDate,
	});
	if (duplicate) return { error: "duplicate", entry: decorate(duplicate, viewer, role, viewerGroup) };
	const now = new Date().toISOString();
	const entry = {
		id: crypto.randomBytes(8).toString("hex"),
		groupId: cleanGroupId,
		scope: personal ? "personal" : "group",
		slug,
		subject: data.subject,
		title: data.title,
		notes: data.notes,
		type: data.type,
		dueDate: data.dueDate,
		dueTime: data.dueTime,
		link: data.link,
		createdBy: viewer,
		createdByRole: role,
		createdAt: now,
		updatedAt: now,
		status: personal ? "personal" : agendaStatusForRole(role),
		doneBy: {},
		reports: [],
	};
	db.entries.push(entry);
	save();
	return { entry: decorate(entry, viewer, role, viewerGroup) };
}

export function updateAgendaEntry({ id, viewer, role = "user", viewerGroup = "", data = {} }) {
	const entry = findEntry(id);
	if (!entry) return { error: "notfound" };
	if (!canEdit(entry, viewer, role, viewerGroup)) return { error: "forbidden" };
	let nextSlug =
		entry.slug ||
		(entry.scope === "personal"
			? personalSlug()
			: uniqueSlug(`${entry.subject}-${entry.title}`, entry.id));
	if (entry.scope !== "personal" && data.slug !== undefined) {
		const wanted = slugify(data.slug);
		if (!wanted) return { error: "slug" };
		if (db.entries.some((item) => item.id !== entry.id && item.slug === wanted)) {
			return { error: "slug-taken" };
		}
		nextSlug = wanted;
	}
	const merged = {
		subject: data.subject === undefined ? entry.subject : data.subject,
		title: data.title === undefined ? entry.title : data.title,
		notes: data.notes === undefined ? entry.notes : data.notes,
		type: data.type === undefined ? entry.type : data.type,
		dueDate: data.dueDate === undefined ? entry.dueDate : data.dueDate,
		dueTime: data.dueTime === undefined ? entry.dueTime : data.dueTime,
		link: data.link === undefined ? entry.link : data.link,
	};
	const personal = entry.scope === "personal";
	const clean = validate(merged, { unlimited: canChooseGroup(role), personal });
	if (clean.error) return { error: clean.error };
	const duplicate = duplicateOf(
		{
			groupId: entry.groupId,
			scope: personal ? "personal" : "group",
			owner: entry.createdBy,
			subject: clean.subject,
			title: clean.title,
			dueDate: clean.dueDate,
		},
		entry.id,
	);
	if (duplicate) return { error: "duplicate" };
	entry.slug = nextSlug;
	entry.subject = clean.subject;
	entry.title = clean.title;
	entry.notes = clean.notes;
	entry.type = clean.type;
	if (!personal && !isDoneableType(clean.type)) entry.doneBy = {};
	entry.dueDate = clean.dueDate;
	entry.dueTime = clean.dueTime;
	entry.link = clean.link;
	entry.updatedAt = new Date().toISOString();
	entry.updatedBy = viewer;
	if (!personal && isStaff(role)) {
		const nextStatus = agendaStatusForRole(role);
		if ((STATUS_RANK[nextStatus] ?? 0) > (STATUS_RANK[entry.status] ?? 0)) {
			entry.status = nextStatus;
		}
	}
	save();
	return { entry: decorate(entry, viewer, role, viewerGroup) };
}

export function deleteAgendaEntry({ id, viewer, role = "user", viewerGroup = "" }) {
	const entry = findEntry(id);
	if (!entry) return { error: "notfound" };
	if (entry.locked || entry.scope === "concurso") return { error: "locked" };
	if (!canEdit(entry, viewer, role, viewerGroup)) return { error: "forbidden" };
	db.entries = db.entries.filter((item) => item.id !== entry.id);
	if (!Array.isArray(db.deleted)) db.deleted = [];
	db.deleted.push({
		...entry,
		deletedAt: new Date().toISOString(),
		deletedBy: String(viewer || ""),
	});
	save();
	return { ok: true, entry: { id: entry.id, groupId: entry.groupId, title: entry.title } };
}

export function listAgendaDeleted({
	viewer = "",
	role = "user",
	viewerGroup = "",
	groupId = "",
	search = "",
} = {}) {
	const wanted = String(search || "").trim().toLowerCase();
	return db.deleted
		.filter((entry) => canEdit(entry, viewer, role, viewerGroup))
		.filter((entry) =>
			entry.scope === "personal"
				? sameUser(entry.createdBy, viewer)
				: !groupId || entry.groupId === groupId,
		)
		.filter((entry) =>
			!wanted ||
			`${entry.subject} ${entry.title} ${entry.notes} ${entry.createdBy}`
				.toLowerCase()
				.includes(wanted),
		)
		.sort((a, b) => String(b.deletedAt || "").localeCompare(String(a.deletedAt || "")))
		.map((entry) => ({
			...decorate(entry, viewer, role, viewerGroup),
			deletedAt: entry.deletedAt || "",
			deletedBy: entry.deletedBy || "",
			canRestore: true,
		}));
}

export function restoreAgendaEntry({ id, viewer, role = "user", viewerGroup = "" }) {
	const index = db.deleted.findIndex((entry) => entry.id === String(id || ""));
	if (index < 0) return { error: "notfound" };
	const entry = db.deleted[index];
	if (!canEdit(entry, viewer, role, viewerGroup)) return { error: "forbidden" };
	db.deleted.splice(index, 1);
	const restored = { ...entry };
	delete restored.deletedAt;
	delete restored.deletedBy;
	if (db.entries.some((item) => item.slug && item.slug === restored.slug)) {
		restored.slug = uniqueSlug(`${restored.subject}-${restored.title}`, restored.id);
	}
	restored.updatedAt = new Date().toISOString();
	db.entries.push(restored);
	save();
	return { entry: decorate(restored, viewer, role, viewerGroup) };
}

export function verifyAgendaEntry({ id, role = "user", viewerGroup = "" }) {
	if (!isStaff(role)) return { error: "forbidden" };
	const entry = findEntry(id);
	if (!entry) return { error: "notfound" };
	if (entry.scope === "personal") return { error: "forbidden" };
	if (
		!canChooseGroup(role) &&
		!(role === "moderator" && Boolean(viewerGroup) && entry.groupId === viewerGroup)
	) {
		return { error: "forbidden" };
	}
	const nextStatus = agendaStatusForRole(role);
	if ((STATUS_RANK[nextStatus] ?? 0) > (STATUS_RANK[entry.status] ?? 0)) {
		entry.status = nextStatus;
	}
	entry.updatedAt = new Date().toISOString();
	save();
	return { entry: decorate(entry, "", role, viewerGroup) };
}

export function setAgendaDone({ id, viewer, done = true }) {
	const entry = findEntry(id);
	if (!entry) return { error: "notfound" };
	if (entry.locked || entry.scope === "concurso") return { error: "locked" };
	if (!viewer) return { error: "forbidden" };
	if (!isDoneableType(entry.type)) return { error: "not-doneable" };
	if (!entry.doneBy) entry.doneBy = {};
	if (done) entry.doneBy[viewer] = new Date().toISOString();
	else delete entry.doneBy[viewer];
	save();
	return {
		ok: true,
		done: Object.keys(entry.doneBy).length,
		mine: Boolean(entry.doneBy[viewer]),
	};
}

export function reportAgendaEntry({ id, viewer, reason = "" }) {
	const entry = findEntry(id);
	if (!entry) return { error: "notfound" };
	if (entry.locked || entry.scope === "concurso") return { error: "locked" };
	if (entry.scope === "personal") return { error: "forbidden" };
	if (!viewer) return { error: "forbidden" };
	const text = cleanLongText(reason, 200);
	if (text.length < 4) return { error: "reason" };
	if (!Array.isArray(entry.reports)) entry.reports = [];
	entry.reports = entry.reports.filter((report) => !sameUser(report.username, viewer));
	entry.reports.push({ username: viewer, reason: text, at: new Date().toISOString() });
	save();
	return { ok: true, reports: entry.reports.length };
}

export function listAgendaAdmin({
	groupId = "",
	status = "",
	query = "",
	role = "admin",
	viewerGroup = "",
} = {}) {
	const wanted = String(query || "").trim().toLowerCase();
	return db.entries
		.filter((entry) => entry.scope !== "personal")
		.filter((entry) => !groupId || entry.groupId === groupId)
		.filter((entry) => !status || entry.status === status)
		.filter(
			(entry) =>
				!wanted ||
				`${entry.subject} ${entry.title} ${entry.notes}`.toLowerCase().includes(wanted),
		)
		.sort((a, b) => sortKey(b).localeCompare(sortKey(a)))
		.map((entry) => decorate(entry, "", role, viewerGroup));
}

export function agendaEntryBySlug(slug, viewer = "", role = "user", viewerGroup = "") {
	const wanted = String(slug || "").toLowerCase();
	const entry = db.entries.find((item) => String(item.slug || "").toLowerCase() === wanted);
	if (!entry) return null;
	return decorate(entry, viewer, role, viewerGroup);
}

export function getAgendaEntry(id) {
	const entry = findEntry(id);
	if (!entry) return null;
	return {
		id: entry.id,
		groupId: entry.groupId,
		scope: entry.scope || "group",
		slug: entry.slug || "",
		createdBy: entry.createdBy,
		status: entry.status,
	};
}

function parseCsvLine(line, delimiter) {
	const cells = [];
	let value = "";
	let quoted = false;
	for (let i = 0; i < line.length; i += 1) {
		const char = line[i];
		if (quoted) {
			if (char === '"') {
				if (line[i + 1] === '"') {
					value += '"';
					i += 1;
				} else {
					quoted = false;
				}
			} else {
				value += char;
			}
			continue;
		}
		if (char === '"') {
			quoted = true;
		} else if (char === delimiter) {
			cells.push(value.trim());
			value = "";
		} else {
			value += char;
		}
	}
	cells.push(value.trim());
	return cells;
}

export function importAgendaCsv({ text = "", viewer, role = "admin" }) {
	const lines = String(text || "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("#"))
		.slice(0, MAX_IMPORT + 1);
	if (!lines.length) return { error: "empty" };
	const delimiter = lines[0].includes(";") ? ";" : ",";
	let start = 0;
	const first = parseCsvLine(lines[0], delimiter).map((cell) => cell.toLowerCase());
	if (first.includes("grupo") || first.includes("group")) start = 1;
	let created = 0;
	let skipped = 0;
	const errors = [];
	for (let index = start; index < lines.length; index += 1) {
		const cells = parseCsvLine(lines[index], delimiter);
		if (cells.every((cell) => !cell)) continue;
		const [groupRef, subject, title, type, dueDate, dueTime, notes, link] = cells;
		if (!groupRef || !subject || !title || !dueDate) {
			errors.push(`Línea ${index + 1}: faltan grupo, asignatura, título o fecha.`);
			continue;
		}
		const group =
			getGroup(groupRef) ||
			listGroups().find((item) => item.name.toLowerCase() === groupRef.toLowerCase());
		if (!group) {
			errors.push(`Línea ${index + 1}: grupo "${groupRef}" no encontrado.`);
			continue;
		}
		const result = createAgendaEntry({
			viewer,
			role,
			groupId: group.id,
			subject,
			title,
			notes,
			type,
			dueDate,
			dueTime,
			link,
			bulk: true,
		});
		if (result.error) {
			if (result.error === "duplicate") skipped += 1;
			else errors.push(`Línea ${index + 1}: ${result.error}.`);
		} else {
			created += 1;
		}
	}
	return { created, skipped, errors: errors.slice(0, 20) };
}

export function flushAgenda() {
	save();
}

function backfillSlugs() {
	let changed = false;
	for (const entry of db.entries) {
		if (entry.slug) continue;
		entry.slug = uniqueSlug(`${entry.subject}-${entry.title}`, entry.id);
		changed = true;
	}
	if (changed) save();
}

load();
backfillSlugs();
