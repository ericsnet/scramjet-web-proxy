/*
 * Sincroniza la base IndexedDB de los mundos de Eaglercraft con el servidor.
 * El mundo sigue siendo "single player" en el cliente, pero se guarda por
 * usuario en el servidor y se restaura en cualquier dispositivo.
 */
(function () {
	"use strict";

	const API = "/api/eaglercraft/snapshot";
	const opts = window.eaglercraftXOpts || {};
	const DB_NAME = String(opts.worldsDB || "worlds");
	const OLD_DB_NAME = "worlds";
	const MAX_WAIT_MS = 20000;
	let enabled = true;
	let uploading = false;
	let lastHash = "";
	let lastSyncedHash = "";
	let serverVersion = "";
	let conflict = false;
	let started = false;
	let legacyMigrationAllowed = false;

	const CLIENT_ID = (() => {
		const key = "eaglercraft-cloud-client";
		try {
			let id = localStorage.getItem(key);
			if (!id) {
				id =
					typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
						? crypto.randomUUID()
						: Math.random().toString(36).slice(2) + Date.now().toString(36);
				localStorage.setItem(key, id);
			}
			return id;
		} catch {
			return "unknown";
		}
	})();

	let currentUser = "";
	const syncedKey = (user) => "eaglercraft-cloud-synced:" + String(user || "").toLowerCase();
	function readSyncedHash(user) {
		try {
			return localStorage.getItem(syncedKey(user)) || "";
		} catch {
			return "";
		}
	}
	function writeSyncedHash(user, hash) {
		try {
			if (user && hash) localStorage.setItem(syncedKey(user), hash);
			else if (user) localStorage.removeItem(syncedKey(user));
		} catch {}
	}

	function base64(buffer) {
		const bytes = new Uint8Array(buffer);
		let binary = "";
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}

	function fromBase64(value) {
		const binary = atob(value || "");
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
		return bytes;
	}

	async function encode(value) {
		if (value === undefined) return { $: "undefined" };
		if (value === null) return null;
		const type = typeof value;
		if (type === "string" || type === "boolean") return value;
		if (type === "number") {
			if (Number.isFinite(value)) return value;
			return { $: "number", v: String(value) };
		}
		if (value instanceof ArrayBuffer) {
			return { $: "arraybuffer", v: base64(value) };
		}
		if (ArrayBuffer.isView(value)) {
			const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
			return { $: "view", c: value.constructor.name, v: base64(view) };
		}
		if (typeof Blob !== "undefined" && value instanceof Blob) {
			const buffer = await value.arrayBuffer();
			const out = { $: "blob", type: value.type || "", v: base64(buffer) };
			if (typeof File !== "undefined" && value instanceof File) {
				out.$ = "file";
				out.name = value.name || "";
				out.lastModified = value.lastModified || 0;
			}
			return out;
		}
		if (value instanceof Date) return { $: "date", v: value.toISOString() };
		if (value instanceof Map) {
			const entries = [];
			for (const entry of value) entries.push([await encode(entry[0]), await encode(entry[1])]);
			return { $: "map", v: entries };
		}
		if (value instanceof Set) {
			const items = [];
			for (const item of value) items.push(await encode(item));
			return { $: "set", v: items };
		}
		if (Array.isArray(value)) {
			const out = [];
			for (const item of value) out.push(await encode(item));
			return out;
		}
		const out = {};
		for (const key of Object.keys(value)) out[key] = await encode(value[key]);
		return out;
	}

	function decode(value) {
		if (value === null || value === undefined) return value;
		const type = typeof value;
		if (type !== "object") return value;
		if (Array.isArray(value)) return value.map(decode);
		switch (value.$) {
			case "undefined":
				return undefined;
			case "number":
				return Number(value.v);
			case "arraybuffer":
				return fromBase64(value.v).buffer;
			case "view": {
				const bytes = fromBase64(value.v);
				const ctor = window[value.c] || Uint8Array;
				try {
					return new ctor(bytes.buffer);
				} catch {
					return bytes;
				}
			}
			case "blob": {
				const bytes = fromBase64(value.v);
				return new Blob([bytes], { type: value.type || "" });
			}
			case "file": {
				if (typeof File !== "undefined") {
					const bytes = fromBase64(value.v);
					return new File([bytes], value.name || "file", {
						type: value.type || "",
						lastModified: value.lastModified || Date.now(),
					});
				}
				const bytes = fromBase64(value.v);
				return new Blob([bytes], { type: value.type || "" });
			}
			case "date":
				return new Date(value.v);
			case "map": {
				const map = new Map();
				for (const entry of value.v || []) map.set(decode(entry[0]), decode(entry[1]));
				return map;
			}
			case "set": {
				const set = new Set();
				for (const item of value.v || []) set.add(decode(item));
				return set;
			}
			default: {
				const out = {};
				for (const key of Object.keys(value)) out[key] = decode(value[key]);
				return out;
			}
		}
	}

	function requestResult(request) {
		return new Promise((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error || new Error("IndexedDB error"));
		});
	}

	function transactionDone(tx) {
		return new Promise((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction error"));
			tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
		});
	}

	function openDatabase(name, version, upgrade) {
		return new Promise((resolve, reject) => {
			const request = version ? indexedDB.open(name, version) : indexedDB.open(name);
			request.onupgradeneeded = (event) => {
				if (upgrade) upgrade(request.result, event);
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error || new Error("No se pudo abrir IndexedDB"));
			request.onblocked = () => reject(new Error("IndexedDB bloqueada por otra pestana"));
		});
	}

	function deleteDatabase(name) {
		return new Promise((resolve) => {
			const request = indexedDB.deleteDatabase(name);
			request.onsuccess = request.onerror = request.onblocked = () => resolve();
		});
	}

	async function databaseExists(name) {
		if (indexedDB.databases) {
			try {
				const list = await indexedDB.databases();
				return list.some((entry) => entry.name === name);
			} catch {}
		}
		return null;
	}

	async function openExisting(name) {
		const exists = await databaseExists(name);
		if (exists === false) return null;
		let created = false;
		const db = await new Promise((resolve, reject) => {
			const request = indexedDB.open(name);
			request.onupgradeneeded = () => {
				created = true;
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error || new Error("IndexedDB error"));
			request.onblocked = () => reject(new Error("IndexedDB bloqueada"));
		});
		if (created) {
			db.close();
			await deleteDatabase(name);
			return null;
		}
		return db;
	}

	function readStore(store) {
		return new Promise((resolve, reject) => {
			const keys = [];
			const values = [];
			const request = store.openCursor();
			request.onsuccess = () => {
				const cursor = request.result;
				if (!cursor) {
					resolve({ keys, values });
					return;
				}
				keys.push(cursor.key);
				values.push(cursor.value);
				cursor.continue();
			};
			request.onerror = () => reject(request.error || new Error("Error leyendo IndexedDB"));
		});
	}

	async function snapshotDb(name = DB_NAME) {
		const db = await openExisting(name);
		if (!db) return null;
		const version = db.version;
		const stores = [];
		let records = 0;
		for (const storeName of Array.from(db.objectStoreNames)) {
			const tx = db.transaction(storeName, "readonly");
			const store = tx.objectStore(storeName);
			const data = await readStore(store);
			const indexes = [];
			for (const indexName of Array.from(store.indexNames)) {
				const index = store.index(indexName);
				indexes.push({
					name: index.name,
					keyPath: index.keyPath,
					unique: index.unique,
					multiEntry: index.multiEntry,
				});
			}
			const encodedRecords = [];
			for (let i = 0; i < data.keys.length; i++) {
				encodedRecords.push({
					key: await encode(data.keys[i]),
					value: await encode(data.values[i]),
				});
			}
			records += encodedRecords.length;
			stores.push({
				name: store.name,
				keyPath: store.keyPath,
				autoIncrement: store.autoIncrement,
				indexes,
				records: encodedRecords,
			});
		}
		db.close();
		if (!stores.length || !records) return null;
		return {
			version: 1,
			db: name,
			schemaVersion: version,
			savedAt: new Date().toISOString(),
			stores,
		};
	}

	const WORLD_LIST_KEY = "worlds_list.txt";

	function recordId(record) {
		return stableStringify(record?.key ?? null);
	}

	function recordPath(record) {
		const key = record?.key;
		if (Array.isArray(key) && key.length) return String(key[0] || "");
		if (typeof key === "string") return key;
		return "";
	}

	function isWorldListRecord(record) {
		return recordPath(record) === WORLD_LIST_KEY;
	}

	function worldNameFromRecord(record) {
		const match = /^worlds\/([^/]+)\//.exec(recordPath(record));
		return match ? match[1] : "";
	}

	function decodeWorldList(record) {
		const value = decode(record?.value);
		const data = value?.data ?? value;
		let text = "";
		try {
			if (typeof data === "string") text = data;
			else if (data instanceof ArrayBuffer) text = new TextDecoder().decode(new Uint8Array(data));
			else if (ArrayBuffer.isView(data)) {
				text = new TextDecoder().decode(
					new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
				);
			}
		} catch {}
		return text
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter(Boolean);
	}

	function hasWorldFiles(data) {
		return Boolean(
			data &&
				Array.isArray(data.stores) &&
				data.stores.some((store) =>
					(store.records || []).some((record) =>
						/^worlds\/[^/]+\/level\.dat$/.test(recordPath(record)),
					),
				),
		);
	}

	function countRecords(data) {
		return (data?.stores || []).reduce(
			(sum, store) => sum + (store.records?.length || 0),
			0,
		);
	}

	async function listWorldDbNames() {
		const names = new Set([OLD_DB_NAME, DB_NAME]);
		if (indexedDB.databases) {
			try {
				for (const entry of await indexedDB.databases()) {
					if (entry && entry.name && /world/i.test(entry.name)) names.add(entry.name);
				}
			} catch {}
		}
		// Las bases antiguas van primero y la actual al final: al fusionar,
		// los registros de la base actual tienen prioridad.
		return [...names].filter((name) => name && name !== DB_NAME).concat(DB_NAME);
	}

	async function mergeSnapshots(...snapshots) {
		const valid = snapshots.filter(
			(snap) => snap && Array.isArray(snap.stores) && snap.stores.length,
		);
		if (!valid.length) return null;
		const stores = new Map();
		const listNames = [];
		let schemaVersion = 1;
		for (const snap of valid) {
			schemaVersion = Math.max(schemaVersion, Number(snap.schemaVersion) || 1);
			for (const store of snap.stores) {
				if (!store || typeof store.name !== "string") continue;
				let target = stores.get(store.name);
				if (!target) {
					target = {
						name: store.name,
						keyPath: store.keyPath,
						autoIncrement: !!store.autoIncrement,
						indexes: Array.isArray(store.indexes) ? store.indexes : [],
						records: [],
					};
					stores.set(store.name, target);
				}
				const byKey = new Map(
					target.records.map((record) => [recordId(record), record]),
				);
				for (const record of store.records || []) {
					if (!record) continue;
					if (isWorldListRecord(record)) {
						listNames.push(...decodeWorldList(record));
						continue;
					}
					byKey.set(recordId(record), record);
				}
				target.records = [...byKey.values()];
			}
		}
		const filesystem = stores.get("filesystem");
		if (filesystem) {
			for (const record of filesystem.records) {
				const name = worldNameFromRecord(record);
				if (name) listNames.push(name);
			}
			const unique = [
				...new Set(listNames.map((name) => String(name).trim()).filter(Boolean)),
			];
			if (unique.length) {
				const listRecord = {
					key: [WORLD_LIST_KEY],
					value: await encode({
						path: WORLD_LIST_KEY,
						data: new TextEncoder().encode(unique.join("\n")).buffer,
					}),
				};
				const index = filesystem.records.findIndex((record) =>
					isWorldListRecord(record),
				);
				if (index >= 0) filesystem.records[index] = listRecord;
				else filesystem.records.push(listRecord);
			}
		}
		const merged = {
			version: 1,
			db: DB_NAME,
			schemaVersion,
			savedAt: new Date().toISOString(),
			stores: [...stores.values()].filter((store) => store.records.length),
		};
		return merged.stores.length ? merged : null;
	}

	async function snapshot() {
		const parts = [];
		for (const name of await listWorldDbNames()) {
			if (name !== DB_NAME && !legacyMigrationAllowed) continue;
			const part = await snapshotDb(name);
			if (part && looksLikeWorldDb(part) && hasWorldFiles(part)) parts.push(part);
		}
		return mergeSnapshots(...parts);
	}

	async function cleanupLegacyDbs() {
		if (!legacyMigrationAllowed) return;
		if (OLD_DB_NAME !== DB_NAME) await deleteDatabase(OLD_DB_NAME);
	}

	async function restore(data, name = DB_NAME) {
		if (
			!data ||
			data.version !== 1 ||
			!Array.isArray(data.stores) ||
			!data.stores.length ||
			!hasWorldFiles(data)
		) {
			return false;
		}
		// Decodificar todo antes de borrar la copia local: si el snapshot esta
		// corrupto no queremos dejar al jugador sin su mundo actual.
		const prepared = [];
		for (const store of data.stores) {
			if (!store || typeof store.name !== "string") return false;
			const records = [];
			for (const record of store.records || []) {
				records.push({ key: decode(record.key), value: decode(record.value) });
			}
			prepared.push({ ...store, records });
		}
		await deleteDatabase(name);
		const version = Math.max(1, Number(data.schemaVersion) || 1);
		const db = await openDatabase(name, version, (upgradeDb) => {
			for (const store of prepared) {
				const options = { autoIncrement: !!store.autoIncrement };
				if (store.keyPath !== null && store.keyPath !== undefined) {
					options.keyPath = store.keyPath;
				}
				const objectStore = upgradeDb.createObjectStore(store.name, options);
				for (const index of store.indexes || []) {
					try {
						objectStore.createIndex(index.name, index.keyPath, {
							unique: !!index.unique,
							multiEntry: !!index.multiEntry,
						});
					} catch {}
				}
			}
		});
		for (const store of prepared) {
			const tx = db.transaction(store.name, "readwrite");
			const objectStore = tx.objectStore(store.name);
			for (const record of store.records) {
				try {
					if (store.keyPath === null || store.keyPath === undefined) {
						objectStore.put(record.value, record.key);
					} else {
						objectStore.put(record.value);
					}
				} catch (err) {
					console.warn("[eaglercraft-cloud] registro omitido", err);
				}
			}
			await transactionDone(tx);
		}
		db.close();
		return true;
	}

	async function fetchSnapshot() {
		const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
		const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
		try {
			const response = await fetch(API, {
				credentials: "same-origin",
				cache: "no-store",
				signal: controller ? controller.signal : undefined,
			});
			if (response.status === 401 || response.status === 403) {
				enabled = false;
				return null;
			}
			if (!response.ok) return null;
			const user = response.headers.get("X-Eaglercraft-User") || "";
			const version = response.headers.get("X-Eaglercraft-Version") || "";
			const data = await response.json();
			if (!data || data.empty) return { data: null, user, version };
			return { data, user, version };
		} catch {
			return null;
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	function looksLikeWorldDb(data) {
		return !!data && data.stores.some(
			(store) =>
				store.name === "worlds" ||
				store.name === "filesystem" ||
				/^world[_-]/i.test(store.name),
		);
	}

	async function migrateOldWorlds() {
		if (!legacyMigrationAllowed || DB_NAME === OLD_DB_NAME) return false;
		const current = await snapshotDb(DB_NAME);
		const merged = await snapshot();
		if (!merged || !hasWorldFiles(merged)) return false;
		if (countRecords(merged) <= countRecords(current)) return false;
		try {
			const migrated = await restore(merged, DB_NAME);
			if (migrated) {
				await cleanupLegacyDbs();
				console.info("[eaglercraft-cloud] mundos antiguos fusionados");
			}
			return migrated;
		} catch (err) {
			console.warn("[eaglercraft-cloud] no se pudieron migrar los mundos antiguos", err);
			return false;
		}
	}

	async function load() {
		const result = await fetchSnapshot();
		if (!result) return false;
		serverVersion = result.version || "";
		currentUser = result.user || "";
		conflict = false;
		const ownerKey = "eaglercraft-cloud-owner";
		let localOwner = null;
		try {
			localOwner = localStorage.getItem(ownerKey);
		} catch {}
		if (result.user && localOwner && localOwner !== result.user) {
			// El mismo navegador lo ha usado otra cuenta: no mostrar sus mundos.
			await deleteDatabase(DB_NAME);
			await cleanupLegacyDbs();
		}
		if (result.user) {
			try {
				localStorage.setItem(ownerKey, result.user);
			} catch {}
		}
		legacyMigrationAllowed = !result.user || !localOwner || localOwner === result.user;
		let local = await snapshot();
		const server = result.data && hasWorldFiles(result.data) ? result.data : null;
		if (!server) {
			// El servidor no tiene una copia utilizable. No borrar los mundos
			// locales: se conservan y la autoguardado los subirá.
			if (!local && legacyMigrationAllowed) {
				await migrateOldWorlds();
				local = await snapshot();
			}
			lastHash = "";
			lastSyncedHash = "";
			if (local) console.info("[eaglercraft-cloud] copia local conservada");
			return false;
		}
		const serverDigest = await versionOf(server);
		if (!local) {
			try {
				const restored = await restore(server, DB_NAME);
				if (!restored) {
					conflict = true;
					notify("conflict");
					return false;
				}
				lastHash = serverDigest;
				lastSyncedHash = serverDigest;
				writeSyncedHash(currentUser, serverDigest);
				await cleanupLegacyDbs();
				console.info("[eaglercraft-cloud] mundo restaurado");
				return true;
			} catch (err) {
				console.warn("[eaglercraft-cloud] no se pudo restaurar", err);
				conflict = true;
				notify("conflict");
				return false;
			}
		}
		const localDigest = await versionOf(local);
		if (localDigest === serverDigest) {
			lastHash = localDigest;
			lastSyncedHash = serverDigest;
			writeSyncedHash(currentUser, serverDigest);
			return true;
		}
		const synced = readSyncedHash(currentUser);
		if (synced && localDigest === synced) {
			// La copia local no ha cambiado desde la última sincronización:
			// el servidor manda y se aplica en este dispositivo.
			try {
				const restored = await restore(server, DB_NAME);
				if (!restored) {
					conflict = true;
					notify("conflict");
					return false;
				}
				lastHash = serverDigest;
				lastSyncedHash = serverDigest;
				writeSyncedHash(currentUser, serverDigest);
				await cleanupLegacyDbs();
				console.info("[eaglercraft-cloud] cambios del servidor aplicados");
				return true;
			} catch (err) {
				console.warn("[eaglercraft-cloud] no se pudo aplicar el servidor", err);
				conflict = true;
				notify("conflict");
				return false;
			}
		}
		if (synced && serverDigest === synced) {
			// Solo ha cambiado la copia local: se conserva y se sube.
			lastHash = "";
			lastSyncedHash = serverDigest;
			return false;
		}
		if (synced) {
			// Cambiaron los dos lados desde la última sincronización.
			conflict = true;
			notify("conflict");
			lastHash = localDigest;
			lastSyncedHash = synced;
			return false;
		}
		// Primera vez sin marca de sincronización: el servidor manda en los
		// mundos duplicados, pero se conservan los que solo existen en local.
		try {
			const merged = await mergeSnapshots(local, server);
			if (!merged || !hasWorldFiles(merged)) {
				conflict = true;
				notify("conflict");
				return false;
			}
			const mergedDigest = await versionOf(merged);
			const restored = await restore(merged, DB_NAME);
			if (!restored) {
				conflict = true;
				notify("conflict");
				return false;
			}
			lastHash = mergedDigest === serverDigest ? mergedDigest : "";
			lastSyncedHash = serverDigest;
			if (mergedDigest === serverDigest) writeSyncedHash(currentUser, serverDigest);
			await cleanupLegacyDbs();
			console.info(
				mergedDigest === serverDigest
					? "[eaglercraft-cloud] mundo restaurado"
					: "[eaglercraft-cloud] mundos locales añadidos al servidor",
			);
			return true;
		} catch (err) {
			console.warn("[eaglercraft-cloud] no se pudo fusionar la copia local", err);
			conflict = true;
			notify("conflict");
			return false;
		}
	}

	async function hash(value) {
		if (window.crypto && crypto.subtle && typeof TextEncoder !== "undefined") {
			try {
				const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
				return Array.from(new Uint8Array(digest))
					.map((byte) => byte.toString(16).padStart(2, "0"))
					.join("");
			} catch {}
		}
		let out = 0;
		for (let i = 0; i < value.length; i++) out = (out * 31 + value.charCodeAt(i)) | 0;
		return String(out);
	}

	function stableStringify(value) {
		if (value === null || typeof value !== "object") return JSON.stringify(value);
		if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
		const keys = Object.keys(value).sort();
		return `{${keys
			.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
			.join(",")}}`;
	}

	// La versión ignora savedAt: dos capturas del mismo mundo son iguales.
	async function versionOf(data) {
		if (!data) return "";
		return hash(
			stableStringify({
				version: data.version,
				db: data.db,
				schemaVersion: data.schemaVersion,
				stores: data.stores,
			}),
		);
	}

	function notify(status, extra = {}) {
		try {
			window.parent.postMessage(
				{ type: "inici-eagler-save", status, at: extra.at || null },
				location.origin,
			);
		} catch {}
	}

	async function upload(force, options = {}) {
		if (!enabled || uploading) return;
		if (conflict && !options.force) {
			notify("conflict");
			return;
		}
		uploading = true;
		try {
			let data = await snapshot();
			if (!data) {
				const migrated = await migrateOldWorlds();
				if (migrated) data = await snapshot();
			}
			if (!data || !hasWorldFiles(data)) {
				if (force) notify("empty");
				return;
			}
			const payload = JSON.stringify(data);
			const digest = await versionOf(data);
			if (!force && !options.force && digest === lastHash) return;
			notify("saving");
			const headers = {
				"Content-Type": "application/json",
				"X-Eaglercraft-Client": CLIENT_ID,
			};
			if (options.force) {
				headers["X-Eaglercraft-Force"] = "1";
			} else if (serverVersion) {
				headers["X-Eaglercraft-Base-Version"] = serverVersion;
			}
			const response = await fetch(API, {
				method: "POST",
				credentials: "same-origin",
				headers,
				body: payload,
			});
			if (response.status === 409) {
				conflict = true;
				const info = await response.json().catch(() => ({}));
				if (info.version) serverVersion = info.version;
				notify("conflict", { at: Date.parse(info.updatedAt) || null });
				return;
			}
			if (response.ok) {
				const result = await response.json().catch(() => ({}));
				if (result.version) serverVersion = result.version;
				lastHash = digest;
				lastSyncedHash = digest;
				conflict = false;
				writeSyncedHash(currentUser, digest);
				notify("saved", { at: Date.now() });
			} else {
				if (response.status === 401 || response.status === 403) enabled = false;
				notify("error");
			}
		} catch (err) {
			console.warn("[eaglercraft-cloud] no se pudo guardar", err);
			notify("error");
		} finally {
			uploading = false;
		}
	}

	async function checkRemote() {
		if (!enabled || conflict || document.visibilityState === "hidden") return;
		try {
			const response = await fetch(API + "/meta", {
				credentials: "same-origin",
				cache: "no-store",
			});
			if (!response.ok) return;
			const meta = await response.json().catch(() => null);
			if (!meta || !meta.version || meta.version === serverVersion) return;
			const local = await snapshot();
			const localVersion = local ? await versionOf(local) : "";
			if (localVersion && localVersion !== lastSyncedHash) {
				conflict = true;
				notify("conflict", { at: Date.parse(meta.updatedAt) || null });
				return;
			}
			notify("remote", { at: Date.parse(meta.updatedAt) || null });
		} catch {}
	}

	function startAutosave() {
		if (started) return;
		started = true;
		upload(false);
		setTimeout(() => upload(false), 2000);
		setTimeout(() => upload(false), 5000);
		setInterval(() => upload(false), 10000);
		setInterval(() => checkRemote(), 20000);
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) upload(true);
			else checkRemote();
		});
		window.addEventListener("focus", () => checkRemote());
		window.addEventListener("pagehide", () => upload(true));
	}

	async function forceServer() {
		const result = await fetchSnapshot();
		if (!result || !result.data || !hasWorldFiles(result.data)) {
			notify("empty");
			return false;
		}
		const digest = await versionOf(result.data);
		const restored = await restore(result.data, DB_NAME);
		if (!restored) {
			notify("error");
			return false;
		}
		serverVersion = result.version || "";
		currentUser = result.user || currentUser;
		lastHash = digest;
		lastSyncedHash = digest;
		conflict = false;
		writeSyncedHash(currentUser, digest);
		await cleanupLegacyDbs();
		notify("saved", { at: Date.now() });
		return true;
	}

	window.__eaglercraftCloud = {
		snapshot,
		upload,
		load,
		restore,
		migrateOldWorlds,
		checkRemote,
		forceServer,
		forceUpload: () => upload(true, { force: true }),
		reloadFromServer: async () => {
			await forceServer();
			location.reload();
		},
		get dbName() {
			return DB_NAME;
		},
		get conflict() {
			return conflict;
		},
		get version() {
			return serverVersion;
		},
	};

	window.__eaglercraftCloudReady = Promise.race([
		load(),
		new Promise((resolve) => setTimeout(() => resolve(false), MAX_WAIT_MS)),
	]).then((restored) => {
		startAutosave();
		return restored;
	});
})();
