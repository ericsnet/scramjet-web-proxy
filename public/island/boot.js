import { createToaster, dynaura } from "./vanilla.js?v=20261208c";

if (!window.__proxyIslandBooted) {
	window.__proxyIslandBooted = true;


	const toaster = createToaster({
		position: "top",
		theme: "dark",
		queue: true,
		maxQueue: 4,
		dedupe: "id",
		timer: true,
		swipe: "edge",
	});

	const NON_CONTAINER_TAGS = new Set([
		"IFRAME",
		"VIDEO",
		"IMG",
		"CANVAS",
		"OBJECT",
		"EMBED",
		"AUDIO",
	]);

	function fullscreenHost() {
		const target = document.fullscreenElement;
		if (!target || target === document.documentElement || target === document.body) {
			return document.body;
		}
		// Un iframe (o un elemento reemplazado) no puede contener hijos. La
		// pantalla completa de los iframes se redirige al contenedor.
		if (NON_CONTAINER_TAGS.has(target.tagName)) return null;
		return target;
	}

	function parentIsland() {
		const root = document.querySelector(".dynaura-root");
		if (!root) return;
		const target = fullscreenHost();
		if (target && root.parentElement !== target) target.appendChild(root);
	}

	// El pánico también tiene que sobrevivir a la pantalla completa: se mueve
	// dentro del elemento fullscreen, igual que la isla.
	function parentPanic() {
		const form = document.querySelector('.panic-button-form[data-zone="panic"]');
		if (!form) return;
		const target = fullscreenHost();
		if (target && form.parentElement !== target) target.appendChild(form);
	}

	// Capa de cristal Glisse montada solo dentro de la isla. Se carga en
	// diferido para no arrastrar React y Glisse a todas las páginas.
	let glisseGlassPromise = null;
	function attachGlisseGlass() {
		const island = document.querySelector(".dynaura-island");
		if (!island || island.classList.contains("inici-glass-ready")) return;
		glisseGlassPromise ||= import("/island/glisse-glass.js?v=20261208c").catch(() => null);
		glisseGlassPromise
			.then((mod) => mod?.attach?.(island))
			.catch(() => {});
	}

	function attachGlisseTopbar() {
		const topbar = document.querySelector(".topbar");
		if (!topbar || topbar.classList.contains("inici-glass-topbar-ready")) return;
		glisseGlassPromise ||= import("/island/glisse-glass.js?v=20261208c").catch(() => null);
		glisseGlassPromise
			.then((mod) => mod?.attachTopbar?.(topbar))
			.catch(() => {});
	}

	function placeIsland() {
		if (!document.documentElement) return;
		document.documentElement.style.setProperty("--island-top", "4px");
	}

	let placeFrame = 0;
	function schedulePlace() {
		if (placeFrame) return;
		placeFrame = requestAnimationFrame(() => {
			placeFrame = 0;
			placeIsland();
		});
	}

	function watchPlacement() {
		parentIsland();
		parentPanic();
		placeIsland();
		attachGlisseGlass();
		attachGlisseTopbar();
		document.addEventListener("fullscreenchange", () => {
			parentIsland();
			parentPanic();
			schedulePlace();
			attachGlisseGlass();
		});
		// La isla se crea al llegar el primer aviso. Si ya estamos en pantalla
		// completa, hay que moverla en cuanto aparezca.
		if (typeof MutationObserver === "function") {
			const observer = new MutationObserver(() => {
				if (!document.querySelector(".dynaura-root")) return;
				parentIsland();
				parentPanic();
				schedulePlace();
				attachGlisseGlass();
			});
			observer.observe(document.body, { childList: true });
		}
		setTimeout(placeIsland, 250);
		setTimeout(placeIsland, 1000);
	}

	function cleanUrl() {
		try {
			const url = new URL(location.href);
			let changed = false;
			for (const key of ["ok", "error", "notice", "detail"]) {
				if (url.searchParams.has(key)) {
					url.searchParams.delete(key);
					changed = true;
				}
			}
			if (changed) {
				history.replaceState(history.state, "", url.pathname + url.search + url.hash);
			}
		} catch {}
	}

	// La isla compacta no puede con un párrafo entero: usamos una cabecera corta
	// y dejamos el texto completo en la descripción, que se abre al pasar o tocar.
	function splitMessage(text) {
		const clean = String(text || "").replace(/\s+/g, " ").trim();
		if (!clean) return { title: "" };
		// "Ajustes guardados: chat, mantenimiento" -> título y detalle.
		const colon = clean.indexOf(": ");
		if (colon > 0 && colon < clean.length - 2) {
			const title = clean.slice(0, colon).trim();
			const description = clean.slice(colon + 2).trim();
			if (title && description) return { title, description };
		}
		// "Acción completada. Detalle..." -> primera frase y resto.
		const sentence = clean.match(/^(.{1,80}?[.!?])\s+(.+)$/);
		if (sentence) {
			return { title: sentence[1].trim(), description: sentence[2].trim() };
		}
		if (clean.length <= 72) return { title: clean };
		const cut = clean.slice(0, 68).replace(/\s+\S*$/, "");
		return { title: `${cut}…`, description: clean };
	}

	function urlDetail() {
		try {
			const value = new URL(location.href).searchParams.get("detail");
			return value ? value.replace(/\s+/g, " ").trim().slice(0, 500) : "";
		} catch {
			return "";
		}
	}

	function showFlash(element, index) {
		if (!element || element.hidden || element.dataset.islandShown === "1") return;
		const text = String(element.textContent || "").replace(/\s+/g, " ").trim();
		if (!text) return;
		const tone = element.classList.contains("ok")
			? "success"
			: element.classList.contains("error")
				? "error"
				: "info";
		const options = {
			id: `flash:${location.pathname}:${index}`,
			...splitMessage(text),
			...(urlDetail() ? { description: urlDetail() } : {}),
			duration: tone === "error" ? 6500 : 4000,
		};
		try {
			if (tone === "success") dynaura.success(options);
			else if (tone === "error") dynaura.error(options);
			else dynaura.info(options);
			element.dataset.islandShown = "1";
			element.hidden = true;
			element.setAttribute("aria-hidden", "true");
		} catch {}
	}

	function handleFlashes() {
		const elements = [...document.querySelectorAll("[data-island-flash]")];
		elements.forEach(showFlash);
		cleanUrl();
	}

	const api = {
		toaster,
		dynaura,
		flash(tone, message, options = {}) {
			const payload = { ...splitMessage(message), ...options };
			if (tone === "success") return dynaura.success(payload);
			if (tone === "error") return dynaura.error(payload);
			if (tone === "warning") return dynaura.warning(payload);
			return dynaura.info(payload);
		},
		success(message, options = {}) {
			return dynaura.success({ ...splitMessage(message), ...options });
		},
		error(message, options = {}) {
			return dynaura.error({ ...splitMessage(message), ...options });
		},
		warning(message, options = {}) {
			return dynaura.warning({ ...splitMessage(message), ...options });
		},
		info(message, options = {}) {
			return dynaura.info({ ...splitMessage(message), ...options });
		},
		loading(options = {}) {
			return dynaura.loading({ duration: null, ...options });
		},
		progress({ id, title, description, value = 0 }) {
			return dynaura.loading({ id, title, description, progress: value });
		},
		update(id, patch) {
			return dynaura.update(id, patch);
		},
		dismiss(id, reason) {
			return dynaura.dismiss(id, reason);
		},
		promise(value, options) {
			return dynaura.promise(value, options);
		},
		live(options) {
			return dynaura.live(options);
		},
	};

	window.ProxyIsland = api;

	document.addEventListener("submit", (event) => {
		if (event.defaultPrevented) return;
		const form = event.target;
		if (!(form instanceof HTMLFormElement)) return;
		const label = form.dataset.islandBusy;
		if (!label) return;
		api.loading({
			id: form.dataset.islandBusyId || `form:${label}`,
			title: label,
		});
	});

	function boot() {
		watchPlacement();
		handleFlashes();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot, { once: true });
	} else {
		boot();
	}
}
