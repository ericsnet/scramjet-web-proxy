import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { getSettings } from "./settings.js";
import { readSongFromBuffer, enrichSongMetadata } from "./songs.js";
import { getUser } from "./auth.js";
import { hasCapability } from "./permissions.js";
import { askSupportAi, classifySupportMessage, reserveSupportAiRateLimit } from "./support-ai.js";
import { buildDiagnosticUserContext } from "./support-ai-context.js";
import {
	cancelFriendRequest,
	getFriendState,
	rejectFriendRequest,
	removeFriend,
} from "./friends.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "chat.json");
const UPLOAD_DIR = path.join(DATA_DIR, "chat-uploads");
const GENERAL = "general";
const SUPPORT_BOT = "soporte";
const STAFF_ADMIN = "staff-admin";
const STAFF_MOD = "staff-mod";
const SUPPORT_PRESETS = JSON.parse(
	fs.readFileSync(path.join(__dirname, "support-presets.json"), "utf8"),
);
const STAFF_CHANNELS = [
	{
		id: STAFF_ADMIN,
		name: "Administración",
		type: "staff",
		staffRoles: ["creator", "admin"],
	},
	{
		id: STAFF_MOD,
		name: "Moderación",
		type: "staff",
		staffRoles: ["creator", "admin", "moderator"],
	},
];
const MAX_FILE = 5 * 1024 * 1024;
const MAX_CHANNEL_MEMBERS = 50;
const MAX_GROUP_CHANNELS_PER_USER = 20;
const MAX_GROUP_CHANNELS_TOTAL = 500;
const GROUP_CREATE_LIMIT_PER_HOUR = 10;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const SEARCH_LIMIT = 50;
const REACTIONS = new Set(["👍", "❤️", "😂", "😮", "😢", "🔥"]);
const MIME_EXT = {
	"image/png": ".png",
	"image/jpeg": ".jpg",
	"image/gif": ".gif",
	"image/webp": ".webp",
	"application/pdf": ".pdf",
	"text/plain": ".txt",
	"audio/webm": ".webm",
	"audio/ogg": ".ogg",
	"audio/mp4": ".m4a",
	"audio/mpeg": ".mp3",
	"audio/wav": ".wav",
	"audio/x-wav": ".wav",
};

let messages = [];
let channels = [];
let reads = {};
let aliases = {};
let uploads = {};
let tickets = {};
let nextSeq = 1;
let generation = 1;
let revision = 1;
let lastPost = new Map();
let groupCreateTimes = new Map();
let saveTimer = null;
let dirty = false;

function generalChannel() {
	return {
		id: GENERAL,
		name: "General",
		type: "public",
		members: [],
		createdBy: "sistema",
		createdAt: new Date().toISOString(),
	};
}

