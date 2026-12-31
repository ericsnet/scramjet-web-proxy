(function () {
	"use strict";

	if (document.body.classList.contains("auth-shell")) return;
	if (location.pathname === "/admin/announcements") return;

	let modal = null;

	const NON_CONTAINER_TAGS = new Set([
		"IFRAME",
		"VIDEO",
		"IMG",
		"CANVAS",
		"OBJECT",
		"EMBED",
		"AUDIO",
	]);

	function overlayHost() {
		const target = document.fullscreenElement;
		if (!target || target === document.documentElement || target === document.body) {
			return document.body;
		}
		// Un iframe (o un elemento reemplazado) no puede contener el modal.
		if (NON_CONTAINER_TAGS.has(target.tagName)) return document.body;
		return target;
	}

	function placeModal() {
		if (!modal) return;
		const host = overlayHost();
		if (modal.parentElement !== host) host.appendChild(modal);
	}

	document.addEventListener("fullscreenchange", placeModal);

	function closeModal() {
		if (!modal) return;
		const ids = modal.__ids || [];
		document.body.classList.remove("ann-open");
		modal.remove();
		modal = null;
		if (ids.length) {
			fetch("/api/announcements/seen", {
				method: "POST",
				credentials: "same-origin",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ids }),
			}).catch(() => {});
		}
	}

	function buildModal(items) {
		modal = document.createElement("div");
		modal.className = "ann-modal";
		modal.setAttribute("role", "dialog");
		modal.setAttribute("aria-modal", "true");
		modal.setAttribute("aria-labelledby", "ann-modal-title");
		modal.__ids = items.map((item) => item.id);

		const card = document.createElement("div");
		card.className = "ann-card";

		const head = document.createElement("div");
		head.className = "ann-head";
		const title = document.createElement("h2");
		title.id = "ann-modal-title";
		title.textContent = items.length === 1 ? "Anuncio" : "Anuncios";
		const close = document.createElement("button");
		close.type = "button";
		close.className = "ann-close";
		close.setAttribute("aria-label", "Cerrar anuncio");
		close.textContent = "×";
		head.append(title, close);

		const body = document.createElement("div");
		body.className = "ann-body";
		for (const item of items) {
			const article = document.createElement("article");
			article.className = "ann-item";
			if (item.title) {
				const h3 = document.createElement("h3");
				h3.textContent = item.title;
				article.append(h3);
			}
			if (item.html) {
				const content = document.createElement("div");
				content.className = "ann-content";
				content.innerHTML = item.html;
				article.append(content);
			}
			if (item.author) {
				const meta = document.createElement("p");
				meta.className = "ann-meta";
				meta.textContent = "Publicado por " + item.author;
				article.append(meta);
			}
			body.append(article);
		}

		const foot = document.createElement("div");
		foot.className = "ann-foot";
		const ok = document.createElement("button");
		ok.type = "button";
		ok.className = "primary";
		ok.textContent = "Entendido";
		foot.append(ok);

		card.append(head, body, foot);
		modal.append(card);
		placeModal();
		document.body.classList.add("ann-open");

		close.addEventListener("click", closeModal);
		ok.addEventListener("click", closeModal);
		modal.addEventListener("click", (event) => {
			if (event.target === modal) closeModal();
		});
		document.addEventListener(
			"keydown",
			(event) => {
				if (event.key !== "Escape" || !modal) return;
				event.preventDefault();
				event.stopPropagation();
				closeModal();
			},
			true,
		);
		requestAnimationFrame(() => ok.focus());
	}

	async function load() {
		if (modal || document.hidden) return;
		try {
			const response = await fetch("/api/announcements/unseen", {
				credentials: "same-origin",
				cache: "no-store",
			});
			if (!response.ok) return;
			const data = await response.json();
			const items = Array.isArray(data.items) ? data.items : [];
			if (items.length) buildModal(items);
		} catch {}
	}

	load();
	setInterval(load, 60_000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) load();
	});
})();
