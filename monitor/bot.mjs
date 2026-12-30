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

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
});

const pending = new Map();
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
    enabled: true,
    createdAt: Date.now(),
    nextRunAt: Date.now() + interval * 60 * 1000,
  };
  list.push(task);
  writeSchedules(list);
  return task;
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

Puedes proponer como máximo una acción de consola. Devuelve SOLO JSON válido con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":null}
o
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":{"host":"pi|server","command":"comando shell","reason":"motivo"},"schedule":null}
Si el admin pide programar una tarea periódica (por ejemplo “mira cada 5 minutos X y dime si está bien”), devuelve action null y:
{"title":"Tarea programada","reply":"...","action":null,"schedule":{"intervalMinutes":5,"prompt":"qué debe mirar y qué debe responder"}}
El intervalo mínimo es 1 minuto. Las tareas programadas no ejecutan acciones: solo informan.
Reglas:
- Si el mensaje contiene [RESULTADO DE COMANDO EJECUTADO], explica el resultado y, si el comando falló o falta información, propón como máximo un comando adicional para continuar. Esa nueva acción tampoco se ejecuta hasta que el admin confirme.
- La acción NO se ejecuta hasta que el admin escriba exactamente CONFIRMO.
- Para sudo solo se permite: systemctl restart/start/stop webproxy o proxyhd, systemctl reboot, systemctl poweroff.
- No inventes métricas: usa los datos reales anteriores.
- Si no hace falta acción, action debe ser null.`;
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

function actionButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("confirm_action").setLabel("CONFIRMAR").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("cancel_action").setLabel("CANCELAR").setStyle(ButtonStyle.Danger),
  );
}

function prepareResponse(channelId, result, messageId, { allowSchedule = true } = {}) {
  const reply = String(result?.reply || "No tengo respuesta.");
  let actionField = "";
  let validAction = null;
  if (result?.action) {
    const valid = validateAction(result.action);
    if (valid?.error) {
      actionField = `⚠️ ${valid.error}`;
    } else if (valid) {
      valid.messageId = messageId;
      pending.set(channelId, valid);
      validAction = valid;
      actionField = `Host: \`${valid.host}\`
Comando: \`${valid.raw}\`
Motivo: ${valid.reason || "—"}

Pulsa **CONFIRMAR** o escribe \`CONFIRMO\` en los próximos 10 minutos.`;
    }
  }
  const embed = new EmbedBuilder()
    .setColor(0xf03000)
    .setTitle(String(result?.title || "Asistente").slice(0, 240))
    .setDescription(reply.slice(0, 3900))
    .setTimestamp();
  if (actionField) embed.addFields({ name: "Acción propuesta", value: actionField.slice(0, 1000) });
  let scheduleField = "";
  if (allowSchedule && result?.schedule) {
    const task = addSchedule(channelId, result.schedule);
    if (task) scheduleField = `ID: \`${task.id}\`
Cada **${task.intervalMinutes} minutos**
${task.prompt}`;
    else scheduleField = "No se pudo programar: revisa el intervalo (1–10080 min) o el límite de 20 tareas.";
  }
  if (scheduleField) embed.addFields({ name: "Tarea programada", value: scheduleField.slice(0, 1000) });
  const payload = { content: "", embeds: [embed], ...(validAction ? { components: [actionButtons()] } : {}) };
  const memoryText = `${result?.title || "Asistente"}
${reply}${actionField ? `

Acción propuesta:
${actionField}` : ""}${scheduleField ? `

Tarea programada:
${scheduleField}` : ""}`;
  return { payload, memoryText, validAction };
}

