import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "games.json");
const MAX_PER_GAME = 5000;

export const GAMES = Object.freeze({
	survivor: {
		id: "survivor",
		title: "Survivor",
		subtitle: "Sobrevive a oleadas de enemigos",
		description:
			"Roguelite de acción con armas, mejoras y jefes. Aguanta el máximo tiempo posible.",
		path: "/games/vendor/survivor/index.html",
		aspect: "16 / 9",
		metric: "time",
		higherIsBetter: true,
		unit: "s",
		metricLabel: "Tiempo",
		min: 5,
		max: 3600,
		tags: ["Acción", "Roguelite", "Táctil"],
		controls: "WASD o flechas, táctil y gamepad",
		license: "MIT",
		author: "ricardo-foundry",
		source: "https://github.com/ricardo-foundry/canvas-vampire-survivors",
		scoreHint: "La marca se guarda al terminar la partida.",
	},
	pacman: {
		id: "pacman",
		title: "Pac-Man Canvas",
		subtitle: "El clásico de los fantasmas",
		description:
			"Come todos los puntos, esquiva a los fantasmas y usa las píldoras para darles la vuelta.",
		path: "/games/vendor/pacman/index.html",
		aspect: "4 / 3",
		metric: "score",
		higherIsBetter: true,
		unit: "pts",
		metricLabel: "Puntos",
		min: 1,
		max: 1000000,
		tags: ["Arcade", "Clásico"],
		controls: "Flechas o deslizar",
		license: "CC0 1.0",
		author: "Platzh1rsch",
		source: "https://github.com/platzhersh/pacman-canvas",
		scoreHint: "La marca se guarda al perder o completar el juego.",
	},
	"2048": {
		id: "2048",
		title: "2048",
		subtitle: "Une números hasta llegar a 2048",
		description:
			"Desliza las fichas, junta las iguales y llega lo más lejos posible.",
		path: "/games/vendor/2048/index.html",
		aspect: "1 / 1",
		metric: "score",
		higherIsBetter: true,
		unit: "pts",
		metricLabel: "Puntos",
		min: 1,
		max: 1000000,
		tags: ["Puzzle", "Números"],
		controls: "Flechas o deslizar",
		license: "MIT",
		author: "Gabriele Cirulli",
		source: "https://github.com/gabrielecirulli/2048",
		scoreHint: "La marca se guarda al llegar a 2048 o al quedarte sin movimientos.",
	},
	solitaire: {
		id: "solitaire",
		title: "Solitario",
		subtitle: "Klondike clásico",
		description:
			"Ordena las cartas por palos y completa las cuatro bases en el menor tiempo posible.",
		path: "/games/vendor/solitaire/index.html",
		aspect: "16 / 10",
		metric: "time",
		higherIsBetter: false,
		unit: "s",
		metricLabel: "Tiempo",
		min: 5,
		max: 7200,
		tags: ["Cartas", "Relax"],
		controls: "Ratón, táctil o arrastrar",
		license: "MIT",
		author: "jhatzimalis",
		source: "https://github.com/jhatzimalis/solitaire",
		scoreHint: "La marca se guarda al completar el solitario.",
	},
	hexgl: {
		id: "hexgl",
		title: "HexGL",
		subtitle: "Carreras 3D futuristas",
		description:
			"Pilota a toda velocidad por una ciudad futurista. Necesita WebGL y va mejor en equipos con GPU.",
		path: "/games/vendor/hexgl/index.html",
		aspect: "16 / 9",
		metric: "time",
		higherIsBetter: false,
		unit: "ms",
		metricLabel: "Tiempo",
		min: 10000,
		max: 1200000,
		tags: ["Coches", "3D", "GPU"],
		controls: "Flechas o WASD, táctil",
		license: "MIT · assets CC BY-NC 3.0",
		author: "BKcore",
		source: "https://github.com/BKcore/HexGL",
		scoreHint: "La marca se guarda al terminar las tres vueltas.",
	},
	slowroads: {
		id: "slowroads",
		title: "Slow Roads",
		subtitle: "Conducción infinita y relajada",
		description:
			"Conduce sin prisa por carreteras generadas al azar. Sin objetivos, sin anuncios y sin puntuación.",
		path: "/games/vendor/slowroads/index.html",
		aspect: "16 / 9",
		metric: "none",
		higherIsBetter: true,
		unit: "",
		metricLabel: "Sin puntuación",
		min: 0,
		max: 0,
		tags: ["Coches", "3D", "Relax", "GPU"],
		controls: "Flechas o WASD, ratón",
		license: "CC BY-NC-ND 4.0",
		author: "Anslo / RobertTBS",
		source: "https://github.com/gamebackup/slowroads",
		scoreHint: "Es un juego de conducción libre: no guarda puntuación.",
	},
	beachroad: {
		id: "beachroad",
		title: "Beach Road",
		subtitle: "Conducción costera infinita",
		description:
			"Conduce sin prisa por costa, acantilados, bosques y pueblos. Incluye autopilot normal, modo furioso, multijugador y calidad gráfica automática.",
		path: "/games/vendor/beachroad/index.html?v=4",
		aspect: "16 / 9",
		metric: "none",
		higherIsBetter: true,
		unit: "",
		metricLabel: "Sin puntuación",
		min: 0,
		max: 0,
		tags: ["Coches", "3D", "Relax", "GPU"],
		controls: "Flechas o WASD, ratón, mando",
		license: "MIT",
		author: "Achal Agrawal",
		source: "https://github.com/achalagrawal/beach-road",
		scoreHint: "Es un juego de conducción libre: no guarda puntuación.",
	},
	nitrorush: {
		id: "nitrorush",
		title: "Nitro Rush",
		subtitle: "Carreras arcade con nitro",
		description:
			"Esquiva el tráfico, completa vueltas y usa el nitro para hacer el mejor tiempo.",
		path: "/games/vendor/nitrorush/index.html",
		aspect: "16 / 9",
		metric: "score",
		higherIsBetter: true,
		unit: "pts",
		metricLabel: "Puntos",
		min: 1,
		max: 1000000,
		tags: ["Coches", "Arcade", "Táctil"],
		controls: "Flechas o WASD, Shift para nitro",
		license: "MIT",
		author: "CodeWithTanim",
		source: "https://github.com/CodeWithTanim/Nitro-Rush",
		scoreHint: "La marca se guarda al terminar la carrera.",
	},
	stockfish: {
		id: "stockfish",
		title: "Ajedrez Stockfish",
		subtitle: "Juega contra Stockfish y analiza tus partidas",
		description:
			"Ajedrez completo contra el motor Stockfish 18, con niveles de fuerza, pistas, análisis de jugadas, entrenador de finales y libro de aperturas. Todo funciona en tu navegador.",
		path: "/games/vendor/stockfish/index.html",
		aspect: "16 / 10",
		metric: "none",
		higherIsBetter: true,
		unit: "",
		metricLabel: "Sin puntuación",
		min: 0,
		max: 0,
		tags: ["Ajedrez", "Estrategia", "Tablero", "Motor", "Táctil"],
		controls: "Ratón o táctil",
		license: "GPL-3.0",
		author: "solid-apps · Stockfish 18",
		source: "https://github.com/solid-apps/stockfish",
		scoreHint: "Juego libre: entrena, juega y analiza tus partidas.",
	},
	proxyhub: {
		id: "proxyhub",
		title: "ProxyHub",
		subtitle: "Portal de juegos con progreso sincronizado",
		description:
			"Catálogo de juegos web, Flash y emuladores retro. Tu progreso, favoritos y tiempo de juego se guardan en el servidor para continuar en cualquier dispositivo.",
		path: "/games/proxyhub/",
		aspect: "16 / 9",
		metric: "none",
		higherIsBetter: true,
		unit: "",
		metricLabel: "Sin puntuación",
		min: 0,
		max: 0,
		tags: ["Portal", "Flash", "Emuladores", "Multijugador"],
		controls: "Teclado, ratón, táctil y mando",
		license: "AGPL-3.0-only",
		author: "Nebelung / TitaniumNetwork · rebrandeado ProxyHub",
		source: "https://github.com/titaniumnetwork-dev/Obsidian",
		scoreHint: "Tu progreso se sincroniza con el servidor de ProxyHub.",
	},
	eaglercraft: {
		id: "eaglercraft",
		title: "Eaglercraft",
		subtitle: "Minecraft 1.8.8 con /fly y mundos persistentes",
		description:
			"Juega tus mundos de singleplayer desde cualquier cuenta o dispositivo, vuela con /fly y entra al servidor comunitario en multijugador.",
		path: "/games/vendor/eaglercraft-fly/index.html?v=16",
		aspect: "16 / 9",
		metric: "none",
		higherIsBetter: true,
		unit: "",
		metricLabel: "Sin puntuación",
		min: 0,
		max: 0,
		tags: ["Sandbox", "3D", "Singleplayer", "Multijugador", "Vuelo"],
		controls: "WASD, ratón, clic, /fly",
		license: "Eaglercraft (ver proyecto)",
		author: "lax1dude y colaboradores",
		source: "https://eaglercraft.com/",
		scoreHint: "Escribe /fly en el chat para volar. Tus mundos se guardan en el servidor y se comparten entre cuentas.",
	},

});

