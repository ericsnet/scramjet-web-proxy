(() => {
	if (location.pathname.startsWith("/localify")) return;
	if (window.__localifyRemoteLoaded) return;
	window.__localifyRemoteLoaded = true;
	if (!("BroadcastChannel" in window)) return;

	if (window.top !== window.self) {
		document.addEventListener("click", (event) => {
			const link = event.target.closest('a[href="/localify/"], a[href="/localify"]');
			if (!link) return;
			event.preventDefault();
			window.parent.postMessage({ type: "lfic:open-localify" }, location.origin);
		});
	}

	const channel = new BroadcastChannel("localify-player");
	const send = (action, value) => channel.postMessage({ type: "lfic:cmd", action, value });
	const clock = (value) => {
		const total = Math.max(0, Math.floor(Number(value) || 0));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	};

	const ICON = {
		prev: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
		next: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 5h-2v14h2zM4 5v14l11-7z"/></svg>',
		play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
		pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
		lyrics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"/></svg>',
		queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
		shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.7l-.8-1.1"/><path d="m18 14 4 4-4 4"/></svg>',
		repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
		heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5S4.5 16 3.1 11.6A4.9 4.9 0 0 1 12 7.4a4.9 4.9 0 0 1 8.9 4.2C19.5 16 12 20.5 12 20.5z"/></svg>',
		heartFull: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.5S4.5 16 3.1 11.6A4.9 4.9 0 0 1 12 7.4a4.9 4.9 0 0 1 8.9 4.2C19.5 16 12 20.5 12 20.5z"/></svg>',
		note: '<svg class="lfic-note" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
		chevron: '<svg class="lfic-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
	};

	const root = document.createElement("div");
	root.className = "lfic-player";
	root.innerHTML = `
<button type="button" class="lfic-summary" aria-expanded="false" aria-label="Abrir controles de música">
  <span class="lfic-title"></span>
  ${ICON.chevron}
</button>
<div class="lfic-expanded" hidden>
  <div class="lfic-meta">
    <div class="lfic-cover-wrap">
      <img class="lfic-cover" alt="" hidden>
      ${ICON.note}
    </div>
    <div class="lfic-info">
      <span class="lfic-artist"></span>
      <span class="lfic-lyric"></span>
    </div>
  </div>
  <div class="lfic-controls">
    <button type="button" class="lfic-btn" data-lfic="prev" aria-label="Canción anterior">${ICON.prev}</button>
    <button type="button" class="lfic-btn lfic-play" data-lfic="play" aria-label="Reproducir">${ICON.play}</button>
    <button type="button" class="lfic-btn" data-lfic="next" aria-label="Canción siguiente">${ICON.next}</button>
  </div>
  <div class="lfic-progress">
    <span class="lfic-time lfic-elapsed">0:00</span>
    <div class="lfic-track" role="slider" aria-label="Progreso" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="lfic-fill"></i></div>
    <span class="lfic-time lfic-duration">0:00</span>
  </div>
  <div class="lfic-details">
    <button type="button" class="lfic-btn" data-lfic="lyrics" aria-label="Letras" title="Letras">${ICON.lyrics}</button>
    <button type="button" class="lfic-btn" data-lfic="queue" aria-label="Cola" title="Cola">${ICON.queue}</button>
    <button type="button" class="lfic-btn" data-lfic="shuffle" aria-label="Aleatorio" aria-pressed="false" title="Aleatorio">${ICON.shuffle}</button>
    <button type="button" class="lfic-btn" data-lfic="repeat" aria-label="Repetir" aria-pressed="false" title="Repetir">${ICON.repeat}</button>
    <button type="button" class="lfic-btn" data-lfic="favorite" aria-label="Favorito" aria-pressed="false" title="Favorito">${ICON.heart}</button>
    <input class="lfic-volume" type="range" min="0" max="1" step="0.01" aria-label="Volumen">
  </div>
</div>`;

	const summary = root.querySelector(".lfic-summary");
	const title = root.querySelector(".lfic-title");
	const expanded = root.querySelector(".lfic-expanded");
	const artist = root.querySelector(".lfic-artist");
	const lyric = root.querySelector(".lfic-lyric");
	const cover = root.querySelector(".lfic-cover");
	const playButton = root.querySelector('[data-lfic="play"]');
	const favoriteButton = root.querySelector('[data-lfic="favorite"]');
	const shuffleButton = root.querySelector('[data-lfic="shuffle"]');
	const repeatButton = root.querySelector('[data-lfic="repeat"]');
	const elapsed = root.querySelector(".lfic-elapsed");
	const duration = root.querySelector(".lfic-duration");
	const track = root.querySelector(".lfic-track");
	const fill = root.querySelector(".lfic-fill");
	const volume = root.querySelector(".lfic-volume");

	let state = null;
	let shown = false;
	let open = false;
	let timeout = 0;
	let asking = 0;
	let dragging = false;
	let notificationTimer = 0;
	let notificationActive = false;

	const setOpen = (next) => {
		open = Boolean(next);
		root.classList.toggle("is-open", open);
		expanded.hidden = !open;
		summary.setAttribute("aria-expanded", String(open));
		// Al abrir, baja sobre el <main> marcado del proxy para que el lente
		// tenga contenido que doblar también en la tarjeta expandida.
		const island = document.querySelector(".dynaura-island");
		if (island) island.style.top = open ? "60px" : "";
	};

	const setCover = (src) => {
		if (src) {
			if (cover.getAttribute("src") !== src) cover.src = src;
			cover.hidden = false;
		} else {
			cover.hidden = true;
			cover.removeAttribute("src");
		}
	};
	cover.addEventListener("error", () => {
		cover.hidden = true;
	});

	const sync = () => {
		if (!state?.active) return;
		title.textContent = state.title || "Localify";
		artist.textContent = state.artist || "Localify";
		lyric.textContent = state.lyric || "";
		setCover(state.cover || "");
		playButton.innerHTML = state.playing ? ICON.pause : ICON.play;
		playButton.setAttribute("aria-label", state.playing ? "Pausar" : "Reproducir");
		shuffleButton.setAttribute("aria-pressed", String(Boolean(state.shuffle)));
		repeatButton.setAttribute("aria-pressed", String(Boolean(state.repeat)));
		favoriteButton.innerHTML = state.favorite ? ICON.heartFull : ICON.heart;
		favoriteButton.setAttribute("aria-pressed", String(Boolean(state.favorite)));
		const total = Number(state.duration) || 0;
		const current = Number(state.currentTime) || 0;
		const ratio = total ? Math.min(1, Math.max(0, current / total)) : 0;
		fill.style.width = `${(ratio * 100).toFixed(2)}%`;
		elapsed.textContent = clock(current);
		duration.textContent = clock(total);
		track.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
		if (document.activeElement !== volume) volume.value = String(state.volume ?? 0.8);
	};

	const show = () => {
		if (notificationActive) return;
		if (shown && document.querySelector(".lfic-player")) return;
		const app = window.ProxyIsland;
		if (!app?.dynaura?.custom) {
			if (!asking) {
				asking = setTimeout(() => {
					asking = 0;
					show();
				}, 250);
			}
			return;
		}
		shown = true;
		app.dynaura.custom(root, {
			id: "localify-remote",
			duration: null,
			className: "lfic-live",
		});
	};

	const hide = () => {
		if (!shown) return;
		shown = false;
		try {
			window.ProxyIsland?.dynaura?.dismiss?.("localify-remote");
		} catch {}
	};

	// Una notificación del chat (o de cualquier aviso de la isla) manda durante
	// unos segundos. Al terminar, el reproductor de Localify vuelve a su sitio.
	const suppressForNotification = () => {
		if (!state?.active || !shown) return;
		notificationActive = true;
		setOpen(false);
		hide();
		clearInterval(notificationTimer);
		let tries = 0;
		notificationTimer = setInterval(() => {
			tries += 1;
			const island = document.querySelector(".dynaura-island");
			const busy =
				island &&
				!island.hidden &&
				island.dataset.open === "true" &&
				!island.querySelector(".lfic-player");
			if (busy && tries <= 120) return;
			clearInterval(notificationTimer);
			notificationTimer = 0;
			notificationActive = false;
			if (state?.active) {
				shown = false;
				show();
				sync();
			}
		}, 250);
	};
	window.addEventListener("proxyisland:notify", (event) => {
		const type = event.detail?.type;
		if (!type || type === "custom") return;
		suppressForNotification();
	});

	summary.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		setOpen(!open);
	});
	root.addEventListener("pointerdown", (event) => {
		if (event.target.closest("button, input, .lfic-track")) event.stopPropagation();
	});
	root.addEventListener("click", (event) => {
		const button = event.target.closest("[data-lfic]");
		if (!button) return;
		event.preventDefault();
		event.stopPropagation();
		const action = button.dataset.lfic === "play" ? "toggle" : button.dataset.lfic;
		send(action);
	});

	const seek = (event) => {
		const box = track.getBoundingClientRect();
		const ratio = box.width ? Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) : 0;
		if (state?.duration) {
			send("seek", ratio * state.duration);
			fill.style.width = `${(ratio * 100).toFixed(2)}%`;
		}
	};
	track.addEventListener("pointerdown", (event) => {
		event.preventDefault();
		event.stopPropagation();
		dragging = true;
		try {
			track.setPointerCapture(event.pointerId);
		} catch {}
		seek(event);
	});
	track.addEventListener("pointermove", (event) => {
		if (dragging) seek(event);
	});
	const stopDrag = (event) => {
		dragging = false;
		try {
			track.releasePointerCapture(event.pointerId);
		} catch {}
	};
	track.addEventListener("pointerup", stopDrag);
	track.addEventListener("pointercancel", stopDrag);
	volume.addEventListener("pointerdown", (event) => event.stopPropagation());
	volume.addEventListener("input", () => send("volume", Number(volume.value)));

	channel.addEventListener("message", (event) => {
		const data = event.data;
		if (!data || data.type !== "lfic:state") return;
		state = data;
		clearTimeout(timeout);
		timeout = setTimeout(() => {
			state = null;
			hide();
		}, 9000);
		if (!state.active) {
			hide();
			return;
		}
		setOpen(open);
		show();
		sync();
	});

	window.addEventListener("pagehide", hide);
})();
