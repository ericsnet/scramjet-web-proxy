#!/bin/bash
# Estado del proxy web. Define PROXY_URL para comprobar el acceso público:
#   PROXY_URL="https://proxy.example.com" ./status.sh
cd "$(dirname "$0")" || exit 1

URL="${PROXY_URL:-}"
if [ -z "$URL" ] && [ -f data/public-url.txt ]; then
	URL="$(head -n1 data/public-url.txt)"
fi
APP_PORT="${PORT:-}"
if [ -z "$APP_PORT" ] && [ -f data/app-port.txt ]; then
	APP_PORT="$(head -n1 data/app-port.txt)"
fi
APP_PORT="${APP_PORT:-3030}"

has_systemd() {
	[ "$(cat /proc/1/comm 2>/dev/null)" = "systemd" ] && systemctl show-environment >/dev/null 2>&1
}

echo "=== App (Node) ==="
if has_systemd && systemctl is-active --quiet webproxy 2>/dev/null; then
	echo "webproxy: activo (systemd)"
elif [ -f data/app.pid ] && kill -0 "$(cat data/app.pid 2>/dev/null)" 2>/dev/null; then
	echo "webproxy: activo (nohup, PID $(cat data/app.pid))"
else
	echo "webproxy: PARADO"
fi
printf 'healthz local: '
curl -s -m 5 -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:${APP_PORT}/healthz" || echo "sin respuesta"

echo
echo "=== Apache / reverse proxy ==="
if has_systemd && systemctl is-active --quiet apache2 2>/dev/null; then
	echo "apache2: activo"
elif command -v apache2ctl >/dev/null 2>&1 && apache2ctl -t >/dev/null 2>&1; then
	echo "apache2: configurado (sin systemd)"
else
	echo "apache2: no activo o no instalado"
fi

echo
echo "=== Acceso público ==="
if [ -n "$URL" ]; then
	printf 'login (esperado 200): '
	curl -s -m 10 -o /dev/null -w '%{http_code}\n' "$URL/login" || echo "sin respuesta"
	printf 'raíz sin sesión (esperado 303): '
	curl -s -m 10 -o /dev/null -w '%{http_code}\n' "$URL/" || echo "sin respuesta"
else
	echo "PROXY_URL no definido; se omite la comprobación pública."
fi

echo
echo "=== Usuarios ==="
node -e '
const users = require("./data/users.json").users;
for (const [name, u] of Object.entries(users)) {
	const states = [];
	if (u.blocked) states.push("bloqueado");
	else if (u.blockedUntil) states.push(`bloqueado hasta ${u.blockedUntil.slice(0, 16).replace("T", " ")}`);
	if (u.mustChangePassword) states.push("cambio obligatorio");
	const role = u.role === "creator" ? "creador" : u.role === "admin" ? "administrador" : u.role === "moderator" ? "moderador" : "usuario";
	console.log(` - ${name}: ${role}${states.length ? ` (${states.join(", ")})` : ""}`);
}
' 2>/dev/null || echo "No se pudo leer data/users.json"
printf 'registros de actividad: '
node -e 'console.log((require("./data/activity.json").entries || []).length)' 2>/dev/null || echo "0"
printf 'eventos de auditoría: '
node -e 'console.log((require("./data/audit.json").events || []).length)' 2>/dev/null || echo "0"
printf 'copias guardadas: '
node -e 'const fs=require("fs");console.log(fs.existsSync("./backups")?fs.readdirSync("./backups").filter(f=>f.endsWith(".json")).length:0)' 2>/dev/null || echo "0"
printf 'sesiones guardadas: '
node -e 'console.log((require("./data/sessions.json").sessions || []).length)' 2>/dev/null || echo "0"

echo
echo "=== Ajustes ==="
node -e '
const s = require("./data/settings.json");
const days = s.sessionHours % 24 === 0 ? ` (${s.sessionHours / 24} días)` : "";
console.log(` - mantenimiento: ${s.maintenanceMode ? "SÍ" : "no"}`);
console.log(` - cuarentena: ${s.quarantineMode ? "SÍ" : "no"}`);
console.log(` - sesión: ${s.sessionHours} h${days}, máximo ${s.maxSessionsPerUser} por usuario (admins exentos)`);
console.log(` - actividad: ${s.activityEnabled ? "activada" : "desactivada"} (${s.activityPerUser}/usuario)`);
console.log(` - buscador: ${s.defaultSearchEngine}`);
console.log(` - sitios prohibidos: ${(s.blockedSites || []).length}`);
console.log(` - categorías: ${(s.categories || []).join(", ") || "ninguna"}`);
console.log(` - idioma: ${s.language || "es"}`);
' 2>/dev/null || echo "No se pudo leer data/settings.json"

if command -v tailscale >/dev/null 2>&1; then
	echo
	echo "=== Tailscale Funnel ==="
	tailscale funnel status 2>&1 | sed -n '1,20p'
fi

echo
if has_systemd && systemctl is-active --quiet webproxy 2>/dev/null; then
	echo "Logs: sudo journalctl -u webproxy -f"
else
	echo "Logs: tail -f data/app.log"
fi