let db = { version: 1, scores: {} };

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
			scores: data && typeof data.scores === "object" ? data.scores : {},
		};
	} catch (err) {
		console.error("No se pudo cargar games.json:", err.message);
		db = { version: 1, scores: {} };
	}
}

const MAX_META_ENTRIES = 50;
const MAX_META_BYTES = 8 * 1024;

function cleanMeta(meta) {
	if (!meta || typeof meta !== "object") return {};
	const out = {};
	let size = 0;
	for (const [key, value] of Object.entries(meta)) {
		if (Object.keys(out).length >= MAX_META_ENTRIES) break;
		if (!/^[a-z0-9_]{1,20}$/i.test(key)) continue;
		let clean;
		if (typeof value === "number" && Number.isFinite(value)) clean = Math.round(value);
		else if (typeof value === "boolean") clean = value;
		else if (typeof value === "string") clean = value.slice(0, 80);
		else continue;
		size += key.length + String(clean).length;
		if (size > MAX_META_BYTES) break;
		out[key] = clean;
	}
	return out;
}

export function getGame(id) {
	return GAMES[String(id || "")] || null;
}

export function listGames() {
	return Object.values(GAMES);
}

export function isCreatorAccount(user) {
	if (!user) return false;
	if (user.testUser) return false;
	if (user.role === "creator") return true;
	return Array.isArray(user.roles) && user.roles.includes("creator");
}

