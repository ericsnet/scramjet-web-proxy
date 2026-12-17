import {
	inferErrorFields,
	isErrorQueryCode,
} from "./public/form-error-rules.js";

const HINT_COOKIE = "pw_form_hint";
const HINT_MAX_AGE = 90;
const CONTEXT_KEYS = ["action", "requestId", "id", "kind", "type", "target"];

function clean(value) {
	return String(value ?? "").trim();
}

function escapeHtml(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function decodeHtml(value) {
	return String(value ?? "")
		.replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
			try {
				return String.fromCodePoint(Number.parseInt(hex, 16));
			} catch {
				return "";
			}
		})
		.replace(/&#(\d+);/g, (_, num) => {
			try {
				return String.fromCodePoint(Number.parseInt(num, 10));
			} catch {
				return "";
			}
		})
		.replaceAll("&quot;", '"')
		.replaceAll("&#39;", "'")
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&nbsp;", " ")
		.replaceAll("&amp;", "&");
}

function stripTags(value) {
	return decodeHtml(String(value ?? "").replace(/<[^>]*>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}

function readCookie(req, name) {
	for (const part of String(req.headers.cookie || "").split(";")) {
		const index = part.indexOf("=");
		if (index < 0) continue;
		if (part.slice(0, index).trim() !== name) continue;
		const raw = part.slice(index + 1).trim();
		try {
			return decodeURIComponent(raw);
		} catch {
			return raw;
		}
	}
	return "";
}

function isSecure(req) {
	return process.env.COOKIE_SECURE !== "0" || !!req.secure;
}

function addCookie(req, res, cookie) {
	try {
		res.append("Set-Cookie", cookie);
	} catch {
		res.setHeader("Set-Cookie", cookie);
	}
}

function setHintCookie(req, res, payload) {
	let encoded = "";
	try {
		encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
	} catch {
		return;
	}
	addCookie(
		req,
		res,
		`${HINT_COOKIE}=${encodeURIComponent(encoded)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${HINT_MAX_AGE}${isSecure(req) ? "; Secure" : ""}`,
	);
}

function clearHintCookie(req, res) {
	addCookie(
		req,
		res,
		`${HINT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(req) ? "; Secure" : ""}`,
	);
}

function readHint(req) {
	const raw = readCookie(req, HINT_COOKIE);
	if (!raw) return null;
	try {
		const data = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
		if (!data || typeof data !== "object") return null;
		const action = clean(data.a);
		if (!action.startsWith("/") || /[\r\n]/.test(action)) return null;
		const context = {};
		if (data.c && typeof data.c === "object") {
			for (const key of CONTEXT_KEYS) {
				const value = clean(data.c[key]);
				if (value && value.length <= 140) context[key] = value;
			}
		}
		return {
			action,
			context,
			error: clean(data.e).slice(0, 200),
		};
	} catch {
		return null;
	}
}

function contextFromBody(body) {
	const out = {};
	if (!body || typeof body !== "object") return out;
	for (const key of CONTEXT_KEYS) {
		const value = clean(body[key]);
		if (value && value.length <= 140) out[key] = value;
	}
	return out;
}

export function extractErrorMessage(html) {
	const patterns = [
		/<p\b[^>]*class="[^"]*\bmsg\s+error\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
		/<p\b[^>]*class="[^"]*\bform-error-summary\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
		/<div\b[^>]*class="[^"]*\bform-error-summary\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
	];
	for (const pattern of patterns) {
		const match = String(html || "").match(pattern);
		if (match) {
			const text = stripTags(match[1]);
			if (text) return text;
		}
	}
	return "";
}

function attrsOf(tag) {
	const attrs = {};
	const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
	let match;
	while ((match = re.exec(tag))) {
		attrs[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? "");
	}
	return attrs;
}

function openingTag(formHtml) {
	const end = formHtml.indexOf(">");
	return end >= 0 ? formHtml.slice(0, end + 1) : formHtml;
}

function formAction(formHtml) {
	const tag = openingTag(formHtml);
	return attrsOf(tag).action || "";
}

function normalizeAction(value) {
	const cleanValue = clean(value);
	if (!cleanValue) return "";
	try {
		return decodeURIComponent(cleanValue);
	} catch {
		return cleanValue;
	}
}