function saveNow() {
	if (!dirty) return;
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = `${FILE}.tmp`;
		fs.writeFileSync(
			tmp,
			JSON.stringify(
				{ messages, channels, reads, aliases, uploads, tickets, nextSeq, generation, revision },
				null,
				2,
			),
			{ mode: 0o600 },
		);
		fs.renameSync(tmp, FILE);
		dirty = false;
	} catch (err) {
		console.error("No se pudo guardar chat.json:", err.message);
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

function canSeeStaffChannel(username, channel) {
	const user = getUser(username);
	if (!user) return false;
	if (channel.id === STAFF_ADMIN) return hasCapability(user, "chat.channel.admin");
	if (channel.id === STAFF_MOD) return hasCapability(user, "chat.channel.mod");
	return (channel.staffRoles || []).some((role) => hasCapability(user, role));
}

function canHandleArea(username, area) {
	const user = getUser(username);
	if (!user) return false;
	if (hasCapability(user, "chat.tickets.all")) return true;
	return area === "mod" && hasCapability(user, "chat.tickets.view");
}

function canSeeChannel(username, channel) {
	if (!channel) return false;
	const lower = String(username || "").toLowerCase();
	if (channel.type === "public") return true;
	if (channel.type === "staff") {
		return canSeeStaffChannel(username, channel);
	}
	if (channel.type === "support") {
		if (String(channel.owner || "").toLowerCase() === lower) return true;
		const area = channel.support?.escalatedTo;
		if (!area) return false;
		return canHandleArea(username, area);
	}
	return (channel.members || []).some(
		(member) => String(member || "").toLowerCase() === lower,
	);
}

function channelFor(username, channelId) {
	const wanted = String(channelId || GENERAL);
	const channel = channels.find((item) => item.id === wanted);
	if (!channel) return null;
	if (channel.type === "public") return channel;
	if (channel.type === "staff") {
		return canSeeStaffChannel(username, channel) ? channel : null;
	}
	if (channel.type === "support") {
		const lower = String(username || "").toLowerCase();
		if (String(channel.owner || "").toLowerCase() === lower) return channel;
		const area = channel.support?.escalatedTo;
		if (!area) return null;
		return canHandleArea(username, area) ? channel : null;
	}
	const lower = String(username || "").toLowerCase();
	return (channel.members || []).some(
		(member) => String(member || "").toLowerCase() === lower,
	) ? channel : null;
}

function ensureStaffChannels() {
	let changed = false;
	for (const definition of STAFF_CHANNELS) {
		let channel = channels.find((item) => item.id === definition.id);
		if (!channel) {
			channel = {
				...definition,
				members: [],
				createdBy: "sistema",
				createdAt: new Date().toISOString(),
			};
			channels.push(channel);
			changed = true;
			continue;
		}
		if (channel.name !== definition.name) {
			channel.name = definition.name;
			changed = true;
		}
		if (channel.type !== "staff") {
			channel.type = "staff";
			changed = true;
		}
		if (JSON.stringify(channel.staffRoles || []) !== JSON.stringify(definition.staffRoles)) {
			channel.staffRoles = [...definition.staffRoles];
			changed = true;
		}
	}
	if (changed) {
		dirty = true;
	}
}

function supportChannelId(username) {
	return `support-${crypto
		.createHash("sha1")
		.update(String(username || "").toLowerCase())
		.digest("hex")
		.slice(0, 16)}`;
}

function getOrCreateSupportChannel(username) {
	const lower = String(username || "").toLowerCase();
	let channel = channels.find(
		(item) => item.type === "support" && String(item.owner || "").toLowerCase() === lower,
	);
	if (!channel) {
		channel = {
			id: supportChannelId(username),
			name: "Soporte",
			type: "support",
			owner: username,
			members: [username],
			staffOpenedBy: [],
			createdBy: "sistema",
			createdAt: new Date().toISOString(),
			support: {
				node: "root",
				status: "open",
				history: [],
				answers: {},
				area: "admin",
				ticketId: null,
				updatedAt: new Date().toISOString(),
			},
		};
		channels.push(channel);
		dirty = true;
		saveNow();
	}
	channel.support = channel.support || {
		node: "root",
		status: "open",
		history: [],
		answers: {},
		area: "admin",
		ticketId: null,
		updatedAt: new Date().toISOString(),
	};
	return channel;
}


function postBotMessage(channelId, text, extra = {}) {
	const message = {
		id: crypto.randomBytes(8).toString("hex"),
		seq: nextSeq++,
		channelId,
		username: SUPPORT_BOT,
		displayName: extra.displayName || "Soporte",
		bot: true,
		text: cleanText(text),
		at: new Date().toISOString(),
		reactions: {},
		attachment: null,
		poll: null,
		mentions: [],
		support: extra.support || null,
		ticket: extra.ticket || null,
		staffReply: extra.staffReply || null,
	};
	messages.push(message);
	dirty = true;
	scheduleSave();
	return message;
}

function supportOptions(node) {
	return (node?.options || [])
		.map((option) => ({
			value: String(option.value || ""),
			label: String(option.label || ""),
		}))
		.filter((option) => option.value && option.label);
}

function supportSummary(channel) {
	const labels = (channel.support?.history || [])
		.map((item) => String(item.label || "").trim())
		.filter(Boolean);
	const detail = String(channel.support?.answers?.detail || "").trim();
	const parts = [];
	if (labels.length) parts.push(labels.join(" → "));
	if (detail) parts.push(`Detalle: ${detail}`);
	return parts.length ? parts.join("\n") : "Sin detalle adicional.";
}

function supportAiOptions(result) {
	if (["escalate", "resolve", "discard"].includes(result.action)) return [];
	const options = [];
	const add = (value, label) => {
		const clean = String(label || "").replace(/\s+/g, " ").trim().slice(0, 48);
		if (!clean) return;
		if (options.some((option) => option.label.toLowerCase() === clean.toLowerCase())) return;
		options.push({ value, label: clean });
	};
	for (const option of result.options || []) {
		if (options.length >= 3) break;
		add(`ai:o${options.length + 1}`, option.label);
	}
	add("ai:human", "Hablar con una persona");
	return options.slice(0, 4);
}

function supportAiHistory(channel) {
	const state = channel.support?.ai;
	return Array.isArray(state?.messages) ? state.messages.slice(-12) : [];
}

function supportAiReturn(channel, username, before, ai) {
	return {
		messages: messages.slice(before),
		owner: channel.owner || username,
		resolved: !!ai?.resolved,
		discarded: !!ai?.discarded,
		reply: ai?.reply || "",
		channelId: ai?.channelId || "",
		deletedChannelId: ai?.deletedChannelId || "",
	};
}

async function runSupportAi(
	channel,
	username,
	text,
	{ fallbackArea = "", onError = "escalate" } = {},
) {
	const settings = getSettings();
	const state = (channel.support.ai = channel.support.ai || {
		messages: [],
		summary: "",
		usage: { requests: 0, input: 0, output: 0, cost: 0 },
		lastError: null,
	});
	const userContext =
		buildDiagnosticUserContext(username, {
			tickets: listSupportTickets(username, 10),
			support: {
				path: (channel.support.history || []).map((item) => item.label),
				detail: channel.support.answers?.detail || "",
				ai: supportAiHistory(channel),
			},
		}) || {};
	try {
		const reservation = reserveSupportAiRateLimit(
			channel.id,
			username,
			settings.supportAiMaxPerHour,
		);
		if (!reservation.ok) {
			const message =
				reservation.reason === "slow"
					? "Espera un momento antes de volver a consultar la IA."
					: "Has hecho demasiadas consultas a la IA en la última hora.";
			throw Object.assign(new Error(message), { code: reservation.reason });
		}
		const history = supportAiHistory(channel);
		const classification = await classifySupportMessage({
			text,
			history,
			presetHistory: channel.support.history || [],
			timeoutMs: Math.min(6000, Number(settings.supportAiTimeoutMs) || 15000),
		});
		state.lastClassification = classification;
		state.classifications = [
			...(Array.isArray(state.classifications) ? state.classifications : []),
			{
				at: classification.at,
				text: String(text || "").slice(0, 300),
				status: classification.status,
				type: classification.type || "",
				label: classification.label || "",
				probability: Number(classification.probability) || 0,
				confidence: Number(classification.confidence) || 0,
				disrespectProbability: Number(classification.disrespectProbability) || 0,
				error: classification.error || "",
			},
		].slice(-25);
		dirty = true;
		scheduleSave();
		const result = await askSupportAi({
			channelId: channel.id,
			username,
			text,
			history,
			presetHistory: channel.support.history || [],
			summary: state.summary || "",
			userContext,
			model: settings.supportAiModel,
			timeoutMs: settings.supportAiTimeoutMs,
			maxPerHour: settings.supportAiMaxPerHour,
			rateLimitReserved: true,
			classification,
		});
		const priorAssistant = state.messages.some((message) => message.role === "assistant");
		if (!priorAssistant && result.action === "escalate") {
			const reply = String(result.reply || "").trim();
			const generic = /paso con|pasar con|staff|administraci[oó]n|moderaci[oó]n/i.test(
				reply,
			);
			result.action = "continue";
			result.reply =
				generic || !reply
					? "Antes de pasarlo al staff, intentemos una cosa más. ¿Qué mensaje o error aparece exactamente? ¿Falla solo en esa web o en todas?"
					: reply;
			if (!Array.isArray(result.options) || !result.options.length) {
				result.options = [
					{ label: "No aparece nada" },
					{ label: "Sí, aparece un error" },
					{ label: "Hablar con una persona" },
				];
			}
			result.summary = "";
		}
		state.messages.push({ role: "user", content: String(text || "").slice(0, 2000) });
		state.messages.push({ role: "assistant", content: result.reply });
		const maxMessages = Math.max(4, Math.min(24, Number(settings.supportAiMaxMessages) || 12));
		state.messages = state.messages.slice(-maxMessages);
		state.summary = result.summary || state.summary || "";
		state.usage = {
			requests: (state.usage?.requests || 0) + 1,
			input: (state.usage?.input || 0) + (result.usage?.input || 0),
			output: (state.usage?.output || 0) + (result.usage?.output || 0),
			cost: (state.usage?.cost || 0) + (result.usage?.cost || 0),
		};
		state.lastAt = new Date().toISOString();
		state.lastError = null;
		dirty = true;
		scheduleSave();
		if (result.action === "resolve") {
			const resolved = resolveSupportChat(username);
			return {
				...result,
				resolved: true,
				channelId: resolved.channelId,
				deletedChannelId: resolved.deletedChannelId,
			};
		}
		if (result.action === "discard") {
			const area = result.area || fallbackArea || channel.support.area || "admin";
			recordDiscardedSupport(
				channel,
				username,
				area,
				result.summary || "Uso indebido detectado por la IA.",
			);
			const discarded = discardSupportChat(username);
			return {
				...result,
				discarded: true,
				channelId: discarded.channelId,
				deletedChannelId: discarded.deletedChannelId,
			};
		}
		channel.support.node = "ai";
		channel.support.status = "ai";
		dirty = true;
		scheduleSave();
		postBotMessage(channel.id, result.reply, {
			support: { node: "ai", kind: "prompt", options: supportAiOptions(result) },
		});
		if (result.action === "escalate") {
			escalateSupport(
				channel,
				username,
				result.area || fallbackArea || channel.support.area,
				{ summary: result.summary || supportSummary(channel) },
			);
		}
		return result;
	} catch (error) {
		const message = String(error?.message || error || "Error de IA.").slice(0, 300);
		state.lastError = { at: new Date().toISOString(), message };
		dirty = true;
		scheduleSave();
		const rateLimited = error?.code === "slow" || error?.code === "limit";
		if (rateLimited) {
			channel.support.node = "ai";
			channel.support.status = "ai";
			dirty = true;
			scheduleSave();
			postBotMessage(
				channel.id,
				"Espera un momento antes de volver a consultar la IA. Si tienes prisa, puedo pasarte con una persona.",
				{
					support: {
						node: "ai",
						kind: "prompt",
						options: [{ value: "ai:human", label: "Hablar con una persona" }],
					},
				},
			);
			return { action: "continue", error: true, rateLimited: true };
		}
		return { action: "error", error: true, message, onError };
	}
}


function updateTicketCard(ticket) {
	for (const message of messages) {
		if (message.ticket?.id !== ticket.id) continue;
		message.ticket = {
			...message.ticket,
			status: ticket.status,
			claimedBy: ticket.claimedBy || "",
			supportChannelId: ticket.supportChannelId || "",
			updatedAt: ticket.updatedAt || new Date().toISOString(),
		};
		dirty = true;
		scheduleSave();
		return message;
	}
	return null;
}

// Un chat de soporte no se conserva: al resolverse o descartarse se borra
// junto con sus mensajes. El ticket queda como registro en el canal de staff.
function deleteSupportChannel(channel, { status = "closed" } = {}) {
	if (!channel) return null;
	const now = new Date().toISOString();
	const cardMessages = [];
	const ticketIds = [];
	for (const ticket of Object.values(tickets)) {
		if (ticket.supportChannelId !== channel.id) continue;
		ticket.status = status;
		ticket.updatedAt = now;
		ticket.deletedAt = now;
		ticket.supportChannelId = "";
		ticketIds.push(ticket.id);
		const card = updateTicketCard(ticket);
		if (card) cardMessages.push(card);
	}
	removeChannelMessages(channel.id);
	channels = channels.filter((item) => item.id !== channel.id);
	dirty = true;
	saveNow();
	return {
		channelId: channel.id,
		owner: channel.owner || "",
		ticketIds,
		cardMessages,
	};
}

function enterSupportNode(channel, nodeId, username) {
	const node = SUPPORT_PRESETS[nodeId] || SUPPORT_PRESETS.root;
	if (node.area) channel.support.area = node.area;
	channel.support.node = nodeId;
	channel.support.updatedAt = new Date().toISOString();
	if (node.solution) postBotMessage(channel.id, node.solution);
	if (node.action === "close") {
		channel.support.status = "closed";
		const message = postBotMessage(channel.id, node.prompt || "Caso cerrado.");
		const deleted = deleteSupportChannel(channel, { status: "closed" });
		return { message, deleted };
	}
	if (node.action === "ai") {
		if (getSettings().supportAiEnabled) {
			channel.support.status = "ai";
			postBotMessage(channel.id, node.prompt || "Cuéntame el detalle.");
		} else {
			channel.support.status = "waiting";
			channel.support.node = "free_text";
			postBotMessage(channel.id, node.prompt || "Cuéntame el detalle.");
		}
		return;
	}
	if (node.action === "free_text") {
		channel.support.status = "waiting";
		postBotMessage(channel.id, node.prompt || "Cuéntame el detalle.");
		return;
	}
	if (node.action === "escalate") {
		postBotMessage(channel.id, node.prompt || "Lo envío al staff.");
		escalateSupport(channel, username, node.area || channel.support.area);
		return;
	}
	const options = supportOptions(node);
	if (node.prompt) {
		postBotMessage(channel.id, node.prompt, {
			support: { node: nodeId, kind: "prompt", options },
		});
	}
}

function escalateSupport(channel, username, area, { summary: summaryOverride = "" } = {}) {
	const targetArea = area === "mod" ? "mod" : "admin";
	const staffChannelId = targetArea === "mod" ? STAFF_MOD : STAFF_ADMIN;
	ensureStaffChannels();
	const staffChannel = channels.find((item) => item.id === staffChannelId);
	const ticketId = `T-${Date.now().toString(36).toUpperCase()}-${crypto
		.randomBytes(2)
		.toString("hex")
		.toUpperCase()}`;
	const now = new Date().toISOString();
	const summary =
		String(summaryOverride || supportSummary(channel)).trim().slice(0, 2000) ||
		"Sin detalle adicional.";
	const ticket = {
		id: ticketId,
		owner: channel.owner || username,
		area: targetArea,
		status: "open",
		claimedBy: "",
		supportChannelId: channel.id,
		staffChannelId,
		summary,
		createdAt: now,
		updatedAt: now,
	};
	tickets[ticketId] = ticket;
	channel.support.status = "escalated";
	channel.support.escalatedTo = targetArea;
	channel.support.ticketId = ticketId;
	channel.support.updatedAt = now;
	if (staffChannel) {
		postBotMessage(
			staffChannel.id,
			`Nuevo ticket ${ticketId} · ${targetArea === "mod" ? "Moderación" : "Administración"}\nUsuario: ${ticket.owner}\n${summary}`,
			{ ticket: { ...ticket } },
		);
	}
	postBotMessage(
		channel.id,
		`He enviado tu caso a ${targetArea === "mod" ? "Moderación" : "Administración"}. Ticket ${ticketId}. Te responderán aquí.`,
	);
	dirty = true;
	saveNow();
	return ticket;
}

export function markSupportOpened(channelId, username) {
	const channel = channels.find(
		(item) => item.id === String(channelId || "") && item.type === "support",
	);
	if (!channel) return false;
	const lower = String(username || "").toLowerCase();
	if (!lower) return false;
	if (String(channel.owner || "").toLowerCase() === lower) return false;
	if (!canSeeChannel(username, channel)) return false;
	channel.staffOpenedBy = Array.isArray(channel.staffOpenedBy)
		? channel.staffOpenedBy
		: [];
	if (
		channel.staffOpenedBy.some(
			(name) => String(name || "").toLowerCase() === lower,
		)
	) {
		return false;
	}
	channel.staffOpenedBy.push(username);
	dirty = true;
	saveNow();
	return true;
}

export function startSupportChat(username) {
	const channel = getOrCreateSupportChannel(username);
	const hasBotMessage = messages.some(
		(message) => message.channelId === channel.id && message.username === SUPPORT_BOT,
	);
	if (!hasBotMessage || channel.support.status === "closed") {
		if (channel.support.status === "closed") removeChannelMessages(channel.id);
		channel.support.status = "open";
		channel.support.node = "root";
		channel.support.history = [];
		channel.support.answers = {};
		channel.support.area = "admin";
		channel.support.ticketId = null;
		channel.support.escalatedTo = null;
		enterSupportNode(channel, "root", username);
	}
	return channel;
}

export async function handleSupportMessage(channelId, username, { text = "", supportChoice = "" } = {}) {
	const channel = channels.find((item) => item.id === String(channelId || ""));
	if (!channel || channel.type !== "support") return { error: "not-support" };
	if (String(channel.owner || "").toLowerCase() !== String(username || "").toLowerCase()) {
		return { error: "forbidden" };
	}
	channel.support = channel.support || {
		node: "root",
		status: "open",
		history: [],
		answers: {},
		area: "admin",
		ticketId: null,
		updatedAt: new Date().toISOString(),
	};
	const before = messages.length;
	if (channel.support.status === "closed") {
		channel.support.status = "open";
		channel.support.node = "root";
		channel.support.history = [];
		channel.support.answers = {};
		channel.support.ticketId = null;
		channel.support.escalatedTo = null;
		const entered = enterSupportNode(channel, "root", username);
		return {
			messages: messages.slice(before),
			deletedChannelId: entered?.deleted?.channelId || "",
			owner: channel.owner || username,
		};
	}
	if (channel.support.status === "escalated") {
		// El mensaje del usuario ya está publicado en el hilo y el staff puede
		// leerlo. No repetimos el aviso de ticket enviado en cada mensaje.
		const ticket = tickets[String(channel.support.ticketId || "")];
		if (ticket) {
			ticket.updatedAt = new Date().toISOString();
			dirty = true;
			scheduleSave();
		}
		return { messages: [] };
	}
	if (supportChoice && String(supportChoice).startsWith("ai:")) {
		if (supportChoice === "ai:human") {
			postBotMessage(
				channel.id,
				"Te paso con el staff. Cuéntales el detalle en este mismo hilo.",
			);
			escalateSupport(channel, username, channel.support.area || "admin", {
				summary: supportSummary(channel),
			});
			return { messages: messages.slice(before), owner: channel.owner || username };
		}
		if (supportChoice === "ai:resolved") {
			const resolved = resolveSupportChat(username);
			return {
				messages: [],
				deletedChannelId: resolved.deletedChannelId,
				owner: resolved.owner || username,
				resolved: true,
				channelId: resolved.channelId,
			};
		}
		const aiText =
			cleanText(text) ||
			(supportChoice === "ai:continue" ? "No, sigue igual." : "Sigo sin resolverlo.");
		const ai = await runSupportAi(channel, username, aiText, {
			fallbackArea: channel.support.area || "admin",
		});
		if (ai.action === "error") {
			postBotMessage(
				channel.id,
				"No he podido consultar la IA. Te paso con el staff para que lo revisen.",
			);
			escalateSupport(channel, username, channel.support.area || "admin", {
				summary: supportSummary(channel),
			});
		}
		return supportAiReturn(channel, username, before, ai);
	}
	if (supportChoice) {
		const node = SUPPORT_PRESETS[channel.support.node] || SUPPORT_PRESETS.root;
		const option = (node.options || []).find(
			(item) => String(item.value || "") === String(supportChoice),
		);
		if (!option) {
			const options = supportOptions(node);
			postBotMessage(channel.id, "Esa opción ya no está disponible. Elige una de estas:", {
				support: { node: channel.support.node, kind: "prompt", options },
			});
			return { messages: messages.slice(before) };
		}
		channel.support.history.push({
			value: String(option.value || ""),
			label: String(option.label || ""),
			at: new Date().toISOString(),
		});
		if (option.next === "#explain") {
			const explanation = String(node.explain || "No tengo más detalle para este paso.");
			if (getSettings().supportAiEnabled) {
				const ai = await runSupportAi(
					channel,
					username,
					`No he entendido esta explicación: "${explanation}". Explícamelo de otra forma.`,
					{ fallbackArea: channel.support.area || "admin", onError: "explain" },
				);
				if (ai.action === "error") {
					postBotMessage(channel.id, explanation);
					const options = supportOptions(node);
					if (node.prompt) {
						postBotMessage(channel.id, node.prompt, {
							support: { node: channel.support.node, kind: "prompt", options },
						});
					}
				}
				return supportAiReturn(channel, username, before, ai);
			}
			postBotMessage(channel.id, explanation);
			const options = supportOptions(node);
			if (node.prompt) {
				postBotMessage(channel.id, node.prompt, {
					support: { node: channel.support.node, kind: "prompt", options },
				});
			}
			return { messages: messages.slice(before) };
		}
		if (["escalate_admin", "escalate_mod", "escalate_auto"].includes(String(option.next || ""))) {
			if (getSettings().supportAiEnabled) {
				const fallbackArea =
					option.next === "escalate_mod"
						? "mod"
						: channel.support.area || "admin";
				const ai = await runSupportAi(
					channel,
					username,
					"He seguido los pasos anteriores y sigo igual. Intenta ayudarme antes de pasarlo al staff.",
					{ fallbackArea },
				);
				if (ai.action === "error") {
					enterSupportNode(channel, String(option.next || "root"), username);
				}
				return supportAiReturn(channel, username, before, ai);
			}
		}
		const entered = enterSupportNode(channel, String(option.next || "root"), username);
		return {
			messages: messages.slice(before),
			deletedChannelId: entered?.deleted?.channelId || "",
			owner: channel.owner || username,
		};
	}
	const detail = cleanText(text);
	if (channel.support.status === "waiting" || channel.support.node === "free_text") {
		channel.support.answers.detail = detail.slice(0, 2000);
		channel.support.status = "open";
		channel.support.node = "free_text_confirm";
		channel.support.updatedAt = new Date().toISOString();
		postBotMessage(channel.id, `Esto es lo que he entendido:\n${supportSummary(channel)}`);
		postBotMessage(channel.id, "¿A quién lo envío?", {
			support: {
				node: "free_text_confirm",
				kind: "prompt",
				options: supportOptions(SUPPORT_PRESETS.free_text_confirm),
			},
		});
		return { messages: messages.slice(before) };
	}
	if (getSettings().supportAiEnabled) {
		const ai = await runSupportAi(channel, username, detail, {
			fallbackArea: channel.support.area || "admin",
		});
		if (ai.action === "error") {
			postBotMessage(
				channel.id,
				"No he podido consultar la IA. Te paso con el staff para que lo revisen.",
			);
			escalateSupport(channel, username, channel.support.area || "admin", {
				summary: supportSummary(channel),
			});
		}
		return supportAiReturn(channel, username, before, ai);
	}
	const node = SUPPORT_PRESETS[channel.support.node] || SUPPORT_PRESETS.root;
	const options = supportOptions(node);
	postBotMessage(channel.id, "No te he entendido. Elige una de estas opciones:", {
		support: { node: channel.support.node, kind: "prompt", options },
	});
	return { messages: messages.slice(before) };
}

export function getSupportTicket(id) {
	const ticket = tickets[String(id || "")];
	return ticket ? { ...ticket } : null;
}

export function listSupportTickets(username, limit = 10) {
	const lower = String(username || "").toLowerCase();
	return Object.values(tickets)
		.filter((ticket) => String(ticket.owner || "").toLowerCase() === lower)
		.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
		.slice(0, Math.max(1, Math.min(50, Number(limit) || 10)))
		.map((ticket) => ({ ...ticket }));
}

function canHandleTicket(ticket, username, key = "chat.tickets.view") {
	const user = getUser(username);
	if (!user) return false;
	if (!hasCapability(user, key)) return false;
	if (hasCapability(user, "chat.tickets.all")) return true;
	return ticket.area === "mod" && hasCapability(user, "chat.tickets.view");
}

export function staffReplyToSupport(ticketId, username, text) {
	const ticket = tickets[String(ticketId || "")];
	if (!ticket) return { error: "notfound" };
	if (!canHandleTicket(ticket, username, "chat.tickets.reply")) return { error: "forbidden" };
	if (ticket.status === "closed" || ticket.status === "discarded") {
		return { error: "closed" };
	}
	const channel = channels.find((item) => item.id === ticket.supportChannelId);
	if (!channel) return { error: "notfound" };
	const areaLabel = ticket.area === "mod" ? "Moderación" : "Administración";
	const message = postBotMessage(channel.id, text, {
		displayName: `Soporte · ${areaLabel}`,
		staffReply: { by: username, area: areaLabel },
	});
	ticket.status = ticket.status === "open" ? "in_progress" : ticket.status;
	ticket.updatedAt = new Date().toISOString();
	updateTicketCard(ticket);
	dirty = true;
	saveNow();
	return { message, ticket: { ...ticket } };
}

export function claimSupportTicket(ticketId, username) {
	const ticket = tickets[String(ticketId || "")];
	if (!ticket) return { error: "notfound" };
	if (!canHandleTicket(ticket, username, "chat.tickets.claim")) return { error: "forbidden" };
	if (ticket.status === "closed" || ticket.status === "discarded") {
		return { error: "closed" };
	}
	ticket.status = "in_progress";
	ticket.claimedBy = username;
	ticket.updatedAt = new Date().toISOString();
	updateTicketCard(ticket);
	dirty = true;
	saveNow();
	return { ticket: { ...ticket } };
}

export function closeSupportTicket(ticketId, username, { discard = false } = {}) {
	const ticket = tickets[String(ticketId || "")];
	if (!ticket) return { error: "notfound" };
	if (!canHandleTicket(ticket, username, discard ? "chat.tickets.discard" : "chat.tickets.close")) {
		return { error: "forbidden" };
	}
	const channel = channels.find((item) => item.id === ticket.supportChannelId);
	const status = discard ? "discarded" : "closed";
	ticket.status = status;
	ticket.updatedAt = new Date().toISOString();
	let deleted = null;
	if (channel) {
		channel.support.status = "closed";
		channel.support.updatedAt = ticket.updatedAt;
		deleted = deleteSupportChannel(channel, { status });
	} else {
		ticket.deletedAt = ticket.updatedAt;
		updateTicketCard(ticket);
		dirty = true;
		saveNow();
	}
	return {
		ticket: { ...ticket },
		deletedChannelId: deleted?.channelId || "",
		owner: ticket.owner || "",
		cardMessages: deleted?.cardMessages || [],
	};
}

export function clearSupportChat(username, { status = "discarded" } = {}) {
	const lower = String(username || "").toLowerCase();
	const channel = channels.find(
		(item) => item.type === "support" && String(item.owner || "").toLowerCase() === lower,
	);
	const deleted = channel ? deleteSupportChannel(channel, { status }) : null;
	const fresh = startSupportChat(username);
	dirty = true;
	saveNow();
	return {
		channelId: fresh.id,
		deletedChannelId: deleted?.channelId || "",
		owner: username,
		ticketIds: deleted?.ticketIds || [],
		cardMessages: deleted?.cardMessages || [],
	};
}

export function resolveSupportChat(username) {
	return clearSupportChat(username, { status: "closed" });
}

export function discardSupportChat(username) {
	return clearSupportChat(username, { status: "discarded" });
}

function recordDiscardedSupport(channel, username, area, summary) {
	const targetArea = area === "mod" ? "mod" : "admin";
	const staffChannelId = targetArea === "mod" ? STAFF_MOD : STAFF_ADMIN;
	ensureStaffChannels();
	const staffChannel = channels.find((item) => item.id === staffChannelId);
	const ticketId = `T-${Date.now().toString(36).toUpperCase()}-${crypto
		.randomBytes(2)
		.toString("hex")
		.toUpperCase()}`;
	const now = new Date().toISOString();
	const ticketSummary = `Descartado por la IA: ${String(summary || "uso indebido").trim().slice(0, 1800)}`;
	const ticket = {
		id: ticketId,
		owner: channel.owner || username,
		area: targetArea,
		status: "discarded",
		claimedBy: "",
		supportChannelId: "",
		staffChannelId,
		summary: ticketSummary,
		createdAt: now,
		updatedAt: now,
		deletedAt: now,
	};
	tickets[ticketId] = ticket;
	if (staffChannel) {
		postBotMessage(
			staffChannel.id,
			`Ticket ${ticketId} descartado por la IA · ${targetArea === "mod" ? "Moderación" : "Administración"}\nUsuario: ${ticket.owner}\n${ticketSummary}`,
			{ ticket: { ...ticket } },
		);
	}
	dirty = true;
	saveNow();
	return ticket;
}

export function getChatChannel(id) {
	const channel = channels.find((item) => item.id === String(id || ""));
	if (!channel) return null;
	return { ...channel, members: [...(channel.members || [])] };
}

export function getChatSeen(message, username) {
	if (!message || !message.channelId) return null;
	const channel = channels.find((item) => item.id === message.channelId);
	if (!channel || channel.type === "public") return null;
	const author = String(message.username || "").toLowerCase();
	if (author !== String(username || "").toLowerCase()) return null;
	const others = (channel.members || []).filter(
		(member) => String(member).toLowerCase() !== author,
	);
	if (!others.length) return null;
	const readers = others.filter(
		(member) =>
			(reads[String(member).toLowerCase()]?.[channel.id] || 0) >= message.seq,
	);
	return {
		count: readers.length,
		total: others.length,
		all: readers.length >= others.length,
	};
}

export function getChannelReadSeqs(channelId) {
	const wanted = String(channelId || GENERAL);
	const out = {};
	for (const [name, values] of Object.entries(reads)) {
		const seq = Number(values?.[wanted]) || 0;
		if (seq > 0) out[name] = seq;
	}
	return out;
}

function channelMessages(channelId) {
	return messages.filter((message) => message.channelId === channelId);
}

function trimMessages() {
	const settings = getSettings();
	const cutoff = Date.now() - Math.max(1, settings.chatRetentionDays) * 24 * 60 * 60 * 1000;
	const before = messages.length;
	messages = messages.filter((message) => {
		const at = new Date(message.at).getTime();
		if (Number.isFinite(at) && at < cutoff) {
			removeFile(message);
			return false;
		}
		return true;
	});
	const max = Math.max(100, settings.chatMaxMessages);
	if (messages.length > max) {
		for (const message of messages.slice(0, messages.length - max)) removeFile(message);
		messages = messages.slice(-max);
	}
	const referenced = new Set(
		messages.map((message) => message.attachment?.id).filter(Boolean),
	);
	for (const [id, upload] of Object.entries(uploads)) {
		if (referenced.has(id)) continue;
		if (Date.now() - new Date(upload.createdAt).getTime() > 60 * 60 * 1000) {
			try { fs.rmSync(path.join(UPLOAD_DIR, `${id}.bin`), { force: true }); } catch {}
			delete uploads[id];
		}
	}
	const prunedChannels = pruneEmptyGroupChannels();
	return messages.length !== before || prunedChannels;
}

function load() {
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		if (!fs.existsSync(FILE)) {
			channels = [generalChannel()];
			ensureStaffChannels();
			if (dirty) saveNow();
			return;
		}
		const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
		generation = Math.max(1, Number(data.generation) || 1);
		revision = Math.max(1, Number(data.revision) || 1);
		channels = Array.isArray(data.channels) ? data.channels : [];
		if (!channels.some((channel) => channel.id === GENERAL)) channels.unshift(generalChannel());
		ensureStaffChannels();
		messages = (Array.isArray(data.messages) ? data.messages : [])
			.filter(
				(message) =>
					message &&
					typeof message.id === "string" &&
					Number.isInteger(message.seq) &&
					message.seq > 0 &&
					typeof message.username === "string" &&
					typeof message.text === "string" &&
					Number.isFinite(new Date(message.at).getTime()),
			)
			.map((message) => ({
				id: message.id.slice(0, 64),
				seq: message.seq,
				channelId: typeof message.channelId === "string" ? message.channelId : GENERAL,
				username: message.username.slice(0, 32),
				text: message.text.slice(0, 2000),
				at: message.at,
				reactions: message.reactions && typeof message.reactions === "object" ? message.reactions : {},
				attachment: message.attachment || null,
				poll: message.poll || null,
				mentions: Array.isArray(message.mentions) ? message.mentions.slice(0, 20) : [],
				bot: !!message.bot,
				displayName:
					typeof message.displayName === "string"
						? message.displayName.slice(0, 64)
						: "",
				support:
					message.support && typeof message.support === "object"
						? message.support
						: null,
				ticket:
					message.ticket && typeof message.ticket === "object"
						? message.ticket
						: null,
				staffReply:
					message.staffReply && typeof message.staffReply === "object"
						? message.staffReply
						: null,
			}))
			.sort((a, b) => a.seq - b.seq);
		reads = {};
		if (data.reads && typeof data.reads === "object") {
			for (const [name, value] of Object.entries(data.reads)) {
				reads[name.toLowerCase()] =
					typeof value === "object" && value !== null ? value : { [GENERAL]: Number(value) || 0 };
			}
		}
		aliases = {};
		if (data.aliases && typeof data.aliases === "object") {
			for (const [owner, map] of Object.entries(data.aliases)) {
				if (!map || typeof map !== "object") continue;
				const clean = {};
				for (const [target, value] of Object.entries(map)) {
					const alias = String(value || "").trim().slice(0, 32);
					if (alias) clean[String(target || "").toLowerCase()] = alias;
				}
				if (Object.keys(clean).length) {
					aliases[String(owner || "").toLowerCase()] = clean;
				}
			}
		}
		uploads = data.uploads && typeof data.uploads === "object" ? data.uploads : {};
		tickets = data.tickets && typeof data.tickets === "object" ? data.tickets : {};
		// Los chats de soporte cerrados no se conservan: se limpian al cargar.
		for (const channel of [...channels]) {
			if (channel.type !== "support" || channel.support?.status !== "closed") continue;
			deleteSupportChannel(channel, { status: "closed" });
		}
		nextSeq = Math.max(
			Number(data.nextSeq) || 1,
			messages.length ? messages[messages.length - 1].seq + 1 : 1,
		);
		if (trimMessages()) dirty = true;
		if (dirty) saveNow();
	} catch (err) {
		console.error("No se pudo cargar chat.json:", err.message);
		messages = [];
		channels = [generalChannel()];
		ensureStaffChannels();
		reads = {};
		aliases = {};
		uploads = {};
		tickets = {};
		nextSeq = 1;
		generation = 1;
		revision = 1;
		if (dirty) saveNow();
	}
}

