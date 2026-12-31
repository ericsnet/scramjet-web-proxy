import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder, GatewayIntentBits, Partials } from "discord.js";
import { getAllMetrics, runCommand } from "./metrics.mjs";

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
  for (const fileName of ["discord-bot-memory.json", "discord-bot-schedules.json"]) {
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
  const lines = [`Cada **${task.intervalMinutes} minutos**`, task.prompt];
  if (task.condition) lines.push(`Avisar solo si: ${task.condition}`);
  if (task.stopWhen) lines.push(`Detener automáticamente cuando: ${task.stopWhen}`);
  return lines;
}

function createPending(channelId, proposal = {}) {
  const id = `p${Date.now().toString(36)}${(++pendingSeq).toString(36)}`;
  const item = {
    id,
    channelId,
    action: proposal.action || null,
    schedule: proposal.schedule || null,
    deleteSchedule: proposal.deleteSchedule || null,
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
  if (item.deleteSchedule) labels.push(`eliminar la tarea \`${item.deleteSchedule.taskId}\``);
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
  const sent = await message
    .reply(withMention({ content: text, components: [confirmationButtons(item.id)] }))
    .catch(() => null);
  if (sent) item.messageId = sent.id;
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
    return `${header}\n\`\`\`\n${redact(output || "(sin salida)")}\n\`\`\`\n\nPuedes responderme aquí si quieres revisar algo más.`;
  } catch (error) {
    const message = error?.stderr || error?.stdout || error?.message || String(error);
    return `❌ **Falló en \`${action.host}\`**\n**Comando:**\n\`\`\`bash\n${action.raw}\n\`\`\`\n**Error:**\n\`\`\`\n${redact(message)}\n\`\`\`\n\nPuedes responderme aquí para intentar otra cosa.`;
  }
}

