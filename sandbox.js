import { isAdminRole, isReportsRole, isStaffRole, hasRole, ROLE_LABELS } from "./roles.js";
import {
	accountPage,
	activityPage,
	adminLogsPage,
	adminPage,
	adminReportDetailPage,
	adminReportsPage,
	agendaPage,
	announcementsPage,
	auditPage,
	bookmarksPage,
	chatPage,
	concursoPage,
	errorPage,
	gamePage,
	gamesPage,
	groupOnboardingPage,
	groupPanelPage,
	historyPage,
	invitesPage,
	localifyPage,
	monitorPage,
	overviewPage,
	profilePage,
	reportsPage,
	requestsPage,
	schedulesPage,
	securityAlertPage,
	securityPage,
	sessionsPage,
	settingsPage,
	specialistWorkspacePage,
	systemFilesPage,
	systemPage,
	templatesPage,
	tokensPage,
	trafficPage,
	usagePage,
	userReviewPage,
	vaultPage,
} from "./pages.js";
import { getGame, listGames } from "./games.js";
import { DEFAULTS as SETTINGS_DEFAULTS } from "./settings.js";

const states = new Map();
const MAX_STATES = 500;
const MAX_BODY = 64 * 1024;

function esc(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function roleName(role) {
	return ROLE_LABELS[String(role || "user")] || String(role || "user");
}

function seedState(username) {
	return {
		username,
		flash: "",
		messages: [
			{
				id: "m1",
				channel: "general",
				from: "Alumno Demo",
				text: "Hola, este es un mensaje ficticio del entorno de prueba.",
				at: "09:10",
			},
			{
				id: "m2",
				channel: "general",
				from: "Profesora Demo",
				text: "Recuerda: nada de lo que ocurre aquí afecta a la aplicación real.",
				at: "09:12",
			},
			{
				id: "m3",
				channel: "soporte",
				from: "Soporte Demo",
				text: "¿En qué puedo ayudarte? Respuesta completamente ficticia.",
				at: "09:15",
			},
		],
		users: [
			{
				username: "alumno.demo",
				role: "user",
				roles: ["user"],
				group: "1rA",
				blocked: false,
				note: "Alumno ficticio",
			},
			{
				username: "alumno2.demo",
				role: "user",
				roles: ["user"],
				group: "1rA",
				blocked: false,
				note: "Alumno ficticio",
			},
			{
				username: "mod.demo",
				role: "moderator",
				roles: ["moderator"],
				group: "Profesores",
				blocked: false,
				note: "Moderación ficticia",
			},
			{
				username: "admin.demo",
				role: "admin",
				roles: ["admin"],
				group: "Equipo",
				blocked: false,
				note: "Administración ficticia",
			},
		],
		activity: [
			{ at: "Hoy 09:05", kind: "web", target: "biblioteca.demo", detail: "Búsqueda ficticia" },
			{ at: "Hoy 09:08", kind: "game", target: "Juego de prueba", detail: "Partida de ejemplo" },
			{ at: "Ayer 17:20", kind: "web", target: "aula.example", detail: "Página ficticia" },
		],
		alerts: [
			{
				id: "a1",
				kind: "alerta de ejemplo",
				user: "alumno.demo",
				ip: "192.0.2.10 (ficticia)",
				reasons: ["Ráfaga de ejemplo"],
				score: 12,
				status: "abierta",
				jev: "Normal (simulado)",
			},
			{
				id: "a2",
				kind: "bot de ejemplo",
				user: "robot.demo",
				ip: "192.0.2.20 (ficticia)",
				reasons: ["Intervalos automatizados de ejemplo"],
				score: 8,
				status: "abierta",
				jev: "Dudoso (simulado)",
			},
		],
		settings: {
			chatEnabled: true,
			gamesEnabled: true,
			maintenanceMode: false,
			quarantineMode: false,
			activityEnabled: true,
		},
		vault: [
			{
				name: "Cuenta de ejemplo",
				user: "demo@example.test",
				note: "Datos ficticios; no hay ningún secreto real",
			},
		],
		bookmarks: [
			{ name: "Aula Demo", url: "https://aula.example/", note: "Ficticio" },
		],
		agenda: [
			{ title: "Tarea de ejemplo", date: "Mañana", subject: "Demostración", type: "Tarea" },
		],
		localify: [
			{ title: "Canción de prueba", artist: "Artista Ficticio", duration: "2:30" },
		],
		games: [
			{ name: "Juego Demo 1", best: "1.000 pts (ficticio)" },
			{ name: "Juego Demo 2", best: "Sin marca real" },
		],
		audit: [
			{ at: "Hoy 09:00", actor: "sistema.demo", action: "inicio de ejemplo", detail: "Registro ficticio" },
			{ at: "Hoy 09:04", actor: "admin.demo", action: "ajuste de ejemplo", detail: "Sin efecto real" },
		],
	};
}

function getState(username) {
	const key = String(username || "prueba").toLowerCase();
	let state = states.get(key);
	if (!state) {
		if (states.size >= MAX_STATES) states.delete(states.keys().next().value);
		state = seedState(username);
		states.set(key, state);
	}
	return state;
}

export function isSandboxOnboarded(username) {
	const state = states.get(String(username || "").toLowerCase());
	return !!state?.groupOnboarded;
}

function readBody(req) {
	return new Promise((resolve) => {
		if (req.readableEnded) return resolve("");
		const chunks = [];
		let size = 0;
		let finished = false;
		const done = (value) => {
			if (finished) return;
			finished = true;
			resolve(value);
		};
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY) {
				chunks.length = 0;
				req.resume();
				done("");
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
		req.on("error", () => done(""));
		req.on("aborted", () => done(""));
	});
}

function parseBody(req, raw) {
	const type = String(req.headers["content-type"] || "").toLowerCase();
	if (type.includes("application/json")) {
		try {
			const parsed = JSON.parse(raw || "{}");
			return parsed && typeof parsed === "object" ? parsed : {};
		} catch {
			return {};
		}
	}
	const params = new URLSearchParams(raw || "");
	return Object.fromEntries(params.entries());
}

function safeReturn(value) {
	const raw = String(value || "/").trim();
	if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
	return raw.replace(/[\u0000-\u001f]/g, "").slice(0, 300) || "/";
}

function sameOrigin(req) {
	const site = req.headers["sec-fetch-site"];
	if (site === "cross-site") return false;
	const origin = req.headers.origin;
	if (!origin || origin === "null") {
		if (site === "same-origin" || site === "same-site") return true;
		const referer = req.headers.referer;
		if (referer) {
			try {
				const parsed = new URL(referer);
				const local =
					parsed.protocol === "http:" &&
					["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
				if ((parsed.protocol === "https:" || local) && parsed.host === req.headers.host) {
					return true;
				}
			} catch {}
		}
		return site !== "cross-site" && !origin;
	}
	try {
		const parsed = new URL(origin);
		const local =
			parsed.protocol === "http:" &&
			["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
		if (parsed.protocol !== "https:" && !local) return false;
		if (parsed.host === req.headers.host) return true;
		// Tras el proxy, el Host puede venir sin el puerto público (:8443):
		// mismo hostname por HTTPS se acepta (en sandbox todo es simulado).
		const hostName = String(req.headers.host || "").split(":")[0].toLowerCase();
		return parsed.protocol === "https:" && parsed.hostname.toLowerCase() === hostName;
	} catch {
		return false;
	}
}

function roleBadges(user) {
	const roles =
		Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role || "user"];
	return roles.map((role) => `<span class="sb-badge role-${esc(role)}">${esc(roleName(role))}</span>`).join(" ");
}

const DEMO_GROUP = { id: "demo-group", name: "1rA" };

function demoTodayKey(offsetDays = 0) {
	const d = new Date();
	d.setDate(d.getDate() + offsetDays);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function demoIsoToday(time = "09:00") {
	const [h, m] = String(time).split(":").map(Number);
	const d = new Date();
	d.setHours(h || 9, m || 0, 0, 0);
	return d.toISOString();
}

function demoIsoForActivity(at) {
	const text = String(at || "");
	const time = (text.match(/(\d{1,2}:\d{2})/) || [])[1] || "09:00";
	const d = new Date();
	if (/^Ayer/i.test(text)) d.setDate(d.getDate() - 1);
	const [h, m] = time.split(":").map(Number);
	d.setHours(h || 9, m || 0, 0, 0);
	return d.toISOString();
}

function demoUserFull(user) {
	return {
		username: user.username,
		role: user.role,
		roles: [...(user.roles || [user.role])],
		group: user.group || "",
		icon: null,
		createdAt: "2026-09-01T09:00:00.000Z",
		lastActiveAt: new Date().toISOString(),
		lastSeenAt: new Date().toISOString(),
		usageOptOut: false,
		notify: {},
		shortcuts: [],
		mustChangePassword: false,
		testUser: true,
		blocked: false,
	};
}

function demoUsersList(user, state) {
	const me = demoUserFull(user);
	const rest = (state.users || []).map((entry) => ({
		...demoUserFull({ username: entry.username, role: entry.role, roles: entry.roles, group: entry.group }),
		blocked: !!entry.blocked,
	}));
	return [me, ...rest];
}

function demoGroupFor(user, state) {
	if (state?.demoGroupName) return { id: "demo-group", name: state.demoGroupName };
	return user.group ? DEMO_GROUP : null;
}

function demoOnlineNames() {
	return ["alumno.demo", "profesora.demo", "mod.demo"];
}

function demoChatSettings() {
	return { chatEnabled: true, chatTitle: "Chat", chatShowOnline: true, chatAllowUserDelete: false, chatMaxLength: 1000 };
}

function demoMessageUsername(from, viewer) {
	const map = { "Alumno Demo": "alumno.demo", "Profesora Demo": "profesora.demo", "Soporte Demo": "soporte" };
	if (from === viewer) return viewer;
	return map[from] || String(from || "demo").toLowerCase().replace(/\s+/g, ".");
}

function demoMappedMessages(state, user, channel = "general") {
	return state.messages
		.filter((message) => !channel || message.channel === channel)
		.map((message, index) => {
			const username = demoMessageUsername(message.from, user.username);
			return {
				id: message.id,
				seq: index + 1,
				username,
				displayName: message.from === username ? username : message.from,
				role: username === "mod.demo" ? "moderator" : "user",
				icon: null,
				text: message.text,
				at: demoIsoToday(message.at),
				reactions: {},
				poll: null,
				attachment: null,
				bot: username === "soporte",
				seen: { total: 1, count: 1, all: true },
			};
		});
}

function demoChannels(user) {
	const names = [user.username, ...demoOnlineNames()];
	return [
		{ id: "general", name: "General", type: "public", unread: 0, members: names },
		{ id: "soporte", name: "Soporte", type: "support", unread: 0, owner: user.username, support: { status: "open", node: "" } },
	];
}

function demoAgendaEntries(state, user) {
	return state.agenda.map((entry, index) => ({
		id: `demo-agenda-${index}`,
		title: entry.title,
		subject: entry.subject || "Demostración",
		type: "task",
		dueDate: demoTodayKey(),
		dueTime: "",
		notes: "Entrada ficticia de demostración.",
		link: "",
		done: 0,
		mine: true,
		personal: true,
		doneable: true,
		canDelete: true,
		canVerify: false,
		canSeeReports: false,
		reports: 0,
		reportList: [],
		author: user.username,
		authorRole: user.role,
		status: "open",
		locked: false,
		concurso: false,
		slug: "",
	}));
}

function demoHistoryItems(state) {
	return state.activity.map((item, index) => ({
		id: `demo-hist-${index}`,
		at: demoIsoForActivity(item.at),
		url: item.kind === "game" ? "" : item.target === "biblioteca.demo" ? "https://biblioteca.example/" : `https://${String(item.target || "").replace(/\s+/g, "-").toLowerCase()}.example/`,
		game: item.kind === "game" ? "Juego de prueba" : "",
		query: item.kind === "web" ? "búsqueda ficticia" : "",
	}));
}

function demoMonitorSnapshot(user, state) {
	const users = demoUsersList(user, state)
		.slice(0, 3)
		.map((entry) => ({
			username: entry.username,
			role: entry.role,
			icon: null,
			online: true,
			lastActiveAt: entry.lastActiveAt,
			lastSeenAt: entry.lastSeenAt,
			createdAt: entry.createdAt,
			ips: ["192.0.2.10"],
			sessions: 1,
			streams: [],
			currentUrl: "https://aula.example/",
			currentGame: "",
			canKick: false,
		}));
	return {
		generatedAt: new Date().toISOString(),
		stats: { online: users.length, sessions: users.length, streams: 0, recent: state.activity.length },
		users,
		recent: state.activity.map((item) => ({
			at: demoIsoForActivity(item.at),
			username: "alumno.demo",
			url: String(item.target || ""),
			game: item.kind === "game" ? String(item.target || "") : "",
		})),
	};
}

function demoSettingsFull() {
	const settings = JSON.parse(JSON.stringify(SETTINGS_DEFAULTS));
	settings.revision = "sandbox";
	settings.quickLinks = [{ label: "Aula ficticia", url: "https://aula.example/" }];
	settings.blockedSites = [];
	settings.allowedSites = [];
	return settings;
}

function demoReport(user) {
	return {
		id: "demo-report",
		createdAt: new Date().toISOString(),
		createdBy: user.username,
		type: "qa",
		severity: "media",
		area: "Cabecera",
		title: "Informe de ejemplo",
		description: "Descripción ficticia para probar el formulario.",
		steps: "Pasos de ejemplo.",
		expected: "Comportamiento esperado.",
		actual: "Comportamiento actual.",
		url: "https://aula.example/",
		browser: "Navegador ficticio",
		status: "open",
		adminNote: "",
	};
}

function demoConcursoState(user, state) {
	return {
		name: "Torneo Pvp",
		status: "closed",
		statusLabel: "Cerrado",
		joined: false,
		canJoin: false,
		champion: null,
		currentMatch: null,
		matches: [],
		participants: demoUsersList(user, state).map((entry) => ({ username: entry.username, role: entry.role })),
		participantCount: demoUsersList(user, state).length,
		format: { bestOf: 3, roundMinutes: 5 },
		schedule: { calendar: [] },
		live: { available: false, events: [] },
		comments: [],
		demo: false,
		isStaff: false,
		canVar: false,
		canManage: false,
	};
}

function demoQuota() {
	return { used: 0, limit: 5368709120, exempt: false, remaining: 5368709120, maxFileBytes: 262144000 };
}

function demoLocalifyTracks(user) {
	const now = new Date().toISOString();
	return [{
		id: "demo-track-1",
		owner: user.username,
		mine: true,
		shared: false,
		global: false,
		sharedWithUsers: [],
		sharedWithGroups: [],
		title: "Canción de prueba",
		artist: "Artista Ficticio",
		album: "Álbum Demo",
		folder: "Local",
		path: "Canción de prueba.mp3",
		duration: 0.5,
		size: 8000,
		estimatedSize: 8000,
		status: "ready",
		error: "",
		fingerprint: "demo-fingerprint",
		sourceKey: "demo-source",
		public: false,
		publicUrl: "",
		cover: "",
		hasLyrics: false,
		stream: "/api/localify/tracks/demo-track-1/stream",
		createdAt: now,
		updatedAt: now,
		moderation: false,
	}];
}

const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");

function silentWavBuffer() {
	const rate = 8000;
	const samples = Math.floor(rate / 2);
	const dataSize = samples * 2;
	const buf = Buffer.alloc(44 + dataSize);
	buf.write("RIFF", 0);
	buf.writeUInt32LE(36 + dataSize, 4);
	buf.write("WAVEfmt ", 8);
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20);
	buf.writeUInt16LE(1, 22);
	buf.writeUInt32LE(rate, 24);
	buf.writeUInt32LE(rate * 2, 28);
	buf.writeUInt16LE(2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write("data", 36);
	buf.writeUInt32LE(dataSize, 40);
	return buf;
}

const SILENT_WAV = silentWavBuffer();

function noticeFromQuery(req) {
	const ok = String(req?.query?.ok || "");
	if (ok === "sandbox") return "Acción simulada en el entorno de prueba. No se ha modificado nada real.";
	return ok;
}

function applyAction(user, state, values) {
	const action = String(values.action || "");
	const addAudit = (text) => {
		state.audit.push({
			at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
			actor: user.username,
			action: action || "acción simulada",
			detail: text,
		});
		if (state.audit.length > 200) state.audit.splice(0, state.audit.length - 200);
	};
	const pushMessage = (channel, text) => {
		state.messages.push({
			id: `m${Date.now().toString(36)}`,
			channel,
			from: user.username,
			text,
			at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
		});
		if (state.messages.length > 200) state.messages.splice(0, state.messages.length - 200);
	};
	switch (action) {
		case "send_message": {
			const channel = values.channel === "soporte" ? "soporte" : "general";
			const text = String(values.text || "").trim().slice(0, 400);
			if (!text) return "Escribe un mensaje ficticio antes de enviarlo.";
			pushMessage(channel, text);
			addAudit(`mensaje ficticio en ${channel}`);
			return "Mensaje ficticio enviado solo a este sandbox.";
		}
		case "create_user": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite crear usuarios ficticios.";
			const name = String(values.username || "").trim().slice(0, 24);
			if (!/^[A-Za-z0-9._-]{2,24}$/.test(name)) {
				return "El usuario ficticio debe tener entre 2 y 24 caracteres válidos.";
			}
			if (
				name.toLowerCase() === user.username.toLowerCase() ||
				state.users.some((entry) => entry.username.toLowerCase() === name.toLowerCase())
			) {
				return "Ese usuario ficticio ya existe.";
			}
			const allowedRoles = new Set(["user", "moderator", "designer", "pentester", "qa", "admin"]);
			const role = allowedRoles.has(String(values.role || "")) ? String(values.role) : "user";
			const roles = role === "user" ? ["user"] : [role];
			state.users.push({
				username: name,
				role,
				roles,
				group: "Grupo Demo",
				blocked: false,
				note: "Creado en modo prueba",
			});
			if (state.users.length > 100) state.users.splice(0, state.users.length - 100);
			addAudit(`usuario ficticio creado: ${name}`);
			return `Usuario ficticio ${name} creado. No se ha creado ninguna cuenta real.`;
		}
		case "toggle_block": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite bloquear usuarios ficticios.";
			const target = state.users.find(
				(entry) =>
					entry.username.toLowerCase() === String(values.target || "").toLowerCase(),
			);
			if (!target) return "Usuario ficticio no encontrado.";
			target.blocked = !target.blocked;
			addAudit(`${target.blocked ? "bloqueo" : "desbloqueo"} ficticio de ${target.username}`);
			return `${target.username} ${target.blocked ? "bloqueado" : "desbloqueado"} solo en la simulación.`;
		}
		case "delete_user": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite eliminar usuarios ficticios.";
			const before = state.users.length;
			state.users = state.users.filter(
				(entry) =>
					entry.username.toLowerCase() !== String(values.target || "").toLowerCase(),
			);
			if (state.users.length === before) return "Usuario ficticio no encontrado.";
			addAudit(`usuario ficticio eliminado: ${String(values.target || "")}`);
			return "Usuario ficticio eliminado del sandbox. Ninguna cuenta real se ha tocado.";
		}
		case "dismiss_alert": {
			const alert = state.alerts.find((entry) => entry.id === String(values.id || ""));
			if (!alert) return "Alerta ficticia no encontrada.";
			alert.status = "descartada";
			addAudit(`alerta ficticia descartada: ${alert.id}`);
			return "Alerta ficticia descartada. La seguridad real no se ha modificado.";
		}
		case "save_settings": {
			state.settings.chatEnabled = Boolean(values.chatEnabled);
			state.settings.gamesEnabled = Boolean(values.gamesEnabled);
			state.settings.activityEnabled = Boolean(values.activityEnabled);
			state.settings.maintenanceMode = Boolean(values.maintenanceMode);
			state.settings.quarantineMode = Boolean(values.quarantineMode);
			addAudit("ajustes ficticios guardados");
			return "Ajustes ficticios guardados. La configuración real de la app no se ha modificado.";
		}
		case "fake_password":
			addAudit("cambio de contraseña simulado");
			return "Cambio de contraseña simulado. Tu contraseña real no se ha modificado.";
		case "fake_jev":
			addAudit("evaluación Jev simulada");
			return "Evaluación simulada: no se ha enviado ningún dato real a Jev ni se ha ejecutado el repaso real.";
		case "fake_system":
			addAudit("acción de sistema simulada");
			return "Acción de sistema simulada. No se ha ejecutado ningún comando ni se ha accedido al servidor.";
		case "demo_game":
			addAudit("partida ficticia simulada");
			return "Partida ficticia completada. No se ha conectado a ningún juego ni servidor real.";
		case "add_agenda": {
			const title = String(values.title || "").trim().slice(0, 80);
			if (!title) return "Indica un título ficticio.";
			state.agenda.push({
				title,
				date: String(values.date || "Mañana").trim().slice(0, 40) || "Mañana",
				subject: "Demostración",
				type: "Tarea",
			});
			if (state.agenda.length > 100) state.agenda.splice(0, state.agenda.length - 100);
			addAudit(`evento ficticio añadido: ${title}`);
			return "Evento ficticio añadido a la agenda del sandbox.";
		}
		case "add_bookmark": {
			const name = String(values.name || "").trim().slice(0, 60);
			const url = String(values.url || "").trim().slice(0, 120);
			if (!name || !url) return "Indica nombre y URL ficticia.";
			state.bookmarks.push({ name, url, note: "Ficticio" });
			if (state.bookmarks.length > 100) state.bookmarks.splice(0, state.bookmarks.length - 100);
			addAudit(`favorito ficticio añadido: ${name}`);
			return "Favorito ficticio añadido. No se ha guardado en la app real.";
		}
		default:
			addAudit("acción genérica simulada");
			return "Acción simulada en el entorno de prueba. No se ha modificado nada real.";
	}
}

