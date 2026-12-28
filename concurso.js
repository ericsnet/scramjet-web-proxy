import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getSettings } from "./settings.js";
import { sharedDataReadOnly } from "./data-guard.js";
import { isAdminRole, isStaffRole } from "./roles.js";
import { hasCapability } from "./permissions.js";
import {
	upsertConcursoAgendaEntry,
	deleteConcursoAgendaEntries,
} from "./agenda.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "concurso.json");
const LIVE_FILE = path.join(DATA_DIR, "concurso-live", "live.json");

const MIN_PARTICIPANTS = 4;
const MAX_PARTICIPANTS = 128;
const NOTICE_DAYS = 3;
const DEFAULT_BEST_OF = 3;
const DEFAULT_ROUND_MINUTES = 5;
const DEFAULT_RESET_SECONDS = 60;
const DEFAULT_BREAK_MINUTES = 2;
const DEFAULT_FINAL_BREAK_MINUTES = 15;

export const CONCURSO_STATUS = Object.freeze({
	setup: "Preparación",
	open: "Inscripciones abiertas",
	closed: "Inscripciones cerradas",
	live: "En directo",
	finished: "Finalizado",
});

export const MODIFIERS = Object.freeze({
	speed1: {
		label: "Velocidad I",
		description: "Los dos jugadores se mueven más rápido.",
	},
	speed2: {
		label: "Velocidad II",
		description: "Velocidad muy alta para los dos.",
	},
	jump1: {
		label: "Salto I",
		description: "Los dos saltan más alto.",
	},
	jump2: {
		label: "Salto II",
		description: "Salto muy alto para los dos.",
	},
	blindness: {
		label: "Ceguera",
		description: "Los dos luchan con la vista muy limitada.",
	},
	slowness: {
		label: "Lentitud",
		description: "Los dos se mueven más despacio.",
	},
	weakness: {
		label: "Debilidad",
		description: "Los golpes hacen menos daño.",
	},
	no_armor: {
		label: "Sin armadura",
		description: "Se retira toda la armadura a los dos.",
	},
	bow_only: {
		label: "Solo arco",
		description: "Solo se puede usar arco y flechas.",
	},
	wood_sword: {
		label: "Solo espada de madera",
		description: "La única arma cuerpo a cuerpo es de madera.",
	},
	double_health: {
		label: "Doble vida",
		description: "Los dos tienen el doble de corazones.",
	},
	half_health: {
		label: "Media vida",
		description: "Los dos empiezan con la mitad de corazones.",
	},
	no_heal: {
		label: "Sin curación",
		description: "No se permite comer ni regenerar durante el asalto.",
	},
	random_kit: {
		label: "Kit aleatorio",
		description: "Cada asalto entrega un kit aleatorio del catálogo.",
	},
});

const MODIFIER_IDS = Object.keys(MODIFIERS);

export const CONCURSO_KIT_FIXED = Object.freeze({
	helmet: "IRON_HELMET",
	chestplate: "IRON_CHESTPLATE",
	leggings: "IRON_LEGGINGS",
	boots: "IRON_BOOTS",
	sword: "IRON_SWORD",
});

export const CONCURSO_KITS = Object.freeze([
	{
		id: "base",
		name: "Base",
		description: "Kit inicial: arco, flechas y comida.",
		items: [
			{ material: "BOW", amount: 1 },
			{ material: "ARROW", amount: 12 },
			{ material: "COOKED_BEEF", amount: 6 },
		],
	},
	{
		id: "improved",
		name: "Mejorado",
		description: "Más flechas, más comida y una manzana dorada.",
		items: [
			{ material: "BOW", amount: 1 },
			{ material: "ARROW", amount: 20 },
			{ material: "COOKED_BEEF", amount: 8 },
			{ material: "GOLDEN_APPLE", amount: 1 },
		],
	},
	{
		id: "advanced",
		name: "Avanzado",
		description: "Más flechas, dos manzanas doradas y zanahorias doradas.",
		items: [
			{ material: "BOW", amount: 1 },
			{ material: "ARROW", amount: 28 },
			{ material: "COOKED_BEEF", amount: 10 },
			{ material: "GOLDEN_APPLE", amount: 2 },
			{ material: "GOLDEN_CARROT", amount: 2 },
		],
	},
	{
		id: "elite",
		name: "Élite",
		description: "El kit más completo: flechas, manzanas, perlas y bolas de nieve.",
		items: [
			{ material: "BOW", amount: 1 },
			{ material: "ARROW", amount: 36 },
			{ material: "COOKED_BEEF", amount: 12 },
			{ material: "GOLDEN_APPLE", amount: 3 },
			{ material: "GOLDEN_CARROT", amount: 3 },
			{ material: "ENDER_PEARL", amount: 2 },
			{ material: "SNOWBALL", amount: 8 },
		],
	},
]);

export function concursoKitById(id) {
	const key = String(id || "").trim().toLowerCase();
	return CONCURSO_KITS.find((kit) => kit.id === key) || null;
}

export function buildConcursoKit(id) {
	const preset = concursoKitById(id) || CONCURSO_KITS[0];
	return {
		kitId: preset.id,
		helmet: CONCURSO_KIT_FIXED.helmet,
		chestplate: CONCURSO_KIT_FIXED.chestplate,
		leggings: CONCURSO_KIT_FIXED.leggings,
		boots: CONCURSO_KIT_FIXED.boots,
		items: [
			{ material: CONCURSO_KIT_FIXED.sword, amount: 1 },
			...preset.items.map((item) => ({ ...item })),
		],
	};
}

export function defaultConcursoKit() {
	return buildConcursoKit("base");
}

export function normalizeConcursoKit(value) {
	const id =
		typeof value === "string"
			? value
			: value && typeof value === "object"
				? value.kitId || value.id
				: "";
	return buildConcursoKit(id);
}

function emptyState() {
	return {
		version: 2,
		editionId: crypto.randomUUID(),
		name: "Torneo Pvp",
		status: "setup",
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		publicFrom: null,
		announcementId: "",
		announcementAt: null,
		announcementSentAt: null,
		scheduledStartAt: null,
		startedAt: null,
		finishedAt: null,
		automation: {
			autoStart: true,
			autoCall: true,
			autoResults: true,
			autoAnnounce: true,
			resultDelaySeconds: 4,
		},
		format: {
			groups: "auto",
			qualifiersPerGroup: 2,
			bestOf: DEFAULT_BEST_OF,
			groupBestOf: DEFAULT_BEST_OF,
			knockoutBestOf: DEFAULT_BEST_OF,
			entryMinutes: 5,
			roundMinutes: DEFAULT_ROUND_MINUTES,
			resetSeconds: DEFAULT_RESET_SECONDS,
			maxParticipants: MAX_PARTICIPANTS,
		},
		schedule: {
			days: [],
			patterns: [],
			cancelled: [],
			breakMinutes: DEFAULT_BREAK_MINUTES,
			finalBreakMinutes: DEFAULT_FINAL_BREAK_MINUTES,
		},
		modifiers: {
			enabled: MODIFIER_IDS.slice(),
			randomPerRound: true,
		},
		arena: {
			minX: -25,
			maxX: 25,
			minZ: -25,
			maxZ: 25,
			minY: 0,
			maxY: 80,
			obstacles: [],
		},
		participants: [],
		draw: null,
		matches: [],
		currentMatchId: null,
		champion: null,
		champions: [],
		comments: [],
		kitRequests: [],
		prize: null,
		varReview: null,
		demo: false,
		demoLive: null,
		lastTickAt: null,
	};
}

let db = emptyState();

function clone(value) {
	return JSON.parse(JSON.stringify(value));
}

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	db.updatedAt = new Date().toISOString();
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
		const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
		const needsKitMigration = (Array.isArray(raw.participants) ? raw.participants : [])
			.some((item) => {
				if (!item || typeof item !== "object") return false;
				const kitId = concursoKitById(item.kitId)?.id;
				return !kitId || !item.kit || item.kit.kitId !== kitId;
			});
		db = normalize(raw);
		if (needsKitMigration && !sharedDataReadOnly()) {
			save();
			console.warn("[concurso] kits migrados a los presets de 4 kits");
		}
		if (sharedDataReadOnly() && db.demo) {
			// La copia offline puede conservar una demo antigua. Nunca debe
			// aparecer como si alguien la hubiera cargado al arrancar sin NAS.
			db = emptyState();
			console.warn("[concurso] demo descartada en modo offline");
		}
	} catch (err) {
		console.error("No se pudo cargar concurso.json:", err.message);
		db = emptyState();
	}
}

function normalize(raw) {
	const base = emptyState();
	const next = {
		...base,
		...raw,
		format: { ...base.format, ...(raw.format || {}) },
		automation: { ...base.automation, ...(raw.automation || {}) },
		schedule: { ...base.schedule, ...(raw.schedule || {}) },
		modifiers: { ...base.modifiers, ...(raw.modifiers || {}) },
		arena: { ...base.arena, ...(raw.arena || {}) },
		participants: (Array.isArray(raw.participants) ? raw.participants : [])
			.map((item) => {
				if (!item || typeof item !== "object") return null;
				const username = String(item.username || "").trim();
				if (!username) return null;
				const kitId =
					concursoKitById(item.kitId || item.kit?.kitId)?.id || "base";
				return {
					...item,
					username,
					usernameKey: username.toLowerCase(),
					role: String(item.role || "user"),
					joinedAt: item.joinedAt || new Date().toISOString(),
					kitId,
					kit: buildConcursoKit(kitId),
				};
			})
			.filter(Boolean),
		matches: Array.isArray(raw.matches) ? raw.matches : [],
		champions: Array.isArray(raw.champions) ? raw.champions : [],
		comments: Array.isArray(raw.comments) ? raw.comments : [],
		kitRequests: (Array.isArray(raw.kitRequests) ? raw.kitRequests : [])
			.map((item) => normalizeKitRequest(item))
			.filter(Boolean),
	};
	next.status = CONCURSO_STATUS[next.status] ? next.status : "setup";
	next.demo = raw.demo === true;
	next.demoLive = raw.demoLive && typeof raw.demoLive === "object" ? raw.demoLive : null;
	next.format.groups =
		next.format.groups === "auto" ? "auto" : Number(next.format.groups) || "auto";
	next.format.qualifiersPerGroup = clampInt(next.format.qualifiersPerGroup, 1, 4, 2);
	next.format.bestOf = clampInt(next.format.bestOf, 1, 3, DEFAULT_BEST_OF);
	next.format.groupBestOf = clampInt(next.format.groupBestOf, 1, 3, next.format.bestOf);
	next.format.knockoutBestOf = clampInt(
		next.format.knockoutBestOf,
		1,
		3,
		next.format.bestOf,
	);
	next.format.entryMinutes = clampInt(next.format.entryMinutes, 1, 30, 5);
	next.format.roundMinutes = clampInt(next.format.roundMinutes, 1, 30, 5);
	next.format.resetSeconds = clampInt(next.format.resetSeconds, 0, 300, 60);
	next.format.maxParticipants = clampInt(
		next.format.maxParticipants,
		MIN_PARTICIPANTS,
		MAX_PARTICIPANTS,
		MAX_PARTICIPANTS,
	);
	next.schedule.breakMinutes = clampInt(next.schedule.breakMinutes, 0, 60, 2);
	next.schedule.finalBreakMinutes = clampInt(
		next.schedule.finalBreakMinutes,
		0,
		120,
		15,
	);
	next.schedule.days = Array.isArray(next.schedule.days) ? next.schedule.days : [];
	next.schedule.patterns = Array.isArray(next.schedule.patterns)
		? next.schedule.patterns
		: [];
	next.schedule.cancelled = Array.isArray(next.schedule.cancelled)
		? next.schedule.cancelled
		: [];
	next.modifiers.enabled = Array.isArray(next.modifiers.enabled)
		? next.modifiers.enabled.filter((id) => MODIFIERS[id])
		: MODIFIER_IDS.slice();
	if (!next.modifiers.enabled.length) next.modifiers.enabled = ["speed1"];
	return next;
}

