(() => {
	if (window.__localifyIslandLoaded) return;
	window.__localifyIslandLoaded = true;

	const $ = (selector) => document.querySelector(selector);
	const audio = $("#audio");
	if (!(audio instanceof HTMLAudioElement)) return;

	const root = document.createElement("div");
	root.className = "lfic-player";
	root.innerHTML = `
<button type="button" class="lfic-summary" aria-expanded="false" aria-label="Abrir controles de música">
  <span class="lfic-title"></span>
  <svg class="lfic-chevron icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
</button>
<div class="lfic-expanded" hidden>
  <div class="lfic-meta">
    <div class="lfic-cover-wrap">
      <img class="lfic-cover" alt="" hidden>
      <svg class="lfic-note icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-note"/></svg>
    </div>
    <div class="lfic-info">
      <span class="lfic-artist"></span>
      <span class="lfic-lyric"></span>
    </div>
  </div>
  <div class="lfic-controls">
    <button type="button" class="lfic-btn" data-lfic="prev" aria-label="Canción anterior"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-prev"/></svg></button>
    <button type="button" class="lfic-btn lfic-play" data-lfic="play" aria-label="Reproducir"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-play"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="next" aria-label="Canción siguiente"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-next"/></svg></button>
  </div>
  <div class="lfic-progress">
    <span class="lfic-time lfic-elapsed">0:00</span>
    <div class="lfic-track" role="slider" aria-label="Progreso" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="lfic-fill"></i></div>
    <span class="lfic-time lfic-duration">0:00</span>
  </div>
  <div class="lfic-details">
    <button type="button" class="lfic-btn" data-lfic="lyrics" aria-label="Letras" title="Letras"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="queue" aria-label="Cola" title="Cola"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="shuffle" aria-label="Aleatorio" aria-pressed="false" title="Aleatorio"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-shuffle"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="repeat" aria-label="Repetir" aria-pressed="false" title="Repetir"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-repeat"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="favorite" aria-label="Favorito" aria-pressed="false" title="Favorito"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-heart"/></svg></button>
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
	const shuffleButton = root.querySelector('[data-lfic="shuffle"]');
	const repeatButton = root.querySelector('[data-lfic="repeat"]');
	const favoriteButton = root.querySelector('[data-lfic="favorite"]');
	const volume = root.querySelector(".lfic-volume");
	const elapsed = root.querySelector(".lfic-elapsed");
	const duration = root.querySelector(".lfic-duration");
	const track = root.querySelector(".lfic-track");
	const fill = root.querySelector(".lfic-fill");

	let shown = false;
	let open = false;
	let pinned = false;
	let hoverTimer = 0;
	let shownTitle = "";
	let shownCover = "";
	let shownArtist = "";
	let shownLyric = "";
	let controlsKey = "";
	let progressKey = "";
	let dragging = false;

	const clock = (value) => {
		const total = Math.max(0, Math.floor(Number(value) || 0));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	};

	const nowTitle = () => String($("#now-title")?.textContent || "").trim();
	const nowArtist = () => String($("#now-artist")?.textContent || "").trim();
	const nowCover = () => {
		const image = $("#now-cover img");
		return image ? String(image.currentSrc || image.src || "") : "";
	};
	const realTrack = () =>
		Boolean(nowTitle()) &&
		nowTitle() !== "Elige una canción" &&
		!/^Tu música te espera$/i.test(nowArtist());

	const activeLyric = () => {
		const line = document.querySelector(".lyric.active, .lyric[aria-current='true']");
		return line ? String(line.textContent || "").trim() : "";
	};

	// Si el usuario abre otra página del proxy en otra pestaña, esta pestaña
	// sigue siendo la dueña del audio y comparte el estado por BroadcastChannel.
	const channel =
		typeof BroadcastChannel === "function" ? new BroadcastChannel("localify-player") : null;
	let postTimer = 0;
	const postState = () => {
		if (!channel) return;
		if (!realTrack()) {
			channel.postMessage({ type: "lfic:state", active: false });
			return;
		}
		channel.postMessage({
			type: "lfic:state",
			active: true,
			title: nowTitle(),
			artist: nowArtist(),
			lyric: activeLyric(),
			playing: !audio.paused && !audio.ended,
			currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
			duration: Number.isFinite(audio.duration) ? audio.duration : 0,
			cover: nowCover(),
			shuffle: Boolean($("#shuffle")?.classList.contains("on")),
			repeat: Boolean($("#repeat")?.classList.contains("on")),
			favorite: String($("#fav-current")?.innerHTML || "").includes("heart-filled"),
			volume: audio.volume,
		});
	};
	const queuePost = () => {
		if (!channel || postTimer) return;
		postTimer = setTimeout(() => {
			postTimer = 0;
			postState();
		}, 180);
	};
	if (channel) {
		channel.addEventListener("message", (event) => {
			const data = event.data;
			if (!data || data.type !== "lfic:cmd") return;
			if (data.action === "toggle") click("#play");
			else if (data.action === "next") click("#next");
			else if (data.action === "prev") click("#prev");
			else if (data.action === "shuffle") click("#shuffle");
			else if (data.action === "repeat") click("#repeat");
			else if (data.action === "favorite") click("#fav-current");
			else if (data.action === "lyrics") click("#lyrics-toggle");
			else if (data.action === "queue") click("#queue-toggle");
			else if (data.action === "volume" && Number.isFinite(data.value)) {
				audio.volume = Math.max(0, Math.min(1, Number(data.value)));
			} else if (data.action === "seek" && Number.isFinite(data.value)) {
				audio.currentTime = Math.max(0, Number(data.value));
			}
			setTimeout(queuePost, 80);
		});
		setInterval(postState, 3000);
	}

	cover.addEventListener("error", () => {
		cover.hidden = true;
	});

	const setCover = (src) => {
		if (src === shownCover) return;
		shownCover = src;
		if (src) {
			cover.src = src;
			cover.hidden = false;
		} else {
			cover.hidden = true;
			cover.removeAttribute("src");
		}
	};

	const syncControls = () => {
		const playing = !audio.paused;
		const shuffle = $("#shuffle");
		const shuffleOn = shuffle?.classList.contains("on") || shuffle?.getAttribute("aria-pressed") === "true";
		const repeat = $("#repeat");
		const repeatOn = repeat?.classList.contains("on") || repeat?.getAttribute("aria-pressed") === "true";
		const repeatOne = String(repeat?.innerHTML || "").includes("repeat-one");
		const favorite = $("#fav-current");
		const favoriteOn = String(favorite?.innerHTML || "").includes("heart-filled");
		const key = `${playing}|${shuffleOn}|${repeatOn}|${repeatOne}|${favoriteOn}|${audio.volume}`;
		if (key === controlsKey) return;
		controlsKey = key;

		playButton.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${playing ? "pause" : "play"}"/></svg>`;
		playButton.setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
		playButton.title = playing ? "Pausar" : "Reproducir";
		shuffleButton.setAttribute("aria-pressed", String(Boolean(shuffleOn)));
		repeatButton.setAttribute("aria-pressed", String(Boolean(repeatOn)));
		repeatButton.title = repeatOne ? "Repetir una" : "Repetir";
		favoriteButton.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${favoriteOn ? "heart-filled" : "heart"}"/></svg>`;
		favoriteButton.setAttribute("aria-pressed", String(favoriteOn));
		if (document.activeElement !== volume) volume.value = String(audio.volume);
	};

	const syncProgress = () => {
		const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
		const ratio = total ? Math.min(1, Math.max(0, audio.currentTime / total)) : 0;
		const key = `${Math.round(ratio * 200)}|${Math.floor(audio.currentTime)}|${Math.floor(total)}`;
		if (key === progressKey) return;
		progressKey = key;
		fill.style.width = `${(ratio * 100).toFixed(2)}%`;
		elapsed.textContent = clock(audio.currentTime);
		duration.textContent = clock(total);
		track.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
	};

	const syncMediaSession = () => {
		if (!("mediaSession" in navigator)) return;
		const art = nowCover();
		try {
			navigator.mediaSession.metadata = new MediaMetadata({
				title: nowTitle() || "Localify",
				artist: nowArtist() || "Localify",
				album: "Localify",
				artwork: art ? [{ src: art, sizes: "512x512" }] : [],
			});
		} catch {}
	};

	const syncExpanded = () => {
		if (!open) return;
		const nextArtist = nowArtist() || "Localify";
		if (nextArtist !== shownArtist) {
			shownArtist = nextArtist;
			artist.textContent = nextArtist;
		}
		const line = activeLyric();
		if (line !== shownLyric) {
			shownLyric = line;
			lyric.textContent = line;
			lyric.hidden = !line;
		}
		syncControls();
		syncProgress();
		syncIslandSize();
	};

	const markHeader = (force = false) => {
		const header = document.querySelector(".layout .top, .top");
		if (!header) return;
		if (force && header.hasAttribute("data-glisse-backdrop")) {
			header.removeAttribute("data-glisse-backdrop");
			requestAnimationFrame(() => header.setAttribute("data-glisse-backdrop", ""));
			return;
		}
		if (!header.hasAttribute("data-glisse-backdrop")) {
			header.setAttribute("data-glisse-backdrop", "");
		}
	};

	// En /localify manda la barra normal del reproductor. La isla solo se
	// muestra fuera de Localify (páginas del proxy, que usan localify-global.js).
	const islandAllowed = () => {
		if (document.body.classList.contains("lfic-proxy")) return false;
		if (location.pathname.startsWith("/localify")) return false;
		return true;
	};

	const show = () => {
		if (!islandAllowed()) {
			if (shown) hide();
			return;
		}
		if (notificationActive) return;
		if (shown && document.querySelector(".lfic-player")) return;
		lastIslandSize = "";
		const app = window.ProxyIsland;
		if (!app?.dynaura?.custom) return;
		shown = true;
		document.body.classList.add("lfic-island");
		app.dynaura.custom(root, {
			id: "localify-player",
			duration: null,
			className: "lfic-live",
		});
		markHeader();
		setTimeout(() => markHeader(true), 500);
	};

	const hide = () => {
		if (!shown) return;
		shown = false;
		lastIslandSize = "";
		document.body.classList.remove("lfic-island");
		try {
			window.ProxyIsland?.dynaura?.dismiss?.("localify-player");
		} catch {}
	};

	let lastIslandSize = "";
	const syncIslandSize = () => {
		const island = root.closest(".dynaura-island");
		if (!island) return;
		const width = root.offsetWidth;
		const height = summary.offsetHeight + (open ? expanded.offsetHeight : 0);
		const key = `${width}x${height}`;
		if (!width || !height || key === lastIslandSize) return;
		lastIslandSize = key;
		island.style.width = `${width}px`;
		island.style.height = `${height}px`;
		island.style.borderRadius = `${Math.min(height / 2, 32)}px`;
	};

	const setOpen = (next, pin = null) => {
		open = Boolean(next);
		if (pin !== null) pinned = Boolean(pin);
		if (!open) pinned = false;
		expanded.hidden = !open;
		root.classList.toggle("is-open", open);
		syncIslandSize();
		summary.setAttribute("aria-expanded", String(open));
		summary.setAttribute("aria-label", open ? "Cerrar controles de música" : "Abrir controles de música");
		const main = document.querySelector(".main");
		if (main) {
			if (open) main.setAttribute("data-glisse-backdrop", "");
			else main.removeAttribute("data-glisse-backdrop");
		}
		if (open) syncExpanded();
		else markHeader();
		syncIslandSize();
	};

	let notificationTimer = 0;
	let notificationActive = false;
	const suppressForNotification = () => {
		if (!realTrack() || !shown) return;
		notificationActive = true;
		if (open) setOpen(false, false);
		hide();
		clearInterval(notificationTimer);
		let tries = 0;
		notificationTimer = setInterval(() => {
			tries += 1;
			const island = document.querySelector(".dynaura-island");
			const active =
				island &&
				!island.hidden &&
				island.dataset.open === "true" &&
				!island.querySelector(".lfic-player");
			if (active && tries <= 120) return;
			clearInterval(notificationTimer);
			notificationTimer = 0;
			notificationActive = false;
			if (realTrack()) {
				shown = false;
				show();
			}
		}, 250);
	};
	window.addEventListener("proxyisland:notify", (event) => {
		const type = event.detail?.type;
		if (!type || type === "custom") return;
		suppressForNotification();
	});

	const lyricsDrawer = $("#lyrics-drawer");
	const syncLyricsMode = () => {
		const active = Boolean(
			lyricsDrawer &&
				!lyricsDrawer.hidden &&
				lyricsDrawer.classList.contains("fullscreen"),
		);
		document.body.classList.toggle("lfic-lyrics-open", active);
		if (active && open) setOpen(false, false);
	};
	if (lyricsDrawer) {
		new MutationObserver(syncLyricsMode).observe(lyricsDrawer, {
			attributes: true,
			attributeFilter: ["class", "hidden"],
		});
		syncLyricsMode();
	}

	const syncSummary = () => {
		if (!realTrack()) {
			if (shown) hide();
			return;
		}
		const nextTitle = nowTitle();
		if (nextTitle !== shownTitle) {
			shownTitle = nextTitle;
			title.textContent = nextTitle;
			summary.setAttribute("aria-label", `Abrir controles de ${nextTitle}`);
			syncMediaSession();
		}
		const nextCover = nowCover();
		if (nextCover !== shownCover) setCover(nextCover);
		if (!shown) show();
		if (open) syncExpanded();
		queuePost();
	};

	summary.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (!open) setOpen(true, true);
		else if (!pinned) pinned = true;
		else setOpen(false, false);
	});

	root.addEventListener("pointerenter", (event) => {
		if (event.pointerType !== "mouse" || open) return;
		clearTimeout(hoverTimer);
		hoverTimer = setTimeout(() => setOpen(true, false), 180);
	});
	root.addEventListener("pointerleave", (event) => {
		if (event.pointerType !== "mouse") return;
		clearTimeout(hoverTimer);
		if (open && !pinned) setOpen(false, false);
	});
	root.addEventListener("pointerdown", (event) => {
		if (event.pointerType === "mouse" && open && !event.target.closest(".lfic-summary")) {
			pinned = true;
		}
		if (event.target.closest("button, input, .lfic-track")) event.stopPropagation();
	});
	root.addEventListener("keydown", (event) => {
		if (event.key === " " || event.key === "Enter") event.stopPropagation();
	});

	const click = (selector) => $(selector)?.click();
	const actions = {
		prev: () => click("#prev"),
		play: () => click("#play"),
		next: () => click("#next"),
		lyrics: () => click("#lyrics-toggle"),
		queue: () => click("#queue-toggle"),
		shuffle: () => {
			click("#shuffle");
			setTimeout(syncControls, 40);
		},
		repeat: () => {
			click("#repeat");
			setTimeout(syncControls, 40);
		},
		favorite: () => {
			click("#fav-current");
			setTimeout(syncControls, 40);
		},
	};
	root.addEventListener("click", (event) => {
		const button = event.target.closest("[data-lfic]");
		if (!button) return;
		event.preventDefault();
		event.stopPropagation();
		actions[button.dataset.lfic]?.();
	});

	const seekFromPointer = (event) => {
		const box = track.getBoundingClientRect();
		const ratio = box.width ? Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) : 0;
		if (Number.isFinite(audio.duration) && audio.duration > 0) {
			audio.currentTime = ratio * audio.duration;
			syncProgress();
		}
	};
	track.addEventListener("pointerdown", (event) => {
		event.preventDefault();
		event.stopPropagation();
		dragging = true;
		try {
			track.setPointerCapture(event.pointerId);
		} catch {}
		seekFromPointer(event);
	});
	track.addEventListener("pointermove", (event) => {
		if (dragging) seekFromPointer(event);
	});
	const stopDrag = (event) => {
		dragging = false;
		try {
			track.releasePointerCapture(event.pointerId);
		} catch {}
	};
	track.addEventListener("pointerup", stopDrag);
	track.addEventListener("pointercancel", stopDrag);

	volume.addEventListener("input", () => {
		const value = Math.min(1, Math.max(0, Number(volume.value) || 0));
		audio.volume = value;
		const native = $("#volume");
		if (native) {
			native.value = String(value);
			native.dispatchEvent(new Event("input", { bubbles: true }));
		}
	});
	volume.addEventListener("pointerdown", (event) => event.stopPropagation());

	audio.addEventListener("play", () => {
		if (open) syncControls();
		queuePost();
	});
	audio.addEventListener("pause", () => {
		if (open) syncControls();
		queuePost();
	});
	audio.addEventListener("timeupdate", () => {
		if (open) syncExpanded();
	});
	audio.addEventListener("loadedmetadata", () => {
		syncSummary();
		if (open) syncExpanded();
	});
	audio.addEventListener("durationchange", () => {
		if (open) syncExpanded();
	});
	audio.addEventListener("seeked", () => {
		if (open) syncExpanded();
		queuePost();
	});
	audio.addEventListener("ended", () => {
		if (open) syncControls();
	});
	audio.addEventListener("volumechange", () => {
		if (open) syncControls();
	});
	window.addEventListener("pagehide", () => {
		try {
			const user = String(window.LOCALIFY_USER?.username || "").trim().toLowerCase() || "anon";
			const key = "localify.playback.v1:" + encodeURIComponent(user);
			const saved = JSON.parse(localStorage.getItem(key) || "null");
			if (!saved) return;
			saved.currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
			saved.wasPlaying = !audio.paused && !audio.ended;
			localStorage.setItem(key, JSON.stringify(saved));
		} catch {}
	});

	// Proxy dentro de la misma pestaña: el audio sigue en este documento y el
	// proxy navega en un iframe; la isla remota del iframe controla este audio.
	const proxyFrame = document.createElement("iframe");
	proxyFrame.id = "lfic-proxy-frame";
	proxyFrame.title = "Proxy Web";
	proxyFrame.hidden = true;
	document.body.append(proxyFrame);
	let proxyOpen = false;
	const localifyTitle = document.title;
	const syncProxyTitle = () => {
		if (!proxyOpen) return;
		try {
			const next = proxyFrame.contentWindow.document.title;
			if (next) document.title = next;
		} catch {
			document.title = "Proxy Web";
		}
	};
	const proxyPath = () => {
		try {
			const frameWindow = proxyFrame.contentWindow;
			if (frameWindow.location.href === "about:blank") return "";
			return (
				frameWindow.location.pathname +
				frameWindow.location.search +
				frameWindow.location.hash
			);
		} catch {
			return "";
		}
	};
	const openProxy = (event, path = "", push = true) => {
		event?.preventDefault();
		document.body.classList.add("lfic-proxy");
		proxyFrame.hidden = false;
		const current = proxyPath();
		const target = path || current || "/";
		if (current !== target) proxyFrame.src = target;
		proxyOpen = true;
		document.title = "Proxy Web";
		syncProxyTitle();
		if (push) history.pushState({ lficProxy: true }, "", target);
	};
	const closeProxy = (push = true) => {
		if (!proxyOpen) return;
		proxyOpen = false;
		proxyFrame.hidden = true;
		try {
			proxyFrame.contentWindow.document
				.querySelectorAll("audio, video")
				.forEach((media) => media.pause());
		} catch {}
		document.body.classList.remove("lfic-proxy");
		document.title = localifyTitle;
		if (push) history.pushState(null, "", "/localify/");
	};
	proxyFrame.addEventListener("load", () => {
		if (!proxyOpen) return;
		syncProxyTitle();
		const path = proxyPath();
		if (path && path !== location.pathname + location.search + location.hash) {
			history.replaceState({ lficProxy: true }, "", path);
		}
	});
	document.addEventListener("click", (event) => {
		const link = event.target.closest(".lfic-back");
		if (!link) return;
		// Sin música cargada no hay nada que conservar: navega de verdad al
		// proxy en vez de simular la URL con el iframe.
		if (!realTrack() && !audio.currentSrc && audio.paused) {
			event.preventDefault();
			location.assign(link.getAttribute("href") || "/");
			return;
		}
		openProxy(event);
	});
	window.addEventListener("message", (event) => {
		if (event.origin !== location.origin) return;
		if (event.data?.type === "lfic:open-localify") closeProxy();
	});
	window.addEventListener("popstate", () => {
		if (location.pathname.startsWith("/localify")) {
			if (proxyOpen) closeProxy(false);
			return;
		}
		const path = location.pathname + location.search + location.hash;
		if (!proxyOpen) openProxy(null, path, false);
		else proxyFrame.src = path;
	});

	new MutationObserver(syncSummary).observe($("#now-title") || document.body, {
		subtree: true,
		childList: true,
		characterData: true,
	});
	const coverHost = $("#now-cover");
	if (coverHost) {
		new MutationObserver(syncSummary).observe(coverHost, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["src"],
		});
	}

	if ("mediaSession" in navigator) {
		const set = (action, handler) => {
			try {
				navigator.mediaSession.setActionHandler(action, handler);
			} catch {}
		};
		set("play", () => click("#play"));
		set("pause", () => click("#play"));
		set("previoustrack", () => click("#prev"));
		set("nexttrack", () => click("#next"));
		set("seekbackward", (details) => {
			audio.currentTime = Math.max(0, audio.currentTime - (details.seekOffset || 10));
		});
		set("seekforward", (details) => {
			audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + (details.seekOffset || 10));
		});
		set("seekto", (details) => {
			if (Number.isFinite(details.seekTime)) audio.currentTime = details.seekTime;
		});
	}

	document.addEventListener("keydown", (event) => {
		if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !open) return;
		const active = document.activeElement;
		if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
		if (event.key === "ArrowRight") {
			event.preventDefault();
			audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 5);
		} else if (event.key === "ArrowLeft") {
			event.preventDefault();
			audio.currentTime = Math.max(0, audio.currentTime - 5);
		} else if (event.key.toLowerCase() === "n") {
			event.preventDefault();
			click("#next");
		} else if (event.key.toLowerCase() === "p") {
			event.preventDefault();
			click("#prev");
		}
	});

	setInterval(() => {
		if (!realTrack()) {
			if (shown) hide();
			return;
		}
		if (!shown) {
			show();
			return;
		}
		if (!document.querySelector(".lfic-player")) {
			const island = document.querySelector(".dynaura-island");
			if (!island || island.dataset.open !== "true") {
				shown = false;
				show();
			}
		}
	}, 5000);

	syncSummary();
})();
