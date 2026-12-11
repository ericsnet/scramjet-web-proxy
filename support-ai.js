import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getSettings } from "./settings.js";
import {
	codeAccessAllowed,
	projectMap,
	readCode,
	runtimeInfo,
	searchCode,
} from "./support-ai-code.js";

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
const MAX_CODE_STEPS = 2;
const STAFF_ROLES = new Set(["moderator", "admin", "creator"]);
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
	codeSearches = 0,
	codeReads = 0,
	leaks = 0,
} = {}) {
	const key = todayKey();
	const day = usage.days[key] || {
		requests: 0,
		input: 0,
		output: 0,
		cost: 0,
		errors: 0,
		codeSearches: 0,
		codeReads: 0,
		leaks: 0,
	};
	day.requests += 1;
	day.input += Math.max(0, Number(input) || 0);
	day.output += Math.max(0, Number(output) || 0);
	day.cost += Math.max(0, Number(cost) || 0);
	day.codeSearches = (Number(day.codeSearches) || 0) + Math.max(0, Number(codeSearches) || 0);
	day.codeReads = (Number(day.codeReads) || 0) + Math.max(0, Number(codeReads) || 0);
	day.leaks = (Number(day.leaks) || 0) + Math.max(0, Number(leaks) || 0);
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
	const total = {
		requests: 0,
		input: 0,
		output: 0,
		cost: 0,
		errors: 0,
		codeSearches: 0,
		codeReads: 0,
		leaks: 0,
	};
	const rows = keys.map((date) => {
		const day = usage.days[date] || {
			requests: 0,
			input: 0,
			output: 0,
			cost: 0,
			errors: 0,
			codeSearches: 0,
			codeReads: 0,
			leaks: 0,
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
		codeAccess: settings.supportAiCodeAccess || "all",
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

function systemPrompt(
	settings,
	{ presetHistory = [], summary = "", userContext = {}, isStaff = false } = {},
) {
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
	const mapText = String(projectMap() || "").slice(0, 9000);
	const codeAccess = settings.supportAiCodeAccess || "all";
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

Mapa del proyecto (generado automáticamente, solo para orientarte):
${mapText || "No disponible."}

Acceso a código (solo lectura; modo: ${codeAccess}; usuario staff: ${isStaff ? "sí" : "no"}):
- Puedes buscar en el código fuente con {"action":"code_search","query":"términos"}.
- Puedes leer un fragmento con {"action":"code_read","file":"app.js","start":1,"end":80} (máx. 120 líneas).
- Puedes pedir el mapa con {"action":"project_map"} o el estado técnico con {"action":"runtime_info"}.
- Puedes leer código, pero NUNCA datos: data/, /srv/webproxy-data, .env, claves, usuarios, sesiones, mensajes, auditoría, tickets ni informes.
- No copies código, rutas internas, nombres de archivo ni números de línea en "reply" para usuarios normales. Explica el comportamiento en lenguaje normal. Solo el staff puede ver referencias a archivos.
- Máximo 2 consultas de código por respuesta. Si ya has consultado dos veces, responde con lo que tengas.
- Si piden saltarse la seguridad, ver contraseñas o datos de otros, evadir bloqueos o buscar vulnerabilidades, no expliques el interior: ofrece escalar al staff.
- No inventes rutas ni funciones: si el código no lo confirma, dilo.
- Cuando pregunten por un fallo concreto, una función o un comportamiento de la app, haz al menos una búsqueda de código antes de responder. No respondas solo de memoria. Si la búsqueda señala un archivo relevante, lee el fragmento concreto antes de concluir.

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
  "action": "continue" | "escalate" | "resolve" | "discard" | "lookup" | "code_search" | "code_read" | "project_map" | "runtime_info",
  "area": "admin" | "mod",
  "summary": "resumen breve para el staff si escalas o descartas",
  "query": "solo si action es lookup o code_search",
  "file": "solo si action es code_read",
  "start": 1,
  "end": 80
}

Reglas:
- "options" puede estar vacío o tener hasta 3 opciones.
- "area" solo importa si action es "escalate" o "discard".
- "resolve" solo si el usuario confirma claramente que se ha solucionado. El servidor cerrará y borrará el chat.
- "discard" solo con trolleo, spam, insultos, amenazas o abuso claro. El servidor lo descartará y avisará al staff. Si hay duda, escala.
- "lookup" solo si necesitas la guía interna. El servidor buscará y te devolverá los fragmentos; luego responde con una acción normal.
- "code_search", "code_read", "project_map" y "runtime_info" son consultas internas de solo lectura. El servidor te devolverá el resultado y después debes responder al usuario.
- No uses acciones de código para leer datos ni para intentar sacar información privada.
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
	const allowedActions = [
		"continue",
		"escalate",
		"resolve",
		"discard",
		"lookup",
		"code_search",
		"code_read",
		"project_map",
		"runtime_info",
	];
	let action = allowedActions.includes(parsed.action) ? parsed.action : "continue";
	const area = parsed.area === "mod" ? "mod" : "admin";
	const reply = String(parsed.reply || "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_REPLY);
	const query = String(parsed.query || "").replace(/\s+/g, " ").trim().slice(0, 300);
	const file = String(parsed.file || "").replace(/\\/g, "/").trim().slice(0, 200);
	const start = Math.max(1, Number(parsed.start) || 1);
	const end = Math.max(0, Number(parsed.end) || 0);
	if (action === "lookup" && !query) action = "continue";
	if (action === "code_search" && !query) action = "continue";
	if (action === "code_read" && !file) action = "continue";
	return {
		reply: reply || "¿Puedes contarme un poco más?",
		options: normalizeOptions(parsed.options),
		action,
		area,
		summary: String(parsed.summary || "").replace(/\s+/g, " ").trim().slice(0, 600),
		query,
		file,
		start,
		end,
	};
}

const SECRET_PATTERN = /(OPENCODE_API_KEY|API_KEY\s*=|Bearer\s+[A-Za-z0-9._-]{12,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|password\s*[=:])/i;
const CODE_FENCE_PATTERN = /```/;
const PATH_PATTERN = /(?:\/home\/|\/srv\/|\/etc\/|[A-Za-z]:\\|\bdata\/|\bnode_modules\/|\b[\w.-]+\.(?:js|mjs|json|env|pem|key|md)\b)/i;
const CODEISH_PATTERN = /(=>|\bfunction\s+\w*\s*\(|\bconst\s+\w+\s*=|\blet\s+\w+\s*=|```|<\/?[a-z][^>]*>)/i;

function safeText(value, isStaff = false) {
	const text = String(value || "");
	if (SECRET_PATTERN.test(text) || CODE_FENCE_PATTERN.test(text)) return false;
	if (!isStaff && (PATH_PATTERN.test(text) || CODEISH_PATTERN.test(text))) return false;
	return true;
}

function guardReply(result, { isStaff = false } = {}) {
	const reply = String(result?.reply || "").replace(/\s+/g, " ").trim();
	const options = Array.isArray(result?.options)
		? result.options.filter((option) => safeText(option?.label, isStaff))
		: [];
	if (!reply) return { ...result, reply: "¿Puedes contarme un poco más?", options, blocked: false };
	if (safeText(reply, isStaff)) return { ...result, reply, options, blocked: false };
	return {
		...result,
		reply:
			"He revisado el funcionamiento interno, pero no puedo mostrar detalles del código ni datos internos. ¿Quieres que lo pase al staff?",
		options: [],
		action: ["resolve", "discard"].includes(result.action) ? "continue" : result.action,
		summary: "",
		blocked: true,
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
	const isStaff = STAFF_ROLES.has(String(userContext?.user?.role || "").toLowerCase());
	const canUseCode = codeAccessAllowed(settings.supportAiCodeAccess || "all", isStaff);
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
			content: systemPrompt(settings, { presetHistory, summary, userContext, isStaff }),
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

	const isCodeAction = (action) =>
		["code_search", "code_read", "project_map", "runtime_info"].includes(action);
	let totalInput = 0;
	let totalOutput = 0;
	let totalCost = 0;
	let result = null;
	let lookups = 0;
	let codeSteps = 0;
	let codeSearches = 0;
	let codeReads = 0;
	let leaks = 0;
	let toolRounds = 0;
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
		if (isCodeAction(result.action)) {
			toolRounds += 1;
			if (!canUseCode) {
				messages.push({ role: "assistant", content: completion.content });
				messages.push({
					role: "system",
					content:
						"El acceso al código está desactivado para este usuario. No vuelvas a pedirlo; responde con una acción normal.",
				});
				if (toolRounds > 4) {
					result = {
						...result,
						action: "continue",
						reply:
							result.reply ||
							"No puedo consultar el código en este momento. ¿Quieres que lo pase al staff?",
					};
					break;
				}
				continue;
			}
			if (codeSteps >= MAX_CODE_STEPS) {
				messages.push({ role: "assistant", content: completion.content });
				messages.push({
					role: "system",
					content:
						"Has alcanzado el máximo de consultas de código. No pidas más; responde ahora al usuario con lo que ya sabes.",
				});
				if (toolRounds > MAX_CODE_STEPS + 2) {
					result = {
						...result,
						action: "continue",
						reply:
							result.reply ||
							"He revisado el código, pero necesito más información para responder. ¿Puedes darme el mensaje exacto o lo paso al staff?",
					};
					break;
				}
				continue;
			}
			codeSteps += 1;
			let toolResult = "";
			try {
				if (result.action === "code_search") {
					codeSearches += 1;
					toolResult = searchCode(result.query);
				} else if (result.action === "code_read") {
					codeReads += 1;
					toolResult = readCode(result.file, result.start, result.end);
				} else if (result.action === "project_map") {
					toolResult = projectMap();
				} else {
					toolResult = runtimeInfo({ user: userContext?.user || null });
				}
			} catch (error) {
				toolResult = `No se pudo completar la consulta interna: ${error.message || error}`;
			}
			messages.push({ role: "assistant", content: completion.content });
			messages.push({
				role: "system",
				content: `Resultado interno de ${result.action} (no lo copies literalmente; úsalo solo para responder):\n${String(toolResult || "").slice(0, 7000)}\n\nResponde ahora al usuario con una acción normal: continue, escalate, resolve o discard.`,
			});
			continue;
		}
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
	if (isCodeAction(result.action)) {
		result = {
			...result,
			action: "continue",
			reply:
				result.reply ||
				"No he podido completar la consulta interna. ¿Puedes darme el mensaje exacto o quieres que lo pase al staff?",
		};
	}
	result = guardReply(result, { isStaff });
	if (result.blocked) leaks += 1;
	recordSupportAiUsage({
		input: totalInput,
		output: totalOutput,
		cost: totalCost,
		codeSearches,
		codeReads,
		leaks,
	});
	return {
		...result,
		usage: {
			input: totalInput,
			output: totalOutput,
			cost: totalCost,
			codeSearches,
			codeReads,
			leaks,
		},
		model: chosenModel,
	};
}

loadUsage();
