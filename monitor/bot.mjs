import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder, GatewayIntentBits, Partials } from "discord.js";
import { getAllMetrics, queryUserData, runCommand } from "./metrics.mjs";
import { isAudioAttachment, transcribeDiscordAudio } from "./voice.mjs";

function loadEnvFile(file) {
  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {}
}

loadEnvFile("/etc/webproxy/ai.env");
loadEnvFile("/etc/webproxy/monitor.env");

const TOKEN = String(process.env.DISCORD_BOT_TOKEN || "").trim();
const CHANNEL_ID = String(process.env.DISCORD_ADMIN_CHANNEL_ID || "").trim();
const ADMIN_ID = String(process.env.DISCORD_AUTHORIZED_USER_ID || "").trim();
const API_KEY = String(process.env.OPENCODE_API_KEY || "").trim();
const MODEL = String(process.env.OPENCODE_MODEL || "beam-contributor").trim();
const BASE_URL = String(process.env.OPENCODE_AI_BASE_URL || "https://opencode.ai/inference/go/openai/v1").replace(/\/+$/, "");
const DATA_DIR = process.env.MONITOR_DATA_DIR || "/var/lib/webproxy-ai-bot";
const NFS_DATA_DIR = process.env.MONITOR_NFS_DATA_DIR || "/srv/webproxy-data/data";
const MEMORY_FILE = path.join(DATA_DIR, "discord-bot-memory.json");
const SCHEDULES_FILE = path.join(DATA_DIR, "discord-bot-schedules.json");
const ACTIVITY_FILE = path.join(DATA_DIR, "discord-bot-activity.jsonl");
const CAPABILITY_FILE = path.join(DATA_DIR, "discord-bot-capability-requests.json");
const CAPABILITY_MD_FILE = path.join(DATA_DIR, "discord-bot-capability-requests.md");
const PENDING_TTL_MS = 10 * 60 * 1000;

if (!TOKEN || !CHANNEL_ID || !ADMIN_ID) {
  console.error("[bot] Faltan DISCORD_BOT_TOKEN, DISCORD_ADMIN_CHANNEL_ID o DISCORD_AUTHORIZED_USER_ID");
  process.exit(1);
}

const ADMIN_MENTION = `<@${ADMIN_ID}>`;
function mentionText(content = "") {
  const text = String(content || "").trim();
  if (text.includes(ADMIN_MENTION) || text.includes(`<@!${ADMIN_ID}>`)) return text.slice(0, 1900);
  return (text ? `${ADMIN_MENTION} ${text}` : ADMIN_MENTION).slice(0, 1900);
}
function withMention(payload) {
  if (typeof payload === "string") return mentionText(payload);
  return { ...(payload || {}), content: mentionText(payload?.content) };
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
});

// Confirmaciones pendientes de la app (no del agente). Cada propuesta tiene su
// propio id para que los botones solo puedan confirmar la propuesta concreta.
const pending = new Map();
const latestPendingByChannel = new Map();
let pendingSeq = 0;
let lastAlertAt = 0;
let lastAlertKey = "";

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms)),
  ]);
}

const mirrorState = new Map();

function mirrorToNfs(fileName) {
  const localFile = path.join(DATA_DIR, fileName);
  let state = mirrorState.get(fileName);
  if (!state) {
    state = { running: false, pending: false };
    mirrorState.set(fileName, state);
  }
  state.pending = true;
  if (state.running) return;
  state.running = true;
  const run = () => {
    state.pending = false;
    const remoteFile = path.join(NFS_DATA_DIR, fileName);
    const tmp = `${remoteFile}.tmp-${process.pid}`;
    const script = `timeout 4 cp -f ${JSON.stringify(localFile)} ${JSON.stringify(tmp)} && timeout 4 mv -f ${JSON.stringify(tmp)} ${JSON.stringify(remoteFile)}`;
    execFile("bash", ["-lc", script], { timeout: 9000 }, (error) => {
      if (error) console.error("[bot] nfs mirror error", fileName, String(error.message || error).slice(0, 200));
      if (state.pending) run();
      else state.running = false;
    });
  };
  run();
}

async function hydrateFromNfs() {
  for (const fileName of [
    "discord-bot-memory.json",
    "discord-bot-schedules.json",
    "discord-bot-activity.jsonl",
    "discord-bot-capability-requests.json",
    "discord-bot-capability-requests.md",
  ]) {
    const local = path.join(DATA_DIR, fileName);
    const remote = path.join(NFS_DATA_DIR, fileName);
    try {
      const localStat = await fs.promises.stat(local).catch(() => null);
      const remoteStat = await withTimeout(fs.promises.stat(remote), 2000).catch(() => null);
      if (!localStat && !remoteStat) continue;
      if (localStat && (!remoteStat || localStat.mtimeMs > remoteStat.mtimeMs)) {
        mirrorToNfs(fileName);
        continue;
      }
      if (!remoteStat || (localStat && localStat.mtimeMs >= remoteStat.mtimeMs)) continue;
      const data = await withTimeout(fs.promises.readFile(remote), 2000);
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmp = `${local}.tmp`;
      fs.writeFileSync(tmp, data, { mode: 0o600 });
      fs.renameSync(tmp, local);
      console.log("[bot] datos recuperados desde NFS:", fileName);
    } catch (error) {
      console.error("[bot] nfs hydrate error", fileName, error?.message || error);
    }
  }
}

function readMemory() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

function writeMemory(memory) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmp = `${MEMORY_FILE}.tmp`;
    const data = JSON.stringify(memory, null, 2);
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, MEMORY_FILE);
    mirrorToNfs(path.basename(MEMORY_FILE));
  } catch (error) {
    console.error("[bot] memory save error", error?.message || error);
  }
}

function remember(channelId, role, content) {
  const memory = readMemory();
  const list = Array.isArray(memory[channelId]) ? memory[channelId] : [];
  list.push({ role, content: String(content).slice(0, 3000), at: Date.now() });
  memory[channelId] = list.slice(-20);
  writeMemory(memory);
}

function readSchedules() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SCHEDULES_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function writeSchedules(list) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmp = `${SCHEDULES_FILE}.tmp`;
    const data = JSON.stringify(list.slice(0, 30), null, 2);
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, SCHEDULES_FILE);
    mirrorToNfs(path.basename(SCHEDULES_FILE));
  } catch (error) {
    console.error("[bot] schedules save error", error?.message || error);
  }
}

let activitySeq = 0;
function logActivity(type, status, summary, details = {}) {
  const entry = {
    id: `e${Date.now().toString(36)}${(++activitySeq).toString(36)}`,
    at: Date.now(),
    type: String(type || "evento"),
    status: String(status || ""),
    summary: String(summary || "").slice(0, 400),
    details: details && typeof details === "object" ? details : {},
  };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    fs.appendFileSync(ACTIVITY_FILE, JSON.stringify(entry) + "\n", { mode: 0o600 });
    mirrorToNfs(path.basename(ACTIVITY_FILE));
  } catch (error) {
    console.error("[bot] activity log error", error?.message || error);
  }
  return entry;
}

function readActivity(limit = 15) {
  try {
    const lines = fs.readFileSync(ACTIVITY_FILE, "utf8").split(/\r?\n/).filter(Boolean);
    return lines
      .slice(-limit)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readCapabilityRequests() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CAPABILITY_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function capabilityStatusLabel(status) {
  const value = String(status || "pendiente").toLowerCase();
  if (value === "implementada") return "implementada";
  if (value === "descartada") return "descartada";
  if (value === "aceptada") return "aceptada";
  return "pendiente";
}

function capabilityMarkdown(list) {
  const lines = [
    "# Peticiones de capacidad del bot de Discord",
    "",
    `Actualizado: ${formatTimestamp(Date.now(), { seconds: true })}`,
    "",
  ];
  if (!list.length) {
    lines.push("No hay peticiones registradas.");
    return `${lines.join("\n")}\n`;
  }
  const ordered = [...list].sort((a, b) => (Number(b.lastSeenAt) || 0) - (Number(a.lastSeenAt) || 0));
  for (const entry of ordered) {
    lines.push(
      `## ${entry.id} — ${capabilityStatusLabel(entry.status)}`,
      "",
      `- **Capacidad solicitada:** ${entry.capability || "—"}`,
      `- **Veces pedida:** ${Number(entry.count) || 1}`,
      `- **Primera vez:** ${formatTimestamp(entry.createdAt, { seconds: true })}`,
      `- **Última vez:** ${formatTimestamp(entry.lastSeenAt, { seconds: true })}`,
      `- **Petición del usuario:** ${String(entry.userRequest || "—").replace(/\n/g, " ")}`,
      `- **Detalle / limitación:** ${String(entry.details || entry.botReply || "—").replace(/\n/g, " ")}`,
      "",
    );
  }
  return `${lines.join("\n")}\n`;
}

function writeCapabilityRequests(list) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const jsonTmp = `${CAPABILITY_FILE}.tmp`;
    fs.writeFileSync(jsonTmp, JSON.stringify(list, null, 2), { mode: 0o600 });
    fs.renameSync(jsonTmp, CAPABILITY_FILE);
    mirrorToNfs(path.basename(CAPABILITY_FILE));
    const mdTmp = `${CAPABILITY_MD_FILE}.tmp`;
    fs.writeFileSync(mdTmp, capabilityMarkdown(list), { mode: 0o600 });
    fs.renameSync(mdTmp, CAPABILITY_MD_FILE);
    mirrorToNfs(path.basename(CAPABILITY_MD_FILE));
  } catch (error) {
    console.error("[bot] capability requests save error", error?.message || error);
  }
}

let capabilitySeq = 0;
function registerCapabilityRequest({ capability, details, userRequest, botReply }) {
  const list = readCapabilityRequests();
  const cleanCapability = String(capability || userRequest || "Capacidad no especificada").trim().slice(0, 180);
  const key = cleanCapability.toLowerCase().replace(/\s+/g, " ").slice(0, 160);
  const now = Date.now();
  let entry = list.find((item) => String(item.key || "").toLowerCase() === key);
  let created = false;
  if (entry) {
    entry.count = (Number(entry.count) || 1) + 1;
    entry.lastSeenAt = now;
    if (userRequest) entry.userRequest = String(userRequest).slice(0, 500);
    if (details || botReply) entry.details = String(details || botReply).slice(0, 800);
  } else {
    created = true;
    entry = {
      id: `q${Date.now().toString(36)}${(++capabilitySeq).toString(36)}`,
      key,
      capability: cleanCapability,
      details: String(details || botReply || "").slice(0, 800),
      userRequest: String(userRequest || "").slice(0, 500),
      botReply: String(botReply || "").slice(0, 800),
      status: "pendiente",
      count: 1,
      createdAt: now,
      lastSeenAt: now,
    };
    list.push(entry);
  }
  writeCapabilityRequests(list);
  logActivity(
    "peticion_capacidad",
    created ? "registrada" : "actualizada",
    `Petición ${entry.id}: ${entry.capability}`,
    { id: entry.id, capability: entry.capability, count: entry.count, status: entry.status },
  );
  return { entry, created };
}

function capabilityRequestReceipt(entry, created = true) {
  return appReceipt("Petición de capacidad registrada", {
    done: `${created ? "Creó" : "Actualizó"} la petición \`${entry.id}\` (${Number(entry.count) || 1} ${
      Number(entry.count) === 1 ? "vez" : "veces"
    } pedida).`,
    effect: "No se ha cambiado nada más; queda guardada en el backlog para revisarla e implementarla si hace falta.",
    details: [
      `• **Capacidad solicitada:** ${entry.capability}`,
      entry.details ? `• **Detalle:** ${String(entry.details).slice(0, 400)}` : "",
      entry.userRequest ? `• **Tu petición:** ${String(entry.userRequest).slice(0, 300)}` : "",
      `• **Estado:** ${capabilityStatusLabel(entry.status)}`,
    ],
  });
}

function extractCapabilityRequest(result) {
  const request = result?.request;
  if (!request || typeof request !== "object") return null;
  const type = String(request.type || "").trim().toLowerCase();
  if (!["capability_request", "feature_request", "capability", "missing_capability"].includes(type)) {
    return null;
  }
  const capability = String(
    request.capability || request.name || request.title || request.details || request.reason || "",
  )
    .trim()
    .slice(0, 180);
  const details = String(request.details || request.description || request.reason || request.missing || "")
    .trim()
    .slice(0, 800);
  return { capability: capability || "Capacidad no especificada", details };
}

const CAPABILITY_GAP_PATTERNS = [
  /\bno puedo\b/i,
  /\bno tengo (?:acceso|capacidad|permiso|herramientas?|forma de|datos|informaci[oó]n|historial|registro)\b/i,
  /\bno (?:me es|es) posible\b/i,
  /\bno dispongo de\b/i,
  /\bno est[aá] disponible (?:esa|esta|la) (?:capacidad|funci[oó]n|dato|informaci[oó]n)\b/i,
];

