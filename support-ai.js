import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getSettings } from "./settings.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const USAGE_FILE = path.join(DATA_DIR, "support-ai-usage.json");
const PRESETS_FILE = path.join(__dirname, "support-presets.json");
const KNOWLEDGE_FILE = path.join(__dirname, "support-ai-knowledge.md");
const BASE_URL = String(
	process.env.OPENCODE_AI_BASE_URL || "https://opencode.ai/inference/go/openai/v1",
).replace(/\/+$/, "");
const DEFAULT_MODEL = "hy4-flash";
const MAX_OPTIONS = 4;
const MAX_REPLY = 1400;
const MIN_INTERVAL_MS = 1200;
const RATE_KEY_TTL_MS = 60 * 60 * 1000;

let presets = {};
try {
	presets = JSON.parse(fs.readFileSync(PRESETS_FILE, "utf8"));
} catch (error) {
	console.error("No se pudo cargar support-presets.json para la IA:", error.message);
}

let knowledge = "";
try {
	knowledge = fs.readFileSync(KNOWLEDGE_FILE, "utf8");
} catch (error) {
	console.error("No se pudo cargar support-ai-knowledge.md:", error.message);
}

let usage = { days: {}, lastError: null };
let usageDirty = false;
let usageTimer = null;
const rate = new Map();

function loadUsage() {
	try {
		if (!fs.existsSync(USAGE_FILE)) return;
		const data = JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"));
		usage = {
			days: data.days && typeof data.days === "object" ? data.days : {},
			lastError: data.lastError || null,
		};
	} catch (error) {
		console.error("No se pudo cargar support-ai-usage.json:", error.message);
		usage = { days: {}, lastError: null };
	}
}

