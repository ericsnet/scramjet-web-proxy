// Reglas compartidas por el servidor (decoración del HTML) y el navegador
// (errores de fetch/API). Devuelven nombres de campo reales del formulario.

const clean = (value) => String(value ?? "").trim();

function fields(list, extra = {}) {
	return { fields: [...new Set((list || []).filter(Boolean))], ...extra };
}

function lower(value) {
	return clean(value).toLocaleLowerCase("es");
}

function hasAny(text, words) {
	return words.some((word) => text.includes(word));
}

function agendaFields({ code }) {
	switch (code) {
		case "group":
			return ["group"];
		case "subject":
			return ["subject"];
		case "title":
			return ["title"];
		case "date":
		case "date-future":
			return ["dueDate"];
		case "link":
			return ["link"];
		case "slug":
		case "slug-taken":
			return ["slug"];
		case "duplicate":
			return ["title", "dueDate"];
		case "reason":
			return ["reason"];
		default:
			return [];
	}
}

function inviteAcceptFields({ message }) {
	const text = lower(message);
	if (text.includes("no coinciden")) return ["password", "confirm"];
	if (hasAny(text, ["usuario", "nombre de usuario"])) return ["username"];
	if (text.includes("contraseña")) return ["password"];
	if (hasAny(text, ["curso", "letra", "grupo"])) return ["curso", "letra"];
	return [];
}

function settingsFields({ message }) {
	const text = lower(message);
	const match = clean(message).match(/^([A-Za-z][A-Za-z0-9_]*):\s*debe estar entre/i);
	if (match) return [match[1]];
	if (text.includes("cuarentena")) return ["quarantineMessage"];
	if (text.includes("modelo de ia")) return ["supportAiModel"];
	if (text.includes("acceso al código de la ia")) return ["supportAiCodeAccess"];
	if (text.includes("título del chat")) return ["chatTitle"];
	if (text.includes("mensaje de bienvenida")) return ["chatWelcome"];
	if (text.includes("sitio") || text.includes("dominio")) {
		const out = [];
		if (text.includes("prohib") || !text.includes("permit")) out.push("blockedSites");
		if (text.includes("permit") || !text.includes("prohib")) out.push("allowedSites");
		return out;
	}
	if (text.includes("categoría")) return ["categories"];
	if (text.includes("idioma")) return ["language"];
	if (text.includes("mensaje de bloqueo")) return ["defaultBlockMessage"];
	if (text.includes("mensaje de lista blanca")) return ["allowlistMessage"];
	if (text.includes("modo de acceso")) return ["accessMode"];
	if (text.includes("zona horaria")) return ["timezone"];
	if (text.includes("retención de copias")) return ["backupRetentionDays"];
	if (text.includes("token de métricas")) return ["metricsToken"];
	if (text.includes("mensaje de mantenimiento")) return ["maintenanceMessage"];
	if (text.includes("buscador")) return ["defaultSearchEngine"];
	if (text.includes("subtítulo")) return ["landingSubtitle"];
	if (text.includes("título debe")) return ["landingTitle"];
	if (text.includes("enlace")) {
		if (text.includes("nombre")) return ["linkLabel"];
		if (text.includes("url") || text.includes("http") || text.includes("válido")) {
			return ["linkUrl", "linkLabel"];
		}
		return ["linkLabel", "linkUrl"];
	}
	return [];
}