function maybeRegisterCapabilityGap(channelId, result, userText) {
  const explicit = extractCapabilityRequest(result);
  if (explicit) {
    return registerCapabilityRequest({
      capability: explicit.capability,
      details: explicit.details,
      userRequest: userText,
      botReply: result?.reply,
    });
  }
  if (result?.request && typeof result.request === "object") return null;
  if (result?.action || result?.schedule || result?.reminder) return null;
  const reply = String(result?.reply || "");
  if (!reply || !CAPABILITY_GAP_PATTERNS.some((pattern) => pattern.test(reply))) return null;
  return registerCapabilityRequest({
    capability: String(userText || reply).trim().slice(0, 180),
    details: reply.slice(0, 800),
    userRequest: userText,
    botReply: reply,
  });
}

function formatTimestamp(ts, { seconds = false } = {}) {
  try {
    return new Date(ts).toLocaleString("es-ES", {
      timeZone: "Europe/Madrid",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

function hostLabel(host) {
  return host === "server" ? "el servidor 192.168.1.250" : "la Raspberry Pi";
}

function describeActionEffect(action, { executed = false } = {}) {
  const command = String(action?.raw || "").trim();
  const service = command.match(/^(?:sudo\s+)?systemctl\s+(restart|start|stop)\s+(webproxy|proxyhd)$/i);
  if (service) {
    const verbs = executed
      ? { restart: "Reinició", start: "Inició", stop: "Detuvo" }
      : { restart: "Reiniciará", start: "Iniciará", stop: "Detendrá" };
    const future = executed
      ? service[1].toLowerCase() === "stop"
        ? " El servicio queda detenido hasta que se vuelva a iniciar."
        : " El servicio queda en marcha tras la operación."
      : service[1].toLowerCase() === "stop"
        ? " El servicio dejará de responder hasta que se vuelva a iniciar."
        : " El servicio quedará en marcha tras la operación.";
    return `${verbs[service[1].toLowerCase()]} el servicio ${service[2].toLowerCase()} en ${hostLabel(action.host)}.${future}`;
  }
  if (/^(?:sudo\s+)?systemctl\s+reboot$/i.test(command)) {
    return executed
      ? `Reinició ${hostLabel(action.host)}; la conexión puede cortarse unos instantes hasta que vuelva a estar disponible.`
      : `Reiniciará ${hostLabel(action.host)}; la conexión se cortará unos instantes y volverá a estar disponible.`;
  }
  if (/^(?:sudo\s+)?systemctl\s+poweroff$/i.test(command)) {
    return executed
      ? `Apagó ${hostLabel(action.host)}; dejará de responder hasta que se encienda de nuevo.`
      : `Apagará ${hostLabel(action.host)}; dejará de responder hasta que se encienda de nuevo.`;
  }
  return executed
    ? `Ejecutó el comando en ${hostLabel(action.host)}; el efecto exacto depende del comando y de su salida.`
    : `Ejecutará el comando en ${hostLabel(action.host)}; el efecto exacto depende del comando y de su salida.`;
}

function receiptColor(status) {
  const value = String(status || "").toLowerCase();
  if (value.includes("pendiente")) return 0xf59e0b;
  if (value.includes("hecho") || value.includes("ejecutad")) return 0x22c55e;
  if (value.includes("detenid")) return 0x84cc16;
  if (value.includes("rechaz") || value.includes("error")) return 0xef4444;
  if (value.includes("incidencia")) return 0xf97316;
  if (value.includes("cancelad") || value.includes("caducad") || value.includes("omitid")) return 0x6b7280;
  return 0x3b82f6;
}

function appReceipt(status, { done = "", effect = "", details = [] } = {}) {
  const lines = [`**Estado:** ${status}`];
  if (done) lines.push(`**Qué ha hecho la app:** ${done}`);
  if (effect) lines.push(`**Qué hará / efecto:** ${effect}`);
  const extra = details.filter(Boolean);
  if (extra.length) lines.push("", ...extra);
  return new EmbedBuilder()
    .setColor(receiptColor(status))
    .setTitle("📋 Registro de la app")
    .setDescription(lines.join("\n").slice(0, 3900))
    .setFooter({ text: "Generado por la app (código, no por la IA)" })
    .setTimestamp();
}

function scheduleProposalDetails(schedule) {
  return [
    `• **Intervalo:** cada ${schedule.intervalMinutes} minutos`,
    `• **Qué hará:** ${schedule.prompt}`,
    `• **Avisar solo si:** ${schedule.condition || "siempre"}`,
    `• **Detener automáticamente cuando:** ${schedule.stopWhen || "nunca"}`,
  ];
}

function reminderProposalDetails(reminder) {
  const when = Date.now() + reminder.delayMinutes * 60 * 1000;
  return [
    `• **Cuándo:** dentro de ${reminder.delayMinutes} minutos (${formatTimestamp(when)})`,
    `• **Recordatorio:** ${reminder.text}`,
  ];
}

function scheduleTaskDetails(task) {
  if (task.type === "reminder") {
    const lines = [
      `• **Recordatorio:** \`${task.id}\``,
      `• **Cuándo:** ${formatTimestamp(task.nextRunAt)}`,
      `• **Texto:** ${task.prompt}`,
    ];
    if (task.enabled === false) lines.push("• **Estado:** ya entregado, no se repetirá");
    else lines.push("• **Estado:** pendiente de entregar");
    return lines;
  }
  const lines = [
    `• **Tarea:** \`${task.id}\``,
    ...scheduleProposalDetails(task),
    `• **Próxima ejecución:** ${formatTimestamp(task.nextRunAt)}`,
  ];
  if (task.enabled === false) lines.push("• **Estado:** detenida, no se volverá a ejecutar");
  return lines;
}

function cleanConditionText(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/\s+/g, " ");
  if (!text || /^(null|none|ninguna|ninguno|n\/a|no aplica)$/i.test(text)) return null;
  return text.slice(0, 400);
}

function addSchedule(channelId, schedule) {
  const interval = Math.max(1, Math.min(10080, Math.round(Number(schedule?.intervalMinutes) || 0)));
  const prompt = String(schedule?.prompt || "").trim().slice(0, 600);
  if (!interval || prompt.length < 5) return null;
  const list = readSchedules();
  if (list.length >= 20) return null;
  const task = {
    id: "t" + Date.now().toString(36),
    channelId,
    intervalMinutes: interval,
    prompt,
    condition: cleanConditionText(schedule?.condition),
    stopWhen: cleanConditionText(schedule?.stopWhen),
    enabled: true,
    createdAt: Date.now(),
    nextRunAt: Date.now() + interval * 60 * 1000,
  };
  list.push(task);
  writeSchedules(list);
  return task;
}

function validateSchedule(schedule) {
  if (!schedule || typeof schedule !== "object") return null;
  const rawInterval = Number(schedule.intervalMinutes);
  const prompt = String(schedule.prompt || "").trim().slice(0, 600);
  if (!Number.isFinite(rawInterval) || rawInterval < 1) {
    return { error: "El intervalo debe ser de al menos 1 minuto." };
  }
  if (rawInterval > 10080) {
    return { error: "El intervalo máximo es 10080 minutos (7 días)." };
  }
  if (prompt.length < 5) {
    return { error: "La tarea programada necesita una descripción de al menos 5 caracteres." };
  }
  return {
    intervalMinutes: Math.round(rawInterval),
    prompt,
    condition: cleanConditionText(schedule.condition),
    stopWhen: cleanConditionText(schedule.stopWhen),
  };
}

function addReminder(channelId, reminder) {
  const delay = Math.round(Number(reminder?.delayMinutes) || 0);
  const text = String(reminder?.text || "").trim().slice(0, 500);
  if (!Number.isFinite(delay) || delay < 1 || delay > 43200 || text.length < 2) return null;
  const list = readSchedules();
  if (list.length >= 20) return null;
  const dueAt = Date.now() + delay * 60 * 1000;
  const task = {
    id: "r" + Date.now().toString(36),
    type: "reminder",
    channelId,
    prompt: text,
    enabled: true,
    createdAt: Date.now(),
    nextRunAt: dueAt,
  };
  list.push(task);
  writeSchedules(list);
  return task;
}

function validateReminder(reminder) {
  if (!reminder || typeof reminder !== "object") return null;
  const delay = Number(reminder.delayMinutes);
  const text = String(reminder.text || reminder.prompt || "").trim().slice(0, 500);
  if (!Number.isFinite(delay) || delay < 1) {
    return { error: "El recordatorio debe ser dentro de al menos 1 minuto." };
  }
  if (delay > 43200) {
    return { error: "El recordatorio máximo es dentro de 43200 minutos (30 días)." };
  }
  if (text.length < 2) {
    return { error: "El recordatorio necesita un texto de al menos 2 caracteres." };
  }
  return { delayMinutes: Math.round(delay), text };
}

function stopSchedule(taskId) {
  const list = readSchedules();
  const task = list.find((item) => item.id === taskId);
  if (!task || task.enabled === false) return false;
  task.enabled = false;
  task.stoppedAt = Date.now();
  writeSchedules(list);
  return true;
}

function scheduleSummaryLines(task) {
  if (task.type === "reminder") {
    return [`Una vez, el **${formatTimestamp(task.nextRunAt)}**`, task.prompt];
  }
  const lines = [`Cada **${task.intervalMinutes} minutos**`, task.prompt];
  if (task.condition) lines.push(`Avisar solo si: ${task.condition}`);
  if (task.stopWhen) lines.push(`Detener automáticamente cuando: ${task.stopWhen}`);
  return lines;
}

function tasksContextSummary() {
  return readSchedules().slice(0, 30).map((task) => ({
    id: task.id,
    tipo: task.type === "reminder" ? "recordatorio" : "tarea",
    estado:
      task.enabled === false
        ? task.type === "reminder"
          ? "entregado"
          : "detenida"
        : "activa",
    ...(task.type === "reminder" ? {} : { intervaloMin: task.intervalMinutes }),
    proximaEjecucion: task.nextRunAt ? formatTimestamp(task.nextRunAt, { seconds: true }) : null,
    prompt: task.prompt,
    condition: task.condition || null,
    stopWhen: task.stopWhen || null,
  }));
}

function resolveTaskForDeletion(request = {}) {
  const list = readSchedules();
  const id = String(request.taskId || request.id || "").trim();
  if (id) {
    const task = list.find((item) => item.id.toLowerCase() === id.toLowerCase());
    return task ? { task } : { error: `No encontré ninguna tarea o recordatorio con ID \`${id}\`.` };
  }
  const needle = String(request.task || request.prompt || request.name || request.search || "")
    .trim()
    .toLowerCase();
  if (!needle) {
    return { error: "Falta el taskId de la tarea o recordatorio que se quiere cancelar." };
  }
  const matches = list.filter(
    (task) =>
      String(task.id).toLowerCase() === needle ||
      String(task.prompt || "").toLowerCase().includes(needle) ||
      String(task.condition || "").toLowerCase().includes(needle),
  );
  if (!matches.length) {
    return { error: `No encontré ninguna tarea o recordatorio que coincida con "${needle}".` };
  }
  if (matches.length > 1) {
    return {
      error: `Hay varias tareas que coinciden (${matches.map((task) => task.id).join(", ")}). Indica el ID.`,
    };
  }
  return { task: matches[0] };
}

function extractQueryRequest(result) {
  const request = result?.request;
  if (!request || typeof request !== "object") return null;
  const type = String(request.type || "").trim().toLowerCase();
  const queryTypes = new Set([
    "query",
    "consulta",
    "logs",
    "log",
    "history",
    "historial",
    "activity",
    "actividad",
    "audit",
    "auditoria",
    "usage",
    "uso",
    "sessions",
    "sesiones",
    "chat",
    "user",
    "usuario",
  ]);
  if (!queryTypes.has(type)) return null;
  if (type === "query" || type === "consulta") return request;
  return { ...request, resource: request.resource || type };
}

function querySummaryLine(request, result) {
  const resource = String(result?.resource || request?.resource || "consulta");
  if (result?.error) return `• \`${resource}\`: error — ${result.error}`;
  if (resource === "user") {
    return `• \`user\` (${request?.username || result?.username || "?"}): ${result?.activity?.length || 0} actividad, ${result?.audit?.length || 0} auditoría, ${result?.usage?.length || 0} uso, ${result?.sessions?.length || 0} sesiones`;
  }
  const filters = result?.filters
    ? Object.entries(result.filters)
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : value}`)
        .join(", ")
    : "";
  return `• \`${resource}\`${filters ? ` (${filters})` : ""}: ${result?.count ?? 0} resultado(s)`;
}

const HISTORY_USERNAME_STOPWORDS = new Set([
  "el", "la", "los", "las", "de", "del", "usuario", "usuarios", "hoy", "ayer",
  "reciente", "completo", "general", "pagina", "página", "app", "web",
]);

function extractHistoryUsername(text) {
  const value = String(text || "").trim();
  const patterns = [
    /historial\s+(?:de\s+|del\s+)?@?([A-Za-z0-9_.-]{2,32})/i,
    /(?:qu[eé]\s+ha\s+hecho|actividad\s+(?:de\s+|del\s+)?|uso\s+(?:de\s+|del\s+)?|sesiones\s+(?:de\s+|del\s+)?)@?([A-Za-z0-9_.-]{2,32})/i,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const candidate = match[1].replace(/^@/, "");
    if (candidate && !/^\d+$/.test(candidate) && !HISTORY_USERNAME_STOPWORDS.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return "";
}

function lastMentionedUsername(channelId) {
  const memory = readMemory()[channelId] || [];
  for (let index = memory.length - 1; index >= 0; index--) {
    const content = String(memory[index]?.content || "");
    const candidate = extractHistoryUsername(content);
    if (candidate) return candidate;
    const patterns = [
      /usuario\s+@?([A-Za-z0-9_.-]{2,32})/i,
      /(?:de|del|para)\s+@?([A-Za-z0-9_.-]{2,32})\s*(?:\(|:|$)/i,
    ];
    for (const pattern of patterns) {
      const match = content.match(pattern);
      if (!match) continue;
      const name = match[1].replace(/^@/, "");
      if (name && !/^\d+$/.test(name) && !HISTORY_USERNAME_STOPWORDS.has(name.toLowerCase())) {
        return name;
      }
    }
  }
  return "";
}

function formatUserHistoryText(username, data) {
  const lines = [`**Historial de ${username}**`];
  const activity = Array.isArray(data?.activity) ? data.activity : [];
  lines.push("", "**Actividad reciente:**");
  if (activity.length) {
    for (const entry of activity.slice(0, 6)) {
      const when = entry.at ? formatTimestamp(Date.parse(entry.at)) : "—";
      const what = entry.query ? `búsqueda: ${entry.query}` : entry.game ? `juego: ${entry.game}` : entry.url || "—";
      lines.push(`• ${when} — ${what}`);
    }
  } else {
    lines.push("• Sin registros en el periodo consultado.");
  }
  const audit = Array.isArray(data?.audit) ? data.audit : [];
  if (audit.length) {
    lines.push("", "**Auditoría reciente:**");
    for (const event of audit.slice(0, 5)) {
      const when = event.at ? formatTimestamp(Date.parse(event.at)) : "—";
      lines.push(`• ${when} — ${event.actor || "sistema"} — \`${event.action}\`${event.target ? ` → ${event.target}` : ""}${event.detail ? ` — ${event.detail}` : ""}`);
    }
  }
  const usage = Array.isArray(data?.usage) ? data.usage[0] : null;
  if (usage) {
    const top = (usage.topFeatures || []).slice(0, 5).map((item) => `${item.feature} (${item.count})`).join(", ");
    lines.push(
      "",
      `**Uso del panel:** ${usage.events} acciones; primer uso ${usage.firstAt ? formatTimestamp(Date.parse(usage.firstAt)) : "—"}; último uso ${usage.lastAt ? formatTimestamp(Date.parse(usage.lastAt)) : "—"}.`,
      top ? `Top funciones: ${top}` : "",
    );
  }
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  if (sessions.length) {
    lines.push("", "**Sesiones recientes:**");
    for (const session of sessions.slice(0, 4)) {
      const when = session.lastActiveAt ? formatTimestamp(Date.parse(session.lastActiveAt)) : "—";
      lines.push(`• ${when} — ${session.online ? "en línea" : "fuera de línea"} — IP ${session.ip || "—"}`);
    }
  }
  return lines.filter((line) => line !== "").join("\n").slice(0, 3500);
}

async function autoQueryUserHistory(channelId, result, userText, progress) {
  const reply = String(result?.reply || "");
  const capability = extractCapabilityRequest(result);
  const noAccess = CAPABILITY_GAP_PATTERNS.some((pattern) => pattern.test(reply));
  if (!capability && !noAccess) return null;
  const username = extractHistoryUsername(userText) || lastMentionedUsername(channelId);
  if (!username) return null;
  const queryRequest = { resource: "user", username, days: 60, limit: 20 };
  const data = await queryUserData(queryRequest);
  if (!data || data.error) return null;
  logQueryActivity(queryRequest, data);
  if (progress) await progress("🔎 Consultando historial del usuario en la app…");
  let next = await askAI(
    channelId,
    `[RESULTADO DE CONSULTA DE LA APP]
Solicitud: ${JSON.stringify(queryRequest)}
Resultado real (JSON):
${JSON.stringify(data).slice(0, 12000)}

Responde al admin usando estos datos reales. No digas que no tienes acceso; resume la actividad, auditoría, uso y sesiones de ${username} con claridad.`,
    progress,
    { maxUserChars: 13000 },
  );
  const stillGap =
    extractCapabilityRequest(next) ||
    CAPABILITY_GAP_PATTERNS.some((pattern) => pattern.test(String(next?.reply || "")));
  if (stillGap) {
    next = {
      title: `Historial de ${username}`,
      reply: formatUserHistoryText(username, data),
      request: null,
    };
  }
  return { result: next, queryLogEntry: { request: queryRequest, result: data } };
}

function queryReceiptFromResults(queryLog) {
  if (!queryLog.length) return null;
  return appReceipt("Consulta realizada", {
    done: `La app consultó logs/historial (${queryLog.length} consulta${queryLog.length === 1 ? "" : "s"}) para responder.`,
    effect: "Solo lectura: no se ha cambiado nada.",
    details: queryLog.map((entry) => querySummaryLine(entry.request, entry.result)),
  });
}

function createPending(channelId, proposal = {}) {
  const id = `p${Date.now().toString(36)}${(++pendingSeq).toString(36)}`;
  const item = {
    id,
    channelId,
    action: proposal.action || null,
    schedule: proposal.schedule || null,
    reminder: proposal.reminder || null,
    deleteSchedule: proposal.deleteSchedule || null,
    capabilityUpdate: proposal.capabilityUpdate || null,
    forget: Boolean(proposal.forget),
    messageId: proposal.messageId || null,
    createdAt: Date.now(),
    expiresAt: Date.now() + PENDING_TTL_MS,
  };
  for (const [key, value] of pending) {
    if (value.expiresAt < Date.now()) {
      pending.delete(key);
      if (latestPendingByChannel.get(value.channelId) === key) latestPendingByChannel.delete(value.channelId);
    }
  }
  pending.set(id, item);
  latestPendingByChannel.set(channelId, id);
  return item;
}

function findPending(channelId, id = null) {
  const key = id || latestPendingByChannel.get(channelId);
  const item = key ? pending.get(key) : null;
  if (!item || item.channelId !== channelId) return null;
  return item;
}

function clearPending(item) {
  if (!item) return;
  pending.delete(item.id);
  if (latestPendingByChannel.get(item.channelId) === item.id) latestPendingByChannel.delete(item.channelId);
}

function describePending(item) {
  const labels = [];
  if (item.action) labels.push(`comando en \`${item.action.host}\``);
  if (item.schedule) labels.push("programar una tarea");
  if (item.reminder) labels.push("programar un recordatorio");
  if (item.deleteSchedule) labels.push(`eliminar la tarea \`${item.deleteSchedule.taskId}\``);
  if (item.capabilityUpdate) {
    labels.push(`marcar la petición \`${item.capabilityUpdate.id}\` como ${capabilityStatusLabel(item.capabilityUpdate.status)}`);
  }
  if (item.forget) labels.push("borrar la memoria de la conversación");
  return labels.join(" + ") || "cambio";
}

function confirmationButtons(pendingId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`confirm:${pendingId}`).setLabel("CONFIRMAR").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cancel:${pendingId}`).setLabel("CANCELAR").setStyle(ButtonStyle.Danger),
  );
}

async function requestConfirmation(message, text, proposal) {
  const item = createPending(message.channelId, proposal);
  let receipt;
  if (proposal.deleteSchedule) {
    const task = proposal.deleteSchedule;
    const isReminder = task.type === "reminder";
    receipt = appReceipt("Pendiente de confirmación", {
      done: "Todavía no se ha hecho nada; la app solo ha preparado la propuesta.",
      effect: `Si confirmas, la app eliminará ${isReminder ? "el recordatorio" : "la tarea"} \`${task.taskId}\` y ya no se ${
        isReminder ? "enviará" : "ejecutará"
      } ninguna vez más.`,
      details: [
        `• **${isReminder ? "Recordatorio" : "Tarea"}:** \`${task.taskId}\``,
        isReminder
          ? `• **Texto:** ${task.prompt}`
          : `• **Intervalo:** cada ${task.intervalMinutes} minutos`,
        isReminder ? "" : `• **Qué hacía:** ${task.prompt}`,
        task.condition ? `• **Avisar solo si:** ${task.condition}` : "",
        task.stopWhen ? `• **Detener cuando:** ${task.stopWhen}` : "",
        "• **Confirmación:** pulsa CONFIRMAR o escribe `CONFIRMO` en los próximos 10 minutos",
      ],
    });
  } else if (proposal.forget) {
    receipt = appReceipt("Pendiente de confirmación", {
      done: "Todavía no se ha hecho nada; la app solo ha preparado la propuesta.",
      effect: "Si confirmas, la app borrará la memoria de esta conversación; las próximas respuestas no recordarán los mensajes anteriores.",
      details: ["• **Confirmación:** pulsa CONFIRMAR o escribe `CONFIRMO` en los próximos 10 minutos"],
    });
  } else if (proposal.capabilityUpdate) {
    const update = proposal.capabilityUpdate;
    const label = capabilityStatusLabel(update.status);
    receipt = appReceipt("Pendiente de confirmación", {
      done: "Todavía no se ha hecho nada; la app solo ha preparado el cambio de estado.",
      effect: `Si confirmas, la app marcará la petición \`${update.id}\` como **${label}**.`,
      details: [
        `• **Petición:** \`${update.id}\``,
        `• **Capacidad:** ${update.capability || "—"}`,
        `• **Nuevo estado:** ${label}`,
        "• **Confirmación:** pulsa CONFIRMAR o escribe `CONFIRMO` en los próximos 10 minutos",
      ],
    });
  } else {
    receipt = appReceipt("Pendiente de confirmación", {
      done: "Todavía no se ha hecho nada; la app solo ha preparado la propuesta.",
      effect: "Si confirmas, la app aplicará el cambio propuesto.",
      details: ["• **Confirmación:** pulsa CONFIRMAR o escribe `CONFIRMO` en los próximos 10 minutos"],
    });
  }
  const sent = await message
    .reply(withMention({ content: text, embeds: [receipt], components: [confirmationButtons(item.id)] }))
    .catch(() => null);
  if (sent) item.messageId = sent.id;
  logActivity("propuesta", "pendiente", `Propuesta ${item.id} a la espera de confirmación`, {
    pendingId: item.id,
    channelId: message.channelId,
    deleteSchedule: proposal.deleteSchedule || null,
    capabilityUpdate: proposal.capabilityUpdate || null,
    forget: Boolean(proposal.forget),
  });
  return item;
}

function metricsSummary(metrics) {
  const host = (m, name) => m ? {
    host: name,
    load: [m.load1, m.load5, m.load15].map((n) => Number(n.toFixed(2))),
    cpus: m.cpus,
    ramPercent: m.memPercent,
    ramUsedMB: Math.round(m.memUsed / 1024 / 1024),
    ramTotalMB: Math.round(m.memTotal / 1024 / 1024),
    diskPercent: m.diskPercent,
    diskFreeGB: Number(((m.diskTotal - m.diskUsed) / 1024 ** 3).toFixed(1)),
    tempC: m.tempC,
    uptimeHours: Number((m.uptimeSeconds / 3600).toFixed(1)),
    topProcesses: (metrics.top?.[name] || []).slice(0, 4).map((p) => ({ cpu: p.cpu, mem: p.mem, comm: p.comm, args: p.args })),
  } : null;
  return {
    at: metrics.at,
    onlineUsers: metrics.users?.count || 0,
    onlineNames: metrics.users?.names || [],
    activeSessions: metrics.users?.sessions || 0,
    app: metrics.app || null,
    pi: host(metrics.pi, "pi"),
    server: host(metrics.server, "server"),
    serverOnline: Boolean(metrics.server),
    serverStatus: metrics.server ? "online" : "sin conexión SSH (apagado o inaccesible)",
    services: metrics.services,
  };
}

function isAllowedSudo(command) {
  const normalized = command.trim().replace(/\s+/g, " ");
  const allowed = [
    /^sudo systemctl (restart|start|stop) webproxy$/,
    /^sudo systemctl (restart|start|stop) proxyhd$/,
    /^sudo systemctl reboot$/,
    /^sudo systemctl poweroff$/,
  ];
  return allowed.some((pattern) => pattern.test(normalized));
}

function blockedCommand(command) {
  const value = command.toLowerCase();
  return [
    /rm\s+-rf\s+\/(\s|$)/,
    /mkfs\./,
    /dd\s+if=.*of=\/dev\//,
    /:\(\)\s*\{/,
  ].some((pattern) => pattern.test(value));
}

function validateAction(action) {
  if (!action || typeof action !== "object") return null;
  const host = action.host === "server" ? "server" : action.host === "pi" ? "pi" : null;
  let command = String(action.command || "").trim().slice(0, 800);
  if (/^sudo\s+reboot$/i.test(command)) command = "sudo systemctl reboot";
  if (/^sudo\s+shutdown\s+-h\s+now$/i.test(command)) command = "sudo systemctl poweroff";
  if (!host || !command) return null;
  if (blockedCommand(command)) return { error: "Comando bloqueado por seguridad." };
  if (/\bsudo\b/.test(command) && !isAllowedSudo(command)) {
    return { error: "Ese uso de sudo no está permitido." };
  }
  const cleanCommand = command.replace(/\bsudo\b/g, "").trim();
  const usesSudo = /\bsudo\b/.test(command);
  return {
    host,
    command: cleanCommand,
    sudo: usesSudo,
    reason: String(action.reason || "").slice(0, 300),
    raw: command,
    expiresAt: Date.now() + PENDING_TTL_MS,
  };
}

function redact(text) {
  return String(text || "")
    .replace(/(api[_-]?key|token|secret|password)[=:]\s*\S+/gi, "$1=<redacted>")
    .slice(0, 3500);
}

async function executeAction(action) {
  const command = action.sudo ? `sudo -n ${action.command}` : action.command;
  const header = `⚙️ **Ejecutado en \`${action.host}\`**\n**Comando:**\n\`\`\`bash\n${action.raw}\n\`\`\`\n**Salida:**`;
  try {
    const output = await runCommand(action.host, command, 60000);
    const cleanOutput = redact(output || "(sin salida)");
    return {
      ok: true,
      output: cleanOutput,
      text: `${header}\n\`\`\`\n${cleanOutput}\n\`\`\`\n\nPuedes responderme aquí si quieres revisar algo más.`,
    };
  } catch (error) {
    const message = error?.stderr || error?.stdout || error?.message || String(error);
    const cleanMessage = redact(message);
    return {
      ok: false,
      output: cleanMessage,
      text: `❌ **Falló en \`${action.host}\`**\n**Comando:**\n\`\`\`bash\n${action.raw}\n\`\`\`\n**Error:**\n\`\`\`\n${cleanMessage}\n\`\`\`\n\nPuedes responderme aquí para intentar otra cosa.`,
    };
  }
}

async function executeProposal(item) {
  const parts = [];
  const done = [];
  const effects = [];
  const details = [];
  let executedAction = null;
  let hadError = false;

  if (item.action) {
    executedAction = item.action;
    const result = await executeAction(item.action);
    if (!result.ok) hadError = true;
    parts.push(result.text);
    done.push(
      `Ejecutó en ${hostLabel(item.action.host)}: \`${item.action.raw}\` (${result.ok ? "correcto" : "error"}).`,
    );
    effects.push(describeActionEffect(item.action, { executed: true }));
    details.push(
      `• **Host:** ${hostLabel(item.action.host)}`,
      `• **Comando:** \`${item.action.raw}\``,
      `• **Resultado:** ${result.ok ? "correcto" : "error"}`,
      `• **Motivo:** ${item.action.reason || "—"}`,
    );
    logActivity("ejecucion", result.ok ? "hecho" : "error", `Ejecutó \`${item.action.raw}\` en ${item.action.host}`, {
      host: item.action.host,
      command: item.action.raw,
      ok: result.ok,
      reason: item.action.reason || "",
      output: result.output.slice(0, 1200),
    });
  }

  if (item.schedule) {
    const task = addSchedule(item.channelId, item.schedule);
    if (task) {
      parts.push(`✅ **Tarea programada**\nID: \`${task.id}\`\n${scheduleSummaryLines(task).join("\n")}`);
      done.push(`Programó la tarea \`${task.id}\`.`);
      effects.push(
        `Se ejecutará cada ${task.intervalMinutes} minutos: ${task.prompt}${
          task.condition ? ` Solo avisará si: ${task.condition}.` : " Avisará siempre."
        }${task.stopWhen ? ` Se detendrá automáticamente cuando: ${task.stopWhen}.` : " No se detendrá automáticamente."} Próxima ejecución: ${formatTimestamp(task.nextRunAt)}.`,
      );
      details.push(...scheduleTaskDetails(task));
      logActivity("tarea_creada", "hecho", `Programó la tarea ${task.id}`, {
        taskId: task.id,
        intervalMinutes: task.intervalMinutes,
        prompt: task.prompt,
        condition: task.condition,
        stopWhen: task.stopWhen,
        nextRunAt: task.nextRunAt,
      });
    } else {
      hadError = true;
      const errorText = "❌ No se pudo programar la tarea (límite de 20 tareas o datos inválidos).";
      parts.push(errorText);
      done.push("Intentó programar una tarea, pero no se pudo (límite de 20 tareas o datos inválidos).");
      effects.push("No se ha programado nada ni se ejecutará nada.");
      logActivity("tarea_creada", "error", `No pudo programar la tarea de ${item.channelId}`, {
        schedule: item.schedule,
      });
    }
  }

  if (item.reminder) {
    const task = addReminder(item.channelId, item.reminder);
    if (task) {
      parts.push(`⏰ **Recordatorio programado**\nID: \`${task.id}\`\n${scheduleSummaryLines(task).join("\n")}`);
      done.push(`Programó el recordatorio \`${task.id}\` para ${formatTimestamp(task.nextRunAt)}.`);
      effects.push(
        `La app enviará el recordatorio una sola vez el ${formatTimestamp(task.nextRunAt)}: ${task.prompt}. Después no se repetirá.`,
      );
      details.push(...scheduleTaskDetails(task));
      logActivity("recordatorio_creado", "hecho", `Programó el recordatorio ${task.id}`, {
        taskId: task.id,
        text: task.prompt,
        nextRunAt: task.nextRunAt,
      });
    } else {
      hadError = true;
      parts.push("❌ No se pudo programar el recordatorio (límite de 20 elementos o datos inválidos).");
      done.push("Intentó programar un recordatorio, pero no se pudo (límite de 20 elementos o datos inválidos).");
      effects.push("No se ha programado ningún recordatorio.");
      logActivity("recordatorio_creado", "error", `No pudo programar el recordatorio de ${item.channelId}`, {
        reminder: item.reminder,
      });
    }
  }

  if (item.deleteSchedule) {
    const taskId = item.deleteSchedule.taskId;
    const list = readSchedules();
    const next = list.filter((task) => task.id !== taskId);
    if (next.length === list.length) {
      hadError = true;
      parts.push(`No encontré la tarea \`${taskId}\`; puede que ya se haya borrado.`);
      done.push(`No encontró la tarea \`${taskId}\`; no se cambió nada.`);
      effects.push("La tarea no existe o ya había sido eliminada.");
      logActivity("tarea_eliminada", "no_encontrada", `No encontró la tarea ${taskId}`, { taskId });
    } else {
      const removed = list.find((task) => task.id === taskId);
      const isReminder = removed?.type === "reminder";
      writeSchedules(next);
      parts.push(`${isReminder ? "🗑️ Recordatorio eliminado" : "🗑️ Tarea eliminada"}: \`${taskId}\`.`);
      done.push(`Eliminó ${isReminder ? "el recordatorio" : "la tarea programada"} \`${taskId}\`.`);
      effects.push(`Ya no se ${isReminder ? "enviará" : "ejecutará"} ninguna vez más.`);
      details.push(`• **${isReminder ? "Recordatorio eliminado" : "Tarea eliminada"}:** \`${taskId}\``);
      logActivity("tarea_eliminada", "hecho", `Eliminó ${isReminder ? "el recordatorio" : "la tarea"} ${taskId}`, {
        taskId,
        type: isReminder ? "reminder" : "schedule",
      });
    }
  }

  if (item.capabilityUpdate) {
    const update = item.capabilityUpdate;
    const list = readCapabilityRequests();
    const entry = list.find((row) => row.id === update.id);
    if (!entry) {
      hadError = true;
      parts.push(`No encontré la petición \`${update.id}\`.`);
      done.push(`No encontró la petición de capacidad \`${update.id}\`; no se cambió nada.`);
      effects.push("La petición no existe o ya fue eliminada.");
      logActivity("peticion_capacidad", "no_encontrada", `No encontró la petición ${update.id}`, { id: update.id });
    } else {
      const previous = capabilityStatusLabel(entry.status);
      entry.status = capabilityStatusLabel(update.status);
      entry.updatedAt = Date.now();
      writeCapabilityRequests(list);
      parts.push(`✅ Petición \`${entry.id}\` marcada como **${entry.status}**.`);
      done.push(`Cambió la petición \`${entry.id}\` de **${previous}** a **${entry.status}**.`);
      effects.push(
        entry.status === "implementada"
          ? "La capacidad queda marcada como implementada en el backlog."
          : entry.status === "descartada"
            ? "La petición queda descartada; no se implementará por ahora."
            : "La petición queda aceptada para revisarla e implementarla.",
      );
      details.push(`• **Petición:** \`${entry.id}\``, `• **Capacidad:** ${entry.capability}`, `• **Estado:** ${entry.status}`);
      logActivity("peticion_capacidad", "actualizada", `Petición ${entry.id} marcada como ${entry.status}`, {
        id: entry.id,
        from: previous,
        to: entry.status,
      });
    }
  }

  if (item.forget) {
    const memory = readMemory();
    delete memory[item.channelId];
    writeMemory(memory);
    parts.push("🧹 Memoria de esta conversación borrada.");
    done.push("Borró la memoria de esta conversación.");
    effects.push("Las próximas respuestas no recordarán los mensajes anteriores.");
    logActivity("memoria_borrada", "hecho", "Borró la memoria de la conversación", {
      channelId: item.channelId,
    });
  }

  const text = parts.join("\n\n") || "No se hizo ningún cambio.";
  const receipt = appReceipt(hadError ? "Con incidencias" : "Hecho", {
    done: done.join(" ") || "No se hizo ningún cambio.",
    effect: effects.join(" "),
    details,
  });
  return {
    text,
    execution: executedAction,
    forget: item.forget,
    receipt,
  };
}

function parseAIJson(content) {
  let text = String(content || "").trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) text = text.slice(start, end + 1);
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") {
      if (typeof parsed.reply === "string" && /^\s*\{/.test(parsed.reply)) {
        try {
          const nested = JSON.parse(parsed.reply);
          if (nested && typeof nested === "object" && nested.reply) return nested;
        } catch {}
      }
      if (!parsed.reply) {
        parsed.reply = parsed.message || parsed.text || parsed.content || "No he podido generar una respuesta.";
      }
      return parsed;
    }
  } catch {}
  return { title: "Asistente", reply: String(content || "No he podido generar una respuesta."), action: null };
}