function cleanText(value) {
	return String(value ?? "")
		.replace(/\r\n?/g, "\n")
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function removeFile(message) {
	if (!message?.attachment?.id) return;
	try { fs.rmSync(path.join(UPLOAD_DIR, `${message.attachment.id}.bin`), { force: true }); } catch {}
}

function mentionsIn(text) {
	return [...new Set([...String(text).matchAll(/@([A-Za-z0-9._-]{3,32})/g)].map((m) => m[1]))];
}

function aliasKey(value) {
	return String(value || "").toLowerCase();
}

export function getChatAlias(owner, target) {
	const ownerAliases = aliases[aliasKey(owner)];
	return ownerAliases?.[aliasKey(target)] || "";
}

export function getChatAliases(owner) {
	return { ...(aliases[aliasKey(owner)] || {}) };
}

export function setChatAlias(owner, target, value) {
	const ownerKey = aliasKey(owner);
	const targetKey = aliasKey(target);
	if (!ownerKey || !targetKey || ownerKey === targetKey) {
		return { error: "invalid-user" };
	}
	const alias = cleanText(value).replace(/\s+/g, " ").slice(0, 32);
	if (!alias) {
		if (aliases[ownerKey]) {
			delete aliases[ownerKey][targetKey];
			if (!Object.keys(aliases[ownerKey]).length) delete aliases[ownerKey];
			dirty = true;
			saveNow();
		}
		return { ok: true, alias: "" };
	}
	aliases[ownerKey] = aliases[ownerKey] || {};
	aliases[ownerKey][targetKey] = alias;
	dirty = true;
	saveNow();
	return { ok: true, alias };
}

export function getChatReviewStatsForUsers(usernames = [], { now = Date.now() } = {}) {
	const wanted = new Map();
	for (const raw of Array.isArray(usernames) ? usernames : []) {
		const name = String(raw || "").trim();
		if (!name) continue;
		const key = name.toLowerCase();
		if (wanted.has(key)) continue;
		wanted.set(key, {
			username: name,
			total: 0,
			messages24h: 0,
			messages7d: 0,
			supportMessages7d: 0,
			attachments7d: 0,
			channelsSet: new Set(),
			byChannelType7d: {},
			recent7d: [],
			supportClassifications7d: {},
			supportLastType: "",
		});
	}
	if (!wanted.size) return {};
	const channelById = new Map(channels.map((channel) => [channel.id, channel]));
	const cutoff24 = now - 24 * 60 * 60 * 1000;
	const cutoff7 = now - 7 * 24 * 60 * 60 * 1000;
	const latestAllowed = now + 5 * 60 * 1000;
	for (const message of messages) {
		const key = String(message?.username || "").toLowerCase();
		const stat = wanted.get(key);
		if (!stat) continue;
		if (message.bot || key === SUPPORT_BOT) continue;
		const at = new Date(message.at).getTime();
		if (!Number.isFinite(at) || at > latestAllowed) continue;
		const channel = channelById.get(message.channelId);
		const channelType = String(channel?.type || "desconocido");
		if (channelType === "support") {
			if (at >= cutoff7) stat.supportMessages7d += 1;
			continue;
		}
		stat.total += 1;
		if (at >= cutoff24) stat.messages24h += 1;
		if (at < cutoff7) continue;
		stat.messages7d += 1;
		stat.byChannelType7d[channelType] = (stat.byChannelType7d[channelType] || 0) + 1;
		const channelLabel =
			channelType === "dm"
				? "privado"
				: String(channel?.name || channelType || "canal");
		stat.channelsSet.add(channelLabel);
		if (message.attachment) stat.attachments7d += 1;
		const text = String(message.text || "").trim().slice(0, 220);
		if (text || message.attachment) {
			stat.recent7d.push({
				at: message.at,
				canal_tipo: channelType,
				canal: channelLabel,
				texto: text,
				adjunto: message.attachment
					? String(message.attachment.type || "archivo").slice(0, 60)
					: "",
			});
		}
	}
	for (const channel of channels) {
		if (channel?.type !== "support") continue;
		const key = String(channel.owner || "").toLowerCase();
		const stat = wanted.get(key);
		if (!stat) continue;
		const list = Array.isArray(channel.support?.ai?.classifications)
			? channel.support.ai.classifications
			: [];
		for (const item of list) {
			const at = new Date(item?.at || 0).getTime();
			if (!Number.isFinite(at) || at < cutoff7 || at > latestAllowed) continue;
			if (item?.status === "ok" && item?.type) {
				stat.supportClassifications7d[item.type] =
					(stat.supportClassifications7d[item.type] || 0) + 1;
			}
		}
		const last = channel.support?.ai?.lastClassification;
		if (last?.status === "ok" && last?.type) stat.supportLastType = last.type;
	}
	const out = {};
	for (const [key, stat] of wanted) {
		const recent = stat.recent7d
			.sort((a, b) => new Date(a.at) - new Date(b.at))
			.slice(-20);
		out[key] = {
			username: stat.username,
			total: stat.total,
			messages24h: stat.messages24h,
			messages7d: stat.messages7d,
			supportMessages7d: stat.supportMessages7d,
			attachments7d: stat.attachments7d,
			channels7d: [...stat.channelsSet].sort((a, b) =>
				String(a).localeCompare(String(b), "es"),
			),
			byChannelType7d: stat.byChannelType7d,
			recent7d: recent,
			supportClassifications7d: stat.supportClassifications7d,
			supportLastType: stat.supportLastType,
		};
	}
	return out;
}

export function listChatChannels(username) {
	const lower = String(username || "").toLowerCase();
	return channels
		.filter((channel) => {
			if (!canSeeChannel(username, channel)) return false;
			if (channel.type !== "support") return true;
			if (String(channel.owner || "").toLowerCase() === lower) return true;
			return (Array.isArray(channel.staffOpenedBy) ? channel.staffOpenedBy : []).some(
				(name) => String(name || "").toLowerCase() === lower,
			);
		})
		.map((channel) => {
			const channelMessages = messages.filter((message) => message.channelId === channel.id);
			const last = channelMessages[channelMessages.length - 1];
			const read = Number(reads[lower]?.[channel.id]) || 0;
			const unread = channelMessages.filter(
				(message) =>
					message.seq > read &&
					message.username.toLowerCase() !== lower,
			).length;
			const other =
				channel.type === "dm"
					? channel.members.find((member) => member.toLowerCase() !== lower) ||
						channel.members[0] ||
						"Privado"
					: "";
			const alias = channel.type === "dm" ? getChatAlias(username, other) : "";
			return {
				id: channel.id,
				name:
					channel.type === "support" &&
					String(channel.owner || "").toLowerCase() !== lower
						? `Soporte · ${channel.owner}`
						: channel.type === "dm"
							? channel.name || alias || other
							: channel.name,
				type: channel.type,
				owner: channel.owner || "",
				staffRoles: channel.staffRoles || [],
				support: channel.support ? { ...channel.support } : null,
				members: channel.members,
				presenceName: channel.type === "dm" ? other : channel.name,
				alias,
				aliasTarget: other,
				latestSeq: last?.seq || 0,
				lastAt: last?.at || null,
				readSeq: read,
				unread,
			};
		})
		.sort((a, b) => {
			const rank = (channel) =>
				channel.type === "class" ? 0 : channel.id === GENERAL ? 1 : 2;
			const difference = rank(a) - rank(b);
			if (difference) return difference;
			if (a.type === "class" && b.type === "class") {
				return String(a.name).localeCompare(String(b.name), "es");
			}
			return new Date(b.lastAt || 0) - new Date(a.lastAt || 0);
		});
}

function removeChannelMessages(channelId) {
	for (const message of messages.filter((item) => item.channelId === channelId)) {
		removeFile(message);
	}
	messages = messages.filter((item) => item.channelId !== channelId);
	for (const value of Object.values(reads)) {
		if (value && typeof value === "object") delete value[channelId];
	}
}

export function syncClassChannels(groups = []) {
	const list = Array.isArray(groups) ? groups : [];
	const wanted = new Set();
	let changed = false;
	for (const group of list) {
		const groupId = String(group?.id || "").trim();
		if (!groupId) continue;
		const channelId = `class-${groupId}`;
		wanted.add(channelId);
		const name = String(group.name || "Grupo").trim().slice(0, 40) || "Grupo";
		const members = [
			...new Map(
				(Array.isArray(group.members) ? group.members : [])
					.map((member) => String(member || "").trim())
					.filter(Boolean)
					.map((member) => [member.toLowerCase(), member]),
			).values(),
		];
		let channel = channels.find(
			(item) => item.id === channelId || (item.type === "class" && item.groupId === groupId),
		);
		if (!channel) {
			channel = {
				id: channelId,
				name,
				type: "class",
				groupId,
				members,
				createdBy: "sistema",
				createdAt: new Date().toISOString(),
			};
			channels.push(channel);
			changed = true;
			continue;
		}
		const previousMembers = (channel.members || []).map((member) => String(member).toLowerCase()).sort().join(",");
		const nextMembers = members.map((member) => member.toLowerCase()).sort().join(",");
		if (channel.name !== name) {
			channel.name = name;
			changed = true;
		}
		if (channel.groupId !== groupId) {
			channel.groupId = groupId;
			changed = true;
		}
		if (channel.type !== "class") {
			channel.type = "class";
			changed = true;
		}
		if (previousMembers !== nextMembers) {
			channel.members = members;
			changed = true;
		}
	}
	for (const channel of [...channels]) {
		if (channel.type !== "class" || wanted.has(channel.id)) continue;
		removeChannelMessages(channel.id);
		channels = channels.filter((item) => item.id !== channel.id);
		changed = true;
	}
	if (changed) {
		dirty = true;
		saveNow();
	}
	return { channels: channels.filter((channel) => channel.type === "class").map((channel) => ({ ...channel })) };
}

function pruneEmptyGroupChannels() {
	const withMessages = new Set(messages.map((message) => message.channelId));
	const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
	let changed = false;
	for (const channel of [...channels]) {
		if (channel.type !== "group" || withMessages.has(channel.id)) continue;
		const created = new Date(channel.createdAt || 0).getTime();
		if (Number.isFinite(created) && created >= cutoff) continue;
		channels = channels.filter((item) => item.id !== channel.id);
		for (const value of Object.values(reads)) {
			if (value && typeof value === "object") delete value[channel.id];
		}
		changed = true;
	}
	if (changed) {
		dirty = true;
		scheduleSave();
	}
	return changed;
}

export function createGroupChannel(username, name, members) {
	const cleanName = String(name || "").trim().slice(0, 40);
	if (cleanName.length < 2) return { error: "invalid-name" };
	const unique = new Map();
	unique.set(String(username).toLowerCase(), String(username));
	for (const member of Array.isArray(members) ? members : [members]) {
		const value = String(member || "").trim();
		if (value && value.toLowerCase() !== String(username).toLowerCase()) {
			unique.set(value.toLowerCase(), value);
		}
	}
	if (unique.size < 2) return { error: "invalid-members" };
	if (unique.size > MAX_CHANNEL_MEMBERS) return { error: "too-many-members" };
	pruneEmptyGroupChannels();
	const now = Date.now();
	const creatorKey = String(username || "").toLowerCase();
	const createTimes = (groupCreateTimes.get(creatorKey) || []).filter(
		(at) => now - at < 60 * 60 * 1000,
	);
	groupCreateTimes.set(creatorKey, createTimes);
	if (createTimes.length >= GROUP_CREATE_LIMIT_PER_HOUR) return { error: "rate" };
	const userGroups = channels.filter(
		(channel) =>
			channel.type === "group" &&
			String(channel.createdBy || "").toLowerCase() === creatorKey,
	).length;
	if (userGroups >= MAX_GROUP_CHANNELS_PER_USER) return { error: "group-user-limit" };
	const totalGroups = channels.filter((channel) => channel.type === "group").length;
	if (totalGroups >= MAX_GROUP_CHANNELS_TOTAL) return { error: "group-limit" };
	const channel = {
		id: `g-${crypto.randomBytes(6).toString("hex")}`,
		name: cleanName,
		type: "group",
		members: [...unique.values()],
		createdBy: username,
		createdAt: new Date().toISOString(),
	};
	channels.push(channel);
	createTimes.push(now);
	groupCreateTimes.set(creatorKey, createTimes);
	dirty = true;
	saveNow();
	return { channel };
}

export function createPurchaseDmChannel(username, other, name = "") {
	const a = String(username || "").trim();
	const b = String(other || "").trim();
	if (!a || !b || a.toLowerCase() === b.toLowerCase()) return { error: "invalid-user" };
	const channel = {
		id: `dm-${crypto.randomBytes(8).toString("hex")}`,
		name: String(name || "Compra").slice(0, 80),
		type: "dm",
		members: [a, b],
		createdBy: a,
		createdAt: new Date().toISOString(),
	};
	channels.push(channel);
	dirty = true;
	saveNow();
	return { channel };
}

export function getOrCreateDmChannel(username, other) {
	const a = String(username || "").trim();
	const b = String(other || "").trim();
	if (!a || !b || a.toLowerCase() === b.toLowerCase()) return { error: "invalid-user" };
	const pair = [a, b].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
	const existing = channels.find(
		(channel) =>
			channel.type === "dm" &&
			channel.members.length === 2 &&
			channel.members.some((m) => m.toLowerCase() === pair[0].toLowerCase()) &&
			channel.members.some((m) => m.toLowerCase() === pair[1].toLowerCase()),
	);
	if (existing) return { channel: existing };
	const channel = {
		id: `dm-${crypto.createHash("sha1").update(pair.map((v) => v.toLowerCase()).join(":")).digest("hex").slice(0, 16)}`,
		name: "",
		type: "dm",
		members: pair,
		createdBy: a,
		createdAt: new Date().toISOString(),
	};
	channels.push(channel);
	dirty = true;
	saveNow();
	return { channel };
}

export function postChatMessage(
	username,
	value,
	{ channelId = GENERAL, attachmentId = "", replyTo = "" } = {},
) {
	const settings = getSettings();
	if (!settings.chatEnabled) return { error: "disabled" };
	const channel = channelFor(username, channelId);
	if (!channel) return { error: "channel" };
	if (
		channel.type === "support" &&
		String(channel.owner || "").toLowerCase() !== String(username || "").toLowerCase()
	) {
		return { error: "forbidden" };
	}
	const text = cleanText(value);
	if (typeof value !== "string" && value) return { error: "empty" };
	if (!text && !attachmentId) return { error: "empty" };
	if ([...text].length > settings.chatMaxLength) return { error: "too_long" };
	const now = Date.now();
	const key = String(username).toLowerCase();
	const entry = lastPost.get(key) || { last: 0, times: [] };
	entry.times = entry.times.filter((t) => now - t < 60_000);
	const slowMs = Math.max(0, Number(settings.chatSlowModeSeconds) || 0) * 1000;
	if (entry.last && now - entry.last < slowMs) {
		return { error: "slow", retryAfter: Math.max(1, Math.ceil((slowMs - (now - entry.last)) / 1000)) };
	}
	if (entry.times.length >= settings.chatMaxPerMinute) {
		return { error: "rate", retryAfter: 60 };
	}
	let attachment = null;
	if (attachmentId) {
		const upload = uploads[String(attachmentId)];
		if (!upload || upload.owner.toLowerCase() !== String(username).toLowerCase()) {
			return { error: "invalid-attachment" };
		}
		attachment = { id: upload.id, name: upload.name, type: upload.type, size: upload.size };
		if (upload.duration) attachment.duration = upload.duration;
		if (upload.waveform?.length) attachment.waveform = upload.waveform;
		if (upload.song) attachment.song = upload.song;
		delete uploads[String(attachmentId)];
	}
	let reply = null;
	if (replyTo) {
		const original = messages.find(
			(item) => item.id === String(replyTo) && item.channelId === channel.id,
		);
		if (original) {
			reply = {
				id: original.id,
				username: original.username,
				text: String(original.text || "").slice(0, 140),
				attachment: original.attachment
					? { type: original.attachment.type, name: original.attachment.name }
					: null,
			};
		}
	}
	const message = {
		id: crypto.randomBytes(8).toString("hex"),
		seq: nextSeq++,
		channelId: channel.id,
		username: String(username).slice(0, 32),
		text,
		at: new Date(now).toISOString(),
		reactions: {},
		attachment,
		poll: null,
		mentions: mentionsIn(text),
		replyTo: reply,
		pinned: false,
		pinnedBy: "",
		pinnedAt: null,
		editedAt: null,
		editedBy: "",
	};
	messages.push(message);
	entry.last = now;
	entry.times.push(now);
	lastPost.set(key, entry);
	revision += 1;
	trimMessages();
	scheduleSave();
	return { message: { ...message } };
}

export function postChatPoll(username, { channelId = GENERAL, question, options } = {}) {
	const settings = getSettings();
	if (!settings.chatEnabled) return { error: "disabled" };
	const channel = channelFor(username, channelId);
	if (!channel) return { error: "channel" };
	const text = cleanText(question);
	const choices = (Array.isArray(options) ? options : [])
		.map((option) => cleanText(option).slice(0, 80))
		.filter(Boolean)
		.slice(0, 6);
	if (!text || text.length > 120 || choices.length < 2) return { error: "invalid-poll" };
	const now = Date.now();
	const key = String(username).toLowerCase();
	const entry = lastPost.get(key) || { last: 0, times: [] };
	entry.times = entry.times.filter((t) => now - t < 60_000);
	const slowMs = Math.max(0, Number(settings.chatSlowModeSeconds) || 0) * 1000;
	if (entry.last && now - entry.last < slowMs) {
		return { error: "slow", retryAfter: Math.max(1, Math.ceil((slowMs - (now - entry.last)) / 1000)) };
	}
	if (entry.times.length >= settings.chatMaxPerMinute) return { error: "rate", retryAfter: 60 };
	const message = {
		id: crypto.randomBytes(8).toString("hex"),
		seq: nextSeq++,
		channelId: channel.id,
		username: String(username).slice(0, 32),
		text,
		at: new Date(now).toISOString(),
		reactions: {},
		attachment: null,
		poll: { question: text, options: choices.map((choice) => ({ text: choice, votes: [] })) },
		mentions: [],
		replyTo: null,
		pinned: false,
		pinnedBy: "",
		pinnedAt: null,
		editedAt: null,
		editedBy: "",
	};
	entry.last = now;
	entry.times.push(now);
	lastPost.set(key, entry);
	messages.push(message);
	revision += 1;
	trimMessages();
	scheduleSave();
	return { message: { ...message } };
}

export function votePoll(username, messageId, optionIndex, channelId) {
	const message = messages.find((item) => item.id === messageId && item.channelId === channelId);
	if (!message?.poll) return { error: "notfound" };
	const channel = channelFor(username, channelId);
	if (!channel) return { error: "forbidden" };
	const index = Number(optionIndex);
	if (!Number.isInteger(index) || !message.poll.options[index]) return { error: "invalid-option" };
	const lower = String(username).toLowerCase();
	const already = message.poll.options[index].votes.some((v) => v.toLowerCase() === lower);
	for (const option of message.poll.options) {
		option.votes = option.votes.filter((v) => v.toLowerCase() !== lower);
	}
	if (!already) message.poll.options[index].votes.push(String(username));
	revision += 1;
	dirty = true;
	scheduleSave();
	return { message: { ...message } };
}

export function toggleReaction(username, messageId, emoji, channelId) {
	const message = messages.find((item) => item.id === messageId && item.channelId === channelId);
	if (!message) return { error: "notfound" };
	if (!channelFor(username, channelId)) return { error: "forbidden" };
	const value = String(emoji || "");
	if (!REACTIONS.has(value)) return { error: "invalid-reaction" };
	const lower = String(username).toLowerCase();
	message.reactions = message.reactions || {};
	const votes = Array.isArray(message.reactions[value]) ? message.reactions[value] : [];
	const exists = votes.some((v) => v.toLowerCase() === lower);
	message.reactions[value] = exists
		? votes.filter((v) => v.toLowerCase() !== lower)
		: [...votes, String(username)];
	if (!message.reactions[value].length) delete message.reactions[value];
	revision += 1;
	dirty = true;
	scheduleSave();
	return { message: { ...message } };
}

export function editChatMessage(
	username,
	messageId,
	value,
	{ channelId = GENERAL } = {},
) {
	const settings = getSettings();
	if (!settings.chatEnabled) return { error: "disabled" };
	const message = messages.find(
		(item) => item.id === String(messageId || "") && item.channelId === channelId,
	);
	if (!message) return { error: "notfound" };
	if (!channelFor(username, channelId)) return { error: "forbidden" };
	const own = String(message.username).toLowerCase() === String(username).toLowerCase();
	if (!own) return { error: "forbidden" };
	if (Date.now() - new Date(message.at).getTime() > EDIT_WINDOW_MS) {
		return { error: "edit_window" };
	}
	const text = cleanText(value);
	if (!text) return { error: "empty" };
	if ([...text].length > settings.chatMaxLength) return { error: "too_long" };
	message.text = text;
	message.mentions = mentionsIn(text);
	message.editedAt = new Date().toISOString();
	message.editedBy = String(username).slice(0, 32);
	revision += 1;
	dirty = true;
	scheduleSave();
	return { message: { ...message } };
}

export function pinChatMessage(username, messageId, channelId, pinned) {
	const message = messages.find(
		(item) => item.id === String(messageId || "") && item.channelId === channelId,
	);
	if (!message) return { error: "notfound" };
	if (!channelFor(username, channelId)) return { error: "forbidden" };
	message.pinned = !!pinned;
	message.pinnedBy = pinned ? String(username).slice(0, 32) : "";
	message.pinnedAt = pinned ? new Date().toISOString() : null;
	revision += 1;
	dirty = true;
	scheduleSave();
	return { message: { ...message } };
}

export function listChatPinned(username, channelId = GENERAL) {
	const channel = channelFor(username, channelId);
	if (!channel) return { error: "forbidden" };
	return {
		messages: messages
			.filter((message) => message.channelId === channel.id && message.pinned)
			.sort((a, b) => new Date(b.pinnedAt || 0) - new Date(a.pinnedAt || 0))
			.slice(0, 20)
			.map((message) => ({ ...message })),
	};
}

export function searchChat(
	username,
	{ query = "", channelId = "", limit = SEARCH_LIMIT } = {},
) {
	const needle = String(query || "").trim().toLowerCase();
	if (needle.length < 2) return { messages: [] };
	const visible = new Set(
		channels
			.filter((channel) => canSeeChannel(username, channel))
			.map((channel) => channel.id),
	);
	if (channelId && !visible.has(channelId)) return { error: "forbidden" };
	const max = Math.min(100, Math.max(1, Number(limit) || SEARCH_LIMIT));
	const found = messages
		.filter((message) => {
			if (!visible.has(message.channelId)) return false;
			if (channelId && message.channelId !== channelId) return false;
			const text = String(message.text || "").toLowerCase();
			const author = String(message.username || "").toLowerCase();
			return text.includes(needle) || author.includes(needle);
		})
		.sort((a, b) => b.seq - a.seq)
		.slice(0, max);
	return { messages: found.map((message) => ({ ...message })) };
}

function parseWaveform(value) {
	const parts = Array.isArray(value) ? value : String(value || "").split(",");
	const peaks = parts
		.map((entry) => Math.round(Number(entry)))
		.filter((entry) => Number.isFinite(entry))
		.slice(0, 64)
		.map((entry) => Math.min(100, Math.max(4, entry)));
	return peaks.length >= 8 ? peaks : null;
}

function attachmentUsage() {
	const byUser = new Map();
	let total = 0;
	const add = (owner, size) => {
		const value = Math.max(0, Number(size) || 0);
		total += value;
		const key = String(owner || "").toLowerCase();
		if (key) byUser.set(key, (byUser.get(key) || 0) + value);
	};
	for (const upload of Object.values(uploads)) add(upload.owner, upload.size);
	for (const message of messages) {
		if (message.attachment?.id) add(message.username, message.attachment.size);
	}
	return { total, byUser };
}

export async function saveChatUpload(
	username,
	buffer,
	{ name = "archivo", type = "", duration = 0, waveform = "", includeLyrics = true } = {},
) {
	if (!Buffer.isBuffer(buffer) || !buffer.length) return { error: "empty" };
	if (buffer.length > MAX_FILE) return { error: "too_large" };
	const mime = String(type || "").toLowerCase().split(";")[0].trim();
	if (!MIME_EXT[mime]) return { error: "invalid-type" };
	if (mime.startsWith("image/")) {
		const png = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
		const jpg = buffer[0] === 0xff && buffer[1] === 0xd8;
		const gif = buffer.subarray(0, 6).toString() === "GIF89a" || buffer.subarray(0, 6).toString() === "GIF87a";
		const webp = buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP";
		if (!png && !jpg && !gif && !webp) return { error: "invalid-type" };
	}
	if (mime.startsWith("audio/")) {
		const head = buffer.subarray(0, 12);
		const webm = head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
		const ogg = head.subarray(0, 4).toString() === "OggS";
		const mp4 = head.subarray(4, 8).toString() === "ftyp";
		const mp3 =
			head.subarray(0, 3).toString() === "ID3" ||
			(buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
		const wav = head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WAVE";
		if (!webm && !ogg && !mp4 && !mp3 && !wav) return { error: "invalid-type" };
	}
	if (mime === "application/pdf" && buffer.subarray(0, 4).toString() !== "%PDF") return { error: "invalid-type" };
	const settings = getSettings();
	const maxTotal = Math.max(16, Number(settings.chatUploadMaxTotalMB) || 256) * 1024 * 1024;
	const maxUser = Math.max(8, Number(settings.chatUploadMaxPerUserMB) || 50) * 1024 * 1024;
	const usage = attachmentUsage();
	const userBytes = usage.byUser.get(String(username || "").toLowerCase()) || 0;
	if (usage.total + buffer.length > maxTotal) return { error: "quota" };
	if (userBytes + buffer.length > maxUser) return { error: "user_quota" };
	try {
		const stat = fs.statfsSync(DATA_DIR);
		if (stat.bavail * stat.bsize < 512 * 1024 * 1024) return { error: "disk" };
	} catch {}
	const id = crypto.randomBytes(16).toString("hex");
	fs.mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 });
	fs.writeFileSync(path.join(UPLOAD_DIR, `${id}.bin`), buffer, { mode: 0o600 });
	const seconds = Math.max(0, Math.min(300, Math.round(Number(duration) || 0)));
	const peaks = mime.startsWith("audio/") ? parseWaveform(waveform) : null;
	const upload = {
		id,
		owner: String(username).slice(0, 32),
		name: String(name || "archivo").replace(/[^\w.\- ()]/g, "").slice(0, 120) || "archivo",
		type: mime,
		size: buffer.length,
		createdAt: new Date().toISOString(),
	};
	if (mime.startsWith("audio/") && seconds) upload.duration = seconds;
	if (peaks) upload.waveform = peaks;
	// Se registra la subida antes de parsear metadatos: los bytes ya cuentan
	// en la cuota aunque el análisis tarde o falle.
	uploads[id] = upload;
	dirty = true;
	scheduleSave();
	if (mime.startsWith("audio/")) {
		try {
			const meta = await readSongFromBuffer(buffer, {
				mime,
				name: upload.name,
				duration: seconds,
			});
			if (meta.title || meta.artist) {
				upload.song = await enrichSongMetadata(meta, { lyrics: includeLyrics });
				dirty = true;
				scheduleSave();
			}
		} catch (err) {
			console.error("[chat] no se pudo analizar la canción:", err.message);
		}
	}
	return { upload };
}

