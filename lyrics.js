import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "chat-lyrics.json");
const VERSION = 1;
const MAX_ENTRIES = 2000;
const POSITIVE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 6 * 60 * 60 * 1000;
const USER_AGENT =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

let entries = {};
let dirty = false;
let saveTimer = null;

function load() {
	try {
		const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
		if (raw && raw.entries && typeof raw.entries === "object") entries = raw.entries;
	} catch {}
}

function saveNow() {
	if (saveTimer) {
		clearTimeout(saveTimer);
		saveTimer = null;
	}
	dirty = false;
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = `${FILE}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, entries }, null, 2), {
			mode: 0o600,
		});
		fs.renameSync(tmp, FILE);
	} catch (err) {
		console.error("[lyrics] no se pudo guardar:", err.message);
	}
}

function scheduleSave() {
	dirty = true;
	if (saveTimer) return;
	saveTimer = setTimeout(saveNow, 1500);
	saveTimer.unref?.();
}

function prune() {
	const list = Object.entries(entries);
	if (list.length <= MAX_ENTRIES) return;
	list.sort((a, b) => Number(b[1].fetchedAt || 0) - Number(a[1].fetchedAt || 0));
	for (const [key] of list.slice(MAX_ENTRIES)) delete entries[key];
}

export function flushLyrics() {
	if (dirty || saveTimer) saveNow();
}

export function normalizeLyricsText(value) {
	return String(value || "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/\([^)]*\)/g, " ")
		.replace(/\[[^\]]*\]/g, " ")
		.replace(/&/g, " and ")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

function tokens(value) {
	return normalizeLyricsText(value)
		.split(/\s+/)
		.filter((word) => word.length > 1);
}

function similarity(a, b) {
	const x = normalizeLyricsText(a);
	const y = normalizeLyricsText(b);
	if (!x || !y) return 0;
	if (x === y) return 1;
	if (x.includes(y) || y.includes(x)) return 0.9;
	const A = new Set(tokens(a));
	const B = new Set(tokens(b));
	if (!A.size || !B.size) return 0;
	return (2 * [...A].filter((word) => B.has(word)).length) / (A.size + B.size);
}

export function songKey({ title = "", artist = "", album = "", duration = 0 } = {}) {
	const base = [
		normalizeLyricsText(title),
		normalizeLyricsText(artist),
		normalizeLyricsText(album),
		Math.round(Number(duration) || 0),
	].join("|");
	return crypto.createHash("sha256").update(base).digest("hex").slice(0, 40);
}

function parseOffset(text) {
	const match = String(text || "").match(/\[offset:([+-]?\d+)\]/i);
	return match ? Number(match[1]) / 1000 : 0;
}

export function parseLrc(text) {
	const source = String(text || "");
	const offset = parseOffset(source);
	const lines = [];
	for (const raw of source.split(/\r?\n/)) {
		const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
		if (!stamps.length) continue;
		const content = raw
			.replace(/<[^>]+>/g, "")
			.replace(/\[[^\]]+\]/g, "")
			.trim();
		if (!content) continue;
		for (const stamp of stamps) {
			const minutes = Number(stamp[1]);
			const seconds = Number(stamp[2]);
			const fraction = stamp[3]
				? Number(String(stamp[3]).padEnd(3, "0").slice(0, 3)) / 1000
				: 0;
			const t = minutes * 60 + seconds + fraction + offset;
			if (Number.isFinite(t) && t >= 0) lines.push({ t, text: content });
		}
	}
	lines.sort((a, b) => a.t - b.t);
	return lines;
}

function parseTimestamp(value) {
	const raw = String(value || "").trim();
	if (!raw) return 0;
	if (/^\d+(?:\.\d+)?s$/i.test(raw)) return Number(raw.slice(0, -1));
	const parts = raw.split(":").map(Number);
	if (parts.some((part) => !Number.isFinite(part))) return 0;
	if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
	if (parts.length === 2) return parts[0] * 60 + parts[1];
	return Number(raw) || 0;
}

function decodeEntities(value) {
	return String(value || "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function parseTtml(text) {
	const lines = [];
	const regex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
	for (const match of String(text || "").matchAll(regex)) {
		const attrs = match[1] || "";
		const begin = /(?:^|\s)begin\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] || "";
		const t = parseTimestamp(begin);
		const content = decodeEntities(match[2].replace(/<[^>]+>/g, " "))
			.replace(/\s+/g, " ")
			.trim();
		if (content && Number.isFinite(t) && t >= 0) lines.push({ t, text: content });
	}
	lines.sort((a, b) => a.t - b.t);
	return lines;
}

export function parseSyncedLyrics(value) {
	const text = String(value || "").trim();
	if (!text) return [];
	if (/<p\b[^>]*\bbegin\s*=/i.test(text)) return parseTtml(text);
	return parseLrc(text);
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

async function readBodyWithLimit(response, maxBytes = MAX_BODY_BYTES) {
	const declared = Number(response.headers?.get?.("content-length") || 0);
	if (declared > maxBytes) throw new Error("respuesta demasiado grande");
	if (!response.body) throw new Error("sin cuerpo");
	const chunks = [];
	let total = 0;
	for await (const chunk of response.body) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		total += buf.length;
		if (total > maxBytes) throw new Error("respuesta demasiado grande");
		chunks.push(buf);
	}
	return Buffer.concat(chunks).toString("utf8");
}

async function fetchJson(url, timeout = 4000) {
	const response = await fetch(url, {
		headers: { Accept: "application/json", "User-Agent": USER_AGENT },
		signal: AbortSignal.timeout(timeout),
	});
	if (!response.ok) return null;
	const text = await readBodyWithLimit(response);
	return text ? JSON.parse(text) : null;
}

async function fetchText(url, accept, timeout = 4000) {
	const response = await fetch(url, {
		headers: { Accept: accept, "User-Agent": USER_AGENT },
		signal: AbortSignal.timeout(timeout),
	});
	if (!response.ok) return null;
	return readBodyWithLimit(response);
}

function fromLrclibRecord(record) {
	if (!record || record.instrumental) return null;
	const synced = record.syncedLyrics ? parseLrc(record.syncedLyrics) : [];
	const plain = String(record.plainLyrics || "").trim();
	if (!synced.length && !plain) return null;
	return {
		synced,
		plain,
		source: "LRCLIB",
		url: record.id ? `https://lrclib.net/lyrics/${record.id}` : "https://lrclib.net",
	};
}