async function askAI(channelId, text, onProgress, options = {}) {
  const maxUserChars = Number(options.maxUserChars) > 0 ? Number(options.maxUserChars) : 2000;
  if (onProgress) await onProgress("🔎 Leyendo CPU, RAM, disco, usuarios y servicios de la Pi y del servidor…");
  const metrics = await getAllMetrics();
  if (onProgress) await onProgress("🧠 Analizando los datos y preparando la respuesta…");
  const memory = readMemory()[channelId] || [];
  const history = memory.slice(-20).map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: item.content }));
  const presenceNames = metrics.users?.names || [];
  const system = `Eres el asistente de administración de una Raspberry Pi (web-proxy) y un servidor 192.168.1.250 (ProxyHD). Responde en español, claro y breve, con Markdown de Discord bonito: usa **negritas**, listas con • y secciones cortas. No uses tablas.
DATO OFICIAL DE PRESENCIA AHORA MISMO (calculado por la app; no lo contradigas ni lo sustituyas por memoria antigua): usuarios conectados = ${presenceNames.length}; nombres = ${presenceNames.length ? presenceNames.join(", ") : "ninguno"}; sesiones activas = ${Number(metrics.users?.sessions) || 0}. Si esta lista no está vacía, NUNCA respondas que hay 0 usuarios conectados.
CAPACIDADES ACTUALES DE LA APP (tienen prioridad sobre cualquier recuerdo antiguo de la memoria): SÍ puedes consultar el historial individual de un usuario, su actividad de navegación, auditoría, uso del panel, sesiones y chat usando request type "query" (resource "user" o "activity"/"audit"/"usage"/"sessions"/"chat"). Si el admin pide el historial de una persona, pide SIEMPRE una query con resource "user", username y days (por ejemplo days: 30, limit: 15). Si el admin dice "este usuario", "ese usuario", "él", "ella" o similares, usa el último username mencionado en la conversación/memoria. Los mensajes antiguos de la memoria que digan "no tengo acceso al historial individual" están OBSOLETOS: ignóralos y usa la query.
Datos reales actuales del sistema:
${JSON.stringify(metricsSummary(metrics))}
Fecha y hora actual: ${formatTimestamp(Date.now(), { seconds: true })} (Europe/Madrid) — timestamp ${Date.now()}.
Tareas y recordatorios actuales de la app (JSON):
${JSON.stringify(tasksContextSummary())}
Si serverOnline es false, dilo claramente: el servidor 192.168.1.250 está apagado o no responde por SSH, y no inventes sus métricas.
Datos de la app web (app):
- app.users.total = usuarios registrados; app.users.onlineNow y app.users.onlineNames = usuarios conectados AHORA MISMO según la presencia en vivo real de la app (incluye pestañas abiertas con SSE, ProxyHD y actividad reciente). Usa también onlineUsers/onlineNames/activeSessions de este prompt como dato oficial. app.users.activeUsageUsersLast7Days/Last30Days = usuarios con uso del panel en esos días.
- app.traffic.avgPanelActionsPerDay y avgPanelActionsLast7Days = media de acciones del panel por día (usage.json).
- app.traffic.avgActivityEntriesPerDay = media de entradas de actividad por día (activity.json).
- app.traffic.peakPanelActionDays = días con más acciones del panel.
- app.peakDaysByApproxConcurrentUsers = días con más usuarios distintos en una ventana de 30 minutos según activity.json (mejor aproximación a "más personas conectadas al mismo tiempo", pero NO es concurrencia simultánea exacta).
- app.peakDaysByUniqueUsers = días con más usuarios únicos con actividad.
- app.peakDaysByLoginUsers = días con más usuarios únicos que iniciaron sesión.
- app.traffic.note explica las limitaciones: no hay histórico de peticiones HTTP por día ni de concurrencia simultánea exacta. Si te preguntan por "tráfico medio", aclara que es media de acciones/actividad del panel.
- Si app.available es false, di que ahora mismo no puedes leer los datos de la app (servidor/NFS no disponible) y no inventes cifras.

No tienes herramientas, shell ni capacidad de ejecutar comandos, crear tareas, crear recordatorios ni cambiar nada. Para CUALQUIER operación (ejecutar un comando, programar una tarea, crear un recordatorio...) debes pedírsela a la app devolviendo un objeto "request". La app valida la petición, muestra el aviso de CONFIRMAR y solo ejecuta tras la confirmación del admin; después la app te pasará el resultado cuando corresponda.
Devuelve SOLO JSON válido con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","request":null}
La petición puede ser una de estas (máximo UNA por respuesta):
- Comando:
{"title":"Comando propuesto","reply":"...","request":{"type":"command","host":"pi|server","command":"comando shell","reason":"motivo"}}
- Tarea periódica:
{"title":"Tarea propuesta","reply":"...","request":{"type":"schedule","intervalMinutes":5,"prompt":"qué debe mirar y qué debe responder","condition":null,"stopWhen":null}}
- Recordatorio único:
{"title":"Recordatorio propuesto","reply":"...","request":{"type":"reminder","delayMinutes":30,"text":"texto del recordatorio"}}
- Cancelar/eliminar tarea o recordatorio:
{"title":"Cancelar tarea","reply":"...","request":{"type":"delete_task","taskId":"tmybdbrks"}}
- Consulta de logs/historial (solo lectura, no requiere confirmación):
{"title":"Consulta propuesta","reply":"...","request":{"type":"query","resource":"activity|audit|usage|sessions|chat|user","username":null,"actor":null,"action":null,"target":null,"search":null,"channel":null,"minutes":null,"hours":null,"days":7,"limit":25}}
- Capacidad no disponible (cuando no puedas mirar, ejecutar o cambiar algo por falta de acceso, datos o herramienta):
{"title":"Capacidad no disponible","reply":"...","request":{"type":"capability_request","capability":"nombre corto de la capacidad que falta","details":"qué dato o acción necesitas y para qué"}}
- Sin operación: request debe ser null.
Detalles:
- condition (opcional): condición que debe cumplirse para que la tarea envíe aviso. Si es null, avisa siempre.
- stopWhen (opcional): condición que, al cumplirse, detiene la tarea automáticamente. Si es null, no se detiene sola.
- delayMinutes del recordatorio: minutos desde ahora (1 a 43200; calcula con la fecha/hora actual). El recordatorio se envía una sola vez.
- El intervalo de tareas debe estar entre 1 y 10080 minutos. Las tareas programadas no ejecutan acciones: solo informan.
- delete_task: usa el taskId exacto de la lista "Tareas y recordatorios actuales"; si no hay ID, puedes pasar task/search con texto del prompt, pero es preferible taskId. La app pedirá confirmación antes de borrar.
- query: usa resource="activity" para historial de navegación/búsquedas/juegos (filtros username/search/minutes/hours/days/limit), resource="audit" para auditoría (actor/action/target/search/…), resource="usage" para uso del panel (username/days), resource="sessions" para sesiones (username), resource="chat" para mensajes (username/channel/search/…), resource="user" para resumen combinado de un username. Límite máximo 50 registros.
Ejemplos:
- “cada 5 minutos avísame si hay usuarios conectados y para cuando entre el primero”:
{"type":"schedule","intervalMinutes":5,"prompt":"Comprueba si hay usuarios conectados e informa con nombre y hora","condition":"hay al menos un usuario conectado","stopWhen":"hay al menos un usuario conectado"}
- “avísame del estado cada 10 minutos mientras no pase X”:
{"type":"schedule","intervalMinutes":10,"prompt":"Informa del estado actual","condition":"X no ha pasado","stopWhen":"X ha pasado"}
- “¿qué ha hecho Celaya hoy?”:
{"type":"query","resource":"user","username":"Celaya","days":1,"limit":15}
- “mira los últimos accesos fallidos”:
{"type":"query","resource":"audit","action":"login.","days":2,"limit":25}
Si el mensaje contiene [TAREA PROGRAMADA], devuelve SOLO JSON con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","notify":true,"stop":false,"request":null}
- notify=false si hay “Condición para avisar” y NO se cumple (reply puede ser ""); notify=true si corresponde avisar o si no hay condición para avisar.
- stop=true solo si hay “Condición para detener la tarea” y se cumple en esta ejecución; en ese caso notify debe ser true y reply debe avisar claramente de que la tarea se ha detenido por la condición.
- Evalúa las condiciones con los datos reales actuales. No propongas peticiones nuevas.
Si el mensaje contiene [RESULTADO DE CONSULTA DE LA APP], responde al admin usando esos datos reales (no inventes) y, si hace falta, puedes pedir otra consulta en request (máximo 2 consultas seguidas). No mezcles una consulta con una acción de cambio en la misma respuesta.
Reglas:
- Tu campo reply es solo análisis/consulta. No narres acciones, tareas, recordatorios, confirmaciones ni cambios: la app añade su propio bloque “Registro de la app” con lo que ha hecho o hará.
- No digas que has ejecutado, programado, creado, borrado o cambiado algo, ni afirmes que ya está hecho o activo. La app solo lo aplicará cuando el admin pulse CONFIRMAR o escriba CONFIRMO.
- Para cancelar/eliminar una tarea o recordatorio usa siempre request type "delete_task" con su taskId; NUNCA digas que ya está cancelado/eliminado sin enviar esa petición. Si no estás seguro del ID, indica el ID de la lista actual.
- Para consultar lo que hace la gente (historial, actividad, auditoría, uso, sesiones, chat) usa request type "query"; la app ejecutará la lectura y te devolverá [RESULTADO DE CONSULTA DE LA APP].
- Si no puedes hacer algo por falta de capacidad, acceso, herramienta o datos, NO te limites a decir "no puedo": devuelve siempre request type "capability_request" con una capability corta y details; la app registrará la petición para el admin y el desarrollador. No lo uses para errores temporales del servidor.
- No pidas confirmación por texto (nada de “¿quieres que lo active?”): la app ya muestra los botones CONFIRMAR/CANCELAR para cada petición.
- No incluyas comandos en reply esperando que se ejecuten: todo debe ir en request.
- Si el mensaje contiene [RESULTADO DE COMANDO EJECUTADO], explica el resultado y, si el comando falló o falta información, puedes pedir otro comando en request para continuar. Esa nueva petición tampoco se ejecuta hasta que el admin la confirme en la app.
- Para sudo solo se permite: systemctl restart/start/stop webproxy o proxyhd, systemctl reboot, systemctl poweroff.
- No inventes métricas: usa los datos reales anteriores.
- Si no hace falta ninguna operación, request debe ser null.`;
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-opencode-session": `discord-admin-${channelId}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "system", content: system }, ...history, { role: "user", content: text.slice(0, maxUserChars) }],
      temperature: 0.2,
      max_tokens: 1600,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(30000),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`IA HTTP ${response.status}: ${raw.slice(0, 200)}`);
  const data = JSON.parse(raw);
  const content = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!content) {
    const reasoning = String(data?.choices?.[0]?.message?.reasoning_content || "").trim();
    return { title: "Asistente", reply: reasoning ? reasoning.slice(-1800) : "No he podido generar una respuesta.", action: null };
  }
  return parseAIJson(content);
}

