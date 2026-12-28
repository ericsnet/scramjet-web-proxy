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
	"Chat",
	"Moderación en directo",
	"Herramientas",
	"Invitaciones",
	"Tienda",
	"Localify",
	"Concurso",
	"Administración",
	"Sistema",
	"Minecraft",
]);

const ALL = ["designer", "pentester", "qa", "moderator", "admin", "user"];
const STAFF = ["moderator", "admin"];
const ADMIN = ["admin"];
const NONE = [];

const cap = (key, group, label, description, roles) => ({ key, group, label, description, roles });

export const CAPABILITIES = Object.freeze([
	/* -------------------------------- General -------------------------------- */
	cap("reports.access", "General", "Ver y enviar informes", "Acceso a la sección de informes y envío de bugs.", ["designer", "pentester", "qa"]),
	cap("chat.access", "General", "Usar el chat", "Acceso general al chat y sus canales.", ALL),

	/* ---------------------------------- Chat --------------------------------- */
	cap("chat.send", "Chat", "Enviar mensajes", "Publicar mensajes en los canales del chat.", ALL),
	cap("chat.upload", "Chat", "Subir archivos", "Subir archivos, audios e imágenes al chat.", ALL),
	cap("chat.files", "Chat", "Ver archivos del chat", "Descargar y ver archivos adjuntos de sus canales.", ALL),
	cap("chat.polls", "Chat", "Crear encuestas", "Crear encuestas en el chat.", ALL),
	cap("chat.vote", "Chat", "Votar encuestas", "Votar en las encuestas del chat.", ALL),
	cap("chat.react", "Chat", "Reaccionar a mensajes", "Añadir y quitar reacciones.", ALL),
	cap("chat.edit.own", "Chat", "Editar mensajes propios", "Editar sus propios mensajes dentro de la ventana permitida.", ALL),
	cap("chat.delete.own", "Chat", "Borrar mensajes propios", "Borrar sus propios mensajes (si los ajustes lo permiten).", ALL),
	cap("chat.delete.any", "Chat", "Borrar mensajes de cualquier usuario", "Moderar el chat borrando mensajes ajenos.", ADMIN),
	cap("chat.pin", "Chat", "Fijar mensajes", "Fijar mensajes destacados en un canal.", STAFF),
	cap("chat.unpin", "Chat", "Desfijar mensajes", "Quitar mensajes fijados de un canal.", STAFF),
	cap("chat.moderate", "Chat", "Moderar el chat", "Acceso a herramientas de moderación del chat.", STAFF),
	cap("chat.search", "Chat", "Buscar mensajes", "Buscar mensajes en el chat.", ALL),
	cap("chat.alias", "Chat", "Poner apodos", "Poner apodos a contactos en chats privados.", ALL),
	cap("chat.lyrics", "Chat", "Letras de canciones", "Consultar y buscar letras de canciones compartidas.", ALL),
	cap("chat.typing", "Chat", "Indicador de escritura", "Mostrar que está escribiendo en un canal.", ALL),
	cap("chat.presence", "Chat", "Presencia en el chat", "Actualizar su estado de presencia en el chat.", ALL),
	cap("chat.link_preview", "Chat", "Previsualizar enlaces", "Generar vistas previas de enlaces compartidos.", ALL),
	cap("chat.dm.anyone", "Chat", "Abrir DM con cualquiera", "Abrir un chat privado con cualquier usuario sin ser amigos.", NONE),
	cap("chat.group.create", "Chat", "Crear grupos", "Crear chats grupales con amigos.", ALL),
	cap("chat.group.anyone", "Chat", "Crear grupos con cualquiera", "Crear chats grupales añadiendo a cualquier usuario.", NONE),
	cap("chat.support.clear", "Chat", "Limpiar su soporte", "Limpiar su propia conversación de soporte.", ALL),
	cap("chat.tickets.view", "Chat", "Ver tickets de soporte", "Ver tickets de soporte (moderación solo del área mod).", STAFF),
	cap("chat.tickets.all", "Chat", "Ver todos los tickets", "Acceder a tickets de todas las áreas sin restricción.", ADMIN),
	cap("chat.tickets.reply", "Chat", "Responder tickets", "Responder tickets de soporte.", STAFF),
	cap("chat.tickets.claim", "Chat", "Reclamar tickets", "Reclamar tickets de soporte.", STAFF),
	cap("chat.tickets.close", "Chat", "Cerrar tickets", "Cerrar tickets de soporte.", STAFF),
	cap("chat.tickets.discard", "Chat", "Descartar tickets", "Descartar tickets de soporte.", STAFF),
	cap("chat.support.context", "Chat", "Ver contexto de soporte", "Ver el contexto completo de un caso de soporte.", STAFF),
	cap("chat.support.ai", "Chat", "Contexto IA de soporte", "Ver el contexto y prompt de la IA de soporte.", ADMIN),
	cap("chat.channel.admin", "Chat", "Canal Administración", "Acceso al canal interno de administración.", ADMIN),
	cap("chat.channel.mod", "Chat", "Canal Moderación", "Acceso al canal interno de moderación.", STAFF),
	cap("chat.manage.clear", "Chat", "Vaciar el chat", "Vaciar todos los mensajes del chat.", ADMIN),

	/* --------------------------- Moderación en directo ------------------------ */
	cap("screen.view", "Moderación en directo", "Ver usuarios en directo", "Listar usuarios disponibles para moderación en directo.", STAFF),
	cap("screen.watch", "Moderación en directo", "Mirar pantallas", "Ver la pantalla en directo de otros usuarios.", STAFF),
	cap("screen.control", "Moderación en directo", "Controlar pantallas", "Enviar clics, teclas y scroll a la pantalla observada.", STAFF),

	/* ------------------------------- Herramientas ---------------------------- */
	cap("tools.design", "Herramientas", "Diseño", "Herramientas de diseño y contraste.", ["designer"]),
	cap("tools.pentest", "Herramientas", "Pentest", "Herramientas de pruebas de seguridad.", ["pentester"]),
	cap("tools.qa", "Herramientas", "QA", "Banco de pruebas y casos de QA.", ["qa"]),

	/* ------------------------------- Invitaciones ---------------------------- */
	cap("invites.create", "Invitaciones", "Crear invitaciones", "Puede generar enlaces de invitación.", ["moderator", "admin", "designer", "pentester", "qa"]),
	cap("invites.request", "Invitaciones", "Solicitar invitación", "Puede solicitar un enlace de invitación.", ["moderator"]),
	cap("invites.approve", "Invitaciones", "Aprobar solicitudes", "Aprueba o deniega solicitudes de invitación.", ["admin"]),
	cap("invites.direct", "Invitaciones", "Invitaciones directas", "Crea invitaciones sin aprobación previa.", ["admin"]),

	/* ---------------------------------- Tienda ------------------------------- */
	cap("shop.buy", "Tienda", "Comprar productos", "Comprar productos de la tienda.", ALL),
	cap("shop.sell", "Tienda", "Vender productos", "Publicar y gestionar sus propios productos.", ALL),
	cap("shop.comment", "Tienda", "Comentar productos", "Escribir comentarios en productos.", ALL),
	cap("shop.download", "Tienda", "Descargar compras", "Descargar archivos comprados.", ALL),

	/* --------------------------------- Localify ------------------------------ */
	cap("localify.upload", "Localify", "Subir música", "Subir pistas a Localify.", ALL),
	cap("localify.moderate", "Localify", "Moderar enlaces públicos", "Desactivar enlaces públicos de canciones ajenas.", ADMIN),
	cap("localify.delete.any", "Localify", "Borrar pistas ajenas", "Borrar pistas compartidas de otros usuarios.", NONE),
	cap("localify.quota.exempt", "Localify", "Sin límite de cuota", "Exento del límite de almacenamiento de Localify.", NONE),

	/* --------------------------------- Concurso ------------------------------ */
	cap("concurso.staff", "Concurso", "Staff del concurso", "Comentar, gestionar solicitudes de kit y revisar jugadas.", STAFF),
	cap("concurso.admin", "Concurso", "Administrar concurso", "Abrir, cerrar, sortear, programar y decidir premios.", ADMIN),

	/* ------------------------------ Administración --------------------------- */
	cap("admin.overview", "Administración", "Resumen", "Panel de resumen de administración.", ADMIN),
	cap("admin.users.view", "Administración", "Ver usuarios", "Lista y ficha de usuarios.", STAFF),
	cap("admin.users.create", "Administración", "Crear usuarios", "Crear cuentas de usuario.", ADMIN),
	cap("admin.users.import", "Administración", "Importar usuarios", "Importar usuarios en lote.", ADMIN),
	cap("admin.users.delete", "Administración", "Borrar usuarios", "Eliminar cuentas de usuario.", ADMIN),
	cap("admin.users.role", "Administración", "Cambiar roles", "Asignar o quitar roles a usuarios.", ADMIN),
	cap("admin.users.password", "Administración", "Cambiar contraseñas", "Cambiar la contraseña de otro usuario.", ADMIN),
	cap("admin.users.mfa_reset", "Administración", "Resetear MFA", "Restablecer la verificación en dos pasos de un usuario.", ADMIN),
	cap("admin.users.block", "Administración", "Bloquear usuarios", "Bloquear o desbloquear usuarios temporal o permanentemente.", STAFF),
	cap("admin.users.logout", "Administración", "Expulsar usuarios", "Cerrar todas las sesiones de un usuario.", STAFF),
	cap("admin.users.group", "Administración", "Asignar grupos", "Asignar o quitar grupos de clase.", STAFF),
	cap("admin.users.notes", "Administración", "Notas de usuario", "Editar notas internas de un usuario.", ADMIN),
	cap("admin.users.block_message", "Administración", "Mensaje de bloqueo", "Editar el mensaje que ve un usuario bloqueado.", ADMIN),
	cap("admin.users.sites", "Administración", "Bloqueo de sitios", "Gestionar sitios bloqueados por usuario.", ADMIN),
	cap("admin.users.schedule", "Administración", "Horarios de acceso", "Configurar horarios de acceso de un usuario.", ADMIN),
	cap("admin.users.must_change", "Administración", "Forzar cambio de contraseña", "Obligar a un usuario a cambiar la contraseña.", ADMIN),
	cap("admin.users.export", "Administración", "Exportar usuarios", "Descargar el CSV de usuarios.", ADMIN),
	cap("admin.users.manage", "Administración", "Gestión alta de usuarios", "Base para gestionar usuarios de cualquier nivel y asignar roles.", ADMIN),
	cap("admin.users.restrict", "Administración", "Gestión de usuarios básicos", "Base para gestionar usuarios normales (bloqueos, grupos).", STAFF),
	cap("admin.groups.view", "Administración", "Ver grupos", "Ver la ficha de un grupo de clase.", STAFF),
	cap("admin.groups.create", "Administración", "Crear grupos", "Crear grupos de clase.", ADMIN),
	cap("admin.groups.delete", "Administración", "Borrar grupos", "Eliminar grupos de clase.", ADMIN),
	cap("admin.groups.rules", "Administración", "Editar normas de grupo", "Editar las normas de un grupo.", ADMIN),
	cap("admin.groups.bulk", "Administración", "Acciones masivas de grupo", "Aplicar acciones masivas a miembros de un grupo.", STAFF),
	cap("admin.sessions.view", "Administración", "Ver sesiones", "Ver las sesiones activas.", STAFF),
	cap("admin.sessions.revoke", "Administración", "Revocar sesiones", "Cerrar sesiones de otros usuarios.", STAFF),
	cap("admin.security.view", "Administración", "Ver Seguridad", "Panel de seguridad, alertas y bloqueos.", ADMIN),
	cap("admin.security.review", "Administración", "Ver revisión de seguridad", "Ver la revisión de seguridad y Jev.", ADMIN),
	cap("admin.security.review.run", "Administración", "Ejecutar revisión de seguridad", "Lanzar la revisión de seguridad.", ADMIN),
	cap("admin.security.ban", "Administración", "Aplicar bloqueos de seguridad", "Banear IPs, dispositivos o cuentas desde Seguridad.", ADMIN),
	cap("admin.security.unban", "Administración", "Retirar bloqueos de seguridad", "Quitar bloqueos de seguridad.", ADMIN),
	cap("admin.security.dismiss", "Administración", "Descartar alertas", "Descartar alertas de seguridad.", ADMIN),
	cap("admin.security.jev", "Administración", "Refrescar Jev", "Actualizar la evaluación de Jev.", ADMIN),
	cap("admin.monitor.view", "Administración", "Ver Vigilancia", "Panel y flujo en directo de Vigilancia.", ADMIN),
	cap("admin.traffic.view", "Administración", "Ver Tráfico", "Ver el tráfico del proxy.", ADMIN),
	cap("admin.requests.view", "Administración", "Ver Solicitudes", "Ver solicitudes de desbloqueo de sitios.", STAFF),
	cap("admin.requests.approve", "Administración", "Aprobar solicitudes", "Aprobar solicitudes de desbloqueo.", STAFF),
	cap("admin.requests.deny", "Administración", "Denegar solicitudes", "Denegar solicitudes de desbloqueo.", STAFF),
	cap("admin.activity.view", "Administración", "Ver Actividad", "Ver la actividad de usuarios.", STAFF),
	cap("admin.activity.delete", "Administración", "Borrar entradas de actividad", "Eliminar entradas del historial de actividad.", ADMIN),
	cap("admin.activity.clear", "Administración", "Vaciar actividad", "Vaciar todo el historial de actividad.", ADMIN),
	cap("admin.activity.export", "Administración", "Exportar actividad", "Descargar el CSV de actividad.", ADMIN),
	cap("admin.announcements.view", "Administración", "Ver Anuncios", "Ver el panel de anuncios.", ADMIN),
	cap("admin.announcements.manage", "Administración", "Gestionar anuncios", "Crear, editar, activar o borrar anuncios.", ADMIN),
	cap("admin.appeals.view", "Administración", "Ver Apelaciones", "Ver apelaciones de usuarios bloqueados.", STAFF),
	cap("admin.appeals.reply", "Administración", "Responder apelaciones", "Responder a apelaciones.", STAFF),
	cap("admin.appeals.status", "Administración", "Cambiar estado de apelaciones", "Cambiar el estado de una apelación.", STAFF),
	cap("admin.agenda.view", "Administración", "Ver Agenda admin", "Panel de agenda y asignaturas.", STAFF),
	cap("admin.agenda.subjects.create", "Administración", "Añadir asignaturas", "Añadir asignaturas a la agenda.", ADMIN),
	cap("admin.agenda.subjects.rename", "Administración", "Renombrar asignaturas", "Renombrar asignaturas de la agenda.", ADMIN),
	cap("admin.agenda.subjects.delete", "Administración", "Eliminar asignaturas", "Eliminar asignaturas de la agenda.", ADMIN),
	cap("admin.agenda.import", "Administración", "Importar agenda", "Importar agenda desde CSV.", ADMIN),
	cap("admin.agenda.export", "Administración", "Exportar agenda", "Exportar la agenda a CSV.", STAFF),
	cap("admin.agenda.verify", "Administración", "Verificar agenda", "Verificar entradas de la agenda.", STAFF),
	cap("admin.audit.view", "Administración", "Ver Auditoría", "Ver registros de auditoría.", STAFF),
	cap("admin.audit.export", "Administración", "Exportar auditoría", "Descargar el CSV de auditoría.", ADMIN),
	cap("admin.audit.clear", "Administración", "Limpiar auditoría", "Vaciar los registros de auditoría.", NONE),
	cap("admin.reports.view", "Administración", "Ver informes admin", "Revisar los informes enviados por usuarios.", NONE),
	cap("admin.reports.handle", "Administración", "Gestionar informes admin", "Responder o cambiar el estado de informes.", NONE),
	cap("admin.stats", "Administración", "Estadísticas", "Ver estadísticas del panel.", STAFF),
	cap("admin.usage", "Administración", "Uso del panel", "Ver uso del panel.", ADMIN),
	cap("admin.tokens.view", "Administración", "Ver Tokens", "Ver tokens de acceso.", ADMIN),
	cap("admin.tokens.revoke", "Administración", "Revocar Tokens", "Revocar tokens de acceso.", ADMIN),
	cap("admin.shop.view", "Administración", "Ver Tienda admin", "Panel de administración de la tienda.", ADMIN),
	cap("admin.shop.products.create", "Administración", "Crear productos", "Crear productos en la tienda.", ADMIN),
	cap("admin.shop.products.toggle", "Administración", "Activar/desactivar productos", "Activar o desactivar productos.", ADMIN),
	cap("admin.shop.products.delete", "Administración", "Borrar productos", "Eliminar productos de la tienda.", ADMIN),
	cap("admin.shop.purchases", "Administración", "Gestionar compras", "Ver y gestionar compras de cualquier usuario.", ADMIN),
	cap("admin.features.view", "Administración", "Ver Funciones", "Ver funciones activas y pruebas.", ADMIN),
	cap("admin.features.grant", "Administración", "Otorgar funciones", "Otorgar funciones o pruebas a usuarios.", ADMIN),
	cap("admin.features.revoke", "Administración", "Revocar funciones", "Revocar funciones a usuarios.", ADMIN),
	cap("admin.schedules.view", "Administración", "Ver Programaciones", "Ver programaciones del sistema.", ADMIN),
	cap("admin.schedules.create", "Administración", "Crear programaciones", "Añadir programaciones.", ADMIN),
	cap("admin.schedules.delete", "Administración", "Borrar programaciones", "Eliminar programaciones.", ADMIN),
	cap("admin.templates.view", "Administración", "Ver Plantillas", "Ver plantillas de mensajes.", ADMIN),
	cap("admin.templates.create", "Administración", "Crear plantillas", "Añadir plantillas de mensajes.", ADMIN),
	cap("admin.templates.delete", "Administración", "Borrar plantillas", "Eliminar plantillas de mensajes.", ADMIN),
	cap("admin.permissions.view", "Administración", "Ver permisos", "Acceder a la matriz de permisos.", NONE),
	cap("admin.permissions.edit", "Administración", "Editar permisos", "Cambiar los permisos de cada rol.", NONE),
	cap("admin.permissions.reset", "Administración", "Restaurar permisos", "Restaurar la matriz de permisos por defecto.", NONE),

	/* --------------------------------- Sistema ------------------------------- */
	cap("admin.settings.view", "Sistema", "Ver Ajustes", "Ver los ajustes globales del proxy.", ADMIN),
	cap("admin.settings.update", "Sistema", "Editar Ajustes", "Guardar los ajustes globales del proxy.", ADMIN),
	cap("admin.settings.reset", "Sistema", "Restaurar Ajustes", "Restaurar los ajustes por defecto.", ADMIN),
	cap("admin.settings.maintenance", "Sistema", "Modo mantenimiento", "Activar o desactivar el modo mantenimiento.", ADMIN),
	cap("admin.settings.quarantine", "Sistema", "Modo cuarentena", "Activar o desactivar el modo cuarentena.", ADMIN),
	cap("admin.settings.adblock", "Sistema", "Actualizar Adblock", "Actualizar las listas de bloqueo de anuncios.", ADMIN),
	cap("admin.settings.categories", "Sistema", "Refrescar categorías", "Refrescar las categorías de sitios.", ADMIN),
	cap("admin.settings.support_ai_test", "Sistema", "Probar IA de soporte", "Probar la configuración de la IA de soporte.", ADMIN),
	cap("admin.settings.error_preview", "Sistema", "Previsualizar errores", "Ver la vista previa de páginas de error.", ADMIN),
	cap("admin.chat.clear", "Sistema", "Vaciar chat desde admin", "Borrar todos los mensajes del chat desde ajustes.", ADMIN),
	cap("admin.backup.create", "Sistema", "Crear copias de seguridad", "Crear copias de seguridad.", ADMIN),
	cap("admin.backup.download", "Sistema", "Descargar copias de seguridad", "Descargar copias de seguridad.", ADMIN),
	cap("admin.backup.restore", "Sistema", "Restaurar copias de seguridad", "Restaurar copias de seguridad.", ADMIN),
	cap("admin.logs.view", "Sistema", "Ver Logs", "Ver los logs del sistema.", ADMIN),
	cap("admin.system.view", "Sistema", "Ver Sistema", "Panel de estado y archivos del sistema.", NONE),
	cap("admin.system.files", "Sistema", "Archivos del sistema", "Examinar archivos del sistema.", NONE),

	/* -------------------------------- Minecraft ------------------------------ */
	cap("admin.minecraft.view", "Minecraft", "Ver panel Minecraft", "Panel de logs y estado de Minecraft.", NONE),
	cap("admin.minecraft.data", "Minecraft", "Consultar logs Minecraft", "Consultar bloques, chat, comandos y sesiones.", NONE),
]);

