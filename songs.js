import { parseBuffer } from "music-metadata";
import {
	lookupLyrics,
	getCachedLyrics,
	songKey,
	parseSyncedLyrics,
} from "./lyrics.js";

const USER_AGENT =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const GENERIC_AUDIO_NAME = /^(?:audio|grabacion|recording|voice|nota|voz)[-_ ]?\d*/i;
const LINK_RE =
	/https?:\/\/(?:open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/[A-Za-z0-9]+|(?:www\.|music\.)?youtube\.com\/watch\?[^\s<>"']+|youtu\.be\/[A-Za-z0-9_-]+)/i;
const NOISE_RE =
	/\s*[\(\[][^)\]]*(?:official|oficial|video|lyrics?|letra|audio|remaster|remastered|live|en vivo|visualizer|music video|hd|4k|mv)[^)\]]*[\)\]]/gi;

function cleanTag(value, limit = 200) {
	return String(value || "")
		.replace(/\u0000/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, limit);
}

function cleanSongText(value, limit = 200) {
	return cleanTag(String(value || "").replace(NOISE_RE, " ").replace(/\s+/g, " "), limit);
}

export function parseSongFromFilename(name) {
	let base = String(name || "").replace(/\.[^.]+$/, "").trim();
	if (!base || GENERIC_AUDIO_NAME.test(base)) return { title: "", artist: "" };
	base = base
		.replace(/_/g, " ")
		.replace(/^\s*\d{1,3}\s*(?:[.\-–—)\]]\s*)?/, "")
		.replace(/\s+/g, " ")
		.trim();
	const parts = base.split(/\s+[-–—]\s+/);
	let artist = "";
	let title = base;
	if (parts.length >= 2) {
		artist = parts[0].trim();
		title = parts.slice(1).join(" - ").trim();
	}
	return { title: cleanSongText(title), artist: cleanSongText(artist) };
}

function extractEmbeddedLyrics(lyrics) {
	const list = Array.isArray(lyrics) ? lyrics : [];
	let plain = "";
	for (const lyric of list) {
		if (Array.isArray(lyric.syncText) && lyric.syncText.length) {
			const synced = lyric.syncText
				.map((item) => {
					const raw = Number(item.timestamp) || 0;
					const t = raw > 10000 ? raw / 1000 : raw;
					return { t, text: cleanTag(item.text, 300) };
				})
				.filter((item) => item.text && Number.isFinite(item.t) && item.t >= 0)
				.sort((a, b) => a.t - b.t);
			if (synced.length) return { synced, plain: "" };
		}
		const text = String(lyric.text || "").trim();
		if (!text) continue;
		const synced = parseSyncedLyrics(text);
		if (synced.length) return { synced, plain: "" };
		if (!plain) plain = text.slice(0, 20000);
	}
	return { synced: [], plain };
}

export async function readSongFromBuffer(buffer, { mime = "", name = "", duration = 0 } = {}) {
	let metadata = null;
	try {
		metadata = await parseBuffer(
			buffer,
			{ mimeType: mime || undefined, size: buffer.length },
			{ duration: false, skipCovers: true },
		);
	} catch {}
	const common = metadata?.common || {};
	const fromName = parseSongFromFilename(name);
	const title = cleanTag(common.title) || fromName.title;
	const artist =
		cleanTag(common.artist) ||
		cleanTag(common.getArtist?.()) ||
		cleanTag(Array.isArray(common.artists) ? common.artists.join(", ") : "") ||
		fromName.artist;
	const album = cleanTag(common.album);
	const seconds = Math.max(
		0,
		Math.round(Number(duration) || Number(metadata?.format?.duration) || 0),
	);
	const embedded = extractEmbeddedLyrics(common.lyrics);
	// Las notas de voz no son canciones: si no hay etiquetas y dura poco, no
	// merece la pena buscar letras por un nombre tipo "audio-123".
	if (!cleanTag(common.title) && !fromName.title && seconds && seconds < 30) {
		return { title: "", artist: "", album: "", duration: seconds, embedded: { synced: [], plain: "" } };
	}
	return { title, artist, album, duration: seconds, embedded };
}