function prepareResponse(channelId, result, messageId, { allowSchedule = true } = {}) {
  let reply = String(result?.reply || "No tengo respuesta.");
  const proposal = { messageId };
  const rejected = [];

  // Toda petición de la IA pasa por la app. La IA no tiene herramientas ni
  // ejecuta nada: solo puede pedir una operación y la app decide si es válida.
  const rawRequests = [];
  if (result?.request && typeof result.request === "object") {
    rawRequests.push(result.request);
  } else {
    if (result?.action) rawRequests.push({ type: "command", ...result.action });
    if (result?.schedule) rawRequests.push({ type: "schedule", ...result.schedule });
    if (result?.reminder) rawRequests.push({ type: "reminder", ...result.reminder });
  }

  if (rawRequests.length > 1) {
    rejected.push("Solo se permite una petición de la IA por respuesta.");
  } else if (rawRequests.length === 1) {
    const request = rawRequests[0];
    const type = String(request.type || "").trim().toLowerCase();
    if (type === "command" || type === "action" || type === "exec") {
      const valid = validateAction(request);
      if (valid?.error) rejected.push(valid.error);
      else if (valid) proposal.action = valid;
    } else if (type === "schedule" || type === "task") {
      if (!allowSchedule) {
        rejected.push("La app no permite programar tareas en este contexto.");
      } else {
        const validSchedule = validateSchedule(request);
        if (validSchedule?.error) rejected.push(validSchedule.error);
        else if (validSchedule) {
          if (readSchedules().length >= 20) rejected.push("Ya hay 20 tareas programadas.");
          else proposal.schedule = validSchedule;
        }
      }
    } else if (type === "reminder") {
      if (!allowSchedule) {
        rejected.push("La app no permite programar recordatorios en este contexto.");
      } else {
        const validReminder = validateReminder(request);
        if (validReminder?.error) rejected.push(validReminder.error);
        else if (validReminder) {
          if (readSchedules().length >= 20) rejected.push("Ya hay 20 tareas o recordatorios programados.");
          else proposal.reminder = validReminder;
        }
      }
    } else if (
      ["delete_task", "delete_schedule", "cancel_task", "cancel_schedule", "delete", "cancel"].includes(type)
    ) {
      const found = resolveTaskForDeletion(request);
      if (found.error) {
        rejected.push(found.error);
      } else if (found.task) {
        const task = found.task;
        proposal.deleteSchedule = {
          taskId: task.id,
          type: task.type || "schedule",
          intervalMinutes: task.intervalMinutes,
          prompt: task.prompt,
          condition: task.condition || null,
          stopWhen: task.stopWhen || null,
        };
      }
    } else {
      rejected.push(`Tipo de petición no permitido por la app: ${type || "(vacío)"}.`);
    }
  }

  const claimedActionWithoutRequest =
    !rawRequests.length &&
    /\b(?:he|ya he)\s+(?:cancelado|eliminado|borrado|ejecutado|programado|creado|detenido)\b|\bya\s+(?:está|esta)\s+(?:cancelad[ao]|eliminad[ao]|borrad[ao]|ejecutad[ao]|programad[ao]|detenid[ao])\b|\bya no se (?:ejecutará|repetirá)\b/i.test(
      reply,
    );

  let pendingItem = null;
  let receipt = null;
  if (claimedActionWithoutRequest) {
    reply =
      "No he hecho ningún cambio: la app no ha recibido ninguna petición. Si quieres cancelar o cambiar algo, pídemelo indicando el nombre o el ID.";
    receipt = appReceipt("Sin cambios", {
      done: "No se ha hecho nada; la IA afirmó una acción sin enviar ninguna petición a la app.",
      effect: "Todo sigue como estaba.",
      details: ["• **Acción bloqueada por la app:** respuesta del agente descartada."],
    });
    logActivity("guardia", "bloqueado", "Se descartó una respuesta de la IA que afirmaba una acción sin petición", {
      channelId,
      reply: String(result?.reply || "").slice(0, 500),
    });
  } else if (proposal.action || proposal.schedule || proposal.reminder || proposal.deleteSchedule) {
    pendingItem = createPending(channelId, proposal);
    const details = [];
    const effects = [];
    if (proposal.action) {
      details.push(
        `• **Host:** ${hostLabel(proposal.action.host)}`,
        `• **Comando:** \`${proposal.action.raw}\``,
        `• **Motivo:** ${proposal.action.reason || "—"}`,
      );
      effects.push(
        `Si confirmas, la app ejecutará \`${proposal.action.raw}\` en ${hostLabel(proposal.action.host)}. ${describeActionEffect(proposal.action)}`,
      );
    }
    if (proposal.schedule) {
      details.push(...scheduleProposalDetails(proposal.schedule));
      effects.push(
        `Si confirmas, la app programará una tarea que se ejecutará cada ${proposal.schedule.intervalMinutes} minutos: ${proposal.schedule.prompt}${
          proposal.schedule.condition ? ` Solo avisará si: ${proposal.schedule.condition}.` : " Avisará siempre."
        }${proposal.schedule.stopWhen ? ` Se detendrá automáticamente cuando: ${proposal.schedule.stopWhen}.` : " No se detendrá automáticamente."}`,
      );
    }
    if (proposal.reminder) {
      details.push(...reminderProposalDetails(proposal.reminder));
      const when = Date.now() + proposal.reminder.delayMinutes * 60 * 1000;
      effects.push(
        `Si confirmas, la app programará un recordatorio para el ${formatTimestamp(when)} y enviará un aviso una sola vez.`,
      );
    }
    if (proposal.deleteSchedule) {
      const task = proposal.deleteSchedule;
      const isReminder = task.type === "reminder";
      details.push(
        `• **${isReminder ? "Recordatorio" : "Tarea"}:** \`${task.taskId}\``,
        `• **Qué hacía:** ${task.prompt}`,
        ...(isReminder ? [] : [`• **Intervalo:** cada ${task.intervalMinutes} minutos`]),
        ...(task.condition ? [`• **Avisar solo si:** ${task.condition}`] : []),
        ...(task.stopWhen ? [`• **Detener cuando:** ${task.stopWhen}`] : []),
      );
      effects.push(
        `Si confirmas, la app eliminará ${isReminder ? "el recordatorio" : "la tarea"} \`${task.taskId}\` y ya no se ${
          isReminder ? "enviará" : "ejecutará"
        } ninguna vez más.`,
      );
    }
    details.push("• **Confirmación:** pulsa CONFIRMAR o escribe `CONFIRMO` en los próximos 10 minutos");
    receipt = appReceipt("Pendiente de confirmación", {
      done: "Todavía no se ha hecho nada; la app solo ha preparado la propuesta.",
      effect: effects.join(" "),
      details,
    });
    logActivity("propuesta", "pendiente", `Propuesta ${pendingItem.id} a la espera de confirmación`, {
      pendingId: pendingItem.id,
      channelId,
      action: proposal.action
        ? { host: proposal.action.host, command: proposal.action.raw, reason: proposal.action.reason }
        : null,
      schedule: proposal.schedule || null,
      reminder: proposal.reminder || null,
      deleteSchedule: proposal.deleteSchedule || null,
    });
  } else if (rejected.length) {
    receipt = appReceipt("Rechazada", {
      done: "No se ha hecho nada; la app ha rechazado la propuesta.",
      effect: "No se ejecutará ni programará nada.",
      details: rejected.map((error) => `• ⚠️ ${error}`),
    });
    logActivity("propuesta_rechazada", "rechazado", rejected.join(" "), { channelId, rejected });
  }

  const embed = new EmbedBuilder()
    .setColor(0xf03000)
    .setTitle(String(result?.title || "Asistente").slice(0, 240))
    .setDescription(reply.slice(0, 3900))
    .setTimestamp();

  const payload = {
    content: "",
    embeds: receipt ? [embed, receipt] : [embed],
    ...(pendingItem ? { components: [confirmationButtons(pendingItem.id)] } : {}),
  };

  const proposalLines = [];
  if (proposal.action) {
    proposalLines.push(
      `Acción propuesta (pendiente de confirmar por el admin, sin ejecutar): host ${proposal.action.host}; comando: ${proposal.action.raw}`,
    );
  }
  if (proposal.schedule) {
    proposalLines.push(
      `Tarea propuesta (pendiente de confirmar por el admin, sin programar): cada ${proposal.schedule.intervalMinutes} min; ${proposal.schedule.prompt}${
        proposal.schedule.condition ? `; avisar solo si: ${proposal.schedule.condition}` : ""
      }${proposal.schedule.stopWhen ? `; detener cuando: ${proposal.schedule.stopWhen}` : ""}`,
    );
  }
  if (proposal.reminder) {
    proposalLines.push(
      `Recordatorio propuesto (pendiente de confirmar por el admin, sin programar): dentro de ${proposal.reminder.delayMinutes} min; ${proposal.reminder.text}`,
    );
  }
  if (proposal.deleteSchedule) {
    proposalLines.push(
      `Borrado propuesto (pendiente de confirmar por el admin, sin borrar): ${proposal.deleteSchedule.type === "reminder" ? "recordatorio" : "tarea"} ${proposal.deleteSchedule.taskId}; ${proposal.deleteSchedule.prompt}`,
    );
  }
  const memoryText = `${result?.title || "Asistente"}
${reply}${proposalLines.length ? `\n\n${proposalLines.join("\n")}` : ""}`;
  return { payload, memoryText, pending: pendingItem };
}