const DEFAULT_ROLES = new Map(CAPABILITIES.map((item) => [item.key, new Set(item.roles)]));
const CAPABILITY_KEYS = new Set(CAPABILITIES.map((item) => item.key));

const ROUTE_RULES = [
	/* Permisos */
	["GET", /^\/admin\/permissions$/, "admin.permissions.view"],
	["POST", /^\/api\/admin\/permissions$/, "admin.permissions.edit"],
	["POST", /^\/api\/admin\/permissions\/reset$/, "admin.permissions.reset"],
	["GET", /^\/admin\/overview$/, "admin.overview"],
	/* Usuarios y grupos */
	["GET", /^\/admin$/, "admin.users.view"],
	["GET", /^\/admin\/users\.csv$/, "admin.users.export"],
	["POST", /^\/api\/admin\/users$/, "admin.users.create"],
	["POST", /^\/api\/admin\/users\/import$/, "admin.users.import"],
	["POST", /^\/api\/admin\/users\/[^/]+\/mfa-reset$/, "admin.users.mfa_reset"],
	["POST", /^\/api\/admin\/users\/[^/]+\/password$/, "admin.users.password"],
	["POST", /^\/api\/admin\/users\/[^/]+\/role$/, "admin.users.role"],
	["POST", /^\/api\/admin\/users\/[^/]+\/block(?:-until)?$/, "admin.users.block"],
	["POST", /^\/api\/admin\/users\/[^/]+\/logout$/, "admin.users.logout"],
	["POST", /^\/api\/admin\/users\/[^/]+\/group$/, "admin.users.group"],
	["POST", /^\/api\/admin\/users\/[^/]+\/notes$/, "admin.users.notes"],
	["POST", /^\/api\/admin\/users\/[^/]+\/block-message$/, "admin.users.block_message"],
	["POST", /^\/api\/admin\/users\/[^/]+\/sites$/, "admin.users.sites"],
	["POST", /^\/api\/admin\/users\/[^/]+\/schedule$/, "admin.users.schedule"],
	["POST", /^\/api\/admin\/users\/[^/]+\/must-change$/, "admin.users.must_change"],
	["POST", /^\/api\/admin\/users\/[^/]+\/delete$/, "admin.users.delete"],
	["GET", /^\/admin\/groups\/[^/]+$/, "admin.groups.view"],
	["POST", /^\/api\/admin\/groups$/, "admin.groups.create"],
	["POST", /^\/api\/admin\/groups\/[^/]+\/delete$/, "admin.groups.delete"],
	["POST", /^\/api\/admin\/groups\/[^/]+\/rules$/, "admin.groups.rules"],
	["POST", /^\/api\/admin\/groups\/[^/]+\/bulk$/, "admin.groups.bulk"],
	/* Sesiones */
	["GET", /^\/admin\/sessions$/, "admin.sessions.view"],
	["POST", /^\/api\/admin\/sessions\/[^/]+\/revoke$/, "admin.sessions.revoke"],
	/* Seguridad */
	["GET", /^\/admin\/security$/, "admin.security.view"],
	["GET", /^\/admin\/security\/review$/, "admin.security.review"],
	["POST", /^\/api\/admin\/security\/review\/run$/, "admin.security.review.run"],
	["GET", /^\/admin\/security\/alerts\/[^/]+$/, "admin.security.view"],
	["POST", /^\/api\/admin\/security\/ban$/, "admin.security.ban"],
	["POST", /^\/api\/admin\/security\/unban$/, "admin.security.unban"],
	["POST", /^\/api\/admin\/security\/dismiss$/, "admin.security.dismiss"],
	["POST", /^\/api\/admin\/security\/jev\/refresh$/, "admin.security.jev"],
	/* Vigilancia y tráfico */
	["GET", /^\/admin\/monitor$/, "admin.monitor.view"],
	["GET", /^\/api\/admin\/monitor(?:\/stream)?$/, "admin.monitor.view"],
	["GET", /^\/admin\/traffic$/, "admin.traffic.view"],
	["GET", /^\/api\/admin\/traffic$/, "admin.traffic.view"],
	/* Solicitudes */
	["GET", /^\/admin\/requests$/, "admin.requests.view"],
	["POST", /^\/api\/admin\/requests\/[^/]+\/approve$/, "admin.requests.approve"],
	["POST", /^\/api\/admin\/requests\/[^/]+\/deny$/, "admin.requests.deny"],
	/* Actividad */
	["GET", /^\/admin\/activity$/, "admin.activity.view"],
	["GET", /^\/admin\/activity\.csv$/, "admin.activity.export"],
	["POST", /^\/api\/admin\/activity\/clear$/, "admin.activity.clear"],
	["POST", /^\/api\/admin\/activity\/[^/]+\/delete$/, "admin.activity.delete"],
	/* Anuncios, apelaciones, agenda */
	["GET", /^\/admin\/announcements$/, "admin.announcements.view"],
	["POST", /^\/api\/admin\/announcements$/, "admin.announcements.manage"],
	["GET", /^\/admin\/appeals$/, "admin.appeals.view"],
	["POST", /^\/api\/admin\/appeals\/[^/]+\/reply$/, "admin.appeals.reply"],
	["POST", /^\/api\/admin\/appeals\/[^/]+\/status$/, "admin.appeals.status"],
	["GET", /^\/admin\/agenda$/, "admin.agenda.view"],
	["GET", /^\/admin\/agenda\.csv$/, "admin.agenda.export"],
	["POST", /^\/api\/admin\/agenda\/subjects\/rename$/, "admin.agenda.subjects.rename"],
	["POST", /^\/api\/admin\/agenda\/subjects\/delete$/, "admin.agenda.subjects.delete"],
	["POST", /^\/api\/admin\/agenda\/subjects$/, "admin.agenda.subjects.create"],
	["POST", /^\/api\/admin\/agenda\/import$/, "admin.agenda.import"],
	["POST", /^\/api\/agenda\/[^/]+\/verify$/, "admin.agenda.verify"],
	/* Auditoría y logs */
	["GET", /^\/admin\/audit$/, "admin.audit.view"],
	["GET", /^\/admin\/audit\.csv$/, "admin.audit.export"],
	["POST", /^\/api\/admin\/audit\/clear$/, "admin.audit.clear"],
	["GET", /^\/admin\/logs$/, "admin.logs.view"],
	/* Estadísticas, uso, tokens */
	["GET", /^\/admin\/stats$/, "admin.stats"],
	["GET", /^\/admin\/usage$/, "admin.usage"],
	["GET", /^\/admin\/tokens$/, "admin.tokens.view"],
	["POST", /^\/api\/admin\/tokens\/[^/]+\/revoke$/, "admin.tokens.revoke"],
	/* Tienda admin */
	["GET", /^\/admin\/shop$/, "admin.shop.view"],
	["POST", /^\/api\/admin\/shop\/products$/, "admin.shop.products.create"],
	["POST", /^\/api\/admin\/shop\/products\/[^/]+\/toggle$/, "admin.shop.products.toggle"],
	["POST", /^\/api\/admin\/shop\/products\/[^/]+\/delete$/, "admin.shop.products.delete"],
	/* Funciones */
	["GET", /^\/api\/admin\/features$/, "admin.features.view"],
	["POST", /^\/api\/admin\/features\/grant$/, "admin.features.grant"],
	["POST", /^\/api\/admin\/features\/revoke$/, "admin.features.revoke"],
	/* Informes admin */
	["GET", /^\/admin\/reports$/, "admin.reports.view"],
	["GET", /^\/admin\/reports\/[^/]+$/, "admin.reports.view"],
	["POST", /^\/api\/admin\/reports\/[^/]+$/, "admin.reports.handle"],
	/* Programaciones y plantillas */
	["GET", /^\/admin\/schedules$/, "admin.schedules.view"],
	["POST", /^\/api\/admin\/schedules$/, "admin.schedules.create"],
	["POST", /^\/api\/admin\/schedules\/[^/]+\/delete$/, "admin.schedules.delete"],
	["GET", /^\/admin\/templates$/, "admin.templates.view"],
	["POST", /^\/api\/admin\/templates$/, "admin.templates.create"],
	["POST", /^\/api\/admin\/templates\/[^/]+\/delete$/, "admin.templates.delete"],
	/* Ajustes y sistema */
	["GET", /^\/admin\/settings$/, "admin.settings.view"],
	["POST", /^\/api\/admin\/settings\/reset$/, "admin.settings.reset"],
	["POST", /^\/api\/admin\/settings$/, "admin.settings.update"],
	["POST", /^\/api\/admin\/maintenance$/, "admin.settings.maintenance"],
	["POST", /^\/api\/admin\/quarantine$/, "admin.settings.quarantine"],
	["POST", /^\/api\/admin\/adblock\/update$/, "admin.settings.adblock"],
	["POST", /^\/api\/admin\/categories\/refresh$/, "admin.settings.categories"],
	["POST", /^\/api\/admin\/support-ai\/test$/, "admin.settings.support_ai_test"],
	["GET", /^\/admin\/error-preview$/, "admin.settings.error_preview"],
	["POST", /^\/api\/admin\/chat\/clear$/, "admin.chat.clear"],
	["POST", /^\/api\/admin\/backup\/download$/, "admin.backup.download"],
	["POST", /^\/api\/admin\/backup\/create$/, "admin.backup.create"],
	["POST", /^\/api\/admin\/backup\/restore$/, "admin.backup.restore"],
	["GET", /^\/admin\/system\/files$/, "admin.system.files"],
	["GET", /^\/admin\/system$/, "admin.system.view"],
	/* Minecraft */
	["GET", /^\/admin\/minecraft$/, "admin.minecraft.view"],
	["GET", /^\/api\/admin\/minecraft\/data$/, "admin.minecraft.data"],
	/* Pantalla */
	["GET", /^\/api\/screen\/users$/, "screen.view"],
	["POST", /^\/api\/screen\/watch$/, "screen.watch"],
	["GET", /^\/api\/screen\/frame$/, "screen.watch"],
	["POST", /^\/api\/screen\/control$/, "screen.control"],
	/* Invitaciones */
	["POST", /^\/api\/invite-requests\/[^/]+\/(?:approve|deny)$/, "invites.approve"],
];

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
	const p = String(rawPath || "").split("?")[0].replace(/\/+$/, "") || "/";
	const upper = String(method || "GET").toUpperCase();
	for (const [wantedMethod, pattern, key] of ROUTE_RULES) {
		if (wantedMethod !== upper) continue;
		if (pattern.test(p)) return key;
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
	return CAPABILITIES.map((item) => ({
		...item,
		roles: effectiveRoles(item.key),
	}));
}

export function isOverridden(key) {
	return Object.prototype.hasOwnProperty.call(overrides, key);
}

load();