function clampInt(value, min, max, fallback) {
	const number = Number(value);
	if (!Number.isFinite(number)) return fallback;
	return Math.max(min, Math.min(max, Math.trunc(number)));
}

function nowIso(now = Date.now()) {
	return new Date(now).toISOString();
}

function sameUser(a, b) {
	return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

function participantRecord(username, role) {
	const name = String(username || "").trim();
	return {
		username: name,
		usernameKey: name.toLowerCase(),
		role: String(role || "user"),
		joinedAt: new Date().toISOString(),
		kitId: "base",
		kit: defaultConcursoKit(),
	};
}

function findParticipant(username) {
	const key = String(username || "").trim().toLowerCase();
	return db.participants.find((item) => item.usernameKey === key) || null;
}

function isParticipant(username) {
	return Boolean(findParticipant(username));
}

function canParticipate(role) {
	return !isAdminRole(role);
}

function isStaff(user) {
	return Boolean(user && hasCapability(user, "concurso.staff"));
}

function isAdmin(user) {
	return Boolean(user && hasCapability(user, "concurso.admin"));
}

const KIT_REQUEST_STATUS = Object.freeze({
	open: "Abierta",
	approved: "Aprobada",
	denied: "Rechazada",
	delivered: "Entregada",
	withdrawn: "Retirada",
});

function normalizeKitRequest(raw) {
	if (!raw || typeof raw !== "object") return null;
	const username = String(raw.username || "").trim();
	if (!username) return null;
	const currentKitId = concursoKitById(raw.currentKitId)?.id || "base";
	const requestedKitId = concursoKitById(raw.requestedKitId)?.id || currentKitId;
	const offeredKitId = concursoKitById(raw.offeredKitId)?.id || "";
	const approvedKitId = concursoKitById(raw.approvedKitId)?.id || "";
	const status = KIT_REQUEST_STATUS[raw.status] ? raw.status : "open";
	const messages = (Array.isArray(raw.messages) ? raw.messages : [])
		.slice(-100)
		.map((message) => ({
			id: String(message?.id || crypto.randomBytes(4).toString("hex")),
			at: message?.at || new Date().toISOString(),
			from: ["player", "staff", "system"].includes(message?.from)
				? message.from
				: "system",
			text: String(message?.text || "").trim().slice(0, 500),
		}))
		.filter((message) => message.text);
	return {
		id: String(raw.id || crypto.randomUUID()),
		username,
		usernameKey: username.toLowerCase(),
		currentKitId,
		requestedKitId,
		offeredKitId,
		approvedKitId,
		status,
		messages,
		createdAt: raw.createdAt || new Date().toISOString(),
		updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
		decidedAt: raw.decidedAt || "",
		decidedBy: raw.decidedBy || "",
		deliveredAt: raw.deliveredAt || "",
		deliveredBy: raw.deliveredBy || "",
	};
}

function activeKitRequest(username) {
	const key = String(username || "").trim().toLowerCase();
	return (
		db.kitRequests.find(
			(request) =>
				request.usernameKey === key &&
				(request.status === "open" || request.status === "approved"),
		) || null
	);
}

function latestKitRequest(username) {
	const key = String(username || "").trim().toLowerCase();
	const requests = db.kitRequests.filter((request) => request.usernameKey === key);
	return requests.length ? requests[requests.length - 1] : null;
}

function publicKitRequest(request) {
	if (!request) return null;
	return {
		id: request.id,
		code: `#${request.id.slice(0, 6).toUpperCase()}`,
		status: request.status,
		statusLabel: KIT_REQUEST_STATUS[request.status] || request.status,
		currentKitId: request.currentKitId,
		requestedKitId: request.requestedKitId,
		offeredKitId: request.offeredKitId,
		approvedKitId: request.approvedKitId,
		messages: request.messages.map((message) => ({
			id: message.id,
			at: message.at,
			from: message.from,
			text: message.text,
		})),
		createdAt: request.createdAt,
		updatedAt: request.updatedAt,
		decidedAt: request.decidedAt,
		deliveredAt: request.deliveredAt,
	};
}

function publicKitRequests() {
	const order = { open: 0, approved: 1, denied: 2, delivered: 3, withdrawn: 4 };
	return db.kitRequests
		.filter((request) => request.status !== "withdrawn")
		.slice(-80)
		.sort(
			(a, b) =>
				(order[a.status] ?? 9) - (order[b.status] ?? 9) ||
				String(b.updatedAt).localeCompare(String(a.updatedAt)),
		)
		.map(publicKitRequest);
}

function kitRequestText(value) {
	return String(value || "").trim().slice(0, 500);
}

function addKitRequestMessage(request, from, text) {
	const clean = kitRequestText(text);
	if (!clean) return false;
	request.messages.push({
		id: crypto.randomBytes(4).toString("hex"),
		at: new Date().toISOString(),
		from,
		text: clean,
	});
	if (request.messages.length > 100) {
		request.messages = request.messages.slice(-100);
	}
	request.updatedAt = new Date().toISOString();
	return true;
}

function assignParticipantKit(participant, kitId, by = "sistema") {
	const preset = concursoKitById(kitId);
	if (!preset) return false;
	participant.kitId = preset.id;
	participant.kit = buildConcursoKit(preset.id);
	participant.kitUpdatedAt = new Date().toISOString();
	participant.kitUpdatedBy = String(by || "sistema");
	return true;
}

function timezone() {
	return getSettings().timezone || "Europe/Madrid";
}

function localDateKey(iso) {
	if (!iso) return "";
	try {
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone(),
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(new Date(iso));
	} catch {
		return String(iso).slice(0, 10);
	}
}

function localTime(iso) {
	if (!iso) return "";
	try {
		return new Intl.DateTimeFormat("es-ES", {
			timeZone: timezone(),
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		}).format(new Date(iso));
	} catch {
		return String(iso).slice(11, 16);
	}
}

function parseDateKey(value) {
	const text = String(value || "").trim();
	return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function parseTime(value) {
	const text = String(value || "").trim();
	const match = /^(\d{1,2}):(\d{2})$/.exec(text);
	if (!match) return "";
	const h = Number(match[1]);
	const m = Number(match[2]);
	if (h < 0 || h > 23 || m < 0 || m > 59) return "";
	return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function timeToMinutes(value) {
	const time = parseTime(value);
	if (!time) return 0;
	const [h, m] = time.split(":").map(Number);
	return h * 60 + m;
}

function minutesToTime(value) {
	const total = ((Math.trunc(value) % 1440) + 1440) % 1440;
	return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
		total % 60,
	).padStart(2, "0")}`;
}

function addDaysKey(dateKey, amount) {
	const date = new Date(`${dateKey}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + amount);
	return date.toISOString().slice(0, 10);
}

function weekdayOf(dateKey) {
	return new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}

function localIso(dateKey, time) {
	const cleanDate = parseDateKey(dateKey);
	const cleanTime = parseTime(time);
	if (!cleanDate || !cleanTime) return "";
	const date = new Date(`${cleanDate}T${cleanTime}:00`);
	if (Number.isNaN(date.getTime())) return "";
	return date.toISOString();
}

function localDateTimeText(iso) {
	if (!iso) return "";
	return `${localDateKey(iso)} ${localTime(iso)}`;
}

function shuffle(values) {
	const array = values.slice();
	for (let i = array.length - 1; i > 0; i -= 1) {
		const j = crypto.randomInt(0, i + 1);
		[array[i], array[j]] = [array[j], array[i]];
	}
	return array;
}

function distribute(values, groupCount) {
	const groups = Array.from({ length: groupCount }, (_, index) => ({
		id: String.fromCharCode(65 + index),
		name: `Grupo ${String.fromCharCode(65 + index)}`,
		players: [],
	}));
	values.forEach((value, index) => {
		groups[index % groupCount].players.push(value);
	});
	return groups;
}

function roundRobin(players) {
	const list = players.slice();
	if (list.length % 2) list.push(null);
	const size = list.length;
	const rounds = [];
	for (let round = 0; round < size - 1; round += 1) {
		const pairs = [];
		for (let i = 0; i < size / 2; i += 1) {
			const a = list[i];
			const b = list[size - 1 - i];
			if (a && b) pairs.push([a, b]);
		}
		rounds.push(pairs);
		list.splice(1, 0, list.pop());
	}
	return rounds;
}

function groupCountFor(count) {
	const auto = Math.max(2, Math.min(16, Math.floor(count / 4)));
	return auto;
}

function nextPowerOfTwo(value) {
	let size = 2;
	while (size < value) size *= 2;
	return size;
}

function seedOrder(size) {
	let order = [1];
	while (order.length < size) {
		const total = order.length * 2 + 1;
		const next = [];
		for (const seed of order) {
			next.push(seed, total - seed);
		}
		order = next;
	}
	return order;
}