export function canAccessGame(game, user) {
	if (!game) return false;
	if (!game.creatorOnly) return true;
	return isCreatorAccount(user);
}

export function listGamesForUser(user) {
	return Object.values(GAMES).filter((game) => canAccessGame(game, user));
}

export function listGameBests(username) {
	const key = String(username || "").toLowerCase();
	const out = {};
	for (const game of Object.values(GAMES)) {
		const entry = db.scores[game.id]?.[key];
		if (entry) out[game.id] = { value: entry.value, meta: entry.meta || {}, at: entry.at };
	}
	return out;
}

export function allScores(gameId) {
	return { ...(db.scores[String(gameId || "")] || {}) };
}

export function bestScore(gameId, username) {
	const entry = db.scores[String(gameId || "")]?.[String(username || "").toLowerCase()];
	return entry ? { value: entry.value, meta: entry.meta || {}, at: entry.at } : null;
}

export function submitGameScore({ gameId, username, value, meta = {} }) {
	const game = getGame(gameId);
	if (!game) return { error: "notfound" };
	if (game.metric === "none") return { error: "no-score" };
	const name = String(username || "").toLowerCase();
	if (!name) return { error: "forbidden" };
	const numeric = Number(value);
	if (!Number.isFinite(numeric)) return { error: "value" };
	const score = Math.round(numeric);
	if (score < game.min || score > game.max) return { error: "value" };
	const gameScores = db.scores[game.id] || (db.scores[game.id] = {});
	const previous = gameScores[name];
	const better =
		!previous ||
		(game.higherIsBetter ? score > previous.value : score < previous.value);
	if (!better) {
		return {
			ok: true,
			improved: false,
			best: previous.value,
			value: score,
			meta: previous.meta || {},
		};
	}
	const entry = { value: score, meta: cleanMeta(meta), at: new Date().toISOString() };
	gameScores[name] = entry;
	const keys = Object.keys(gameScores);
	if (keys.length > MAX_PER_GAME) {
		for (const key of keys.slice(0, keys.length - MAX_PER_GAME)) delete gameScores[key];
	}
	save();
	return { ok: true, improved: true, best: entry.value, value: score, meta: entry.meta };
}

export function flushGames() {
	save();
}

load();
