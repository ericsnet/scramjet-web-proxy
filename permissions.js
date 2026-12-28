import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "role-permissions.json");

export const PERMISSION_ROLES = Object.freeze([
	"creator",
	"admin",
	"moderator",
	"designer",
	"pentester",
	"qa",
	"user",
]);

export const PERMISSION_ROLE_LABELS = Object.freeze({
	creator: "Creador",
	admin: "Admin",
	moderator: "Moderador",
	designer: "Diseñador",
	pentester: "Pentester",
	qa: "QA",
	user: "Usuario",
});

export const CAPABILITY_GROUPS = Object.freeze([
	"General",
	"Herramientas",
	"Invitaciones",
	"Administración",
	"Sistema",
]);

export const CAPABILITIES = Object.freeze([
	{ key: "reports.access", group: "General", label: "Ver informes", description: "Acceso a la sección de informes y envío de bugs.", roles: ["designer", "pentester", "qa"] },
	{ key: "tools.design", group: "Herramientas", label: "Diseño", description: "Herramientas de diseño y contraste.", roles: ["designer"] },
	{ key: "tools.pentest", group: "Herramientas", label: "Pentest", description: "Herramientas de pruebas de seguridad.", roles: ["pentester"] },
	{ key: "tools.qa", group: "Herramientas", label: "QA", description: "Banco de pruebas y casos de QA.", roles: ["qa"] },
	{ key: "invites.create", group: "Invitaciones", label: "Crear invitaciones", description: "Puede generar enlaces de invitación.", roles: ["moderator", "admin", "designer", "pentester", "qa"] },
	{ key: "invites.request", group: "Invitaciones", label: "Solicitar invitación", description: "Puede solicitar un enlace de invitación.", roles: ["moderator"] },
	{ key: "invites.approve", group: "Invitaciones", label: "Aprobar solicitudes", description: "Aprueba solicitudes de invitación.", roles: ["admin"] },
	{ key: "invites.direct", group: "Invitaciones", label: "Invitaciones directas", description: "Crea invitaciones sin aprobación previa.", roles: ["admin"] },
	{ key: "admin.overview", group: "Administración", label: "Resumen", description: "Panel de resumen de administración.", roles: ["admin"] },
	{ key: "admin.users.view", group: "Administración", label: "Ver usuarios", description: "Lista y ficha de usuarios.", roles: ["admin", "moderator"] },
	{ key: "admin.users.restrict", group: "Administración", label: "Bloqueos y sesiones de usuarios", description: "Bloquear, cerrar sesión y gestionar grupos.", roles: ["admin", "moderator"] },
	{ key: "admin.users.manage", group: "Administración", label: "Gestionar usuarios", description: "Crear, borrar, cambiar contraseña, MFA y roles.", roles: ["admin"] },
	{ key: "admin.sessions", group: "Administración", label: "Sesiones", description: "Ver y revocar sesiones.", roles: ["admin", "moderator"] },
	{ key: "admin.security", group: "Administración", label: "Seguridad", description: "Alertas, bloqueos y revisión de seguridad.", roles: ["admin"] },
	{ key: "admin.tokens", group: "Administración", label: "Tokens", description: "Gestionar tokens de acceso.", roles: ["admin"] },
	{ key: "admin.traffic", group: "Administración", label: "Tráfico", description: "Ver tráfico del proxy.", roles: ["admin"] },
	{ key: "admin.monitor", group: "Administración", label: "Vigilancia", description: "Vigilancia en directo.", roles: ["admin"] },
	{ key: "admin.announcements", group: "Administración", label: "Anuncios", description: "Crear y gestionar anuncios.", roles: ["admin"] },
	{ key: "admin.appeals", group: "Administración", label: "Apelaciones", description: "Responder apelaciones.", roles: ["admin", "moderator"] },
	{ key: "admin.activity", group: "Administración", label: "Actividad", description: "Ver actividad de usuarios.", roles: ["admin", "moderator"] },
	{ key: "admin.activity.manage", group: "Administración", label: "Borrar actividad", description: "Eliminar entradas o limpiar actividad.", roles: ["admin"] },
	{ key: "admin.agenda", group: "Administración", label: "Agenda del centro", description: "Gestionar agenda y asignaturas.", roles: ["admin", "moderator"] },
	{ key: "admin.agenda.manage", group: "Administración", label: "Editar agenda", description: "Crear, importar o borrar asignaturas.", roles: ["admin"] },
	{ key: "admin.audit", group: "Administración", label: "Auditoría", description: "Ver registros de auditoría.", roles: ["admin", "moderator"] },
	{ key: "admin.audit.csv", group: "Administración", label: "Exportar auditoría", description: "Descargar el CSV de auditoría.", roles: ["admin"] },
	{ key: "admin.audit.clear", group: "Administración", label: "Limpiar auditoría", description: "Vaciar registros de auditoría.", roles: [] },
	{ key: "admin.requests", group: "Administración", label: "Solicitudes", description: "Aprobar o denegar solicitudes.", roles: ["admin", "moderator"] },
	{ key: "admin.stats", group: "Administración", label: "Estadísticas", description: "Ver estadísticas del panel.", roles: ["admin", "moderator"] },
	{ key: "admin.usage", group: "Administración", label: "Uso", description: "Ver uso del panel.", roles: ["admin"] },
	{ key: "admin.shop", group: "Administración", label: "Tienda", description: "Administrar productos y compras.", roles: ["admin"] },
	{ key: "admin.features", group: "Administración", label: "Funciones", description: "Otorgar o revocar funciones.", roles: ["admin"] },
	{ key: "admin.backup", group: "Sistema", label: "Copias de seguridad", description: "Crear, descargar o restaurar copias.", roles: ["admin"] },
	{ key: "admin.logs", group: "Sistema", label: "Logs", description: "Ver logs del sistema.", roles: ["admin"] },
	{ key: "admin.settings", group: "Sistema", label: "Ajustes", description: "Ajustes globales del proxy.", roles: ["admin"] },
	{ key: "admin.templates", group: "Sistema", label: "Plantillas", description: "Gestionar plantillas de mensajes.", roles: ["admin"] },
	{ key: "admin.schedules", group: "Sistema", label: "Programaciones", description: "Gestionar programaciones.", roles: ["admin"] },
	{ key: "admin.reports", group: "Sistema", label: "Informes admin", description: "Revisar informes de usuarios.", roles: [] },
	{ key: "admin.minecraft", group: "Sistema", label: "Minecraft", description: "Panel y logs de Minecraft.", roles: [] },
	{ key: "admin.system", group: "Sistema", label: "Sistema", description: "Estado y archivos del sistema.", roles: [] },
	{ key: "admin.permissions", group: "Sistema", label: "Permisos", description: "Editar esta matriz de permisos.", roles: [] },
]);