function renderSandboxPage(req, user, state, path) {
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	const fullUser = demoUserFull(user);
	const notice = noticeFromQuery(req);
	const errorFor = (status, title, message) => errorPage({ status, title, message, user: fullUser });
	const forbidden = (section) => errorPage({ status: 403, title: "Acceso restringido", message: `Tu rol de prueba no tiene permiso para ${section}.`, user: fullUser });
	const safePath = String(path || "/");
	const staff = isStaffRole(roles);
	const admin = isAdminRole(roles);
	const demoGroup = DEMO_GROUP;
	const demoGroups = [demoGroup];

	if (safePath === "/" || safePath === "/index.html") {
		// La landing real la sirve el passthrough de app.js; esto es respaldo.
		return overviewPage({ user: fullUser, data: { stats: {}, actions: [], recent: [], status: {} } });
	}
	if (safePath === "/chat" || safePath.startsWith("/chat/")) {
		const channel = String(req.query?.channel || "general");
		const messages = demoMappedMessages(state, user, channel);
		return chatPage({
			user: fullUser,
			settings: demoChatSettings(),
			messages,
			pinned: [],
			readSeq: messages.length,
			readSeqs: {},
			hasMore: false,
			latestSeq: messages.length,
			revision: 1,
			online: demoOnlineNames().length,
			onlineUsers: demoOnlineNames(),
			channels: demoChannels(user),
			currentChannel: channel,
			users: demoUsersList(user, state),
			friends: [],
			incomingRequests: [],
			outgoingRequests: [],
			requestableUsers: demoUsersList(user, state).filter((entry) => entry.username.toLowerCase() !== user.username.toLowerCase()),
			canModerate: staff,
			canDelete: staff,
			notice,
			error: "",
		});
	}
	if (safePath === "/games" || safePath === "/games/") {
		return gamesPage({
			user: fullUser,
			games: listGames().filter((game) => !game.creatorOnly && game.id !== "proxyhub"),
			bests: {},
			rankings: {},
			group: demoGroupFor(user, state),
			groups: admin ? demoGroups : [],
			canPickGroup: admin,
			notice,
			error: "",
		});
	}
	if (safePath.startsWith("/games/play/")) {
		const id = decodeURIComponent(safePath.slice("/games/play/".length).split("/")[0] || "");
		const game = getGame(id);
		if (!game || game.creatorOnly || game.id === "proxyhub") return errorFor(404, "Juego no encontrado", "Ese juego no existe en el entorno de prueba.");
		return gamePage({ user: fullUser, game, best: null, ranking: [], group: demoGroupFor(user, state), privateAccess: false, concursoAccess: false });
	}
	if (safePath === "/games/credits") {
		return gamesCreditsPage({ user: fullUser, games: listGames().filter((game) => !game.creatorOnly && game.id !== "proxyhub") });
	}
	if (safePath === "/agenda") {
		return agendaPage({
			user: fullUser,
			group: demoGroupFor(user, state),
			groups: admin ? demoGroups : [],
			entries: demoAgendaEntries(state, user),
			subjects: ["Matemáticas", "Demostración"],
			types: [],
			filters: {},
			memberCount: demoUsersList(user, state).length,
			concursoEntries: [],
			notice,
			error: "",
		});
	}
	if (safePath === "/history") {
		const items = demoHistoryItems(state);
		return historyPage({ user: fullUser, activity: items, total: items.length, page: 1, pages: 1, search: "", type: "", fromDate: "", toDate: "", canClear: false, notice, error: "" });
	}
	if (safePath === "/bookmarks") {
		return bookmarksPage({
			user: fullUser,
			bookmarks: state.bookmarks.map((bookmark, index) => ({ id: `demo-bm-${index}`, label: bookmark.name, url: bookmark.url, createdAt: new Date().toISOString() })),
			notice,
			error: "",
		});
	}
	if (safePath === "/localify" || safePath.startsWith("/localify/")) {
		return localifyPage(fullUser);
	}
	if (safePath === "/vault") {
		return vaultPage({ user: fullUser });
	}
	if (safePath === "/account" || safePath.startsWith("/account/")) {
		return accountPage({
			user: fullUser,
			sessions: [{ id: "sandbox-session", username: user.username, createdAt: new Date().toISOString(), lastActiveAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), ip: "192.0.2.1", userAgent: "Sandbox", canRevoke: false }],
			currentId: "sandbox-session",
			allowPasswordChange: true,
			mfa: { enabled: false },
			group: demoGroupFor(user, state)?.name || "",
			forced: false,
			notice,
			error: "",
			usage: { enabled: false, optOut: false, top: [] },
			shortcuts: null,
			push: { enabled: false, publicKey: "", subscriptions: [], notify: {} },
		});
	}
	if (safePath === "/welcome") {
		return groupOnboardingPage({ user: fullUser, groups: demoGroups, next: "/", error: req.query?.error === "invalid" ? "Ese grupo ya no existe. Elige otro." : "" });
	}
	if (safePath.startsWith("/u/")) {
		const name = decodeURIComponent(safePath.slice(3).split("/")[0] || "");
		const target = demoUsersList(user, state).find((entry) => entry.username.toLowerCase() === name.toLowerCase()) || demoUserFull({ username: name || "alumno.demo", role: "user", roles: ["user"], group: "1rA" });
		return profilePage({ user: fullUser, target, groupName: target.group || "", online: true, isSelf: target.username.toLowerCase() === user.username.toLowerCase() });
	}
	if (safePath === "/invites") {
		const canInvite = ["creator", "admin", "moderator"].includes(fullUser.role) || roles.some((role) => ["creator", "admin", "moderator"].includes(role));
		if (!canInvite) return forbidden("invitaciones");
		return invitesPage({
			user: fullUser,
			invites: [{ id: "demo-invite", status: "active", createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), uses: 0, maxUses: 1, usedBy: [] }],
			newLink: "",
			notice,
			error: "",
		});
	}
	if (safePath === "/reports" || safePath.startsWith("/reports/")) {
		if (!isReportsRole(roles) && !hasRole(roles, "designer") && !hasRole(roles, "pentester") && !hasRole(roles, "qa"))
			return forbidden("informes");
		return reportsPage({ user: fullUser, reports: [demoReport(user)], notice, error: "", browser: "" });
	}
	if (safePath === "/design" || safePath === "/pentest" || safePath === "/qa") {
		const tool = safePath.slice(1);
		if (!hasRole(roles, tool === "design" ? "designer" : tool) && !admin)
			return forbidden(`herramienta ${tool}`);
		return specialistWorkspacePage({ user: fullUser, tool: tool === "design" ? "designer" : tool, reports: [demoReport(user)], security: { open: 2, bots: 1, banned: 0, last24h: 3 }, notice, error: "" });
	}
	if (safePath === "/concurso" || safePath === "/torneo") {
		return concursoPage({ user: fullUser, state: demoConcursoState(user, state), notice: "", error: "" });
	}
	if (safePath === "/admin" || safePath === "/admin/users") {
		if (!staff) return forbidden("administración");
		return adminPage({ user: fullUser, users: demoUsersList(user, state), counts: {}, canManage: fullUser.role === "creator", blockTemplates: [], groups: demoGroups, notice, error: "" });
	}
	if (safePath === "/admin/overview") {
		if (!admin) return forbidden("el resumen");
		return overviewPage({
			user: fullUser,
			data: {
				stats: { users: demoUsersList(user, state).length, online: 2, sessions: 2, alerts: 2, requests: 0, invites: 1, backups: 0, reports: 1, requestsPerMinute: 0, streams: 0 },
				actions: [],
				recent: demoHistoryItems(state).map((item) => ({ username: "alumno.demo", at: item.at, url: item.url, game: item.game })),
				status: {},
			},
		});
	}
	if (safePath.startsWith("/admin")) {
		if (!staff) return forbidden("administración");
		if (safePath === "/admin/monitor") return monitorPage({ user: fullUser, snapshot: demoMonitorSnapshot(user, state) });
		if (safePath === "/admin/security") {
			return securityPage({
				user: fullUser,
				alerts: state.alerts.map((alert) => ({ ...alert, username: alert.user, createdAt: demoIsoToday("09:00"), jev: { status: "ok", attackProbability: 0.2, normalProbability: 0.8, at: demoIsoToday("09:05") } })),
				jevStatus: {},
				jevFailures: [],
				bans: [],
				summary: {},
				currentIp: "192.0.2.1",
				currentDevice: "",
				quarantineAttempts: [],
				includeDismissed: false,
				userReview: null,
				notice,
				error: "",
			});
		}
		if (safePath === "/admin/security/review") {
			const demoDay = {
				date: demoTodayKey(),
				finishedAt: new Date().toISOString(),
				usage: { requests: 3, inputTokens: 100, outputTokens: 50 },
				users: Object.fromEntries(demoUsersList(user, state).map((entry, index) => [entry.username, index === 0 ? { status: "ok", dangerProbability: 0.05, risk: 0, labels: [], classification: "normal", at: new Date().toISOString() } : { status: "ok", dangerProbability: 0.4, risk: 1, labels: ["juega"], classification: "unclear", at: new Date().toISOString() }])),
			};
			return userReviewPage({ user: fullUser, date: demoTodayKey(), availableDates: [demoTodayKey()], day: demoDay, status: {}, users: demoUsersList(user, state), notice, error: "" });
		}
		if (safePath.startsWith("/admin/security/alerts/")) {
			const alert = state.alerts[0] || { id: "a1", kind: "alerta de ejemplo", user: "alumno.demo", ip: "192.0.2.10", reasons: [], score: 1, status: "abierta" };
			return securityAlertPage({ user: fullUser, alert: { ...alert, username: alert.user, createdAt: demoIsoToday("09:00"), jev: { status: "ok", attackProbability: 0.2, normalProbability: 0.8, at: demoIsoToday("09:05") } } });
		}
		if (safePath === "/admin/activity") {
			return activityPage({ user: fullUser, users: demoUsersList(user, state), counts: {}, activity: demoHistoryItems(state).map((item) => ({ ...item, username: "alumno.demo" })), filter: "", search: "", matchedUsers: [], notice, retention: 0, activityEnabled: true, canManage: admin, protectedHistory: [], error: "" });
		}
		if (safePath === "/admin/audit") {
			return auditPage({ user: fullUser, events: state.audit.map((item) => ({ at: demoIsoToday(item.at?.slice(0, 5) || "09:00"), actor: item.actor, action: item.action, detail: item.detail })), users: demoUsersList(user, state), actions: ["inicio", "ajuste"], filters: {}, canManage: admin, canClear: false, integrity: { ok: true, count: state.audit.length }, notice });
		}
		if (safePath === "/admin/sessions") {
			return sessionsPage({ user: fullUser, users: demoUsersList(user, state), sessions: [{ id: "sandbox-session", username: user.username, ip: "192.0.2.1", userAgent: "Sandbox", createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), canRevoke: false }], filter: "", currentId: "sandbox-session", notice, error: "" });
		}
		if (safePath === "/admin/traffic") {
			return trafficPage({ user: fullUser, snapshot: { generatedAt: new Date().toISOString(), http: { recent: [], requestsPerSecond: 0, lastMinute: 0, activeUsers: 1, statusCounts: {}, topPaths: [] }, wisp: { hosts: [], streams: [], activeStreams: 0, bytesIn: 0, bytesOut: 0 } }, sessions: 1, security: { open: 2 } });
		}
		if (safePath === "/admin/settings") {
			return settingsPage({ user: fullUser, settings: demoSettingsFull(), notice, error: "", adblock: { count: 0, updatedAt: "" }, supportAi: { keyConfigured: false, model: "hy4-flash", jevModel: "jev-1.14", codeAccess: "all", usage: { total: {} } } });
		}
		if (safePath === "/admin/system") {
			return systemPage({
				user: fullUser,
				stats: { disk: { total: 0, used: 0, free: 0 }, uptime: 0, load: [0, 0, 0], memTotal: 0, memFree: 0, platform: "sandbox", arch: "", hostname: "demo-sandbox.local", version: "sandbox" },
				services: { webproxy: "active", "webproxy-storage-watch": "active", haproxy: "active" },
				funnel: {},
				counts: {},
				url: "https://raspi-eric.tail41ccf3.ts.net:8443",
				backups: [],
				nodes: {
					app: { hostname: "demo-sandbox.local", address: "192.0.2.1", platform: "sandbox", arch: "", uptime: 0, load: [0, 0, 0], memTotal: 0, memFree: 0, version: "sandbox", disk: { total: 0, used: 0, free: 0 } },
					data: { hostname: "demo", source: "sandbox", mountpoint: "/sandbox", online: true, disk: { total: 0, used: 0, free: 0 } },
					worker: { hostname: "PC", online: false },
				},
				notice,
				error: "",
			});
		}
		if (safePath === "/admin/system/files") {
			return systemFilesPage({ user: fullUser, files: [], path: "/sandbox", notice, error: "" });
		}
		if (safePath === "/admin/reports") {
			if (fullUser.role !== "creator") return forbidden("informes de administración");
			return adminReportsPage({ user: fullUser, reports: [demoReport(user)], status: "", notice, error: "" });
		}
		if (safePath.startsWith("/admin/reports/")) {
			if (fullUser.role !== "creator") return forbidden("informes de administración");
			return adminReportDetailPage({ user: fullUser, report: demoReport(user), notice, error: "" });
		}
		if (safePath === "/admin/announcements") {
			if (!admin) return forbidden("anuncios");
			return announcementsPage({ user: fullUser, announcements: [{ id: "demo-ann", title: "Anuncio de ejemplo", html: "<p>Contenido ficticio.</p>", author: user.username, active: true, createdAt: new Date().toISOString() }], editing: null, notice, error: "" });
		}
		if (safePath === "/admin/requests") {
			return requestsPage({ user: fullUser, requests: [{ id: "demo-req", username: "alumno.demo", host: "aula.example", reason: "Ejemplo ficticio", createdAt: new Date().toISOString(), status: "pending" }], status: "pending", canManage: admin });
		}
		if (safePath === "/admin/stats") {
			return usagePage({ user: fullUser, snapshot: { features: [], pages: [], users: [] }, days: 30, notice, error: "" });
		}
		if (safePath === "/admin/usage") {
			return usagePage({ user: fullUser, snapshot: { features: [], pages: [], users: [] }, days: 30, notice, error: "" });
		}
		if (safePath === "/admin/logs") {
			return adminLogsPage({ user: fullUser, unit: "webproxy", lines: 200, output: "[sandbox] Sin acceso a logs reales.\n[sandbox] Todo es ficticio.", error: "" });
		}
		if (safePath === "/admin/schedules") {
			if (!admin) return forbidden("programación");
			return schedulesPage({ user: fullUser, jobs: [{ id: "demo-job", type: "maintenance", start: new Date(Date.now() + 86400000).toISOString(), end: new Date(Date.now() + 90000000).toISOString(), createdBy: user.username }], notice, error: "" });
		}
		if (safePath === "/admin/templates") {
			if (!admin) return forbidden("plantillas");
			return templatesPage({ user: fullUser, blockTemplates: [{ id: "demo-block", label: "Bloqueo de ejemplo", text: "Cuenta bloqueada por seguridad (ejemplo)." }], notesTemplates: [], notice, error: "" });
		}
		if (safePath === "/admin/tokens") {
			if (!admin) return forbidden("tokens");
			return tokensPage({ user: fullUser, tokens: [], currentSessionId: "", notice, error: "" });
		}
		if (safePath === "/admin/agenda") {
			return agendaPage({ user: fullUser, group: demoGroupFor(user, state), groups: demoGroups, entries: demoAgendaEntries(state, user), subjects: [], types: [], filters: {}, memberCount: demoUsersList(user, state).length, concursoEntries: [], notice, error: "" });
		}
		if (safePath === "/admin/error-preview") {
			return errorPage({ status: 500, user: fullUser, previewCodes: [403, 404, 500] });
		}
		if (safePath.startsWith("/admin/groups/")) {
			return groupPanelPage({ user: fullUser, group: demoGroup, members: demoUsersList(user, state), sessions: [], onlineUsers: demoOnlineNames(), activity: [], groups: demoGroups, canEditRules: admin, notice, error: "" });
		}
		return errorFor(404, "Sección no encontrada", "Esta sección no existe en el entorno de prueba.");
	}
	return errorFor(404, "Página no encontrada", "Esta ruta no existe en el entorno de prueba.");
}