function roundLabel(matchCount, roundIndex) {
	if (matchCount === 1) return "Final";
	if (matchCount === 2) return "Semifinal";
	if (matchCount === 4) return "Cuartos";
	if (matchCount === 8) return "Octavos";
	if (matchCount === 16) return "Dieciseisavos";
	return `Ronda ${roundIndex}`;
}

function groupOfSource(source) {
	const match = /^group:([A-Z]+):(\d+)$/.exec(String(source || ""));
	return match ? match[1] : "";
}

function avoidSameGroup(matches) {
	for (let i = 0; i < matches.length; i += 1) {
		const match = matches[i];
		const groupA = groupOfSource(match.sourceA);
		const groupB = groupOfSource(match.sourceB);
		if (!groupA || !groupB || groupA !== groupB) continue;
		for (let j = 0; j < matches.length; j += 1) {
			if (i === j) continue;
			const other = matches[j];
			const otherA = groupOfSource(other.sourceA);
			const otherB = groupOfSource(other.sourceB);
			if (!otherA || !otherB) continue;
			if (groupA !== otherB && otherA !== groupB) {
				const source = match.sourceB;
				const label = match.sourceLabelB;
				match.sourceB = other.sourceB;
				match.sourceLabelB = other.sourceLabelB;
				other.sourceB = source;
				other.sourceLabelB = label;
				break;
			}
		}
	}
}

function bestOfFor(match) {
	if (match.phase === "group") return db.format.groupBestOf || db.format.bestOf;
	return db.format.knockoutBestOf || db.format.bestOf;
}

function matchDurationMinutes(match) {
	const bestOf = bestOfFor(match);
	return Math.ceil(
		bestOf * db.format.roundMinutes +
			((bestOf - 1) * db.format.resetSeconds) / 60 +
			4,
	);
}