export function getChatAttachment(id) {
	const clean = String(id || "");
	if (!/^[a-f0-9]{32}$/.test(clean)) return null;
	const full = path.join(UPLOAD_DIR, `${clean}.bin`);
	if (!fs.existsSync(full)) return null;
	return { path: full };
}

export function listChat({
	username,
	channelId = GENERAL,
	after = 0,
	before = 0,
	limit = 200,
} = {}) {
	const channel = channelFor(username, channelId);
	if (!channel) return { error: "forbidden" };
	if (trimMessages()) scheduleSave();
	const afterSeq = Math.max(0, Number.parseInt(after, 10) || 0);
	const beforeSeq = Math.max(0, Number.parseInt(before, 10) || 0);
	const max = Math.min(500, Math.max(1, Number.parseInt(limit, 10) || 200));
	const all = messages.filter((message) => message.channelId === channel.id);
	const oldestSeq = all.length ? all[0].seq : nextSeq;
	const selected = beforeSeq
		? all.filter((message) => message.seq < beforeSeq).slice(-max)
		: afterSeq > 0
			? all.filter((message) => message.seq > afterSeq).slice(0, max)
			: all.slice(-max);
	const lower = String(username || "").toLowerCase();
	const pinned = all.filter((message) => message.pinned);
	return {
		channelId: channel.id,
		messages: selected.map((message) => ({ ...message })),
		pinned: pinned
			.sort((a, b) => new Date(b.pinnedAt || 0) - new Date(a.pinnedAt || 0))
			.slice(0, 20)
			.map((message) => ({ ...message })),
		latestSeq: all.length ? all[all.length - 1].seq : nextSeq - 1,
		oldestSeq: selected.length ? selected[0].seq : oldestSeq,
		readSeq: Number(reads[lower]?.[channel.id]) || 0,
		hasMore: selected.length
			? all.some((message) => message.seq < selected[0].seq)
			: all.length > 0,
		generation,
		revision,
		reset: !beforeSeq && afterSeq > 0 && afterSeq < oldestSeq - 1,
	};
}

