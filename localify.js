import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

import { getUser } from "./auth.js";
import { areFriends, getFriendState } from "./friends.js";
import { listGroups, getGroup } from "./groups.js";
import { getSettings } from "./settings.js";
import { hasCapability } from "./permissions.js";

const execFileAsync = promisify(execFile);
const DATA_DIR = process.env.LOCALIFY_DATA_DIR || "/srv/webproxy-data/localify";
const TRACKS_FILE = path.join(DATA_DIR, "tracks.json");
const INCOMING_DIR = path.join(DATA_DIR, "incoming");
const AUDIO_DIR = path.join(DATA_DIR, "audio");
const COVERS_DIR = path.join(DATA_DIR, "covers");
const LIMIT_BYTES =
	Number(process.env.LOCALIFY_QUOTA_BYTES) > 0
		? Number(process.env.LOCALIFY_QUOTA_BYTES)
		: 5 * 1024 * 1024 * 1024;
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const MAX_WORKERS = 2;
const BITRATE_KBPS = 96;
const CLEANUP_MS = 24 * 60 * 60 * 1000;

let tracks = {};
let queue = [];
let active = 0;
let saveTimer = null;
let dirty = false;
let cleanupTimer = null;

function ensureDirs() {
	for (const dir of [DATA_DIR, INCOMING_DIR, AUDIO_DIR, COVERS_DIR]) {
		fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	}
}