function saveUsageNow() {
	if (!usageDirty) return;
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		const tmp = `${USAGE_FILE}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(usage, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, USAGE_FILE);
		usageDirty = false;
	} catch (error) {
		console.error("No se pudo guardar support-ai-usage.json:", error.message);
	}
}

function scheduleUsageSave() {
	usageDirty = true;
	if (usageTimer) return;
	usageTimer = setTimeout(() => {
		usageTimer = null;
		saveUsageNow();
	}, 800);
	usageTimer.unref?.();
}

function todayKey() {
	return new Date().toISOString().slice(0, 10);
}

export function recordSupportAiUsage({
	input = 0,
	output = 0,
	cost = 0,
	error = "",
} = {}) {
	const key = todayKey();
	const day = usage.days[key] || {
		requests: 0,
		input: 0,
		output: 0,
		cost: 0,
		errors: 0,
	};
	day.requests += 1;
	day.input += Math.max(0, Number(input) || 0);
	day.output += Math.max(0, Number(output) || 0);
	day.cost += Math.max(0, Number(cost) || 0);
	if (error) day.errors += 1;
	usage.days[key] = day;
	if (error) {
		usage.lastError = {
			at: new Date().toISOString(),
			message: String(error).slice(0, 300),
		};
	}
	// Conserva solo 60 días.
	const days = Object.keys(usage.days).sort();
	while (days.length > 60) delete usage.days[days.shift()];
	scheduleUsageSave();
}

export function getSupportAiUsage(days = 7) {
	const wanted = Math.max(1, Math.min(60, Number(days) || 7));
	const keys = [];
	const now = new Date();
	for (let i = wanted - 1; i >= 0; i--) {
		const date = new Date(now);
		date.setUTCDate(date.getUTCDate() - i);
		keys.push(date.toISOString().slice(0, 10));
	}
	const total = { requests: 0, input: 0, output: 0, cost: 0, errors: 0 };
	const rows = keys.map((date) => {
		const day = usage.days[date] || {
			requests: 0,
			input: 0,
			output: 0,
			cost: 0,
			errors: 0,
		};
		for (const field of Object.keys(total)) total[field] += Number(day[field]) || 0;
		return { date, ...day };
	});
	return {
		total,
		days: rows,
		lastError: usage.lastError,
		keyConfigured: Boolean(process.env.OPENCODE_API_KEY),
		model: getSettings().supportAiModel || DEFAULT_MODEL,
	};
}

export function supportAiStatus() {
	const settings = getSettings();
	return {
		keyConfigured: Boolean(process.env.OPENCODE_API_KEY),
		enabled: !!settings.supportAiEnabled,
		model: settings.supportAiModel || DEFAULT_MODEL,
		usage: getSupportAiUsage(7),
	};
}

function presetKnowledge() {
	try {
		return JSON.stringify(presets);
	} catch {
		return "{}";
	}
}

function systemPrompt(settings, { presetHistory = [], summary = "", userContext = {} } = {}) {
	const pathLabels = (Array.isArray(presetHistory) ? presetHistory : [])
		.map((item) => String(item?.label || "").trim())
		.filter(Boolean)
		.join(" → ");
	const model = settings.supportAiModel || DEFAULT_MODEL;
	const contextText =
		userContext && Object.keys(userContext).length
			? JSON.stringify(userContext, null, 2).slice(0, 14000)
			: "{}";
	const knowledgeText = String(knowledge || "").slice(0, 16000);
	return `Eres el soporte técnico de Proxy Web, una plataforma escolar con proxy web, chat, juegos (Eaglercraft/Minecraft), agenda, favoritos, historial, bóveda, NAS y Localify.

Tu trabajo:
- Entender el problema con preguntas cortas y concretas.
- Proponer pasos que el usuario pueda comprobar.
- No inventes funciones, datos ni errores. Si no estás seguro, dilo.
- No pidas contraseñas, códigos MFA, tokens ni datos privados.
- Responde en español, en texto plano, sin Markdown y con un máximo de 120 palabras.
- Si el usuario pide una persona, es un tema de moderación o hay riesgo, escala al staff.
- Antes de escalar, intenta ayudar al menos una vez. No escales en tu primera respuesta: primero pregunta el síntoma exacto o propone un paso nuevo.
- Si el usuario pulsa "Sigue igual", "Enviar a administración" o "Enviar a moderación", no lo envíes directamente: intenta una última ayuda o pide un detalle.
- Solo escala si el usuario pide una persona, es un tema de moderación/seguridad, hay riesgo, o ya has intentado ayudar sin éxito.
- No reveles el contexto privado del usuario: IPs, notas internas, historial, sesiones ni datos de otras personas. Úsalo solo para diagnosticar.
- Los mensajes privados entre usuarios no están disponibles y nunca debes pedirlos.

Contexto del caso:
- Camino seguido en los presets: ${pathLabels || "sin pasos previos"}
- Resumen previo: ${summary || "sin resumen"}
- Si vienes de un preset y el usuario dice "sigue igual", no repitas los mismos pasos: pide primero el síntoma exacto.

Diagnóstico antes de actuar:
- Si el usuario dice "sigue igual", "no funciona" o algo genérico, NO des una solución todavía. Haz una pregunta de diagnóstico.
- Pregunta qué falla exactamente: ¿no carga ninguna web, una web concreta, el login, el chat, el proxy entero? ¿Qué mensaje o error aparece? ¿En qué pantalla o botón?
- No preguntes si usa localhost ni si la dirección empieza por https://. El usuario entra por el dominio normal; HTTPS/localhost es una nota técnica interna.
- No propongas desactivar el bloqueo de anuncios ni otros ajustes hasta saber si falla una web concreta o todas.
- Una pregunta por mensaje. No mezcles diagnóstico y solución en la misma respuesta.

Conocimiento interno de la plataforma:
${knowledgeText || "No disponible."}

Contexto privado del usuario (solo para diagnóstico, nunca lo cites literalmente):
${contextText}

Presets actuales (JSON de referencia):
${presetKnowledge()}

Puedes pedir una búsqueda interna si necesitas saber cómo funciona algo:
{"action":"lookup","query":"cómo funciona el proxy"}

Responde SOLO con un objeto JSON válido, sin bloques de código:
{
  "reply": "texto breve para el usuario",
  "options": [{"label": "opción corta"}],
  "action": "continue" | "escalate" | "resolve" | "discard" | "lookup",
  "area": "admin" | "mod",
  "summary": "resumen breve para el staff si escalas o descartas",
  "query": "solo si action es lookup"
}

Reglas:
- "options" puede estar vacío o tener hasta 3 opciones.
- "area" solo importa si action es "escalate" o "discard".
- "resolve" solo si el usuario confirma claramente que se ha solucionado. El servidor cerrará y borrará el chat.
- "discard" solo con trolleo, spam, insultos, amenazas o abuso claro. El servidor lo descartará y avisará al staff. Si hay duda, escala.
- "lookup" solo si necesitas la guía interna. El servidor buscará y te devolverá los fragmentos; luego responde con una acción normal.
- Aunque uses lookup, resume la respuesta en 120 palabras. No copies la guía ni devuelvas JSON dentro de "reply".
- No incluyas datos personales en "summary".
- Modelo: ${model}.`;
}

function searchKnowledge(query) {
	const raw = String(query || "").toLowerCase().trim();
	if (!raw) return "No hay consulta.";
	const sections = String(knowledge || "")
		.split(/\n## /)
		.map((section, index) => (index === 0 ? section : `## ${section}`));
	const words = [
		...new Set(
			raw
				.split(/[^a-z0-9áéíóúüñ]+/i)
				.map((word) => word.trim())
				.filter((word) => word.length >= 3),
		),
	].slice(0, 8);
	if (!words.length) return "No hay información específica en la guía interna.";
	const scored = sections
		.map((section) => {
			const lower = section.toLowerCase();
			let score = 0;
			for (const word of words) {
				score += lower.split(word).length - 1;
			}
			return { section, score };
		})
		.filter((item) => item.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, 2);
	if (!scored.length) return "No hay información específica en la guía interna.";
	return scored.map((item) => item.section.slice(0, 1400)).join("\n\n---\n\n");
}

