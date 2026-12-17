import { inferErrorFields } from "/form-error-rules.js?v=20261216b";

const FRIENDLY_MESSAGES = {
	"invalid-url": "La URL no es válida. Escribe una dirección http(s) completa.",
	url: "La URL no es válida.",
	link: "El enlace debe empezar por http:// o https://.",
	"invalid-user": "Usuario no válido. Usa entre 3 y 32 letras, números, punto, guion o guion bajo.",
	"invalid-password": "La contraseña debe tener entre 8 y 128 caracteres.",
	password: "La contraseña no es correcta.",
	current: "La contraseña actual no es correcta.",
	match: "Las contraseñas no coinciden.",
	short: "La contraseña nueva debe tener entre 8 y 128 caracteres.",
	same: "La contraseña nueva debe ser distinta de la actual.",
	code: "El código no es válido.",
	"mfa-code": "El código MFA no es válido.",
	empty: "Revisa los campos obligatorios: faltan datos.",
	title: "Escribe un título.",
	description: "Escribe una descripción.",
	subject: "Escribe una asignatura.",
	date: "Elige una fecha válida.",
	"date-future": "La fecha es demasiado lejana.",
	reason: "Explica brevemente el motivo (mínimo 4 caracteres).",
	file: "Falta el archivo.",
	"no-file": "Selecciona un archivo.",
	text: "Escribe un poco más de texto.",
	too_long: "El texto es demasiado largo.",
	exists: "Ese valor ya existe.",
	"invalid-type": "El tipo no es válido.",
	"invalid-range": "El rango no es válido: la fecha de fin debe ser posterior al inicio.",
	"sites-invalid": "Revisa los sitios: hay alguna entrada no válida.",
	"schedule-invalid": "Revisa el horario: elige días y horas válidas.",
	"limit-invalid": "Revisa los límites: algún valor está fuera de rango.",
	"group-invalid": "Escribe un nombre de grupo válido.",
	"group-exists": "Ya existe un grupo con ese nombre.",
	"invalid-role": "Elige al menos un rol válido.",
	"role-conflict": "Un usuario no puede ser moderador y administrador a la vez.",
};

const IGNORE_PATHS = [
	/^\/api\/chat\/(?:read|presence|typing|notifications)\/?$/,
	/^\/api\/usage(?:\/|$)/,
	/^\/api\/announcements\/seen\/?$/,
	/^\/api\/account\/theme\/?$/,
	/^\/api\/screen(?:\/|$)/,
	/^\/api\/eaglercraft(?:\/|$)/,
	/^\/api\/lang\/?$/,
	/^\/api\/me\/?$/,
	/^\/api\/config\/?$/,
	/^\/api\/shortcuts\/?$/,
	/^\/api\/wisp-token\/?$/,
];

let clientFieldCounter = 0;
let lastForm = null;
let lastControl = null;
let lastActionAt = 0;