function saveNow() {
	if (!dirty) return;
	try {
		ensureDirs();
		const tmp = `${TRACKS_FILE}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify({ tracks }, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, TRACKS_FILE);
		dirty = false;
	} catch (error) {
		console.error("No se pudo guardar localify tracks.json:", error.message);
	}
}

function scheduleSave() {
	dirty = true;
	if (saveTimer) return;
	saveTimer = setTimeout(() => {
		saveTimer = null;
		saveNow();
	}, 800);
	saveTimer.unref?.();
}

function clean(value, max = 300) {
	return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanMultiline(value, max = 20000) {
	return String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

function listOf(value, max = 100) {
	let raw = value;
	if (typeof raw === "string") {
		try {
			raw = JSON.parse(raw);
		} catch {
			raw = raw ? raw.split(/[\n,]+/) : [];
		}
	}
	if (!Array.isArray(raw)) return [];
	const out = [];
	for (const item of raw) {
		const text = clean(item, 64);
		if (text && !out.includes(text)) out.push(text);
		if (out.length >= max) break;
	}
	return out;
}

function parseSynced(value) {
	let raw = value;
	if (typeof raw === "string") {
		try {
			raw = JSON.parse(raw);
		} catch {
			raw = [];
		}
	}
	if (!Array.isArray(raw)) return [];
	return raw
		.slice(0, 5000)
		.map((item) => ({
			t: Math.max(0, Number(item?.t ?? item?.time) || 0),
			txt: clean(item?.txt ?? item?.text ?? item?.line, 500),
		}))
		.filter((item) => item.txt);
}

function fingerprintOf({ title, artist, album, duration }) {
	const norm = (value) => clean(value, 200).toLowerCase();
	const seconds = Math.max(0, Math.round(Number(duration) || 0));
	return `${norm(title)}|${norm(artist)}|${norm(album)}|${seconds}`;
}

function estimateSize(duration) {
	const seconds = Math.max(0, Number(duration) || 0);
	return Math.ceil((seconds * BITRATE_KBPS * 1024) / 8 * 1.06);
}

function ownTracks(username) {
	const lower = String(username || "").toLowerCase();
	return Object.values(tracks).filter(
		(track) => String(track.owner || "").toLowerCase() === lower,
	);
}

function usedBytes(username) {
	return ownTracks(username).reduce((total, track) => {
		return total + Math.max(0, Number(track.size || track.estimatedSize || 0));
	}, 0);
}

function isBadArtist(value) {
	const text = String(value || "").trim();
	return !text || /^\d+$/.test(text) || /^artista desconocido$/i.test(text);
}

function tagMap(tags) {
	const out = {};
	for (const [key, value] of Object.entries(tags || {})) {
		out[String(key).toLowerCase()] = String(value || "");
	}
	return out;
}

async function probeMetadata(input) {
	try {
		const probe = await execFileAsync(
			"ffprobe",
			["-v", "error", "-show_entries", "format=duration:format_tags", "-of", "json", input],
			{ timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
		);
		const data = JSON.parse(probe.stdout || "{}");
		const tags = tagMap(data.format?.tags);
		const duration = Number(data.format?.duration);
		return {
			duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
			title: clean(tags.title, 200),
			artist: clean(tags.artist || tags.album_artist || tags.albumartist, 200),
			album: clean(tags.album, 200),
			lyrics: cleanMultiline(tags.lyrics || tags.unsyncedlyrics, 20000),
		};
	} catch {
		return null;
	}
}

async function extractCover(input, id) {
	const output = path.join(COVERS_DIR, `${id}.jpg`);
	try {
		await execFileAsync(
			"nice",
			[
				"-n", "10",
				"ffmpeg", "-y", "-i", input,
				"-an", "-map", "0:v:0", "-frames:v", "1",
				"-vf", "scale=512:512:force_original_aspect_ratio=decrease",
				"-c:v", "mjpeg", "-q:v", "4",
				output,
			],
			{ timeout: 30000, maxBuffer: 2 * 1024 * 1024 },
		);
		const stat = fs.statSync(output);
		if (stat.size > 0 && stat.size <= 4 * 1024 * 1024) return `${id}.jpg`;
	} catch {}
	try { fs.rmSync(output, { force: true }); } catch {}
	return "";
}

function isCreator(user) {
	return String(user?.role || "").toLowerCase() === "creator";
}

function isAdminLike(user) {
	const role = String(user?.role || "").toLowerCase();
	return role === "admin" || role === "creator";
}

function probeDuration(filePath) {
	try {
		const out = execFileSync(
			"ffprobe",
			["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", filePath],
			{ timeout: 8000, encoding: "utf8", maxBuffer: 1024 * 1024 },
		);
		const value = Number(String(out || "").trim());
		return Number.isFinite(value) && value > 0 ? value : 0;
	} catch {
		return 0;
	}
}

function canAccessTrack(track, user) {
	if (!track || !user) return false;
	const username = String(user.username || "").toLowerCase();
	const owner = String(track.owner || "").toLowerCase();
	if (owner === username) return true;
	const shared =
		!!track.global ||
		(Array.isArray(track.sharedWithUsers) &&
			track.sharedWithUsers.some((n) => String(n).toLowerCase() === username) &&
			areFriends(track.owner, username)) ||
		(Array.isArray(track.sharedWithGroups) &&
			!!getUser(user.username)?.group &&
			track.sharedWithGroups.includes(getUser(user.username).group));
	if (isCreator(user)) return shared;
	if (track.status !== "ready") return false;
	return shared;
}

function isShared(track) {
	return (
		!!track?.public ||
		!!track?.global ||
		(Array.isArray(track?.sharedWithUsers) && track.sharedWithUsers.length > 0) ||
		(Array.isArray(track?.sharedWithGroups) && track.sharedWithGroups.length > 0)
	);
}

function orderPath(track) {
	const explicit = String(track?.path || "").trim();
	if (explicit) return explicit;
	const source = String(track?.sourceKey || "").split("|")[0].trim();
	return source || track?.title || "";
}

// Para ordenar se usa solo el nombre del archivo: así las canciones subidas
// desde una carpeta ("Playlist/388 - Tema.mp3") y las subidas sueltas
// ("436 - Tema.mp3") siguen el mismo orden por su nombre real.
function orderBasename(track) {
	const raw = orderPath(track).replace(/\\/g, "/");
	const parts = raw.split("/").filter(Boolean);
	return parts.length ? parts[parts.length - 1] : raw;
}

function sanitized(track, user, { withLyrics = false } = {}) {
	const username = String(user?.username || "").toLowerCase();
	const mine = String(track.owner || "").toLowerCase() === username;
	const shared = isShared(track);
	return {
		id: track.id,
		owner: track.owner,
		mine,
		shared,
		global: !!track.global,
		sharedWithUsers: mine ? [...(track.sharedWithUsers || [])] : [],
		sharedWithGroups: mine ? [...(track.sharedWithGroups || [])] : [],
		title: track.title || "",
		artist: track.artist || "",
		album: track.album || "",
		folder: track.folder || "",
		path: orderPath(track),
		duration: Number(track.duration) || 0,
		size: Number(track.size) || 0,
		estimatedSize: Number(track.estimatedSize) || 0,
		status: track.status || "ready",
		error: track.error || "",
		fingerprint: track.fingerprint || "",
		sourceKey: mine ? track.sourceKey || "" : "",
		public: !!track.public,
		publicUrl:
			mine && track.public && track.publicToken
				? `/localify/track/${track.id}?k=${encodeURIComponent(track.publicToken)}`
				: "",
		cover: track.coverFile ? `/api/localify/tracks/${track.id}/cover` : "",
		hasLyrics: Boolean(
			String(track.lyricsPlain || "").trim() ||
				(Array.isArray(track.lyricsSynced) && track.lyricsSynced.length),
		),
		...(withLyrics
			? {
					lyricsPlain: track.lyricsPlain || "",
					lyricsSynced: Array.isArray(track.lyricsSynced) ? track.lyricsSynced : [],
				}
			: {}),
		stream: `/api/localify/tracks/${track.id}/stream`,
		createdAt: track.createdAt || "",
		updatedAt: track.updatedAt || "",
		moderation:
			(isCreator(user) && !mine && shared) ||
			(isAdminLike(user) && !mine && !!track.public),
	};
}

export function listTracks(user) {
	const username = String(user?.username || "").toLowerCase();
	const current = getUser(user?.username);
	const group = current?.group || "";
	const out = [];
	for (const track of Object.values(tracks)) {
		const owner = String(track.owner || "").toLowerCase();
		const mine = owner === username;
		const shared =
			!!track.global ||
			(Array.isArray(track.sharedWithUsers) &&
				track.sharedWithUsers.some((name) => String(name).toLowerCase() === username) &&
				areFriends(track.owner, username)) ||
			(Array.isArray(track.sharedWithGroups) && group && track.sharedWithGroups.includes(group));
		const moderation =
			(isCreator(user) && !mine && isShared(track)) ||
			(isAdminLike(user) && !mine && !!track.public);
		if (!mine && !shared && !moderation) continue;
		if (!mine && track.status !== "ready" && !moderation) continue;
		out.push(sanitized(track, user));
	}
	const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
	return out.sort(
		(a, b) =>
			collator.compare(orderBasename(a), orderBasename(b)) ||
			collator.compare(a.title || "", b.title || "") ||
			String(a.id).localeCompare(String(b.id)),
	);
}

export function getPublicTrack(id, token) {
	const settings = getSettings();
	if (settings.localifyPublicLinks === false) return null;
	const track = tracks[String(id || "")];
	if (!track || !track.public || track.status !== "ready") return null;
	if (!getUser(track.owner)) return null;
	const expected = String(track.publicToken || "");
	const provided = String(token || "");
	if (!expected || expected.length !== provided.length) return null;
	try {
		if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided))) return null;
	} catch {
		return null;
	}
	return track;
}

export function publicTrack(track, user) {
	return track ? sanitized(track, user, { withLyrics: true }) : null;
}

export function trackLyrics(id, user) {
	const track = getTrack(id, user);
	if (!track) return { error: "notfound" };
	return {
		plain: track.lyricsPlain || "",
		synced: Array.isArray(track.lyricsSynced) ? track.lyricsSynced : [],
	};
}

export function getTrack(id, user) {
	const track = tracks[String(id || "")];
	if (!track || !canAccessTrack(track, user)) return null;
	return track;
}

export function userSummary(user) {
	const list = ownTracks(user?.username);
	const space = quota(user);
	return {
		tracks: list.length,
		used: space.used,
		limit: space.limit,
		exempt: space.exempt,
	};
}

export function queueStatus() {
	return { active, queued: queue.length };
}

export function quota(user) {
	const exempt = hasCapability(user, "localify.quota.exempt");
	const used = exempt ? 0 : usedBytes(user?.username);
	return {
		used,
		limit: LIMIT_BYTES,
		exempt,
		remaining: exempt ? Infinity : Math.max(0, LIMIT_BYTES - used),
		maxFileBytes: MAX_FILE_BYTES,
	};
}

export function shareOptions(user) {
	const username = user?.username;
	const friendState = getFriendState(username);
	const friends = friendState.friends
		.map((name) => getUser(name))
		.filter(Boolean)
		.map((entry) => ({ username: entry.username, icon: entry.icon || null }));
	const groups = listGroups().map((group) => ({
		id: group.id,
		name: group.name,
		members: Array.isArray(group.members) ? group.members.length : 0,
	}));
	return { friends, groups };
}

function parseCover(value) {
	const raw = String(value || "").trim();
	if (!raw) return null;
	const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
	if (!match) return null;
	const mime = match[1].toLowerCase();
	const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
	if (!buffer.length || buffer.length > 3 * 1024 * 1024) return null;
	const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
	return { ext, mime, buffer };
}

export function createTrack(user, input = {}, file = {}) {
	ensureDirs();
	if (!file.path) return { error: "file" };
	const username = user?.username;
	if (!username) return { error: "auth" };
	const originalExt = path.extname(String(file.originalname || "")).toLowerCase();
	const audioExt = /^\.(mp3|flac|wav|ogg|oga|opus|m4a|aac|wma|aif|aiff|ape|alac|webm|mp4)$/i;
	if (!String(file.mimetype || "").startsWith("audio/") && !audioExt.test(originalExt)) {
		try { fs.rmSync(file.path, { force: true }); } catch {}
		return { error: "type" };
	}
	if (Number(file.size) > MAX_FILE_BYTES) {
		try { fs.rmSync(file.path, { force: true }); } catch {}
		return { error: "size" };
	}
	const sourceKey = clean(input.sourceKey, 400);
	const fingerprint = clean(input.fingerprint, 400);
	if (sourceKey || fingerprint) {
		const owner = String(username).toLowerCase();
		const existing = Object.values(tracks).find((track) => {
			if (String(track.owner || "").toLowerCase() !== owner) return false;
			if (track.status === "failed") return false;
			return (
				(sourceKey && track.sourceKey === sourceKey) ||
				(fingerprint && track.fingerprint === fingerprint)
			);
		});
		if (existing) {
			const path = clean(input.path, 500);
			const folder = clean(input.folder, 160);
			if (path && (!existing.path || !existing.folder)) {
				existing.path = path;
				if (folder) existing.folder = folder;
				existing.updatedAt = new Date().toISOString();
				dirty = true;
				scheduleSave();
			}
			try { fs.rmSync(file.path, { force: true }); } catch {}
			return { duplicate: true, track: { ...existing } };
		}
	}
	// La duración del cliente no se usa para la cuota: se mide en servidor.
	const duration = probeDuration(file.path);
	if (!hasCapability(user, "localify.quota.exempt")) {
		const estimate = estimateSize(duration) || Math.min(2 * 1024 * 1024, Number(file.size) || 0);
		if (usedBytes(username) + estimate > LIMIT_BYTES) {
			try { fs.rmSync(file.path, { force: true }); } catch {}
			return { error: "quota" };
		}
	}
	const id = crypto.randomBytes(12).toString("hex");
	const ext = path.extname(String(file.originalname || "")).replace(/[^a-z0-9.]/gi, "").slice(0, 10) || ".bin";
	const incomingFile = `${id}${ext}`;
	const incomingPath = path.join(INCOMING_DIR, incomingFile);
	try {
		fs.renameSync(file.path, incomingPath);
	} catch (error) {
		try { fs.copyFileSync(file.path, incomingPath); fs.rmSync(file.path, { force: true }); }
		catch { return { error: "store" }; }
	}
	const cover = parseCover(input.cover);
	let coverFile = "";
	if (cover) {
		try {
			coverFile = `${id}.${cover.ext}`;
			fs.writeFileSync(path.join(COVERS_DIR, coverFile), cover.buffer, { mode: 0o600 });
		} catch {
			coverFile = "";
		}
	}
	const title = clean(input.title, 200) || clean(input.originalName, 200) || "Canción sin título";
	const artist = clean(input.artist, 200) || "Artista desconocido";
	const album = clean(input.album, 200);
	const now = new Date().toISOString();
	const track = {
		id,
		owner: username,
		title,
		artist,
		album,
		originalName: clean(input.originalName, 300),
		folder: clean(input.folder, 160),
		path: clean(input.path, 500),
		duration,
		fingerprint: fingerprint || fingerprintOf({ title, artist, album, duration }),
		sourceKey,
		estimatedSize: estimateSize(duration),
		size: 0,
		mime: clean(file.mimetype, 80) || "application/octet-stream",
		ext,
		incomingFile,
		audioFile: `${id}.m4a`,
		coverFile,
		lyricsPlain: cleanMultiline(input.lyricsPlain, 20000),
		lyricsSynced: parseSynced(input.lyricsSynced),
		visibility: "private",
		sharedWithUsers: [],
		sharedWithGroups: [],
		global: false,
		public: false,
		publicToken: "",
		publicSince: "",
		status: "queued",
		error: "",
		createdAt: now,
		updatedAt: now,
	};
	tracks[id] = track;
	dirty = true;
	scheduleSave();
	enqueue(id);
	return { track: { ...track } };
}

export function updateTrack(id, user, patch = {}) {
	const track = tracks[String(id || "")];
	if (!track) return { error: "notfound" };
	const mine = String(track.owner || "").toLowerCase() === String(user?.username || "").toLowerCase();
	const wantsDisablePublic = patch.public === false || patch.public === "0" || patch.public === "false";
	if (!mine) {
		if (hasCapability(user, "localify.moderate") && wantsDisablePublic) {
			track.public = false;
			track.publicToken = "";
			track.publicSince = "";
			track.adminBlockedPublic = true;
			track.updatedAt = new Date().toISOString();
			dirty = true;
			scheduleSave();
			return { track: { ...track } };
		}
		return { error: "forbidden" };
	}
	const settings = getSettings();
	if (patch.public !== undefined && !wantsDisablePublic && settings.localifyPublicLinks === false) {
		return { error: "public-disabled" };
	}
	// Un bloqueo público puesto por un admin no lo levanta el dueño.
	if (
		track.adminBlockedPublic &&
		!isCreator(user) &&
		((patch.public !== undefined && !wantsDisablePublic) ||
			patch.regeneratePublic === true ||
			patch.regeneratePublic === "1")
	) {
		return { error: "public-blocked" };
	}
	if (track.adminBlockedPublic && isCreator(user) && patch.public !== undefined && !wantsDisablePublic) {
		track.adminBlockedPublic = false;
	}
	const users = listOf(patch.sharedWithUsers, 100).filter(
		(name) => name.toLowerCase() !== String(user.username).toLowerCase() && areFriends(user.username, name),
	);
	const groups = listOf(patch.sharedWithGroups, 50).filter((id) => !!getGroup(id));
	const global = patch.global === true || patch.global === "1" || patch.global === "on";
	track.sharedWithUsers = users;
	track.sharedWithGroups = groups;
	track.global = global;
	if (patch.public !== undefined) {
		if (wantsDisablePublic) {
			track.public = false;
			track.publicToken = "";
			track.publicSince = "";
		} else {
			track.public = true;
			track.publicToken = track.publicToken || crypto.randomBytes(24).toString("base64url");
			track.publicSince = track.publicSince || new Date().toISOString();
		}
	}
	if (patch.regeneratePublic === true || patch.regeneratePublic === "1") {
		if (!track.public) return { error: "not-public" };
		if (settings.localifyPublicLinks === false) return { error: "public-disabled" };
		track.publicToken = crypto.randomBytes(24).toString("base64url");
		track.publicSince = new Date().toISOString();
	}
	track.visibility = global || users.length || groups.length || track.public ? "shared" : "private";
	track.updatedAt = new Date().toISOString();
	dirty = true;
	scheduleSave();
	return { track: { ...track } };
}

export function updateTrackMetadata(id, user, patch = {}) {
	const track = tracks[String(id || "")];
	if (!track) return { error: "notfound" };
	if (String(track.owner || "").toLowerCase() !== String(user?.username || "").toLowerCase()) {
		return { error: "forbidden" };
	}
	let changed = false;
	const title = clean(patch.title, 200);
	if (!track.title && title) {
		track.title = title;
		changed = true;
	}
	const artist = clean(patch.artist, 200);
	if (isBadArtist(track.artist) && artist) {
		track.artist = artist;
		changed = true;
	}
	const album = clean(patch.album, 200);
	if (!track.album && album) {
		track.album = album;
		changed = true;
	}
	if (!String(track.lyricsPlain || "").trim()) {
		const plain = cleanMultiline(patch.lyricsPlain, 20000);
		if (plain) {
			track.lyricsPlain = plain;
			changed = true;
		}
	}
	if (!Array.isArray(track.lyricsSynced) || !track.lyricsSynced.length) {
		const synced = parseSynced(patch.lyricsSynced);
		if (synced.length) {
			track.lyricsSynced = synced;
			changed = true;
		}
	}
	if (!track.coverFile) {
		const cover = parseCover(patch.cover);
		if (cover) {
			try {
				const name = `${track.id}.${cover.ext}`;
				fs.writeFileSync(path.join(COVERS_DIR, name), cover.buffer, { mode: 0o600 });
				track.coverFile = name;
				changed = true;
			} catch {}
		}
	}
	if (changed) {
		track.updatedAt = new Date().toISOString();
		dirty = true;
		scheduleSave();
	}
	return { track: { ...track } };
}

export function deleteTrack(id, user) {
	const track = tracks[String(id || "")];
	if (!track) return { error: "notfound" };
	const mine = String(track.owner || "").toLowerCase() === String(user?.username || "").toLowerCase();
	if (!mine && !(hasCapability(user, "localify.delete.any") && isShared(track))) {
		return { error: "forbidden" };
	}
	if (track.incomingFile) {
		try { fs.rmSync(path.join(INCOMING_DIR, track.incomingFile), { force: true }); } catch {}
	}
	if (track.audioFile) {
		try { fs.rmSync(path.join(AUDIO_DIR, track.audioFile), { force: true }); } catch {}
	}
	if (track.coverFile) {
		try { fs.rmSync(path.join(COVERS_DIR, track.coverFile), { force: true }); } catch {}
	}
	delete tracks[track.id];
	dirty = true;
	scheduleSave();
	return { ok: true };
}

export function stripSharesForUser(username) {
	const wanted = String(username || "").toLowerCase();
	let changed = false;
	for (const track of Object.values(tracks)) {
		if (!Array.isArray(track.sharedWithUsers)) continue;
		const next = track.sharedWithUsers.filter(
			(name) => String(name).toLowerCase() !== wanted,
		);
		if (next.length !== track.sharedWithUsers.length) {
			track.sharedWithUsers = next;
			track.updatedAt = new Date().toISOString();
			changed = true;
		}
	}
	if (changed) {
		dirty = true;
		scheduleSave();
	}
	return changed;
}

export function deleteTracksByOwner(username) {
	const wanted = String(username || "").toLowerCase();
	let count = 0;
	for (const track of [...ownTracks(username)]) {
		if (track.incomingFile) {
			try { fs.rmSync(path.join(INCOMING_DIR, track.incomingFile), { force: true }); } catch {}
		}
		if (track.audioFile) {
			try { fs.rmSync(path.join(AUDIO_DIR, track.audioFile), { force: true }); } catch {}
		}
		if (track.coverFile) {
			try { fs.rmSync(path.join(COVERS_DIR, track.coverFile), { force: true }); } catch {}
		}
		delete tracks[track.id];
		count++;
	}
	stripSharesForUser(wanted);
	if (count) {
		dirty = true;
		scheduleSave();
	}
	return count;
}

export function retryTrack(id, user) {
	const track = tracks[String(id || "")];
	if (!track) return { error: "notfound" };
	if (String(track.owner || "").toLowerCase() !== String(user?.username || "").toLowerCase()) {
		return { error: "forbidden" };
	}
	if (!track.incomingFile || !fs.existsSync(path.join(INCOMING_DIR, track.incomingFile))) {
		return { error: "original" };
	}
	track.status = "queued";
	track.error = "";
	track.updatedAt = new Date().toISOString();
	dirty = true;
	scheduleSave();
	enqueue(track.id);
	return { track: { ...track } };
}

function enqueue(id) {
	if (!queue.includes(id)) queue.push(id);
	processNext();
}

async function processNext() {
	if (active >= MAX_WORKERS) return;
	const id = queue.shift();
	if (!id) return;
	const track = tracks[id];
	if (!track || track.status !== "queued") {
		processNext();
		return;
	}
	active += 1;
	track.status = "processing";
	track.updatedAt = new Date().toISOString();
	dirty = true;
	scheduleSave();
	const input = path.join(INCOMING_DIR, track.incomingFile);
	const output = path.join(AUDIO_DIR, track.audioFile);
	try {
		const probed = await probeMetadata(input);
		if (probed) {
			if (probed.duration > 0) {
				track.duration = Math.round(probed.duration * 1000) / 1000;
				track.estimatedSize = Math.max(track.estimatedSize || 0, estimateSize(track.duration));
			}
			if (isBadArtist(track.artist) && probed.artist) track.artist = probed.artist;
			if (isBadArtist(track.artist)) track.artist = "Artista desconocido";
			if (!track.album && probed.album) track.album = probed.album;
			const original = String(track.originalName || "");
			const titleFallback =
				!track.title ||
				(Boolean(original) && (track.title === original || track.title === original.replace(/\.[^.]+$/, "")));
			if (titleFallback && probed.title) track.title = probed.title;
			if (!track.lyricsPlain && probed.lyrics) track.lyricsPlain = probed.lyrics;
		}
		if (!track.coverFile) {
			const cover = await extractCover(input, track.id);
			if (cover) track.coverFile = cover;
		}
		await execFileAsync(
			"nice",
			[
				"-n", "10",
				"ffmpeg", "-y", "-threads", "1",
				"-i", input,
				"-vn",
				"-c:a", "aac", "-b:a", `${BITRATE_KBPS}k`,
				"-movflags", "+faststart",
				output,
			],
			{ timeout: 30 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 },
		);
		const stat = fs.statSync(output);
		track.size = stat.size;
		track.status = "ready";
		track.error = "";
		track.updatedAt = new Date().toISOString();
		try { fs.rmSync(input, { force: true }); track.incomingFile = ""; } catch {}
	} catch (error) {
		track.status = "failed";
		const raw = String(error?.stderr || error?.message || error || "");
		const detail = raw
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => /error|invalid|could not|failed|no such|unable/i.test(line))
			.pop();
		track.error = clean(detail || "No se pudo comprimir el audio.", 200);
		track.updatedAt = new Date().toISOString();
		try { fs.rmSync(output, { force: true }); } catch {}
	}
	active -= 1;
	dirty = true;
	scheduleSave();
	processNext();
}

async function enrichTrack(track) {
	const input = path.join(AUDIO_DIR, String(track.audioFile || ""));
	if (!track.audioFile || !fs.existsSync(input)) return;
	const probed = await probeMetadata(input);
	let changed = false;
	if (probed) {
		if (isBadArtist(track.artist) && probed.artist) {
			track.artist = probed.artist;
			changed = true;
		}
		if (!track.album && probed.album) {
			track.album = probed.album;
			changed = true;
		}
		if (!track.lyricsPlain && probed.lyrics) {
			track.lyricsPlain = probed.lyrics;
			changed = true;
		}
	}
	if (isBadArtist(track.artist)) {
		track.artist = "Artista desconocido";
		changed = true;
	}
	if (changed) {
		track.updatedAt = new Date().toISOString();
		dirty = true;
		scheduleSave();
	}
}

function enrichMissingMetadata() {
	const targets = Object.values(tracks)
		.filter(
			(track) =>
				track &&
				track.status === "ready" &&
				(track.audioFile ? fs.existsSync(path.join(AUDIO_DIR, track.audioFile)) : false) &&
				(isBadArtist(track.artist) || !track.coverFile),
		)
		.slice(0, 40);
	for (const track of targets) void enrichTrack(track);
}

function cleanup() {
	const now = Date.now();
	for (const track of Object.values(tracks)) {
		if (track.status !== "failed") continue;
		const incoming = track.incomingFile ? path.join(INCOMING_DIR, track.incomingFile) : "";
		if (!incoming) continue;
		let expired = false;
		try {
			const stat = fs.statSync(incoming);
			expired = now - stat.mtimeMs > CLEANUP_MS;
			if (expired) fs.rmSync(incoming, { force: true });
		} catch {
			expired = true;
		}
		if (!expired) continue;
		if (track.audioFile) {
			try { fs.rmSync(path.join(AUDIO_DIR, track.audioFile), { force: true }); } catch {}
		}
		if (track.coverFile) {
			try { fs.rmSync(path.join(COVERS_DIR, track.coverFile), { force: true }); } catch {}
		}
		delete tracks[track.id];
		dirty = true;
	}
	if (cleanupTimer) clearTimeout(cleanupTimer);
	cleanupTimer = setTimeout(cleanup, 60 * 60 * 1000);
	cleanupTimer.unref?.();
}

function load() {
	try {
		ensureDirs();
		if (!fs.existsSync(TRACKS_FILE)) return;
		const data = JSON.parse(fs.readFileSync(TRACKS_FILE, "utf8"));
		tracks = data.tracks && typeof data.tracks === "object" ? data.tracks : {};
		for (const track of Object.values(tracks)) {
			if (!track || !track.id) continue;
			if (track.status === "processing") track.status = "queued";
			if (track.status === "queued") queue.push(track.id);
		}
		for (let i = 0; i < MAX_WORKERS; i++) processNext();
	} catch (error) {
		console.error("No se pudo cargar localify tracks.json:", error.message);
		tracks = {};
	}
}

export const LOCALIFY_LIMIT = LIMIT_BYTES;
export const LOCALIFY_MAX_FILE = MAX_FILE_BYTES;
export { INCOMING_DIR, AUDIO_DIR, COVERS_DIR, DATA_DIR, BITRATE_KBPS };

load();
setTimeout(enrichMissingMetadata, 2500);
cleanup();