function sameAction(left, right) {
	const a = normalizeAction(left);
	const b = normalizeAction(right);
	if (!a || !b) return false;
	if (a === b) return true;
	// Las rutas con parámetros pueden llegar codificadas de forma distinta
	// (p. ej. espacios o acentos en nombres de usuario), pero el resto coincide.
	return a.toLowerCase() === b.toLowerCase();
}

function formMatchesContext(formHtml, context) {
	const keys = Object.keys(context || {});
	if (!keys.length) return true;
	const fields = new Map();
	const tagRe = /<(?:input|select|textarea)\b[^>]*>/gi;
	let match;
	while ((match = tagRe.exec(formHtml))) {
		const attrs = attrsOf(match[0]);
		const name = attrs.name;
		if (!name) continue;
		if (attrs.type === "hidden" || attrs.value !== undefined) {
			if (!fields.has(name)) fields.set(name, []);
			fields.get(name).push(attrs.value ?? "");
		}
	}
	for (const key of keys) {
		const values = fields.get(key);
		if (!values || !values.includes(context[key])) return false;
	}
	return true;
}

function formHasControl(formHtml, field) {
	if (!field) return false;
	if (field.startsWith("#")) {
		return new RegExp(`\\bid="${field.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "i").test(
			formHtml,
		);
	}
	const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`<(?:input|select|textarea)\\b[^>]*\\bname="${escaped}"[^>]*>`, "i").test(
		formHtml,
	);
}

function insertAfterTag(html, tag, insertion) {
	return `${html.slice(0, tag.end)}${insertion}${html.slice(tag.end)}`;
}

function markControlTag(tagText, describedBy) {
	const attrs = attrsOf(tagText);
	let out = tagText;
	if (!/aria-invalid=/i.test(out)) {
		out = out.replace(/\s*\/?>$/, (closing) => ` aria-invalid="true"${closing}`);
	}
	const classMatch = out.match(/\bclass="([^"]*)"/i);
	if (classMatch) {
		const classes = classMatch[1].split(/\s+/).filter(Boolean);
		if (!classes.includes("field-invalid")) classes.push("field-invalid");
		out = out.replace(/\bclass="[^"]*"/i, `class="${classes.join(" ")}"`);
	} else {
		out = out.replace(/^<([a-zA-Z0-9-]+)/, `<$1 class="field-invalid"`);
	}
	if (describedBy && !/aria-describedby=/i.test(out)) {
		out = out.replace(/\s*\/?>$/, (closing) => ` aria-describedby="${describedBy}"${closing}`);
	}
	return out;
}

function removeExistingErrorsFor(html, field) {
	const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return html.replace(
		new RegExp(
			`<p\\b[^>]*class="[^"]*\\bfield-error\\b[^"]*"[^>]*data-field-error-for="${escaped}"[^>]*>[\\s\\S]*?<\\/p>`,
			"gi",
		),
		"",
	);
}

function decorateForm(formHtml, plan, message, formIndex, formCount) {
	let html = formHtml;
	const summaryText = message || "Revisa los campos marcados.";
	const fields = Array.isArray(plan.fields) ? plan.fields : [];
	let marked = 0;

	for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 1) {
		const field = fields[fieldIndex];
		if (!field) continue;
		const errorId = `fe-${formIndex}-${fieldIndex}-${String(field).replace(/[^a-zA-Z0-9_-]/g, "") || "campo"}`;
		const fieldMessage = plan.fieldMessage || summaryText;
		html = removeExistingErrorsFor(html, field);

		const controlRe = field.startsWith("#")
			? new RegExp(
					`<(?:input|select|textarea|button)\\b[^>]*\\bid="${field.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`,
					"gi",
				)
			: new RegExp(
					`<(?:input|select|textarea)\\b[^>]*\\bname="${field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`,
					"gi",
				);

		const matches = [];
		let match;
		while ((match = controlRe.exec(html))) {
			const attrs = attrsOf(match[0]);
			if (attrs.type === "hidden") continue;
			if (attrs.disabled !== undefined && attrs.disabled !== "") continue;
			matches.push({
				start: match.index,
				end: match.index + match[0].length,
				text: match[0],
				attrs,
			});
		}
		if (!matches.length) continue;

		const isGroup =
			matches.length > 1 || ["checkbox", "radio"].includes(matches[0].attrs.type || "");
		const insertion = `<p class="field-error" id="${errorId}" data-field-error-for="${escapeHtml(field)}" role="alert">${escapeHtml(fieldMessage)}</p>`;

		let insertionPos = matches[matches.length - 1].end;
		if (isGroup) {
			const tail = html.slice(insertionPos, insertionPos + 500);
			const closeLabel = tail.indexOf("</label>");
			if (closeLabel >= 0) {
				insertionPos += closeLabel + "</label>".length;
			} else {
				const closeFieldset = tail.indexOf("</fieldset>");
				if (closeFieldset >= 0) {
					insertionPos += closeFieldset + "</fieldset>".length;
				}
			}
		}
		for (let i = matches.length - 1; i >= 0; i -= 1) {
			const control = matches[i];
			const replacement = markControlTag(control.text, errorId);
			html =
				html.slice(0, control.start) + replacement + html.slice(control.end);
			if (control.start < insertionPos) {
				insertionPos += replacement.length - control.text.length;
			}
		}
		html =
			html.slice(0, insertionPos) + insertion + html.slice(insertionPos);
		marked += 1;
	}

	const opening = openingTag(html);
	let updatedOpening = opening;
	if (!/\bclass="/i.test(updatedOpening)) {
		updatedOpening = updatedOpening.replace(/^<form\b/i, '<form class="form-has-error"');
	} else {
		updatedOpening = updatedOpening.replace(/\bclass="([^"]*)"/i, (m, classes) => {
			if (classes.split(/\s+/).includes("form-has-error")) return m;
			return `class="${`${classes} form-has-error`.trim()}"`;
		});
	}
	if (!/data-form-error=/i.test(updatedOpening)) {
		updatedOpening = updatedOpening.replace(/>$/, ' data-form-error="1">');
	}
	html = updatedOpening + html.slice(opening.length);

	if (!marked) {
		const summary = `<div class="form-error-summary" role="alert"><span class="form-error-mark" aria-hidden="true">!</span><span>${escapeHtml(summaryText)}</span></div>`;
		html = openingTag(html) + summary + html.slice(openingTag(html).length);
	} else if (plan.formSummary) {
		const summary = `<div class="form-error-summary" role="alert"><span class="form-error-mark" aria-hidden="true">!</span><span>${escapeHtml(plan.formSummary)}</span></div>`;
		html = openingTag(html) + summary + html.slice(openingTag(html).length);
	}
	return { html, marked };
}
function decorateErrorHtml(html, { action = "", path = "", code = "", message = "", status = 0, context = {} } = {}) {
	if (!html || typeof html !== "string") return html;
	const text = clean(message) || extractErrorMessage(html);
	if (!text && status < 400) return html;
	const plan = inferErrorFields({ action, path, code, message: text, status });
	const formRe = /<form\b[^>]*>[\s\S]*?<\/form>/gi;
	const forms = [];
	let match;
	while ((match = formRe.exec(html))) {
		const htmlText = match[0];
		forms.push({
			start: match.index,
			end: match.index + htmlText.length,
			html: htmlText,
			action: formAction(htmlText),
		});
	}
	if (!forms.length) return html;

	const postForms = forms.filter((form) => /\bmethod="post"/i.test(openingTag(form.html)));
	const hintAction = clean(action);
	let targets = [];

	const filterContext = (list) => {
		if (!Object.keys(context || {}).length) return list;
		const filtered = list.filter((form) => formMatchesContext(form.html, context));
		return filtered.length ? filtered : list;
	};

	if (hintAction) {
		targets = filterContext(forms.filter((form) => sameAction(form.action, hintAction)));
	}
	if (!targets.length && plan.formAction) {
		targets = filterContext(forms.filter((form) => sameAction(form.action, plan.formAction)));
	}
	if (!targets.length && plan.fields?.length) {
		const candidates = forms.filter((form) =>
			plan.fields.some((field) => formHasControl(form.html, field)),
		);
		if (candidates.length === 1) targets = candidates;
		else if (candidates.length > 1 && postForms.length === 1) targets = candidates;
		else if (candidates.length > 1) {
			const scored = candidates
				.map((form) => ({
					form,
					score: plan.fields.filter((field) => formHasControl(form.html, field)).length,
				}))
				.sort((a, b) => b.score - a.score);
			if (scored[0].score > (scored[1]?.score || 0)) targets = [scored[0].form];
		}
	}
	if (!targets.length && postForms.length === 1 && (plan.fields?.length || !hintAction || status >= 400)) {
		targets = postForms;
	}
	if (!targets.length) {
		// Sin formulario identificable: no inventamos un campo; el aviso de error
		// sigue visible en la página gracias al flash persistente.
		return html;
	}

	let counter = 0;
	const targetSet = new Set(targets);
	let out = "";
	let cursor = 0;
	for (const form of forms) {
		out += html.slice(cursor, form.start);
		if (targetSet.has(form)) {
			const result = decorateForm(form.html, plan, text, counter, targets.length);
			out += result.html;
		} else {
			out += form.html;
		}
		cursor = form.end;
		counter += 1;
	}
	out += html.slice(cursor);
	return out;
}

