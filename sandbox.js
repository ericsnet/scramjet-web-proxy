import { isAdminRole, isReportsRole, isStaffRole, hasRole, ROLE_LABELS } from "./roles.js";

const states = new Map();
const MAX_STATES = 500;
const MAX_BODY = 64 * 1024;

function esc(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function roleName(role) {
	return ROLE_LABELS[String(role || "user")] || String(role || "user");
}

function seedState(username) {
	return {
		username,
		flash: "",
		messages: [
			{
				id: "m1",
				channel: "general",
				from: "Alumno Demo",
				text: "Hola, este es un mensaje ficticio del entorno de prueba.",
				at: "09:10",
			},
			{
				id: "m2",
				channel: "general",
				from: "Profesora Demo",
				text: "Recuerda: nada de lo que ocurre aquí afecta a la aplicación real.",
				at: "09:12",
			},
			{
				id: "m3",
				channel: "soporte",
				from: "Soporte Demo",
				text: "¿En qué puedo ayudarte? Respuesta completamente ficticia.",
				at: "09:15",
			},
		],
		users: [
			{
				username: "alumno.demo",
				role: "user",
				roles: ["user"],
				group: "1rA",
				blocked: false,
				note: "Alumno ficticio",
			},
			{
				username: "alumno2.demo",
				role: "user",
				roles: ["user"],
				group: "1rA",
				blocked: false,
				note: "Alumno ficticio",
			},
			{
				username: "mod.demo",
				role: "moderator",
				roles: ["moderator"],
				group: "Profesores",
				blocked: false,
				note: "Moderación ficticia",
			},
			{
				username: "admin.demo",
				role: "admin",
				roles: ["admin"],
				group: "Equipo",
				blocked: false,
				note: "Administración ficticia",
			},
		],
		activity: [
			{ at: "Hoy 09:05", kind: "web", target: "biblioteca.demo", detail: "Búsqueda ficticia" },
			{ at: "Hoy 09:08", kind: "game", target: "Juego de prueba", detail: "Partida de ejemplo" },
			{ at: "Ayer 17:20", kind: "web", target: "aula.example", detail: "Página ficticia" },
		],
		alerts: [
			{
				id: "a1",
				kind: "alerta de ejemplo",
				user: "alumno.demo",
				ip: "192.0.2.10 (ficticia)",
				reasons: ["Ráfaga de ejemplo"],
				score: 12,
				status: "abierta",
				jev: "Normal (simulado)",
			},
			{
				id: "a2",
				kind: "bot de ejemplo",
				user: "robot.demo",
				ip: "192.0.2.20 (ficticia)",
				reasons: ["Intervalos automatizados de ejemplo"],
				score: 8,
				status: "abierta",
				jev: "Dudoso (simulado)",
			},
		],
		settings: {
			chatEnabled: true,
			gamesEnabled: true,
			maintenanceMode: false,
			quarantineMode: false,
			activityEnabled: true,
		},
		vault: [
			{
				name: "Cuenta de ejemplo",
				user: "demo@example.test",
				note: "Datos ficticios; no hay ningún secreto real",
			},
		],
		bookmarks: [
			{ name: "Aula Demo", url: "https://aula.example/", note: "Ficticio" },
		],
		agenda: [
			{ title: "Tarea de ejemplo", date: "Mañana", subject: "Demostración", type: "Tarea" },
		],
		localify: [
			{ title: "Canción de prueba", artist: "Artista Ficticio", duration: "2:30" },
		],
		games: [
			{ name: "Juego Demo 1", best: "1.000 pts (ficticio)" },
			{ name: "Juego Demo 2", best: "Sin marca real" },
		],
		audit: [
			{ at: "Hoy 09:00", actor: "sistema.demo", action: "inicio de ejemplo", detail: "Registro ficticio" },
			{ at: "Hoy 09:04", actor: "admin.demo", action: "ajuste de ejemplo", detail: "Sin efecto real" },
		],
	};
}

function getState(username) {
	const key = String(username || "prueba").toLowerCase();
	let state = states.get(key);
	if (!state) {
		if (states.size >= MAX_STATES) states.delete(states.keys().next().value);
		state = seedState(username);
		states.set(key, state);
	}
	return state;
}

function readBody(req) {
	return new Promise((resolve) => {
		if (req.readableEnded) return resolve("");
		const chunks = [];
		let size = 0;
		let finished = false;
		const done = (value) => {
			if (finished) return;
			finished = true;
			resolve(value);
		};
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY) {
				chunks.length = 0;
				req.resume();
				done("");
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
		req.on("error", () => done(""));
		req.on("aborted", () => done(""));
	});
}

function parseBody(req, raw) {
	const type = String(req.headers["content-type"] || "").toLowerCase();
	if (type.includes("application/json")) {
		try {
			const parsed = JSON.parse(raw || "{}");
			return parsed && typeof parsed === "object" ? parsed : {};
		} catch {
			return {};
		}
	}
	const params = new URLSearchParams(raw || "");
	return Object.fromEntries(params.entries());
}

function safeReturn(value) {
	const raw = String(value || "/").trim();
	if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
	return raw.replace(/[\u0000-\u001f]/g, "").slice(0, 300) || "/";
}

function sameOrigin(req) {
	const site = req.headers["sec-fetch-site"];
	if (site && site !== "same-origin" && site !== "none") return false;
	const origin = req.headers.origin;
	if (!origin) return true;
	try {
		return new URL(origin).host === req.headers.host;
	} catch {
		return false;
	}
}

function roleBadges(user) {
	const roles =
		Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role || "user"];
	return roles.map((role) => `<span class="sb-badge role-${esc(role)}">${esc(roleName(role))}</span>`).join(" ");
}