const ACTION_RULES = [
	{ re: /^\/api\/screen(?:\/|$)/, map: () => [] },
	{ re: /^\/api\/login\/?$/, map: ({ code }) => (code === "1" ? ["username", "password"] : []) },
	{ re: /^\/api\/login\/mfa\/?$/, map: () => ["code"] },
	{
		re: /^\/api\/page-report\/?$/,
		map: ({ code }) =>
			code === "url"
				? ["url"]
				: code === "description"
					? ["description"]
					: [],
	},
	{
		re: /^\/api\/requests\/?$/,
		map: ({ code }) => (code === "invalid-host" ? ["host"] : []),
	},
	{
		re: /^\/api\/admin\/announcements\/upload\/?$/,
		map: () => [],
	},
	{ re: /^\/api\/invite\/accept\/?$/, map: inviteAcceptFields },
	{ re: /^\/api\/account\/group\/?$/, map: () => ["curso", "letra"] },
	{
		re: /^\/api\/account\/password\/?$/,
		map: ({ code }) =>
			code === "current"
				? ["current"]
				: code === "match"
					? ["password", "confirm"]
					: code === "short" || code === "same"
						? ["password"]
						: [],
	},
	{ re: /^\/api\/account\/mfa\/enable\/?$/, map: () => ["code"] },
	{
		re: /^\/api\/account\/mfa\/(?:disable|recovery)\/?$/,
		map: ({ code }) =>
			code === "current" ? ["current"] : code === "mfa-code" ? ["code"] : [],
	},
	{
		re: /^\/api\/account\/history\/delete-range\/?$/,
		map: ({ code }) => (code === "range" ? ["from", "to"] : []),
	},
	{ re: /^\/api\/account\/icon\/?$/, map: () => ["#account-icon-file"] },
	{ re: /^\/api\/agenda\/?$/, map: agendaFields },
	{ re: /^\/api\/agenda\/[^/]+\/update\/?$/, map: agendaFields },
	{
		re: /^\/api\/agenda\/[^/]+\/report\/?$/,
		map: ({ code }) => (code === "reason" ? ["reason"] : []),
	},
	{
		re: /^\/api\/bookmarks(?:\/)?$/,
		map: ({ code }) =>
			["invalid-url", "url", "exists", "duplicate"].includes(code) ? ["url"] : [],
	},
	{
		re: /^\/api\/bookmarks\/[^/]+\/update\/?$/,
		map: ({ code }) =>
			["invalid-url", "url", "exists", "duplicate"].includes(code) ? ["url"] : [],
	},
	{
		re: /^\/api\/chat\/messages(?:\/[^/]+(?:\/[^/]+)?)?\/?$/,
		map: ({ code, message }) => {
			const text = lower(message);
			if (["empty", "too_long", "slow", "rate"].includes(code)) return ["text"];
			if (hasAny(text, ["mensaje", "texto"])) return ["text"];
			return [];
		},
	},
	{
		re: /^\/api\/concurso\/kit-request\/?$/,
		map: ({ code }) =>
			code === "empty"
				? ["text"]
				: ["kit", "same", "active", "no-offer"].includes(code)
					? ["kitId"]
					: [],
	},
	{
		re: /^\/api\/concurso\/action\/?$/,
		map: ({ code, message }) => {
			if (code === "empty") return ["text"];
			const text = lower(message);
			if (hasAny(text, ["fecha", "hora", "program"])) return ["at", "publicFrom"];
			if (hasAny(text, ["nombre", "participantes"])) return ["name"];
			if (hasAny(text, ["grupo"])) return ["groups"];
			if (hasAny(text, ["ronda", "minuto"])) return ["roundMinutes", "entryMinutes"];
			return [];
		},
	},
	{ re: /^\/api\/friends\/[^/]+\/?$/, map: () => [] },
	{ re: /^\/api\/invite-requests\/?$/, map: () => [] },
	{ re: /^\/api\/invites\/?$/, map: () => [] },
	{ re: /^\/api\/reports\/?$/, map: ({ code }) => (code === "empty" ? ["title", "description"] : []) },
	{
		re: /^\/api\/admin\/users\/?$/,
		map: ({ code }) => {
			if (["exists", "invalid-user"].includes(code)) return ["username"];
			if (code === "invalid-password") return ["password"];
			if (["invalid-role", "role-conflict"].includes(code)) return ["roles"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/password\/?$/,
		map: ({ code }) => (code === "invalid-password" ? ["password"] : []),
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/role\/?$/,
		map: ({ code }) =>
			["invalid-role", "role-conflict", "self", "last-admin"].includes(code) ? ["roles"] : [],
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/group\/?$/,
		map: ({ code }) => (code === "group-notfound" ? ["group"] : []),
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/block-message\/?$/,
		map: ({ code }) =>
			["notfound", "forbidden"].includes(code) ? [] : ["message"],
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/block-until\/?$/,
		map: ({ code }) => (code === "invalid-date" ? ["until"] : []),
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/sites\/?$/,
		map: ({ code }) => (code === "sites-invalid" ? ["sites"] : []),
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/schedule\/?$/,
		map: ({ code }) =>
			["schedule-invalid", "invalid-schedule"].includes(code) ? ["days", "start", "end"] : [],
	},
	{
		re: /^\/api\/admin\/users\/[^/]+\/notes\/?$/,
		map: ({ code }) => (["notfound", "forbidden"].includes(code) ? [] : ["notes"]),
	},
	{
		re: /^\/api\/admin\/groups\/?$/,
		map: ({ code }) =>
			["group-invalid", "group-exists"].includes(code) ? ["name"] : [],
	},
	{
		re: /^\/api\/admin\/groups\/[^/]+\/rules\/?$/,
		map: ({ code }) => {
			if (code === "sites-invalid") return ["blockedSites", "allowedSites"];
			if (code === "schedule-invalid") return ["days", "start", "end"];
			if (code === "limit-invalid") return ["bandwidthKbps", "maxStreams", "maxConnections"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/groups\/[^/]+\/bulk\/?$/,
		map: ({ code }) => {
			if (code === "bulk-invalid") return ["action"];
			if (code === "group-notfound") return ["group"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/agenda\/import\/?$/,
		map: ({ code }) => (code === "empty" ? ["csv"] : []),
	},
	{
		re: /^\/api\/admin\/announcements\/?$/,
		map: ({ code, message }) => {
			if (code === "empty") return ["title", "html"];
			if (hasAny(lower(message), ["fecha", "visible"])) return ["visibleFrom", "visibleUntil"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/schedules\/?$/,
		map: ({ code }) =>
			code === "invalid-type"
				? ["type"]
				: code === "invalid-range"
					? ["start", "end"]
					: [],
	},
	{
		re: /^\/api\/admin\/templates\/?$/,
		map: ({ code }) =>
			code === "empty" ? ["label", "text"] : code === "exists" ? ["label"] : [],
	},
	{
		re: /^\/api\/admin\/settings\/?$/,
		map: settingsFields,
	},
	{
		re: /^\/api\/admin\/backup\/download\/?$/,
		map: ({ code, message }) => {
			if (code === "password" || lower(message).includes("contraseña")) return ["password"];
			if (code === "notfound" || lower(message).includes("copia no encontrada")) return ["name"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/backup\/restore\/?$/,
		map: ({ code, message }) => {
			const text = lower(message);
			if (code === "confirm" || text.includes("confirmación")) return ["confirm"];
			if (code === "password" || text.includes("contraseña")) return ["password"];
			if (code === "notfound" || text.includes("copia no válida")) return ["name"];
			return [];
		},
	},
	{
		re: /^\/api\/admin\/users\/import\/?$/,
		map: () => ["#users-import-file"],
	},
];

const PATH_RULES = [
	{
		re: /^\/login\/?$/,
		map: ({ code }) =>
			code === "1"
				? fields(["username", "password"], { formAction: "/api/login" })
				: fields([]),
	},
	{
		re: /^\/mfa\/?$/,
		map: () => fields(["code"], { formAction: "/api/login/mfa" }),
	},
	{
		re: /^\/welcome\/?$/,
		map: () => fields(["curso", "letra"], { formAction: "/api/account/group" }),
	},
	{
		re: /^\/invite\/[^/]+\/?$/,
		map: ({ message }) =>
			fields(inviteAcceptFields({ message }), { formAction: "/api/invite/accept" }),
	},
	{
		re: /^\/account\/mfa\/?$/,
		map: () => fields(["code"], { formAction: "/api/account/mfa/enable" }),
	},
	{
		re: /^\/account\/?$/,
		map: ({ code }) => {
			if (["current", "match", "short", "same", "disabled"].includes(code)) {
				return fields(
					code === "current"
						? ["current"]
						: code === "match"
							? ["password", "confirm"]
							: ["password"],
					{ formAction: "/api/account/password" },
				);
			}
			if (code === "mfa-code") {
				return fields(["code"], { formAction: "/api/account/mfa/disable" });
			}
			return fields([]);
		},
	},
	{
		re: /^\/bookmarks\/?$/,
		map: ({ code }) =>
			["invalid-url", "exists"].includes(code)
				? fields(["url"], { formAction: "/api/bookmarks" })
				: fields([]),
	},
	{
		re: /^\/history\/?$/,
		map: ({ code }) =>
			code === "range"
				? fields(["from", "to"], { formAction: "/api/account/history/delete-range" })
				: fields([]),
	},
	{
		re: /^\/agenda\/?$/,
		map: ({ code, message }) =>
			fields(agendaFields({ code, message }), { formAction: "/api/agenda" }),
	},
	{
		re: /^\/reports\/?$/,
		map: ({ code }) =>
			code === "empty"
				? fields(["title", "description"], { formAction: "/api/reports" })
				: fields([]),
	},
	{
		re: /^\/(?:design|pentest|qa)\/?$/,
		map: ({ code }) =>
			code === "empty"
				? fields(["title", "description"], { formAction: "/api/reports" })
				: fields([]),
	},
	{
		re: /^\/admin\/?$/,
		map: ({ code }) => {
			if (["exists", "invalid-user"].includes(code)) {
				return fields(["username"], { formAction: "/api/admin/users" });
			}
			if (code === "invalid-password") {
				return fields(["password"], { formAction: "/api/admin/users" });
			}
			if (["invalid-role", "role-conflict"].includes(code)) {
				return fields(["roles"]);
			}
			if (["group-invalid", "group-exists"].includes(code)) {
				return fields(["name"], { formAction: "/api/admin/groups" });
			}
			return fields([]);
		},
	},
	{
		re: /^\/admin\/settings\/?$/,
		map: ({ message }) =>
			fields(settingsFields({ message }), { formAction: "/api/admin/settings" }),
	},
	{
		re: /^\/admin\/announcements\/?$/,
		map: ({ code }) =>
			code === "empty"
				? fields(["title", "html"], { formAction: "/api/admin/announcements" })
				: fields([]),
	},
	{
		re: /^\/admin\/system\/?$/,
		map: ({ code, message }) => {
			const text = lower(message);
			if (code === "restore-confirm" || text.includes("confirmación")) {
				return fields(["confirm"]);
			}
			if (
				code === "restore-password" ||
				code === "download-password" ||
				text.includes("contraseña")
			) {
				return fields(["password"]);
			}
			if (code === "restore-invalid" || text.includes("copia no válida")) {
				return fields(["name"]);
			}
			return fields([]);
		},
	},
	{
		re: /^\/admin\/schedules\/?$/,
		map: ({ code }) =>
			code === "invalid-range"
				? fields(["start", "end"], { formAction: "/api/admin/schedules" })
				: code === "invalid-type"
					? fields(["type"], { formAction: "/api/admin/schedules" })
					: fields([]),
	},
	{
		re: /^\/admin\/templates\/?$/,
		map: ({ code }) =>
			code === "empty"
				? fields(["label", "text"], { formAction: "/api/admin/templates" })
				: code === "exists"
					? fields(["label"], { formAction: "/api/admin/templates" })
					: fields([]),
	},
];

const EXACT_CODE_FIELDS = {
	url: ["url"],
	description: ["description"],
	title: ["title"],
	subject: ["subject"],
	text: ["text"],
	code: ["code"],
	group: ["group"],
	name: ["name"],
	date: ["dueDate"],
	file: ["file"],
};

function heuristicFields(message) {
	const text = lower(message);
	if (!text) return [];
	if (EXACT_CODE_FIELDS[text]) return EXACT_CODE_FIELDS[text];
	const out = [];
	if (hasAny(text, ["usuario", "nombre de usuario"]) && hasAny(text, ["existe", "válido", "caracteres", "nombre"])) {
		out.push("username");
	}
	if (text.includes("contraseña")) {
		if (text.includes("actual")) out.push("current");
		if (text.includes("coinciden")) out.push("password", "confirm");
		else out.push("password");
	}
	if (text.includes("código")) out.push("code");
	if (hasAny(text, ["curso", "letra"])) out.push("curso", "letra");
	if (text.includes("título")) out.push("title");
	if (text.includes("descripción")) out.push("description");
	if (text.includes("asignatura")) out.push("subject");
	if (text.includes("fecha")) {
		if (text.includes("fin") || text.includes("hasta")) out.push("end", "to", "visibleUntil", "until");
		else if (text.includes("inicio") || text.includes("desde")) out.push("start", "from", "visibleFrom");
		else out.push("dueDate", "date");
	}
	if (text.includes("hora")) out.push("dueTime", "start", "end");
	if (hasAny(text, ["enlace", "url", "dirección"])) out.push("url", "link");
	if (text.includes("grupo")) out.push("group", "name");
	if (hasAny(text, ["sitio", "dominio"])) out.push("blockedSites", "allowedSites", "sites");
	if (hasAny(text, ["motivo", "razón"])) out.push("reason");
	if (text.includes("mensaje")) out.push("message", "text");
	if (text.includes("rol")) out.push("roles");
	if (hasAny(text, ["archivo", "audio", "foto", "imagen"])) out.push("audio", "file", "image");
	if (text.includes("csv")) out.push("csv");
	if (text.includes("nota")) out.push("notes");
	if (hasAny(text, ["horario", "día", "dias"])) out.push("days", "start", "end");
	if (hasAny(text, ["etiqueta", "plantilla"])) out.push("label", "text");
	if (text.includes("mensaje") && text.includes("bienvenida")) out.push("chatWelcome");
	if (text.includes("documento") || text.includes("archivo")) out.push("file");
	return [...new Set(out)];
}

function runRules(rules, ctx, target) {
	for (const rule of rules) {
		if (!rule.re.test(target)) continue;
		const result = rule.map(ctx);
		if (Array.isArray(result)) return fields(result);
		const plan = fields(result.fields || [], result);
		if (plan.formAction || plan.fields.length) return plan;
	}
	return null;
}

export function inferErrorFields({ action = "", path = "", code = "", message = "", status = 0 } = {}) {
	if (/^\/api\/screen(?:\/|$)/.test(clean(action || path))) return fields([]);
	const ctx = {
		action: clean(action),
		path: clean(path),
		code: clean(code),
		message: clean(message),
		status: Number(status) || 0,
	};
	let plan = null;
	if (ctx.action) plan = runRules(ACTION_RULES, ctx, ctx.action);
	if (!plan && ctx.path) plan = runRules(PATH_RULES, ctx, ctx.path);
	if (plan) {
		if (!plan.fields.length && !plan.formAction) {
			const extra = heuristicFields(ctx.message);
			if (extra.length) plan = fields(extra, { formAction: plan.formAction || "" });
		}
		if (ctx.action && !plan.formAction) plan.formAction = "";
		return plan;
	}
	const heuristic = heuristicFields(ctx.message);
	return fields(heuristic);
}

export function isErrorQueryCode(value) {
	const text = clean(value);
	return Boolean(text) && text.length <= 200 && !/[\r\n]/.test(text);
}