export function formErrorMiddleware() {
	return function formErrors(req, res, next) {
		const originalRedirect = res.redirect.bind(res);
		res.redirect = function redirect(statusOrUrl, maybeUrl) {
			let location = statusOrUrl;
			if (typeof statusOrUrl === "number") location = maybeUrl;
			if (req.method === "POST" && typeof location === "string" && /[?&]error=/.test(location)) {
				let errorValue = "";
				try {
					const parsed = new URL(location, "http://local.invalid");
					errorValue = parsed.searchParams.get("error") || "";
				} catch {}
				if (errorValue) {
					setHintCookie(req, res, {
						a: req.path,
						c: contextFromBody(req.body),
						e: errorValue.slice(0, 200),
					});
				}
			}
			return originalRedirect(statusOrUrl, maybeUrl);
		};

		const originalJson = res.json.bind(res);
		res.json = function json(body) {
			if (
				res.statusCode >= 400 &&
				res.statusCode < 500 &&
				body &&
				typeof body === "object" &&
				!Array.isArray(body) &&
				!body.field &&
				!body.fields
			) {
				const code = typeof body.error === "string" ? body.error : "";
				const message =
					typeof body.message === "string"
						? body.message
						: typeof body.error === "string"
							? body.error
							: "";
				const plan = inferErrorFields({
					action: req.path,
					path: req.path,
					code,
					message,
					status: res.statusCode,
				});
				if (plan.fields?.length) {
					body = { ...body, field: plan.fields[0], fields: plan.fields };
				}
			}
			return originalJson(body);
		};

		const originalSend = res.send.bind(res);
		res.send = function send(body) {
			if (res.locals.__formErrorDecorated) return originalSend(body);
			const contentType = String(res.getHeader("Content-Type") || "");
			const looksHtml =
				contentType.includes("text/html") ||
				(typeof body === "string" && /^\s*<!doctype html/i.test(body));
			if (!looksHtml || typeof body !== "string") return originalSend(body);

			res.locals.__formErrorDecorated = true;
			const status = Number(res.statusCode) || 200;
			let hint = null;
			if (req.method === "GET" || req.method === "HEAD") {
				hint = readHint(req);
				if (hint) clearHintCookie(req, res);
			}
			const action = req.method === "POST" ? req.path : hint?.action || "";
			const rawError = req.method === "POST" ? "" : String(req.query?.error || hint?.error || "");
			const code = isErrorQueryCode(rawError) ? rawError : "";
			const message = extractErrorMessage(body);
			const isError =
				(status >= 400 && status < 500) ||
				Boolean(code && message) ||
				Boolean(hint?.action && (message || status >= 400));
			if (!isError) return originalSend(body);
			const context =
				req.method === "POST" ? contextFromBody(req.body) : hint?.context || {};
			const decorated = decorateErrorHtml(body, {
				action,
				path: req.path,
				code,
				message,
				status,
				context,
			});
			return originalSend(decorated);
		};
		next();
	};
}

export { decorateErrorHtml };