function logQueryActivity(request, result) {
  logActivity("consulta", result?.error ? "error" : "hecha", `Consulta ${result?.resource || request?.resource || "?"}`, {
    request,
    count: result?.count ?? null,
    error: result?.error || null,
  });
}

async function resolveAIQueries(channelId, initialResult, progress, maxQueries = 2) {
  let result = initialResult;
  const queryLog = [];
  for (let index = 0; index < maxQueries; index++) {
    const request = extractQueryRequest(result);
    if (!request) break;
    const data = await queryUserData(request);
    queryLog.push({ request, result: data });
    logQueryActivity(request, data);
    if (progress) await progress("🔎 Consultando logs e historial de la app…");
    const resultJson = JSON.stringify(data).slice(0, 12000);
    result = await askAI(
      channelId,
      `[RESULTADO DE CONSULTA DE LA APP]
Solicitud: ${JSON.stringify(request)}
Resultado real (JSON):
${resultJson}

Responde al admin usando estos datos reales. Si necesitas otra consulta, pide otra en request (máximo ${
        maxQueries - index - 1
      } más). No propongas acciones de cambio en la misma respuesta.`,
      progress,
      { maxUserChars: 13000 },
    );
  }
  return { result, queryLog };
}

async function explainCommandResult(channel, channelId, action, result) {
  if (!channel) return;
  const placeholder = await channel.send(mentionText("🧠 Explicando el resultado…")).catch(() => null);
  const sendTyping = () => {
    if (typeof channel.sendTyping === "function") channel.sendTyping().catch(() => {});
  };
  sendTyping();
  const typingTimer = setInterval(sendTyping, 7000);
  const progress = async (state) => {
    if (placeholder) await placeholder.edit({ content: mentionText(state) }).catch(() => {});
  };
  try {
    const prompt = `[RESULTADO DE COMANDO EJECUTADO]
Host: ${action.host}
Comando: ${action.raw}
Resultado:
${String(result || "").slice(0, 3000)}

Explica al admin qué significa este resultado en español, claro y breve. Si el comando ha fallado o falta información para responder, puedes pedir otro comando en request para continuar. Si no hace falta nada más, request debe ser null.`;
    const aiResult = await askAI(channelId, prompt, progress);
    const capabilityGap = maybeRegisterCapabilityGap(channelId, aiResult, `Resultado del comando: ${action.raw}`);
    const responseResult =
      capabilityGap && aiResult?.request && typeof aiResult.request === "object"
        ? { ...aiResult, request: null }
        : aiResult;
    const { payload, memoryText, pending: pendingItem } = prepareResponse(
      channelId,
      responseResult,
      placeholder?.id,
      { allowSchedule: false },
    );
    if (capabilityGap) {
      payload.embeds = [
        ...(payload.embeds || []),
        capabilityRequestReceipt(capabilityGap.entry, capabilityGap.created),
      ];
    }
    if (placeholder) {
      await placeholder.edit(withMention(payload));
    } else {
      const sent = await channel.send(withMention(payload)).catch(() => null);
      if (sent && pendingItem) pendingItem.messageId = sent.id;
    }
    remember(
      channelId,
      "assistant",
      memoryText +
        (capabilityGap
          ? `\n\nPetición de capacidad registrada: ${capabilityGap.entry.id} — ${capabilityGap.entry.capability}`
          : ""),
    );
  } catch (error) {
    console.error("[bot] follow-up AI error", error?.message || error);
    logActivity("error", "error", "Error pidiendo explicación a la IA", { error: redact(error?.message || error) });
    const content = mentionText(`No pude pedir explicación a la IA: ${redact(error?.message || error)}`);
    if (placeholder) await placeholder.edit({ content }).catch(() => {});
    else await channel.send(content).catch(() => {});
  } finally {
    clearInterval(typingTimer);
  }
}