export function getChatMessage(id) {
	return messages.find((message) => message.id === String(id || "")) || null;
}

export function deleteDmChannel(channelId) {
	const channel = channels.find((item) => item.id === String(channelId || "") && item.type === "dm");
	if (!channel) return { error: "notfound" };
	removeChannelMessages(channel.id);
	channels = channels.filter((item) => item.id !== channel.id);
	dirty = true;
	saveNow();
	return { ok: true };
}

export function deleteChatMessage(id) {
	const index = messages.findIndex((message) => message.id === String(id || ""));
	if (index === -1) return null;
	const [removed] = messages.splice(index, 1);
	removeFile(removed);
	generation += 1;
	revision += 1;
	dirty = true;
	saveNow();
	return { ...removed };
}

export function deleteChatMessagesByUser(username) {
	const wanted = String(username || "").toLowerCase();
	const before = messages.length;
	// Canales de soporte propios: se cierran actualizando sus tickets.
	for (const channel of [...channels]) {
		if (
			channel.type === "support" &&
			String(channel.owner || "").toLowerCase() === wanted
		) {
			deleteSupportChannel(channel, { status: "closed" });
		}
	}
	for (const message of messages) {
		if (message.username.toLowerCase() === wanted) removeFile(message);
	}
	messages = messages.filter((message) => message.username.toLowerCase() !== wanted);
	// Membresías en canales (DMs, grupos y clase): sin esto, una cuenta
	// recreada con el mismo nombre heredaría conversaciones privadas.
	for (const channel of channels) {
		if (Array.isArray(channel.members)) {
			channel.members = channel.members.filter(
				(name) => String(name).toLowerCase() !== wanted,
			);
		}
		if (Array.isArray(channel.staffOpenedBy)) {
			channel.staffOpenedBy = channel.staffOpenedBy.filter(
				(name) => String(name).toLowerCase() !== wanted,
			);
		}
	}
	for (const [owner, map] of Object.entries(aliases || {})) {
		if (String(owner).toLowerCase() === wanted) {
			delete aliases[owner];
			continue;
		}
		for (const target of Object.keys(map || {})) {
			if (String(target).toLowerCase() === wanted) delete map[target];
		}
	}
	for (const [id, upload] of Object.entries(uploads || {})) {
		if (String(upload.owner || "").toLowerCase() !== wanted) continue;
		try {
			fs.rmSync(path.join(UPLOAD_DIR, `${id}.bin`), { force: true });
		} catch {}
		delete uploads[id];
	}
	delete reads[wanted];
	lastPost.delete(wanted);
	try {
		const friendState = getFriendState(username);
		for (const friend of friendState.friends || []) removeFriend(username, friend);
		for (const name of friendState.incoming || []) rejectFriendRequest(username, name);
		for (const name of friendState.outgoing || []) cancelFriendRequest(username, name);
	} catch {}
	generation += 1;
	revision += 1;
	dirty = true;
	saveNow();
	return before - messages.length;
}