const DEFAULT_ROLES = new Map(CAPABILITIES.map((cap) => [cap.key, new Set(cap.roles)]));
const CAPABILITY_KEYS = new Set(CAPABILITIES.map((cap) => cap.key));

let overrides = {};

function load() {
	try {
		if (!fs.existsSync(FILE)) return;
		const parsed = JSON.parse(fs.readFileSync(FILE, "utf8"));
		if (parsed && typeof parsed === "object" && parsed.overrides && typeof parsed.overrides === "object") {
			overrides = {};
			for (const [key, roles] of Object.entries(parsed.overrides)) {
				if (!CAPABILITY_KEYS.has(key) || !Array.isArray(roles)) continue;
				overrides[key] = roles.filter((role) => PERMISSION_ROLES.includes(role));
			}
		}
	} catch {
		overrides = {};
	}
}

function save() {
	fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
	const tmp = `${FILE}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify({ overrides }, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, FILE);
}

function rolesOf(user) {
	if (Array.isArray(user)) return user.map(String);
	if (user && typeof user === "object") {
		if (Array.isArray(user.roles) && user.roles.length) return user.roles.map(String);
		if (user.role) return [String(user.role)];
	}
	return user ? [String(user)] : [];
}

export function effectiveRoles(key) {
	if (!CAPABILITY_KEYS.has(key)) return [];
	const roles = overrides[key] ? overrides[key] : [...(DEFAULT_ROLES.get(key) || [])];
	return ["creator", ...PERMISSION_ROLES.filter((role) => role !== "creator" && roles.includes(role))];
}

export function hasCapability(user, key) {
	if (!user) return false;
	const roles = rolesOf(user);
	if (roles.includes("creator")) return true;
	if (!CAPABILITY_KEYS.has(key)) return false;
	const allowed = effectiveRoles(key);
	return roles.some((role) => allowed.includes(role));
}

export function capabilityForRequest(method, rawPath) {
	const p = String(rawPath || "").split("?")[0];
	const upper = String(method || "GET").toUpperCase();
	const rules = [
		["/api/admin/permissions", "admin.permissions"],
		["/api/admin/features", "admin.features"],
		["/api/admin/minecraft", "admin.minecraft"],
		["/api/admin/reports", "admin.reports"],
		["/api/admin/agenda", upper === "GET" ? "admin.agenda" : "admin.agenda.manage"],
		["/api/admin/announcements", "admin.announcements"],
		["/api/admin/tokens", "admin.tokens"],
		["/api/admin/shop", "admin.shop"],
		["/api/admin/appeals", "admin.appeals"],
		["/api/admin/security", "admin.security"],
		["/api/admin/monitor", "admin.monitor"],
		["/api/admin/traffic", "admin.traffic"],
		["/api/admin/requests", "admin.requests"],
		["/api/admin/sessions", "admin.sessions"],
		["/api/admin/maintenance", "admin.settings"],
		["/api/admin/quarantine", "admin.settings"],
		["/api/admin/schedules", "admin.schedules"],
		["/api/admin/templates", "admin.templates"],
		["/api/admin/adblock", "admin.settings"],
		["/api/admin/settings", "admin.settings"],
		["/api/admin/support-ai", "admin.settings"],
		["/api/admin/categories", "admin.settings"],
		["/api/admin/chat", "admin.settings"],
		["/api/admin/logs", "admin.logs"],
		["/api/admin/backup", "admin.backup"],
		["/api/admin/audit/clear", "admin.audit.clear"],
		["/api/admin/audit.csv", "admin.audit.csv"],
		["/api/admin/audit", "admin.audit"],
		["/api/admin/activity", upper === "GET" ? "admin.activity" : "admin.activity.manage"],
		["/api/admin/users", /\/(block|block-until|logout|group)\/?$/.test(p) ? "admin.users.restrict" : "admin.users.manage"],
		["/api/admin/groups", /\/(bulk)\/?$/.test(p) ? "admin.users.restrict" : "admin.users.manage"],
		["/admin/permissions", "admin.permissions"],
		["/admin/overview", "admin.overview"],
		["/admin/users.csv", "admin.users.manage"],
		["/admin/activity.csv", "admin.activity.manage"],
		["/admin/error-preview", "admin.settings"],
		["/admin/minecraft", "admin.minecraft"],
		["/admin/reports", "admin.reports"],
		["/admin/announcements", "admin.announcements"],
		["/admin/tokens", "admin.tokens"],
		["/admin/shop", "admin.shop"],
		["/admin/appeals", "admin.appeals"],
		["/admin/security", "admin.security"],
		["/admin/monitor", "admin.monitor"],
		["/admin/traffic", "admin.traffic"],
		["/admin/requests", "admin.requests"],
		["/admin/sessions", "admin.sessions"],
		["/admin/activity", "admin.activity"],
		["/admin/stats", "admin.stats"],
		["/admin/schedules", "admin.schedules"],
		["/admin/templates", "admin.templates"],
		["/admin/usage", "admin.usage"],
		["/admin/settings", "admin.settings"],
		["/admin/audit.csv", "admin.audit.csv"],
		["/admin/audit", "admin.audit"],
		["/admin/logs", "admin.logs"],
		["/admin/system", "admin.system"],
		["/admin/agenda", "admin.agenda"],
		["/admin/groups", "admin.users.view"],
		["/admin", "admin.users.view"],
	];
	for (const [prefix, key] of rules) {
		if (p === prefix || p.startsWith(`${prefix}/`)) return key;
	}
	return null;
}

export function setCapabilityRoles(key, roles) {
	if (!CAPABILITY_KEYS.has(key)) return { error: "invalid-key" };
	const cleaned = [...new Set((Array.isArray(roles) ? roles : []).map(String))]
		.filter((role) => role !== "creator" && PERMISSION_ROLES.includes(role));
	const defaults = [...(DEFAULT_ROLES.get(key) || [])].sort();
	if (JSON.stringify(cleaned.sort()) === JSON.stringify(defaults)) delete overrides[key];
	else overrides[key] = cleaned;
	save();
	return { ok: true };
}

export function resetCapability(key) {
	if (key) {
		if (!CAPABILITY_KEYS.has(key)) return { error: "invalid-key" };
		delete overrides[key];
	} else {
		overrides = {};
	}
	save();
	return { ok: true };
}

export function listPermissions() {
	return CAPABILITIES.map((cap) => ({
		...cap,
		roles: effectiveRoles(cap.key),
	}));
}

export function isOverridden(key) {
	return Object.prototype.hasOwnProperty.call(overrides, key);
}

load();