async function fromLrcRed(song, deadline) {
	const query = [song.title, song.artist].filter(Boolean).join(" ").trim();
	if (!query) return null;
	const data = await fetchJson(`https://lrc.red/search.json?${new URLSearchParams({ q: query })}`, Math.max(400, deadline - Date.now()));
	const hits = Array.isArray(data?.hits) ? data.hits : [];
	const ranked = hits
		.map((hit) => {
			const titleScore = similarity(song.title, hit.title);
			const artistScore = song.artist ? similarity(song.artist, hit.artist) : 0.5;
			const hitDuration = Number(hit.duration) || 0;
			const durationDiff =
				song.duration && hitDuration ? Math.abs(song.duration - hitDuration) : 9999;
			const score =
				titleScore * 0.72 +
				artistScore * 0.23 +
				(durationDiff <= 5 ? 0.05 : durationDiff <= 15 ? 0.02 : 0);
			return { hit, titleScore, artistScore, durationDiff, score };
		})
		.filter(
			(entry) =>
				entry.titleScore >= 0.55 &&
				(!song.artist ||
					entry.artistScore >= 0.18 ||
					(entry.titleScore >= 0.92 &&
						(!song.duration || !entry.durationDiff || entry.durationDiff <= 12))),
		)
		.sort((a, b) => b.score - a.score)
		.slice(0, 3);

	for (const { hit } of ranked) {
		if (Date.now() >= deadline) break;
		const isrc = String(hit.isrc || "").trim();
		if (!/^[A-Z0-9]{10,20}$/i.test(isrc)) continue;
		const page = `https://lrc.red/s/${encodeURIComponent(isrc)}`;
		for (const ext of ["lrc", "ttml"]) {
			try {
				const body = await fetchText(
					`${page}.${ext}`,
					ext === "ttml"
						? "application/ttml+xml, application/xml, text/xml"
						: "text/plain",
					Math.max(400, deadline - Date.now()),
				);
				if (!body) continue;
				const synced = ext === "lrc" ? parseLrc(body) : parseTtml(body);
				if (synced.length) return { synced, plain: "", source: "lrc.red", url: page };
			} catch {}
		}
	}
	return null;
}