function isFieldControl(element) {
	return (
		element instanceof HTMLElement &&
		["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName)
	);
}

function friendlyMessage(plan, data) {
	const supplied =
		typeof data?.message === "string" ? data.message.trim() : "";
	if (supplied) return supplied;
	const code = typeof data?.error === "string" ? data.error : "";
	if (code && /\s/.test(code) && code.length > 8) return code;
	if (code && FRIENDLY_MESSAGES[code]) return FRIENDLY_MESSAGES[code];
	return "Revisa los campos marcados.";
}

function syncCustomSelect(control) {
	if (!(control instanceof HTMLSelectElement)) return;
	const wrapper = control.closest(".cselect");
	if (!wrapper) return;
	const invalid = control.getAttribute("aria-invalid") === "true";
	wrapper.classList.toggle("has-error", invalid);
	const button = wrapper.querySelector(".cselect-button");
	if (button) {
		if (invalid) button.setAttribute("aria-invalid", "true");
		else button.removeAttribute("aria-invalid");
	}
}

function fieldErrorIdFor(control) {
	const described = String(control.getAttribute("aria-describedby") || "")
		.split(/\s+/)
		.filter(Boolean);
	for (const id of described) {
		const el = document.getElementById(id);
		if (el && el.classList.contains("field-error")) return id;
	}
	return "";
}

function removeErrorElementById(id) {
	if (!id) return;
	const el = document.getElementById(id);
	if (!el || !el.classList.contains("field-error")) return;
	// No borrar el error si otro control del mismo grupo sigue apuntando a él.
	const stillUsed = [...document.querySelectorAll('[aria-describedby]')].some((node) => {
		if (node === el) return false;
		return String(node.getAttribute("aria-describedby") || "")
			.split(/\s+/)
			.includes(id) && !node.classList.contains("field-invalid");
	});
	if (!stillUsed) el.remove();
}

function clearControlError(control) {
	if (!(control instanceof HTMLElement)) return;
	const id = fieldErrorIdFor(control);
	const described = String(control.getAttribute("aria-describedby") || "")
		.split(/\s+/)
		.filter((token) => token && token !== id);
	if (described.length) control.setAttribute("aria-describedby", described.join(" "));
	else control.removeAttribute("aria-describedby");
	control.classList.remove("field-invalid");
	control.removeAttribute("aria-invalid");
	syncCustomSelect(control);
	const form = control.form || control.closest("form");
	if (form && !form.querySelector(".field-invalid")) form.classList.remove("form-has-error");
	if (id) {
		const errorEl = document.getElementById(id);
		if (errorEl?.classList.contains("field-error")) {
			const scope =
				control.closest("form, dialog, section, .card") || document;
			const peerInvalid = [...scope.querySelectorAll(".field-invalid")].some(
				(node) =>
					node !== control &&
					String(node.getAttribute("aria-describedby") || "")
						.split(/\s+/)
						.includes(id),
			);
			if (!peerInvalid) errorEl.remove();
		}
	}
	// Si había un resumen de error de API en el mismo formulario, lo dejamos
	// hasta el siguiente envío; el campo ya deja de estar marcado.
}

function placeFieldError(control, errorEl) {
	const groupName = control.getAttribute("name");
	const scope = control.closest("form, dialog, section, .card") || document;
	let peers = [];
	if (groupName) {
		peers = [...scope.querySelectorAll('[aria-invalid="true"]')].filter(
			(node) => node.getAttribute("name") === groupName,
		);
	}
	const isCheck =
		control.type === "checkbox" ||
		control.type === "radio" ||
		peers.length > 1;
	const mark = (node) => {
		node.classList.add("field-invalid");
		node.setAttribute("aria-invalid", "true");
		node.setAttribute("aria-describedby", errorEl.id);
		syncCustomSelect(node);
	};
	if (isCheck) {
		for (const peer of peers.length ? peers : [control]) mark(peer);
		const label = control.closest("label");
		if (label?.parentElement) {
			label.parentElement.insertBefore(errorEl, label.nextSibling);
			return;
		}
		control.parentElement?.insertBefore(errorEl, control.nextSibling);
		return;
	}
	mark(control);
	const cselect = control.closest(".cselect");
	if (cselect?.parentElement) {
		cselect.parentElement.insertBefore(errorEl, cselect.nextSibling);
		return;
	}
	const row = control.closest(
		".pw-row, .vault-password-row, .link-row, .tool-inline, .group-picker > div",
	);
	if (row?.parentElement) {
		row.parentElement.insertBefore(errorEl, row.nextSibling);
		return;
	}
	const composer = control.closest(".chat-composer");
	if (composer?.parentElement) {
		composer.parentElement.insertBefore(errorEl, composer.nextSibling);
		return;
	}
	control.parentElement?.insertBefore(errorEl, control.nextSibling);
}

function ensureFieldError(control, message, fieldName = "") {
	if (!isFieldControl(control)) return null;
	if (control.disabled) return null;
	if (control.tagName === "INPUT" && control.type === "hidden") return null;
	const existingId = fieldErrorIdFor(control);
	const errorId = existingId || `client-fe-${++clientFieldCounter}`;
	const existing = existingId ? document.getElementById(existingId) : null;
	const errorEl = existing || document.createElement("p");
	errorEl.id = errorId;
	errorEl.className = "field-error";
	errorEl.setAttribute("role", "alert");
	if (fieldName) errorEl.dataset.fieldErrorFor = fieldName;
	errorEl.textContent = message;
	if (!existing || existing.textContent !== message) {
		// Reinsertar para que quede junto al campo correcto.
		errorEl.remove();
	}
	placeFieldError(control, errorEl);
	const form = control.form || control.closest("form");
	if (form) form.classList.add("form-has-error");
	return errorEl;
}

function validityMessage(control) {
	const v = control.validity;
	if (!v) return "Revisa este campo.";
	if (v.valueMissing) return "Este campo es obligatorio.";
	if (v.typeMismatch) return "El formato no es válido.";
	if (v.patternMismatch) return "Revisa el formato de este campo.";
	if (v.tooShort) return `Escribe al menos ${control.minLength} caracteres.`;
	if (v.tooLong) return `Máximo ${control.maxLength} caracteres.`;
	if (v.rangeUnderflow) return `El valor mínimo es ${control.min}.`;
	if (v.rangeOverflow) return `El valor máximo es ${control.max}.`;
	if (v.stepMismatch) return "El valor no es válido.";
	if (v.badInput) return "Escribe un valor válido.";
	return "Revisa este campo.";
}

function handleNativeInvalid(event) {
	const control = event.target;
	if (!isFieldControl(control) || control.disabled) return;
	const existing = fieldErrorIdFor(control);
	const message = existing
		? document.getElementById(existing)?.textContent || validityMessage(control)
		: validityMessage(control);
	ensureFieldError(control, message);
}

function revealErrors() {
	const nodes = document.querySelectorAll(
		'.field-error, .form-error-summary, [aria-invalid="true"]',
	);
	for (const node of nodes) {
		let details = node.closest("details:not([open])");
		while (details) {
			details.open = true;
			details = details.parentElement?.closest("details:not([open])") || null;
		}
	}
}

function normalizeServerErrors() {
	revealErrors();
	document.querySelectorAll(".field-error[data-field-error-for]").forEach((errorEl) => {
		const id = errorEl.id;
		if (!id) return;
		const control = document.querySelector(
			`[aria-describedby~="${CSS.escape(id)}"]`,
		);
		if (control) {
			placeFieldError(control, errorEl);
			syncCustomSelect(control);
		}
	});
}

function focusFirstInvalid() {
	const candidates = [
		...document.querySelectorAll(
			'.field-invalid, [aria-invalid="true"]',
		),
	].filter((element) => {
		if (!(element instanceof HTMLElement)) return false;
		if (element.closest("[hidden]")) return false;
		if (element.tagName === "INPUT" && element.type === "hidden") return false;
		const rects = element.getClientRects();
		return rects.length > 0 || element.tagName === "SELECT";
	});
	const first = candidates[0];
	if (!first) return;
	const target =
		first.closest(".cselect")?.querySelector(".cselect-button") || first;
	try {
		target.focus({ preventScroll: true });
	} catch {}
	const wrapper = first.closest(".cselect") || first;
	try {
		wrapper.scrollIntoView({ block: "center", inline: "nearest" });
	} catch {
		wrapper.scrollIntoView();
	}
}

function hasVisibleError(scope) {
	const root = scope instanceof Element || scope instanceof Document ? scope : document;
	if (root.querySelector(".field-error:not([hidden])")) return true;
	const errors = root.querySelectorAll(
		'.msg.error:not([hidden]), [role="alert"]:not([hidden]), .form-error-summary:not([hidden]), .lf-server-error',
	);
	for (const el of errors) {
		if (el === document.body) continue;
		if (el.textContent?.trim()) return true;
	}
	const importResult = document.getElementById("users-import-result");
	if (
		importResult &&
		!importResult.hidden &&
		importResult.style.display !== "none" &&
		importResult.textContent?.trim()
	) {
		return true;
	}
	for (const selector of [
		"#bookmark-error",
		"#page-report-status",
		"#blocked-request-msg",
		"#pw-vault-status",
		"#push-status",
	]) {
		const el = document.querySelector(selector);
		if (!el || el.closest("[hidden]")) continue;
		if (el.textContent?.trim()) return true;
	}
	return false;
}

function showApiSummary(scope, message) {
	const root =
		scope?.closest?.("form, dialog, .card, section") ||
		(scope instanceof HTMLElement ? scope : null) ||
		document.querySelector("main") ||
		document.body;
	root.querySelectorAll(".form-error-summary.api-error").forEach((el) => el.remove());
	const summary = document.createElement("div");
	summary.className = "form-error-summary api-error";
	summary.setAttribute("role", "alert");
	const mark = document.createElement("span");
	mark.className = "form-error-mark";
	mark.setAttribute("aria-hidden", "true");
	mark.textContent = "!";
	const text = document.createElement("span");
	text.textContent = message;
	summary.append(mark, text);
	root.prepend(summary);
}

const FIELD_ID_ALIASES = {
	url: ["bookmark-url", "page-report-url", "report-url"],
	label: ["bookmark-label"],
	title: ["vault-entry-title", "report-title", "announcement-title"],
	description: ["page-report-description", "report-description"],
	notes: ["vault-entry-notes"],
};

function resolveControls(scope, field) {
	if (!field) return [];
	if (String(field).startsWith("#")) {
		const el = document.getElementById(String(field).slice(1));
		return el && isFieldControl(el) ? [el] : [];
	}
	const root =
		scope instanceof HTMLElement && scope.matches("form, dialog") ? scope : scope || document;
	const usable = (control) =>
		control &&
		isFieldControl(control) &&
		control.type !== "hidden" &&
		!control.disabled &&
		!control.closest("[hidden]");
	try {
		let controls = [
			...root.querySelectorAll(
				`input[name="${CSS.escape(field)}"], select[name="${CSS.escape(field)}"], textarea[name="${CSS.escape(field)}"]`,
			),
		].filter(usable);
		if (!controls.length) {
			const byId = [field, ...(FIELD_ID_ALIASES[field] || [])];
			for (const id of byId) {
				const el = document.getElementById(id);
				if (!el) continue;
				if (scope instanceof Element && !scope.contains(el)) continue;
				if (usable(el)) {
					controls = [el];
					break;
				}
			}
		}
		if (!controls.length) {
			const byId = [field, ...(FIELD_ID_ALIASES[field] || [])];
			for (const id of byId) {
				const el = document.getElementById(id);
				if (el && usable(el)) {
					controls = [el];
					break;
				}
			}
		}
		return controls;
	} catch {
		return [];
	}
}

function findScopeForRequest(meta, pathname) {
	if (meta.form && meta.form.isConnected) {
		try {
			const actionPath = new URL(meta.form.action || "", location.href).pathname;
			if (actionPath === pathname) return meta.form;
		} catch {}
	}
	const matchingForms = [...document.querySelectorAll("form[action]")].filter((form) => {
		try {
			return new URL(form.action, location.href).pathname === pathname;
		} catch {
			return false;
		}
	});
	if (meta.form && meta.form.isConnected && !matchingForms.length) return meta.form;
	if (matchingForms.length) return matchingForms[0];
	if (meta.control instanceof Element && meta.control.isConnected) {
		const container = meta.control.closest(
			"dialog[open], form, .vault-shell, .settings-block, .card, section",
		);
		if (container) return container;
	}
	return document.querySelector("dialog[open]") || document;
}

function handleApiError(meta, status, data) {
	const plan = inferErrorFields({
		action: meta.pathname,
		path: location.pathname,
		code: typeof data?.error === "string" ? data.error : "",
		message:
			(typeof data?.message === "string" && data.message) ||
			(typeof data?.error === "string" ? data.error : ""),
		status,
	});
	const fields = Array.isArray(data?.fields) && data.fields.length
		? data.fields
		: data?.field
			? [String(data.field)]
			: plan.fields || [];
	const message = friendlyMessage(plan, data);
	const scope = findScopeForRequest(meta, meta.pathname);
	const markedControls = [];
	const seenGroups = new Set();

	for (const field of fields) {
		const controls = resolveControls(scope, field);
		if (!controls.length) continue;
		const visible = controls.filter(
			(control) => !control.closest("[hidden]") && !control.hidden,
		);
		const target = visible[0] || controls[0];
		const groupKey = `${field}:${target.form?.action || ""}`;
		if (seenGroups.has(groupKey)) continue;
		seenGroups.add(groupKey);
		for (const control of controls) {
			control.classList.add("field-invalid");
			control.setAttribute("aria-invalid", "true");
		}
		ensureFieldError(target, message, field);
		for (const control of controls) syncCustomSelect(control);
		markedControls.push(target);
	}

	if (markedControls.length) {
		const focusable = markedControls.find(
			(control) =>
				!(control.type === "hidden") &&
				!control.closest("[hidden]") &&
				(control.getClientRects().length > 0 || control.tagName === "SELECT"),
		);
		if (focusable) {
			const target =
				focusable.closest(".cselect")?.querySelector(".cselect-button") ||
				focusable;
			try {
				target.focus({ preventScroll: true });
			} catch {}
			try {
				(focusable.closest(".cselect") || focusable).scrollIntoView({
					block: "center",
					inline: "nearest",
				});
			} catch {}
		}
		return;
	}

	// Sin campo identificable: esperamos un instante a que el propio cliente
	// pinte su aviso y, solo si no lo hace, añadimos un resumen claro.
	setTimeout(() => {
		if (hasVisibleError(scope)) return;
		showApiSummary(scope, message);
	}, 60);
}

function shouldSurface(meta, status) {
	if (status === 401) return false;
	if (!["POST", "PUT", "PATCH", "DELETE"].includes(meta.method)) return false;
	if (IGNORE_PATHS.some((pattern) => pattern.test(meta.pathname))) return false;
	if (!meta.recent) return false;
	return true;
}

function captureRequestMeta(input, init = {}) {
	const rawUrl =
		typeof input === "string" || input instanceof URL
			? String(input)
			: input?.url || location.href;
	let url;
	try {
		url = new URL(rawUrl, location.href);
	} catch {
		url = new URL(location.href);
	}
	const method = String(
		init.method || (input instanceof Request ? input.method : "GET") || "GET",
	).toUpperCase();
	const recent = Date.now() - lastActionAt < 20000;
	const form =
		lastForm && lastForm.isConnected && recent
			? lastForm
			: document.querySelector("dialog[open] form") || null;
	const control =
		lastControl && lastControl.isConnected && recent ? lastControl : null;
	return {
		url,
		pathname: url.pathname,
		method,
		form,
		control,
		recent,
		at: Date.now(),
	};
}

export function installFormErrors() {
	if (window.__proxyFormErrorsInstalled) return;
	window.__proxyFormErrorsInstalled = true;

	document.addEventListener(
		"submit",
		(event) => {
			const form = event.target;
			if (!(form instanceof HTMLFormElement)) return;
			lastForm = form;
			lastControl = event.submitter || form;
			lastActionAt = Date.now();
		},
		true,
	);

	document.addEventListener(
		"click",
		(event) => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			const control = target.closest(
				'button, input[type="submit"], input[type="button"], input[type="file"]',
			);
			if (!control) return;
			lastControl = control;
			lastForm = control.form || control.closest("form") || null;
			lastActionAt = Date.now();
		},
		true,
	);

	document.addEventListener(
		"change",
		(event) => {
			const control = event.target;
			if (!isFieldControl(control)) return;
			if (control.getAttribute("aria-invalid") === "true") {
				clearControlError(control);
			}
			if (control.type === "file") {
				lastControl = control;
				lastForm = control.form || control.closest("form") || null;
				lastActionAt = Date.now();
			}
		},
		true,
	);

	document.addEventListener(
		"input",
		(event) => {
			const control = event.target;
			if (isFieldControl(control) && control.getAttribute("aria-invalid") === "true") {
				clearControlError(control);
			}
		},
		true,
	);

	document.addEventListener("invalid", handleNativeInvalid, true);

	const originalFetch = window.fetch.bind(window);
	window.fetch = async function proxyFormFetch(input, init) {
		const meta = captureRequestMeta(input, init || {});
		const response = await originalFetch(input, init);
		if (
			response &&
			response.status >= 400 &&
			response.status < 500 &&
			shouldSurface(meta, response.status)
		) {
			const clone = response.clone();
			clone
				.text()
				.then((text) => {
					let data = {};
					if (text) {
						try {
							data = JSON.parse(text);
						} catch {
							if (!text.trim().startsWith("<") && text.length <= 600) {
								data = { message: text.trim() };
							}
						}
					}
					if (!data || typeof data !== "object") data = {};
					handleApiError(meta, response.status, data);
				})
				.catch(() => {
					handleApiError(meta, response.status, {});
				});
		}
		return response;
	};

	const start = () => {
		revealErrors();
		normalizeServerErrors();
		requestAnimationFrame(() => {
			normalizeServerErrors();
			focusFirstInvalid();
		});
		setTimeout(() => {
			normalizeServerErrors();
			focusFirstInvalid();
		}, 120);
	};
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", start, { once: true });
	} else {
		start();
	}
}

installFormErrors();