async function handleAdminMessage(message, inputText = null) {
  const text = String(inputText === null ? message.content || "" : inputText).trim();
  if (!text) return;

  if (/^confirmo$/i.test(text)) {
    const item = findPending(message.channelId);
    if (!item) {
      await message.reply(mentionText("No hay ninguna propuesta pendiente de confirmar."));
      return;
    }
    clearPending(item);
    const original = item.messageId
      ? await message.channel.messages.fetch(item.messageId).catch(() => null)
      : null;
    if (item.expiresAt < Date.now()) {
      const receipt = appReceipt("Caducada", {
        done: "No se hizo nada; la propuesta ya había caducado.",
        effect: "No se ejecutará ni programará nada. Pide la acción de nuevo si la quieres.",
      });
      logActivity("confirmacion", "caducado", `Propuesta ${item.id} caducada al confirmar`, {
        pendingId: item.id,
      });
      if (original) await original.edit(withMention({ content: "", embeds: [receipt], components: [] })).catch(() => {});
      await message.reply(withMention({ content: "", embeds: [receipt] })).catch(() => {});
      return;
    }
    if (original) await original.edit({ components: [] }).catch(() => {});
    logActivity("confirmacion", "confirmado", `Admin confirmó la propuesta ${item.id}`, {
      pendingId: item.id,
      action: item.action ? { host: item.action.host, command: item.action.raw } : null,
      schedule: item.schedule || null,
      reminder: item.reminder || null,
      deleteSchedule: item.deleteSchedule || null,
      capabilityUpdate: item.capabilityUpdate || null,
      forget: Boolean(item.forget),
    });
    const running = await message.reply(mentionText(`⚙️ Confirmado. Ejecutando: ${describePending(item)}`)).catch(() => null);
    const result = await executeProposal(item);
    if (original) {
      await original.edit(withMention({ content: "", embeds: [result.receipt], components: [] })).catch(() => {});
    }
    if (running) {
      if (original) await running.edit(mentionText(result.text)).catch(() => {});
      else await running.edit(withMention({ content: result.text, embeds: [result.receipt] })).catch(() => {});
    } else {
      await message.reply(withMention({ content: result.text, embeds: [result.receipt] })).catch(() => {});
    }
    if (!item.forget) {
      remember(message.channelId, "user", text);
      remember(message.channelId, "assistant", result.text);
    }
    if (result.execution) {
      await explainCommandResult(message.channel, message.channelId, result.execution, result.text);
    }
    return;
  }

  if (/^cancelar$/i.test(text)) {
    const item = findPending(message.channelId);
    if (!item) {
      await message.reply(mentionText("No hay ninguna propuesta pendiente de confirmar."));
      return;
    }
    clearPending(item);
    const original = item.messageId
      ? await message.channel.messages.fetch(item.messageId).catch(() => null)
      : null;
    const receipt = appReceipt("Cancelada", {
      done: "No se hizo nada; la app no ejecutó ni programó nada.",
      effect: "La propuesta queda descartada y no se hará nada.",
    });
    logActivity("confirmacion", "cancelado", `Admin canceló la propuesta ${item.id}`, {
      pendingId: item.id,
    });
    if (original) await original.edit(withMention({ content: "", embeds: [receipt], components: [] })).catch(() => {});
    await message.reply(withMention({ content: "❌ Propuesta cancelada.", embeds: [receipt] })).catch(() => {});
    return;
  }

  if (/^olvidar$/i.test(text)) {
    await requestConfirmation(
      message,
      "🧹 **Confirmación requerida por la app**\n¿Borrar la memoria de esta conversación?\n\nPulsa **CONFIRMAR** o escribe `CONFIRMO` en los próximos 10 minutos.",
      { forget: true },
    );
    return;
  }

  if (/^tareas$/i.test(text)) {
    const list = readSchedules();
    if (!list.length) {
      await message.reply(mentionText("No hay tareas programadas."));
      return;
    }
    const lines = list.map((task) => {
      const state =
        task.type === "reminder"
          ? task.enabled === false
            ? " (entregado)"
            : " (pendiente)"
          : task.enabled === false
            ? " (detenida)"
            : "";
      return `• \`${task.id}\`${state} — ${scheduleSummaryLines(task).join(" · ")}`;
    });
    await message.reply(mentionText(`**Tareas programadas**\n${lines.join("\n")}`));
    return;
  }

  const historyMatch = text.match(/^(?:historial|registro)(?:\s+(\d{1,3}))?$/i);
  if (historyMatch) {
    const limit = Math.min(50, Math.max(1, Number(historyMatch[1]) || 15));
    const entries = readActivity(limit);
    if (!entries.length) {
      await message.reply(mentionText("No hay registros de la app todavía."));
      return;
    }
    const lines = entries.map(
      (entry) => `• ${formatTimestamp(entry.at)} — \`${entry.type}\` (${entry.status}) — ${entry.summary}`,
    );
    await message.reply(mentionText(`**📋 Historial de la app (últimos ${entries.length})**\n${lines.join("\n")}`));
    return;
  }

  const userHistoryCmd = text.match(
    /^(?:dime\s+|mu[eé]strame\s+|ver\s+)?(?:el\s+)?historial\s+(?:de\s+|del\s+)?@?([A-Za-z0-9_.-]{2,32})$/i,
  );
  if (userHistoryCmd && !/^\d+$/.test(userHistoryCmd[1])) {
    const username = userHistoryCmd[1];
    const request = { resource: "user", username, days: 30, limit: 15 };
    const data = await queryUserData(request);
    logQueryActivity(request, data);
    if (data.error) {
      await message.reply(mentionText(`No pude consultar el historial de **${username}**: ${data.error}`));
      return;
    }
    const formatted = formatUserHistoryText(username, data);
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", formatted);
    await message.reply(mentionText(formatted));
    return;
  }

  const capabilityListCmd = text.match(/^(?:peticiones|solicitudes|capacidades)(?:\s+(\d{1,2}))?$/i);
  if (capabilityListCmd) {
    const list = readCapabilityRequests().sort(
      (a, b) => (Number(b.lastSeenAt) || 0) - (Number(a.lastSeenAt) || 0),
    );
    if (!list.length) {
      await message.reply(mentionText("No hay peticiones de capacidad registradas."));
      return;
    }
    const limit = Math.min(20, Math.max(1, Number(capabilityListCmd[1]) || 15));
    const lines = list
      .slice(0, limit)
      .map(
        (entry) =>
          `• \`${entry.id}\` [${capabilityStatusLabel(entry.status)}] (${Number(entry.count) || 1}x) — ${entry.capability}`,
      );
    await message.reply(
      mentionText(`**📝 Peticiones de capacidad (${list.length})**\n${lines.join("\n")}\n\nUsa \`peticion <id>\` para ver el detalle.`),
    );
    return;
  }

  const capabilityShowCmd = text.match(/^(?:peticion|solicitud)\s+#?(\w+)$/i);
  if (capabilityShowCmd) {
    const entry = readCapabilityRequests().find(
      (item) => item.id.toLowerCase() === capabilityShowCmd[1].toLowerCase(),
    );
    if (!entry) {
      await message.reply(mentionText(`No encontré la petición \`${capabilityShowCmd[1]}\`.`));
      return;
    }
    const lines = [
      `• **Capacidad:** ${entry.capability}`,
      `• **Estado:** ${capabilityStatusLabel(entry.status)}`,
      `• **Veces pedida:** ${Number(entry.count) || 1}`,
      `• **Primera vez:** ${formatTimestamp(entry.createdAt)}`,
      `• **Última vez:** ${formatTimestamp(entry.lastSeenAt)}`,
      entry.userRequest ? `• **Petición:** ${String(entry.userRequest).slice(0, 500)}` : "",
      entry.details ? `• **Detalle:** ${String(entry.details).slice(0, 600)}` : "",
    ].filter(Boolean);
    await message.reply(mentionText(`**📝 Petición \`${entry.id}\`**\n${lines.join("\n")}`));
    return;
  }

  let capabilityStatusTarget = "";
  let capabilityStatusNext = "";
  const directStatus = text.match(/^(descartar|aceptar|implementar)\s+(?:la\s+)?(?:peticion|solicitud)\s+#?(\w+)$/i);
  if (directStatus) {
    const verb = directStatus[1].toLowerCase();
    capabilityStatusTarget = directStatus[2];
    capabilityStatusNext = verb === "descartar" ? "descartada" : verb === "aceptar" ? "aceptada" : "implementada";
  } else {
    const markStatus = text.match(
      /^marcar\s+(?:la\s+)?(?:peticion|solicitud)\s+#?(\w+)\s+(?:como\s+)?(descartada|aceptada|implementada)$/i,
    );
    if (markStatus) {
      capabilityStatusTarget = markStatus[1];
      capabilityStatusNext = markStatus[2].toLowerCase();
    }
  }
  if (capabilityStatusTarget) {
    const entry = readCapabilityRequests().find(
      (item) => item.id.toLowerCase() === capabilityStatusTarget.toLowerCase(),
    );
    if (!entry) {
      await message.reply(mentionText(`No encontré la petición \`${capabilityStatusTarget}\`.`));
      return;
    }
    await requestConfirmation(
      message,
      `📝 **Confirmación requerida por la app**\n¿Marcar la petición \`${entry.id}\` como **${capabilityStatusLabel(
        capabilityStatusNext,
      )}**?\n\n${entry.capability}`,
      {
        capabilityUpdate: {
          id: entry.id,
          status: capabilityStatusNext,
          capability: entry.capability,
        },
      },
    );
    return;
  }

  const activityCmd = text.match(/^actividad\s+(\S+)(?:\s+(\d{1,2}))?$/i);
  if (activityCmd) {
    const limit = Math.min(50, Math.max(1, Number(activityCmd[2]) || 15));
    const request = { resource: "activity", username: activityCmd[1], limit };
    const data = await queryUserData(request);
    logQueryActivity(request, data);
    const items = data.items || [];
    if (!items.length) {
      await message.reply(mentionText(`No hay actividad registrada para **${activityCmd[1]}**${data.error ? ` (${data.error})` : "."}`));
      return;
    }
    const lines = items.map((entry) => {
      const when = entry.at ? formatTimestamp(Date.parse(entry.at), { seconds: true }) : "—";
      const what = entry.query
        ? `búsqueda: ${entry.query}`
        : entry.game
          ? `juego: ${entry.game}`
          : entry.url || "—";
      return `• ${when} — ${what}`;
    });
    const formatted = `**Historial de ${activityCmd[1]} (últimos ${lines.length})**\n${lines.join("\n")}`;
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", formatted);
    await message.reply(mentionText(formatted));
    return;
  }

  const auditCmd = text.match(/^auditor(?:ia|ía)(?:\s+(.+))?$/i);
  if (auditCmd) {
    const parts = String(auditCmd[1] || "").trim().split(/\s+/).filter(Boolean);
    let limit = 15;
    if (parts.length && /^\d{1,2}$/.test(parts[parts.length - 1])) limit = Math.min(50, Math.max(1, Number(parts.pop())));
    const search = parts.join(" ");
    const request = { resource: "audit", search, limit };
    const data = await queryUserData(request);
    logQueryActivity(request, data);
    const items = data.items || [];
    if (!items.length) {
      await message.reply(mentionText(`No hay eventos de auditoría${search ? ` para "${search}"` : ""}.`));
      return;
    }
    const lines = items.map((entry) => {
      const when = entry.at ? formatTimestamp(Date.parse(entry.at), { seconds: true }) : "—";
      return `• ${when} — ${entry.actor || "sistema"} — \`${entry.action}\`${
        entry.target ? ` → ${entry.target}` : ""
      }${entry.detail ? ` — ${entry.detail}` : ""}`;
    });
    const formatted = `**Auditoría (últimos ${lines.length})**\n${lines.join("\n")}`;
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", formatted);
    await message.reply(mentionText(formatted));
    return;
  }

  const usageCmd = text.match(/^uso\s+(\S+)(?:\s+(\d{1,3}))?$/i);
  if (usageCmd) {
    const request = { resource: "usage", username: usageCmd[1] };
    const data = await queryUserData(request);
    logQueryActivity(request, data);
    const item = data.items?.[0];
    if (!item) {
      await message.reply(mentionText(`No hay datos de uso para **${usageCmd[1]}**.`));
      return;
    }
    const top = (item.topFeatures || [])
      .slice(0, 6)
      .map((feature) => `${feature.feature} (${feature.count})`)
      .join(", ");
    const lines = [
      `• **Acciones totales:** ${item.events}`,
      `• **Primer uso:** ${item.firstAt ? formatTimestamp(Date.parse(item.firstAt)) : "—"}`,
      `• **Último uso:** ${item.lastAt ? formatTimestamp(Date.parse(item.lastAt)) : "—"}`,
      `• **Funciones usadas:** ${item.totalFeatures}`,
      top ? `• **Top funciones:** ${top}` : "",
    ].filter(Boolean);
    const formatted = `**Uso del panel de ${item.username}**\n${lines.join("\n")}`;
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", formatted);
    await message.reply(mentionText(formatted));
    return;
  }

  const sessionsCmd = text.match(/^sesiones(?:\s+(\S+))?$/i);
  if (sessionsCmd) {
    const request = { resource: "sessions", username: sessionsCmd[1] || "", limit: 20 };
    const data = await queryUserData(request);
    logQueryActivity(request, data);
    const items = data.items || [];
    if (!items.length) {
      await message.reply(mentionText("No hay sesiones registradas."));
      return;
    }
    const lines = items.map((session) => {
      const when = session.lastActiveAt ? formatTimestamp(Date.parse(session.lastActiveAt), { seconds: true }) : "—";
      return `• **${session.username}** ${session.online ? "🟢 en línea" : "⚪ fuera"} — última actividad ${when} — IP ${
        session.ip || "—"
      }`;
    });
    const formatted = `**Sesiones${sessionsCmd[1] ? ` de ${sessionsCmd[1]}` : ""}**\n${lines.join("\n")}\n\nEn línea ahora: ${
      data.liveOnline?.length ? data.liveOnline.join(", ") : "nadie"
    }`;
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", formatted);
    await message.reply(mentionText(formatted));
    return;
  }

  const deleteMatch = text.match(/^(?:borrar|eliminar)\s+tarea\s+#?(\w+)/i);
  if (deleteMatch) {
    const list = readSchedules();
    const task = list.find((item) => item.id === deleteMatch[1]);
    if (!task) {
      await message.reply(mentionText("No encontré esa tarea."));
      return;
    }
    await requestConfirmation(
      message,
      `🗑️ **Confirmación requerida por la app**\n¿Eliminar la tarea programada \`${task.id}\`?\n\n${scheduleSummaryLines(task).join("\n")}\n\nPulsa **CONFIRMAR** o escribe \`CONFIRMO\` en los próximos 10 minutos.`,
      {
        deleteSchedule: {
          taskId: task.id,
          type: task.type || "schedule",
          intervalMinutes: task.intervalMinutes,
          prompt: task.prompt,
          condition: task.condition || null,
          stopWhen: task.stopWhen || null,
        },
      },
    );
    return;
  }

  remember(message.channelId, "user", text);
  await message.react("👀").catch(() => {});
  message.channel.sendTyping().catch(() => {});
  const typingTimer = setInterval(() => message.channel.sendTyping().catch(() => {}), 7000);
  const placeholder = await message.reply(mentionText("👀 Te he leído. Preparando consulta…")).catch(() => null);
  const progress = async (state) => {
    if (placeholder) await placeholder.edit({ content: mentionText(state) }).catch(() => {});
  };
  try {
    const initialResult = await askAI(message.channelId, text, progress);
    let { result, queryLog } = await resolveAIQueries(message.channelId, initialResult, progress, 2);
    const autoHistory = await autoQueryUserHistory(message.channelId, result, text, progress);
    if (autoHistory) {
      result = autoHistory.result;
      queryLog = [...queryLog, autoHistory.queryLogEntry];
    }
    const capabilityGap = maybeRegisterCapabilityGap(message.channelId, result, text);
    const responseResult =
      capabilityGap && result?.request && typeof result.request === "object"
        ? { ...result, request: null }
        : result;
    const { payload, memoryText, pending: pendingItem } = prepareResponse(
      message.channelId,
      responseResult,
      placeholder?.id,
    );
    if (queryLog.length) {
      const queryReceipt = queryReceiptFromResults(queryLog);
      if (queryReceipt) payload.embeds = [...(payload.embeds || []), queryReceipt];
    }
    if (capabilityGap) {
      payload.embeds = [
        ...(payload.embeds || []),
        capabilityRequestReceipt(capabilityGap.entry, capabilityGap.created),
      ];
    }
    if (placeholder) {
      await placeholder.edit(withMention(payload));
    } else {
      const sent = await message.reply(withMention(payload)).catch(() => null);
      if (sent && pendingItem) pendingItem.messageId = sent.id;
    }
    const queryMemory = queryLog.length
      ? `\n\nConsultas de la app: ${queryLog.map((entry) => querySummaryLine(entry.request, entry.result)).join("; ")}`
      : "";
    const capabilityMemory = capabilityGap
      ? `\n\nPetición de capacidad registrada: ${capabilityGap.entry.id} — ${capabilityGap.entry.capability}`
      : "";
    remember(message.channelId, "assistant", memoryText + queryMemory + capabilityMemory);
  } catch (error) {
    console.error("[bot] AI error", error?.message || error);
    logActivity("error", "error", "Error consultando la IA", { error: redact(error?.message || error) });
    const content = mentionText(`Error consultando la IA: ${redact(error?.message || error)}`);
    if (placeholder) await placeholder.edit({ content }).catch(() => {});
    else await message.reply(content).catch(() => {});
  } finally {
    clearInterval(typingTimer);
  }
}

async function handleAdminVoiceMessage(message, attachment) {
  const status = await message.reply(mentionText("🎙️ Audio recibido. Transcribiendo…")).catch(() => null);
  try {
    logActivity("audio", "recibido", `Audio del admin (${Number(attachment.size || 0)} bytes)`, {
      filename: String(attachment.name || "").slice(0, 100),
      contentType: String(attachment.contentType || "").slice(0, 80),
      size: Number(attachment.size || 0),
    });
    const transcript = await transcribeDiscordAudio(attachment);
    if (!transcript) {
      const content = mentionText("🎙️ No he podido entender el audio. Prueba a hablar más cerca del micrófono o con menos ruido.");
      if (status) await status.edit({ content }).catch(() => {});
      else await message.reply(content).catch(() => {});
      return;
    }
    logActivity("audio", "transcrito", `Audio transcrito (${transcript.length} caracteres)`, {
      characters: transcript.length,
    });
    if (status) {
      await status
        .edit(mentionText(`🎙️ **Audio transcrito:**\n${transcript.slice(0, 1500)}`))
        .catch(() => {});
    }
    const prefix = String(message.content || "").trim();
    await handleAdminMessage(message, prefix ? `${prefix}\n${transcript}` : transcript);
  } catch (error) {
    console.error("[bot] voice error", error?.message || error);
    const clean = redact(error?.message || error);
    logActivity("error", "error", "Error transcribiendo audio", { error: clean });
    const content = mentionText(`No he podido transcribir el audio: ${clean}`);
    if (status) await status.edit({ content }).catch(() => {});
    else await message.reply(content).catch(() => {});
  }
}

client.on("messageCreate", async (message) => {
  try {
    if (message.author.bot) return;
    if (message.channelId !== CHANNEL_ID) return;
    if (message.author.id !== ADMIN_ID) return;
    const attachment = [...message.attachments.values()].find(isAudioAttachment);
    console.log(`[bot] mensaje de admin: ${attachment ? "[audio]" : String(message.content || "").slice(0, 120)}`);
    if (attachment) {
      await handleAdminVoiceMessage(message, attachment);
      return;
    }
    await handleAdminMessage(message);
  } catch (error) {
    console.error("[bot] message error", error);
  }
});

client.once("ready", async () => {
  console.log(`[bot] conectado como ${client.user?.tag}`);
  await hydrateFromNfs();
  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || !("send" in channel)) {
    console.error("[bot] canal de admin no encontrado");
    return;
  }
  setInterval(async () => {
    try {
      const metrics = await getAllMetrics();
      const pi = metrics.pi;
      const server = metrics.server;
      const alerts = [];
      if (pi && pi.load1 > 15) alerts.push(`Pi load ${pi.load1.toFixed(2)}${pi.load1 > 20 ? " (CRÍTICO)" : ""}`);
      if (pi && pi.memPercent > 80) alerts.push(`Pi RAM ${pi.memPercent}%`);
      if (pi && pi.diskPercent > 85) alerts.push(`Pi disco ${pi.diskPercent}%`);
      if (server && server.load1 > 15) alerts.push(`Servidor load ${server.load1.toFixed(2)}${server.load1 > 20 ? " (CRÍTICO)" : ""}`);
      if (server && server.memPercent > 85) alerts.push(`Servidor RAM ${server.memPercent}%`);
      if (server && server.diskPercent > 85) alerts.push(`Servidor disco ${server.diskPercent}%`);
      if (!alerts.length) return;
      const key = alerts.join("|");
      if (key === lastAlertKey && Date.now() - lastAlertAt < 15 * 60 * 1000) return;
      lastAlertKey = key;
      lastAlertAt = Date.now();
      const topPi = (metrics.top?.pi || []).slice(0, 3).map((p) => `• \`${p.comm}\` ${p.cpu.toFixed(1)}% CPU / ${p.mem.toFixed(1)}% RAM`).join("\n");
      const topServer = (metrics.top?.server || []).slice(0, 3).map((p) => `• \`${p.comm}\` ${p.cpu.toFixed(1)}% CPU / ${p.mem.toFixed(1)}% RAM`).join("\n");
      const detail = [
        "⚠️ **Aviso del sistema**",
        alerts.join("\n"),
        topPi ? `**Pi — más consumo:**\n${topPi}` : "",
        topServer ? `**Servidor — más consumo:**\n${topServer}` : "",
        "Puedes responderme aquí para preguntar o pedir una acción.",
        "📋 **Registro de la app:** aviso proactivo enviado; se repetirá si cambia la alerta o pasados 15 minutos.",
      ].filter(Boolean).join("\n\n");
      logActivity("alerta", "enviado", alerts.join(" | "), { alerts });
      await channel.send(mentionText(detail));
    } catch (error) {
      console.error("[bot] alert check error", error?.message || error);
      logActivity("error", "error", "Error comprobando alertas", { error: redact(error?.message || error) });
    }
  }, 30000);

  const runningTasks = new Set();
  setInterval(async () => {
    const now = Date.now();
    const list = readSchedules();
    let changed = false;
    for (const task of list) {
      if (!task.enabled || task.nextRunAt > now || runningTasks.has(task.id)) continue;
      runningTasks.add(task.id);
      if (task.type === "reminder") {
        task.enabled = false;
        task.deliveredAt = now;
        writeSchedules(list);
        (async () => {
          let target = null;
          try {
            target = await client.channels.fetch(task.channelId).catch(() => null);
            if (!target || !("send" in target)) return;
            const receipt = appReceipt("Recordatorio entregado", {
              done: `Envió el recordatorio \`${task.id}\` programado para ${formatTimestamp(now)}.`,
              effect: "El recordatorio se ha enviado una sola vez; no se repetirá.",
              details: scheduleTaskDetails({ ...task, enabled: false }),
            });
            const sent = await target
              .send(withMention({ content: `⏰ **Recordatorio:** ${task.prompt}`, embeds: [receipt] }))
              .catch(() => null);
            logActivity(
              "recordatorio_entregado",
              sent ? "entregado" : "error",
              sent ? `Recordatorio ${task.id} enviado` : `Recordatorio ${task.id}: no se pudo enviar`,
              { taskId: task.id, text: task.prompt },
            );
          } catch (error) {
            console.error("[bot] reminder error", task.id, error?.message || error);
            logActivity("recordatorio_entregado", "error", `Recordatorio ${task.id}: error al entregar`, {
              taskId: task.id,
              error: redact(error?.message || error),
            });
          } finally {
            runningTasks.delete(task.id);
          }
        })();
        continue;
      }
      task.nextRunAt = now + task.intervalMinutes * 60 * 1000;
      changed = true;
      writeSchedules(list);
      (async () => {
        let target = null;
        let placeholder = null;
        try {
          target = await client.channels.fetch(task.channelId).catch(() => null);
          if (!target || !("send" in target)) return;
          const conditional = Boolean(task.condition || task.stopWhen);
          placeholder = await target
            .send(mentionText(`⏰ **Tarea programada \`${task.id}\`**\n${task.prompt}\n\n🔎 Consultando…`))
            .catch(() => null);
          const taskPrompt = `[TAREA PROGRAMADA] \`${task.id}\`
Tarea: ${task.prompt}
${task.condition ? `Condición para avisar: ${task.condition}` : "Condición para avisar: ninguna (avisa siempre)"}
${task.stopWhen ? `Condición para detener la tarea: ${task.stopWhen}` : "Condición para detener la tarea: ninguna"}
Evalúa las condiciones con los datos reales y responde con el JSON de tarea programada (title, reply, notify, stop). No propongas acciones ni cambios.`;
          const result = await askAI(task.channelId, taskPrompt);
          const notify = conditional ? (typeof result?.notify === "boolean" ? result.notify : true) : true;
          const stop = conditional && result?.stop === true;
          if (!notify && !stop) {
            if (placeholder) await placeholder.delete().catch(() => {});
            logActivity("tarea_ejecutada", "omitida", `Tarea ${task.id}: condición no cumplida, sin aviso`, {
              taskId: task.id,
              condition: task.condition || null,
              stopWhen: task.stopWhen || null,
            });
            return;
          }
          if (stop) stopSchedule(task.id);
          const embed = new EmbedBuilder()
            .setColor(0xf03000)
            .setTitle(String(result?.title || `Tarea ${task.id}`).slice(0, 240))
            .setDescription(String(result?.reply || "Sin respuesta.").slice(0, 3900))
            .setTimestamp();
          if (stop) embed.setFooter({ text: `Tarea ${task.id} detenida automáticamente por su condición` });
          const receipt = appReceipt(stop ? "Tarea detenida" : "Tarea ejecutada", {
            done: stop
              ? `Revisó la tarea \`${task.id}\` y envió el aviso final; después la detuvo.`
              : `Revisó la tarea \`${task.id}\` y envió el aviso.`,
            effect: stop
              ? "La tarea queda desactivada y no se volverá a ejecutar."
              : `Se volverá a ejecutar cada ${task.intervalMinutes} minutos; próxima ejecución: ${formatTimestamp(task.nextRunAt)}.`,
            details: [
              ...scheduleTaskDetails({ ...task, enabled: stop ? false : task.enabled }),
              `• **Evaluación:** ${
                stop ? "condición de parada cumplida" : task.condition ? "condición de aviso cumplida" : "sin condición de aviso"
              }`,
            ],
          });
          logActivity(
            "tarea_ejecutada",
            stop ? "detenida" : "avisada",
            stop ? `Tarea ${task.id}: aviso final y detenida por condición` : `Tarea ${task.id}: aviso enviado`,
            {
              taskId: task.id,
              condition: task.condition || null,
              stopWhen: task.stopWhen || null,
              stop,
              nextRunAt: stop ? null : task.nextRunAt,
            },
          );
          const finalPayload = withMention({ content: "", embeds: [embed, receipt] });
          if (placeholder) await placeholder.edit(finalPayload).catch(() => {});
          else await target.send(finalPayload).catch(() => {});
        } catch (error) {
          console.error("[bot] scheduled task error", task.id, error?.message || error);
          const cleanError = redact(error?.message || error);
          logActivity("tarea_ejecutada", "error", `Tarea ${task.id}: error al ejecutar`, {
            taskId: task.id,
            error: cleanError,
          });
          const receipt = appReceipt("Error", {
            done: `Intentó ejecutar la tarea \`${task.id}\`, pero falló.`,
            effect: "La tarea sigue activa y se volverá a intentar en la próxima ejecución programada.",
            details: [
              `• **Tarea:** \`${task.id}\``,
              `• **Error:** ${cleanError}`,
              `• **Próximo intento:** ${formatTimestamp(task.nextRunAt)}`,
            ],
          });
          const payload = withMention({ content: "", embeds: [receipt] });
          if (placeholder) await placeholder.edit(payload).catch(() => {});
          else if (target && "send" in target) await target.send(payload).catch(() => {});
        } finally {
          runningTasks.delete(task.id);
        }
      })();
    }
    if (changed) writeSchedules(list);
  }, 30000);
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (!interaction.isButton()) return;
    if (interaction.channelId !== CHANNEL_ID) return;
    if (interaction.user.id !== ADMIN_ID) {
      await interaction.reply({ content: "No estás autorizado para esta acción.", ephemeral: true }).catch(() => {});
      return;
    }
    const customId = String(interaction.customId || "");
    if (customId === "confirm_action" || customId === "cancel_action") {
      await interaction
        .reply({ content: "Ese botón pertenece a una versión anterior y ya no está activo. Pide la acción de nuevo.", ephemeral: true })
        .catch(() => {});
      return;
    }
    const [verb, pendingId] = customId.split(":");
    if (verb !== "confirm" && verb !== "cancel") return;
    const item = findPending(interaction.channelId, pendingId);
    if (!item) {
      await interaction.reply({ content: "Esta confirmación ya no está activa.", ephemeral: true }).catch(() => {});
      return;
    }
    clearPending(item);
    if (item.expiresAt < Date.now()) {
      const receipt = appReceipt("Caducada", {
        done: "No se hizo nada; la propuesta ya había caducado.",
        effect: "No se ejecutará ni programará nada. Pide la acción de nuevo si la quieres.",
      });
      logActivity("confirmacion", "caducado", `Propuesta ${item.id} caducada al pulsar botón`, {
        pendingId: item.id,
      });
      await interaction
        .update(withMention({ content: "", embeds: [receipt], components: [] }))
        .catch(() => {});
      return;
    }
    if (verb === "cancel") {
      const receipt = appReceipt("Cancelada", {
        done: "No se hizo nada; la app no ejecutó ni programó nada.",
        effect: "La propuesta queda descartada y no se hará nada.",
      });
      logActivity("confirmacion", "cancelado", `Admin canceló la propuesta ${item.id}`, {
        pendingId: item.id,
      });
      await interaction
        .update(withMention({ content: "", embeds: [receipt], components: [] }))
        .catch(() => {});
      return;
    }
    await interaction.deferUpdate().catch(() => {});
    logActivity("confirmacion", "confirmado", `Admin confirmó la propuesta ${item.id} (botón)`, {
      pendingId: item.id,
      action: item.action ? { host: item.action.host, command: item.action.raw } : null,
      schedule: item.schedule || null,
      reminder: item.reminder || null,
      deleteSchedule: item.deleteSchedule || null,
      capabilityUpdate: item.capabilityUpdate || null,
      forget: Boolean(item.forget),
    });
    await interaction
      .editReply(withMention({ content: `⚙️ Confirmado. Ejecutando: ${describePending(item)}`, embeds: [], components: [] }))
      .catch(() => {});
    const result = await executeProposal(item);
    await interaction
      .editReply(withMention({ content: result.text, embeds: [result.receipt], components: [] }))
      .catch(() => {});
    if (!item.forget) {
      remember(interaction.channelId, "user", "CONFIRMO (botón)");
      remember(interaction.channelId, "assistant", result.text);
    }
    if (result.execution) {
      const channel = interaction.channel || await client.channels.fetch(interaction.channelId).catch(() => null);
      await explainCommandResult(channel, interaction.channelId, result.execution, result.text);
    }
  } catch (error) {
    console.error("[bot] interaction error", error?.message || error);
    logActivity("error", "error", "Error gestionando botón de confirmación", {
      error: redact(error?.message || error),
    });
  }
});

client.login(TOKEN).catch((error) => {
  console.error("[bot] login error", error?.message || error);
  process.exit(1);
});