const CSS = `
:root{color-scheme:dark;--bg:#161513;--bg2:#12110f;--surface:#1c1a18;--surface2:#262421;--border:rgba(239,233,222,.1);--text:#efe9de;--muted:#aba398;--accent:#8fb6f0;--accent-soft:rgba(143,182,240,.14);--danger:#e88b8b;--danger-soft:rgba(232,139,139,.12);--warn:#d6a35c;--warn-soft:rgba(214,163,92,.12);--ok:#7ac697;--ok-soft:rgba(122,198,151,.12)}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.45}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.sb-layout{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}
.sb-side{border-right:1px solid var(--border);background:var(--bg2);padding:18px 14px;display:flex;flex-direction:column;gap:14px}
.sb-brand{font-weight:700;letter-spacing:.01em;padding:4px 8px}
.sb-brand small{display:block;color:var(--muted);font-weight:500;font-size:11px;margin-top:2px}
.sb-user{border:1px solid var(--border);border-radius:12px;padding:10px;background:var(--surface)}
.sb-user strong{display:block;font-size:14px;overflow-wrap:anywhere}
.sb-user small{display:block;color:var(--muted);font-size:12px;margin-top:2px}
.sb-nav{display:flex;flex-direction:column;gap:2px}
.sb-nav a{display:block;padding:8px 10px;border-radius:8px;color:var(--muted);font-size:13.5px}
.sb-nav a:hover{background:var(--surface2);color:var(--text);text-decoration:none}
.sb-nav a.active{background:var(--accent-soft);color:var(--accent);font-weight:600}
.sb-nav .grp{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.08em;padding:10px 10px 4px}
.sb-main{padding:22px;min-width:0}
.sb-wrap{max-width:1120px;margin:0 auto}
.sb-banner{display:flex;gap:10px;align-items:flex-start;border:1px solid rgba(214,163,92,.35);background:var(--warn-soft);color:#f1d6ad;border-radius:12px;padding:11px 14px;margin-bottom:16px;font-size:13px}
.sb-banner strong{white-space:nowrap;color:#f4dcc0}
.sb-top{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
.sb-top h1{margin:0;font-size:26px}
.sb-card{border:1px solid var(--border);border-radius:14px;background:var(--surface);padding:18px;margin-bottom:16px}
.sb-card h2{margin:0 0 8px;font-size:18px}
.sb-card h3{margin:14px 0 6px;font-size:15px}
.sb-muted{color:var(--muted);font-size:13.5px}
.sb-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:16px}
.sb-stat{border:1px solid var(--border);border-radius:12px;background:var(--surface);padding:14px}
.sb-stat b{display:block;font-size:24px;margin-top:2px}
.sb-stat span{color:var(--muted);font-size:12px}
.sb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.sb-badge{display:inline-block;border:1px solid var(--border);border-radius:999px;background:var(--surface2);padding:2px 8px;font-size:11.5px;color:var(--muted);white-space:nowrap}
.sb-badge.test{border-color:rgba(214,163,92,.45);background:var(--warn-soft);color:#f1d6ad}
.sb-badge.ok{border-color:rgba(122,198,151,.4);background:var(--ok-soft);color:#a8e2bc}
.sb-badge.bad{border-color:rgba(232,139,139,.4);background:var(--danger-soft);color:#f1b4b4}
.sb-badge.role-admin,.sb-badge.role-creator{border-color:rgba(143,182,240,.4);background:var(--accent-soft);color:var(--accent)}
.sb-badge.role-moderator{border-color:rgba(122,198,151,.35);background:var(--ok-soft);color:#a8e2bc}
.sb-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
.sb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--border);border-radius:8px;background:var(--surface2);color:var(--text);padding:7px 11px;font:inherit;font-size:13px;cursor:pointer}
.sb-btn:hover{border-color:rgba(239,233,222,.24);text-decoration:none}
.sb-btn.primary{border-color:rgba(143,182,240,.5);background:var(--accent);color:#12110f;font-weight:600}
.sb-btn.danger{border-color:rgba(232,139,139,.4);background:var(--danger-soft);color:var(--danger)}
.sb-input,.sb-select,.sb-text{width:100%;border:1px solid var(--border);border-radius:8px;background:var(--bg2);color:var(--text);padding:9px 10px;font:inherit;font-size:13.5px}
.sb-form{display:grid;gap:10px;margin-top:10px}
.sb-form-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}
.sb-label{display:grid;gap:4px;font-size:12.5px;color:var(--muted)}
.sb-check{display:flex;gap:8px;align-items:center;font-size:13.5px}
.sb-table-wrap{overflow:auto;margin-top:10px}
table.sb-table{width:100%;border-collapse:collapse;font-size:13px}
.sb-table th,.sb-table td{border-bottom:1px solid var(--border);padding:9px 8px;text-align:left;vertical-align:top}
.sb-table th{color:var(--muted);font-weight:600;font-size:12px}
.sb-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;overflow-wrap:anywhere}
.sb-flash{border:1px solid rgba(122,198,151,.35);background:var(--ok-soft);color:#c4ecd2;border-radius:10px;padding:10px 12px;margin-bottom:14px;font-size:13px}
.sb-warn{border:1px solid rgba(214,163,92,.35);background:var(--warn-soft);color:#f1d6ad;border-radius:10px;padding:10px 12px;margin:10px 0;font-size:13px}
.sb-msg{border:1px solid var(--border);border-radius:10px;background:var(--bg2);padding:10px 12px;margin-top:8px}
.sb-msg strong{font-size:13px}.sb-msg small{color:var(--muted);font-size:11.5px;margin-left:6px}.sb-msg p{margin:4px 0 0;font-size:13.5px;white-space:pre-wrap;overflow-wrap:anywhere}
.sb-list{margin:8px 0 0;padding-left:18px;color:var(--muted);font-size:13.5px}.sb-list li{margin:4px 0}
.sb-footer{color:var(--muted);font-size:12px;margin-top:20px;text-align:center}
@media (max-width:820px){.sb-layout{grid-template-columns:1fr}.sb-side{border-right:0;border-bottom:1px solid var(--border)}.sb-nav{flex-direction:row;flex-wrap:wrap}.sb-nav .grp{display:none}.sb-main{padding:14px}}
`;

function navLink(path, current, href, label) {
	const active =
		href === "/"
			? current === "/"
			: current === href || (href !== "/admin" && current.startsWith(`${href}/`));
	return `<a href="${href}"${active ? ' class="active"' : ""}>${esc(label)}</a>`;
}

function renderLayout({ user, path, title, content, flash = "" }) {
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	const staff = isStaffRole(roles);
	const reports = isReportsRole(roles);
	const nav = [
		`<div class="grp">General</div>`,
		navLink("/", path, "/", "Inicio"),
		navLink("/chat", path, "/chat", "Chat"),
		navLink("/games", path, "/games", "Juegos"),
		navLink("/agenda", path, "/agenda", "Agenda"),
		navLink("/history", path, "/history", "Historial"),
		navLink("/bookmarks", path, "/bookmarks", "Favoritos"),
		navLink("/localify", path, "/localify", "Localify"),
		navLink("/account", path, "/account", "Mi cuenta"),
	];
	if (staff) {
		nav.push(
			`<div class="grp">Administración</div>`,
			navLink("/admin", path, "/admin", "Resumen"),
			navLink("/admin/users", path, "/admin/users", "Usuarios"),
			navLink("/admin/security", path, "/admin/security", "Seguridad"),
			navLink("/admin/security/review", path, "/admin/security/review", "Repaso diario"),
			navLink("/admin/activity", path, "/admin/activity", "Actividad"),
			navLink("/admin/audit", path, "/admin/audit", "Auditoría"),
			navLink("/admin/sessions", path, "/admin/sessions", "Sesiones"),
			navLink("/admin/traffic", path, "/admin/traffic", "Tráfico"),
			navLink("/admin/settings", path, "/admin/settings", "Ajustes"),
			navLink("/admin/system", path, "/admin/system", "Sistema"),
		);
	}
	if (reports || hasRole(roles, "designer") || hasRole(roles, "pentester") || hasRole(roles, "qa")) {
		nav.push(
			`<div class="grp">Herramientas</div>`,
			navLink("/reports", path, "/reports", "Informes"),
			hasRole(roles, "designer") ? navLink("/design", path, "/design", "Diseño") : "",
			hasRole(roles, "pentester") ? navLink("/pentest", path, "/pentest", "Pentest") : "",
			hasRole(roles, "qa") ? navLink("/qa", path, "/qa", "QA") : "",
		);
	}
	return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} · Sandbox</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='4' fill='%238fb6f0'/%3E%3C/svg%3E">