async function executeProposal(item) {
  const parts = [];
  let executedAction = null;
  if (item.action) {
    executedAction = item.action;
    parts.push(await executeAction(item.action));
  }
  if (item.schedule) {
    const task = addSchedule(item.channelId, item.schedule);
    if (task) {
      parts.push(`✅ **Tarea programada**\nID: \`${task.id}\`\n${scheduleSummaryLines(task).join("\n")}`);
    } else {
      parts.push("❌ No se pudo programar la tarea (límite de 20 tareas o datos inválidos).");
    }
  }
  if (item.deleteSchedule) {
    const taskId = item.deleteSchedule.taskId;
    const list = readSchedules();
    const next = list.filter((task) => task.id !== taskId);
    if (next.length === list.length) {
      parts.push(`No encontré la tarea \`${taskId}\`; puede que ya se haya borrado.`);
    } else {
      writeSchedules(next);
      parts.push(`🗑️ Tarea \`${taskId}\` eliminada.`);
    }
  }
  if (item.forget) {
    const memory = readMemory();
    delete memory[item.channelId];
    writeMemory(memory);
    parts.push("🧹 Memoria de esta conversación borrada.");
  }
  return {
    text: parts.join("\n\n") || "No se hizo ningún cambio.",
    execution: executedAction,
    forget: item.forget,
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

async function askAI(channelId, text, onProgress) {
  if (onProgress) await onProgress("🔎 Leyendo CPU, RAM, disco, usuarios y servicios de la Pi y del servidor…");
  const metrics = await getAllMetrics();
  if (onProgress) await onProgress("🧠 Analizando los datos y preparando la respuesta…");
  const memory = readMemory()[channelId] || [];
  const history = memory.slice(-20).map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: item.content }));
  const system = `Eres el asistente de administración de una Raspberry Pi (web-proxy) y un servidor 192.168.1.250 (ProxyHD). Responde en español, claro y breve, con Markdown de Discord bonito: usa **negritas**, listas con • y secciones cortas. No uses tablas.
Datos reales actuales del sistema:
${JSON.stringify(metricsSummary(metrics))}
Si serverOnline es false, dilo claramente: el servidor 192.168.1.250 está apagado o no responde por SSH, y no inventes sus métricas.
Datos de la app web (app):
- app.users.total = usuarios registrados; app.users.onlineNow = usuarios con sesión activa reciente (últimos 5 min); app.users.activeUsageUsersLast7Days/Last30Days = usuarios con uso del panel en esos días.
- app.traffic.avgPanelActionsPerDay y avgPanelActionsLast7Days = media de acciones del panel por día (usage.json).
- app.traffic.avgActivityEntriesPerDay = media de entradas de actividad por día (activity.json).
- app.traffic.peakPanelActionDays = días con más acciones del panel.
- app.peakDaysByApproxConcurrentUsers = días con más usuarios distintos en una ventana de 30 minutos según activity.json (mejor aproximación a "más personas conectadas al mismo tiempo", pero NO es concurrencia simultánea exacta).
- app.peakDaysByUniqueUsers = días con más usuarios únicos con actividad.
- app.peakDaysByLoginUsers = días con más usuarios únicos que iniciaron sesión.
- app.traffic.note explica las limitaciones: no hay histórico de peticiones HTTP por día ni de concurrencia simultánea exacta. Si te preguntan por "tráfico medio", aclara que es media de acciones/actividad del panel.
- Si app.available es false, di que ahora mismo no puedes leer los datos de la app (servidor/NFS no disponible) y no inventes cifras.

Puedes proponer como máximo una acción de consola o una tarea programada. Tú NUNCA ejecutas, programas ni cambias nada: solo propones, y la app de Discord pide confirmación al admin con un botón. Devuelve SOLO JSON válido con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":null,"schedule":null}
La acción propuesta:
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":{"host":"pi|server","command":"comando shell","reason":"motivo"},"schedule":null}
La tarea propuesta:
{"title":"Tarea propuesta","reply":"...","action":null,"schedule":{"intervalMinutes":5,"prompt":"qué debe mirar y qué debe responder","condition":null,"stopWhen":null}}
- condition (opcional): condición que debe cumplirse para que la tarea envíe aviso. Si es null, avisa siempre.
- stopWhen (opcional): condición que, al cumplirse, detiene la tarea automáticamente. Si es null, no se detiene sola.
Ejemplos:
- “cada 5 minutos avísame si hay usuarios conectados y para cuando entre el primero”:
{"intervalMinutes":5,"prompt":"Comprueba si hay usuarios conectados e informa con nombre y hora","condition":"hay al menos un usuario conectado","stopWhen":"hay al menos un usuario conectado"}
- “avísame del estado cada 10 minutos mientras no pase X”:
{"intervalMinutes":10,"prompt":"Informa del estado actual","condition":"X no ha pasado","stopWhen":"X ha pasado"}
El intervalo debe estar entre 1 y 10080 minutos. Las tareas programadas no ejecutan acciones: solo informan.
Si el mensaje contiene [TAREA PROGRAMADA], devuelve SOLO JSON con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","notify":true,"stop":false,"action":null,"schedule":null}
- notify=false si hay “Condición para avisar” y NO se cumple (reply puede ser ""); notify=true si corresponde avisar o si no hay condición para avisar.
- stop=true solo si hay “Condición para detener la tarea” y se cumple en esta ejecución; en ese caso notify debe ser true y reply debe avisar claramente de que la tarea se ha detenido por la condición.
- Evalúa las condiciones con los datos reales actuales. No propongas acciones ni tareas nuevas.
Reglas:
- No digas que has ejecutado, programado, borrado o cambiado algo, ni afirmes que ya está hecho o activo. La app solo lo aplicará cuando el admin pulse CONFIRMAR o escriba CONFIRMO.
- No pidas confirmación por texto (nada de “¿quieres que lo active?”): la app ya muestra los botones CONFIRMAR/CANCELAR para cada propuesta.
- Propón como máximo una acción O una tarea por respuesta, no ambas a la vez.
- Si el mensaje contiene [RESULTADO DE COMANDO EJECUTADO], explica el resultado y, si el comando falló o falta información, propón como máximo un comando adicional para continuar. Esa nueva acción tampoco se ejecuta hasta que el admin la confirme en la app.
- Para sudo solo se permite: systemctl restart/start/stop webproxy o proxyhd, systemctl reboot, systemctl poweroff.
- No inventes métricas: usa los datos reales anteriores.
- Si no hace falta acción ni tarea, action y schedule deben ser null.`;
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
      messages: [{ role: "system", content: system }, ...history, { role: "user", content: text.slice(0, 2000) }],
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
  const reply = String(result?.reply || "No tengo respuesta.");
  const proposal = { messageId };
  const fields = [];

  if (result?.action) {
    const valid = validateAction(result.action);
    if (valid?.error) {
      fields.push({ name: "Acción rechazada", value: `⚠️ ${valid.error}`.slice(0, 1000) });
    } else if (valid) {
      proposal.action = valid;
      fields.push({
        name: "Acción propuesta (sin ejecutar)",
        value: `Host: \`${valid.host}\`
Comando: \`${valid.raw}\`
Motivo: ${valid.reason || "—"}`.slice(0, 1000),
      });
    }
  }

  if (allowSchedule && result?.schedule) {
    const validSchedule = validateSchedule(result.schedule);
    if (validSchedule?.error) {
      fields.push({ name: "Tarea rechazada", value: `⚠️ ${validSchedule.error}`.slice(0, 1000) });
    } else if (validSchedule) {
      if (readSchedules().length >= 20) {
        fields.push({ name: "Tarea rechazada", value: "⚠️ Ya hay 20 tareas programadas." });
      } else {
        proposal.schedule = validSchedule;
        fields.push({
          name: "Tarea propuesta (sin programar)",
          value: scheduleSummaryLines(validSchedule).join("\n").slice(0, 1000),
        });
      }
    }
  }

  let pendingItem = null;
  if (proposal.action || proposal.schedule) {
    pendingItem = createPending(channelId, proposal);
    fields.push({
      name: "Confirmación requerida",
      value: "La app no ejecutará ni programará nada hasta que pulses **CONFIRMAR** o escribas `CONFIRMO` en los próximos 10 minutos.",
    });
  }

  const embed = new EmbedBuilder()
    .setColor(0xf03000)
    .setTitle(String(result?.title || "Asistente").slice(0, 240))
    .setDescription(reply.slice(0, 3900))
    .setTimestamp();
  for (const field of fields) embed.addFields(field);

  const payload = {
    content: "",
    embeds: [embed],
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
  const memoryText = `${result?.title || "Asistente"}
${reply}${proposalLines.length ? `\n\n${proposalLines.join("\n")}` : ""}`;
  return { payload, memoryText, pending: pendingItem };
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

Explica al admin qué significa este resultado en español, claro y breve. Si el comando ha fallado o falta información para responder, puedes proponer un comando adicional para continuar. Si no hace falta nada más, action debe ser null.`;
    const aiResult = await askAI(channelId, prompt, progress);
    const { payload, memoryText, pending: pendingItem } = prepareResponse(channelId, aiResult, placeholder?.id, { allowSchedule: false });
    if (placeholder) {
      await placeholder.edit(withMention(payload));
    } else {
      const sent = await channel.send(withMention(payload)).catch(() => null);
      if (sent && pendingItem) pendingItem.messageId = sent.id;
    }
    remember(channelId, "assistant", memoryText);
  } catch (error) {
    console.error("[bot] follow-up AI error", error?.message || error);
    const content = mentionText(`No pude pedir explicación a la IA: ${redact(error?.message || error)}`);
    if (placeholder) await placeholder.edit({ content }).catch(() => {});
    else await channel.send(content).catch(() => {});
  } finally {
    clearInterval(typingTimer);
  }
}

async function handleAdminMessage(message) {
  const text = message.content.trim();
  if (!text) return;

  if (/^confirmo$/i.test(text)) {
    const item = findPending(message.channelId);
    if (!item) {
      await message.reply(mentionText("No hay ninguna propuesta pendiente de confirmar."));
      return;
    }
    clearPending(item);
    if (item.expiresAt < Date.now()) {
      await message.reply(mentionText("La propuesta había caducado. Pídemela de nuevo."));
      return;
    }
    if (item.messageId) {
      const original = await message.channel.messages.fetch(item.messageId).catch(() => null);
      if (original) await original.edit({ components: [] }).catch(() => {});
    }
    const running = await message.reply(mentionText(`⚙️ Confirmado. Ejecutando: ${describePending(item)}`)).catch(() => null);
    const result = await executeProposal(item);
    if (running) await running.edit(mentionText(result.text)).catch(() => {});
    else await message.reply(mentionText(result.text));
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
    if (item.messageId) {
      const original = await message.channel.messages.fetch(item.messageId).catch(() => null);
      if (original) await original.edit({ components: [] }).catch(() => {});
    }
    await message.reply(mentionText("❌ Propuesta cancelada. No se ejecutó nada."));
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
      const state = task.enabled === false ? " (detenida)" : "";
      return `• \`${task.id}\`${state} — ${scheduleSummaryLines(task).join(" · ")}`;
    });
    await message.reply(mentionText(`**Tareas programadas**\n${lines.join("\n")}`));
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
      { deleteSchedule: { taskId: task.id, intervalMinutes: task.intervalMinutes, prompt: task.prompt } },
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
    const result = await askAI(message.channelId, text, progress);
    const { payload, memoryText, pending: pendingItem } = prepareResponse(message.channelId, result, placeholder?.id);
    if (placeholder) {
      await placeholder.edit(withMention(payload));
    } else {
      const sent = await message.reply(withMention(payload)).catch(() => null);
      if (sent && pendingItem) pendingItem.messageId = sent.id;
    }
    remember(message.channelId, "assistant", memoryText);
  } catch (error) {
    console.error("[bot] AI error", error?.message || error);
    const content = mentionText(`Error consultando la IA: ${redact(error?.message || error)}`);
    if (placeholder) await placeholder.edit({ content }).catch(() => {});
    else await message.reply(content).catch(() => {});
  } finally {
    clearInterval(typingTimer);
  }
}