export function clearChat() {
	for (const message of messages) removeFile(message);
	messages = [];
	reads = {};
	uploads = {};
	generation += 1;
	revision += 1;
	lastPost.clear();
	dirty = true;
	saveNow();
}

export function listChatNotifications(username, { after = 0, limit = 10 } = {}) {
	const lower = String(username || "").toLowerCase();
	const visible = new Set(
		channels
			.filter((channel) => canSeeChannel(username, channel))
			.map((channel) => channel.id),
	);
	const afterSeq = Math.max(0, Number.parseInt(after, 10) || 0);
	const max = Math.min(20, Math.max(1, Number.parseInt(limit, 10) || 10));
	const found = messages
		.filter(
			(message) =>
				message.seq > afterSeq &&
				visible.has(message.channelId) &&
				String(message.username).toLowerCase() !== lower,
		)
		.slice(-max);
	return {
		messages: found.map((message) => ({ ...message })),
		latestSeq: messages.length ? messages[messages.length - 1].seq : 0,
		unread: getChatUnread(username).unread,
	};
}

export function getChatUnread(username) {
	const lower = String(username || "").toLowerCase();
	let unread = 0;
	const perChannel = [];
	for (const channel of listChatChannels(username)) {
		if (channel.unread) perChannel.push(channel);
		unread += channel.unread;
	}
	return {
		unread,
		read: 0,
		latestSeq: messages.length ? messages[messages.length - 1].seq : nextSeq - 1,
		channels: perChannel,
	};
}

export function markChatRead(username, channelId = GENERAL, seq = 0) {
	const lower = String(username || "").toLowerCase();
	if (!channelFor(username, channelId)) return { error: "forbidden" };
	const value = Math.max(0, Number.parseInt(seq, 10) || 0);
	reads[lower] = reads[lower] || {};
	if ((reads[lower][channelId] || 0) < value) {
		reads[lower][channelId] = value;
		dirty = true;
		scheduleSave();
	}
	return { ok: true };
}

export function exportChat() {
	return {
		generation,
		revision,
		messages: messages.map((message) => ({ ...message })),
		channels: channels.map((channel) => ({ ...channel })),
		reads: JSON.parse(JSON.stringify(reads)),
		uploads: JSON.parse(JSON.stringify(uploads)),
	};
}

export function touchChat() {
	revision += 1;
	scheduleSave();
}

export function flushChat() {
	saveNow();
}

load();
setInterval(() => {
	if (trimMessages()) scheduleSave();
}, 10 * 60 * 1000).unref();

export function isChannelMember(username, channelId) {
	return !!channelFor(username, channelId);
}

export function getChatAttachmentMessage(attachmentId) {
	const id = String(attachmentId || "");
	return messages.find((message) => message.attachment?.id === id) || null;
}
