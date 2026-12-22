import crypto from "node:crypto";

const ROOM_TTL_MS = 20_000;
const MAX_PLAYERS = 10;
const MAX_ROOMS = 80;
const rooms = new Map();

function cleanRoom(value) {
	return String(value || "playa").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "playa";
}

function cleanName(value, fallback = "Piloto") {
	return String(value || fallback).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16) || fallback;
}

function cleanPaint(value) {
	const paint = String(value || "").trim();
	return /^#[a-f0-9]{6}$/i.test(paint) ? paint : "#7fc8c0";
}

function cleanCar(value) {
	return String(value || "sedan").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "sedan";
}

function num(value, fallback = 0, min = -1e9, max = 1e9) {
	const n = Number(value);
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function pruneRoom(room) {
	const now = Date.now();
	for (const [id, player] of room.players) {
		if (now - player.lastSeen > ROOM_TTL_MS) room.players.delete(id);
	}
	return room.players.size;
}

function prune() {
	for (const [id, room] of rooms) {
		if (pruneRoom(room) === 0) rooms.delete(id);
	}
	// Nunca se borran salas ocupadas para cumplir MAX_ROOMS: las salas
	// nuevas se rechazan en joinRoom cuando el mapa está lleno.
}

function playerMatchesUsername(player, username) {
	if (username === undefined || username === null || String(username) === "") return true;
	return String(player?.username || "").toLowerCase() === String(username).toLowerCase();
}

function tickRace(room) {
	const race = room.race;
	if (!race) return;
	const now = Date.now();
	const startMs = new Date(race.startAt).getTime();
	if (race.status === "countdown" && now >= startMs) race.status = "running";
	if (race.status !== "running") return;
	const elapsedSeconds = Math.max(0, now - startMs) / 1000;
	for (const player of room.players.values()) {
		if (player.startZ == null || player.finished) continue;
		const maxProgress = ((player.topSpeed || 200) / 3.6) * elapsedSeconds;
		player.progress = Math.min(Math.max(0, race.startZ - player.z), maxProgress);
		if (player.progress >= race.distance) {
			player.finished = true;
			player.finishTime = now - new Date(race.startAt).getTime();
			player.place = race.results.length + 1;
			race.results.push({
				id: player.id,
				name: player.name,
				time: player.finishTime,
				place: player.place,
			});
		}
	}
	const active = [...room.players.values()].filter((p) => p.startZ != null);
	if (active.length && active.every((p) => p.finished)) race.status = "finished";
	if (now - new Date(race.startAt).getTime() > 10 * 60 * 1000) race.status = "finished";
}

function publicRace(room, playerId) {
	tickRace(room);
	const race = room.race;
	if (!race) return null;
	const active = [...room.players.values()].filter((p) => p.startZ != null);
	const standings = active
		.map((p) => ({
			id: p.id,
			name: p.name,
			progress: Math.round(p.progress || 0),
			finished: !!p.finished,
			time: p.finishTime ?? null,
			place: p.place ?? null,
		}))
		.sort((a, b) => {
			if (a.finished !== b.finished) return a.finished ? -1 : 1;
			if (a.finished && b.finished) return a.time - b.time;
			return b.progress - a.progress;
		});
	const own = room.players.get(String(playerId || ""));
	return {
		id: race.id,
		status: race.status,
		startAt: race.startAt,
		startZ: race.startZ,
		distance: race.distance,
		finishZ: race.finishZ,
		results: race.results,
		standings,
		self: own
			? {
					id: own.id,
					startZ: own.startZ ?? null,
					startOff: own.startOff ?? 0,
					progress: Math.round(own.progress || 0),
					finished: !!own.finished,
					time: own.finishTime ?? null,
					place: standings.findIndex((p) => p.id === own.id) + 1 || null,
				}
			: null,
	};
}

function publicPlayer(player) {
	return {
		id: player.id,
		name: player.name,
		car: player.car,
		paint: player.paint,
		z: player.z,
		off: player.off,
		yaw: player.yaw,
		v: player.v,
	};
}

export function joinRoom({ room, username, name, car, paint, topSpeed } = {}) {
	prune();
	const roomId = cleanRoom(room);
	let entry = rooms.get(roomId);
	if (!entry) {
		if (rooms.size >= MAX_ROOMS) return { error: "full" };
		entry = { id: roomId, players: new Map(), touched: Date.now() };
		rooms.set(roomId, entry);
	}
	pruneRoom(entry);
	// One live entry per account in a room; a reload replaces the old one.
	for (const [id, player] of entry.players) {
		if (String(player.username).toLowerCase() === String(username).toLowerCase()) entry.players.delete(id);
	}
	if (entry.players.size >= MAX_PLAYERS) return { error: "full" };
	const player = {
		id: crypto.randomBytes(9).toString("hex"),
		username: String(username || "").slice(0, 64),
		name: cleanName(name, username || "Piloto"),
		car: cleanCar(car),
		paint: cleanPaint(paint),
		topSpeed: Math.max(60, Math.min(4000, num(topSpeed, 200, 60, 4000))),
		z: -40,
		off: 2.4,
		yaw: 0,
		v: 0,
		lastSeen: Date.now(),
	};
	entry.players.set(player.id, player);
	entry.touched = Date.now();
	return { room: roomId, playerId: player.id, players: entry.players.size };
}

export function updateRoomPlayer({ room, playerId, z, off, yaw, v, username } = {}) {
	const entry = rooms.get(cleanRoom(room));
	const player = entry?.players.get(String(playerId || ""));
	if (!player) return { error: "notfound" };
	if (!playerMatchesUsername(player, username)) return { error: "forbidden" };
	if (entry.race) {
		tickRace(entry);
		if (entry.race.status === "countdown") return { error: "countdown" };
	}
	player.z = num(z, player.z, -1e7, 1e7);
	player.off = num(off, player.off, -8, 8);
	player.yaw = num(yaw, player.yaw, -10, 10);
	player.v = num(v, player.v, -100, 250);
	player.lastSeen = Date.now();
	entry.touched = Date.now();
	return { ok: true };
}

export function leaveRoom({ room, playerId, username } = {}) {
	const id = cleanRoom(room);
	const entry = rooms.get(id);
	if (entry) {
		const player = entry.players.get(String(playerId || ""));
		if (player && !playerMatchesUsername(player, username)) return { error: "forbidden" };
		entry.players.delete(String(playerId || ""));
		entry.touched = Date.now();
		if (!entry.players.size) rooms.delete(id);
	}
	return { ok: true };
}

export function roomSnapshot({ room, playerId } = {}) {
	prune();
	const entry = rooms.get(cleanRoom(room));
	if (!entry) return { room: cleanRoom(room), players: [], count: 0 };
	pruneRoom(entry);
	const players = [...entry.players.values()].map(publicPlayer);
	return {
		room: entry.id,
		count: players.length,
		players: players.filter((player) => player.id !== String(playerId || "")),
		race: publicRace(entry, playerId),
	};
}

export function startRace({ room, playerId, username } = {}) {
	prune();
	const entry = rooms.get(cleanRoom(room));
	if (!entry?.players.has(String(playerId || ""))) return { error: "notfound" };
	if (!playerMatchesUsername(entry.players.get(String(playerId || "")), username)) {
		return { error: "forbidden" };
	}
	tickRace(entry);
	if (entry.race && ["countdown", "running"].includes(entry.race.status)) return { error: "running" };
	pruneRoom(entry);
	const players = [...entry.players.values()];
	if (!players.length) return { error: "empty" };
	const avgSpeed = players.reduce((sum, p) => sum + (p.topSpeed || 200), 0) / players.length;
	const distance = Math.round(Math.min(20000, Math.max(3000, (avgSpeed / 3.6) * 40)));
	const startZ = -100;
	const race = {
		id: crypto.randomBytes(8).toString("hex"),
		status: "countdown",
		startAt: new Date(Date.now() + 3000).toISOString(),
		startZ,
		distance,
		finishZ: startZ - distance,
		results: [],
	};
	let index = 0;
	for (const player of players) {
		const row = Math.floor(index / 2), column = index % 2;
		player.startZ = startZ + row * 7;
		player.startOff = column ? -2.4 : 2.4;
		player.z = player.startZ;
		player.off = player.startOff;
		player.progress = 0;
		player.finished = false;
		player.finishTime = null;
		player.place = null;
		index += 1;
	}
	entry.race = race;
	entry.touched = Date.now();
	return { race: publicRace(entry, playerId) };
}

export function stopRace({ room, playerId, username } = {}) {
	const entry = rooms.get(cleanRoom(room));
	if (!entry) return { error: "notfound" };
	if (!entry.players.has(String(playerId || ""))) return { error: "notfound" };
	if (!playerMatchesUsername(entry.players.get(String(playerId || "")), username)) {
		return { error: "forbidden" };
	}
	entry.race = null;
	for (const player of entry.players.values()) {
		player.startZ = null;
		player.startOff = 0;
		player.progress = 0;
		player.finished = false;
		player.finishTime = null;
		player.place = null;
	}
	entry.touched = Date.now();
	return { ok: true };
}

export function listRooms() {
	prune();
	return [...rooms.values()]
		.map((room) => ({ id: room.id, players: room.players.size }))
		.sort((a, b) => b.players - a.players || a.id.localeCompare(b.id))
		.slice(0, 20);
}

setInterval(prune, 30_000).unref?.();