async function fromLrclib(song, deadline) {
	if (!song.title) return null;
	const attempts = [];
	if (song.artist) {
		const base = { track_name: song.title, artist_name: song.artist };
		if (song.album) attempts.push({ ...base, album_name: song.album });
		if (song.duration) attempts.push({ ...base, duration: String(Math.round(song.duration)) });
		attempts.push(base);
	}
	let plainFallback = null;
	for (const params of attempts) {
		if (Date.now() >= deadline) break;
		try {
			const record = await fetchJson(
				`https://lrclib.net/api/get?${new URLSearchParams(params)}`,
				Math.max(400, deadline - Date.now()),
			);
			const result = fromLrclibRecord(record);
			if (result?.synced?.length) return result;
			if (result && !plainFallback) plainFallback = result;
		} catch {}
	}

	const searchParams = new URLSearchParams();
	if (song.title) searchParams.set("track_name", song.title);
	if (song.artist) searchParams.set("artist_name", song.artist);
	if (![...searchParams.keys()].length) searchParams.set("q", song.title);
	try {
		if (Date.now() >= deadline) return plainFallback;
		const records = await fetchJson(
			`https://lrclib.net/api/search?${searchParams}`,
			Math.max(400, deadline - Date.now()),
		);
		if (Array.isArray(records)) {
			const ranked = records
				.filter((record) => !record.instrumental && (record.syncedLyrics || record.plainLyrics))
				.map((record) => {
					const titleScore = similarity(song.title, record.trackName);
					const artistScore = song.artist ? similarity(song.artist, record.artistName) : 0.5;
					const hitDuration = Number(record.duration) || 0;
					const durationDiff =
						song.duration && hitDuration ? Math.abs(song.duration - hitDuration) : 9999;
					return {
						record,
						score:
							titleScore * 0.72 +
							artistScore * 0.23 +
							(durationDiff <= 5 ? 0.05 : durationDiff <= 15 ? 0.02 : 0),
						durationDiff,
					};
				})
				.filter(
					(entry) =>
						entry.score >= 0.55 &&
						(!song.duration || !entry.durationDiff || entry.durationDiff <= 20),
				)
				.sort((a, b) => b.score - a.score);
			const synced = ranked.find((entry) => entry.record.syncedLyrics);
			if (synced) {
				const result = fromLrclibRecord(synced.record);
				if (result?.synced?.length) return result;
			}
			const plain = ranked.find((entry) => entry.record.plainLyrics);
			if (plain && !plainFallback) plainFallback = fromLrclibRecord(plain.record);
		}
	} catch {}
	return plainFallback;
}

async function fromLyricsOvh(song, deadline) {
	if (!song.title || !song.artist) return null;
	try {
		const data = await fetchJson(
			`https://api.lyrics.ovh/v1/${encodeURIComponent(song.artist)}/${encodeURIComponent(song.title)}`,
			Math.max(400, deadline - Date.now()),
		);
		const plain = String(data?.lyrics || "").trim();
		if (!plain) return null;
		return { synced: [], plain, source: "lyrics.ovh", url: "https://lyrics.ovh" };
	} catch {
		return null;
	}
}

export function getCachedLyrics(key) {
	const entry = entries[String(key || "")];
	if (!entry) return null;
	const age = Date.now() - Number(entry.fetchedAt || 0);
	if (age > (entry.none ? NEGATIVE_TTL_MS : POSITIVE_TTL_MS)) {
		delete entries[String(key || "")];
		scheduleSave();
		return null;
	}
	return entry;
}

function putLyrics(key, data) {
	entries[key] = { ...data, key, fetchedAt: Date.now() };
	prune();
	scheduleSave();
}

export async function lookupLyrics(song, { timeout = 7000, force = false } = {}) {
	const deadline = Date.now() + Math.max(1000, Number(timeout) || 7000);
	const title = String(song.title || "").slice(0, 200);
	const artist = String(song.artist || "").slice(0, 200);
	const album = String(song.album || "").slice(0, 200);
	const duration = Math.round(Number(song.duration) || 0);
	const key = song.key || songKey({ title, artist, album, duration });
	if (!force) {
		const cached = getCachedLyrics(key);
		if (cached) return cached;
	}

	const embedded = song.embedded || {};
	const base = { title, artist, album, duration, key };
	const embeddedPlain = String(embedded.plain || "").trim();
	const embeddedSynced = Array.isArray(embedded.synced) ? embedded.synced : [];

	if (embeddedSynced.length) {
		const result = {
			...base,
			synced: embeddedSynced,
			plain: "",
			source: "Letras incrustadas",
			url: "",
		};
		putLyrics(key, result);
		return result;
	}

	try {
		const lrcRed = await fromLrcRed({ title, artist, album, duration }, deadline);
		if (lrcRed?.synced?.length) {
			const result = { ...base, ...lrcRed };
			putLyrics(key, result);
			return result;
		}
	} catch {}

	let plainFallback = null;
	try {
		const lrclib = await fromLrclib({ title, artist, album, duration }, deadline);
		if (lrclib?.synced?.length) {
			const result = { ...base, ...lrclib };
			putLyrics(key, result);
			return result;
		}
		if (lrclib?.plain) plainFallback = lrclib;
	} catch {}

	if (!plainFallback) {
		try {
			const ovh = await fromLyricsOvh({ title, artist }, deadline);
			if (ovh?.plain) plainFallback = ovh;
		} catch {}
	}

	if (!plainFallback && embeddedPlain) {
		plainFallback = {
			synced: [],
			plain: embeddedPlain,
			source: "Letras incrustadas",
			url: "",
		};
	}

	if (plainFallback) {
		const result = { ...base, ...plainFallback };
		putLyrics(key, result);
		return result;
	}

	const none = { ...base, none: true };
	putLyrics(key, none);
	return none;
}

load();