async function handleSandbox(req, res, { user = {} } = {}) {
	const username = String(user.username || "prueba");
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role || "user"];
	const sandboxUser = {
		username,
		role: String(user.role || roles[0] || "user"),
		roles,
		group: String(user.group || ""),
	};
	const state = getState(username);
	if (state.demoGroupName) sandboxUser.group = state.demoGroupName;
	const path = String(req.path || "/").slice(0, 300);
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.setHeader("X-Frame-Options", "SAMEORIGIN");
	res.setHeader("Referrer-Policy", "no-referrer");
	res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
	res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
	res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
	res.setHeader(
		"Content-Security-Policy",
		"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
	);
	const method = String(req.method || "GET").toUpperCase();
	if (path === "/healthz") {
		res.type("text/plain").send("ok");
		return;
	}
	if (path === "/logout") {
		res.redirect(303, "/login");
		return;
	}
	if (method !== "GET" && method !== "HEAD" && method !== "POST") {
		res.status(405).json({ ok: false, sandbox: true, error: "method_not_allowed" });
		return;
	}
	if (method === "POST" && !sameOrigin(req)) {
		res.status(403).json({ ok: false, sandbox: true, error: "origen_no_valido" });
		return;
	}
	if (method === "POST") {
		const raw = await readBody(req);
		const values = parseBody(req, raw);
		if (path === "/sandbox/action") {
			state.flash = applyAction(sandboxUser, state, values);
			res.redirect(303, safeReturn(values.return || "/"));
			return;
		}
		const wantsHtml = String(req.headers.accept || "").includes("text/html");
		const htmlRedirect = () => {
			let target = safeReturn(values.next || "");
			if (target === "/") {
				try {
					const ref = new URL(req.headers.referer || "");
					if (ref.pathname && ref.pathname !== path) target = ref.pathname + ref.search;
				} catch {}
			}
			const sep = target.includes("?") ? "&" : "?";
			res.redirect(303, `${target}${sep}ok=sandbox`);
		};
		if (path === "/api/chat/messages") {
			const text = String(values.text || "").trim().slice(0, 1000);
			if (!text) {
				res.status(400).json({ error: "empty", sandbox: true });
				return;
			}
			const channel = String(values.channel || "general").slice(0, 64);
			state.messages.push({
				id: `m${Date.now().toString(36)}`,
				channel,
				from: sandboxUser.username,
				text,
				at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
			});
			if (state.messages.length > 200) state.messages.splice(0, state.messages.length - 200);
			const mapped = demoMappedMessages(state, sandboxUser, channel).at(-1);
			res.status(201).json({ ok: true, sandbox: true, simulated: true, message: mapped });
			return;
		}
		if (path === "/api/vault/init") {
			state.vaultCipher = {
				configured: true,
				salt: String(values.salt || ""),
				checkIv: String(values.checkIv || ""),
				checkCiphertext: String(values.checkCiphertext || ""),
				entries: state.vaultCipher?.entries || [],
			};
			res.status(201).json({ ok: true, sandbox: true, vault: { configured: true } });
			return;
		}
		if (path === "/api/vault/entries") {
			if (!state.vaultCipher) state.vaultCipher = { configured: true, salt: "", checkIv: "", checkCiphertext: "", entries: [] };
			const entries = state.vaultCipher.entries || (state.vaultCipher.entries = []);
			const entry = {
				id: String(values.id || `demo-${Date.now()}`),
				iv: String(values.iv || ""),
				ciphertext: String(values.ciphertext || ""),
				updatedAt: new Date().toISOString(),
			};
			if (entry.id.length > 64 || entry.iv.length > 32 || entry.ciphertext.length > 24 * 1024) {
				res.status(400).json({ error: "invalid-entry", sandbox: true });
				return;
			}
			const idx = entries.findIndex((item) => item.id === entry.id);
			if (idx >= 0) entries[idx] = entry;
			else if (entries.length >= 500) {
				res.status(400).json({ error: "limit", sandbox: true });
				return;
			} else entries.push(entry);
			res.status(201).json({ ok: true, sandbox: true, entry });
			return;
		}
		if (path.startsWith("/api/vault/entries/") && path.endsWith("/delete")) {
			const id = decodeURIComponent(path.split("/")[4] || "");
			if (state.vaultCipher) {
				state.vaultCipher.entries = (state.vaultCipher.entries || []).filter((entry) => entry.id !== id);
			}
			res.json({ ok: true, sandbox: true });
			return;
		}
		if (path === "/api/vault/reset") {
			state.vaultCipher = { configured: false, salt: "", checkIv: "", checkCiphertext: "", entries: [] };
			res.json({ ok: true, sandbox: true });
			return;
		}
		if (path === "/api/account/group") {
			const rawNext = safeReturn(values.next || "/");
			const next = rawNext === "/welcome" || rawNext.startsWith("/welcome?") ? "/" : rawNext;
			if (String(values.action || "") === "skip") {
				state.groupOnboarded = true;
				res.redirect(303, next);
				return;
			}
			const course = String(values.curso || "").trim();
			const letter = String(values.letra || "").trim().toUpperCase();
			const groupId = String(values.group || "").trim();
			let groupName = "";
			if (groupId === "demo-group") groupName = state.demoGroupName || DEMO_GROUP.name;
			else if (course && /^[A-F]$/.test(letter)) groupName = `${course}${letter}`;
			if (!groupName) {
				res.redirect(303, `/welcome?error=invalid&next=${encodeURIComponent(next)}`);
				return;
			}
			state.demoGroupName = groupName;
			state.groupOnboarded = true;
			state.audit.push({
				at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
				actor: sandboxUser.username,
				action: "group.self",
				detail: groupName,
			});
			res.redirect(303, next);
			return;
		}
		if (path.startsWith("/api/")) {
			if (wantsHtml) {
				htmlRedirect();
				return;
			}
			res.status(200).json({
				ok: true,
				sandbox: true,
				simulated: true,
				message:
					"Acción simulada en el entorno de prueba. No se ha modificado nada real.",
			});
			return;
		}
		htmlRedirect();
		return;
	}
	if (path.startsWith("/api/")) {
		const startSse = (eventName, payloadFn, intervalMs = 1000) => {
			res.status(200).set({
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache, no-store, must-revalidate",
				Connection: "keep-alive",
				"X-Accel-Buffering": "no",
			});
			if (typeof res.flushHeaders === "function") res.flushHeaders();
			res.write("retry: 2000\n\n");
			const send = () => {
				try {
					res.write(`event: ${eventName}\ndata: ${JSON.stringify(payloadFn())}\n\n`);
				} catch {}
			};
			send();
			const timer = setInterval(send, intervalMs);
			timer.unref?.();
			const cleanup = () => clearInterval(timer);
			req.on("close", cleanup);
			res.on("close", cleanup);
		};
		if (path === "/api/session/events") {
			res.status(200).set({
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache, no-store, must-revalidate",
				Connection: "keep-alive",
				"X-Accel-Buffering": "no",
			});
			if (typeof res.flushHeaders === "function") res.flushHeaders();
			res.write("retry: 2000\n\n");
			const timer = setInterval(() => {
				try { res.write(": ping\n\n"); } catch {}
			}, 25000);
			timer.unref?.();
			const cleanup = () => clearInterval(timer);
			req.on("close", cleanup);
			res.on("close", cleanup);
			return;
		}
		if (path === "/api/admin/monitor/stream") {
			if (!isAdminRole(roles)) {
				res.status(403).json({ error: "forbidden", sandbox: true });
				return;
			}
			startSse("monitor", () => demoMonitorSnapshot(sandboxUser, state), 1000);
			return;
		}
		if (path === "/api/me") {
			res.json({
				username: sandboxUser.username,
				role: sandboxUser.role,
				roles,
				testUser: true,
				sandbox: true,
				mustChangePassword: false,
				icon: null,
				blockedSites: [],
				schedule: null,
			});
			return;
		}
		if (path === "/api/config") {
			res.json({
				sandbox: true,
				language: "es",
				features: {
					chat: true,
					games: true,
					agenda: true,
					bookmarks: true,
					history: true,
					vault: true,
					invites: true,
					reports: true,
				},
				blockedSites: [],
				allowedSites: [],
				accessMode: "allow",
			});
			return;
		}
		if (path === "/api/chat/channels") {
			res.json({ sandbox: true, channels: demoChannels(sandboxUser), online: demoOnlineNames(), onlineIcons: {} });
			return;
		}
		if (path === "/api/chat/messages") {
			const channel = String(req.query?.channel || "general");
			const after = Math.max(0, Number.parseInt(String(req.query?.after || "0"), 10) || 0);
			const mapped = demoMappedMessages(state, sandboxUser, channel);
			res.json({
				sandbox: true,
				messages: mapped.filter((message) => message.seq > after),
				pinned: [],
				revision: "sandbox-1",
				reset: false,
				readSeqs: {},
				typing: [],
				online: demoOnlineNames(),
				onlineIcons: {},
				canModerate: isStaffRole(roles),
				allowUserDelete: false,
				maxLength: 1000,
				currentUser: sandboxUser.username,
				unread: 0,
				latestSeq: mapped.length,
				hasMore: false,
			});
			return;
		}
		if (path === "/api/announcements/unseen") {
			res.json({ items: [] });
			return;
		}
		if (path === "/api/screen/presence") {
			res.json({ watch: null, targets: [], online: [] });
			return;
		}
		if (path === "/api/localify/tracks") {
			res.json({ tracks: demoLocalifyTracks(sandboxUser), quota: demoQuota() });
			return;
		}
		if (path === "/api/localify/quota") {
			res.json(demoQuota());
			return;
		}
		if (path === "/api/localify/share-options") {
			res.json({
				friends: demoOnlineNames().map((name) => ({ username: name, icon: null })),
				groups: [{ id: DEMO_GROUP.id, name: DEMO_GROUP.name }],
			});
			return;
		}
		if (/^\/api\/localify\/tracks\/[^/]+\/stream$/.test(path)) {
			res.set("Content-Type", "audio/wav");
			res.set("Content-Length", String(SILENT_WAV.length));
			res.send(SILENT_WAV);
			return;
		}
		if (/^\/api\/localify\/tracks\/[^/]+\/cover$/.test(path)) {
			res.set("Content-Type", "image/png");
			res.send(TINY_PNG);
			return;
		}
		if (path === "/api/vault") {
			const vc = state.vaultCipher;
			if (!vc?.configured) {
				res.json({ configured: false, entries: [] });
				return;
			}
			res.json({ configured: true, salt: vc.salt || "", check: { iv: vc.checkIv || "", ciphertext: vc.checkCiphertext || "" }, entries: vc.entries || [] });
			return;
		}
		if (path === "/api/eaglercraft/snapshot") {
			res.json({ empty: true });
			return;
		}
		if (path === "/api/eaglercraft/snapshot/meta") {
			res.json({ empty: true, deletedWorlds: [] });
			return;
		}
		if (path === "/api/admin/monitor") {
			res.json(demoMonitorSnapshot(sandboxUser, state));
			return;
		}
		if (path.startsWith("/api/search")) {
			res.json({ results: [], hits: [] });
			return;
		}
		res.json({
			ok: true,
			sandbox: true,
			simulated: true,
			message:
				"Datos ficticios del entorno de prueba. No hay acceso a datos reales.",
			data: [],
		});
		return;
	}

	if (path === "/sandbox/action") {
		res.redirect(303, "/");
		return;
	}
	if (path === "/welcome" && state.groupOnboarded) {
		const target = safeReturn(String(req.query?.next || "/"));
		res.redirect(303, target === "/welcome" ? "/" : target);
		return;
	}
	const html = renderSandboxPage(req, sandboxUser, state, path === "/index.html" ? "/" : path);
	state.flash = "";
	if (method === "HEAD") {
		res.type("html").send("");
		return;
	}
	res.type("html").send(html);
}

export function handleSandboxRequest(req, res, options = {}) {
	try {
		handleSandbox(req, res, options).catch((error) => {
			console.error("[sandbox] error:", error?.message || error);
			if (!res.headersSent) {
				res.status(500).type("text/plain").send("Error interno del entorno de prueba.");
			} else {
				try {
					res.end();
				} catch {}
			}
		});
	} catch (error) {
		console.error("[sandbox] error:", error?.message || error);
		if (!res.headersSent) {
			res.status(500).type("text/plain").send("Error interno del entorno de prueba.");
		}
	}
}
