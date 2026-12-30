import fs from "node:fs";
import path from "node:path";
import { Client, EmbedBuilder, GatewayIntentBits, Partials } from "discord.js";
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
const DATA_DIR = process.env.MONITOR_DATA_DIR || "/srv/webproxy-data/data";
const MEMORY_FILE = path.join(DATA_DIR, "discord-bot-memory.json");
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
    fs.writeFileSync(tmp, JSON.stringify(memory, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, MEMORY_FILE);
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
  } : null;
  return {
    at: metrics.at,
    onlineUsers: metrics.users?.count || 0,
    activeSessions: metrics.users?.sessions || 0,
    pi: host(metrics.pi, "pi"),
    server: host(metrics.server, "server"),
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

Puedes proponer como máximo una acción de consola. Devuelve SOLO JSON válido con esta forma:
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":null}
o
{"title":"título corto","reply":"respuesta en Markdown de Discord","action":{"host":"pi|server","command":"comando shell","reason":"motivo"}}
Reglas:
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
      max_tokens: 900,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(30000),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`IA HTTP ${response.status}: ${raw.slice(0, 200)}`);
  const data = JSON.parse(raw);
  const content = String(data?.choices?.[0]?.message?.content || "{}");
  return parseAIJson(content);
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
    const running = await message.reply(`⚙️ Ejecutando en \`${action.host}\`: \`${action.raw}\``).catch(() => null);
    const result = await executeAction(action);
    if (running) await running.edit(result.slice(0, 1900)).catch(() => {});
    else await message.reply(result.slice(0, 1900));
    remember(message.channelId, "user", text);
    remember(message.channelId, "assistant", result);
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
    const reply = String(result?.reply || "No tengo respuesta.");
    let actionField = "";
    if (result?.action) {
      const valid = validateAction(result.action);
      if (valid?.error) {
        actionField = `⚠️ ${valid.error}`;
      } else if (valid) {
        pending.set(message.channelId, valid);
        actionField = `Host: \`${valid.host}\`\nComando: \`${valid.raw}\`\nMotivo: ${valid.reason || "—"}\n\nEscribe \`CONFIRMO\` en los próximos 10 minutos para ejecutarla, o \`CANCELAR\`.`;
      }
    }
    const embed = new EmbedBuilder()
      .setColor(0xf03000)
      .setTitle(String(result?.title || "Asistente").slice(0, 240))
      .setDescription(reply.slice(0, 3900))
      .setTimestamp();
    if (actionField) embed.addFields({ name: "Acción propuesta", value: actionField.slice(0, 1000) });
    const payload = { embeds: [embed] };
    if (placeholder) await placeholder.edit(payload);
    else await message.reply(payload);
    remember(message.channelId, "assistant", `${result?.title || "Asistente"}\n${reply}${actionField ? `\n\nAcción propuesta:\n${actionField}` : ""}`);
  } catch (error) {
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
    await handleAdminMessage(message);
  } catch (error) {
    console.error("[bot] message error", error);
  }
});

client.once("ready", async () => {
  console.log(`[bot] conectado como ${client.user?.tag}`);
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
      if (pi && pi.load1 > 2) alerts.push(`Pi load ${pi.load1.toFixed(2)}`);
      if (pi && pi.memPercent > 80) alerts.push(`Pi RAM ${pi.memPercent}%`);
      if (pi && pi.diskPercent > 85) alerts.push(`Pi disco ${pi.diskPercent}%`);
      if (server && server.load1 > server.cpus * 1.2) alerts.push(`Servidor load ${server.load1.toFixed(2)}`);
      if (server && server.memPercent > 85) alerts.push(`Servidor RAM ${server.memPercent}%`);
      if (server && server.diskPercent > 85) alerts.push(`Servidor disco ${server.diskPercent}%`);
      if (!alerts.length) return;
      const key = alerts.join("|");
      if (key === lastAlertKey && Date.now() - lastAlertAt < 15 * 60 * 1000) return;
      lastAlertKey = key;
      lastAlertAt = Date.now();
      await channel.send(`⚠️ **Aviso del sistema**\n${alerts.join("\n")}\n\nPuedes responderme aquí para preguntar o pedir una acción.`);
    } catch (error) {
      console.error("[bot] alert check error", error?.message || error);
    }
  }, 30000);
});

client.login(TOKEN).catch((error) => {
  console.error("[bot] login error", error?.message || error);
  process.exit(1);
});