async function explainCommandResult(channel, channelId, action, result) {
  if (!channel) return;
  const placeholder = await channel.send("🧠 Explicando el resultado…").catch(() => null);
  const sendTyping = () => {
    if (typeof channel.sendTyping === "function") channel.sendTyping().catch(() => {});
  };
  sendTyping();
  const typingTimer = setInterval(sendTyping, 7000);
  const progress = async (state) => {
    if (placeholder) await placeholder.edit({ content: state }).catch(() => {});
  };
  try {
    const prompt = `[RESULTADO DE COMANDO EJECUTADO]
Host: ${action.host}
Comando: ${action.raw}
Resultado:
${String(result || "").slice(0, 3000)}

Explica al admin qué significa este resultado en español, claro y breve. Si el comando ha fallado o falta información para responder, puedes proponer un comando adicional para continuar. Si no hace falta nada más, action debe ser null.`;
    const aiResult = await askAI(channelId, prompt, progress);
    const { payload, memoryText } = prepareResponse(channelId, aiResult, placeholder?.id, { allowSchedule: false });
    if (placeholder) await placeholder.edit(payload);
    else await channel.send(payload);
    remember(channelId, "assistant", memoryText);
  } catch (error) {
    console.error("[bot] follow-up AI error", error?.message || error);
    const content = `No pude pedir explicación a la IA: ${redact(error?.message || error)}`.slice(0, 1900);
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
    const action = pending.get(message.channelId);
    if (!action) {
      await message.reply("No hay ninguna acción pendiente.");
      return;
    }
    pending.delete(message.channelId);
    if (action.expiresAt < Date.now()) {
      await message.reply("La acción había caducado. Pídemela de nuevo.");
      return;
    }
    if (action.messageId) {
      const original = await message.channel.messages.fetch(action.messageId).catch(() => null);
      if (original) await original.edit({ components: [] }).catch(() => {});
    }
    const running = await message.reply(`⚙️ Ejecutando en \`${action.host}\`: \`${action.raw}\``).catch(() => null);
    const result = await executeAction(action);
    if (running) await running.edit(result.slice(0, 1900)).catch(() => {});
    else await message.reply(result.slice(0, 1900));
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", result);
    await explainCommandResult(message.channel, message.channelId, action, result);
    return;
  }

  if (/^cancelar$/i.test(text)) {
    const had = pending.delete(message.channelId);
    await message.reply(had ? "Acción pendiente cancelada." : "No hay ninguna acción pendiente.");
    return;
  }

  if (/^olvidar$/i.test(text)) {
    const memory = readMemory();
    delete memory[message.channelId];
    writeMemory(memory);
    await message.reply("Memoria de esta conversación borrada.");
    return;
  }

  if (/^tareas$/i.test(text)) {
    const list = readSchedules();
    if (!list.length) {
      await message.reply("No hay tareas programadas.");
      return;
    }
    const lines = list.map((task) => `• \`${task.id}\` — cada ${task.intervalMinutes} min — ${task.prompt}`);
    await message.reply(`**Tareas programadas**\n${lines.join("\n")}`.slice(0, 1900));
    return;
  }

  const deleteMatch = text.match(/^(?:borrar|eliminar)\s+tarea\s+#?(\w+)/i);
  if (deleteMatch) {
    const list = readSchedules();
    const next = list.filter((task) => task.id !== deleteMatch[1]);
    if (next.length === list.length) {
      await message.reply("No encontré esa tarea.");
      return;
    }
    writeSchedules(next);
    await message.reply(`Tarea \`${deleteMatch[1]}\` eliminada.`);
    return;
  }

  remember(message.channelId, "user", text);
  await message.react("👀").catch(() => {});
  message.channel.sendTyping().catch(() => {});
  const typingTimer = setInterval(() => message.channel.sendTyping().catch(() => {}), 7000);
  const placeholder = await message.reply("👀 Te he leído. Preparando consulta…").catch(() => null);
  const progress = async (state) => {
    if (placeholder) await placeholder.edit(state).catch(() => {});
  };
  try {
    const result = await askAI(message.channelId, text, progress);
    const { payload, memoryText } = prepareResponse(message.channelId, result, placeholder?.id);
    if (placeholder) await placeholder.edit(payload);
    else await message.reply(payload);
    remember(message.channelId, "assistant", memoryText);
  } catch (error) {
    console.error("[bot] AI error", error?.message || error);
    const content = `Error consultando la IA: ${redact(error?.message || error)}`.slice(0, 1900);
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
      await channel.send(detail.slice(0, 1900));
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
          const placeholder = await target.send(`⏰ **Tarea programada \`${task.id}\`**\n${task.prompt}\n\n🔎 Consultando…`).catch(() => null);
          const result = await askAI(task.channelId, `[TAREA PROGRAMADA] ${task.prompt}\nNo propongas acciones; solo informa del estado.`);
          const embed = new EmbedBuilder()
            .setColor(0xf03000)
            .setTitle(String(result?.title || `Tarea ${task.id}`).slice(0, 240))
            .setDescription(String(result?.reply || "Sin respuesta.").slice(0, 3900))
            .setTimestamp();
          if (placeholder) await placeholder.edit({ content: "", embeds: [embed] }).catch(() => {});
          else await target.send({ embeds: [embed] }).catch(() => {});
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
    if (interaction.customId === "cancel_action") {
      pending.delete(interaction.channelId);
      await interaction.update({ content: "❌ Acción cancelada.", embeds: [], components: [] }).catch(() => {});
      return;
    }
    if (interaction.customId !== "confirm_action") return;
    const action = pending.get(interaction.channelId);
    if (!action) {
      await interaction.reply({ content: "No hay ninguna acción pendiente.", ephemeral: true }).catch(() => {});
      return;
    }
    pending.delete(interaction.channelId);
    if (action.expiresAt < Date.now()) {
      await interaction.update({ content: "La acción había caducado. Pídemela de nuevo.", embeds: [], components: [] }).catch(() => {});
      return;
    }
    await interaction.deferUpdate().catch(() => {});
    await interaction.editReply({ content: `⚙️ Ejecutando en \`${action.host}\`: \`${action.raw}\``, embeds: [], components: [] }).catch(() => {});
    const result = await executeAction(action);
    await interaction.editReply({ content: result.slice(0, 1900), embeds: [], components: [] }).catch(() => {});
    remember(interaction.channelId, "user", "CONFIRMO (botón)");
    remember(interaction.channelId, "assistant", result);
    const channel = interaction.channel || await client.channels.fetch(interaction.channelId).catch(() => null);
    await explainCommandResult(channel, interaction.channelId, action, result);
  } catch (error) {
    console.error("[bot] interaction error", error?.message || error);
  }
});

client.login(TOKEN).catch((error) => {
  console.error("[bot] login error", error?.message || error);
  process.exit(1);
});