export async function enrichSongMetadata(song = {}, { lyrics: wantLyrics = true } = {}) {
	const { embedded: _embedded, ...rest } = song;
	const title = cleanSongText(song.title);
	const artist = cleanSongText(song.artist);
	const album = cleanSongText(song.album);
	const duration = Math.max(0, Math.round(Number(song.duration) || 0));
	if (!title) {
		return {
			...rest,
			title: "",
			artist,
			album,
			duration,
			lyricsKey: "",
			hasLyrics: false,
			source: "",
			url: "",
		};
	}
	const key = songKey({ title, artist, album, duration });
	let lyrics = wantLyrics ? getCachedLyrics(key) : null;
	if (wantLyrics && !lyrics) {
		lyrics = await lookupLyrics({
			title,
			artist,
			album,
			duration,
			key,
			embedded: song.embedded,
		});
	}
	const hasLyrics = Boolean(
		wantLyrics && lyrics && !lyrics.none && ((lyrics.synced?.length || 0) > 0 || lyrics.plain),
	);
	return {
		...rest,
		title,
		artist,
		album,
		duration,
		lyricsKey: hasLyrics ? key : "",
		hasLyrics,
		source: hasLyrics ? lyrics?.source || "" : "",
		sourceUrl: hasLyrics ? lyrics?.url || "" : "",
		url: song.url || (hasLyrics ? lyrics?.url : "") || "",
	};
}

export function findSongLink(text) {
	const match = String(text || "").match(LINK_RE);
	return match ? match[0].replace(/[.,;!?]+$/, "") : "";
}

async function fetchJson(url, timeout = 4000) {
	const response = await fetch(url, {
		headers: { Accept: "application/json", "User-Agent": USER_AGENT },
		signal: AbortSignal.timeout(timeout),
	});
	if (!response.ok) return null;
	return response.json();
}

async function fetchText(url, timeout = 4000) {
	const response = await fetch(url, {
		headers: { Accept: "text/html", "User-Agent": USER_AGENT },
		signal: AbortSignal.timeout(timeout),
	});
	if (!response.ok) return null;
	return response.text();
}

async function resolveYouTube(url) {
	const data = await fetchJson(
		`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
	);
	if (!data) return null;
	const rawTitle = cleanTag(data.title);
	let artist = cleanTag(data.author_name);
	let title = rawTitle;
	const split = rawTitle.split(/\s+[-–—]\s+/);
	if (split.length >= 2) {
		artist = cleanSongText(split[0]) || artist;
		title = cleanSongText(split.slice(1).join(" - "));
	} else {
		title = cleanSongText(rawTitle);
	}
	if (!title) return null;
	return { provider: "YouTube", url, title, artist, album: "", duration: 0 };
}

async function resolveSpotify(url) {
	const track = /\/track\/([A-Za-z0-9]+)/i.exec(url)?.[1] || "";
	if (!track) return null;
	const [oembed, embed] = await Promise.all([
		fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`),
		fetchText(`https://open.spotify.com/embed/track/${encodeURIComponent(track)}`),
	]);
	const title = cleanSongText(oembed?.title || "");
	const artist =
		cleanSongText(
			/"artists"\s*:\s*\[\s*\{\s*"name"\s*:\s*"([^"]+)"/i.exec(String(embed || ""))?.[1] || "",
		);
	if (!title) return null;
	return { provider: "Spotify", url, title, artist, album: "", duration: 0 };
}

export async function resolveSongLink(url) {
	const raw = String(url || "").trim();
	if (!raw) return null;
	try {
		if (/youtu\.?be|youtube\.com/i.test(raw)) return await resolveYouTube(raw);
		if (/open\.spotify\.com/i.test(raw)) return await resolveSpotify(raw);
	} catch {}
	return null;
}

export async function enrichMessageSong(message, options = {}) {
	if (!message || message.attachment?.song) return message;
	const link = findSongLink(message.text);
	if (!link) return message;
	const info = await resolveSongLink(link);
	if (!info) return message;
	message.song = await enrichSongMetadata(info, options);
	return message;
}