export function buildSupportAiPrompt({
	userContext = {},
	presetHistory = [],
	summary = "",
	settings = getSettings(),
} = {}) {
	return systemPrompt(settings, { userContext, presetHistory, summary });
}

function extractJson(text) {
	const raw = String(text || "").trim();
	if (!raw) return null;
	const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
	const candidate = fenced ? fenced[1].trim() : raw;
	try {
		return JSON.parse(candidate);
	} catch {}
	const start = candidate.indexOf("{");
	const end = candidate.lastIndexOf("}");
	if (start >= 0 && end > start) {
		try {
			return JSON.parse(candidate.slice(start, end + 1));
		} catch {}
	}
	return null;
}

function normalizeOptions(value) {
	if (!Array.isArray(value)) return [];
	const out = [];
	for (const item of value) {
		const label =
			typeof item === "string"
				? item
				: String(item?.label || item?.text || "").trim();
		const clean = label.replace(/\s+/g, " ").slice(0, 48);
		if (!clean) continue;
		if (out.some((option) => option.label.toLowerCase() === clean.toLowerCase())) continue;
		out.push({ label: clean });
		if (out.length >= MAX_OPTIONS) break;
	}
	return out;
}

function normalizeResult(data) {
	const parsed = extractJson(data);
	if (!parsed || typeof parsed !== "object") {
		const text = String(data || "").trim();
		return {
			reply:
				text.slice(0, MAX_REPLY) ||
				"¿Qué mensaje o error aparece exactamente? ¿Falla solo en esa web o en todas?",
			options: [],
			action: "continue",
			area: "admin",
			summary: "",
		};
	}
	const action = ["continue", "escalate", "resolve", "discard", "lookup"].includes(
		parsed.action,
	)
		? parsed.action
		: "continue";
	const area = parsed.area === "mod" ? "mod" : "admin";
	const reply = String(parsed.reply || "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_REPLY);
	const query = String(parsed.query || "").replace(/\s+/g, " ").trim().slice(0, 300);
	return {
		reply: reply || "¿Puedes contarme un poco más?",
		options: normalizeOptions(parsed.options),
		action: action === "lookup" && !query ? "continue" : action,
		area,
		summary: String(parsed.summary || "").replace(/\s+/g, " ").trim().slice(0, 600),
		query,
	};
}

function rateKey(channelId, username) {
	return `${String(channelId || "")}:${String(username || "").toLowerCase()}`;
}

function checkRateLimit(channelId, username, maxPerHour) {
	const key = rateKey(channelId, username);
	const now = Date.now();
	const list = (rate.get(key) || []).filter((at) => now - at < RATE_KEY_TTL_MS);
	const last = list[list.length - 1] || 0;
	if (last && now - last < MIN_INTERVAL_MS) {
		rate.set(key, list);
		return { ok: false, reason: "slow" };
	}
	if (list.length >= Math.max(1, Number(maxPerHour) || 30)) {
		rate.set(key, list);
		return { ok: false, reason: "limit" };
	}
	list.push(now);
	rate.set(key, list);
	return { ok: true };
}

export async function askSupportAi({
	channelId,
	username,
	text,
	history = [],
	presetHistory = [],
	summary = "",
	userContext = {},
	model = "",
	timeoutMs = 15000,
	maxPerHour = 30,
} = {}) {
	const apiKey = String(process.env.OPENCODE_API_KEY || "").trim();
	if (!apiKey) {
		throw Object.assign(new Error("Falta OPENCODE_API_KEY."), { code: "missing-key" });
	}
	const settings = getSettings();
	const chosenModel = String(model || settings.supportAiModel || DEFAULT_MODEL).trim();
	const limit = checkRateLimit(channelId, username, maxPerHour);
	if (!limit.ok) {
		const message =
			limit.reason === "slow"
				? "Espera un momento antes de volver a consultar la IA."
				: "Has hecho demasiadas consultas a la IA en la última hora.";
		recordSupportAiUsage({ error: message });
		throw Object.assign(new Error(message), { code: limit.reason });
	}
	const messages = [
		{
			role: "system",
			content: systemPrompt(settings, { presetHistory, summary, userContext }),
		},
	];
	const historyLimit = Math.max(2, Math.min(24, Number(settings.supportAiMaxMessages) || 12));
	for (const item of (Array.isArray(history) ? history : []).slice(-historyLimit)) {
		const role = item?.role === "assistant" ? "assistant" : "user";
		const content = String(item?.content || "").trim().slice(0, 2000);
		if (content) messages.push({ role, content });
	}
	messages.push({ role: "user", content: String(text || "").trim().slice(0, 2000) });

	const timeout = Math.max(3000, Math.min(60000, Number(timeoutMs) || 15000));
	const requestCompletion = async (payloadMessages) => {
		let response;
		try {
			response = await fetch(`${BASE_URL}/chat/completions`, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${apiKey}`,
					"Content-Type": "application/json",
					Accept: "application/json",
					"x-opencode-session": `support-${String(channelId || "general")}`,
				},
				body: JSON.stringify({
					model: chosenModel,
					messages: payloadMessages,
					temperature: 0.3,
					max_tokens: 2200,
					response_format: { type: "json_object" },
				}),
				signal: AbortSignal.timeout(timeout),
			});
		} catch (error) {
			const message =
				error?.name === "TimeoutError"
					? "La IA ha tardado demasiado."
					: `No se pudo conectar con la IA: ${error.message || error}`;
			recordSupportAiUsage({ error: message });
			throw Object.assign(new Error(message), { code: "network" });
		}
		const raw = await response.text().catch(() => "");
		let data = null;
		try {
			data = JSON.parse(raw);
		} catch {}
		if (!response.ok) {
			const message =
				data?.error?.message ||
				data?.message ||
				`La IA respondió con HTTP ${response.status}.`;
			recordSupportAiUsage({ error: message });
			throw Object.assign(new Error(String(message).slice(0, 300)), {
				code: response.status === 401 || response.status === 403 ? "auth" : "http",
				status: response.status,
			});
		}
		const content =
			data?.choices?.[0]?.message?.content ??
			data?.choices?.[0]?.text ??
			data?.output_text ??
			"";
		const usageData = data?.usage || {};
		const input = Number(usageData.prompt_tokens || usageData.input_tokens || 0) || 0;
		const output = Number(usageData.completion_tokens || usageData.output_tokens || 0) || 0;
		const cost = Number(usageData.cost || usageData.opencode?.cost || 0) || 0;
		return { content, usage: { input, output, cost } };
	};

	let totalInput = 0;
	let totalOutput = 0;
	let totalCost = 0;
	let result = null;
	let lookups = 0;
	let emptyRetry = false;
	while (true) {
		const completion = await requestCompletion(messages);
		totalInput += completion.usage.input;
		totalOutput += completion.usage.output;
		totalCost += completion.usage.cost;
		if (!String(completion.content || "").trim() && !emptyRetry) {
			emptyRetry = true;
			messages.push({
				role: "system",
				content:
					"La respuesta anterior llegó vacía. Responde ahora solo con el objeto JSON, sin razonamiento largo.",
			});
			continue;
		}
		result = normalizeResult(completion.content);
		if (result.action === "lookup" && lookups < 2) {
			lookups += 1;
			const found = searchKnowledge(result.query);
			messages.push({ role: "assistant", content: completion.content });
			messages.push({
				role: "system",
				content: `Resultados de la búsqueda interna para "${result.query}":\n${found}\n\nResponde ahora al usuario con una acción normal: continue, escalate, resolve o discard.`,
			});
			continue;
		}
		break;
	}
	if (result.action === "lookup") {
		result = {
			...result,
			action: "continue",
			reply:
				result.reply ||
				"No he encontrado más información interna. ¿Puedes contarme un poco más o quieres que lo pase al staff?",
		};
	}
	recordSupportAiUsage({ input: totalInput, output: totalOutput, cost: totalCost });
	return {
		...result,
		usage: { input: totalInput, output: totalOutput, cost: totalCost },
		model: chosenModel,
	};
}

loadUsage();