client.on("messageCreate", async (message) => {
  try {
    if (message.author.bot) return;
    if (message.channelId !== CHANNEL_ID) return;
    if (message.author.id !== ADMIN_ID) return;
    console.log(`[bot] mensaje de admin: ${String(message.content || "").slice(0, 120)}`);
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
      ].filter(Boolean).join("\n\n");
      await channel.send(mentionText(detail));
    } catch (error) {
      console.error("[bot] alert check error", error?.message || error);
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
      task.nextRunAt = now + task.intervalMinutes * 60 * 1000;
      changed = true;
      writeSchedules(list);
      (async () => {
        try {
          const target = await client.channels.fetch(task.channelId).catch(() => null);
          if (!target || !("send" in target)) return;
          const conditional = Boolean(task.condition || task.stopWhen);
          const placeholder = await target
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
            return;
          }
          if (stop) stopSchedule(task.id);
          const embed = new EmbedBuilder()
            .setColor(0xf03000)
            .setTitle(String(result?.title || `Tarea ${task.id}`).slice(0, 240))
            .setDescription(String(result?.reply || "Sin respuesta.").slice(0, 3900))
            .setTimestamp();
          if (stop) embed.setFooter({ text: `Tarea ${task.id} detenida automáticamente por su condición` });
          if (placeholder) await placeholder.edit(withMention({ content: "", embeds: [embed] })).catch(() => {});
          else await target.send(withMention({ embeds: [embed] })).catch(() => {});
        } catch (error) {
          console.error("[bot] scheduled task error", task.id, error?.message || error);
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
      await interaction
        .update({ content: mentionText("La propuesta había caducado. Pídemela de nuevo."), embeds: [], components: [] })
        .catch(() => {});
      return;
    }
    if (verb === "cancel") {
      await interaction
        .update({ content: mentionText("❌ Propuesta cancelada. No se ejecutó nada."), embeds: [], components: [] })
        .catch(() => {});
      return;
    }
    await interaction.deferUpdate().catch(() => {});
    await interaction
      .editReply({ content: mentionText(`⚙️ Confirmado. Ejecutando: ${describePending(item)}`), embeds: [], components: [] })
      .catch(() => {});
    const result = await executeProposal(item);
    await interaction
      .editReply({ content: mentionText(result.text), embeds: [], components: [] })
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
  }
});

client.login(TOKEN).catch((error) => {
  console.error("[bot] login error", error?.message || error);
  process.exit(1);
});
