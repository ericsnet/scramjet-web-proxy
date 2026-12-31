(() => {
	if (window.__nowPlayingLoaded) return;
	window.__nowPlayingLoaded = true;

	const infoMap = new WeakMap();
	let current = null;
	let lastLine = "";
	let lastTrail = "";
	let lastUpdateAt = 0;

	function api() {
		return window.ProxyIsland;
	}

	function waitForApi(callback, tries = 30) {
		const app = api();
		if (app) {
			callback(app);
			return;
		}
		if (tries <= 0) return;
		setTimeout(() => waitForApi(callback, tries - 1), 100);
	}

	function fmt(seconds) {
		const total = Math.max(0, Math.floor(Number(seconds) || 0));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	}

	function filename(src) {
		try {
			const url = new URL(src, location.href);
			const name = decodeURIComponent(url.pathname.split("/").pop() || "");
			return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
		} catch {
			return "";
		}
	}

	function lyricLine(lyrics, time) {
		const lines = Array.isArray(lyrics?.synced) ? lyrics.synced : [];
		if (!lines.length) return "";
		let low = 0;
		let high = lines.length - 1;
		let found = -1;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (Number(lines[mid].t) <= time) {
				found = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}
		return found >= 0 ? String(lines[found].text || "").trim() : "";
	}

	function infoFor(media) {
		let info = infoMap.get(media);
		if (!info) {
			const video = media.tagName === "VIDEO";
			info = {
				title:
					media.dataset.songTitle ||
					media.title ||
					filename(media.currentSrc) ||
					(video ? "Vídeo" : "Audio"),
				artist: media.dataset.songArtist || "",
				messageId: media.dataset.songMessage || "",
				channelId: media.dataset.songChannel || "",
				hasLyrics: media.dataset.songLyrics === "1",
				lyrics: null,
				generic: !media.dataset.songTitle,
			};
			infoMap.set(media, info);
		}
		return info;
	}

	function payloadFor(info, media) {
		const line = lyricLine(info.lyrics, media.currentTime);
		const title = info.artist ? `${info.artist} - ${info.title}` : info.title;
		const description =
			line ||
			info.title ||
			(media.tagName === "VIDEO" ? "Reproduciendo vídeo" : "Reproduciendo audio");
		const hasSynced = Boolean(info.lyrics?.synced?.length);
		const payload = {
			id: "now-playing",
			title,
			description,
			kind: hasSynced ? "wave" : "timer",
			duration: null,
			trailing: fmt(media.currentTime),
		};
		if (media.dataset.localifyGlobal === "1") {
			payload.button = {
				title: media.paused ? "Reproducir" : "Pausar",
				onClick: () => {
					if (media.paused) media.play().catch(() => {});
					else media.pause();
				},
			};
		} else if (info.messageId) {
			payload.button = {
				title: info.hasLyrics || info.lyrics ? "Letras" : "Abrir chat",
				onClick: () => openLyrics(info),
			};
			payload.onClick = () => openLyrics(info);
		}
		return { payload, line };
	}

	function activate(media) {
		if (!(media instanceof HTMLMediaElement)) return;
		const info = infoFor(media);
		if (media.tagName === "VIDEO" && info.generic) return;
		current = media;
		lastLine = "";
		lastTrail = "";
		lastUpdateAt = 0;
		waitForApi((app) => {
			if (current !== media || media.paused) return;
			const { payload, line } = payloadFor(info, media);
			lastLine = line;
			lastTrail = payload.trailing;
			app.dynaura.live(payload);
		});
	}

	function update(media, force = false) {
		if (current !== media) return;
		const now = Date.now();
		if (!force && now - lastUpdateAt < 900) return;
		lastUpdateAt = now;
		const app = api();
		if (!app) return;
		const info = infoFor(media);
		const { payload, line } = payloadFor(info, media);
		if (!force && line === lastLine && payload.trailing === lastTrail) return;
		lastLine = line;
		lastTrail = payload.trailing;
		app.dynaura.update("now-playing", {
			description: payload.description,
			trailing: payload.trailing,
			kind: payload.kind,
			button: payload.button,
		});
	}

	function pause(media) {
		if (media.ended) return;
		if (current !== media) return;
		current = null;
		const info = infoFor(media);
		const app = api();
		if (!app) return;
		if (media.dataset.localifyGlobal === "1") {
			app.dynaura.update("now-playing", {
				type: "info",
				title: info.title,
				description: "Pausado",
				duration: null,
				trailing: undefined,
				button: {
					title: "Reproducir",
					onClick: () => media.play().catch(() => {}),
				},
			});
			return;
		}
		app.dynaura.update("now-playing", {
			type: "live",
			title: "Pausado",
			description: info.artist ? `${info.artist} - ${info.title}` : info.title,
			duration: 2500,
			trailing: undefined,
		});
	}

	function end(media) {
		if (current === media) current = null;
		const app = api();
		app?.dynaura.dismiss("now-playing");
	}

	function openLyrics(info) {
		if (!info?.messageId) return;
		if (location.pathname === "/chat" && typeof window.openChatLyrics === "function") {
			window.openChatLyrics(info.messageId);
			return;
		}
		const url = new URL("/chat", location.origin);
		url.searchParams.set("channel", info.channelId || "general");
		url.searchParams.set("message", info.messageId);
		url.searchParams.set("lyrics", "1");
		location.href = url.pathname + url.search;
	}

	function bind(media) {
		if (media.dataset.nowPlayingBound === "1") return;
		media.dataset.nowPlayingBound = "1";
		media.addEventListener("pause", () => pause(media));
		media.addEventListener("ended", () => end(media));
		media.addEventListener("timeupdate", () => update(media));
		media.addEventListener("seeked", () => update(media, true));
	}

	function register(media, info = {}) {
		if (!(media instanceof HTMLMediaElement)) return;
		const existing = infoMap.get(media) || {};
		infoMap.set(media, { ...existing, ...info });
		bind(media);
	}

	function updateLyrics(media, lyrics) {
		if (!(media instanceof HTMLMediaElement)) return;
		const info = infoFor(media);
		info.lyrics = lyrics;
		info.hasLyrics = Boolean(lyrics?.synced?.length || lyrics?.plain);
		if (current === media) update(media, true);
	}

	window.NowPlaying = { register, updateLyrics };

	document.addEventListener(
		"play",
		(event) => {
			const media = event.target;
			if (!(media instanceof HTMLMediaElement)) return;
			if (!infoMap.has(media)) register(media, {});
			bind(media);
			activate(media);
		},
		true,
	);
})();
