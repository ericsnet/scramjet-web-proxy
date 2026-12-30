import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);
const REMOTE = process.env.MONITOR_REMOTE_HOST || "ericsf@192.168.1.250";
const APP_DATA_DIR = process.env.APP_DATA_DIR || "/srv/webproxy-data/data";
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

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms)),
  ]);
}

async function readAppJson(fileName, timeoutMs = 3000) {
  const text = await withTimeout(
    fs.promises.readFile(path.join(APP_DATA_DIR, fileName), "utf8"),
    timeoutMs,
  );
  return JSON.parse(text);
}

function dayOf(value) {
  const date = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function topN(list, score, n = 5) {
  return [...list].sort((a, b) => score(b) - score(a)).slice(0, n);
}

let appCache = { at: 0, data: null };
let appFailureAt = 0;

export async function getAppSummary() {
  const now = Date.now();
  if (appCache.data && now - appCache.at < 60_000) return appCache.data;
  if (appFailureAt && now - appFailureAt < 30_000) {
    return appCache.data
      ? { ...appCache.data, stale: true }
      : { available: false, error: "Datos de la app no disponibles ahora mismo (servidor/NFS apagado o inaccesible)." };
  }
  try {
    const [usersRaw, sessionsRaw, usageRaw, activityRaw, auditRaw] = await Promise.all([
      readAppJson("users.json", 2500),
      readAppJson("sessions.json", 2500),
      readAppJson("usage.json", 2500),
      readAppJson("activity.json", 3000),
      readAppJson("audit.json", 3000),
    ]);

    const users = usersRaw?.users && typeof usersRaw.users === "object" ? usersRaw.users : {};
    const userList = Object.values(users);
    const roles = {};
    for (const user of userList) {
      const role = String(user?.role || "user");
      roles[role] = (roles[role] || 0) + 1;
    }

    const sessions = Array.isArray(sessionsRaw?.sessions) ? sessionsRaw.sessions : [];
    const activeSessions = sessions.filter((session) => {
      const last = Date.parse(session.lastActiveAt || session.lastSeenAt || 0);
      const expires = Number(session.expires || 0);
      return last && now - last < 5 * 60 * 1000 && (!expires || expires > now);
    });
    const onlineNames = [...new Set(activeSessions.map((session) => session.username).filter(Boolean))];

    const usageDaily = usageRaw?.daily && typeof usageRaw.daily === "object" ? usageRaw.daily : {};
    const dailyActions = Object.entries(usageDaily)
      .map(([date, counts]) => ({
        date,
        actions: Object.values(counts || {}).reduce((sum, value) => sum + (Number(value) || 0), 0),
      }))
      .filter((item) => item.actions > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    const totalActions = dailyActions.reduce((sum, item) => sum + item.actions, 0);
    const last7 = dailyActions.slice(-7);
    const avgPanelActionsPerDay = dailyActions.length ? Math.round(totalActions / dailyActions.length) : 0;
    const avgPanelActionsLast7Days = last7.length
      ? Math.round(last7.reduce((sum, item) => sum + item.actions, 0) / last7.length)
      : 0;
    const usageUsers = usageRaw?.users && typeof usageRaw.users === "object" ? Object.values(usageRaw.users) : [];
    const activeUsageUsers = (days) => usageUsers.filter((entry) => {
      const at = Date.parse(entry?.lastAt || 0);
      return at && now - at <= days * 24 * 60 * 60 * 1000;
    }).length;

    const activity = Array.isArray(activityRaw?.entries) ? activityRaw.entries : [];
    const activityByDay = new Map();
    const activityTimesByDay = new Map();
    for (const entry of activity) {
      const date = dayOf(entry?.at);
      if (!date) continue;
      let day = activityByDay.get(date);
      if (!day) {
        day = { date, entries: 0, users: new Set() };
        activityByDay.set(date, day);
      }
      day.entries += 1;
      if (entry?.username) day.users.add(entry.username);
      const ts = Date.parse(entry?.at);
      if (Number.isFinite(ts)) {
        let times = activityTimesByDay.get(date);
        if (!times) {
          times = [];
          activityTimesByDay.set(date, times);
        }
        times.push([ts, entry?.username || "anónimo"]);
      }
    }
    const activityDays = [...activityByDay.values()].map((day) => ({
      date: day.date,
      entries: day.entries,
      uniqueUsers: day.users.size,
    }));
    const avgActivityEntriesPerDay = activityDays.length
      ? Math.round(activityDays.reduce((sum, day) => sum + day.entries, 0) / activityDays.length)
      : 0;
    const concurrentDays = [...activityTimesByDay.entries()].map(([date, items]) => {
      items.sort((a, b) => a[0] - b[0]);
      const counts = new Map();
      let left = 0;
      let best = 0;
      for (let right = 0; right < items.length; right++) {
        const [at, user] = items[right];
        counts.set(user, (counts.get(user) || 0) + 1);
        while (items[left][0] < at - 30 * 60 * 1000) {
          const [, oldUser] = items[left++];
          const next = (counts.get(oldUser) || 0) - 1;
          if (next > 0) counts.set(oldUser, next);
          else counts.delete(oldUser);
        }
        if (counts.size > best) best = counts.size;
      }
      const day = activityDays.find((item) => item.date === date);
      return {
        date,
        maxUsersIn30Min: best,
        uniqueUsers: day?.uniqueUsers || 0,
        entries: day?.entries || 0,
      };
    });

    const audit = Array.isArray(auditRaw?.events) ? auditRaw.events : [];
    const loginByDay = new Map();
    let totalLogins = 0;
    for (const event of audit) {
      if (event?.action !== "login.success") continue;
      const date = dayOf(event?.at);
      if (!date) continue;
      totalLogins += 1;
      let day = loginByDay.get(date);
      if (!day) {
        day = { date, logins: 0, users: new Set() };
        loginByDay.set(date, day);
      }
      day.logins += 1;
      if (event?.actor) day.users.add(event.actor);
    }
    const loginDays = [...loginByDay.values()].map((day) => ({
      date: day.date,
      logins: day.logins,
      uniqueUsers: day.users.size,
    }));

    const data = {
      available: true,
      generatedAt: new Date().toISOString(),
      users: {
        total: userList.length,
        blocked: userList.filter((user) => user?.blocked).length,
        roles,
        onlineNow: onlineNames.length,
        onlineNames: onlineNames.slice(0, 10),
        activeSessions: activeSessions.length,
        activeUsageUsersLast7Days: activeUsageUsers(7),
        activeUsageUsersLast30Days: activeUsageUsers(30),
      },
      traffic: {
        usageSince: usageRaw?.since || null,
        usageDays: dailyActions.length,
        totalPanelActions: totalActions,
        avgPanelActionsPerDay,
        avgPanelActionsLast7Days,
        peakPanelActionDays: topN(dailyActions, (day) => day.actions),
        activityEntries: activity.length,
        activityDays: activityDays.length,
        avgActivityEntriesPerDay,
        peakActivityDaysByEntries: topN(activityDays, (day) => day.entries),
        loginsRecorded: totalLogins,
        loginDays: loginDays.length,
        peakLoginDaysByUniqueUsers: topN(loginDays, (day) => day.uniqueUsers * 100000 + day.logins),
        peakConcurrentApproxDays: topN(concurrentDays, (day) => day.maxUsersIn30Min * 100000 + day.uniqueUsers),
        note: "No hay histórico de peticiones HTTP por día ni de concurrencia simultánea exacta. 'Tráfico medio' se calcula con acciones del panel (usage.json) y entradas de actividad (activity.json). Los picos de personas se aproximan con usuarios únicos por día y con el máximo de usuarios distintos en una ventana de 30 minutos según activity.json (no es concurrencia exacta).",
      },
      peakDaysByUniqueUsers: topN(activityDays, (day) => day.uniqueUsers * 100000 + day.entries),
      peakDaysByApproxConcurrentUsers: topN(concurrentDays, (day) => day.maxUsersIn30Min * 100000 + day.uniqueUsers),
      peakDaysByLoginUsers: topN(loginDays, (day) => day.uniqueUsers * 100000 + day.logins),
    };
    appCache = { at: now, data };
    appFailureAt = 0;
    return data;
  } catch (error) {
    appFailureAt = now;
    if (appCache.data) return { ...appCache.data, stale: true };
    return { available: false, error: String(error?.message || error).slice(0, 200) };
  }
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
  const [users, app, localText, remoteText, piServices, serverServices, piTop, serverTop] = await Promise.all([
    getOnlineUsers(),
    getAppSummary().catch(() => ({ available: false })),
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
    app,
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