<style>${CSS}</style>
</head>
<body>
<div class="sb-layout">
  <aside class="sb-side">
    <div class="sb-brand">Inici · Sandbox<small>Entorno de prueba aislado</small></div>
    <div class="sb-user">
      <strong>${esc(user.username)}</strong>
      <small>${esc(roleName(user.role))}${user.group ? ` · ${esc(user.group)}` : ""}</small>
      <div class="sb-actions"><span class="sb-badge test">Cuenta de prueba</span>${roleBadges({ role: user.role, roles })}</div>
    </div>
    <nav class="sb-nav">${nav.filter(Boolean).join("")}</nav>
    <form method="post" action="/logout"><button class="sb-btn" type="submit">Cerrar sesión</button></form>
    <div class="sb-muted" style="font-size:11.5px;padding:0 4px">Datos 100 % ficticios. Sin acceso a la app real.</div>
  </aside>
  <main class="sb-main">
    <div class="sb-wrap">
      <div class="sb-banner"><strong>Modo prueba aislado</strong><span>Todo lo que ves y haces aquí es ficticio. Ninguna acción puede leer ni modificar usuarios, chat, archivos, ajustes, seguridad ni ningún dato real de la aplicación.</span></div>
      <div class="sb-top"><h1>${esc(title)}</h1><span class="sb-badge test">Sesión sandbox</span></div>
      ${flash ? `<div class="sb-flash">${esc(flash)}</div>` : ""}
      ${content}
      <div class="sb-footer">Inici · Entorno de prueba · Aislamiento de datos activo</div>
    </div>
  </main>
</div>
</body>
</html>`;
}

function renderRestricted(section) {
	return `<div class="sb-card"><h2>Acceso restringido en modo prueba</h2><p class="sb-muted">Tu rol de prueba no tiene permiso para <strong>${esc(section)}</strong>. Recuerda que esto es una simulación: aunque intentes acceder por API o cambiando la URL, las rutas reales están bloqueadas por completo.</p><div class="sb-actions"><a class="sb-btn" href="/">Volver al inicio</a></div></div>`;
}

function renderHome(user, state) {
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	return `
<div class="sb-card">
  <h2>Hola, ${esc(user.username)}</h2>
  <p class="sb-muted">Estás dentro de una copia ficticia del entorno. Puedes probar la interfaz, los roles y los formularios, pero no existe conexión con datos ni servicios reales.</p>
  <div class="sb-actions"><a class="sb-btn primary" href="/chat">Abrir chat ficticio</a><a class="sb-btn" href="/admin/users">Ver usuarios ficticios</a>${isStaffRole(roles) ? '<a class="sb-btn" href="/admin">Panel de administración ficticio</a>' : ""}</div>
</div>
<div class="sb-stats">
  <div class="sb-stat"><span>Usuarios ficticios</span><b>${esc(state.users.length + 1)}</b></div>
  <div class="sb-stat"><span>Mensajes ficticios</span><b>${esc(state.messages.length)}</b></div>
  <div class="sb-stat"><span>Alertas ficticias</span><b>${esc(state.alerts.filter((a) => a.status === "abierta").length)}</b></div>
  <div class="sb-stat"><span>Actividad ficticia</span><b>${esc(state.activity.length)}</b></div>
</div>
<div class="sb-card">
  <h2>Qué está aislado</h2>
  <ul class="sb-list">
    <li>No hay acceso a usuarios, sesiones, contraseñas, actividad, auditoría, chat ni alertas reales.</li>
    <li>No hay acceso a archivos, NAS, Localify, copias de seguridad, registros, sistema ni red del servidor.</li>
    <li>No se abre el proxy real, ni Wisp, ni servidores de Minecraft; aquí no existen conexiones externas.</li>
    <li>Aunque tu cuenta tenga rol de administrador o moderador, cualquier petición a rutas reales se queda en este sandbox.</li>
    <li>Las acciones de los formularios son simuladas en memoria y desaparecen al recargar o reiniciar.</li>
  </ul>
</div>
<div class="sb-card">
  <h2>Actividad ficticia reciente</h2>
  ${state.activity
		.slice(0, 5)
		.map(
			(item) =>
				`<div class="sb-msg"><strong>${esc(item.target)}</strong><small>${esc(item.at)}</small><p>${esc(item.detail)}</p></div>`,
		)
		.join("")}
</div>`;
}

function renderChat(user, state) {
	const general = state.messages.filter((m) => m.channel === "general");
	const support = state.messages.filter((m) => m.channel === "soporte");
	const messageHtml = (list) =>
		list
			.map(
				(message) =>
					`<div class="sb-msg"><strong>${esc(message.from)}</strong><small>${esc(message.at)}</small><p>${esc(message.text)}</p></div>`,
			)
			.join("") || '<p class="sb-muted">Sin mensajes ficticios en este canal.</p>';
	return `
<div class="sb-card">
  <h2>Chat ficticio</h2>
  <p class="sb-muted">Los mensajes se guardan solo en la memoria de tu sandbox. No se envían a usuarios reales ni se escriben en el chat de la aplicación.</p>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="send_message">
    <input type="hidden" name="return" value="/chat">
    <div class="sb-form-row">
      <label class="sb-label">Canal
        <select class="sb-select" name="channel">
          <option value="general">General (ficticio)</option>
          <option value="soporte">Soporte (ficticio)</option>
        </select>
      </label>
      <label class="sb-label">Mensaje
        <input class="sb-input" name="text" maxlength="300" placeholder="Escribe un mensaje ficticio…" required>
      </label>
    </div>
    <div><button class="sb-btn primary" type="submit">Enviar mensaje ficticio</button></div>
  </form>
</div>
<div class="sb-grid">
  <div class="sb-card"><h2>General</h2>${messageHtml(general)}</div>
  <div class="sb-card"><h2>Soporte</h2>${messageHtml(support)}</div>
</div>`;
}

function renderGames(state) {
	return `
<div class="sb-card">
  <h2>Juegos ficticios</h2>
  <p class="sb-muted">No se ejecuta ningún juego real ni se consultan marcas reales. Las puntuaciones son inventadas solo para este sandbox.</p>
  <div class="sb-grid">
    ${state.games
			.map(
				(game) =>
					`<div class="sb-card" style="margin:0"><h3 style="margin-top:0">${esc(game.name)}</h3><p class="sb-muted">Mejor marca ficticia: ${esc(game.best)}</p></div>`,
			)
			.join("")}
  </div>
  <form class="sb-actions" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="demo_game">
    <input type="hidden" name="return" value="/games">
    <button class="sb-btn primary" type="submit">Simular una partida</button>
  </form>
