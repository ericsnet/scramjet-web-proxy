/*
 * Aviso global de actividad: si una acción tarda más de 150 ms en completarse,
 * muestra un indicador claro con lo que se está haciendo. Si termina antes,
 * no aparece nada para no hacer la interfaz más lenta de lo que es.
 */
(() => {
	if (window.__iniciBusy) return;
	window.__iniciBusy = true;

	const THRESHOLD = 150;
	const MIN_VISIBLE = 320;
	const DEFAULT_TASK_TIMEOUT = 120000;
	const NAV_TASK_TIMEOUT = 45000;

	let nextId = 1;
	const tasks = new Map();
	const taskTimeouts = new Map();
	let showTimer = 0;
	let hideTimer = 0;
	let tickTimer = 0;
	let shown = false;
	let shownAt = 0;
	let waitingDom = false;
	let ui = null;

	function cleanText(value, max = 120) {
		return String(value ?? "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, max);
	}

	function normalizeTask(input, detail) {
		if (input && typeof input === "object") {
			return {
				label: cleanText(input.label || input.title, 80) || "Procesando…",
				detail: cleanText(input.detail, 100),
				kind: cleanText(input.kind, 30) || "manual",
				timeout: Number(input.timeout) > 0 ? Number(input.timeout) : DEFAULT_TASK_TIMEOUT,
			};
		}
		return {
			label: cleanText(input, 80) || "Procesando…",
			detail: cleanText(detail, 100),
			kind: "manual",
			timeout: DEFAULT_TASK_TIMEOUT,
		};
	}

	function pageContext() {
		try {
			const main =
				document.querySelector("[data-zone='content']") ||
				document.querySelector("main") ||
				document.body;
			const heading = main?.querySelector?.("h1") || document.querySelector("h1");
			let text = cleanText(heading?.textContent, 70);
			if (!text) {
				const active =
					document.querySelector(".app-nav a.active") ||
					document.querySelector(".app-nav a[aria-current='page']");
				text = cleanText(active?.textContent, 70);
			}
			if (!text) {
				const title = cleanText(document.title, 70);
				if (title && title !== "Inici - Classroom") text = title;
			}
			if (!text) {
				const path = location.pathname.replace(/^\/+|\/+$/g, "");
				if (path) {
					const last = path.split("/").pop() || "";
					text = decodeURIComponent(last).replace(/[-_]+/g, " ").slice(0, 60);
				}
			}
			return text;
		} catch {
			return "";
		}
	}

	function ensureUi() {
		if (ui && ui.root.isConnected && ui.bar?.isConnected) return ui;
		if (!document.body) return null;
		let bar = document.getElementById("page-progress");
		if (!bar) {
			bar = document.createElement("div");
			bar.id = "page-progress";
			bar.className = "page-progress";
			bar.hidden = true;
			bar.innerHTML = "<i></i>";
			document.body.appendChild(bar);
		}
		if (!bar.firstElementChild) bar.innerHTML = "<i></i>";
		let root = document.getElementById("action-busy");
		if (!root) {
			root = document.createElement("div");
			root.id = "action-busy";
			root.className = "action-busy";
			root.hidden = true;
			root.setAttribute("role", "status");
			root.setAttribute("aria-live", "polite");
			root.setAttribute("aria-atomic", "true");
			root.innerHTML =
				'<span class="action-busy-spinner" aria-hidden="true"></span>' +
				'<span class="action-busy-copy"><strong class="action-busy-label"></strong>' +
				'<span class="action-busy-detail"></span></span>' +
				'<span class="action-busy-elapsed" aria-hidden="true"></span>';
			document.body.appendChild(root);
		}
		ui = {
			root,
			bar,
			label: root.querySelector(".action-busy-label"),
			detail: root.querySelector(".action-busy-detail"),
			elapsed: root.querySelector(".action-busy-elapsed"),
		};
		return ui;
	}

	function currentView() {
		const list = [...tasks.values()].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id);
		const active = list[0];
		if (!active) return null;
		const earliest = Math.min(...list.map((task) => task.startedAt));
		return {
			label: active.label,
			detail: active.detail || "",
			elapsed: Math.max(0, Date.now() - earliest),
		};
	}

	function render() {
		const view = currentView();
		if (!view || !ui) return;
		if (ui.label.textContent !== view.label) ui.label.textContent = view.label;
		if (ui.detail.textContent !== view.detail) ui.detail.textContent = view.detail;
		ui.detail.hidden = !view.detail;
		const seconds =
			view.elapsed >= 1000
				? `${(view.elapsed / 1000).toFixed(1).replace(".", ",")} s`
				: "";
		if (ui.elapsed.textContent !== seconds) ui.elapsed.textContent = seconds;
		ui.elapsed.hidden = !seconds;
	}

	function showUi() {
		if (!document.body) {
			if (waitingDom) return;
			waitingDom = true;
			document.addEventListener(
				"DOMContentLoaded",
				() => {
					waitingDom = false;
					if (tasks.size && !shown) showUi();
				},
				{ once: true },
			);
			return;
		}
		const ready = ensureUi();
		if (!ready) return;
		if (shown) {
			render();
			return;
		}
		shown = true;
		shownAt = Date.now();
		ready.root.hidden = false;
		ready.bar.hidden = false;
		ready.bar.classList.add("is-active");
		document.documentElement.setAttribute("aria-busy", "true");
		render();
		if (tickTimer) clearInterval(tickTimer);
		tickTimer = setInterval(render, 500);
		tickTimer.unref?.();
	}

	function hideUi() {
		if (!shown) return;
		shown = false;
		if (tickTimer) {
			clearInterval(tickTimer);
			tickTimer = 0;
		}
		const ready = ensureUi();
		if (ready) {
			ready.root.hidden = true;
			ready.bar.hidden = true;
			ready.bar.classList.remove("is-active");
			ready.detail.textContent = "";
			ready.detail.hidden = true;
			ready.elapsed.textContent = "";
			ready.elapsed.hidden = true;
		}
		document.documentElement.removeAttribute("aria-busy");
	}

	function scheduleHide() {
		if (!shown || hideTimer) return;
		const wait = Math.max(0, shownAt + MIN_VISIBLE - Date.now());
		hideTimer = setTimeout(() => {
			hideTimer = 0;
			if (!tasks.size) hideUi();
		}, wait);
		hideTimer.unref?.();
	}

	function cancelHide() {
		if (!hideTimer) return;
		clearTimeout(hideTimer);
		hideTimer = 0;
	}

	function scheduleShowCheck() {
		if (showTimer) {
			clearTimeout(showTimer);
			showTimer = 0;
		}
		if (shown || !tasks.size) return;
		const earliest = Math.min(...[...tasks.values()].map((task) => task.startedAt));
		const wait = Math.max(0, earliest + THRESHOLD - Date.now());
		showTimer = setTimeout(() => {
			showTimer = 0;
			if (!tasks.size || shown) return;
			const earliestNow = Math.min(...[...tasks.values()].map((task) => task.startedAt));
			if (Date.now() - earliestNow < THRESHOLD - 5) {
				scheduleShowCheck();
				return;
			}
			showUi();
		}, wait);
		showTimer.unref?.();
	}

	function refresh() {
		cancelHide();
		if (!tasks.size) {
			if (showTimer) {
				clearTimeout(showTimer);
				showTimer = 0;
			}
			if (shown) scheduleHide();
			return;
		}
		if (shown) {
			render();
			return;
		}
		scheduleShowCheck();
	}

	function begin(input, detail) {
		const info = normalizeTask(input, detail);
		const id = nextId++;
		const task = {
			id,
			label: info.label,
			detail: info.detail,
			kind: info.kind,
			startedAt: Date.now(),
		};
		tasks.set(id, task);
		if (info.timeout > 0) {
			const timeoutId = setTimeout(() => {
				taskTimeouts.delete(id);
				end(id);
			}, info.timeout);
			timeoutId.unref?.();
			taskTimeouts.set(id, timeoutId);
		}
		refresh();
		return id;
	}

	function update(id, patch) {
		const task = tasks.get(id);
		if (!task) return;
		if (typeof patch === "string") {
			if (patch) task.label = cleanText(patch, 80);
		} else if (patch && typeof patch === "object") {
			if (patch.label !== undefined) task.label = cleanText(patch.label, 80) || task.label;
			if (patch.detail !== undefined) task.detail = cleanText(patch.detail, 100);
		}
		refresh();
	}

	function end(id) {
		if (!tasks.has(id)) return;
		tasks.delete(id);
		const timeoutId = taskTimeouts.get(id);
		if (timeoutId) {
			clearTimeout(timeoutId);
			taskTimeouts.delete(id);
		}
		refresh();
	}

	function endKind(kind) {
		for (const task of [...tasks.values()]) {
			if (!kind || task.kind === kind) end(task.id);
		}
	}

	function task(label, detail, runner) {
		let fn = null;
		let info = label;
		let extraDetail;
		if (typeof runner === "function") {
			fn = runner;
			extraDetail = detail;
		} else if (typeof detail === "function") {
			fn = detail;
			info = label;
			extraDetail = undefined;
		} else if (typeof label === "function") {
			fn = label;
			info = {};
			extraDetail = undefined;
		}
		const id = begin(info, typeof info === "string" ? extraDetail : undefined);
		let result;
		try {
			result = typeof fn === "function" ? fn() : null;
		} catch (error) {
			end(id);
			throw error;
		}
		if (result && typeof result.then === "function") {
			return result.finally(() => end(id));
		}
		end(id);
		return result;
	}

	/* --------------------------- detección de textos -------------------------- */

	const VERB_PATTERNS = [
		[/\b(?:subir|upload)\b/i, "Subiendo…"],
		[/\b(?:guardar|save|aplicar|confirmar)\b/i, "Guardando cambios…"],
		[/\b(?:crear|añadir|agregar|nuevo|nueva|new|add|generar|generate)\b/i, "Creando…"],
		[/\b(?:eliminar|borrar|delete|quitar|remove)\b/i, "Eliminando…"],
		[/\b(?:enviar|mandar|send|publicar|post|responder|reply)\b/i, "Enviando…"],
		[/\b(?:descargar|download|exportar)\b/i, "Descargando…"],
		[/\b(?:importar)\b/i, "Importando…"],
		[/\b(?:restaurar|restore)\b/i, "Restaurando…"],
		[/\b(?:iniciar sesión|entrar|login|acceder)\b/i, "Iniciando sesión…"],
		[/\b(?:cerrar sesión|salir|logout)\b/i, "Cerrando sesión…"],
		[/\b(?:probar|test|comprobar)\b/i, "Comprobando…"],
		[/\b(?:actualizar|refrescar|recargar|sync|sincronizar)\b/i, "Actualizando…"],
		[/\b(?:buscar|search)\b/i, "Buscando…"],
		[/\b(?:fijar|pin)\b/i, "Fijando…"],
		[/\b(?:votar|vote)\b/i, "Votando…"],
		[/\b(?:entregar|deliver)\b/i, "Entregando…"],
		[/\b(?:comprar|buy)\b/i, "Enviando compra…"],
		[/\b(?:pagar|pay)\b/i, "Actualizando pago…"],
		[/\b(?:expulsar|kick)\b/i, "Expulsando…"],
		[/\b(?:verificar|verify)\b/i, "Verificando…"],
		[/\b(?:renombrar|rename)\b/i, "Renombrando…"],
		[/\b(?:activar|desactivar|toggle)\b/i, "Actualizando…"],
		[/\b(?:marcar|hecho|done)\b/i, "Actualizando…"],
		[/\b(?:bloquear|desbloquear|block)\b/i, "Actualizando acceso…"],
		[/\b(?:procesar|procesando|process)\b/i, "Procesando…"],
	];

	function verbLabel(text) {
		const clean = cleanText(text, 80);
		if (!clean) return "";
		for (const [pattern, label] of VERB_PATTERNS) {
			if (pattern.test(clean)) return label;
		}
		return "";
	}

	function pathLabel(pathname, method) {
		const p = String(pathname || "");
		const m = String(method || "GET").toUpperCase();
		if (m === "GET") {
			if (/^\/api\/chat\/files\//.test(p)) return "Cargando archivo…";
			if (/^\/api\/chat\/messages\/[^/]+\/lyrics$/.test(p)) return "Cargando letra…";
			if (/^\/api\/chat\/search$/.test(p)) return "Buscando mensajes…";
			if (/^\/api\/search$/.test(p)) return "Buscando…";
			if (/^\/api\/admin\/minecraft\/data$/.test(p)) return "Cargando logs de Minecraft…";
			if (/^\/api\/localify\//.test(p)) return "Cargando música…";
			if (/^\/api\/vault$/.test(p)) return "Cargando bóveda…";
			if (/^\/api\/shop\//.test(p)) return "Cargando tienda…";
			if (/^\/api\/agenda/.test(p)) return "Cargando agenda…";
			if (/^\/api\/games\/[^/]+\/save$/.test(p)) return "Cargando partida…";
			return "Cargando datos…";
		}
		if (/^\/api\/chat\/upload$/.test(p)) return "Subiendo archivo…";
		if (/^\/api\/localify\/upload$/.test(p)) return "Subiendo canción…";
		if (/^\/api\/chat\/messages\/[^/]+\/delete$/.test(p)) return "Borrando mensaje…";
		if (/^\/api\/chat\/messages\/[^/]+\/edit$/.test(p)) return "Guardando mensaje…";
		if (/^\/api\/chat\/messages\/[^/]+\/pin$/.test(p)) return "Fijando mensaje…";
		if (/^\/api\/chat\/messages\/[^/]+\/unpin$/.test(p)) return "Desfijando mensaje…";
		if (/^\/api\/chat\/messages\/[^/]+\/reaction$/.test(p)) return "Reaccionando…";
		if (/^\/api\/chat\/messages\/[^/]+\/lyrics\/search$/.test(p)) return "Buscando letras…";
		if (/^\/api\/chat\/messages$/.test(p)) return "Enviando mensaje…";
		if (/^\/api\/chat\/polls\/[^/]+\/vote$/.test(p)) return "Votando…";
		if (/^\/api\/chat\/polls$/.test(p)) return "Creando encuesta…";
		if (/^\/api\/chat\/tickets\//.test(p)) return "Actualizando soporte…";
		if (/^\/api\/chat\/support\/clear$/.test(p)) return "Limpiando conversación…";
		if (/^\/api\/chat\/channels\//.test(p)) return "Creando conversación…";
		if (/^\/api\/chat\/alias$/.test(p)) return "Guardando apodo…";
		if (/^\/api\/admin\/backup\/restore$/.test(p)) return "Restaurando copia de seguridad…";
		if (/^\/api\/admin\/backup\//.test(p)) return "Preparando copia de seguridad…";
		if (/^\/api\/admin\/users\/import$/.test(p)) return "Importando usuarios…";
		if (/^\/api\/admin\/users\/[^/]+\/logout$/.test(p)) return "Expulsando usuario…";
		if (/^\/api\/admin\/users\/[^/]+\/delete$/.test(p)) return "Borrando usuario…";
		if (/^\/api\/admin\/users/.test(p)) return "Guardando usuario…";
		if (/^\/api\/admin\/groups/.test(p)) return "Guardando grupo…";
		if (/^\/api\/admin\/permissions/.test(p)) return "Guardando permisos…";
		if (/^\/api\/admin\/features/.test(p)) return "Actualizando funciones…";
		if (/^\/api\/admin\/shop/.test(p)) return "Guardando producto…";
		if (/^\/api\/admin\/settings/.test(p)) return "Guardando ajustes…";
		if (/^\/api\/admin\/audit\/clear$/.test(p)) return "Limpiando auditoría…";
		if (/^\/api\/admin\/security/.test(p)) return "Actualizando seguridad…";
		if (/^\/api\/admin\/announcements/.test(p)) return "Guardando anuncio…";
		if (/^\/api\/admin\/agenda/.test(p)) return "Guardando agenda…";
		if (/^\/api\/admin\/chat\/clear$/.test(p)) return "Vaciando el chat…";
		if (/^\/api\/admin\/reports/.test(p)) return "Actualizando informe…";
		if (/^\/api\/admin\/requests/.test(p)) return "Actualizando solicitud…";
		if (/^\/api\/admin\/sessions/.test(p)) return "Cerrando sesión…";
		if (/^\/api\/admin\/tokens/.test(p)) return "Revocando token…";
		if (/^\/api\/admin\//.test(p)) return "Guardando cambios…";
		if (/^\/api\/account\/password$/.test(p)) return "Cambiando contraseña…";
		if (/^\/api\/account\/mfa/.test(p)) return "Actualizando verificación…";
		if (/^\/api\/account\//.test(p)) return "Guardando cambios…";
		if (/^\/api\/shop\/buy$/.test(p)) return "Enviando pedido…";
		if (/^\/api\/shop\/purchases\/[^/]+\/pay$/.test(p)) return "Marcando como pagada…";
		if (/^\/api\/shop\/purchases\/[^/]+\/deliver$/.test(p)) return "Entregando compra…";
		if (/^\/api\/shop\/purchases\/[^/]+\/cancel$/.test(p)) return "Cancelando compra…";
		if (/^\/api\/shop\/manage/.test(p)) return "Guardando producto…";
		if (/^\/api\/shop\/products\/[^/]+\/comments$/.test(p)) return "Publicando comentario…";
		if (/^\/api\/shop\//.test(p)) return "Actualizando tienda…";
		if (/^\/api\/localify\//.test(p)) return "Guardando música…";
		if (/^\/api\/agenda/.test(p)) return "Guardando en la agenda…";
		if (/^\/api\/vault/.test(p)) return "Guardando en la bóveda…";
		if (/^\/api\/invites?|^\/api\/invite-requests/.test(p)) return "Actualizando invitaciones…";
		if (/^\/api\/concurso/.test(p)) return "Actualizando concurso…";
		if (/^\/api\/beachroad/.test(p)) return "Actualizando partida…";
		if (/^\/api\/games\//.test(p)) return "Guardando partida…";
		if (/^\/api\/bookmarks/.test(p)) return "Guardando favorito…";
		if (/^\/api\/requests/.test(p)) return "Enviando solicitud…";
		if (/^\/api\/(?:page-report|reports)/.test(p)) return "Enviando informe…";
		if (/^\/api\/terbium\/trial$/.test(p)) return "Activando prueba…";
		if (/^\/api\/push\//.test(p)) return "Actualizando notificaciones…";
		if (/^\/logout$/.test(p)) return "Cerrando sesión…";
		if (/^\/api\/panic$/.test(p)) return "Activando modo pánico…";
		if (/^\/api\/login$/.test(p)) return "Iniciando sesión…";
		if (m === "DELETE") return "Eliminando…";
		if (m === "PUT" || m === "PATCH") return "Guardando cambios…";
		if (/delete|remove|borrar|eliminar/i.test(p)) return "Eliminando…";
		if (/upload|subir/i.test(p)) return "Subiendo…";
		if (/create|nuevo|nueva|new|add|crear/i.test(p)) return "Creando…";
		if (/save|update|edit|settings|config|guardar/i.test(p)) return "Guardando cambios…";
		if (/send|submit|enviar|report/i.test(p)) return "Enviando…";
		return "Procesando…";
	}

	/* ------------------------------ peticiones -------------------------------- */

	const IGNORE_ANY = [
		/^\/api\/usage(?:\/|$)/,
		/^\/api\/lang\/?$/,
		/^\/api\/me\/?$/,
		/^\/api\/config\/?$/,
		/^\/api\/shortcuts\/?$/,
		/^\/api\/session\/events\/?$/,
		/^\/api\/announcements\/(?:seen|unseen)\/?$/,
		/^\/api\/chat\/(?:read|presence|typing|notifications|unread|link-preview)\/?$/,
		/^\/api\/screen(?:\/|$)/,
		/^\/api\/eaglercraft(?:\/|$)/,
	];

	const IGNORE_GET = [
		/^\/api\/chat\/channels\/?$/,
		/^\/api\/chat\/messages\/?$/,
		/^\/api\/concurso\/live\/?$/,
		/^\/api\/concurso\/kit-request\/?$/,
		/^\/api\/admin\/monitor\/?$/,
		/^\/api\/admin\/traffic\/?$/,
		/^\/api\/wisp-token\/?$/,
	];

	function isDownloadPath(pathname) {
		return (
			/\/backup\/download(?:\/|$)/i.test(pathname) ||
			/\.csv$/i.test(pathname) ||
			/^\/api\/shop\/download\//i.test(pathname) ||
			/\/api\/localify\/tracks\/[^/]+\/download$/i.test(pathname) ||
			/^\/api\/games\/proxyhub\/api\/download\//i.test(pathname)
		);
	}

	function isIgnoredRequest(url, method, extra) {
		if (extra && typeof extra === "object") {
			if (extra.busy === false || extra.noBusy === true) return true;
		}
		const p = url.pathname;
		if (IGNORE_ANY.some((pattern) => pattern.test(p))) return true;
		if (method === "GET") {
			if (isDownloadPath(p)) return true;
			if (/^\/api\/chat\/messages\/?$/.test(p)) {
				const after = url.searchParams.get("after");
				const before = url.searchParams.get("before");
				if (after !== null && after !== "0") return true;
				if (after === null && before === null) return true;
				return false;
			}
			if (IGNORE_GET.some((pattern) => pattern.test(p))) return true;
			if (/^\/api\/agenda\/?$/.test(p) && url.searchParams.has("preview")) return true;
		}
		return false;
	}

	function requestInfo(input, init) {
		let rawUrl = "";
		let method = "GET";
		if (input && typeof input === "object" && typeof input.url === "string") {
			rawUrl = input.url;
			method = String((init && init.method) || input.method || "GET").toUpperCase();
		} else {
			rawUrl = String(input || "");
			method = String((init && init.method) || "GET").toUpperCase();
		}
		let url;
		try {
			url = new URL(rawUrl, location.href);
		} catch {
			return null;
		}
		if (url.origin !== location.origin) return null;
		if (isIgnoredRequest(url, method, init)) return null;
		const label =
			(init && cleanText(init.busyLabel, 80)) || pathLabel(url.pathname, method);
		const detail = (init && cleanText(init.busyDetail, 100)) || pageContext();
		return { label, detail, method, url };
	}

	function installFetch() {
		if (typeof window.fetch !== "function") return;
		const nativeFetch = window.fetch.bind(window);
		window.fetch = function busyFetch(input, init) {
			const info = requestInfo(input, init);
			if (!info) return nativeFetch(input, init);
			const id = begin({ label: info.label, detail: info.detail, kind: "fetch" });
			let promise;
			try {
				promise = nativeFetch(input, init);
			} catch (error) {
				end(id);
				throw error;
			}
			if (promise && typeof promise.then === "function") {
				return promise.then(
					(response) => {
						end(id);
						return response;
					},
					(error) => {
						end(id);
						throw error;
					},
				);
			}
			end(id);
			return promise;
		};
	}

	function installXhr() {
		if (typeof window.XMLHttpRequest !== "function") return;
		const proto = window.XMLHttpRequest.prototype;
		const nativeOpen = proto.open;
		const nativeSend = proto.send;
		proto.open = function busyOpen(method, url, ...rest) {
			try {
				this.__busyMeta = { method: String(method || "GET").toUpperCase(), url: String(url || "") };
			} catch {}
			return nativeOpen.call(this, method, url, ...rest);
		};
		proto.send = function busySend(body) {
			let id = 0;
			try {
				const meta = this.__busyMeta;
				if (meta) {
					const url = new URL(meta.url, location.href);
					if (url.origin === location.origin && !isIgnoredRequest(url, meta.method, null)) {
						id = begin({
							label: pathLabel(url.pathname, meta.method),
							detail: pageContext(),
							kind: "xhr",
						});
					}
				}
			} catch {}
			if (id) {
				const done = () => {
					end(id);
					this.removeEventListener("loadend", done);
					this.removeEventListener("error", done);
					this.removeEventListener("abort", done);
					this.removeEventListener("timeout", done);
				};
				this.addEventListener("loadend", done);
				this.addEventListener("error", done);
				this.addEventListener("abort", done);
				this.addEventListener("timeout", done);
			}
			try {
				return nativeSend.call(this, body);
			} catch (error) {
				if (id) end(id);
				throw error;
			}
		};
	}

	/* ----------------------- navegación y formularios ------------------------- */

	function installNavigationHooks() {
		document.addEventListener(
			"click",
			(event) => {
				if (event.defaultPrevented || event.button !== 0) return;
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				const target = event.target;
				if (!(target instanceof Element)) return;
				const link = target.closest("a[href]");
				if (!link) return;
				if (link.hasAttribute("data-busy-off") || link.dataset.busy === "off") return;
				if (link.target && link.target !== "_self") return;
				if (link.hasAttribute("download")) return;
				const href = link.getAttribute("href") || "";
				if (
					!href ||
					href.startsWith("#") ||
					/^(?:javascript|mailto|tel|blob|data):/i.test(href)
				) {
					return;
				}
				let url;
				try {
					url = new URL(href, location.href);
				} catch {
					return;
				}
				if (url.origin !== location.origin) return;
				if (isDownloadPath(url.pathname)) return;
				const linkText = cleanText(
					link.dataset.busy ||
						link.getAttribute("aria-label") ||
						link.getAttribute("title") ||
						link.textContent,
					36,
				);
				const cleaned = linkText
					.replace(/^(?:abrir|ir a|ver|mostrar)\s+/i, "")
					.replace(/^«|»$/g, "")
					.trim();
				const title = cleanText(cleaned, 30);
				const label = title ? `Abriendo ${title}…` : "Cargando página…";
				const detail = cleanText(link.dataset.busyDetail, 100);
				setTimeout(() => {
					if (event.defaultPrevented) return;
					if (
						url.pathname === location.pathname &&
						url.search === location.search &&
						url.hash
					) {
						return;
					}
					begin({ label, detail, kind: "navigation", timeout: NAV_TASK_TIMEOUT });
				}, 0);
			},
			true,
		);

		document.addEventListener(
			"submit",
			(event) => {
				const form = event.target;
				if (!(form instanceof HTMLFormElement)) return;
				const submitter =
					event.submitter instanceof HTMLElement
						? event.submitter
						: form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
				if (String(form.getAttribute("method") || "").toLowerCase() === "dialog") return;
				setTimeout(() => {
					if (event.defaultPrevented) return;
					if (form.hasAttribute("data-busy-off") || form.dataset.busy === "off") return;
					const targetAttr = String(
						submitter?.getAttribute?.("formtarget") || form.getAttribute("target") || "",
					).trim();
					if (targetAttr && targetAttr !== "_self") return;
					const rawAction =
						submitter?.getAttribute?.("formaction") || form.getAttribute("action") || location.href;
					let url;
					try {
						url = new URL(rawAction, location.href);
					} catch {
						return;
					}
					if (url.origin !== location.origin) return;
					if (isDownloadPath(url.pathname)) return;
					const method = String(
						submitter?.getAttribute?.("formmethod") || form.getAttribute("method") || "GET",
					).toUpperCase();
					const rawText =
						submitter?.textContent ||
						submitter?.getAttribute?.("aria-label") ||
						submitter?.getAttribute?.("title") ||
						"";
					const explicit =
						cleanText(form.dataset.busy, 80) ||
						cleanText(submitter?.dataset?.busy, 80);
					const label =
						(explicit && explicit !== "off" ? explicit : "") ||
						verbLabel(rawText) ||
						pathLabel(url.pathname, method) ||
						"Procesando…";
					const detail =
						cleanText(form.dataset.busyDetail, 100) ||
						cleanText(submitter?.dataset?.busyDetail, 100) ||
						pageContext();
					begin({ label, detail, kind: "form", timeout: NAV_TASK_TIMEOUT });
				}, 0);
			},
			true,
		);
	}

	window.addEventListener("pageshow", () => {
		endKind("navigation");
		endKind("form");
		endKind("proxy");
	});
	window.addEventListener("popstate", () => endKind("navigation"));

	window.IniciBusy = {
		threshold: THRESHOLD,
		begin,
		update,
		end,
		task,
		isVisible: () => shown,
		hasActiveTasks: () => tasks.size > 0,
	};

	installFetch();
	installXhr();
	installNavigationHooks();
})();
