(() => {
	const api = window.LocalifyServer;
	if (!api) return;
	const user = window.LOCALIFY_USER || {};
	const state = {
		serverTracks: [],
		quota: null,
		processing: new Set(),
		fingerprints: new Set(),
		sourceKeys: new Set(),
		uploadQueue: [],
		uploadActive: 0,
		uploadTotal: 0,
		uploadDone: 0,
		uploadSkipped: 0,
		uploadErrors: 0,
		uploadSent: 0,
		uploadCurrent: "",
		activeNames: [],
		serverSignature: "",
		renderFrame: 0,
		quotaBlocked: false,
		queuedKeys: new Set(),
		reserved: new Set(),
		idleTimer: 0,
		loadInFlight: false,
		pollTimer: 0,
		linkPlayed: false,
		serverLoaded: false,
		watchHandle: null,
		watchName: "",
		watchPermission: "",
		watchBusy: false,
		lastWatchScan: 0,
		repairedIds: new Set(),
		repairBusy: false,
	};
	let panel;
	let progressBox;
	let progressText;
	let progressBar;
	let progressError;
	let quotaEl;
	let shareModal = null;
	let watchBox;
	let watchText;

	const AUDIO_RE = /\.(mp3|flac|ogg|oga|opus|wav|m4a|aac|wma|aif|aiff|ape|alac|webm|mp4)$/i;
	const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
	const filePath = (file) => String(file?.webkitRelativePath || file?.name || "");
	const fileKeyOf = (file) => `${file.name}|${file.size}|${file.lastModified}`;
	const badArtist = (value) => {
		const text = String(value || "").trim();
		return !text || text === "Artista desconocido" || /^\d+$/.test(text);
	};
	const sortFiles = (files) =>
		[...files].sort((a, b) => collator.compare(filePath(a), filePath(b)));
	const baseName = (value) => {
		const clean = String(value || "").replace(/\\/g, "/");
		const parts = clean.split("/").filter(Boolean);
		return parts.length ? parts[parts.length - 1] : clean;
	};
	const sortTracks = (tracks) =>
		tracks.sort(
			(a, b) =>
				collator.compare(baseName(a.path || a.name || ""), baseName(b.path || b.name || "")) ||
				collator.compare(String(a.title || ""), String(b.title || "")) ||
				collator.compare(String(a.artist || ""), String(b.artist || "")),
		);
	const uploadLanes = () => {
		// En ChromeOS, siempre de una en una: es donde más se nota la carga y así
		// el orden de subida es estrictamente el de la carpeta.
		if (/CrOS/i.test(navigator.userAgent || "")) return 1;
		return (navigator.deviceMemory || 4) >= 8 && (navigator.hardwareConcurrency || 4) >= 8
			? 2
			: 1;
	};
	const escapeHtml = (value) =>
		String(value ?? "")
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;")
			.replaceAll('"', "&quot;")
			.replaceAll("'", "&#39;");
	const norm = (value) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
	const localKey = (track) =>
		`${norm(track?.title)}|${norm(track?.artist)}|${norm(track?.album)}|${Math.round(
			Number(track?.duration) || 0,
		)}`;
	const looseKey = (track) =>
		`${norm(track?.title)}|${norm(track?.artist)}|${norm(track?.album)}`;
	const fingerprint = ({ title, artist, album, duration }) =>
		`${norm(title)}|${norm(artist)}|${norm(album)}|${Math.max(0, Math.round(Number(duration) || 0))}`;
	const titleFromName = (name) => {
		const base = String(name || "").replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ");
		const parts = base.split(/\s[-–—]\s/);
		return parts.length > 1 ? parts.slice(1).join(" - ") : base;
	};
	const artistFromName = (name) => {
		const base = String(name || "").replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ");
		const parts = base.split(/\s[-–—]\s/);
		return parts.length > 1 ? parts[0] : "Artista desconocido";
	};
	const formatBytes = (bytes) => {
		const value = Math.max(0, Number(bytes) || 0);
		if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
		if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
		if (value >= 1024) return `${Math.round(value / 1024)} KB`;
		return `${value} B`;
	};
	const apiFetch = async (url, options = {}) => {
		const response = await fetch(url, {
			cache: "no-store",
			...options,
			headers: { Accept: "application/json", ...(options.headers || {}) },
		});
		let data = {};
		try {
			data = await response.json();
		} catch {}
		if (!response.ok) {
			const error = new Error(data.message || "No se pudo completar la acción.");
			error.status = response.status;
			error.data = data;
			throw error;
		}
		return data;
	};

	function scheduleRender() {
		if (state.renderFrame) return;
		state.renderFrame = requestAnimationFrame(() => {
			state.renderFrame = 0;
			api.render();
		});
	}

	function createPanel() {
		const importBox = document.querySelector(".import");
		if (!importBox) return;
		panel = document.createElement("div");
		panel.className = "lf-server-panel";
		panel.innerHTML = `
			<div class="lf-server-head">
				<div><span class="lf-server-eyebrow">Servidor</span><strong>Tu música en la nube</strong></div>
				<span class="lf-server-quota" id="lf-server-quota"></span>
			</div>
			<div class="lf-server-actions">
				<button class="btn" type="button" id="lf-server-files">Subir archivos</button>
				<button class="btn" type="button" id="lf-server-folder">Subir carpeta</button>
				<button class="btn" type="button" id="lf-server-library">Subir toda mi biblioteca</button>
			</div>
			<div class="lf-server-progress" id="lf-server-progress" hidden>
				<div class="lf-server-bar"><i id="lf-server-bar"></i></div>
				<p id="lf-server-progress-text"></p>
				<p class="lf-server-error" id="lf-server-progress-error"></p>
			</div>
			<div class="lf-watch" id="lf-server-watch" hidden>
				<p id="lf-watch-text"></p>
				<div class="lf-watch-actions">
					<button class="btn" type="button" id="lf-watch-scan">Buscar nuevas ahora</button>
					<button class="btn" type="button" id="lf-watch-connect" hidden>Reconectar carpeta</button>
					<button class="btn lf-watch-stop" type="button" id="lf-watch-stop">Dejar de vigilar</button>
				</div>
			</div>`;
		importBox.insertAdjacentElement("afterend", panel);
		quotaEl = panel.querySelector("#lf-server-quota");
		progressBox = panel.querySelector("#lf-server-progress");
		progressText = panel.querySelector("#lf-server-progress-text");
		progressBar = panel.querySelector("#lf-server-bar");
		progressError = panel.querySelector("#lf-server-progress-error");
		watchBox = panel.querySelector("#lf-server-watch");
		watchText = panel.querySelector("#lf-watch-text");

		const filesInput = document.createElement("input");
		filesInput.type = "file";
		filesInput.multiple = true;
		filesInput.accept = "audio/*,.mp3,.flac,.ogg,.oga,.opus,.wav,.m4a,.aac,.wma,.aif,.aiff,.ape,.alac";
		filesInput.hidden = true;
		filesInput.id = "lf-server-files-input";
		document.body.appendChild(filesInput);

		const folderInput = document.createElement("input");
		folderInput.type = "file";
		folderInput.multiple = true;
		folderInput.webkitdirectory = true;
		folderInput.directory = true;
		folderInput.accept = "audio/*,.mp3,.flac,.ogg,.oga,.opus,.wav,.m4a,.aac,.wma,.aif,.aiff,.ape,.alac";
		folderInput.hidden = true;
		folderInput.id = "lf-server-folder-input";
		document.body.appendChild(folderInput);

		panel.querySelector("#lf-server-files").addEventListener("click", () => filesInput.click());
		panel.querySelector("#lf-server-folder").addEventListener("click", () => void chooseUploadFolder(folderInput));
		panel.querySelector("#lf-watch-scan").addEventListener("click", () => void scanWatch({ force: true, announce: true }));
		panel.querySelector("#lf-watch-connect").addEventListener("click", async () => {
			if (!state.watchHandle?.requestPermission) return;
			try {
				state.watchPermission = await state.watchHandle.requestPermission({ mode: "read" });
			} catch {
				state.watchPermission = "prompt";
			}
			renderWatch();
			if (state.watchPermission === "granted") void scanWatch({ force: true });
		});
		panel.querySelector("#lf-watch-stop").addEventListener("click", async () => {
			await clearWatchHandle();
			state.watchHandle = null;
			state.watchName = "";
			state.watchPermission = "";
			renderWatch();
			setProgressMessage("Vigilancia de carpeta desactivada.");
		});
		panel.querySelector("#lf-server-library").addEventListener("click", () => {
			const files = api.getTracks().filter((track) => track.file && !track.serverId).map((track) => track.file);
			if (!files.length) {
				setProgressMessage("No hay canciones locales pendientes de subir.");
				return;
			}
			queueFiles(files);
		});
		filesInput.addEventListener("change", () => {
			const files = [...(filesInput.files || [])];
			filesInput.value = "";
			queueFiles(files);
		});
		folderInput.addEventListener("change", () => {
			const files = [...(folderInput.files || [])];
			folderInput.value = "";
			queueFiles(files);
			if (typeof window.showDirectoryPicker !== "function") {
				setProgressMessage(
					"Para vigilar la carpeta y subir canciones nuevas automáticamente, usa Chrome o Edge.",
				);
			}
		});
	}

	const WATCH_DB = "localify-upload-watch-v1";

	function openWatchDB() {
		return new Promise((resolve, reject) => {
			const request = indexedDB.open(WATCH_DB, 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains("handles")) {
					request.result.createObjectStore("handles");
				}
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	}

	async function saveWatchHandle(handle) {
		const db = await openWatchDB();
		try {
			await new Promise((resolve, reject) => {
				const tx = db.transaction("handles", "readwrite");
				tx.objectStore("handles").put(handle, "folder");
				tx.oncomplete = resolve;
				tx.onerror = () => reject(tx.error);
				tx.onabort = () => reject(tx.error || new Error("No se pudo guardar la carpeta"));
			});
		} finally {
			db.close();
		}
	}

	async function loadWatchHandle() {
		const db = await openWatchDB();
		try {
			return await new Promise((resolve, reject) => {
				const request = db.transaction("handles").objectStore("handles").get("folder");
				request.onsuccess = () => resolve(request.result || null);
				request.onerror = () => reject(request.error);
			});
		} finally {
			db.close();
		}
	}

	async function clearWatchHandle() {
		try {
			const db = await openWatchDB();
			try {
				await new Promise((resolve, reject) => {
					const tx = db.transaction("handles", "readwrite");
					tx.objectStore("handles").delete("folder");
					tx.oncomplete = resolve;
					tx.onerror = () => reject(tx.error);
				});
			} finally {
				db.close();
			}
		} catch {}
	}

	async function readWatchFiles(directory, prefix = "") {
		const files = [];
		for await (const [name, entry] of directory.entries()) {
			const relative = prefix ? `${prefix}/${name}` : `${directory.name}/${name}`;
			if (entry.kind === "directory") {
				files.push(...(await readWatchFiles(entry, relative)));
				continue;
			}
			if (!AUDIO_RE.test(name) && !/\.lrc$/i.test(name)) continue;
			const file = await entry.getFile();
			try {
				Object.defineProperty(file, "webkitRelativePath", {
					value: relative,
					configurable: true,
				});
			} catch {}
			files.push(file);
		}
		return files;
	}

	function renderWatch() {
		if (!watchBox) return;
		if (!state.watchHandle) {
			watchBox.hidden = true;
			return;
		}
		watchBox.hidden = false;
		const granted = state.watchPermission === "granted";
		watchText.textContent = granted
			? `Vigilando «${state.watchName}» · las canciones nuevas se suben solas.`
			: `Carpeta «${state.watchName}» guardada · falta permiso para revisarla.`;
		panel.querySelector("#lf-watch-scan").hidden = !granted;
		panel.querySelector("#lf-watch-connect").hidden = granted;
	}

	async function scanWatch({ force = false, announce = false } = {}) {
		if (!state.watchHandle || state.watchBusy) return;
		if (state.watchPermission !== "granted") return;
		if (!state.serverLoaded) return;
		if (document.hidden) return;
		if (state.uploadActive || state.uploadQueue.length) return;
		const now = Date.now();
		if (!force && now - state.lastWatchScan < 60000) return;
		state.lastWatchScan = now;
		state.watchBusy = true;
		try {
			const files = await readWatchFiles(state.watchHandle);
			const fresh = files.filter((file) => {
				const key = fileKeyOf(file);
				return (
					(AUDIO_RE.test(file.name) || String(file.type || "").startsWith("audio/")) &&
					!state.sourceKeys.has(key) &&
					!state.queuedKeys.has(key)
				);
			});
			if (!fresh.length) {
				if (announce) setProgressMessage(`No hay canciones nuevas en «${state.watchName}».`);
				return;
			}
			setProgressMessage(
				`${fresh.length} canción(es) nueva(s) en «${state.watchName}» · subiendo…`,
			);
			queueFiles(fresh);
		} catch (error) {
			console.warn("Localify: no se pudo revisar la carpeta vigilada", error);
			state.watchPermission = "prompt";
			renderWatch();
			setProgressMessage("No se pudo revisar la carpeta vigilada. Pulsa «Reconectar carpeta».");
		} finally {
			state.watchBusy = false;
		}
	}

	async function chooseUploadFolder(folderInput) {
		if (typeof window.showDirectoryPicker !== "function") {
			folderInput.click();
			return;
		}
		let handle;
		try {
			handle = await window.showDirectoryPicker({ mode: "read" });
		} catch (error) {
			if (error?.name !== "AbortError") setProgressMessage("No se pudo abrir la carpeta.");
			return;
		}
		let files = [];
		try {
			files = await readWatchFiles(handle);
		} catch (error) {
			console.warn("Localify: no se pudo leer la carpeta", error);
			setProgressMessage("No se pudo leer la carpeta seleccionada.");
			return;
		}
		const audio = files.filter(
			(file) => AUDIO_RE.test(file.name) || String(file.type || "").startsWith("audio/"),
		);
		if (!audio.length) {
			setProgressMessage("No se encontraron archivos de audio.");
			return;
		}
		queueFiles(files);
		const sameFolder = state.watchHandle && state.watchName === handle.name;
		const enable = window.confirm(
			`¿Quieres que Localify vigile «${handle.name}» y suba automáticamente las canciones nuevas que aparezcan?`,
		);
		if (enable) {
			try {
				await saveWatchHandle(handle);
			} catch (error) {
				console.warn("Localify: no se pudo guardar la carpeta vigilada", error);
				setProgressMessage(
					"La carpeta se está subiendo, pero no se pudo activar la vigilancia automática.",
				);
				return;
			}
			state.watchHandle = handle;
			state.watchName = handle.name;
			state.watchPermission = "granted";
			renderWatch();
			setProgressMessage(`Vigilando «${handle.name}» · las canciones nuevas se subirán solas.`);
		} else if (sameFolder) {
			await clearWatchHandle();
			state.watchHandle = null;
			state.watchName = "";
			state.watchPermission = "";
			renderWatch();
		}
	}

	async function initWatch() {
		try {
			const saved = await loadWatchHandle();
			if (!saved) return;
			state.watchHandle = saved;
			state.watchName = saved.name || "carpeta";
			state.watchPermission = await saved.queryPermission?.({ mode: "read" }).catch(() => "prompt");
			renderWatch();
			if (state.watchPermission === "granted") void scanWatch();
		} catch (error) {
			console.warn("Localify: no se pudo recuperar la carpeta vigilada", error);
		}
	}

	function renderQuota() {
		if (!quotaEl) return;
		const quota = state.quota;
		if (!quota) {
			quotaEl.textContent = "";
			return;
		}
		quotaEl.textContent = quota.exempt
			? "Creador · sin límite"
			: `${formatBytes(quota.used)} / ${formatBytes(quota.limit)}`;
	}

	function setProgressMessage(text, error = "") {
		if (!progressBox) return;
		progressBox.hidden = false;
		progressText.textContent = text;
		progressError.textContent = error;
	}

	function updateProgress() {
		if (!progressBox) return;
		const pending = state.uploadQueue.length;
		const processing = state.processing.size;
		if (
			state.uploadTotal === 0 &&
			!state.uploadCurrent &&
			pending === 0 &&
			state.uploadActive === 0 &&
			processing === 0 &&
			!state.quotaBlocked
		) {
			progressBox.hidden = true;
			return;
		}
		progressBox.hidden = false;
		const percent = state.uploadTotal
			? Math.min(100, Math.round((state.uploadDone / state.uploadTotal) * 100))
			: 0;
		if (progressBar) progressBar.style.width = `${percent}%`;
		const parts = [];
		if (state.uploadTotal) parts.push(`${state.uploadDone} / ${state.uploadTotal}`);
		const current = state.activeNames[0] || state.uploadCurrent;
		if (current) parts.push(`Subiendo: ${current}`);
		if (state.activeNames.length > 1) parts.push(`En paralelo: ${state.activeNames.slice(1).join(", ")}`);
		if (pending) parts.push(`${pending} en cola`);
		if (processing) parts.push(`${processing} comprimiendo en servidor`);
		if (state.uploadSkipped) parts.push(`${state.uploadSkipped} ya estaban en el servidor`);
		if (state.uploadErrors) parts.push(`${state.uploadErrors} errores`);
		if (!parts.length) parts.push("Listo para subir.");
		progressText.textContent = parts.join(" · ");
		progressError.textContent = state.quotaBlocked
			? "Límite de 5 GB alcanzado. Borra alguna canción y vuelve a intentarlo."
			: "";
	}

	async function loadServer() {
		if (state.loadInFlight) return;
		state.loadInFlight = true;
		try {
			const data = await apiFetch("/api/localify/tracks");
			state.serverLoaded = true;
			const next = Array.isArray(data.tracks) ? data.tracks : [];
			const signature = `${next.length}|${next
				.map((track) =>
					[
						track.id,
						track.status,
						track.size,
						track.hasLyrics ? 1 : 0,
						track.global ? 1 : 0,
						track.public ? 1 : 0,
						track.shared ? 1 : 0,
						(track.sharedWithGroups || []).join(","),
						(track.sharedWithUsers || []).join(","),
					].join(":"),
				)
				.join("|")}`;
			const changed = signature !== state.serverSignature;
			state.serverTracks = next;
			state.serverSignature = signature;
			state.quota = data.quota || state.quota;
			state.processing = new Set(
				next
					.filter((track) => track.status === "queued" || track.status === "processing")
					.map((track) => track.id),
			);
			// No reemplaces los conjuntos: una respuesta antigua no debe borrar
			// huellas de subidas que acaban de terminar.
			for (const track of next) {
				if (track.fingerprint) state.fingerprints.add(track.fingerprint);
				if (track.sourceKey) state.sourceKeys.add(track.sourceKey);
			}
			if (changed) {
				mergeServerTracks();
				playLinkedTrack();
			}
			renderQuota();
			updateProgress();
			schedulePoll();
			if (state.watchHandle) void scanWatch();
		} catch (error) {
			console.warn("Localify: no se pudieron cargar las canciones del servidor", error);
		} finally {
			state.loadInFlight = false;
		}
	}

	function mergeServerTracks() {
		const tracks = api.getTracks();
		// Quita las canciones que solo existían en el servidor para volver a montarlas.
		for (let i = tracks.length - 1; i >= 0; i--) {
			if (tracks[i].server && !tracks[i].file) tracks.splice(i, 1);
		}
		const serverById = new Map(state.serverTracks.map((server) => [server.id, server]));
		const localByUploadId = new Map();
		const localByFileKey = new Map();
		for (const track of tracks) {
			if (track.server) continue;
			if (track._baseFolder === undefined) track._baseFolder = track.folder || "Local";
			track.folder = track._baseFolder;
			delete track.serverId;
			delete track.mine;
			delete track.sharedWithMe;
			delete track.moderation;
			delete track.serverShared;
			delete track.serverGlobal;
			delete track.sharedWithUsers;
			delete track.sharedWithGroups;
			delete track.serverStatus;
			delete track.serverOwner;
			delete track.serverPublic;
			delete track.publicUrl;
			delete track.localOwned;
			delete track.serverFailed;
			delete track.serverError;
			delete track.hasServerLyrics;
			if (track._serverUploadId) {
				if (serverById.has(track._serverUploadId)) {
					localByUploadId.set(track._serverUploadId, track);
				} else {
					delete track._serverUploadId;
				}
			}
			if (track.file) localByFileKey.set(fileKeyOf(track.file), track);
		}
		const localByKey = new Map();
		const localByLoose = new Map();
		for (const track of tracks) {
			if (!track.file) continue;
			const key = localKey(track);
			if (!localByKey.has(key)) localByKey.set(key, track);
			const loose = looseKey(track);
			if (localByLoose.has(loose)) localByLoose.set(loose, null);
			else localByLoose.set(loose, track);
		}
		const serverLooseCounts = new Map();
		for (const server of state.serverTracks) {
			const loose = looseKey(server);
			serverLooseCounts.set(loose, (serverLooseCounts.get(loose) || 0) + 1);
		}
		for (const server of state.serverTracks) {
			const failed = server.status === "failed";
			if (server.status !== "ready" && !failed) continue;
			let local =
				localByUploadId.get(server.id) ||
				(server.sourceKey ? localByFileKey.get(server.sourceKey) : null) ||
				localByKey.get(localKey(server));
			if (!local) {
				const loose = looseKey(server);
				const candidate = localByLoose.get(loose);
				if (
					serverLooseCounts.get(loose) === 1 &&
					candidate &&
					(!(Number(candidate.duration) > 0) ||
						!(Number(server.duration) > 0) ||
						Math.abs(Number(candidate.duration) - Number(server.duration)) <= 3)
				) {
					local = candidate;
				}
			}
			if (local) {
				if (server.sourceKey) local._serverUploadId = server.id;
				local.serverId = server.id;
				local.mine = !!server.mine;
				local.sharedWithMe = !server.mine && (!!server.shared || !!server.moderation);
				local.moderation = !!server.moderation;
				local.serverShared = !!server.shared;
				local.serverGlobal = !!server.global;
				local.sharedWithUsers = Array.isArray(server.sharedWithUsers) ? server.sharedWithUsers : [];
				local.sharedWithGroups = Array.isArray(server.sharedWithGroups) ? server.sharedWithGroups : [];
				local.serverStatus = server.status;
				local.serverOwner = server.owner;
				local.localOwned = true;
				local.hasServerLyrics = !!server.hasLyrics;
				local.serverPublic = !!server.public;
				local.publicUrl = server.publicUrl || "";
				if (server.artist && (!local.artist || badArtist(local.artist))) local.artist = server.artist;
				if (!local.album && server.album) local.album = server.album;
				if (!(Number(local.duration) > 0) && Number(server.duration) > 0) local.duration = server.duration;
				local.serverFailed = failed;
				local.serverError = failed ? server.error || "" : "";
				local.folder = failed
					? `${local._baseFolder || "Local"} · Error al subir`
					: local._baseFolder || "Local";
				if (!local.cover && server.cover && server.status === "ready") local.cover = server.cover;
				continue;
			}
			tracks.push({
				id: `server:${server.id}`,
				serverId: server.id,
				mine: !!server.mine,
				sharedWithMe: !server.mine && (!!server.shared || !!server.moderation),
				moderation: !!server.moderation,
				serverShared: !!server.shared,
				serverGlobal: !!server.global,
				sharedWithUsers: Array.isArray(server.sharedWithUsers) ? server.sharedWithUsers : [],
				sharedWithGroups: Array.isArray(server.sharedWithGroups) ? server.sharedWithGroups : [],
				serverStatus: server.status,
				serverOwner: server.owner,
				serverPublic: !!server.public,
				publicUrl: server.publicUrl || "",
				serverFailed: failed,
				serverError: failed ? server.error || "" : "",
				name: server.title,
				path: server.path || `${server.mine ? "Servidor" : "Compartidas"}/${server.title}`,
				title: server.title,
				artist: server.artist,
				album: server.album || "",
				folder: failed
					? "Error al subir"
					: server.mine
						? server.folder || "Solo en el servidor"
						: "Compartida contigo",
				duration: server.duration || 0,
				cover: server.cover || "",
				url: failed ? "" : server.stream,
				hasServerLyrics: !!server.hasLyrics,
				lrc: "",
				embeddedLyrics: "",
				embeddedSynced: [],
				server: true,
				fallbackTried: true,
				dataUrlTried: true,
			});
		}
		sortTracks(tracks);
		scheduleRender();
		void repairMissingMetadata();
	}

	let localMergeFrame = 0;
	window.addEventListener("localify:tracks", () => {
		if (localMergeFrame) return;
		localMergeFrame = requestAnimationFrame(() => {
			localMergeFrame = 0;
			mergeServerTracks();
		});
	});

	async function repairMissingMetadata() {
		if (state.repairBusy || !state.serverLoaded) return;
		const candidates = [];
		for (const local of api.getTracks() || []) {
			if (!local.file || !local.serverId || state.repairedIds.has(local.serverId)) continue;
			const server = state.serverTracks.find((item) => item.id === local.serverId);
			if (!server) continue;
			const badArtist =
				!server.artist || server.artist === "Artista desconocido" || /^\d+$/.test(server.artist);
			if (server.cover && !badArtist && server.hasLyrics) continue;
			candidates.push({ local, server, badArtist });
		}
		if (!candidates.length) return;
		state.repairBusy = true;
		let changed = false;
		try {
			for (const { local, server, badArtist } of candidates.slice(0, 30)) {
				state.repairedIds.add(server.id);
				let meta = null;
				try {
					meta = await api.readMetadata(local.file);
				} catch {}
				if (!meta) continue;
				const payload = { id: server.id };
				if (!server.cover && meta.cover) payload.cover = meta.cover;
				if (badArtist && meta.artist) payload.artist = meta.artist;
				if (!server.album && meta.album) payload.album = meta.album;
				if (!server.hasLyrics && meta.plain) payload.lyricsPlain = meta.plain;
				if (!server.hasLyrics && Array.isArray(meta.synced) && meta.synced.length) {
					payload.lyricsSynced = meta.synced;
				}
				if (Object.keys(payload).length === 1) continue;
				try {
					const data = await apiFetch("/api/localify/tracks/metadata", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(payload),
					});
					if (data.track) {
						const index = state.serverTracks.findIndex((item) => item.id === server.id);
						if (index >= 0) {
							state.serverTracks[index] = { ...state.serverTracks[index], ...data.track };
						}
						changed = true;
					}
				} catch (error) {
					console.warn("Localify: no se pudieron reparar los metadatos", error);
				}
			}
			if (changed) {
				state.serverSignature = "";
				await loadServer();
			}
		} finally {
			state.repairBusy = false;
		}
	}

	function schedulePoll() {
		if (state.processing.size === 0) {
			if (state.pollTimer) {
				clearTimeout(state.pollTimer);
				state.pollTimer = 0;
			}
			return;
		}
		if (state.pollTimer) return;
		if (document.hidden) return;
		state.pollTimer = setTimeout(() => {
			state.pollTimer = 0;
			void loadServer();
		}, 8000);
	}

	function queueFiles(files) {
		const all = sortFiles(Array.isArray(files) ? files : [...(files || [])]);
		const audio = all.filter(
			(file) => AUDIO_RE.test(file.name) || String(file.type || "").startsWith("audio/"),
		);
		if (!audio.length) {
			setProgressMessage("No se encontraron archivos de audio.");
			return;
		}
		const stemOf = (file) => filePath(file).replace(/\.[^.]+$/, "").toLowerCase();
		const lyricsByStem = new Map(
			all.filter((file) => /\.lrc$/i.test(file.name)).map((file) => [stemOf(file), file]),
		);
		let added = 0;
		for (const file of audio) {
			const key = fileKeyOf(file);
			if (state.queuedKeys.has(key)) continue;
			state.queuedKeys.add(key);
			state.uploadQueue.push({ file, key, lrcFile: lyricsByStem.get(stemOf(file)) || null });
			added += 1;
		}
		state.uploadTotal += added;
		if (!added) {
			setProgressMessage("Esas canciones ya están en la cola.");
			return;
		}
		state.quotaBlocked = false;
		updateProgress();
		void processQueue();
	}

	async function processQueue() {
		if (state.quotaBlocked) return;
		const lanes = uploadLanes();
		while (state.uploadActive < lanes && state.uploadQueue.length) {
			const item = state.uploadQueue.shift();
			state.uploadActive += 1;
			state.activeNames.push(item.file.name);
			state.uploadCurrent = state.activeNames[0] || "";
			updateProgress();
			uploadFile(item)
				.catch((error) => {
					if (error?.quota) {
						state.quotaBlocked = true;
						state.uploadQueue = [];
						state.queuedKeys.clear();
						state.reserved.clear();
					} else {
						state.uploadErrors += 1;
						state.uploadDone += 1;
						state.queuedKeys.delete(item.key);
						scheduleRender();
						console.warn(`Localify: no se pudo subir ${item.file.name}`, error);
					}
				})
				.finally(() => {
					state.uploadActive -= 1;
					const index = state.activeNames.indexOf(item.file.name);
					if (index >= 0) state.activeNames.splice(index, 1);
					state.uploadCurrent = state.activeNames[0] || "";
					updateProgress();
					void processQueue();
				});
		}
		if (!state.uploadActive && !state.uploadQueue.length) {
			if (state.idleTimer) clearTimeout(state.idleTimer);
			state.idleTimer = setTimeout(() => {
				state.idleTimer = 0;
				if (state.uploadActive || state.uploadQueue.length) return;
				state.uploadTotal = 0;
				state.uploadDone = 0;
				state.uploadSkipped = 0;
				state.uploadErrors = 0;
				state.uploadSent = 0;
				updateProgress();
			}, 7000);
			const summary = [
				`Subidas: ${state.uploadSent}`,
				state.uploadSkipped ? `Ya estaban en el servidor: ${state.uploadSkipped}` : "",
				state.uploadErrors ? `Errores: ${state.uploadErrors}` : "",
			]
				.filter(Boolean)
				.join(" · ");
			if (summary) setProgressMessage(summary);
		}
	}

	async function metadataFor(file, lrcFile = null) {
		let meta = {};
		try {
			meta = (await api.readMetadata(file)) || {};
		} catch {
			meta = {};
		}
		let plain = meta.plain || "";
		let synced = Array.isArray(meta.synced) ? meta.synced : [];
		const local = (api.getTracks() || []).find(
			(track) =>
				track.file &&
				track.file.name === file.name &&
				track.file.size === file.size &&
				track.file.lastModified === file.lastModified,
		);
		let lrc = String(local?.lrc || "").trim();
		if (!lrc && lrcFile) {
			try {
				lrc = String(await lrcFile.text() || "").trim();
			} catch (error) {
				console.warn(`Localify: no se pudo leer ${lrcFile.name}`, error);
			}
		}
		if (lrc && !plain) {
			plain = lrc
				.split(/\r?\n/)
				.map((line) => line.replace(/\[[^\]]*\]/g, "").trim())
				.filter(Boolean)
				.join("\n");
			if (!synced.length && typeof api.parseLrc === "function") {
				const parsed = api.parseLrc(lrc);
				if (Array.isArray(parsed) && parsed.length) synced = parsed;
			}
		}
		return {
			title: meta.title || local?.title || titleFromName(file.name),
			artist: meta.artist || local?.artist || artistFromName(file.name),
			album: meta.album || local?.album || "",
			duration: Number(meta.duration) || Number(local?.duration) || 0,
			cover: meta.cover || "",
			plain,
			synced,
		};
	}

	function localForFile(file) {
		return (api.getTracks() || []).find(
			(track) =>
				track.file &&
				track.file.name === file.name &&
				track.file.size === file.size &&
				track.file.lastModified === file.lastModified,
		);
	}

	function linkLocalUpload(file, meta, server) {
		let local = localForFile(file);
		if (!local && typeof api.addUploadedTrack === "function") {
			local = api.addUploadedTrack(file, meta, server);
		}
		if (!local) return null;
		local._serverUploadId = server.id;
		local.serverId = server.id;
		local.mine = !!server.mine;
		local.hasServerLyrics = !!server.hasLyrics;
		return local;
	}

	async function uploadFile(item) {
		const meta = await metadataFor(item.file, item.lrcFile);
		// La canción entra en la biblioteca local desde el primer momento, aunque
		// la subida falle después; así no desaparece de la vista.
		if (!localForFile(item.file) && typeof api.addUploadedTrack === "function") {
			api.addUploadedTrack(item.file, meta);
		}
		const fp = fingerprint(meta);
		const existing = state.serverTracks.find(
			(server) =>
				server.status !== "failed" &&
				((server.sourceKey && server.sourceKey === item.key) ||
					(server.fingerprint && server.fingerprint === fp)),
		);
		if (existing) {
			linkLocalUpload(item.file, meta, existing);
			state.uploadSkipped += 1;
			state.uploadDone += 1;
			state.queuedKeys.delete(item.key);
			mergeServerTracks();
			updateProgress();
			return;
		}
		if (state.reserved.has(fp)) {
			state.uploadSkipped += 1;
			state.uploadDone += 1;
			state.queuedKeys.delete(item.key);
			updateProgress();
			return;
		}
		state.reserved.add(fp);
		const path = String(item.file.webkitRelativePath || item.file.name);
		const folder = path.includes("/") ? path.split("/").slice(-2, -1)[0] : "Archivos locales";
		const form = new FormData();
		form.append("audio", item.file);
		form.append("title", meta.title);
		form.append("artist", meta.artist);
		form.append("album", meta.album);
		form.append("duration", String(meta.duration));
		form.append("fingerprint", fp);
		form.append("sourceKey", item.key);
		form.append("path", path);
		form.append("folder", folder);
		form.append("originalName", item.file.name);
		if (meta.cover) form.append("cover", meta.cover);
		if (meta.plain) form.append("lyricsPlain", meta.plain);
		if (meta.synced.length) form.append("lyricsSynced", JSON.stringify(meta.synced));
		let data;
		try {
			data = await apiFetch("/api/localify/upload", { method: "POST", body: form });
		} catch (error) {
			state.reserved.delete(fp);
			// Solo el error de cuota detiene la cola; un archivo demasiado grande
			// se cuenta como error y el resto sigue subiéndose.
			if (error.data?.error === "quota") error.quota = true;
			throw error;
		}
		state.reserved.delete(fp);
		if (data.track) {
			linkLocalUpload(item.file, meta, data.track);
			const index = state.serverTracks.findIndex((server) => server.id === data.track.id);
			if (index >= 0) state.serverTracks[index] = { ...state.serverTracks[index], ...data.track };
			else state.serverTracks.push(data.track);
			if (data.track.fingerprint) state.fingerprints.add(data.track.fingerprint);
			if (data.track.sourceKey) state.sourceKeys.add(data.track.sourceKey);
			if (data.track.status !== "ready") state.processing.add(data.track.id);
			state.quota = data.quota || state.quota;
			if (data.duplicate) state.uploadSkipped += 1;
			else state.uploadSent += 1;
			renderQuota();
			mergeServerTracks();
			schedulePoll();
		}
		state.uploadDone += 1;
		state.queuedKeys.delete(item.key);
		updateProgress();
	}

	async function openShare(track) {
		if (!track?.serverId || !track.mine) return;
		let options;
		try {
			options = await apiFetch("/api/localify/share-options");
		} catch {
			setProgressMessage("No se pudieron cargar los amigos y grupos.");
			return;
		}
		closeShare();
		shareModal = document.createElement("div");
		shareModal.className = "lf-modal-backdrop";
		const friends = Array.isArray(options.friends) ? options.friends : [];
		const groups = Array.isArray(options.groups) ? options.groups : [];
		const selectedUsers = new Set((track.sharedWithUsers || []).map((name) => String(name).toLowerCase()));
		const selectedGroups = new Set(track.sharedWithGroups || []);
		shareModal.innerHTML = `
			<div class="lf-modal" role="dialog" aria-modal="true" aria-label="Compartir canción">
				<div class="lf-modal-head"><h2>Compartir “${escapeHtml(track.title)}”</h2><button type="button" class="lf-modal-x" aria-label="Cerrar">×</button></div>
				<label class="lf-share-global"><input type="checkbox" id="lf-share-global" ${track.serverGlobal ? "checked" : ""}> Todos los usuarios registrados</label>
				<h3>Enlace externo</h3>
				<label class="lf-share-global"><input type="checkbox" id="lf-share-public" ${track.serverPublic ? "checked" : ""}> Permitir abrir sin cuenta</label>
				<p class="lf-share-hint">Cualquiera con el enlace podrá escuchar esta canción. No se muestra tu usuario.</p>
				<div class="lf-public-link" id="lf-public-row">
					<input id="lf-public-link" type="text" readonly value="${escapeHtml(track.publicUrl ? `${location.origin}${track.publicUrl}` : "")}" aria-label="Enlace público">
					<button type="button" class="small" id="lf-public-regenerate" ${track.serverPublic ? "" : "hidden"}>Regenerar</button>
				</div>
				<h3>Amigos</h3>
				<div class="lf-share-list">${
					friends.length
						? friends
								.map(
									(friend) =>
										`<label class="lf-share-check"><input type="checkbox" data-share-user="${escapeHtml(friend.username)}" ${selectedUsers.has(friend.username.toLowerCase()) ? "checked" : ""}> ${escapeHtml(friend.username)}</label>`,
								)
								.join("")
						: '<p class="muted">No tienes amigos todavía.</p>'
				}</div>
				<h3>Grupos</h3>
				<div class="lf-share-list">${
					groups.length
						? groups
								.map(
									(group) =>
										`<label class="lf-share-check"><input type="checkbox" data-share-group="${escapeHtml(group.id)}" ${selectedGroups.has(group.id) ? "checked" : ""}> ${escapeHtml(group.name)}</label>`,
								)
								.join("")
						: '<p class="muted">No hay grupos.</p>'
				}</div>
				<div class="lf-modal-actions">
					<button type="button" class="full" id="lf-share-copy">Copiar enlace</button>
					<button type="button" class="full" id="lf-share-cancel">Cancelar</button>
					<button type="button" class="btn" id="lf-share-save">Guardar</button>
				</div>
				<p class="lf-share-status" id="lf-share-status"></p>
			</div>`;
		document.body.appendChild(shareModal);
		const close = () => closeShare();
		shareModal.querySelector(".lf-modal-x").addEventListener("click", close);
		shareModal.querySelector("#lf-share-cancel").addEventListener("click", close);
		shareModal.addEventListener("click", (event) => {
			if (event.target === shareModal) close();
		});
		const publicCheckbox = shareModal.querySelector("#lf-share-public");
		const publicInput = shareModal.querySelector("#lf-public-link");
		const regenerateButton = shareModal.querySelector("#lf-public-regenerate");
		const syncPublicControls = () => {
			if (!publicCheckbox) return;
			if (publicCheckbox.checked && track.publicUrl) {
				publicInput.value = `${location.origin}${track.publicUrl}`;
			} else if (publicCheckbox.checked) {
				publicInput.value = "Guarda para generar el enlace";
			} else {
				publicInput.value = "";
			}
			regenerateButton.hidden = !track.serverPublic;
		};
		publicCheckbox?.addEventListener("change", syncPublicControls);
		syncPublicControls();

		shareModal.querySelector("#lf-share-copy").addEventListener("click", async () => {
			const usePublic = Boolean(publicCheckbox?.checked);
			let link = `${location.origin}/localify/track/${encodeURIComponent(track.serverId)}`;
			if (usePublic) {
				if (!track.publicUrl) {
					shareModal.querySelector("#lf-share-status").textContent =
						"Guarda primero para generar el enlace público.";
					return;
				}
				link = `${location.origin}${track.publicUrl}`;
			}
			try {
				await navigator.clipboard.writeText(link);
				shareModal.querySelector("#lf-share-status").textContent = "Enlace copiado.";
			} catch {
				shareModal.querySelector("#lf-share-status").textContent = link;
			}
		});

		regenerateButton?.addEventListener("click", async () => {
			if (!track.serverId || !confirm("¿Invalidar el enlace público actual y crear uno nuevo?")) return;
			regenerateButton.disabled = true;
			try {
				const data = await apiFetch(`/api/localify/tracks/${encodeURIComponent(track.serverId)}`, {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ regeneratePublic: true }),
				});
				track.publicUrl = data.track?.publicUrl || "";
				track.serverPublic = !!data.track?.public;
				publicCheckbox.checked = track.serverPublic;
				syncPublicControls();
				shareModal.querySelector("#lf-share-status").textContent =
					"Enlace regenerado. El anterior ya no funciona.";
			} catch (error) {
				shareModal.querySelector("#lf-share-status").textContent =
					error.message || "No se pudo regenerar el enlace.";
			} finally {
				regenerateButton.disabled = false;
			}
		});
		shareModal.querySelector("#lf-share-save").addEventListener("click", async () => {
			const button = shareModal.querySelector("#lf-share-save");
			button.disabled = true;
			const sharedWithUsers = [...shareModal.querySelectorAll("[data-share-user]:checked")].map(
				(input) => input.dataset.shareUser,
			);
			const sharedWithGroups = [...shareModal.querySelectorAll("[data-share-group]:checked")].map(
				(input) => input.dataset.shareGroup,
			);
			const global = shareModal.querySelector("#lf-share-global").checked;
			const publicEnabled = Boolean(publicCheckbox?.checked);
			try {
				const data = await apiFetch(`/api/localify/tracks/${encodeURIComponent(track.serverId)}`, {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						sharedWithUsers,
						sharedWithGroups,
						global,
						public: publicEnabled,
					}),
				});
				track.sharedWithUsers = data.track?.sharedWithUsers || sharedWithUsers;
				track.sharedWithGroups = data.track?.sharedWithGroups || sharedWithGroups;
				track.serverGlobal = !!data.track?.global;
				track.serverShared = !!data.track?.shared;
				track.serverPublic = !!data.track?.public;
				track.publicUrl = data.track?.publicUrl || "";
				scheduleRender();
				if (publicEnabled) {
					publicCheckbox.checked = true;
					syncPublicControls();
					button.disabled = false;
					shareModal.querySelector("#lf-share-status").textContent =
						"Enlace público activado. Cópialo y compártelo.";
				} else {
					closeShare();
				}
			} catch (error) {
				shareModal.querySelector("#lf-share-status").textContent =
					error.message || "No se pudo guardar.";
				button.disabled = false;
			}
		});
	}

	function closeShare() {
		shareModal?.remove();
		shareModal = null;
	}

	async function disablePublic(track) {
		if (!track?.serverId) return;
		if (!confirm(`¿Desactivar el enlace público de “${track.title}”?`)) return;
		try {
			const data = await apiFetch(`/api/localify/tracks/${encodeURIComponent(track.serverId)}`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ public: false }),
			});
			track.serverPublic = !!data.track?.public;
			track.publicUrl = data.track?.publicUrl || "";
			const server = state.serverTracks.find((item) => item.id === track.serverId);
			if (server) {
				server.public = !!data.track?.public;
				server.publicUrl = data.track?.publicUrl || "";
			}
			scheduleRender();
			setProgressMessage("Enlace público desactivado.");
		} catch (error) {
			setProgressMessage(error.message || "No se pudo desactivar el enlace público.");
		}
	}

	async function deleteTrack(track) {
		if (!track?.serverId) return;
		if (!confirm(`¿Borrar “${track.title}” del servidor?`)) return;
		try {
			const data = await apiFetch(`/api/localify/tracks/${encodeURIComponent(track.serverId)}`, {
				method: "DELETE",
			});
			state.serverTracks = state.serverTracks.filter((item) => item.id !== track.serverId);
			state.processing.delete(track.serverId);
			state.fingerprints = new Set(
				state.serverTracks.map((item) => item.fingerprint).filter(Boolean),
			);
			state.sourceKeys = new Set(
				state.serverTracks.map((item) => item.sourceKey).filter(Boolean),
			);
			state.quota = data.quota || state.quota;
			if (track.file) {
				delete track._serverUploadId;
				delete track.serverId;
				delete track.mine;
				delete track.sharedWithMe;
				delete track.moderation;
				delete track.serverShared;
				delete track.serverGlobal;
				delete track.sharedWithUsers;
				delete track.sharedWithGroups;
				delete track.serverStatus;
				delete track.serverOwner;
				delete track.serverPublic;
				delete track.publicUrl;
				track.folder = track._baseFolder || "Local";
			} else {
				const tracks = api.getTracks();
				const index = tracks.findIndex((item) => item.id === track.id);
				if (index >= 0) tracks.splice(index, 1);
			}
			renderQuota();
			updateProgress();
			scheduleRender();
		} catch (error) {
			setProgressMessage(error.message || "No se pudo borrar.");
		}
	}

	async function retryTrack(track) {
		if (!track?.serverId) return;
		try {
			const data = await apiFetch(`/api/localify/tracks/${encodeURIComponent(track.serverId)}/retry`, {
				method: "POST",
			});
			const server = state.serverTracks.find((item) => item.id === track.serverId);
			if (server) {
				server.status = data.track?.status || "queued";
				server.error = "";
			}
			track.serverFailed = false;
			track.serverError = "";
			track.serverStatus = data.track?.status || "queued";
			track.folder = track.file ? track._baseFolder || "Local" : "Procesando en el servidor";
			state.processing.add(track.serverId);
			scheduleRender();
			updateProgress();
			schedulePoll();
		} catch (error) {
			setProgressMessage(error.message || "No se pudo reintentar la subida.");
		}
	}

	function playLinkedTrack() {
		if (state.linkPlayed) return;
		const id = new URLSearchParams(location.search).get("track");
		if (!id) return;
		const tracks = api.getTracks();
		const track = tracks.find((item) => item.serverId === id || item.id === `server:${id}`);
		if (track) {
			state.linkPlayed = true;
			if ((track.sharedWithMe || track.moderation) && api.setView) api.setView("shared");
			api.playTrack(track.id);
			return;
		}
		if (state.serverTracks.some((item) => item.id === id && item.status !== "ready")) {
			setProgressMessage("La canción todavía se está procesando. Se reproducirá cuando esté lista.");
			return;
		}
		state.linkPlayed = true;
		const status = document.querySelector("#status");
		if (status) status.textContent = "No tienes acceso a esta canción o ya no existe.";
	}

	function addSharedView() {
		const nav = document.querySelector(".nav");
		if (!nav || nav.querySelector('[data-view="shared"]')) return;
		const button = document.createElement("button");
		button.type = "button";
		button.dataset.view = "shared";
		button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-folder"/></svg><span class="nav-label">Compartidas</span>';
		nav.appendChild(button);
	}

	document.addEventListener("click", (event) => {
		const download = event.target.closest?.("[data-download]");
		if (download) {
			event.preventDefault();
			event.stopPropagation();
			const track = api.getTracks().find((item) => item.id === download.dataset.download);
			if (track?.serverId) {
				const link = document.createElement("a");
				link.href = `/api/localify/tracks/${encodeURIComponent(track.serverId)}/download`;
				link.download = "";
				link.rel = "noopener";
				document.body.appendChild(link);
				link.click();
				link.remove();
			}
			return;
		}
		const share = event.target.closest?.("[data-share]");
		if (share) {
			event.preventDefault();
			event.stopPropagation();
			const track = api.getTracks().find((item) => item.id === share.dataset.share);
			if (track) void openShare(track);
			return;
		}
		const unpublic = event.target.closest?.("[data-unpublic]");
		if (unpublic) {
			event.preventDefault();
			event.stopPropagation();
			const track = api.getTracks().find((item) => item.id === unpublic.dataset.unpublic);
			if (track) void disablePublic(track);
			return;
		}
		const remove = event.target.closest?.("[data-delete]");
		if (remove) {
			event.preventDefault();
			event.stopPropagation();
			const track = api.getTracks().find((item) => item.id === remove.dataset.delete);
			if (track) void deleteTrack(track);
			return;
		}
		const retry = event.target.closest?.("[data-retry]");
		if (retry) {
			event.preventDefault();
			event.stopPropagation();
			const track = api.getTracks().find((item) => item.id === retry.dataset.retry);
			if (track) void retryTrack(track);
		}
	});

	document.addEventListener("visibilitychange", () => {
		if (document.hidden) return;
		if (state.processing.size) void loadServer();
		void scanWatch();
	});
	window.addEventListener("focus", () => void scanWatch());

	createPanel();
	addSharedView();
	void initWatch();
	setInterval(() => {
		if (!document.hidden) void scanWatch();
	}, 5 * 60 * 1000);
	renderQuota();
	updateProgress();
	void loadServer();
	// Reintenta el emparejamiento local cuando el lector de ID3 ya ha terminado.
	setTimeout(() => mergeServerTracks(), 2500);
	setTimeout(() => mergeServerTracks(), 8000);
})();
