(() => {
	if (window.__localifyIslandLoaded) return;
	window.__localifyIslandLoaded = true;

	const $ = (selector) => document.querySelector(selector);
	const audio = $("#audio");
	if (!(audio instanceof HTMLAudioElement)) return;

	const root = document.createElement("div");
	root.className = "lfic-player";
	root.innerHTML = `
<div class="lfic-top">
  <div class="lfic-cover-wrap">
    <img class="lfic-cover" alt="" hidden>
    <svg class="lfic-note icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-note"/></svg>
  </div>
  <div class="lfic-info">
    <strong class="lfic-title"></strong>
    <span class="lfic-artist"></span>
  </div>
  <div class="lfic-controls">
    <button type="button" class="lfic-btn" data-lfic="prev" aria-label="Canción anterior"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-prev"/></svg></button>
    <button type="button" class="lfic-btn lfic-play" data-lfic="play" aria-label="Reproducir"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-play"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="next" aria-label="Canción siguiente"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-next"/></svg></button>
  </div>
</div>
<div class="lfic-sub">
  <span class="lfic-lyric"></span>
  <div class="lfic-actions">
    <button type="button" class="lfic-btn" data-lfic="lyrics" aria-label="Letras" title="Letras"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="queue" aria-label="Cola" title="Cola"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button>
    <button type="button" class="lfic-btn" data-lfic="more" aria-label="Más controles" aria-expanded="false" title="Más controles"><svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></button>
  </div>
</div>
<div class="lfic-progress">
  <span class="lfic-time lfic-elapsed">0:00</span>
  <div class="lfic-track" role="slider" aria-label="Progreso" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="lfic-fill"></i></div>
  <span class="lfic-time lfic-duration">0:00</span>
</div>
<div class="lfic-details">
  <button type="button" class="lfic-btn" data-lfic="shuffle" aria-label="Aleatorio" aria-pressed="false" title="Aleatorio"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-shuffle"/></svg></button>
  <button type="button" class="lfic-btn" data-lfic="repeat" aria-label="Repetir" aria-pressed="false" title="Repetir"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-repeat"/></svg></button>
  <button type="button" class="lfic-btn" data-lfic="favorite" aria-label="Favorito" aria-pressed="false" title="Favorito"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-heart"/></svg></button>
  <input class="lfic-volume" type="range" min="0" max="1" step="0.01" aria-label="Volumen">
</div>`;

	const cover = root.querySelector(".lfic-cover");
	const title = root.querySelector(".lfic-title");
	const artist = root.querySelector(".lfic-artist");
	const lyric = root.querySelector(".lfic-lyric");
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
	let shownWith = "";
	let dragging = false;
	let controlsKey = "";

	const watchIsland = () => {
		const island = document.querySelector(".dynaura-island");
		if (!island) {
			setTimeout(watchIsland, 200);
			return;
		}
		const paint = () => {
			const box = island.getBoundingClientRect();
			if (box.height > 0) {
				document.documentElement.style.setProperty(
					"--lfic-island-h",
					`${Math.round(box.height)}px`,
				);
			}
		};
		paint();
		new ResizeObserver(paint).observe(island);
	};
	watchIsland();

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

	const syncProgress = () => {
		const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
		const ratio = total ? Math.min(1, Math.max(0, audio.currentTime / total)) : 0;
		fill.style.width = `${(ratio * 100).toFixed(2)}%`;
		elapsed.textContent = clock(audio.currentTime);
		duration.textContent = clock(total);
		track.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
		if (total && "mediaSession" in navigator) {
			try {
				navigator.mediaSession.setPositionState({
					duration: total,
					playbackRate: audio.playbackRate || 1,
					position: Math.min(audio.currentTime, total),
				});
			} catch {}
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

	const paintIslandHeight = () => {
		const island = document.querySelector(".dynaura-island");
		const height = island?.getBoundingClientRect().height || 0;
		if (height > 0) {
			document.documentElement.style.setProperty(
				"--lfic-island-h",
				`${Math.round(height)}px`,
			);
		}
	};

	const sync = () => {
		paintIslandHeight();
		const infoReal = realTrack();
		if (!infoReal) {
			if (shown) hide();
			return;
		}
		const infoTitle = nowTitle();
		const infoArtist = nowArtist() || "Localify";
		const infoCover = nowCover();
		const key = `${infoTitle}|${infoArtist}|${infoCover}`;
		title.textContent = infoTitle;
		artist.textContent = infoArtist;
		setCover(infoCover);
		lyric.textContent = activeLyric();
		syncControls();
		syncProgress();
		if (key !== shownWith) {
			shownWith = key;
			syncMediaSession();
		}
		if (!shown) show();
	};

	const show = () => {
		if (shown && document.querySelector(".lfic-player")) return;
		const app = window.ProxyIsland;
		if (!app?.dynaura?.live) return;
		shown = true;
		document.body.classList.add("lfic-island");
		app.dynaura.live({
			id: "localify-player",
			type: "live",
			duration: null,
			className: "lfic-live",
			custom: root,
		});
	};

	const hide = () => {
		if (!shown) return;
		shown = false;
		document.body.classList.remove("lfic-island");
		try {
			window.ProxyIsland?.dynaura?.dismiss?.("localify-player");
		} catch {}
	};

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
		more: () => {
			const open = root.classList.toggle("is-open");
			root.querySelector('[data-lfic="more"]').setAttribute("aria-expanded", String(open));
		},
	};

	root.addEventListener("click", (event) => {
		const button = event.target.closest("[data-lfic]");
		if (!button) return;
		event.preventDefault();
		event.stopPropagation();
		const action = actions[button.dataset.lfic];
		if (action) action();
	});
	root.addEventListener("pointerdown", (event) => {
		if (event.target.closest("button, input, .lfic-track")) event.stopPropagation();
	});
	root.addEventListener("keydown", (event) => {
		// Localify también escucha el espacio en document; sus botones nativos
		// ya lo manejan y no queremos que el play se pulse dos veces.
		if (event.key === " " || event.key === "Enter") event.stopPropagation();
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

	["play", "pause", "timeupdate", "loadedmetadata", "durationchange", "seeked", "volumechange"].forEach(
		(event) => audio.addEventListener(event, () => {
			syncControls();
			syncProgress();
			if (event === "play" && realTrack()) show();
		}),
	);
	audio.addEventListener("ended", () => {
		syncControls();
		syncProgress();
	});

	const infoObserver = new MutationObserver(sync);
	["#now-title", "#now-artist", "#now-cover"].forEach((selector) => {
		const node = $(selector);
		if (node) infoObserver.observe(node, { subtree: true, childList: true, characterData: true, attributes: true });
	});
	const lyricsNode = $("#lyrics-lines");
	if (lyricsNode) {
		new MutationObserver(sync).observe(lyricsNode, {
			subtree: true,
			childList: true,
			characterData: true,
			attributes: true,
			attributeFilter: ["class", "aria-current"],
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
		if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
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
		paintIslandHeight();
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
	}, 1200);

	sync();
	if (realTrack()) show();
})();
