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
	// TeaVM abre la BD del juego con este prefijo interno; el menú lee de ahí.
	const GAME_DB_PREFIX = "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_";
	const GAME_DB_NAME = DB_NAME.startsWith(GAME_DB_PREFIX) ? DB_NAME : GAME_DB_PREFIX + DB_NAME;
	const isWorldsDb = (name) => name === DB_NAME || name === GAME_DB_NAME;
	const MAX_WAIT_MS = 90000;
	let enabled = true;
	let uploading = false;
	let checkingRemote = false;
	let lastHash = "";
	let lastSyncedHash = "";
	let serverVersion = "";
	let remoteNoticeVersion = "";
	let conflict = false;
	let started = false;
	let legacyMigrationAllowed = false;
	let localDirty = true;
	let dirtyGeneration = 0;
	// Si la base local coincide con la última copia del servidor podemos subir
	// solo los registros que el juego ha tocado desde entonces.
	let deltaReady = false;
	let deltaOpaque = false;
	let lastWriteAt = 0;
	let uploadTimer = null;
	let deltasSinceFull = 0;
	const trackedChanges = new Map();
	const UNSAVED_KEY = "eaglercraft-cloud-unsaved";
	let suppressTracking = false;

	function setUnsaved(value) {
		try {
			const key = currentUser
				? `${UNSAVED_KEY}:${String(currentUser).toLowerCase()}`
				: UNSAVED_KEY;
			if (value) localStorage.setItem(key, "1");
			else {
				localStorage.removeItem(key);
				if (currentUser) localStorage.removeItem(UNSAVED_KEY);
			}
		} catch {}
	}

	function hasUnsaved(user) {
		try {
			const key = user
				? `${UNSAVED_KEY}:${String(user).toLowerCase()}`
				: UNSAVED_KEY;
			return localStorage.getItem(key) === "1";
		} catch {
			return false;
		}
	}

	function markLocalDirty() {
		localDirty = true;
		dirtyGeneration += 1;
		lastWriteAt = Date.now();
		setUnsaved(true);
		scheduleUpload();
	}

	function keyFromValue(value, keyPath) {
		if (!keyPath) return undefined;
		if (Array.isArray(keyPath)) return keyPath.map((part) => keyFromValue(value, part));
		let current = value;
		for (const part of String(keyPath).split(".")) {
			if (current === null || current === undefined) return undefined;
			current = current[part];
		}
		return current;
	}

	function keyId(key) {
		if (key instanceof Date) return "date:" + key.getTime();
		return stableStringify(key);
	}

	function trackChange(dbName, storeName, kind, key) {
		if (suppressTracking) return;
		if (!isWorldsDb(dbName)) {
			if (dbName === OLD_DB_NAME) {
				deltaOpaque = true;
				markLocalDirty();
			}
			return;
		}
		if (!storeName) {
			deltaOpaque = true;
			markLocalDirty();
			return;
		}
		let entry = trackedChanges.get(storeName);
		if (!entry) {
			entry = { puts: new Map(), deletes: new Map(), cleared: false, opaque: false };
			trackedChanges.set(storeName, entry);
		}
		if (kind === "clear") {
			entry.cleared = true;
			entry.puts.clear();
			entry.deletes.clear();
		} else if (key === undefined || key === null) {
			// Clave autogenerada: no se puede describir el cambio sin releer
			// toda la base, así que el siguiente guardado será completo.
			entry.opaque = true;
		} else {
			const id = keyId(key);
			if (kind === "put") {
				entry.deletes.delete(id);
				entry.puts.set(id, key);
			} else {
				entry.puts.delete(id);
				entry.deletes.set(id, key);
			}
		}
		markLocalDirty();
	}

	// Detecta las escrituras del juego en IndexedDB y guarda qué registros han
	// cambiado: así se puede subir un delta pequeño en vez de los 18 MB.
	(function trackIndexedDbWrites() {
		try {
			const storeProto =
				typeof IDBObjectStore !== "undefined" ? IDBObjectStore.prototype : null;
			if (storeProto) {
				for (const method of ["put", "add"]) {
					const original = storeProto[method];
					if (typeof original !== "function" || original.__eaglerCloudWrapped) continue;
					const wrapped = function (...args) {
						try {
							const dbName = this?.transaction?.db?.name;
							const key =
								args.length > 1 ? args[1] : keyFromValue(args[0], this?.keyPath);
							trackChange(dbName, this?.name, "put", key);
						} catch {}
						return original.apply(this, args);
					};
					wrapped.__eaglerCloudWrapped = true;
					storeProto[method] = wrapped;
				}
				for (const method of ["delete", "clear"]) {
					const original = storeProto[method];
					if (typeof original !== "function" || original.__eaglerCloudWrapped) continue;
					const wrapped = function (...args) {
						try {
							const dbName = this?.transaction?.db?.name;
							trackChange(
								dbName,
								this?.name,
								method === "clear" ? "clear" : "delete",
								args[0],
							);
						} catch {}
						return original.apply(this, args);
					};
					wrapped.__eaglerCloudWrapped = true;
					storeProto[method] = wrapped;
				}
			}
			const cursorProto = typeof IDBCursor !== "undefined" ? IDBCursor.prototype : null;
			for (const method of ["update", "delete"]) {
				const original = cursorProto?.[method];
				if (typeof original !== "function" || original.__eaglerCloudWrapped) continue;
				const wrapped = function (...args) {
					try {
						const source = this?.source;
						const storeName = source?.objectStore
							? source.objectStore.name
							: source?.name;
						const dbName = (source?.objectStore || source)?.transaction?.db?.name;
						const key =
							this?.primaryKey !== undefined ? this.primaryKey : this?.key;
						trackChange(dbName, storeName, method === "update" ? "put" : "delete", key);
					} catch {}
					return original.apply(this, args);
				};
				wrapped.__eaglerCloudWrapped = true;
				cursorProto[method] = wrapped;
			}
		} catch {}
	})();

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
	try {
		currentUser = localStorage.getItem("eaglercraft-cloud-owner") || "";
	} catch {}
	let remoteDeletedWorlds = new Set();
	let gameDbRestored = false;
	const SYNCED_KEY = "eaglercraft-cloud-synced";
	const syncedKey = (user) => "eaglercraft-cloud-synced:" + String(user || "").toLowerCase();
	function readSyncedHash(user) {
		try {
			if (user) return localStorage.getItem(syncedKey(user)) || "";
			return localStorage.getItem(SYNCED_KEY) || "";
		} catch {
			return "";
		}
	}
	function writeSyncedHash(user, hash) {
		try {
			if (!user) return;
			if (hash) localStorage.setItem(syncedKey(user), hash);
			else localStorage.removeItem(syncedKey(user));
		} catch {}
	}

	function yieldToMain() {
		return new Promise((resolve) => {
			if (
				typeof requestAnimationFrame === "function" &&
				(typeof document === "undefined" || document.visibilityState !== "hidden")
			) {
				requestAnimationFrame(() => resolve());
			} else {
				setTimeout(resolve, 0);
			}
		});
	}

	async function base64(buffer) {
		const bytes = new Uint8Array(buffer);
		let binary = "";
		const chunk = 0x8000;
		let parts = 0;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
			if ((++parts % 16) === 0) await yieldToMain();
		}
		return btoa(binary);
	}

	function base64Sync(bytes) {
		let binary = "";
		for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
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
			return { $: "arraybuffer", v: await base64(value) };
		}
		if (ArrayBuffer.isView(value)) {
			const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
			return { $: "view", c: value.constructor.name, v: await base64(view) };
		}
		if (typeof Blob !== "undefined" && value instanceof Blob) {
			const buffer = await value.arrayBuffer();
			const out = { $: "blob", type: value.type || "", v: await base64(buffer) };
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
				if ((i & 127) === 127) await yieldToMain();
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
		return [...names].filter((name) => name && name !== DB_NAME && name !== GAME_DB_NAME).concat(DB_NAME, GAME_DB_NAME);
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
					const mergedWorldName = worldNameFromRecord(record);
					if (mergedWorldName && remoteDeletedWorlds.has(mergedWorldName)) continue;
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
				...new Set(listNames.map((name) => String(name).trim()).filter((name) => name && !remoteDeletedWorlds.has(name))),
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

	// Comprobación ligera por claves: evita codificar toda la BD en el 304.
	async function dbHasWorldFiles() {
		for (const name of [GAME_DB_NAME, DB_NAME]) {
			const db = await openExisting(name).catch(() => null);
			if (!db) continue;
			try {
				const storeNames = Array.from(db.objectStoreNames).filter(
					(storeName) => storeName === "filesystem" || storeName === "worlds" || /^world[_-]/i.test(storeName),
				);
				for (const storeName of storeNames) {
					const found = await new Promise((resolve) => {
						const request = db.transaction(storeName, "readonly").objectStore(storeName).openCursor();
						request.onsuccess = () => {
							const cursor = request.result;
							if (!cursor) return resolve(false);
							const key = Array.isArray(cursor.key) ? cursor.key[0] : cursor.key;
							if (/^worlds\/[^/]+\/level\.dat$/.test(String(key || ""))) resolve(true);
							else cursor.continue();
						};
						request.onerror = () => resolve(false);
					});
					if (found) return true;
				}
			} finally {
				try { db.close(); } catch {}
			}
		}
		return false;
	}

	async function snapshot() {
		// La BD real del juego manda: si tiene mundos no hace falta releer ni
		// codificar también la copia lógica (eso duplicaba el trabajo).
		const gamePart = await snapshotDb(GAME_DB_NAME);
		if (gamePart && hasWorldFiles(gamePart)) return mergeSnapshots({ ...gamePart, db: DB_NAME });
		const parts = [];
		for (const name of await listWorldDbNames()) {
			if (name === GAME_DB_NAME) continue;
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

	// Escribe en trozos pequeños y cede el hilo entre ellos: una restauración
	// de 3500 registros de golpe congelaba el juego varios segundos.
	async function restoreInPlace(db, prepared) {
		const CHUNK = 200;
		suppressTracking = true;
		try {
			for (const store of prepared) {
				const total = store.records.length;
				const chunks = Math.max(1, Math.ceil(total / CHUNK));
				for (let chunk = 0; chunk < chunks; chunk++) {
					const tx = db.transaction(store.name, "readwrite");
					const objectStore = tx.objectStore(store.name);
					if (chunk === 0) objectStore.clear();
					const slice = store.records.slice(chunk * CHUNK, (chunk + 1) * CHUNK);
					for (const record of slice) {
						try {
							const key = record.key !== undefined ? decode(record.key) : undefined;
							const value = decode(record.value);
							if (store.keyPath === null || store.keyPath === undefined) {
								objectStore.put(value, key);
							} else {
								objectStore.put(value);
							}
						} catch (err) {
							console.warn("[eaglercraft-cloud] registro omitido", err);
						}
					}
					await transactionDone(tx);
					await yieldToMain();
				}
			}
		} finally {
			suppressTracking = false;
		}
	}

	async function restoreOne(data, name) {
		if (
			!data ||
			data.version !== 1 ||
			!Array.isArray(data.stores) ||
			!data.stores.length ||
			!hasWorldFiles(data)
		) {
			return false;
		}
		// Se validan las estructuras antes de tocar la copia local; la
		// decodificación base64 se hace por trozos para no bloquear el hilo.
		const prepared = [];
		for (const store of data.stores) {
			if (!store || typeof store.name !== "string" || !Array.isArray(store.records)) {
				return false;
			}
			prepared.push({
				name: store.name,
				keyPath: store.keyPath,
				autoIncrement: !!store.autoIncrement,
				indexes: Array.isArray(store.indexes) ? store.indexes : [],
				records: store.records,
			});
		}
		// Si la base ya existe con el mismo esquema se sobrescribe en sitio:
		// borrar la base con el juego abierto puede dejarlo bloqueado.
		const existing = await openExisting(name);
		if (existing) {
			try {
				const names = new Set(Array.from(existing.objectStoreNames));
				if (prepared.every((store) => names.has(store.name))) {
					await restoreInPlace(existing, prepared);
					// Las escrituras de la restauración no son cambios del
					// jugador: no deben viajar como delta.
					trackedChanges.clear();
					deltaOpaque = false;
					return true;
				}
			} catch (err) {
				console.warn("[eaglercraft-cloud] no se pudo restaurar en sitio", err);
			} finally {
				existing.close();
			}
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
		await restoreInPlace(db, prepared);
		db.close();
		trackedChanges.clear();
		deltaOpaque = false;
		return true;
	}

	// Restaura en la BD real del juego (con prefijo), que es la que lee
	// el menú de singleplayer; la copia lógica queda como respaldo.
	async function restore(data, name = DB_NAME) {
		if (name !== DB_NAME) return restoreOne(data, name);
		for (const target of [...new Set([GAME_DB_NAME, DB_NAME])]) {
			try {
				if (await restoreOne(data, target)) {
					if (target === GAME_DB_NAME) gameDbRestored = true;
					return true;
				}
			} catch (err) {
				console.warn("[eaglercraft-cloud] no se pudo restaurar en " + target, err);
			}
		}
		return false;
	}

	let mirroringGameDb = false;
	async function ensureGameDbMirror() {
		if (gameDbRestored) return true;
		if (mirroringGameDb) return false;
		mirroringGameDb = true;
		try {
			const merged = await snapshot();
			if (!merged || !hasWorldFiles(merged)) return false;
			const gameSnap = await snapshotDb(GAME_DB_NAME);
			if (gameSnap && hasWorldFiles(gameSnap)) {
				const [gameDigest, mergedDigest] = await Promise.all([versionOf(gameSnap), versionOf(merged)]);
				if (gameDigest === mergedDigest) return true;
			}
			return await restoreOne(merged, GAME_DB_NAME);
		} catch (err) {
			console.warn("[eaglercraft-cloud] no se pudo reflejar la copia en la BD del juego", err);
			return false;
		} finally {
			mirroringGameDb = false;
		}
	}

	// Aplica una cadena de deltas del servidor sobre la copia local sin
	// borrarla ni reescribir los miles de registros que no han cambiado.
	async function applyRemoteDeltasTo(deltas, skipKeys, dbName) {
		const db = await openExisting(dbName);
		if (!db) return false;
		const skipped = (storeName, rawKey) =>
			skipKeys && skipKeys.has(storeName + "\u0000" + keyId(rawKey));
		const wasSuppressed = suppressTracking;
		suppressTracking = true;
		try {
			for (const delta of deltas) {
				if (!delta || !Array.isArray(delta.puts) || !Array.isArray(delta.deletes)) {
					return false;
				}
				const byStore = new Map();
				const entry = (name) => {
					let value = byStore.get(name);
					if (!value) {
						value = { puts: [], deletes: [] };
						byStore.set(name, value);
					}
					return value;
				};
				for (const record of delta.deletes) {
					if (!record || typeof record.store !== "string") return false;
					entry(record.store).deletes.push(record.key);
				}
				for (const record of delta.puts) {
					if (!record || typeof record.store !== "string") return false;
					entry(record.store).puts.push(record);
				}
				for (const [storeName, changes] of byStore) {
					if (!db.objectStoreNames.contains(storeName)) return false;
					const tx = db.transaction(storeName, "readwrite");
					const store = tx.objectStore(storeName);
					for (const encodedKey of changes.deletes) {
						try {
							const rawKey = decode(encodedKey);
							if (skipped(storeName, rawKey)) continue;
							store.delete(rawKey);
						} catch {}
					}
					for (const record of changes.puts) {
						try {
							const rawKey = decode(record.key);
							if (skipped(storeName, rawKey)) continue;
							const value = decode(record.value);
							if (store.keyPath === null || store.keyPath === undefined) {
								store.put(value, rawKey);
							} else {
								store.put(value);
							}
						} catch (err) {
							console.warn("[eaglercraft-cloud] registro remoto omitido", err);
						}
					}
					await transactionDone(tx);
					await yieldToMain();
				}
			}
			return true;
		} catch (err) {
			console.warn("[eaglercraft-cloud] no se pudo aplicar el delta remoto", err);
			return false;
		} finally {
			suppressTracking = wasSuppressed;
			db.close();
		}
	}

	async function applyRemoteDeltas(deltas, skipKeys = null) {
		let applied = false;
		for (const target of [...new Set([GAME_DB_NAME, DB_NAME])]) {
			try {
				if (await applyRemoteDeltasTo(deltas, skipKeys, target)) { applied = true; if (target === GAME_DB_NAME) gameDbRestored = true; }
			} catch {}
		}
		return applied;
	}

	async function fetchDeletedWorlds() {
		try {
			const headers = {};
			if (currentUser) headers["X-Eaglercraft-Expected-User"] = currentUser;
			else headers["X-Eaglercraft-Require-Full"] = "1";
			const response = await fetch(API + "/meta", { credentials: "same-origin", cache: "no-store", headers });
			if (!response.ok) return;
			const meta = await response.json().catch(() => null);
			if (Array.isArray(meta?.deletedWorlds)) remoteDeletedWorlds = new Set(meta.deletedWorlds.filter(Boolean));
		} catch {}
	}

	async function fetchSnapshot(mode = "conditional") {
		const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
		const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
		try {
			const headers = {};
			const known = mode !== "full" ? readSyncedHash(currentUser) : "";
			if (known) {
				headers["X-Eaglercraft-Have-Version"] = known;
				if (currentUser) headers["If-None-Match"] = `"${known}"`;
			}
			if (mode !== "full" && currentUser) {
				headers["X-Eaglercraft-Expected-User"] = currentUser;
			}
			if (mode !== "full" && !currentUser) {
				headers["X-Eaglercraft-Require-Full"] = "1";
			}
			const response = await fetch(API, {
				credentials: "same-origin",
				cache: "no-store",
				headers,
				signal: controller ? controller.signal : undefined,
			});
			if (response.status === 401 || response.status === 403) {
				enabled = false;
				return null;
			}
			const user = response.headers.get("X-Eaglercraft-User") || "";
			const version = response.headers.get("X-Eaglercraft-Version") || "";
			const database = response.headers.get("X-Eaglercraft-DB") || "";
			if (mode !== "full" && currentUser && user && user.toLowerCase() !== currentUser.toLowerCase()) {
				return {
					user,
					version,
					database,
					userChanged: true,
				};
			}
			if (response.status === 409) {
				return { user, version, database, userChanged: true };
			}
			if (response.status === 304) {
				return {
					data: null,
					user,
					version,
					database,
					notModified: true,
				};
			}
			if (!response.ok) return null;
			if (database && database !== DB_NAME) {
				console.error("[eaglercraft-cloud] nombre de base de mundos incompatible", database);
				return null;
			}
			if (response.headers.get("X-Eaglercraft-Delta-Chain") === "1") {
				const payload = await response.json();
				if (!payload || !payload.deltaChain || !Array.isArray(payload.deltas)) {
					return null;
				}
				return {
					chain: payload,
					user,
					version: payload.version || version,
					database,
				};
			}
			const data = await response.json();
			if (!data || data.empty) return { data: null, user, version, database };
			return { data, user, version, database };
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
		let result = await fetchSnapshot();
		if (result?.userChanged) result = await fetchSnapshot("full");
		if (result?.notModified) {
			serverVersion = result.version || "";
			currentUser = result.user || "";
			await fetchDeletedWorlds();
			remoteNoticeVersion = "";
			conflict = false;
			legacyMigrationAllowed = true;
			if (result.user) {
				try {
					localStorage.setItem("eaglercraft-cloud-owner", result.user);
				} catch {}
			}
			const hasLocal = (await databaseExists(GAME_DB_NAME)) || (await databaseExists(DB_NAME));
			const unsaved = hasUnsaved(currentUser);
			if (hasLocal && !unsaved) {
				// IndexedDB puede existir aunque esté vacía o solo contenga el
				// esquema. Solo aceptamos el 304 como copia válida si hay mundos.
				if (await dbHasWorldFiles()) {
					lastHash = serverVersion;
					lastSyncedHash = serverVersion;
					localDirty = false;
					deltaReady = true;
					deltaOpaque = false;
					trackedChanges.clear();
					setUnsaved(false);
					writeSyncedHash(currentUser, serverVersion);
					return true;
				}
				result = await fetchSnapshot("full");
			}
			const local = hasLocal && result?.notModified ? await snapshot() : null;
			if (local) {
				const localDigest = await versionOf(local);
				lastSyncedHash = serverVersion;
				if (
					hasWorldFiles(local) &&
					localDigest &&
					localDigest === serverVersion
				) {
					lastHash = localDigest;
					localDirty = false;
					deltaReady = true;
					setUnsaved(false);
					writeSyncedHash(currentUser, serverVersion);
					return true;
				}
				lastHash = "";
				localDirty = hasWorldFiles(local);
				deltaReady = false;
				if (localDirty) return false;
			}
			// No hay copia local: hace falta la descarga completa.
			if (result?.notModified) result = await fetchSnapshot("full");
		}
		if (result?.chain) {
			// El servidor nos manda solo los registros que cambiaron desde
			// nuestra versión. Si la copia local estaba limpia (hash guardado
			// y sin cambios pendientes) se aplica directamente sin leer ni
			// hashear los 18 MB.
			currentUser = result.user || "";
			await fetchDeletedWorlds();
			serverVersion = result.version || "";
			const hasLocal = (await databaseExists(GAME_DB_NAME)) || (await databaseExists(DB_NAME));
			const synced = readSyncedHash(currentUser);
			const unsaved = hasUnsaved(currentUser);
			if (hasLocal && synced && !unsaved) {
				const local = await snapshot();
				if (local && hasWorldFiles(local) && (await versionOf(local)) === synced) {
					legacyMigrationAllowed = true;
					if (await applyRemoteDeltas(result.chain.deltas)) {
						lastHash = "";
						lastSyncedHash = serverVersion;
						localDirty = false;
						deltaReady = true;
						deltasSinceFull = 0;
						trackedChanges.clear();
						deltaOpaque = false;
						conflict = false;
						setUnsaved(false);
						writeSyncedHash(currentUser, serverVersion);
						if (uploadTimer) {
							clearTimeout(uploadTimer);
							uploadTimer = null;
						}
						console.info("[eaglercraft-cloud] cambios del servidor aplicados por delta");
						return true;
					}
				}
			}
			// Sin una base fiable se sigue con el flujo normal de copia completa.
			result = await fetchSnapshot("full");
		}
		if (!result) return false;
		serverVersion = result.version || "";
		remoteNoticeVersion = "";
		currentUser = result.user || "";
			await fetchDeletedWorlds();
		conflict = false;
		if (result.user) {
			try {
				localStorage.setItem("eaglercraft-cloud-owner", result.user);
			} catch {}
		}
		legacyMigrationAllowed = true;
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
			localDirty = Boolean(local);
			deltaReady = false;
			if (local) console.info("[eaglercraft-cloud] copia local conservada");
			return false;
		}
		const serverDigest = await versionOf(server);
		const synced = readSyncedHash(currentUser);
		const eaglerPreviousOwner = (() => { try { return localStorage.getItem("eaglercraft-cloud-owner") || ""; } catch { return ""; } })();
		const eaglerOwnerChanged = eaglerPreviousOwner && currentUser && eaglerPreviousOwner.toLowerCase() !== currentUser.toLowerCase();
		if (!local || !hasWorldFiles(local) || eaglerOwnerChanged) {
			try {
				const restored = await restore(server, DB_NAME);
				if (!restored) throw new Error("restore-failed");
				lastHash = serverDigest;
				lastSyncedHash = serverDigest;
				localDirty = false;
				deltaReady = true;
				deltaOpaque = false;
				trackedChanges.clear();
				setUnsaved(false);
				writeSyncedHash(currentUser, serverDigest);
				await cleanupLegacyDbs();
				console.info("[eaglercraft-cloud] biblioteca del servidor restaurada en este dispositivo");
				return true;
			} catch (err) {
				console.warn("[eaglercraft-cloud] no se pudo restaurar la copia del servidor", err);
				conflict = true;
				notify("conflict");
				return false;
			}
		}
		const localDigest = await versionOf(local);
		if (localDigest === serverDigest) {
			lastHash = localDigest;
			lastSyncedHash = serverDigest;
			localDirty = false;
			deltaReady = true;
			trackedChanges.clear();
			deltaOpaque = false;
			setUnsaved(false);
			writeSyncedHash(currentUser, serverDigest);
			return true;
		}
		if (synced && localDigest === synced) {
			// La copia local no ha cambiado desde la última sincronización:
			// el servidor tiene una versión más nueva y manda.
			try {
				const restored = await restore(server, DB_NAME);
				if (!restored) {
					conflict = true;
					notify("conflict");
					return false;
				}
				lastHash = serverDigest;
				lastSyncedHash = serverDigest;
				localDirty = false;
				deltaReady = true;
				trackedChanges.clear();
				deltaOpaque = false;
				setUnsaved(false);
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
			localDirty = true;
			deltaReady = false;
			trackedChanges.clear();
			deltaOpaque = true;
			return false;
		}
		// Han cambiado ambas copias desde la última sincronización (o la
		// marca es antigua): se fusionan, con el servidor por delante en los
		// mundos duplicados y conservando los que solo existen en local.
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
			localDirty = mergedDigest !== serverDigest;
			deltaReady = mergedDigest === serverDigest;
			if (mergedDigest === serverDigest) {
				setUnsaved(false);
				writeSyncedHash(currentUser, serverDigest);
			}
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

	function normalizeSnapshot(data) {
		if (!data || data.version !== 1 || !Array.isArray(data.stores)) return data;
		const stores = new Map();
		const listNames = [];
		for (const store of data.stores) {
			if (!store || typeof store.name !== "string" || !Array.isArray(store.records)) continue;
			const target = {
				name: store.name,
				keyPath: store.keyPath,
				autoIncrement: !!store.autoIncrement,
				indexes: Array.isArray(store.indexes) ? store.indexes : [],
				records: [],
			};
			const byId = new Map();
			for (const record of store.records) {
				if (!record) continue;
				if (store.name === "filesystem" && recordPath(record) === WORLD_LIST_KEY) {
					listNames.push(...decodeWorldList(record));
					continue;
				}
				byId.set(recordId(record), record);
			}
			target.records = [...byId.values()];
			if (target.records.length) stores.set(store.name, target);
		}
		const filesystem = stores.get("filesystem");
		if (filesystem) {
			for (const record of filesystem.records) {
				const match = /^worlds\/([^/]+)\//.exec(recordPath(record));
				if (match) listNames.push(match[1]);
			}
			const unique = [...new Set(listNames.map((name) => String(name).trim()).filter(Boolean))];
			if (unique.length) {
				filesystem.records = filesystem.records.filter(
					(record) => recordPath(record) !== WORLD_LIST_KEY,
				);
				filesystem.records.push({
					key: [WORLD_LIST_KEY],
					value: { path: WORLD_LIST_KEY, data: { $: "arraybuffer", v: base64Sync(new TextEncoder().encode(unique.join("\n"))) } },
				});
			}
		}
		return {
			version: data.version,
			db: data.db,
			schemaVersion: data.schemaVersion,
			savedAt: data.savedAt,
			stores: [...stores.values()],
		};
	}

	// La versión ignora savedAt: dos capturas del mismo mundo son iguales.
	async function versionOf(data) {
		if (!data) return "";
		return hash(
			stableStringify({
				version: data.version,
				db: data.db,
				schemaVersion: data.schemaVersion,
				stores: normalizeSnapshot(data).stores,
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

	// Relee de IndexedDB solo los registros que el juego ha tocado y prepara
	// un delta. Devuelve null cuando no se puede describir con seguridad.
	async function collectDelta() {
		if (!serverVersion || !trackedChanges.size) return null;
		let db = await openExisting(GAME_DB_NAME);
		if (!db) db = await openExisting(DB_NAME);
		if (!db) return null;
		const schemaVersion = db.version;
		const puts = [];
		const deletes = [];
		try {
			for (const [storeName, entry] of trackedChanges) {
				if (entry.cleared || entry.opaque) return null;
				if (!db.objectStoreNames.contains(storeName)) return null;
				const tx = db.transaction(storeName, "readonly");
				const store = tx.objectStore(storeName);
				// La unión de puts y deletes: se consulta el estado real para no
				// borrar en el servidor algo que una transacción abortada dejó vivo.
				const keyById = new Map();
				for (const [id, key] of entry.puts) keyById.set(id, key);
				for (const [id, key] of entry.deletes) keyById.set(id, key);
				const keys = Array.from(keyById.values());
				const done = transactionDone(tx);
				const values = keys.length
					? await Promise.all(keys.map((key) => requestResult(store.get(key))))
					: [];
				await done;
				for (let i = 0; i < keys.length; i++) {
					const key = await encode(keys[i]);
					if (values[i] === undefined) {
						deletes.push({ store: storeName, key });
					} else {
						puts.push({ store: storeName, key, value: await encode(values[i]) });
					}
				}
			}
		} finally {
			db.close();
		}
		return { version: 1, delta: true, db: DB_NAME, schemaVersion, puts, deletes };
	}

	async function postDelta(delta) {
		const controller =
			typeof AbortController !== "undefined" ? new AbortController() : null;
		const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
		try {
			return await fetch(API, {
				method: "POST",
				credentials: "same-origin",
				headers: {
					"Content-Type": "application/json",
					"X-Eaglercraft-Client": CLIENT_ID,
				},
				body: JSON.stringify(delta),
				signal: controller ? controller.signal : undefined,
			});
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	async function gzipBody(text) {
		if (typeof CompressionStream === "undefined" || typeof Blob === "undefined") {
			return null;
		}
		try {
			const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
			return await new Response(stream).arrayBuffer();
		} catch {
			return null;
		}
	}

	async function fetchDeltaChainFrom(fromVersion) {
		if (!fromVersion) return null;
		try {
			const controller =
				typeof AbortController !== "undefined" ? new AbortController() : null;
			const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
			let response;
			try {
				response = await fetch(API, {
					credentials: "same-origin",
					cache: "no-store",
					headers: { "X-Eaglercraft-Have-Version": fromVersion },
					signal: controller ? controller.signal : undefined,
				});
			} finally {
				if (timer) clearTimeout(timer);
			}
			if (!response.ok) return null;
			const payload = await response.json().catch(() => null);
			if (payload && payload.deltaChain && Array.isArray(payload.deltas)) return payload;
			return null;
		} catch {
			return null;
		}
	}

	function localTrackedKeySet() {
		const set = new Set();
		for (const [storeName, entry] of trackedChanges) {
			if (entry.cleared || entry.opaque) return null;
			for (const id of entry.puts.keys()) set.add(storeName + "\u0000" + id);
			for (const id of entry.deletes.keys()) set.add(storeName + "\u0000" + id);
		}
		return set;
	}

	async function upload(force, options = {}) {
		if (!enabled || uploading) return;
		if (conflict && !options.force) {
			if (force) notify("conflict");
			return;
		}
		if (!force && !options.force && !localDirty) return;
		if (
			!force &&
			!options.force &&
			document.visibilityState === "hidden" &&
			!options.allowHidden
		) {
			return;
		}
		uploading = true;
		const generation = dirtyGeneration;
		try {
			if (
				!force &&
				!options.force &&
				deltaReady &&
				!deltaOpaque &&
				trackedChanges.size
			) {
				if (serverVersion && !readSyncedHash(currentUser)) {
					deltaReady = false;
				} else {
				// Reintenta si otro dispositivo guardó mientras tanto: aplica
				// el delta remoto sobre lo que no hemos tocado y reenvía el
				// nuestro. Así varias personas pueden jugar a la vez sin
				// conflictos constantes.
				for (let attempt = 0; attempt < 4; attempt++) {
					const delta = await collectDelta();
					if (!delta) break;
					if (!delta.puts.length && !delta.deletes.length) {
						if (dirtyGeneration === generation) {
							trackedChanges.clear();
							localDirty = false;
							setUnsaved(false);
						}
						return;
					}
					delta.baseVersion = serverVersion;
					notify("saving");
					const response = await postDelta(delta);
					if (response.ok) {
						const result = await response.json().catch(() => ({}));
						if (result.version) serverVersion = result.version;
						remoteNoticeVersion = "";
						lastHash = "";
						lastSyncedHash = serverVersion;
						conflict = false;
						if (dirtyGeneration === generation) {
							trackedChanges.clear();
							localDirty = false;
							setUnsaved(false);
						}
						writeSyncedHash(currentUser, serverVersion);
						notify("saved", { at: Date.now() });
						return;
					}
					if (response.status === 409) {
						const info = await response.json().catch(() => ({}));
						if (info.error === "session-user-changed") {
							enabled = false;
							notify("error");
							return;
						}
						const skip = localTrackedKeySet();
						const chain = skip ? await fetchDeltaChainFrom(serverVersion) : null;
						if (chain && (await applyRemoteDeltas(chain.deltas, skip))) {
							serverVersion = chain.version || serverVersion;
							lastSyncedHash = serverVersion;
							writeSyncedHash(currentUser, serverVersion);
							continue;
						}
						conflict = true;
						if (info.version) serverVersion = info.version;
						notify("conflict", { at: Date.parse(info.updatedAt) || null });
						return;
					}
					if (response.status !== 400) {
						if (response.status === 401 || response.status === 403) enabled = false;
						notify("error");
						return;
					}
					// El servidor no pudo aplicar el delta (esquema distinto):
					// se manda la copia completa.
					deltaReady = false;
					break;
				}
				}
			}
			for (const entry of trackedChanges.values()) {
				for (const trackedKey of entry.puts.values()) {
					const trackedPath = Array.isArray(trackedKey) ? trackedKey[0] : trackedKey;
					const trackedMatch = /^worlds\/([^/]+)\//.exec(String(trackedPath || ""));
					if (trackedMatch) remoteDeletedWorlds.delete(trackedMatch[1]);
				}
			}
			let data = await snapshot();
			if (!data) {
				const migrated = await migrateOldWorlds();
				if (migrated) data = await snapshot();
			}
			if (!data || !hasWorldFiles(data)) {
				if (!force) localDirty = false;
				if (force) notify("empty");
				return;
			}
			const digest = await versionOf(data);
			if (!force && !options.force && digest === serverVersion && serverVersion) {
				// La comprobación completa confirma que no falta nada.
				lastHash = digest;
				lastSyncedHash = digest;
				localDirty = false;
				deltaReady = true;
				if (dirtyGeneration === generation) {
					trackedChanges.clear();
					setUnsaved(false);
				}
				writeSyncedHash(currentUser, digest);
				return;
			}
			if (!force && !options.force && digest === lastHash) {
				if (dirtyGeneration === generation) {
					trackedChanges.clear();
					localDirty = false;
					setUnsaved(false);
				}
				return;
			}
			const payload = JSON.stringify(data);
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
			if (currentUser) headers["X-Eaglercraft-Expected-User"] = currentUser;
			let body = payload;
			if (payload.length > 2 * 1024 * 1024) {
				const compressed = await gzipBody(payload);
				if (compressed) {
					body = compressed;
					headers["Content-Encoding"] = "gzip";
				}
			}
			const controller =
				typeof AbortController !== "undefined" ? new AbortController() : null;
			const timer = controller ? setTimeout(() => controller.abort(), 60000) : null;
			let response;
			try {
				response = await fetch(API, {
					method: "POST",
					credentials: "same-origin",
					headers,
					body,
					signal: controller ? controller.signal : undefined,
				});
			} finally {
				if (timer) clearTimeout(timer);
			}
			if (response.status === 409) {
				conflict = true;
				const info = await response.json().catch(() => ({}));
				if (info.error === "session-user-changed") {
					conflict = false;
					enabled = false;
					notify("error");
					return;
				}
				if (info.version) serverVersion = info.version;
				notify("conflict", { at: Date.parse(info.updatedAt) || null });
				return;
			}
			if (response.ok) {
				const result = await response.json().catch(() => ({}));
				if (result.version) serverVersion = result.version;
				remoteNoticeVersion = "";
				lastHash = digest;
				lastSyncedHash = serverVersion || digest;
				conflict = false;
				deltaReady = true;
				deltaOpaque = false;
				if (dirtyGeneration === generation) {
					trackedChanges.clear();
					localDirty = false;
					setUnsaved(false);
				}
				writeSyncedHash(currentUser, serverVersion || digest);
				notify("saved", { at: Date.now() });
			} else {
				if (response.status === 401 || response.status === 403) enabled = false;
				notify("error");
			}
		} catch (err) {
			if (err?.name !== "AbortError") {
				console.warn("[eaglercraft-cloud] no se pudo guardar", err);
			}
			notify("error");
		} finally {
			uploading = false;
		}
	}

	async function checkRemote() {
		if (!enabled || conflict || uploading || checkingRemote) return;
		if (document.visibilityState === "hidden") return;
		checkingRemote = true;
		try {
			const controller =
				typeof AbortController !== "undefined" ? new AbortController() : null;
			const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
			const have = readSyncedHash(currentUser) || serverVersion;
			const metaHeaders = {};
			if (have) metaHeaders["X-Eaglercraft-Have-Version"] = have;
			if (currentUser) metaHeaders["X-Eaglercraft-Expected-User"] = currentUser;
			else metaHeaders["X-Eaglercraft-Require-Full"] = "1";
			let response;
			try {
				response = await fetch(API + "/meta", {
					credentials: "same-origin",
					cache: "no-store",
					headers: metaHeaders,
					signal: controller ? controller.signal : undefined,
				});
			} finally {
				if (timer) clearTimeout(timer);
			}
			if (response.status === 409) {
				const result = await fetchSnapshot("full");
				if (result?.data && hasWorldFiles(result.data) && await restore(result.data, DB_NAME)) {
					currentUser = result.user || currentUser;
					serverVersion = result.version || "";
					lastHash = serverVersion;
					lastSyncedHash = serverVersion;
					localDirty = false;
					deltaReady = true;
					trackedChanges.clear();
					deltaOpaque = false;
					setUnsaved(false);
					writeSyncedHash(currentUser, serverVersion);
				}
				return;
			}
			if (!response.ok) return;
			const remoteUser = String(response.headers.get("X-Eaglercraft-User") || "").toLowerCase();
			if (remoteUser && currentUser && remoteUser !== currentUser.toLowerCase()) {
				const full = await fetchSnapshot("full");
				if (full?.data && hasWorldFiles(full.data) && await restore(full.data, DB_NAME)) {
					currentUser = full.user || remoteUser;
					serverVersion = full.version || "";
					lastHash = serverVersion;
					lastSyncedHash = serverVersion;
					localDirty = false;
					deltaReady = true;
					trackedChanges.clear();
					deltaOpaque = false;
					setUnsaved(false);
					writeSyncedHash(currentUser, serverVersion);
				}
				return;
			}
			const meta = await response.json().catch(() => null);
			if (!meta || !meta.version || meta.version === serverVersion) return;
			if (Array.isArray(meta.deletedWorlds)) remoteDeletedWorlds = new Set(meta.deletedWorlds.filter(Boolean));
			if (uploading) return;
			if (!localDirty) {
				if (meta.database && meta.database !== DB_NAME) return;
				if (have && have === meta.version) {
					serverVersion = meta.version;
					lastSyncedHash = meta.version;
					writeSyncedHash(currentUser, meta.version);
					return;
				}
				if (meta.delta === false) {
					const full = await fetchSnapshot("full");
					if (full?.data && hasWorldFiles(full.data) && await restore(full.data, DB_NAME)) {
						serverVersion = full.version || meta.version;
						lastHash = serverVersion;
						lastSyncedHash = serverVersion;
						localDirty = false;
						deltaReady = true;
						trackedChanges.clear();
						deltaOpaque = false;
						setUnsaved(false);
						writeSyncedHash(currentUser, serverVersion);
						remoteNoticeVersion = "";
						notify("saved", { at: Date.now() });
					}
					return;
				}
				if (remoteNoticeVersion === meta.version) return;
				const result = await fetchSnapshot();
				if (result?.userChanged) {
					const full = await fetchSnapshot("full");
					if (full?.data && hasWorldFiles(full.data) && await restore(full.data, DB_NAME)) {
						currentUser = full.user || currentUser;
						serverVersion = full.version || "";
						lastHash = serverVersion;
						lastSyncedHash = serverVersion;
						localDirty = false;
						deltaReady = true;
						trackedChanges.clear();
						deltaOpaque = false;
						setUnsaved(false);
						writeSyncedHash(currentUser, serverVersion);
					}
					return;
				}
				if (result?.chain) {
					if (await applyRemoteDeltas(result.chain.deltas)) {
						serverVersion = result.version || meta.version;
						lastSyncedHash = serverVersion;
						localDirty = false;
						deltaReady = true;
						trackedChanges.clear();
						deltaOpaque = false;
						setUnsaved(false);
						writeSyncedHash(currentUser, serverVersion);
						remoteNoticeVersion = "";
						notify("saved", { at: Date.parse(meta.updatedAt) || Date.now() });
					} else {
						remoteNoticeVersion = meta.version;
						notify("remote", { at: Date.parse(meta.updatedAt) || null });
					}
				} else if (result?.notModified) {
					serverVersion = result.version || meta.version;
					lastSyncedHash = serverVersion;
					writeSyncedHash(currentUser, serverVersion);
				} else if (result?.data && hasWorldFiles(result.data)) {
					const digest = await versionOf(result.data);
					if (await restore(result.data, DB_NAME)) {
						serverVersion = result.version || meta.version;
						lastHash = digest;
						lastSyncedHash = serverVersion;
						localDirty = false;
						deltaReady = true;
						deltaOpaque = false;
						trackedChanges.clear();
						setUnsaved(false);
						writeSyncedHash(currentUser, serverVersion);
						remoteNoticeVersion = "";
						notify("saved", { at: Date.now() });
					}
				}
				return;
			}
			// Hay cambios locales y el servidor también cambió. No se avisa de
			// conflicto preventivamente: el siguiente guardado fusiona ambos
			// cambios automáticamente si no chocan en el mismo fichero.
			scheduleUpload();
		} catch {} finally {
			checkingRemote = false;
		}
	}

	// Espera a que el juego lleve unos segundos sin escribir en IndexedDB:
	// guardar en medio de un autoguardado del mundo es lo que congelaba el juego.
	function scheduleUpload() {
		if (!started || uploadTimer) return;
		const tick = () => {
			const idle = Date.now() - lastWriteAt;
			if (idle < 12000) {
				uploadTimer = setTimeout(tick, Math.min(12000 - idle, 12000));
				return;
			}
			uploadTimer = null;
			upload(false);
		};
		uploadTimer = setTimeout(tick, 12000);
	}

	function startAutosave() {
		if (started) return;
		started = true;
		lastWriteAt = Date.now();
		upload(false);
		setTimeout(() => upload(false), 2000);
		// Respaldo: si no hay pausas, se guarda igualmente cada 2 minutos.
		setInterval(() => {
			if (localDirty) upload(false);
		}, 120000);
		setInterval(() => checkRemote(), 25000);
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) upload(false, { allowHidden: true });
			else checkRemote();
		});
		window.addEventListener("focus", () => checkRemote());
		window.addEventListener("pagehide", () => upload(false, { allowHidden: true }));
	}

	async function forceServer() {
		const result = await fetchSnapshot("full");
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
		remoteNoticeVersion = "";
		currentUser = result.user || currentUser;
		lastHash = digest;
		lastSyncedHash = digest;
		localDirty = false;
		deltaReady = true;
		deltaOpaque = false;
		trackedChanges.clear();
		conflict = false;
		setUnsaved(false);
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
			// No intentamos borrar la base IndexedDB con el juego aún abierto:
			// marcamos la copia local como "sin cambios" y al recargar la
			// página se sustituye limpiamente por la versión del servidor.
			try {
				const local = await snapshot();
				const localDigest = local ? await versionOf(local) : "";
				if (localDigest) writeSyncedHash(currentUser, localDigest);
			} catch {}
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
	]).then(async (restored) => {
		await ensureGameDbMirror();
		startAutosave();
		return restored;
	});
})();
