import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);
const REMOTE = process.env.MONITOR_REMOTE_HOST || "ericsf@192.168.1.250";
const SESSIONS_FILE = process.env.SESSIONS_FILE || "/srv/webproxy-data/data/sessions.json";

async function run(command, args, timeout = 12000) {
  const { stdout } = await execFileAsync(command, args, {
    timeout,
    maxBuffer: 1024 * 1024,
    encoding: "utf8",
  });
  return String(stdout || "");
}

function parseMetrics(text, host) {
  const lines = text.split(/\r?\n/);
  const get = (prefix) => lines.find((line) => line.startsWith(prefix)) || "";
  const load = get("LOAD:").replace("LOAD:", "").trim().split(/\s+/).map(Number);
  const cpus = Number(get("CPUS:").replace("CPUS:", "").trim()) || 1;
  const mem = get("MEM:").replace("MEM:", "").trim().split(/\s+/).map(Number);
  const disk = get("DISK:").replace("DISK:", "").trim().split(/\s+/).map(Number);
  const tempRaw = Number(get("TEMP:").replace("TEMP:", "").trim());
  const uptime = Number(get("UPTIME:").replace("UPTIME:", "").trim());
  const total = mem[0] || 0;
  const available = mem[1] || 0;
  const used = Math.max(0, total - available);
  return {
    host,
    load1: load[0] || 0,
    load5: load[1] || 0,
    load15: load[2] || 0,
    cpus,
    memTotal: total,
    memUsed: used,
    memPercent: total ? Math.round((used / total) * 100) : 0,
    diskTotal: disk[0] || 0,
    diskUsed: disk[1] || 0,
    diskPercent: disk[0] ? Math.round((disk[1] / disk[0]) * 100) : 0,
    tempC: Number.isFinite(tempRaw) && tempRaw > 0 ? Math.round(tempRaw > 1000 ? tempRaw / 1000 : tempRaw) : null,
    uptimeSeconds: Number.isFinite(uptime) ? uptime : 0,
  };
}

async function collectRemoteText() {
  const script = `printf 'LOAD:'; cat /proc/loadavg; printf 'CPUS:'; nproc; printf 'MEM:'; free -b | awk '/^Mem:/{print $2,$7}'; printf 'DISK:'; df -B1 / | awk 'NR==2{print $2,$3}'; T=$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo 0); printf 'TEMP:%s\\n' "$T"; printf 'UPTIME:'; cut -d. -f1 /proc/uptime`;
  return run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=6", REMOTE, script], 12000);
}

async function collectLocalText() {
  const script = `printf 'LOAD:'; cat /proc/loadavg; printf 'CPUS:'; nproc; printf 'MEM:'; free -b | awk '/^Mem:/{print $2,$7}'; printf 'DISK:'; df -B1 / | awk 'NR==2{print $2,$3}'; T=$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo 0); printf 'TEMP:%s\\n' "$T"; printf 'UPTIME:'; cut -d. -f1 /proc/uptime`;
  return run("bash", ["-lc", script], 12000);
}

export async function getOnlineUsers() {
  try {
    const rawText = await Promise.race([
      fs.promises.readFile(SESSIONS_FILE, "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sessions timeout")), 1500)),
    ]);
    const raw = JSON.parse(rawText);
    const sessions = Array.isArray(raw?.sessions) ? raw.sessions : Array.isArray(raw) ? raw : [];
    const now = Date.now();
    const active = sessions.filter((session) => {
      const last = Date.parse(session.lastActiveAt || session.lastSeenAt || 0);
      const expires = Number(session.expires || 0);
      return last && now - last < 5 * 60 * 1000 && (!expires || expires > now);
    });
    return {
      count: new Set(active.map((session) => session.username)).size,
      sessions: active.length,
      names: Array.from(new Set(active.map((session) => session.username))).slice(0, 10),
    };
  } catch {
    return { count: 0, sessions: 0, names: [] };
  }
}

async function collectTop(host) {
  const script = "ps -eo pid,pcpu,pmem,comm,args --sort=-pcpu | head -6";
  try {
    const text = host === "server" ? await run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=6", REMOTE, script], 10000) : await run("bash", ["-lc", script], 10000);
    return text.split(/\r?\n/).slice(1).map((line) => {
      const parts = line.trim().split(/\s+/);
      return { pid: parts[0], cpu: Number(parts[1]) || 0, mem: Number(parts[2]) || 0, comm: parts[3] || "", args: parts.slice(4).join(" ").slice(0, 120) };
    }).filter((item) => item.pid);
  } catch { return []; }
}

async function collectServices(host) {
  const script = "for s in webproxy proxyhd nginx caddy; do printf '%s=' \"$s\"; systemctl is-active \"$s\" 2>/dev/null || true; done";
  try {
    const text = host === "server" ? await run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=6", REMOTE, script], 10000) : await run("bash", ["-lc", script], 10000);
    const services = {};
    for (const line of text.split(/\r?\n/)) {
      const [name, state] = line.split("=");
      if (name && state) services[name] = state.trim();
    }
    return services;
  } catch { return null; }
}

export async function getAllMetrics() {
  const users = await getOnlineUsers();
  const [localText, remoteText, piServices, serverServices, piTop, serverTop] = await Promise.all([
    collectLocalText().catch(() => ""),
    collectRemoteText().catch(() => ""),
    collectServices("pi"),
    collectServices("server"),
    collectTop("pi"),
    collectTop("server"),
  ]);
  return {
    at: new Date().toISOString(),
    users,
    pi: parseMetrics(localText, "pi"),
    server: remoteText ? parseMetrics(remoteText, "server") : null,
    services: { pi: piServices, server: serverServices },
    top: { pi: piTop, server: serverTop },
  };
}

export async function runCommand(host, command, timeoutMs = 60000) {
  if (host === "server") {
    return run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", REMOTE, command], timeoutMs);
  }
  return run("bash", ["-lc", command], timeoutMs);
}