function buildCalendar() {
	const days = new Map();
	for (const day of db.schedule.days || []) {
		const date = parseDateKey(day.date);
		const start = parseTime(day.start);
		const end = parseTime(day.end);
		if (!date || !start || !end || timeToMinutes(end) <= timeToMinutes(start)) continue;
		days.set(date, { date, start, end, note: String(day.note || "") });
	}
	for (const pattern of db.schedule.patterns || []) {
		const from = parseDateKey(pattern.from);
		const until = parseDateKey(pattern.until);
		const start = parseTime(pattern.start);
		const end = parseTime(pattern.end);
		const weekdays = Array.isArray(pattern.weekdays)
			? pattern.weekdays.map(Number)
			: [];
		if (
			!from ||
			!until ||
			!start ||
			!end ||
			timeToMinutes(end) <= timeToMinutes(start) ||
			!weekdays.length
		) {
			continue;
		}
		let date = from;
		let guard = 0;
		while (date <= until && guard < 3700) {
			if (weekdays.includes(weekdayOf(date)) && !days.has(date)) {
				days.set(date, { date, start, end, note: String(pattern.note || "") });
			}
			date = addDaysKey(date, 1);
			guard += 1;
		}
	}
	for (const date of db.schedule.cancelled || []) days.delete(date);
	return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function assignSchedule(matches, calendar, startAt = 0) {
	if (!calendar.length) return { error: "calendar" };
	const pending = matches.filter(
		(match) => match.phase && match.status !== "bye" && !match.scheduledAt,
	);
	let dayIndex = 0;
	let cursor = 0;
	if (startAt) {
		const startDate = localDateKey(new Date(startAt).toISOString());
		const startTime = localTime(new Date(startAt).toISOString());
		dayIndex = calendar.findIndex((day) => day.date === startDate);
		if (dayIndex < 0) dayIndex = calendar.findIndex((day) => day.date > startDate);
		if (dayIndex < 0) return { error: "no-days" };
		cursor = timeToMinutes(startTime);
		if (cursor < timeToMinutes(calendar[dayIndex].start)) {
			cursor = timeToMinutes(calendar[dayIndex].start);
		}
	} else {
		cursor = timeToMinutes(calendar[0].start);
	}
	for (const match of pending) {
		const duration = matchDurationMinutes(match);
		let placed = false;
		while (!placed) {
			if (dayIndex >= calendar.length) return { error: "no-days" };
			const day = calendar[dayIndex];
			let nextCursor = cursor;
			if (match.round === "final" && cursor > timeToMinutes(day.start)) {
				nextCursor += db.schedule.finalBreakMinutes;
			}
			if (nextCursor + duration <= timeToMinutes(day.end)) {
				match.scheduledAt = localIso(day.date, minutesToTime(nextCursor));
				match.scheduleDay = day.date;
				cursor =
					nextCursor + duration + Math.max(0, db.schedule.breakMinutes);
				placed = true;
			} else {
				dayIndex += 1;
				if (dayIndex >= calendar.length) return { error: "no-days" };
				cursor = timeToMinutes(calendar[dayIndex].start);
			}
		}
	}
	return { ok: true, calendar };
}

function groupMatchesFor(groups) {
	const perGroup = groups.map((group) => {
		const rounds = roundRobin(group.players);
		return { group, rounds };
	});
	const maxRounds = Math.max(...perGroup.map((item) => item.rounds.length), 0);
	const matches = [];
	for (let round = 0; round < maxRounds; round += 1) {
		for (const item of perGroup) {
			const pairs = item.rounds[round] || [];
			pairs.forEach(([a, b], index) => {
				matches.push({
					id: `g-${item.group.id}-${round + 1}-${index + 1}`,
					phase: "group",
					group: item.group.id,
					round: "group",
					groupRound: round + 1,
					slot: matches.length + 1,
					playerA: a,
					playerB: b,
					sourceA: "",
					sourceB: "",
					bestOf: db.format.groupBestOf || db.format.bestOf,
					status: "pending",
					scoreA: 0,
					scoreB: 0,
					currentRound: 0,
					roundStartedAt: null,
					roundEndsAt: null,
					rounds: [],
					currentModifier: null,
					handicap: null,
					winner: null,
					loser: null,
					resultReason: "",
					scheduledAt: null,
					scheduleDay: "",
					calledAt: null,
					entryDeadlineAt: null,
					createdAt: new Date().toISOString(),
				});
			});
		}
	}
	return matches;
}

function qualifierSeedEntries(groups, qualifiersPerGroup) {
	const entries = [];
	for (let position = 1; position <= qualifiersPerGroup; position += 1) {
		for (const group of groups) {
			entries.push({
				seed: entries.length + 1,
				source: `group:${group.id}:${position}`,
				label: `${position}º ${group.name}`,
			});
		}
	}
	return entries;
}

function buildBracket(groups, qualifiersPerGroup) {
	const entries = qualifierSeedEntries(groups, qualifiersPerGroup);
	const qualifierCount = entries.length;
	const size = nextPowerOfTwo(qualifierCount);
	const firstRoundCount = size / 2;
	const rounds = [];
	let previous = null;
	for (let roundIndex = 1; roundIndex <= Math.log2(size); roundIndex += 1) {
		const count = size / 2 ** roundIndex;
		const label = roundLabel(count, roundIndex);
		const roundMatches = [];
		for (let index = 0; index < count; index += 1) {
			const match = {
				id: `k-${roundIndex}-${index + 1}`,
				phase: "knockout",
				group: "",
				round: count === 1 ? "final" : count === 2 ? "sf" : `r${roundIndex}`,
				roundLabel: label,
				roundIndex,
				slot: 0,
				playerA: null,
				playerB: null,
				sourceA: "",
				sourceB: "",
				bestOf: db.format.knockoutBestOf || db.format.bestOf,
				status: "pending",
				scoreA: 0,
				scoreB: 0,
				currentRound: 0,
				roundStartedAt: null,
				roundEndsAt: null,
				rounds: [],
				currentModifier: null,
				handicap: null,
				winner: null,
				loser: null,
				resultReason: "",
				scheduledAt: null,
				scheduleDay: "",
				calledAt: null,
				entryDeadlineAt: null,
				createdAt: new Date().toISOString(),
				nextMatchId: null,
				nextSlot: "",
			};
			if (roundIndex === 1) {
				const seedA = seedOrder(size)[index * 2];
				const seedB = seedOrder(size)[index * 2 + 1];
				const entryA = entries.find((entry) => entry.seed === seedA) || null;
				const entryB = entries.find((entry) => entry.seed === seedB) || null;
				match.sourceA = entryA?.source || "";
				match.sourceB = entryB?.source || "";
				match.sourceLabelA = entryA?.label || "Pase directo";
				match.sourceLabelB = entryB?.label || "Pase directo";
				if (!entryA || !entryB) {
					match.status = "bye";
				}
			} else if (previous) {
				const prevA = previous[index * 2];
				const prevB = previous[index * 2 + 1];
				match.sourceA = prevA ? `winner:${prevA.id}` : "";
				match.sourceB = prevB ? `winner:${prevB.id}` : "";
				match.sourceLabelA = prevA ? `Ganador ${prevA.id}` : "Pase directo";
				match.sourceLabelB = prevB ? `Ganador ${prevB.id}` : "Pase directo";
				if (prevA) {
					prevA.nextMatchId = match.id;
					prevA.nextSlot = "A";
				}
				if (prevB) {
					prevB.nextMatchId = match.id;
					prevB.nextSlot = "B";
				}
			}
			roundMatches.push(match);
		}
		rounds.push(roundMatches);
		if (roundIndex === 1) avoidSameGroup(roundMatches);
		previous = roundMatches;
	}
	return { rounds, matches: rounds.flat(), size, qualifierCount };
}

function allMatchesOrdered() {
	return db.matches.slice().sort((a, b) => {
		if (a.phase !== b.phase) return a.phase === "group" ? -1 : 1;
		if (a.phase === "group") {
			return (
				(a.groupRound || 0) - (b.groupRound || 0) ||
				String(a.group).localeCompare(String(b.group)) ||
				a.id.localeCompare(b.id)
			);
		}
		return (
			(a.roundIndex || 0) - (b.roundIndex || 0) || a.id.localeCompare(b.id)
		);
	});
}

function findMatch(matchId) {
	return db.matches.find((match) => match.id === String(matchId || "")) || null;
}

function computeStandings(groupId) {
	const group = db.draw?.groups?.find((item) => item.id === groupId);
	if (!group) return [];
	const rows = new Map(
		group.players.map((name) => [
			String(name).toLowerCase(),
			{
				username: name,
				played: 0,
				wins: 0,
				losses: 0,
				roundsWon: 0,
				roundsLost: 0,
				diff: 0,
				points: 0,
			},
		]),
	);
	const matches = db.matches.filter(
		(match) =>
			match.phase === "group" &&
			match.group === groupId &&
			(match.status === "done" || match.status === "forfeit"),
	);
	for (const match of matches) {
		const a = rows.get(String(match.playerA).toLowerCase());
		const b = rows.get(String(match.playerB).toLowerCase());
		if (!a || !b) continue;
		a.played += 1;
		b.played += 1;
		a.roundsWon += match.scoreA;
		a.roundsLost += match.scoreB;
		b.roundsWon += match.scoreB;
		b.roundsLost += match.scoreA;
		if (sameUser(match.winner, match.playerA)) {
			a.wins += 1;
			b.losses += 1;
		} else {
			b.wins += 1;
			a.losses += 1;
		}
	}
	for (const row of rows.values()) {
		row.points = row.wins * 3;
		row.diff = row.roundsWon - row.roundsLost;
	}
	const sorted = [...rows.values()].sort((a, b) => {
		if (b.points !== a.points) return b.points - a.points;
		const tied = sortedTie(a, b, rows, matches);
		if (tied !== 0) return tied;
		if (b.diff !== a.diff) return b.diff - a.diff;
		if (b.roundsWon !== a.roundsWon) return b.roundsWon - a.roundsWon;
		return a.username.localeCompare(b.username, "es");
	});
	return sorted.map((row, index) => ({ ...row, position: index + 1 }));
}

function sortedTie(a, b, rows, matches) {
	const tiedPoints = [...rows.values()].filter((row) => row.points === a.points);
	if (tiedPoints.length !== 2) return 0;
	const direct = matches.find(
		(match) =>
			(sameUser(match.playerA, a.username) && sameUser(match.playerB, b.username)) ||
			(sameUser(match.playerA, b.username) && sameUser(match.playerB, a.username)),
	);
	if (!direct?.winner) return 0;
	return sameUser(direct.winner, a.username) ? -1 : 1;
}

function groupComplete(groupId) {
	return db.matches
		.filter((match) => match.phase === "group" && match.group === groupId)
		.every((match) => match.status === "done" || match.status === "forfeit");
}

function fillBracketFromGroups() {
	if (!db.draw?.groups?.length) return false;
	const standings = {};
	for (const group of db.draw.groups) {
		if (!groupComplete(group.id)) return false;
		standings[group.id] = computeStandings(group.id);
	}
	let changed = false;
	for (const match of db.matches.filter((m) => m.phase === "knockout")) {
		for (const side of ["A", "B"]) {
			const source = side === "A" ? match.sourceA : match.sourceB;
			const groupSource = /^group:([A-Z]+):(\d+)$/.exec(source || "");
			if (groupSource) {
				const [, groupId, position] = groupSource;
				const player = standings[groupId]?.[Number(position) - 1]?.username || null;
				const key = side === "A" ? "playerA" : "playerB";
				const current = side === "A" ? match.playerA : match.playerB;
				if (player && current !== player) {
					match[key] = player;
					changed = true;
				}
			}
		}
	}
	if (changed) propagateBracket();
	return true;
}

function propagateBracket() {
	let changed = true;
	let guard = 0;
	while (changed && guard < 100) {
		changed = false;
		guard += 1;
		for (const match of db.matches.filter((m) => m.phase === "knockout")) {
			if (match.status === "bye") {
				const winner = match.playerA || match.playerB || null;
				if (winner && !match.winner) {
					match.winner = winner;
					match.loser = null;
					match.resultReason = "bye";
					changed = true;
				}
			}
			if (match.winner && match.nextMatchId) {
				const next = findMatch(match.nextMatchId);
				if (next) {
					const key = match.nextSlot === "A" ? "playerA" : "playerB";
					if (next[key] !== match.winner) {
						next[key] = match.winner;
						changed = true;
					}
					if (next.playerA && next.playerB && next.status === "pending") {
						changed = true;
					}
				}
			}
			for (const side of ["A", "B"]) {
				const source = side === "A" ? match.sourceA : match.sourceB;
				const winnerSource = /^winner:(.+)$/.exec(source || "");
				if (winnerSource) {
					const prev = findMatch(winnerSource[1]);
					const player = prev?.winner || null;
					const key = side === "A" ? "playerA" : "playerB";
					if (player && match[key] !== player) {
						match[key] = player;
						changed = true;
					}
				}
			}
		}
	}
}

function selectModifier() {
	const pool = db.modifiers.enabled.filter((id) => MODIFIERS[id]);
	if (!pool.length) return null;
	return pool[crypto.randomInt(0, pool.length)];
}

function syncMatchAgenda(match) {
	if (!db.draw || db.demo) return;
	const pair = [match.playerA, match.playerB].filter(Boolean);
	if (pair.length < 2) return;
	if (match.status === "bye") return;
	const dueDate = localDateKey(match.scheduledAt);
	const dueTime = localTime(match.scheduledAt);
	if (!dueDate) return;
	const baseTitle =
		match.phase === "group"
			? `Grupo ${match.group}`
			: match.roundLabel || "Eliminatoria";
	const sharedTitle = `${baseTitle} · ${pair[0]} vs ${pair[1]}`;
	const notes = `Torneo Pvp · Mejor de ${bestOfFor(match)} · ${db.format.roundMinutes} min por asalto`;
	const sharedKey = `concurso-shared:${db.editionId}:${match.id}`;
	upsertConcursoAgendaEntry({
		sourceKey: sharedKey,
		scope: "concurso",
		subject: db.name,
		title: sharedTitle,
		notes,
		dueDate,
		dueTime,
		link: `/concurso?match=${encodeURIComponent(match.id)}`,
	});
	for (const player of pair) {
		const opponent = pair.find((name) => !sameUser(name, player)) || "rival";
		upsertConcursoAgendaEntry({
			sourceKey: `concurso:${db.editionId}:${match.id}:${player.toLowerCase()}`,
			scope: "personal",
			owner: player,
			subject: db.name,
			title: `${baseTitle} · vs ${opponent}`,
			notes,
			dueDate,
			dueTime,
			link: `/concurso?match=${encodeURIComponent(match.id)}`,
		});
	}
}

function syncSharedAgendaPlaceholder(match) {
	if (!match || db.demo || match.phase !== "knockout" || match.status === "bye") return;
	if (!match.scheduledAt) return;
	const dueDate = localDateKey(match.scheduledAt);
	const dueTime = localTime(match.scheduledAt);
	if (!dueDate) return;
	const title = `${match.roundLabel || "Eliminatoria"} · ${match.sourceLabelA || "Por determinar"} vs ${match.sourceLabelB || "Por determinar"}`;
	upsertConcursoAgendaEntry({
		sourceKey: `concurso-shared:${db.editionId}:${match.id}`,
		scope: "concurso",
		subject: db.name,
		title,
		notes: `Torneo Pvp · Mejor de ${bestOfFor(match)} · ${db.format.roundMinutes} min por asalto`,
		dueDate,
		dueTime,
		link: `/concurso?match=${encodeURIComponent(match.id)}`,
	});
}

function syncAllAgenda() {
	deleteConcursoAgendaEntries(`concurso:${db.editionId}:`);
	deleteConcursoAgendaEntries(`concurso-shared:${db.editionId}:`);
	for (const match of db.matches) {
		if (match.playerA && match.playerB && match.status !== "bye") {
			syncMatchAgenda(match);
		} else {
			syncSharedAgendaPlaceholder(match);
		}
	}
}

function buildDraw(participants, groupCountOverride = "auto") {
	const names = shuffle(participants.map((item) => item.username));
	const groupCount =
		groupCountOverride === "auto"
			? groupCountFor(names.length)
			: Math.max(1, Math.min(16, Number(groupCountOverride) || 2));
	const groups = distribute(names, groupCount);
	const groupMatches = groupMatchesFor(groups);
	const bracket = buildBracket(groups, db.format.qualifiersPerGroup);
	return {
		at: new Date().toISOString(),
		order: names,
		groups,
		bracket: { size: bracket.size, rounds: bracket.rounds.map((round) => round.map((m) => m.id)) },
		matches: [...groupMatches, ...bracket.matches],
	};
}

function firstRealMatch(matches = db.matches) {
	return matches
		.slice()
		.sort((a, b) => {
			if (a.phase !== b.phase) return a.phase === "group" ? -1 : 1;
			return String(a.scheduledAt || "").localeCompare(String(b.scheduledAt || ""));
		})
		.find((match) => match.status !== "bye" && match.scheduledAt);
}

function noticeOk(now = Date.now(), matches = db.matches) {
	const first = firstRealMatch(matches);
	if (!first?.scheduledAt) return false;
	return new Date(first.scheduledAt).getTime() >= now + NOTICE_DAYS * 86_400_000;
}

function closeAndDraw(by = "sistema") {
	if (db.status !== "open") return { error: "status" };
	if (db.participants.length < MIN_PARTICIPANTS) return { error: "min" };
	if (db.participants.length > db.format.maxParticipants) return { error: "max" };
	const draw = buildDraw(db.participants, db.format.groups);
	const calendar = buildCalendar();
	if (!calendar.length) return { error: "calendar" };
	const scheduleResult = assignSchedule(draw.matches, calendar);
	if (scheduleResult.error) return { error: scheduleResult.error };
	if (!noticeOk(Date.now(), draw.matches)) return { error: "notice" };
	db.draw = {
		at: draw.at,
		order: draw.order,
		groups: draw.groups,
		bracket: draw.bracket,
	};
	db.matches = draw.matches;
	db.status = "closed";
	db.currentMatchId = null;
	db.updatedAt = new Date().toISOString();
	syncAllAgenda();
	save();
	return { ok: true, by };
}

function ensureCurrentMatch(now = Date.now()) {
	if (db.currentMatchId) {
		const current = findMatch(db.currentMatchId);
		if (current && !["done", "forfeit", "bye"].includes(current.status)) {
			return current;
		}
		db.currentMatchId = null;
	}
	const next = allMatchesOrdered().find(
		(match) =>
			match.status === "pending" &&
			match.playerA &&
			match.playerB &&
			match.scheduledAt &&
			new Date(match.scheduledAt).getTime() <= now,
	);
	if (!next) return null;
	db.currentMatchId = next.id;
	return next;
}

function chooseModifierForRound(match) {
	if (db.modifiers.randomPerRound === false) {
		return match.currentModifier || selectModifier();
	}
	return selectModifier();
}

function startRound(match, now = Date.now()) {
	const nextRound = Number(match.currentRound || 0) + 1;
	const modifier = chooseModifierForRound(match);
	match.status = "live";
	match.currentRound = nextRound;
	match.currentModifier = modifier;
	match.roundStartedAt = nowIso(now);
	match.roundEndsAt = nowIso(now + db.format.roundMinutes * 60_000);
	match.calledAt = match.calledAt || nowIso(now);
	match.entryDeadlineAt = null;
	if (!Array.isArray(match.rounds)) match.rounds = [];
	if (!match.rounds.some((round) => round.index === nextRound)) {
		match.rounds.push({
			index: nextRound,
			modifier,
			winner: null,
			startedAt: nowIso(now),
			finishedAt: null,
		});
	}
	save();
	return { type: "round-started", matchId: match.id, round: nextRound, modifier };
}

function callMatch(match, now = Date.now()) {
	if (!match || match.status !== "pending") return null;
	match.status = "called";
	match.calledAt = nowIso(now);
	match.entryDeadlineAt = nowIso(now + db.format.entryMinutes * 60_000);
	match.roundStartedAt = null;
	match.roundEndsAt = null;
	db.currentMatchId = match.id;
	save();
	return { type: "match-called", matchId: match.id };
}

function finishMatch(match, winner, reason = "resultado") {
	const loser = sameUser(winner, match.playerA) ? match.playerB : match.playerA;
	match.status = reason === "incomparecencia" ? "forfeit" : "done";
	match.winner = winner;
	match.loser = loser;
	match.resultReason = reason;
	match.finishedAt = new Date().toISOString();
	if (match.phase === "group") {
		if (db.draw?.groups) {
			for (const group of db.draw.groups) {
				if (group.id === match.group) break;
			}
		}
		fillBracketFromGroups();
	} else {
		propagateBracket();
	}
	if (match.round === "final") {
		db.champion = winner;
		db.status = "finished";
		db.finishedAt = new Date().toISOString();
		db.currentMatchId = null;
		if (
			!db.champions.some(
				(item) =>
					item.editionId === db.editionId &&
					sameUser(item.username, winner),
			)
		) {
			db.champions.push({
				username: winner,
				editionId: db.editionId,
				name: db.name,
				at: db.finishedAt,
			});
		}
	}
	syncMatchAgenda(match);
	save();
	return {
		type: match.round === "final" ? "tournament-finished" : "match-finished",
		matchId: match.id,
		winner,
		champion: db.champion,
	};
}

function applyMatchResult(match, winner, reason) {
	return finishMatch(match, winner, reason);
}

function reportRound(matchId, winner, now = Date.now()) {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	if (!["live", "called"].includes(match.status)) return { error: "status" };
	if (!["A", "B"].includes(winner)) return { error: "winner" };
	const key = winner === "A" ? "playerA" : "playerB";
	const player = match[key];
	if (!player) return { error: "player" };
	const round = match.rounds?.[match.rounds.length - 1];
	if (!round || round.winner) return { error: "round" };
	round.winner = winner;
	round.finishedAt = new Date().toISOString();
	if (winner === "A") match.scoreA += 1;
	else match.scoreB += 1;
	const needed = Math.ceil(bestOfFor(match) / 2);
	if (match.scoreA >= needed || match.scoreB >= needed) {
		const matchWinner = match.scoreA > match.scoreB ? match.playerA : match.playerB;
		return { ok: true, event: finishMatch(match, matchWinner, "resultado"), match: clone(match) };
	}
	match.currentRound = Number(match.currentRound || 0) + 1;
	match.status = "live";
	match.roundStartedAt = nowIso(now + db.format.resetSeconds * 1000);
	match.roundEndsAt = nowIso(
		now + db.format.resetSeconds * 1000 + db.format.roundMinutes * 60_000,
	);
	match.currentModifier = chooseModifierForRound(match);
	if (!match.rounds.some((item) => item.index === match.currentRound)) {
		match.rounds.push({
			index: match.currentRound,
			modifier: match.currentModifier,
			winner: null,
			startedAt: match.roundStartedAt,
			finishedAt: null,
		});
	}
	save();
	return {
		ok: true,
		event: {
			type: "round-started",
			matchId: match.id,
			round: match.currentRound,
			modifier: match.currentModifier,
		},
		match: clone(match),
	};
}

function resetDownstream(match) {
	let guard = 0;
	let current = match;
	while (current?.nextMatchId && guard < 20) {
		const next = findMatch(current.nextMatchId);
		if (!next) break;
		if (current.nextSlot === "A") next.playerA = null;
		else next.playerB = null;
		next.status = "pending";
		next.winner = null;
		next.loser = null;
		next.scoreA = 0;
		next.scoreB = 0;
		next.currentRound = 0;
		next.rounds = [];
		next.currentModifier = null;
		next.roundStartedAt = null;
		next.roundEndsAt = null;
		next.calledAt = null;
		next.entryDeadlineAt = null;
		current = next;
		guard += 1;
	}
}

function reopenRound(matchId) {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	if (!match.rounds?.length) return { error: "round" };
	const last = match.rounds[match.rounds.length - 1];
	if (!last.winner) return { error: "round" };
	const winner = last.winner;
	last.winner = null;
	last.finishedAt = null;
	if (winner === "A") match.scoreA = Math.max(0, match.scoreA - 1);
	else match.scoreB = Math.max(0, match.scoreB - 1);
	match.status = "live";
	match.winner = null;
	match.loser = null;
	match.resultReason = "";
	match.finishedAt = null;
	match.currentRound = last.index;
	match.currentModifier = last.modifier || chooseModifierForRound(match);
	match.roundStartedAt = nowIso(Date.now());
	match.roundEndsAt = nowIso(Date.now() + db.format.roundMinutes * 60_000);
	resetDownstream(match);
	save();
	syncAllAgenda();
	return { ok: true, match: clone(match) };
}

function forfeitMatch(matchId, winner, reason = "incomparecencia") {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	if (!["called", "live", "needs-staff"].includes(match.status)) return { error: "status" };
	if (!["A", "B"].includes(winner)) return { error: "winner" };
	const player = winner === "A" ? match.playerA : match.playerB;
	if (!player) return { error: "player" };
	return { ok: true, event: finishMatch(match, player, reason) };
}

function setHandicap(matchId, player, modifier) {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	if (!player || !sameUser(player, match.playerA) && !sameUser(player, match.playerB)) {
		return { error: "player" };
	}
	if (modifier && !MODIFIERS[modifier]) return { error: "modifier" };
	match.handicap = modifier ? { player, modifier } : null;
	save();
	return { ok: true, match: clone(match) };
}

function rescheduleMatch(matchId, at, reason = "") {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	const date = new Date(String(at || ""));
	if (Number.isNaN(date.getTime())) return { error: "date" };
	const old = match.scheduledAt ? new Date(match.scheduledAt).getTime() : date.getTime();
	const delta = date.getTime() - old;
	match.scheduledAt = date.toISOString();
	match.scheduleDay = localDateKey(match.scheduledAt);
	for (const other of db.matches) {
		if (
			other.id !== match.id &&
			other.scheduledAt &&
			new Date(other.scheduledAt).getTime() >= old &&
			["pending", "called"].includes(other.status)
		) {
			other.scheduledAt = new Date(
				new Date(other.scheduledAt).getTime() + delta,
			).toISOString();
			other.scheduleDay = localDateKey(other.scheduledAt);
			syncMatchAgenda(other);
		}
	}
	match.reason = String(reason || "").slice(0, 300);
	syncMatchAgenda(match);
	save();
	return { ok: true, match: clone(match) };
}

function reflow(now = Date.now()) {
	const pending = allMatchesOrdered().filter(
		(match) =>
			match.status === "pending" &&
			match.phase &&
			match.status !== "bye",
	);
	if (!pending.length) return { ok: true, moved: 0 };
	for (const match of pending) match.scheduledAt = null;
	const calendar = buildCalendar();
	if (!calendar.length) return { error: "calendar" };
	const result = assignSchedule(pending, calendar, now + 60_000);
	if (result.error) return result;
	for (const match of pending) syncMatchAgenda(match);
	save();
	return { ok: true, moved: pending.length };
}

function livePlayer(live, name) {
	const players = live?.players || {};
	const key = Object.keys(players).find(
		(candidate) => String(candidate).toLowerCase() === String(name || "").toLowerCase(),
	);
	return key ? players[key] : null;
}

const autoResultPending = new Map();

function autoResult(match, live, now) {
	if (!db.automation.autoResults || !match || match.status !== "live") return null;
	if (!match.roundStartedAt || now < new Date(match.roundStartedAt).getTime()) return null;
	const round = match.rounds?.[match.rounds.length - 1];
	if (!round || round.winner) return null;
	const a = livePlayer(live, match.playerA);
	const b = livePlayer(live, match.playerB);
	if (!a || !b || a.online === false || b.online === false) return null;
	const aDead = a.alive === false || Number(a.health) <= 0;
	const bDead = b.alive === false || Number(b.health) <= 0;
	if (aDead === bDead) return null;
	const winner = aDead ? "B" : "A";
	const key = `${match.id}:${match.currentRound}`;
	const pending = autoResultPending.get(key);
	if (!pending || pending.winner !== winner) {
		autoResultPending.set(key, {
			winner,
			at: now + Math.max(2, Number(db.automation.resultDelaySeconds) || 4) * 1000,
		});
		return null;
	}
	if (now < pending.at) return null;
	autoResultPending.delete(key);
	return reportRound(match.id, winner, now);
}

function tick(now = Date.now(), live = null) {
	if (db.demo) return [];
	const events = [];
	db.lastTickAt = nowIso(now);
	if (["open", "closed"].includes(db.status) && db.scheduledStartAt && db.automation.autoStart !== false) {
		if (new Date(db.scheduledStartAt).getTime() <= now) {
			if (db.status === "open") {
				const result = closeAndDraw("auto");
				if (result.error) {
					db.scheduledStartAt = null;
					save();
					return [{ type: "start-blocked", reason: result.error }];
				}
			}
			db.status = "live";
			db.startedAt = nowIso(now);
			db.scheduledStartAt = null;
			save();
			events.push({ type: "tournament-started" });
		}
	}
	if (db.status !== "live") return events;
	let current = db.currentMatchId ? findMatch(db.currentMatchId) : null;
	if (current && ["done", "forfeit", "bye"].includes(current.status)) {
		db.currentMatchId = null;
		current = null;
	}
	if (current?.status === "called") {
		const presentA = Boolean(livePlayer(live, current.playerA)?.inTournament);
		const presentB = Boolean(livePlayer(live, current.playerB)?.inTournament);
		if (presentA && presentB) {
			events.push(startRound(current, now));
		} else if (current.entryDeadlineAt && now >= new Date(current.entryDeadlineAt).getTime()) {
			if (presentA && !presentB) {
				events.push(forfeitMatch(current.id, "A", "incomparecencia"));
			} else if (presentB && !presentA) {
				events.push(forfeitMatch(current.id, "B", "incomparecencia"));
			} else {
				current.status = "needs-staff";
				current.resultReason = "ninguno-entro";
				save();
				events.push({ type: "entry-timeout", matchId: current.id });
			}
		}
	}
	if (current?.status === "live" && current.roundEndsAt) {
		if (
			now >= new Date(current.roundEndsAt).getTime() &&
			!current.timeoutAlertedAt
		) {
			current.timeoutAlertedAt = nowIso(now);
			save();
			events.push({ type: "round-timeout", matchId: current.id, round: current.currentRound });
		}
	}
	if (current?.status === "live") {
		const automatic = autoResult(current, live, now);
		if (automatic?.event) events.push(automatic.event);
	}
	current = db.currentMatchId ? findMatch(db.currentMatchId) : null;
	if (!current || ["done", "forfeit", "bye"].includes(current.status)) {
		current = ensureCurrentMatch(now);
		if (current) {
			events.push(callMatch(current, now));
		}
	}
	if (db.status === "live" && !db.currentMatchId) {
		const pending = db.matches.filter(
			(match) => match.status === "pending" && match.scheduledAt,
		);
		if (pending.length) {
			const late = pending.some(
				(match) => new Date(match.scheduledAt).getTime() < now - 15 * 60_000,
			);
			if (late) {
				const moved = reflow(now);
				if (moved.ok) events.push({ type: "schedule-reflowed", moved: moved.moved });
			}
		}
	}
	return events;
}

function openRegistrations(by = "sistema") {
	if (!["setup", "closed", "finished"].includes(db.status)) return { error: "status" };
	if (db.status !== "setup") {
		const oldEdition = db.editionId;
		deleteConcursoAgendaEntries(`concurso:${oldEdition}:`);
		deleteConcursoAgendaEntries(`concurso-shared:${oldEdition}:`);
		db.editionId = crypto.randomUUID();
		db.draw = null;
		db.matches = [];
		db.currentMatchId = null;
		db.champion = null;
		db.prize = null;
		db.startedAt = null;
		db.finishedAt = null;
		db.kitRequests = [];
	}
	db.status = "open";
	db.updatedAt = new Date().toISOString();
	save();
	return { ok: true, by };
}

function join(username, role) {
	if (db.status !== "open") return { error: "status" };
	if (!canParticipate(role)) return { error: "role" };
	if (db.participants.length >= db.format.maxParticipants) return { error: "full" };
	if (findParticipant(username)) return { error: "duplicate" };
	db.participants.push(participantRecord(username, role));
	save();
	return { ok: true };
}

function leave(username) {
	if (!["open", "closed"].includes(db.status)) return { error: "status" };
	if (db.status === "closed") {
		// Solo se puede salir hasta el sorteo; si ya hay cuadro, no.
		if (db.draw) return { error: "draw" };
	}
	const before = db.participants.length;
	db.participants = db.participants.filter(
		(item) => !sameUser(item.username, username),
	);
	if (db.participants.length === before) return { error: "notfound" };
	for (const request of db.kitRequests) {
		if (
			sameUser(request.username, username) &&
			["open", "approved"].includes(request.status)
		) {
			request.status = "withdrawn";
			addKitRequestMessage(request, "system", "El jugador sale del torneo.");
		}
	}
	save();
	return { ok: true };
}

function scheduleStart(at, by = "sistema") {
	if (!["open", "closed"].includes(db.status)) return { error: "status" };
	const date = new Date(String(at || ""));
	if (Number.isNaN(date.getTime())) return { error: "date" };
	if (date.getTime() <= Date.now()) return { error: "past" };
	db.scheduledStartAt = date.toISOString();
	save();
	return { ok: true, by };
}

function cancelStart() {
	db.scheduledStartAt = null;
	save();
	return { ok: true };
}

function startNow(by = "sistema") {
	if (db.status === "open") {
		const result = closeAndDraw(by);
		if (result.error) return result;
	}
	if (db.status !== "closed") return { error: "status" };
	db.status = "live";
	db.startedAt = new Date().toISOString();
	db.scheduledStartAt = null;
	save();
	return { ok: true, by };
}

function finishNow(by = "sistema") {
	if (db.status !== "live") return { error: "status" };
	db.status = "finished";
	db.finishedAt = new Date().toISOString();
	db.currentMatchId = null;
	save();
	return { ok: true, by };
}

function updateSettings(data = {}) {
	if (data.name !== undefined) {
		db.name = String(data.name || "Torneo Pvp").trim().slice(0, 80) || "Torneo Pvp";
	}
	if (data.groups !== undefined) {
		db.format.groups =
			data.groups === "auto" ? "auto" : clampInt(data.groups, 1, 16, 2);
	}
	if (data.qualifiersPerGroup !== undefined) {
		db.format.qualifiersPerGroup = clampInt(data.qualifiersPerGroup, 1, 4, 2);
	}
	if (data.bestOf !== undefined) {
		db.format.bestOf = clampInt(data.bestOf, 1, 3, 3);
		db.format.groupBestOf = db.format.bestOf;
		db.format.knockoutBestOf = db.format.bestOf;
	}
	if (data.groupBestOf !== undefined) {
		db.format.groupBestOf = clampInt(data.groupBestOf, 1, 3, 3);
	}
	if (data.knockoutBestOf !== undefined) {
		db.format.knockoutBestOf = clampInt(data.knockoutBestOf, 1, 3, 3);
	}
	if (data.roundMinutes !== undefined) {
		db.format.roundMinutes = clampInt(data.roundMinutes, 1, 30, 5);
	}
	if (data.entryMinutes !== undefined) {
		db.format.entryMinutes = clampInt(data.entryMinutes, 1, 30, 5);
	}
	if (data.resetSeconds !== undefined) {
		db.format.resetSeconds = clampInt(data.resetSeconds, 0, 300, 60);
	}
	if (data.breakMinutes !== undefined) {
		db.schedule.breakMinutes = clampInt(data.breakMinutes, 0, 60, 2);
	}
	if (data.autoStart !== undefined) db.automation.autoStart = Boolean(data.autoStart);
	if (data.autoCall !== undefined) db.automation.autoCall = Boolean(data.autoCall);
	if (data.autoResults !== undefined) db.automation.autoResults = Boolean(data.autoResults);
	if (data.autoAnnounce !== undefined) db.automation.autoAnnounce = Boolean(data.autoAnnounce);
	if (data.finalBreakMinutes !== undefined) {
		db.schedule.finalBreakMinutes = clampInt(data.finalBreakMinutes, 0, 120, 15);
	}
	if (data.days !== undefined) {
		db.schedule.days = Array.isArray(data.days) ? data.days : [];
	}
	if (data.patterns !== undefined) {
		db.schedule.patterns = Array.isArray(data.patterns) ? data.patterns : [];
	}
	if (data.cancelled !== undefined) {
		db.schedule.cancelled = Array.isArray(data.cancelled) ? data.cancelled : [];
	}
	if (data.enabledModifiers !== undefined) {
		db.modifiers.enabled = (Array.isArray(data.enabledModifiers)
			? data.enabledModifiers
			: []
		).filter((id) => MODIFIERS[id]);
		if (!db.modifiers.enabled.length) db.modifiers.enabled = ["speed1"];
	}
	if (data.arena !== undefined) {
		db.arena = { ...db.arena, ...data.arena };
	}
	if (data.publicFrom !== undefined) {
		db.publicFrom = data.publicFrom ? new Date(data.publicFrom).toISOString() : null;
	}
	save();
	return { ok: true };
}

function setAnnouncement(at, announcementId = "") {
	const date = at ? new Date(String(at)) : null;
	db.announcementAt =
		date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
	if (announcementId) db.announcementId = String(announcementId);
	db.announcementSentAt = null;
	if (db.announcementAt && !db.publicFrom) db.publicFrom = db.announcementAt;
	save();
	return { ok: true };
}

function addComment(by, text) {
	const clean = String(text || "").trim().slice(0, 500);
	if (!clean) return { error: "empty" };
	db.comments.push({
		id: crypto.randomBytes(8).toString("hex"),
		at: new Date().toISOString(),
		by: String(by || "staff"),
		text: clean,
	});
	if (db.comments.length > 200) db.comments = db.comments.slice(-200);
	save();
	return { ok: true };
}

function isPublicVisible(user = null, now = Date.now()) {
	if (isStaff(user)) return true;
	if (!db.publicFrom) return db.status !== "setup";
	return new Date(db.publicFrom).getTime() <= now;
}

export function concursoChampionFor(username) {
	const key = String(username || "").toLowerCase();
	if (!key) return null;
	return (
		db.champions.find((item) => String(item.username || "").toLowerCase() === key) ||
		(db.champion && String(db.champion).toLowerCase() === key
			? { username: db.champion, editionId: db.editionId, name: db.name, at: db.finishedAt }
			: null)
	);
}

function matchForClient(match) {
	if (!match) return null;
	return {
		id: match.id,
		phase: match.phase,
		group: match.group,
		round: match.round,
		roundLabel: match.roundLabel || (match.phase === "group" ? `Grupo ${match.group}` : ""),
		playerA: match.playerA,
		playerB: match.playerB,
		sourceLabelA: match.sourceLabelA || "",
		sourceLabelB: match.sourceLabelB || "",
		scoreA: match.scoreA,
		scoreB: match.scoreB,
		bestOf: bestOfFor(match),
		status: match.status,
		scheduledAt: match.scheduledAt,
		calledAt: match.calledAt,
		entryDeadlineAt: match.entryDeadlineAt,
		roundStartedAt: match.roundStartedAt,
		roundEndsAt: match.roundEndsAt,
		currentRound: match.currentRound,
		currentModifier: match.currentModifier,
		modifierLabel: match.currentModifier
			? MODIFIERS[match.currentModifier]?.label || match.currentModifier
			: "",
		handicap: match.handicap || null,
		winner: match.winner,
		loser: match.loser,
		resultReason: match.resultReason || "",
	};
}

function liveSnapshot() {
	try {
		if (!fs.existsSync(LIVE_FILE)) return { available: false };
		const stat = fs.statSync(LIVE_FILE);
		if (Date.now() - stat.mtimeMs > 15_000) return { available: false, stale: true };
		const data = JSON.parse(fs.readFileSync(LIVE_FILE, "utf8"));
		return { available: true, ...data };
	} catch {
		return { available: false };
	}
}

function publicState(user = null) {
	const staff = isStaff(user);
	const admin = isAdmin(user);
	const joined = user ? isParticipant(user.username) : false;
	const now = Date.now();
	const matches = allMatchesOrdered().map(matchForClient);
	const standings = {};
	if (db.draw?.groups) {
		for (const group of db.draw.groups) {
			standings[group.id] = computeStandings(group.id);
		}
	}
	return {
		version: db.version,
		editionId: db.editionId,
		name: db.name,
		status: db.status,
		statusLabel: CONCURSO_STATUS[db.status] || db.status,
		publicFrom: db.publicFrom,
		announcementAt: db.announcementAt,
		announcementId: admin ? db.announcementId : "",
		scheduledStartAt: db.scheduledStartAt,
		startedAt: db.startedAt,
		finishedAt: db.finishedAt,
		participants: admin
			? db.participants.map((item) => ({ ...item }))
			: db.draw
				? db.participants.map((item) => ({ username: item.username, role: item.role }))
				: [],
		participantCount: db.participants.length,
		joined,
		myKitId: joined ? findParticipant(user.username)?.kitId || "base" : "",
		kitCatalog: CONCURSO_KITS,
		kitRequest: joined
			? publicKitRequest(activeKitRequest(user.username) || latestKitRequest(user.username))
			: null,
		kitRequests: staff ? publicKitRequests() : [],
		isStaff: staff,
		canManage: admin,
		canVar: staff,
		championBadge: Boolean(user && concursoChampionFor(user.username)),
		canJoin:
			db.status === "open" &&
			Boolean(user) &&
			canParticipate(user.role) &&
			!joined &&
			db.participants.length < db.format.maxParticipants,
		canLeave:
			joined &&
			db.status === "open" &&
			!db.draw,
		format: { ...db.format },
		automation: { ...db.automation },
		schedule: {
			...db.schedule,
			calendar: buildCalendar(),
		},
		modifiers: {
			...db.modifiers,
			catalog: MODIFIERS,
		},
		arena: { ...db.arena },
		draw: db.draw
			? {
					at: db.draw.at,
					groups: db.draw.groups.map((group) => ({
						id: group.id,
						name: group.name,
						players: group.players.slice(),
					})),
					bracket: db.draw.bracket,
				}
			: null,
		matches,
		standings,
		currentMatch: matchForClient(db.currentMatchId ? findMatch(db.currentMatchId) : null),
		champion: db.champion,
		demo: Boolean(db.demo),
		comments: db.comments.slice(-30),
		prize:
			admin || (user && sameUser(user.username, db.champion)) ? db.prize : null,
		varReview: db.varReview,
		serverNow: new Date(now).toISOString(),
		live: db.demo && db.demoLive ? { available: true, ...db.demoLive } : liveSnapshot(),
	};
}

function setVarReview(action, matchId, reason = "", by = "sistema") {
	const match = findMatch(matchId);
	if (!match) return { error: "notfound" };
	if (action === "pause") {
		if (!["called", "live"].includes(match.status)) return { error: "status" };
		match.preReviewStatus = match.status;
		match.status = "review";
		db.varReview = {
			matchId: match.id,
			at: new Date().toISOString(),
			by,
			reason: String(reason || "").slice(0, 500),
		};
		save();
		return { ok: true, match: clone(match) };
	}
	if (action === "resume") {
		if (match.status !== "review") return { error: "status" };
		match.status = match.preReviewStatus || "live";
		delete match.preReviewStatus;
		db.varReview = null;
		save();
		return { ok: true, match: clone(match) };
	}
	return { error: "action" };
}

function createPrizeRequest(text, by) {
	if (!db.champion) return { error: "champion" };
	if (db.prize) return { error: "exists" };
	db.prize = {
		status: "open",
		requestedBy: db.champion,
		createdAt: new Date().toISOString(),
		messages: [
			{
				at: new Date().toISOString(),
				by,
				text: String(text || "").trim().slice(0, 1000),
			},
		],
	};
	save();
	return { ok: true, prize: clone(db.prize) };
}

function addPrizeMessage(text, by) {
	if (!db.prize) return { error: "notfound" };
	if (["accepted", "delivered", "rejected"].includes(db.prize.status)) return { error: "status" };
	const clean = String(text || "").trim().slice(0, 1000);
	if (!clean) return { error: "empty" };
	if (!Array.isArray(db.prize.messages)) db.prize.messages = [];
	db.prize.messages.push({
		at: new Date().toISOString(),
		by,
		text: clean,
	});
	if (db.prize.messages.length > 200) {
		db.prize.messages = db.prize.messages.slice(-200);
	}
	db.prize.status = "negotiating";
	save();
	return { ok: true, prize: clone(db.prize) };
}

function decidePrize(status, by) {
	if (!db.prize) return { error: "notfound" };
	if (!["accepted", "delivered", "rejected"].includes(status)) return { error: "status" };
	db.prize.status = status;
	db.prize.decidedBy = by;
	db.prize.decidedAt = new Date().toISOString();
	save();
	return { ok: true, prize: clone(db.prize) };
}

export function getConcursoState() {
	return clone(db);
}

export function getConcursoPublicState(user = null) {
	return publicState(user);
}

export function getConcursoLive() {
	const live =
		db.demo && db.demoLive
			? { available: true, ...db.demoLive }
			: liveSnapshot();
	return {
		...publicState(null),
		serverNow: new Date().toISOString(),
		live,
	};
}


export function concursoCreateDemo() {
	if (sharedDataReadOnly()) return { error: "readonly" };
	if (db.status !== "setup" || db.participants.length) {
		return { error: "status" };
	}
	const oldEdition = db.editionId;
	deleteConcursoAgendaEntries(`concurso:${oldEdition}:`);
	deleteConcursoAgendaEntries(`concurso-shared:${oldEdition}:`);
	db = emptyState();
	db.name = "Torneo Pvp";
	const today = localDateKey(new Date().toISOString());
	const demoBase = addDaysKey(today, 10);
	updateSettings({
		name: "Torneo Pvp",
		groups: "auto",
		qualifiersPerGroup: 2,
		bestOf: 3,
		roundMinutes: 5,
		entryMinutes: 5,
		breakMinutes: 2,
		finalBreakMinutes: 15,
		days: [
			{ date: demoBase, start: "16:00", end: "22:00" },
			{ date: addDaysKey(demoBase, 1), start: "10:00", end: "22:00" },
			{ date: addDaysKey(demoBase, 2), start: "16:00", end: "22:00" },
		],
		patterns: [],
		cancelled: [],
		publicFrom: "2099-01-01T00:00:00.000Z",
		enabledModifiers: ["speed1", "jump1", "blindness", "no_armor", "bow_only", "random_kit"],
		arena: { minX: -29, maxX: 44, minZ: -22, maxZ: 27, minY: 0, maxY: 80, obstacles: [] },
		autoStart: true,
		autoResults: true,
		autoAnnounce: true,
	});
	db.demo = true;
	openRegistrations("demo");
	for (const name of ["Ana", "Bruno", "Carla", "Diego", "Elena", "Fran", "Gabi", "Hugo", "Irene"]) {
		join(name, name === "Bruno" ? "moderator" : "user");
	}
	const demoKits = ["base", "improved", "advanced", "elite"];
	db.participants.forEach((participant, index) => {
		const kitId = demoKits[index % demoKits.length];
		participant.kitId = kitId;
		participant.kit = buildConcursoKit(kitId);
	});
	const draw = closeAndDraw("demo");
	if (draw.error) {
		db = emptyState();
		save();
		return draw;
	}
	const matches = db.matches.filter((match) => match.status !== "bye");
	if (matches.length < 3) {
		db = emptyState();
		save();
		return { error: "demo" };
	}
	const now = Date.now();
	const iso = (offset = 0) => nowIso(now + offset);
	for (let i = 0; i < 2; i += 1) {
		const match = matches[i];
		match.status = "done";
		match.scoreA = 2;
		match.scoreB = i;
		match.winner = i === 0 ? match.playerA : match.playerB;
		match.loser = i === 0 ? match.playerB : match.playerA;
		match.currentRound = 2;
		match.currentModifier = "jump1";
		match.rounds = [
			{ index: 1, modifier: "speed1", winner: "A", startedAt: iso(-120000), finishedAt: iso(-90000) },
			{ index: 2, modifier: "jump1", winner: i === 0 ? "A" : "B", startedAt: iso(-80000), finishedAt: iso(-40000) },
		];
		match.roundStartedAt = iso(-40000);
		match.roundEndsAt = iso(-10000);
		match.finishedAt = iso(-10000);
		match.calledAt = iso(-130000);
		match.entryDeadlineAt = null;
		match.scheduledAt = iso(-30 * 60000 + i * 10 * 60000);
		match.scheduleDay = today;
	}
	const current = matches[2];
	current.status = "live";
	current.scoreA = 1;
	current.scoreB = 0;
	current.currentRound = 2;
	current.currentModifier = "jump1";
	current.roundStartedAt = iso(-60000);
	current.roundEndsAt = iso(240000);
	current.calledAt = iso(-180000);
	current.entryDeadlineAt = null;
	current.scheduledAt = iso(-180000);
	current.scheduleDay = today;
	current.rounds = [
		{ index: 1, modifier: "speed1", winner: "A", startedAt: iso(-180000), finishedAt: iso(-120000) },
		{ index: 2, modifier: "jump1", winner: null, startedAt: iso(-60000), finishedAt: null },
	];
	for (const match of db.matches) {
		if (match.status === "done" || match.id === current.id) continue;
		if (!match.scheduledAt) continue;
		const date = new Date(match.scheduledAt);
		date.setUTCDate(date.getUTCDate() - 10);
		match.scheduledAt = date.toISOString();
		match.scheduleDay = match.scheduledAt.slice(0, 10);
	}
	db.status = "live";
	db.publicFrom = "2099-01-01T00:00:00.000Z";
	db.scheduledStartAt = null;
	db.startedAt = iso(-3600000);
	db.demo = true;
	db.currentMatchId = current.id;
	db.champion = null;
	db.prize = null;
	db.varReview = null;
	db.schedule.days = [
		{ date: today, start: "16:00", end: "22:00" },
		{ date: addDaysKey(today, 1), start: "10:00", end: "22:00" },
		{ date: addDaysKey(today, 2), start: "16:00", end: "22:00" },
	];
	db.comments = [
		{ id: "demo-1", at: iso(-90000), by: "staff", text: `Arranca el segundo asalto. ${current.playerA} sale con ventaja.` },
		{ id: "demo-2", at: iso(-30000), by: "staff", text: "La arena está muy igualada." },
	];
	db.demoLive = {
		bootId: "demo-staff",
		seq: 42,
		at: iso(),
		serverOnline: true,
		matchId: current.id,
		round: 2,
		roundStartedAt: current.roundStartedAt,
		possibleDraw: false,
		players: {
			[current.playerA]: { online: true, inTournament: true, inArena: true, alive: true, health: 14, x: 18, y: 5, z: 4, yaw: -90, pitch: 0, lastDeathAt: "" },
			[current.playerB]: { online: true, inTournament: true, inArena: true, alive: true, health: 8, x: -2, y: 5, z: -6, yaw: 90, pitch: 0, lastDeathAt: "" },
		},
		events: [
			{ at: iso(-50000), type: "hit", player: current.playerA, detail: `Golpea a ${current.playerB}` },
			{ at: iso(-20000), type: "hit", player: current.playerB, detail: `Golpea a ${current.playerA}` },
		],
	};
	deleteConcursoAgendaEntries(`concurso:${db.editionId}:`);
	deleteConcursoAgendaEntries(`concurso-shared:${db.editionId}:`);
	save();
	return { ok: true, demo: true };
}

export function concursoExitDemo() {
	const oldEdition = db.editionId;
	deleteConcursoAgendaEntries(`concurso:${oldEdition}:`);
	deleteConcursoAgendaEntries(`concurso-shared:${oldEdition}:`);
	db = emptyState();
	save();
	return { ok: true };
}

export function concursoIsPublic(user = null) {
	return isPublicVisible(user);
}

export function concursoJoin(username, role) {
	return join(username, role);
}

export function concursoLeave(username) {
	return leave(username);
}

export function concursoOpen(by = "sistema") {
	return openRegistrations(by);
}

export function concursoCloseAndDraw(by = "sistema") {
	return closeAndDraw(by);
}

export function concursoStartNow(by = "sistema") {
	return startNow(by);
}

export function concursoFinishNow(by = "sistema") {
	return finishNow(by);
}

export function concursoScheduleStart(at, by = "sistema") {
	return scheduleStart(at, by);
}

export function concursoCancelStart() {
	return cancelStart();
}

export function concursoRedraw(by = "sistema") {
	if (db.status !== "closed") return { error: "status" };
	if (!db.draw) return { error: "draw" };
	const draw = buildDraw(db.participants, db.format.groups);
	const calendar = buildCalendar();
	const result = assignSchedule(draw.matches, calendar);
	if (result.error) return result;
	db.draw = {
		at: draw.at,
		order: draw.order,
		groups: draw.groups,
		bracket: draw.bracket,
	};
	db.matches = draw.matches;
	db.currentMatchId = null;
	syncAllAgenda();
	save();
	return { ok: true, by };
}

export function concursoSetParticipantKit(username, kitId, by = "sistema") {
	const participant = findParticipant(username);
	if (!participant) return { error: "notfound" };
	if (!assignParticipantKit(participant, kitId, by)) return { error: "kit" };
	save();
	return { ok: true, participant: clone(participant) };
}

export function concursoKitRequestState(user) {
	const joined = Boolean(user && isParticipant(user.username));
	return {
		request: joined
			? publicKitRequest(activeKitRequest(user.username) || latestKitRequest(user.username))
			: null,
		requests: isStaff(user) ? publicKitRequests() : [],
		myKitId: joined ? findParticipant(user.username)?.kitId || "base" : "",
	};
}

export function concursoKitRequestPlayerAction(username, action, data = {}) {
	const participant = findParticipant(username);
	if (!participant) return { error: "notfound" };
	const active = activeKitRequest(username);
	if (action === "create") {
		if (active) return { error: "active" };
		const preset = concursoKitById(data.kitId);
		if (!preset) return { error: "kit" };
		if (preset.id === participant.kitId) return { error: "same" };
		const request = {
			id: crypto.randomUUID(),
			username: participant.username,
			usernameKey: participant.usernameKey,
			currentKitId: participant.kitId,
			requestedKitId: preset.id,
			offeredKitId: "",
			approvedKitId: "",
			status: "open",
			messages: [],
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
			decidedAt: "",
			decidedBy: "",
			deliveredAt: "",
			deliveredBy: "",
		};
		addKitRequestMessage(
			request,
			"player",
			kitRequestText(data.text) || `Quiero cambiar al kit ${preset.name}.`,
		);
		db.kitRequests.push(request);
		if (db.kitRequests.length > 200) db.kitRequests = db.kitRequests.slice(-200);
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	if (!active) return { error: "no-request" };
	if (action === "message") {
		if (!addKitRequestMessage(active, "player", data.text)) return { error: "empty" };
		save();
		return { ok: true, request: publicKitRequest(active) };
	}
	if (action === "accept-offer") {
		const offered = concursoKitById(active.offeredKitId);
		if (!offered) return { error: "no-offer" };
		active.requestedKitId = offered.id;
		active.offeredKitId = "";
		addKitRequestMessage(active, "system", `El jugador acepta el kit ${offered.name}.`);
		save();
		return { ok: true, request: publicKitRequest(active) };
	}
	if (action === "withdraw") {
		active.status = "withdrawn";
		addKitRequestMessage(active, "system", "El jugador retira la solicitud.");
		save();
		return { ok: true, request: publicKitRequest(active) };
	}
	return { error: "action" };
}

export function concursoKitRequestStaffAction(user, action, data = {}) {
	if (!isStaff(user)) return { error: "forbidden" };
	const request = db.kitRequests.find(
		(item) => item.id === String(data.requestId || ""),
	);
	if (!request) return { error: "notfound" };
	if (action === "staff-message") {
		if (!addKitRequestMessage(request, "staff", data.text)) return { error: "empty" };
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	if (action === "staff-offer") {
		const preset = concursoKitById(data.kitId);
		if (!preset) return { error: "kit" };
		request.offeredKitId = preset.id;
		request.approvedKitId = "";
		request.status = "open";
		addKitRequestMessage(request, "system", `El staff ofrece el kit ${preset.name}.`);
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	if (action === "staff-approve") {
		const preset = concursoKitById(
			data.kitId || request.offeredKitId || request.requestedKitId,
		);
		if (!preset) return { error: "kit" };
		request.approvedKitId = preset.id;
		request.status = "approved";
		request.decidedAt = new Date().toISOString();
		request.decidedBy = String(user.username || "staff");
		addKitRequestMessage(
			request,
			"system",
			`Solicitud aprobada para el kit ${preset.name}. Pendiente de entrega.`,
		);
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	if (action === "staff-deny") {
		if (request.status === "delivered") return { error: "status" };
		request.status = "denied";
		request.decidedAt = new Date().toISOString();
		request.decidedBy = String(user.username || "staff");
		addKitRequestMessage(request, "system", "El staff rechaza la solicitud.");
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	if (action === "staff-deliver") {
		if (request.status !== "approved") return { error: "status" };
		const preset = concursoKitById(request.approvedKitId || request.requestedKitId);
		if (!preset) return { error: "kit" };
		const participant = findParticipant(request.username);
		if (!participant) return { error: "notfound" };
		assignParticipantKit(participant, preset.id, user.username);
		request.status = "delivered";
		request.deliveredAt = new Date().toISOString();
		request.deliveredBy = String(user.username || "staff");
		addKitRequestMessage(request, "system", `Kit ${preset.name} entregado.`);
		save();
		return { ok: true, request: publicKitRequest(request) };
	}
	return { error: "action" };
}

export function concursoUpdateSettings(data, by = "sistema") {
	return updateSettings(data);
}

export function concursoSetAnnouncement(at, announcementId = "") {
	return setAnnouncement(at, announcementId);
}

export function concursoSetHandicap(matchId, player, modifier) {
	return setHandicap(matchId, player, modifier);
}

export function concursoReportRound(matchId, winner) {
	return reportRound(matchId, winner);
}

export function concursoReopenRound(matchId) {
	return reopenRound(matchId);
}

export function concursoForfeit(matchId, winner, reason = "incomparecencia") {
	return forfeitMatch(matchId, winner, reason);
}

export function concursoReschedule(matchId, at, reason = "") {
	return rescheduleMatch(matchId, at, reason);
}

export function concursoReflow() {
	return reflow();
}

export function concursoCallMatch(matchId) {
	const match = findMatch(matchId);
	if (!match || match.status !== "pending") return { error: "status" };
	return { ok: true, event: callMatch(match) };
}

export function concursoAddComment(by, text) {
	return addComment(by, text);
}

export function concursoTick(now = Date.now(), live = null) {
	return tick(now, live);
}

export function concursoSetVarReview(action, matchId, reason, by) {
	return setVarReview(action, matchId, reason, by);
}

export function concursoCreatePrize(text, by) {
	return createPrizeRequest(text, by);
}

export function concursoPrizeMessage(text, by) {
	return addPrizeMessage(text, by);
}

export function concursoDecidePrize(status, by) {
	return decidePrize(status, by);
}

export function concursoAccessKind(username, role) {
	const staff = hasCapability(role, "concurso.staff");
	if (!staff && !isPublicVisible(null)) return "blocked";
	if (!staff && db.status !== "live") return "blocked";
	if (!staff && !isParticipant(username)) return "spectator";
	if (staff && isParticipant(username)) return "staff-participant";
	if (staff) return "staff";
	if (isParticipant(username)) return "participant";
	return "spectator";
}

export function getConcursoAgendaEntries() {
	const prefix = `concurso-shared:${db.editionId}:`;
	return db.matches
		.filter((match) => match.status !== "bye" && match.playerA && match.playerB)
		.map((match) => ({
			sourceKey: `${prefix}${match.id}`,
			title:
				match.phase === "group"
					? `Grupo ${match.group} · ${match.playerA} vs ${match.playerB}`
					: `${match.roundLabel || "Eliminatoria"} · ${match.playerA} vs ${match.playerB}`,
			dueDate: localDateKey(match.scheduledAt),
			dueTime: localTime(match.scheduledAt),
			link: `/concurso?match=${encodeURIComponent(match.id)}`,
			status: match.status,
		}));
}

export function flushConcurso() {
	save();
}

load();

export { bestOfFor, matchDurationMinutes, buildCalendar, localDateKey, localTime };