</div>`;
}

function renderAgenda(state) {
	return `
<div class="sb-card">
  <h2>Agenda ficticia</h2>
  <p class="sb-muted">Eventos de ejemplo sin relación con la agenda real.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Título</th><th>Fecha</th><th>Asignatura</th><th>Tipo</th></tr></thead><tbody>
    ${state.agenda
			.map(
				(event) =>
					`<tr><td>${esc(event.title)}</td><td>${esc(event.date)}</td><td>${esc(event.subject)}</td><td>${esc(event.type)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="add_agenda">
    <input type="hidden" name="return" value="/agenda">
    <div class="sb-form-row">
      <label class="sb-label">Título <input class="sb-input" name="title" maxlength="80" placeholder="Tarea de prueba" required></label>
      <label class="sb-label">Fecha <input class="sb-input" name="date" maxlength="40" placeholder="Mañana" required></label>
    </div>
    <div><button class="sb-btn primary" type="submit">Añadir evento ficticio</button></div>
  </form>
</div>`;
}

function renderHistory(state) {
	return `
<div class="sb-card">
  <h2>Historial ficticio</h2>
  <p class="sb-muted">Solo hay entradas de demostración; no se consulta el historial real de ninguna cuenta.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Hora</th><th>Tipo</th><th>Destino</th><th>Detalle</th></tr></thead><tbody>
    ${state.activity
			.map(
				(item) =>
					`<tr><td class="sb-mono">${esc(item.at)}</td><td>${esc(item.kind)}</td><td>${esc(item.target)}</td><td>${esc(item.detail)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function renderBookmarks(state) {
	return `
<div class="sb-card">
  <h2>Favoritos ficticios</h2>
  <p class="sb-muted">Marcadores de ejemplo; no se guardan en la app real.</p>
  <div class="sb-grid">
    ${state.bookmarks
			.map(
				(item) =>
					`<div class="sb-card" style="margin:0"><h3 style="margin-top:0">${esc(item.name)}</h3><p class="sb-mono">${esc(item.url)}</p><p class="sb-muted">${esc(item.note)}</p></div>`,
			)
			.join("")}
  </div>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="add_bookmark">
    <input type="hidden" name="return" value="/bookmarks">
    <div class="sb-form-row">
      <label class="sb-label">Nombre <input class="sb-input" name="name" maxlength="60" placeholder="Favorito de prueba" required></label>
      <label class="sb-label">URL ficticia <input class="sb-input" name="url" maxlength="120" placeholder="https://ejemplo.example/" required></label>
    </div>
    <div><button class="sb-btn primary" type="submit">Añadir favorito ficticio</button></div>
  </form>
</div>`;
}

function renderLocalify(state) {
	return `
<div class="sb-card">
  <h2>Localify ficticio</h2>
  <p class="sb-muted">Lista simulada. No se accede a música, archivos, carátulas, letras ni streams reales del NAS.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Título</th><th>Artista</th><th>Duración</th></tr></thead><tbody>
    ${state.localify
			.map(
				(track) =>
					`<tr><td>${esc(track.title)}</td><td>${esc(track.artist)}</td><td>${esc(track.duration)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function renderAccount(user, state, roles) {
	return `
<div class="sb-card">
  <h2>Mi cuenta de prueba</h2>
  <div class="sb-stats" style="margin-top:12px">
    <div class="sb-stat"><span>Usuario</span><b style="font-size:17px">${esc(user.username)}</b></div>
    <div class="sb-stat"><span>Rol</span><b style="font-size:17px">${esc(roleName(user.role))}</b></div>
    <div class="sb-stat"><span>Grupo</span><b style="font-size:17px">${esc(user.group || "Grupo Demo")}</b></div>
    <div class="sb-stat"><span>Tipo</span><b style="font-size:17px">Sandbox</b></div>
  </div>
  <p class="sb-muted">Roles asignados: ${roleBadges({ role: user.role, roles })}</p>
  <p class="sb-muted">Esta cuenta está marcada como usuario de prueba. Cualquier cambio de contraseña, MFA, sesiones o preferencias se simula aquí y no altera la cuenta real.</p>
</div>
<div class="sb-card">
  <h2>Simular cambio de contraseña</h2>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="fake_password">
    <input type="hidden" name="return" value="/account">
    <div class="sb-form-row">
      <label class="sb-label">Contraseña actual <input class="sb-input" type="password" name="current" placeholder="No se envía a ningún sitio"></label>
      <label class="sb-label">Contraseña nueva <input class="sb-input" type="password" name="next" placeholder="Simulada"></label>
    </div>
    <div><button class="sb-btn primary" type="submit">Simular cambio</button></div>
  </form>
</div>`;
}

function renderAdminHome(user, state) {
	const openAlerts = state.alerts.filter((alert) => alert.status === "abierta").length;
	return `
<div class="sb-stats">
  <div class="sb-stat"><span>Usuarios ficticios</span><b>${esc(state.users.length + 1)}</b></div>
  <div class="sb-stat"><span>Mensajes ficticios</span><b>${esc(state.messages.length)}</b></div>
  <div class="sb-stat"><span>Alertas ficticias</span><b>${esc(openAlerts)}</b></div>
  <div class="sb-stat"><span>Acciones de auditoría ficticias</span><b>${esc(state.audit.length)}</b></div>
</div>
<div class="sb-card">
  <h2>Panel de administración ficticio</h2>
  <p class="sb-muted">Puedes probar la interfaz y los roles, pero todos los datos y botones trabajan sobre este sandbox en memoria. Nada de esto toca la app real.</p>
  <div class="sb-actions">
    <a class="sb-btn" href="/admin/users">Usuarios ficticios</a>
    <a class="sb-btn" href="/admin/security">Seguridad ficticia</a>
    <a class="sb-btn" href="/admin/security/review">Repaso diario ficticio</a>
    <a class="sb-btn" href="/admin/settings">Ajustes ficticios</a>
    <a class="sb-btn" href="/admin/system">Sistema ficticio</a>
  </div>
</div>
<div class="sb-card">
  <h2>Últimos movimientos ficticios</h2>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Hora</th><th>Actor</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>
    ${state.audit
			.slice(-8)
			.reverse()
			.map(
				(item) =>
					`<tr><td class="sb-mono">${esc(item.at)}</td><td>${esc(item.actor)}</td><td>${esc(item.action)}</td><td>${esc(item.detail)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function renderAdminUsers(user, state) {
	const manageable = isAdminRole(user.roles);
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	const rows = [
		`<tr><td><strong>${esc(user.username)}</strong> <span class="sb-badge test">tú · prueba</span></td><td>${esc(roleName(user.role))}</td><td>${esc(user.group || "Grupo Demo")}</td><td><span class="sb-badge ok">activa (ficticia)</span></td><td class="sb-muted">Cuenta de prueba actual</td></tr>`,
		...state.users.map((entry) => {
			const entryRoles = Array.isArray(entry.roles) && entry.roles.length ? entry.roles : [entry.role];
			const actions = manageable
				? `<form method="post" action="/sandbox/action" style="display:inline"><input type="hidden" name="action" value="toggle_block"><input type="hidden" name="return" value="/admin/users"><input type="hidden" name="target" value="${esc(entry.username)}"><button class="sb-btn" type="submit">${entry.blocked ? "Desbloquear" : "Bloquear"}</button></form>
				   <form method="post" action="/sandbox/action" style="display:inline"><input type="hidden" name="action" value="delete_user"><input type="hidden" name="return" value="/admin/users"><input type="hidden" name="target" value="${esc(entry.username)}"><button class="sb-btn danger" type="submit">Eliminar</button></form>`
				: '<span class="sb-muted">Solo lectura</span>';
			return `<tr><td><strong>${esc(entry.username)}</strong> <span class="sb-badge">ficticio</span></td><td>${esc(roleName(entry.role))} <span class="sb-muted">${roleBadges({ role: entry.role, roles: entryRoles })}</span></td><td>${esc(entry.group)}</td><td>${entry.blocked ? '<span class="sb-badge bad">bloqueado (ficticio)</span>' : '<span class="sb-badge ok">activo (ficticio)</span>'}</td><td>${actions}</td></tr>`;
		}),
	].join("");
	const createForm = manageable
		? `<div class="sb-card">
  <h2>Crear usuario ficticio</h2>
  <p class="sb-muted">Se añade solo a esta lista de demostración. No se crea ninguna cuenta real ni se escribe en disco.</p>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="create_user">
    <input type="hidden" name="return" value="/admin/users">
    <div class="sb-form-row">
      <label class="sb-label">Usuario <input class="sb-input" name="username" maxlength="24" placeholder="nuevo.demo" required></label>
      <label class="sb-label">Contraseña simulada <input class="sb-input" type="password" name="password" placeholder="No se guarda"></label>
      <label class="sb-label">Rol
        <select class="sb-select" name="role">
          <option value="user">Usuario</option>
          <option value="moderator">Moderador</option>
          <option value="designer">Diseñador gráfico</option>
          <option value="pentester">Pentester</option>
          <option value="qa">QA / bugs</option>
          <option value="admin">Administrador</option>
        </select>
      </label>
    </div>
    <div><button class="sb-btn primary" type="submit">Crear usuario ficticio</button></div>
  </form>
</div>`
		: "";
	return `
<div class="sb-card">
  <h2>Usuarios ficticios (${state.users.length + 1})</h2>
  <p class="sb-muted">Lista de demostración. Los cambios afectan solo a este sandbox; no existen usuarios reales aquí.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Usuario</th><th>Rol</th><th>Grupo</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${rows}</tbody></table></div>
</div>
${createForm}
<div class="sb-card">
  <p class="sb-muted">Roles de tu cuenta de prueba: ${roleBadges({ role: user.role, roles })}. Aunque tengas permisos elevados, cualquier operación administrativa sobre la app real está bloqueada.</p>
</div>`;
}

function renderAdminSecurity(user, state) {
	return `
<div class="sb-card">
  <h2>Seguridad ficticia</h2>
  <p class="sb-muted">Alertas de ejemplo. No se ha ejecutado Jev sobre datos reales ni se consulta el escáner real.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Alerta</th><th>Usuario ficticio</th><th>IP ficticia</th><th>Motivos de ejemplo</th><th>Estado</th><th>Jev simulado</th><th></th></tr></thead><tbody>
    ${state.alerts
			.map(
				(alert) => `<tr>
  <td><strong>${esc(alert.kind)}</strong></td>
  <td>${esc(alert.user)}</td>
  <td class="sb-mono">${esc(alert.ip)}</td>
  <td>${esc((alert.reasons || []).join(", "))}</td>
  <td>${alert.status === "abierta" ? '<span class="sb-badge bad">abierta</span>' : '<span class="sb-badge">descartada</span>'}</td>
  <td>${esc(alert.jev)}</td>
  <td>${
		alert.status === "abierta"
			? `<form method="post" action="/sandbox/action"><input type="hidden" name="action" value="dismiss_alert"><input type="hidden" name="return" value="/admin/security"><input type="hidden" name="id" value="${esc(alert.id)}"><button class="sb-btn" type="submit">Descartar (simulado)</button></form>`
			: '<span class="sb-muted">—</span>'
	}</td>
</tr>`,
			)
			.join("")}
  </tbody></table></div>
  <div class="sb-actions">
    <form method="post" action="/sandbox/action"><input type="hidden" name="action" value="fake_jev"><input type="hidden" name="return" value="/admin/security"><button class="sb-btn primary" type="submit">Simular evaluación Jev</button></form>
    <a class="sb-btn" href="/admin/security/review">Ver repaso diario ficticio</a>
  </div>
</div>`;
}

function renderAdminReview(user, state) {
	const rows = state.users
		.map((entry, index) => {
			const verdict = index % 3 === 0 ? "Normal" : index % 3 === 1 ? "Dudoso" : "Normal";
			const labels = index % 3 === 0 ? "Juega mucho (ejemplo)" : index % 3 === 1 ? "Ve mucho porno (ejemplo)" : "Sin etiquetas destacadas";
			return `<tr><td><strong>${esc(entry.username)}</strong></td><td><span class="sb-badge ${verdict === "Normal" ? "ok" : ""}">${esc(verdict)}</span></td><td>${esc(labels)}</td><td class="sb-muted">Simulado · sin datos reales</td></tr>`;
		})
		.join("");
	return `
<div class="sb-card">
  <h2>Repaso diario ficticio</h2>
  <p class="sb-muted">Simulación de la tabla de revisión diaria. No se envía nada a Jev ni se lee actividad, chat o auditoría real.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Usuario ficticio</th><th>Evaluación</th><th>Clasificaciones de ejemplo</th><th>Origen</th></tr></thead><tbody>${rows}</tbody></table></div>
  <form class="sb-actions" method="post" action="/sandbox/action"><input type="hidden" name="action" value="fake_jev"><input type="hidden" name="return" value="/admin/security/review"><button class="sb-btn primary" type="submit">Repasar ahora (simulado)</button></form>
</div>`;
}

function renderAdminSettings(user, state) {
	const s = state.settings;
	return `
<div class="sb-card">
  <h2>Ajustes ficticios</h2>
  <p class="sb-muted">Estos interruptores solo cambian el estado de tu sandbox. La configuración real de la aplicación no se modifica.</p>
  <form class="sb-form" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="save_settings">
    <input type="hidden" name="return" value="/admin/settings">
    <label class="sb-check"><input type="checkbox" name="chatEnabled"${s.chatEnabled ? " checked" : ""}> Chat activado (ficticio)</label>
    <label class="sb-check"><input type="checkbox" name="gamesEnabled"${s.gamesEnabled ? " checked" : ""}> Juegos activados (ficticio)</label>
    <label class="sb-check"><input type="checkbox" name="activityEnabled"${s.activityEnabled ? " checked" : ""}> Registro de actividad (ficticio)</label>
    <label class="sb-check"><input type="checkbox" name="maintenanceMode"${s.maintenanceMode ? " checked" : ""}> Mantenimiento (ficticio)</label>
    <label class="sb-check"><input type="checkbox" name="quarantineMode"${s.quarantineMode ? " checked" : ""}> Cuarentena (ficticia)</label>
    <div><button class="sb-btn primary" type="submit">Guardar ajustes ficticios</button></div>
  </form>
</div>`;
}

function renderAdminActivity(state) {
	return `
<div class="sb-card">
  <h2>Actividad ficticia</h2>
  <p class="sb-muted">No se muestra actividad real de ningún usuario.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Hora</th><th>Tipo</th><th>Destino ficticio</th><th>Detalle</th></tr></thead><tbody>
    ${state.activity
			.map(
				(item) =>
					`<tr><td class="sb-mono">${esc(item.at)}</td><td>${esc(item.kind)}</td><td>${esc(item.target)}</td><td>${esc(item.detail)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function renderAdminAudit(state) {
	return `
<div class="sb-card">
  <h2>Auditoría ficticia</h2>
  <p class="sb-muted">Entradas de ejemplo; la auditoría real no es accesible desde cuentas de prueba.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Hora</th><th>Actor</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>
    ${state.audit
			.slice(-20)
			.reverse()
			.map(
				(item) =>
					`<tr><td class="sb-mono">${esc(item.at)}</td><td>${esc(item.actor)}</td><td>${esc(item.action)}</td><td>${esc(item.detail)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function renderAdminSystem() {
	return `
<div class="sb-card">
  <h2>Sistema ficticio</h2>
  <p class="sb-muted">No hay acceso a archivos, NAS, copias de seguridad, logs, servicios, sistema operativo ni red del servidor.</p>
  <ul class="sb-list">
    <li>Servidor ficticio: <span class="sb-mono">demo-sandbox.local</span></li>
    <li>Copia de seguridad ficticia: <span class="sb-mono">demo-backup-ficticio</span></li>
    <li>Archivos reales: bloqueados por completo</li>
    <li>Consola / RCON / servicios del sistema: inexistentes en modo prueba</li>
  </ul>
  <form class="sb-actions" method="post" action="/sandbox/action">
    <input type="hidden" name="action" value="fake_system">
    <input type="hidden" name="return" value="/admin/system">
    <button class="sb-btn primary" type="submit">Simular acción de sistema</button>
  </form>
</div>`;
}

function renderAdminSessions() {
	return `
<div class="sb-card">
  <h2>Sesiones ficticias</h2>
  <p class="sb-muted">No se muestran sesiones reales.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Usuario ficticio</th><th>IP ficticia</th><th>Navegador</th><th>Estado</th></tr></thead><tbody>
    <tr><td>alumno.demo</td><td class="sb-mono">192.0.2.10</td><td>Navegador de ejemplo</td><td><span class="sb-badge ok">ejemplo</span></td></tr>
  </tbody></table></div>
</div>`;
}

function renderAdminTraffic() {
	return `
<div class="sb-card">
  <h2>Tráfico ficticio</h2>
  <p class="sb-muted">Estadísticas inventadas; no hay peticiones, streams ni hosts reales aquí.</p>
  <div class="sb-stats">
    <div class="sb-stat"><span>Peticiones ficticias</span><b>42</b></div>
    <div class="sb-stat"><span>Streams ficticios</span><b>0</b></div>
    <div class="sb-stat"><span>Hosts ficticios</span><b>3</b></div>
    <div class="sb-stat"><span>Bytes ficticios</span><b>12 KB</b></div>
  </div>
</div>`;
}

function renderGenericSection(title, note) {
	return `<div class="sb-card"><h2>${esc(title)}</h2><p class="sb-muted">${esc(note)}</p><p class="sb-warn">Esta sección no está conectada a ningún dato real. Cualquier formulario o API de esta ruta se queda dentro del sandbox.</p><div class="sb-actions"><a class="sb-btn" href="/">Volver al inicio</a></div></div>`;
}

function renderVault(user, state) {
	return `
<div class="sb-card">
  <h2>Bóveda ficticia</h2>
  <p class="sb-muted">Datos inventados; no se accede a ninguna bóveda ni contraseña real.</p>
  <div class="sb-table-wrap"><table class="sb-table"><thead><tr><th>Nombre</th><th>Usuario</th><th>Nota</th></tr></thead><tbody>
    ${state.vault
			.map(
				(entry) =>
					`<tr><td>${esc(entry.name)}</td><td class="sb-mono">${esc(entry.user)}</td><td>${esc(entry.note)}</td></tr>`,
			)
			.join("")}
  </tbody></table></div>
</div>`;
}

function applyAction(user, state, values) {
	const action = String(values.action || "");
	const addAudit = (text) => {
		state.audit.push({
			at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
			actor: user.username,
			action: action || "acción simulada",
			detail: text,
		});
		if (state.audit.length > 200) state.audit.splice(0, state.audit.length - 200);
	};
	const pushMessage = (channel, text) => {
		state.messages.push({
			id: `m${Date.now().toString(36)}`,
			channel,
			from: user.username,
			text,
			at: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
		});
		if (state.messages.length > 200) state.messages.splice(0, state.messages.length - 200);
	};
	switch (action) {
		case "send_message": {
			const channel = values.channel === "soporte" ? "soporte" : "general";
			const text = String(values.text || "").trim().slice(0, 400);
			if (!text) return "Escribe un mensaje ficticio antes de enviarlo.";
			pushMessage(channel, text);
			addAudit(`mensaje ficticio en ${channel}`);
			return "Mensaje ficticio enviado solo a este sandbox.";
		}
		case "create_user": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite crear usuarios ficticios.";
			const name = String(values.username || "").trim().slice(0, 24);
			if (!/^[A-Za-z0-9._-]{2,24}$/.test(name)) {
				return "El usuario ficticio debe tener entre 2 y 24 caracteres válidos.";
			}
			if (
				name.toLowerCase() === user.username.toLowerCase() ||
				state.users.some((entry) => entry.username.toLowerCase() === name.toLowerCase())
			) {
				return "Ese usuario ficticio ya existe.";
			}
			const allowedRoles = new Set(["user", "moderator", "designer", "pentester", "qa", "admin"]);
			const role = allowedRoles.has(String(values.role || "")) ? String(values.role) : "user";
			const roles = role === "user" ? ["user"] : [role];
			state.users.push({
				username: name,
				role,
				roles,
				group: "Grupo Demo",
				blocked: false,
				note: "Creado en modo prueba",
			});
			if (state.users.length > 100) state.users.splice(0, state.users.length - 100);
			addAudit(`usuario ficticio creado: ${name}`);
			return `Usuario ficticio ${name} creado. No se ha creado ninguna cuenta real.`;
		}
		case "toggle_block": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite bloquear usuarios ficticios.";
			const target = state.users.find(
				(entry) =>
					entry.username.toLowerCase() === String(values.target || "").toLowerCase(),
			);
			if (!target) return "Usuario ficticio no encontrado.";
			target.blocked = !target.blocked;
			addAudit(`${target.blocked ? "bloqueo" : "desbloqueo"} ficticio de ${target.username}`);
			return `${target.username} ${target.blocked ? "bloqueado" : "desbloqueado"} solo en la simulación.`;
		}
		case "delete_user": {
			if (!isAdminRole(user.roles)) return "Tu rol de prueba no permite eliminar usuarios ficticios.";
			const before = state.users.length;
			state.users = state.users.filter(
				(entry) =>
					entry.username.toLowerCase() !== String(values.target || "").toLowerCase(),
			);
			if (state.users.length === before) return "Usuario ficticio no encontrado.";
			addAudit(`usuario ficticio eliminado: ${String(values.target || "")}`);
			return "Usuario ficticio eliminado del sandbox. Ninguna cuenta real se ha tocado.";
		}
		case "dismiss_alert": {
			const alert = state.alerts.find((entry) => entry.id === String(values.id || ""));
			if (!alert) return "Alerta ficticia no encontrada.";
			alert.status = "descartada";
			addAudit(`alerta ficticia descartada: ${alert.id}`);
			return "Alerta ficticia descartada. La seguridad real no se ha modificado.";
		}
		case "save_settings": {
			state.settings.chatEnabled = Boolean(values.chatEnabled);
			state.settings.gamesEnabled = Boolean(values.gamesEnabled);
			state.settings.activityEnabled = Boolean(values.activityEnabled);
			state.settings.maintenanceMode = Boolean(values.maintenanceMode);
			state.settings.quarantineMode = Boolean(values.quarantineMode);
			addAudit("ajustes ficticios guardados");
			return "Ajustes ficticios guardados. La configuración real de la app no se ha modificado.";
		}
		case "fake_password":
			addAudit("cambio de contraseña simulado");
			return "Cambio de contraseña simulado. Tu contraseña real no se ha modificado.";
		case "fake_jev":
			addAudit("evaluación Jev simulada");
			return "Evaluación simulada: no se ha enviado ningún dato real a Jev ni se ha ejecutado el repaso real.";
		case "fake_system":
			addAudit("acción de sistema simulada");
			return "Acción de sistema simulada. No se ha ejecutado ningún comando ni se ha accedido al servidor.";
		case "demo_game":
			addAudit("partida ficticia simulada");
			return "Partida ficticia completada. No se ha conectado a ningún juego ni servidor real.";
		case "add_agenda": {
			const title = String(values.title || "").trim().slice(0, 80);
			if (!title) return "Indica un título ficticio.";
			state.agenda.push({
				title,
				date: String(values.date || "Mañana").trim().slice(0, 40) || "Mañana",
				subject: "Demostración",
				type: "Tarea",
			});
			if (state.agenda.length > 100) state.agenda.splice(0, state.agenda.length - 100);
			addAudit(`evento ficticio añadido: ${title}`);
			return "Evento ficticio añadido a la agenda del sandbox.";
		}
		case "add_bookmark": {
			const name = String(values.name || "").trim().slice(0, 60);
			const url = String(values.url || "").trim().slice(0, 120);
			if (!name || !url) return "Indica nombre y URL ficticia.";
			state.bookmarks.push({ name, url, note: "Ficticio" });
			if (state.bookmarks.length > 100) state.bookmarks.splice(0, state.bookmarks.length - 100);
			addAudit(`favorito ficticio añadido: ${name}`);
			return "Favorito ficticio añadido. No se ha guardado en la app real.";
		}
		default:
			addAudit("acción genérica simulada");
			return "Acción simulada en el entorno de prueba. No se ha modificado nada real.";
	}
}

function renderPage(user, state, path) {
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	const admin = isAdminRole(roles);
	const staff = isStaffRole(roles);
	const safePath = String(path || "/");
	if (safePath === "/" || safePath === "/index.html") {
		return { title: "Inicio de prueba", content: renderHome(user, state) };
	}
	if (safePath === "/chat" || safePath.startsWith("/chat/")) {
		return { title: "Chat ficticio", content: renderChat(user, state) };
	}
	if (safePath === "/games" || safePath.startsWith("/games/")) {
		return { title: "Juegos ficticios", content: renderGames(state) };
	}
	if (safePath === "/agenda" || safePath.startsWith("/agenda/")) {
		return { title: "Agenda ficticia", content: renderAgenda(state) };
	}
	if (safePath === "/history") {
		return { title: "Historial ficticio", content: renderHistory(state) };
	}
	if (safePath === "/bookmarks") {
		return { title: "Favoritos ficticios", content: renderBookmarks(state) };
	}
	if (safePath === "/localify" || safePath.startsWith("/localify/")) {
		return { title: "Localify ficticio", content: renderLocalify(state) };
	}
	if (safePath === "/vault") {
		return { title: "Bóveda ficticia", content: renderVault(user, state) };
	}
	if (safePath === "/account" || safePath.startsWith("/account/")) {
		return { title: "Cuenta de prueba", content: renderAccount(user, state, roles) };
	}
	if (safePath === "/welcome") {
		return {
			title: "Bienvenida de prueba",
			content: `<div class="sb-card"><h2>Bienvenido al sandbox</h2><p class="sb-muted">No hace falta completar ningún onboarding real. Tu cuenta de prueba ya está aislada.</p><div class="sb-actions"><a class="sb-btn primary" href="/">Ir al inicio</a></div></div>`,
		};
	}
	if (safePath === "/admin" || safePath === "/admin/overview") {
		if (!staff) return { title: "Administración ficticia", content: renderRestricted("administración") };
		return { title: "Administración ficticia", content: renderAdminHome(user, state) };
	}
	if (safePath.startsWith("/admin")) {
		if (!staff) return { title: "Administración ficticia", content: renderRestricted("administración") };
		if (safePath === "/admin/users") return { title: "Usuarios ficticios", content: renderAdminUsers(user, state) };
		if (safePath === "/admin/security") return { title: "Seguridad ficticia", content: renderAdminSecurity(user, state) };
		if (safePath === "/admin/security/review") return { title: "Repaso diario ficticio", content: renderAdminReview(user, state) };
		if (safePath.startsWith("/admin/security/alerts/"))
			return { title: "Alerta ficticia", content: renderGenericSection("Movimientos de alerta", "Los movimientos reales de alertas no están accesibles en modo prueba.") };
		if (safePath === "/admin/settings") return { title: "Ajustes ficticios", content: renderAdminSettings(user, state) };
		if (safePath === "/admin/activity") return { title: "Actividad ficticia", content: renderAdminActivity(state) };
		if (safePath === "/admin/audit") return { title: "Auditoría ficticia", content: renderAdminAudit(state) };
		if (safePath === "/admin/system" || safePath.startsWith("/admin/system/"))
			return { title: "Sistema ficticio", content: renderAdminSystem() };
		if (safePath === "/admin/sessions") return { title: "Sesiones ficticias", content: renderAdminSessions() };
		if (safePath === "/admin/traffic" || safePath === "/admin/monitor")
			return { title: "Tráfico ficticio", content: renderAdminTraffic() };
		if (safePath === "/admin/usage" || safePath === "/admin/stats")
			return { title: "Estadísticas ficticias", content: renderAdminTraffic() };
		return {
			title: "Sección administrativa ficticia",
			content: renderGenericSection(
				"Sección administrativa aislada",
				"Esta sección administrativa no está conectada a datos reales. Puedes probar formularios, pero no tendrán efecto fuera del sandbox.",
			),
		};
	}
	if (safePath === "/reports" || safePath.startsWith("/reports/")) {
		if (!isReportsRole(roles) && !hasRole(roles, "designer") && !hasRole(roles, "pentester") && !hasRole(roles, "qa"))
			return { title: "Informes ficticios", content: renderRestricted("informes") };
		return {
			title: "Informes ficticios",
			content: renderGenericSection(
				"Informes de prueba",
				"Este listado es una simulación. Los informes reales no son accesibles ni se guarda nada en la app real.",
			),
		};
	}
	if (safePath === "/design" || safePath === "/pentest" || safePath === "/qa") {
		const needed = safePath.slice(1);
		if (!hasRole(roles, needed) && !isAdminRole(roles))
			return { title: "Herramienta ficticia", content: renderRestricted(`herramienta ${needed}`) };
		return {
			title: `Herramienta ${needed} ficticia`,
			content: renderGenericSection(
				`Herramienta ${needed} de prueba`,
				"Las herramientas reales no están disponibles en modo prueba. Todo lo que hay aquí es una simulación aislada.",
			),
		};
	}
	if (safePath === "/concurso" || safePath === "/torneo") {
		return {
			title: "Torneo ficticio",
			content: renderGenericSection(
				"Torneo demo",
				"No hay participantes, combates ni calendario reales. El torneo real no es accesible desde el sandbox.",
			),
		};
	}
	if (safePath === "/invites") {
		return {
			title: "Invitaciones ficticias",
			content: renderGenericSection(
				"Invitaciones aisladas",
				"En modo prueba no se pueden crear enlaces de invitación válidos ni usar invitaciones reales.",
			),
		};
	}
	if (safePath.startsWith("/u/")) {
		return {
			title: "Perfil ficticio",
			content: renderGenericSection(
				"Perfil público de ejemplo",
				"Los perfiles reales no están disponibles en modo prueba; este perfil es ficticio.",
			),
		};
	}
	return {
		title: "Sección bloqueada",
		content: renderGenericSection(
			"Contenido real bloqueado",
			`La ruta ${safePath} pertenece a la aplicación real y está completamente bloqueada para cuentas de prueba. No se ha leído ni modificado ningún dato real.`,
		),
	};
}

async function handleSandbox(req, res, { user = {} } = {}) {
	const username = String(user.username || "prueba");
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role || "user"];
	const sandboxUser = {
		username,
		role: String(user.role || roles[0] || "user"),
		roles,
		group: String(user.group || ""),
	};
	const state = getState(username);
	const path = String(req.path || "/").slice(0, 300);
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.setHeader("X-Frame-Options", "SAMEORIGIN");
	res.setHeader("Referrer-Policy", "no-referrer");
	res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
	res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
	res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
	res.setHeader(
		"Content-Security-Policy",
		"default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
	);
	const method = String(req.method || "GET").toUpperCase();
	if (path === "/healthz") {
		res.type("text/plain").send("ok");
		return;
	}
	if (path === "/logout") {
		res.redirect(303, "/login");
		return;
	}
	if (method !== "GET" && method !== "HEAD" && method !== "POST") {
		res.status(405).json({ ok: false, sandbox: true, error: "method_not_allowed" });
		return;
	}
	if (method === "POST" && !sameOrigin(req)) {
		res.status(403).json({ ok: false, sandbox: true, error: "origen_no_valido" });
		return;
	}
	if (method === "POST") {
		const raw = await readBody(req);
		const values = parseBody(req, raw);
		if (path === "/sandbox/action") {
			state.flash = applyAction(sandboxUser, state, values);
			res.redirect(303, safeReturn(values.return || "/"));
			return;
		}
		if (path.startsWith("/api/")) {
			res.status(200).json({
				ok: true,
				sandbox: true,
				simulated: true,
				message:
					"Acción simulada en el entorno de prueba. No se ha modificado nada real.",
			});
			return;
		}
		state.flash = "Acción simulada en el entorno de prueba. No se ha modificado nada real.";
		res.redirect(303, safeReturn(path === "/" ? "/" : "/"));
		return;
	}
	if (path.startsWith("/api/")) {
		if (path === "/api/me") {
			res.json({
				username: sandboxUser.username,
				role: sandboxUser.role,
				roles,
				testUser: true,
				sandbox: true,
				mustChangePassword: false,
				icon: null,
				blockedSites: [],
				schedule: null,
			});
			return;
		}
		if (path === "/api/config") {
			res.json({
				sandbox: true,
				language: "es",
				features: {
					chat: true,
					games: true,
					agenda: true,
					bookmarks: true,
					history: true,
					vault: true,
					invites: false,
					reports: false,
				},
				blockedSites: [],
				allowedSites: [],
				accessMode: "allow",
			});
			return;
		}
		if (path === "/api/chat/channels") {
			res.json({
				sandbox: true,
				channels: [
					{ id: "general", name: "General (ficticio)", type: "public" },
					{ id: "soporte", name: "Soporte (ficticio)", type: "support" },
				],
				online: ["Alumno Demo", "Profesora Demo"],
			});
			return;
		}
		if (path === "/api/chat/messages") {
			res.json({
				sandbox: true,
				currentUser: sandboxUser.username,
				messages: state.messages.slice(-20),
			});
			return;
		}
		res.json({
			ok: true,
			sandbox: true,
			simulated: true,
			message:
				"Datos ficticios del entorno de prueba. No hay acceso a datos reales.",
			data: [],
		});
		return;
	}
	if (path === "/sandbox/action") {
		res.redirect(303, "/");
		return;
	}
	const page = renderPage(sandboxUser, state, path === "/index.html" ? "/" : path);
	const flash = state.flash;
	state.flash = "";
	const html = renderLayout({
		user: sandboxUser,
		path,
		title: page.title,
		content: page.content,
		flash,
	});
	if (method === "HEAD") {
		res.type("html").send("");
		return;
	}
	res.type("html").send(html);
}

export function handleSandboxRequest(req, res, options = {}) {
	try {
		handleSandbox(req, res, options).catch((error) => {
			console.error("[sandbox] error:", error?.message || error);
			if (!res.headersSent) {
				res.status(500).type("text/plain").send("Error interno del entorno de prueba.");
			} else {
				try {
					res.end();
				} catch {}
			}
		});
	} catch (error) {
		console.error("[sandbox] error:", error?.message || error);
		if (!res.headersSent) {
			res.status(500).type("text/plain").send("Error interno del entorno de prueba.");
		}
	}
}
