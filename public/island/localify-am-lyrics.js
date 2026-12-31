/* Apple Music-style lyrics for Localify using @uimaxbai/am-lyrics. */
(() => {
  if (window.__localifyAmLyricsLoaded) return;
  window.__localifyAmLyricsLoaded = true;

  const $ = (selector) => document.querySelector(selector);
  const audio = $("#audio");
  const drawer = $("#lyrics-drawer");
  const linesBox = $("#lyrics-lines");
  if (!audio || !drawer || !linesBox) return;

  let lyricsEl = null;
  let trackKey = "";
  let lastLyricsSignature = "";
  let fallbackTimer = 0;
  let raf = 0;
  let componentReady = false;
  let started = false;
  let startPromise = null;

  const loadAmLyrics = () => {
    if (customElements.get("am-lyrics")) return Promise.resolve(true);
    if (!window.__localifyAmLyricsModule) {
      window.__localifyAmLyricsModule = new Promise((resolve) => {
        const script = document.createElement("script");
        script.type = "module";
        script.src = window.LOCALIFY_AM_LYRICS_SRC || "/vendor/am-lyrics.js";
        script.onload = () => {
          if (customElements.get("am-lyrics")) return resolve(true);
          Promise.race([
            customElements.whenDefined("am-lyrics").then(() => true),
            new Promise((done) => setTimeout(() => done(Boolean(customElements.get("am-lyrics"))), 2500)),
          ]).then(resolve);
        };
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      });
    }
    return window.__localifyAmLyricsModule;
  };

  const escapeXml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&apos;");

  const ttmlTime = (seconds) => {
    const total = Math.max(0, Number(seconds) || 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = Math.floor(total % 60);
    const ms = Math.round((total - Math.floor(total)) * 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  };

  const buildTtml = (lines, track) => {
    if (!Array.isArray(lines) || !lines.length) return "";
    const duration = Math.max(0, Number(track?.duration) || Number(audio.duration) || 0);
    const paragraphs = lines.map((line, index) => {
      const begin = Math.max(0, Number(line.t) || 0);
      const next = lines[index + 1]?.t;
      let end = Number.isFinite(Number(next)) ? Number(next) : duration > begin ? duration : begin + 4;
      if (!(end > begin)) end = begin + 1;
      const words = Array.isArray(line.words) && line.words.length ? line.words : [];
      let inner = escapeXml(line.txt || "");
      if (words.length) {
        inner = words
          .map((word, wordIndex) => {
            const wb = Math.max(begin, Number(word.t) || begin);
            const wn = words[wordIndex + 1]?.t;
            let we = Number.isFinite(Number(wn)) ? Number(wn) : end;
            if (!(we > wb)) we = Math.min(end, wb + 0.6);
            return `<span begin="${ttmlTime(wb)}" end="${ttmlTime(we)}">${escapeXml(word.txt || "")}</span>`;
          })
          .join("");
      }
      return `<p begin="${ttmlTime(begin)}" end="${ttmlTime(end)}">${inner}</p>`;
    });
    const title = escapeXml(track?.title || "");
    const artist = escapeXml(track?.artist || "");
    return `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xml:lang="">
<head><metadata><ttm:title>${title}</ttm:title><ttm:copyright>${artist}</ttm:copyright></metadata></head>
<body><div>${paragraphs.join("")}</div></body></tt>`;
  };

  const ensureElement = () => {
    if (lyricsEl) return lyricsEl;
    lyricsEl = document.createElement("am-lyrics");
    lyricsEl.id = "localify-am-lyrics";
    lyricsEl.setAttribute("highlight-color", "#f5f5f5");
    lyricsEl.setAttribute("font-family", "Inter, system-ui, sans-serif");
    lyricsEl.setAttribute("autoscroll", "");
    lyricsEl.setAttribute("interpolate", "");
    lyricsEl.addEventListener("line-click", (event) => {
      const ms = Number(event.detail?.timestamp);
      if (Number.isFinite(ms) && ms >= 0) {
        try {
          audio.currentTime = ms / 1000;
        } catch {}
      }
    });
    linesBox.insertAdjacentElement("afterend", lyricsEl);
    return lyricsEl;
  };

  const currentTrack = () => {
    try {
      return window.LocalifyServer?.current?.() || null;
    } catch {
      return null;
    }
  };

  const currentLyrics = () => {
    try {
      return window.LocalifyServer?.getLyrics?.() || null;
    } catch {
      return null;
    }
  };

  const applyTrack = (track) => {
    const el = ensureElement();
    const title = String(track?.title || $("#now-title")?.textContent || "").trim();
    const artist = String(track?.artist || $("#now-artist")?.textContent || "").trim();
    const album = String(track?.album || "").trim();
    if (!title) return;
    const durationMs = Math.max(0, Math.round((Number(track?.duration) || Number(audio.duration) || 0) * 1000));
    const query = `${artist} ${title}`.trim();
    el.setAttribute("song-title", title);
    el.setAttribute("song-artist", artist);
    el.setAttribute("song-album", album);
    el.setAttribute("song-duration", String(durationMs));
    el.setAttribute("query", query);
    if (track?.isrc) el.setAttribute("isrc", String(track.isrc));
    else el.removeAttribute("isrc");
    try {
      el.songTitle = title;
      el.songArtist = artist;
      el.songAlbum = album;
      el.songDurationMs = durationMs;
      el.query = query;
    } catch {}
    el.removeAttribute("ttml");
    try {
      el.ttml = undefined;
    } catch {}
    lastLyricsSignature = "";
  };

  const applyLocalLyrics = (track) => {
    const el = lyricsEl;
    if (!el) return;
    const label = String($("#lyrics-track")?.textContent || "").trim();
    const title = String(track?.title || "").trim();
    if (label && title && !label.includes(title)) return;
    const data = currentLyrics();
    const lines = Array.isArray(data?.lines) ? data.lines : [];
    const signature = lines.length
      ? `${lines.length}:${lines[0]?.t ?? ""}:${lines[lines.length - 1]?.t ?? ""}:${lines[0]?.txt ?? ""}`
      : "none";
    if (signature === lastLyricsSignature) return;
    lastLyricsSignature = signature;
    if (lines.length) {
      const ttml = buildTtml(lines, track);
      if (ttml) {
        el.setAttribute("ttml", ttml);
        try {
          el.ttml = ttml;
        } catch {}
      }
    }
  };

  const syncTime = () => {
    if (!lyricsEl) return;
    const ms = Math.round((Number.isFinite(audio.currentTime) ? audio.currentTime : 0) * 1000);
    try {
      lyricsEl.currentTime = ms;
    } catch {
      lyricsEl.setAttribute("currenttime", String(ms));
    }
    try {
      lyricsEl.paused = audio.paused || audio.ended;
    } catch {
      lyricsEl.toggleAttribute("paused", audio.paused || audio.ended);
    }
  };

  const loop = () => {
    if (!lyricsEl) return;
    syncTime();
    if (!audio.paused && !audio.ended) raf = requestAnimationFrame(loop);
  };

  const activate = () => {
    if (!lyricsEl) return;
    drawer.classList.add("am-lyrics-active");
    window.clearTimeout(fallbackTimer);
    fallbackTimer = window.setTimeout(() => {
      if (!drawer.classList.contains("am-lyrics-active")) return;
      const hasComponentLyrics = Array.isArray(lyricsEl?.lyrics) && lyricsEl.lyrics.length > 0;
      const hasOldLyrics = Boolean(linesBox.querySelector(".lyric"));
      if (!hasComponentLyrics && hasOldLyrics) drawer.classList.remove("am-lyrics-active");
    }, 9000);
  };

  const tick = () => {
    const track = currentTrack();
    if (!track) return;
    const key = `${track.id || track.serverId || ""}|${track.title || ""}|${track.artist || ""}|${track.album || ""}|${track.duration || ""}`;
    if (key !== trackKey) {
      trackKey = key;
      applyTrack(track);
      activate();
    } else {
      applyLocalLyrics(track);
    }
  };

  audio.addEventListener("play", () => {
    cancelAnimationFrame(raf);
    if (started && lyricsEl) raf = requestAnimationFrame(loop);
  });
  audio.addEventListener("pause", syncTime);
  audio.addEventListener("seeked", syncTime);
  audio.addEventListener("timeupdate", syncTime);
  audio.addEventListener("loadedmetadata", () => {
    if (started) {
      tick();
      syncTime();
    }
  });

  const start = () => {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      try {
        const ok = await loadAmLyrics();
        if (!ok || started) return;
        started = true;
        componentReady = true;
        ensureElement();
        tick();
        setInterval(tick, 400);
        if (!audio.paused && !audio.ended) raf = requestAnimationFrame(loop);
      } catch (error) {
        console.warn("Localify am-lyrics no disponible:", error);
      }
    })();
    return startPromise;
  };

  const startOnDemand = () => {
    void start().then(() => {
      if (!started) return;
      tick();
      syncTime();
    });
  };

  $("#lyrics-toggle")?.addEventListener("click", startOnDemand);
  const drawerObserver = new MutationObserver(() => {
    if (!drawer.hidden) startOnDemand();
  });
  drawerObserver.observe(drawer, { attributes: true, attributeFilter: ["hidden", "class"] });
  if (!drawer.hidden) startOnDemand();

  audio.addEventListener(
    "play",
    () => {
      void loadAmLyrics();
    },
    { once: true },
  );
})();
