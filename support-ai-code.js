import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { getSettings } from "./settings.js";
import { queueStatus, userSummary } from "./localify.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RESULTS = 5;
const MAX_READ_LINES = 120;
const MAX_READ_CHARS = 16000;
const INDEX_TTL_MS = 60 * 1000;

const ALLOWED_EXT = new Set([".js", ".mjs", ".css", ".html", ".md"]);
const SKIP_DIRS = new Set([
	"node_modules",
	"data",
	"backups",
	"deploy",
	"scripts",
	"tools",
	"eaglercraft-plugin",
	"eaglercraft-roles-plugin",
]);
const SKIP_PREFIXES = [
	"public/games/",
	"public/vendor/",
	"public/fonts/",
	"public/scramjet/",
	"public/controller/",
	"public/libcurl/",
];
const SKIP_BASENAMES = /^(?:chunk-|glisse-)/i;

let indexedAt = 0;
let files = new Map();
const cache = new Map();

function skipRelative(relative) {
	const parts = relative.split("/");
	if (parts.some((part) => part.startsWith("."))) return true;
	if (parts[0] === "node_modules" || parts[0] === "data" || parts[0] === "backups") return true;
	if (SKIP_PREFIXES.some((prefix) => relative.startsWith(prefix))) return true;
	if (SKIP_BASENAMES.test(parts[parts.length - 1] || "")) return true;
	return false;
}

function walk(directory, prefix = "") {
	let entries = [];
	try {
		entries = fs.readdirSync(directory, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isSymbolicLink()) continue;
		if (entry.isDirectory()) {
			if (SKIP_DIRS.has(entry.name) || relative.split("/").some((part) => part.startsWith("."))) {
				continue;
			}
			walk(path.join(directory, entry.name), relative);
			continue;
		}
		if (!entry.isFile()) continue;
		if (skipRelative(relative)) continue;
		if (!ALLOWED_EXT.has(path.extname(entry.name).toLowerCase())) continue;
		let stat;
		try {
			stat = fs.statSync(path.join(directory, entry.name));
		} catch {
			continue;
		}
		if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue;
		files.set(relative, { size: stat.size, mtimeMs: stat.mtimeMs });
	}
}

function refreshIndex(force = false) {
	const now = Date.now();
	if (!force && indexedAt && now - indexedAt < INDEX_TTL_MS) return;
	indexedAt = now;
	files = new Map();
	walk(ROOT);
	cache.clear();
}

function readCodeFile(relative) {
	refreshIndex();
	const meta = files.get(relative);
	if (!meta) return null;
	const cached = cache.get(relative);
	if (cached && cached.mtimeMs === meta.mtimeMs) return cached.text;
	try {
		const stat = fs.statSync(path.join(ROOT, relative));
		if (stat.size > MAX_FILE_BYTES) return null;
		const text = fs.readFileSync(path.join(ROOT, relative), "utf8").replace(/^\uFEFF/, "");
		cache.set(relative, { mtimeMs: stat.mtimeMs, text });
		return text;
	} catch {
		return null;
	}
}

function normalizeRelative(value) {
	const raw = String(value || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
	if (!raw || raw.includes("\0") || raw.split("/").includes("..")) return "";
	if (!ALLOWED_EXT.has(path.extname(raw).toLowerCase())) return "";
	return raw;
}

export function isCodePathAllowed(value) {
	const relative = normalizeRelative(value);
	if (!relative) return false;
	const resolved = path.resolve(ROOT, relative);
	const root = path.resolve(ROOT);
	if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return false;
	refreshIndex();
	return files.has(relative);
}

export function searchCode(query, limit = MAX_RESULTS) {
	refreshIndex();
	const text = String(query || "").replace(/\s+/g, " ").trim().slice(0, 200);
	if (text.length < 2) return "Consulta demasiado corta.";
	const terms = [
		...new Set(
			text
				.toLowerCase()
				.split(/[^\p{L}\p{N}_-]+/u)
				.map((term) => term.trim())
				.filter((term) => term.length >= 2),
		),
	].slice(0, 8);
	if (!terms.length) return "No hay términos útiles en la consulta.";
	const matches = [];
	for (const relative of files.keys()) {
		const content = readCodeFile(relative);
		if (!content) continue;
		const lower = content.toLowerCase();
		const pathMatch = terms.some((term) => relative.toLowerCase().includes(term));
		if (!pathMatch && !terms.some((term) => lower.includes(term))) continue;
		const lines = content.split("\n");
		for (let index = 0; index < lines.length; index++) {
			const line = lines[index];
			const lowerLine = line.toLowerCase();
			const hits = terms.reduce((count, term) => count + (lowerLine.includes(term) ? 1 : 0), 0);
			if (!hits) continue;
			matches.push({
				relative,
				line: index + 1,
				text: line.trim().slice(0, 220),
				score: hits * 10 + (pathMatch ? 4 : 0) + Math.min(4, Math.floor(line.trim().length / 120)),
			});
			if (matches.length >= 400) break;
		}
		if (matches.length >= 400) break;
	}
	if (!matches.length) return `Sin coincidencias para "${text}".`;
	matches.sort(
		(a, b) =>
			b.score - a.score ||
			a.relative.localeCompare(b.relative, "es", { numeric: true }) ||
			a.line - b.line,
	);
	const top = matches.slice(0, Math.max(1, Math.min(MAX_RESULTS, Number(limit) || MAX_RESULTS)));
	return top
		.map((match) => `${match.relative}:${match.line}: ${match.text}`)
		.join("\n");
}

export function readCode(value, start = 1, end = 0) {
	const relative = normalizeRelative(value);
	if (!relative || !isCodePathAllowed(relative)) {
		return "Archivo no permitido. Solo se puede consultar código fuente no sensible.";
	}
	const content = readCodeFile(relative);
	if (!content) return "No se pudo leer el archivo.";
	const lines = content.split("\n");
	const first = Math.max(1, Math.min(lines.length, Number(start) || 1));
	let last = Number(end) > 0 ? Number(end) : first + 79;
	last = Math.max(first, Math.min(lines.length, last, first + MAX_READ_LINES - 1));
	let output = "";
	for (let index = first; index <= last; index++) {
		const line = `${index}: ${lines[index - 1]}`;
		if (output.length + line.length + 1 > MAX_READ_CHARS) {
			output += `\n… (corte de lectura en la línea ${index})`;
			break;
		}
		output += `${line}\n`;
	}
	return `Archivo: ${relative} (líneas ${first}-${last})\n${output.trimEnd()}`;
}

let mapCache = "";
function buildProjectMap() {
	refreshIndex();
	const sections = [];
	const rootModules = [...files.keys()].filter((file) => !file.includes("/") && file.endsWith(".js"));
	sections.push(`Módulos raíz (${rootModules.length}): ${rootModules.join(", ")}`);

	const app = readCodeFile("app.js") || "";
	const routes = [];
	const routeRegex = /app\.(get|post|put|patch|delete)\(\s*(?:\[([^\]]+)\]|(["'`])([^"'`]+)\3)/g;
	let match;
	while ((match = routeRegex.exec(app)) && routes.length < 260) {
		const method = match[1].toUpperCase();
		const list = match[2];
		if (list) {
			for (const item of list.matchAll(/["'`]([^"'`]+)["'`]/g)) {
				routes.push(`${method} ${item[1]}`);
			}
		} else if (match[4]) {
			routes.push(`${method} ${match[4]}`);
		}
	}
	sections.push(`Rutas principales (${routes.length}):\n${routes.join("\n")}`);

	const pages = readCodeFile("pages.js") || "";
	const pageFunctions = [...pages.matchAll(/export function ([A-Za-z0-9_]+)/g)]
		.map((item) => item[1])
		.slice(0, 140);
	sections.push(`Funciones de páginas: ${pageFunctions.join(", ")}`);

	const settings = readCodeFile("settings.js") || "";
	const defaults = settings.match(/export const DEFAULTS = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
	const settingKeys = defaults
		? [...defaults[1].matchAll(/^\t([A-Za-z0-9_]+):/gm)].map((item) => item[1])
		: [];
	sections.push(`Ajustes (${settingKeys.length}): ${settingKeys.join(", ")}`);

	sections.push(
		[
			"Mapa funcional:",
			"- Proxy: server.js + app.js + host-policy.js + wisp/Scramjet; páginas en pages.js.",
			"- Chat y soporte: chat.js, support-ai.js, support-ai-context.js, support-ai-knowledge.md, support-presets.json.",
			"- Localify: localify.js (servidor, colas, cuota, compresión, ffprobe/ffmpeg, extracción de portada), public/localify-server.js (UI de subida, reparación de metadatos), localify/index.html (reproductor, parser ID3/FLAC, worker), public/island/localify-player.js y localify-global.js (isla).",
			"- Metadatos de música: MP3 por ID3; FLAC por Vorbis Comment y bloque PICTURE; el servidor también prueba ffprobe/ffmpeg sobre el original. Las canciones ya subidas se reparan al cargar la biblioteca local.",
			"- Almacenamiento del navegador: Localify usa IndexedDB para la copia local y tiene un botón para liberar espacio; no hay que confundirlo con los datos del servidor.",
			"- Isla y notificaciones: public/island/boot.js, vanilla.js, now-playing.js, public/chat-notify.js.",
			"- Agenda: agenda.js + pages.js; ajustes en settings.js.",
			"- Datos persistentes: data/ (no accesible para la IA).",
			"- El servidor comprime con ffmpeg; la biblioteca local del navegador se guarda en IndexedDB y no es accesible desde el servidor.",
		].join("\n"),
	);
	return sections.join("\n\n").slice(0, 11000);
}

export function projectMap() {
	if (!mapCache) mapCache = buildProjectMap();
	return mapCache;
}

export function codeAccessAllowed(setting, isStaff = false) {
	if (setting === "off") return false;
	if (setting === "staff") return Boolean(isStaff);
	return setting === "all" || !setting;
}

export function runtimeInfo({ user = null } = {}) {
	const settings = getSettings();
	let commit = "";
	try {
		commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd: ROOT,
			timeout: 2000,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {}
	let library = null;
	try {
		library = user?.username ? userSummary(user) : null;
	} catch {}
	let queues = { active: 0, queued: 0 };
	try {
		queues = queueStatus();
	} catch {}
	const flags = {
		supportAiEnabled: !!settings.supportAiEnabled,
		supportAiModel: settings.supportAiModel || "",
		supportAiCodeAccess: settings.supportAiCodeAccess || "all",
		chatEnabled: settings.chatEnabled !== false,
		pushEnabled: settings.pushEnabled !== false,
		featureAgenda: settings.featureAgenda !== false,
		featureGames: settings.featureGames !== false,
		featureBookmarks: settings.featureBookmarks !== false,
		featureHistory: settings.featureHistory !== false,
		featureVault: settings.featureVault !== false,
		featureInvites: settings.featureInvites !== false,
		featureReports: settings.featureReports !== false,
		blockAds: settings.blockAds !== false,
		maintenanceMode: !!settings.maintenanceMode,
		quarantineMode: !!settings.quarantineMode,
		accessMode: settings.accessMode || "",
		language: settings.language || "",
		timezone: settings.timezone || "",
	};
	return JSON.stringify(
		{
			version: commit || "desconocida",
			node: process.version,
			uptimeSeconds: Math.round(process.uptime()),
			flags,
			localify: {
				user: library,
				activeCompressions: queues.active,
				queuedCompressions: queues.queued,
			},
		},
		null,
		2,
	).slice(0, 6000);
}

export function toolNames() {
	return ["code_search", "code_read", "project_map", "runtime_info"];
}
