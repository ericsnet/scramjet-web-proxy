import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";

export function stableStringify(value) {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	const keys = Object.keys(value).sort();
	return `{${keys
		.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
		.join(",")}}`;
}

export function snapshotVersion(data) {
	const canonical = stableStringify({
		version: data.version,
		db: data.db,
		schemaVersion: data.schemaVersion,
		stores: data.stores,
	});
	return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function snapshotMetaFile(file) {
	return file + ".meta.json";
}

export function readSnapshotMeta(file) {
	try {
		return JSON.parse(fs.readFileSync(snapshotMetaFile(file), "utf8"));
	} catch {
		return null;
	}
}

export function snapshotUpdatedAt(file, meta) {
	if (meta?.updatedAt) return meta.updatedAt;
	try {
		return fs.statSync(file).mtime.toISOString();
	} catch {
		return "";
	}
}

export function legacySnapshotFile(dir, username) {
	const key = crypto
		.createHash("sha256")
		.update(String(username || "").toLowerCase())
		.digest("hex");
	return path.join(dir, key + ".json");
}

export function sharedSnapshotFile(dir) {
	return path.join(dir, "_shared.json");
}

function recordPath(record) {
	const key = record?.key;
	if (Array.isArray(key) && key.length) return String(key[0] || "");
	if (typeof key === "string") return key;
	return String(record?.value?.path || "");
}

function setRecordPath(record, oldPath, newPath) {
	if (Array.isArray(record?.key) && record.key.length && String(record.key[0]) === oldPath) {
		record.key[0] = newPath;
	} else if (typeof record?.key === "string" && record.key === oldPath) {
		record.key = newPath;
	}
	if (record?.value && typeof record.value === "object" && record.value.path === oldPath) {
		record.value.path = newPath;
	}
}

function decodeWorldList(record) {
	const value = record?.value;
	const raw = value?.data?.v ?? value?.data ?? value?.v;
	if (typeof raw !== "string") return [];
	try {
		return Buffer.from(raw, "base64")
			.toString("utf8")
			.split(/\r?\n/)
			.map((name) => name.trim())
			.filter(Boolean);
	} catch {
		return [];
	}
}

function encodeWorldList(names) {
	return {
		key: ["worlds_list.txt"],
		value: {
			path: "worlds_list.txt",
			data: {
				$: "arraybuffer",
				v: Buffer.from(names.join("\n"), "utf8").toString("base64"),
			},
		},
	};
}

function sanitizeWorldName(name) {
	return String(name || "")
		.replace(/[\\/\0\r\n]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

// Cambia solo el valor de LevelName dentro del NBT (sin tocar el resto del
// mundo): es un TAG_String dentro del compuesto Data y no tiene longitudes
// padre que ajustar, así que basta con reemplazar su longitud + bytes.
function renameLevelDat(buffer, newName) {
	let nbt;
	try {
		nbt = zlib.gunzipSync(buffer);
	} catch {
		return buffer;
	}
	const marker = Buffer.from("LevelName", "utf8");
	let searchFrom = 0;
	while (true) {
		const index = nbt.indexOf(marker, searchFrom);
		if (index < 0) return buffer;
		searchFrom = index + marker.length;
		if (index < 3 || nbt[index - 3] !== 0x08) continue;
		const nameLength = nbt.readUInt16BE(index - 2);
		if (nameLength !== marker.length) continue;
		const valuePos = index + marker.length;
		if (valuePos + 2 > nbt.length) continue;
		const oldLength = nbt.readUInt16BE(valuePos);
		if (valuePos + 2 + oldLength > nbt.length) continue;
		const encoded = Buffer.from(String(newName || ""), "utf8");
		if (encoded.length > 0xffff) return buffer;
		const replaced = Buffer.concat([
			nbt.subarray(0, valuePos),
			Buffer.from([(encoded.length >> 8) & 0xff, encoded.length & 0xff]),
			encoded,
			nbt.subarray(valuePos + 2 + oldLength),
		]);
		try {
			return zlib.gzipSync(replaced, { level: 9 });
		} catch {
			return buffer;
		}
	}
}

function renameLevelRecord(record, newName) {
	const value = record?.value;
	const encoded = value?.data?.v;
	if (typeof encoded !== "string") return;
	try {
		const original = Buffer.from(encoded, "base64");
		const patched = renameLevelDat(original, newName);
		if (patched !== original) {
			value.data.v = patched.toString("base64");
		}
	} catch {}
}

function snapshotWorlds(data) {
	const result = new Map();
	if (!data || data.version !== 1 || !Array.isArray(data.stores)) return result;
	const filesystem = data.stores.find(
		(store) => store && store.name === "filesystem" && Array.isArray(store.records),
	);
	if (!filesystem) return result;
	const order = [];
	for (const record of filesystem.records) {
		const filePath = recordPath(record);
		if (filePath === "worlds_list.txt") {
			order.push(...decodeWorldList(record));
			continue;
		}
		if (!filePath.startsWith("worlds/")) continue;
		const parts = filePath.split("/");
		if (parts.length < 3) continue;
		const name = parts[1];
		if (!name) continue;
		let world = result.get(name);
		if (!world) {
			world = { name, records: [], hasLevel: false };
			result.set(name, world);
		}
		world.records.push(record);
		if (parts.length === 3 && parts[2] === "level.dat") world.hasLevel = true;
	}
	return { worlds: result, order, filesystem };
}

export function hasWorldFiles(data) {
	const parsed = snapshotWorlds(data);
	if (!parsed || !(parsed.worlds instanceof Map)) return false;
	for (const world of parsed.worlds.values()) {
		if (world?.hasLevel) return true;
	}
	return false;
}

function mergeLegacySnapshots(dir, { priorityOwner = "eric", users = [] } = {}) {
	const files = fs
		.readdirSync(dir)
		.filter(
			(name) =>
				name.endsWith(".json") &&
				!name.endsWith(".meta.json") &&
				name !== "_shared.json",
		)
		.sort();
	if (!files.length) return null;

	const usernameByHash = new Map();
	for (const user of users) {
		const username = String(user?.username || user || "").trim();
		if (!username) continue;
		usernameByHash.set(
			crypto.createHash("sha256").update(username.toLowerCase()).digest("hex"),
			username,
		);
	}
	const entries = files
		.map((file) => {
			const hash = file.slice(0, -5);
			const owner = usernameByHash.get(hash) || hash.slice(0, 8);
			return {
				file,
				owner,
				priority: owner.toLowerCase() === String(priorityOwner || "").toLowerCase() ? 0 : 1,
			};
		})
		.sort(
			(a, b) =>
				a.priority - b.priority ||
				a.owner.localeCompare(b.owner, "es", { sensitivity: "base" }) ||
				a.file.localeCompare(b.file),
		);

	const usedNames = new Map();
	const records = [];
	const worldNames = [];
	const extraStores = new Map();
	let schemaVersion = 1;
	let schemaKeyPath = ["path"];
	let latestSavedAt = "";

	for (const entry of entries) {
		let data;
		try {
			data = JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8"));
		} catch (err) {
			console.warn("[eaglercraft-shared] snapshot ilegible:", entry.file, err.message);
			continue;
		}
		const parsed = snapshotWorlds(data);
		if (!parsed.worlds || !parsed.worlds.size) continue;
		schemaVersion = Math.max(schemaVersion, Number(data.schemaVersion) || 1);
		if (Array.isArray(parsed.filesystem?.keyPath)) schemaKeyPath = parsed.filesystem.keyPath;
		if (String(data.savedAt || "") > latestSavedAt) latestSavedAt = String(data.savedAt);

		const entryOrder = [...new Set(parsed.order)];
		for (const [name, world] of parsed.worlds) {
			if (!world.hasLevel) continue;
			if (!entryOrder.includes(name)) entryOrder.push(name);
		}
		for (const name of entryOrder) {
			const world = parsed.worlds.get(name);
			if (!world || !world.hasLevel) continue;
			let candidate = sanitizeWorldName(name) || "Mundo";
			if (usedNames.has(candidate.toLowerCase())) {
				const ownerLabel = entry.owner || "cuenta";
				candidate = `${sanitizeWorldName(name) || "Mundo"} (${ownerLabel})`;
				let suffix = 2;
				while (usedNames.has(candidate.toLowerCase())) {
					candidate = `${sanitizeWorldName(name) || "Mundo"} (${ownerLabel} ${suffix++})`;
				}
			}
			usedNames.set(candidate.toLowerCase(), entry.owner);
			worldNames.push(candidate);
			const oldPrefix = `worlds/${name}/`;
			const newPrefix = `worlds/${candidate}/`;
			for (const record of world.records) {
				const oldPath = recordPath(record);
				if (!oldPath.startsWith(oldPrefix)) continue;
				const newPath = newPrefix + oldPath.slice(oldPrefix.length);
				setRecordPath(record, oldPath, newPath);
				if (candidate !== name && (oldPath.endsWith("/level.dat") || oldPath.endsWith("/level.dat_old"))) {
					renameLevelRecord(record, candidate);
				}
				records.push(record);
			}
		}

		for (const store of data.stores || []) {
			if (!store || store.name === "filesystem" || !Array.isArray(store.records)) continue;
			const key = String(store.name || "");
			let target = extraStores.get(key);
			if (!target) {
				target = {
					name: store.name,
					keyPath: store.keyPath,
					autoIncrement: !!store.autoIncrement,
					indexes: Array.isArray(store.indexes) ? store.indexes : [],
					byId: new Map(),
				};
				extraStores.set(key, target);
			}
			for (const record of store.records) {
				if (!record) continue;
				const id = stableStringify(record.key ?? null);
				if (!target.byId.has(id)) target.byId.set(id, record);
			}
		}
	}

	if (!worldNames.length) return null;
	records.push(encodeWorldList(worldNames));
	const stores = [
		{
			name: "filesystem",
			keyPath: schemaKeyPath,
			autoIncrement: false,
			indexes: [],
			records,
		},
		...Array.from(extraStores.values()).map((store) => ({
			name: store.name,
			keyPath: store.keyPath,
			autoIncrement: store.autoIncrement,
			indexes: store.indexes,
			records: Array.from(store.byId.values()),
		})),
	];
	const merged = {
		version: 1,
		db: "eaglercraft_proxy_worlds",
		schemaVersion,
		savedAt: latestSavedAt || new Date().toISOString(),
		stores,
	};
	return {
		snapshot: merged,
		worlds: worldNames,
		sources: entries.map((entry) => entry.owner),
	};
}

// Orden de claves equivalente al de IndexedDB para los tipos que usa el juego
// (cadenas, números, fechas y arrays de ellos).
function compareIdbKeys(a, b) {
	const rank = (value) => {
		if (typeof value === "number") return 0;
		if (value instanceof Date) return 1;
		if (typeof value === "string") return 2;
		if (Array.isArray(value)) return 4;
		return 3;
	};
	const ra = rank(a);
	const rb = rank(b);
	if (ra !== rb) return ra - rb;
	if (Array.isArray(a) && Array.isArray(b)) {
		for (let i = 0; i < Math.min(a.length, b.length); i++) {
			const diff = compareIdbKeys(a[i], b[i]);
			if (diff) return diff;
		}
		return a.length - b.length;
	}
	if (typeof a === "number" && typeof b === "number") return a - b;
	if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
	if (typeof a === "string" && typeof b === "string") {
		return a < b ? -1 : a > b ? 1 : 0;
	}
	const sa = stableStringify(a);
	const sb = stableStringify(b);
	return sa < sb ? -1 : sa > sb ? 1 : 0;
}

// Deja la copia compartida en la misma forma canónica que produce el cliente
// al fusionar (registros deduplicados, orden de claves de IndexedDB y
// worlds_list.txt al final). Así el hash local y el del servidor coinciden y
// se pueden usar deltas incrementales.
export function normalizeSnapshot(data) {
	if (!data || data.version !== 1 || !Array.isArray(data.stores)) return data;
	const stores = new Map();
	const listNames = [];
	for (const store of data.stores) {
		if (!store || typeof store.name !== "string" || !Array.isArray(store.records)) {
			continue;
		}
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
			if (store.name === "filesystem" && recordPath(record) === "worlds_list.txt") {
				listNames.push(...decodeWorldList(record));
				continue;
			}
			byId.set(stableStringify(record.key ?? null), record);
		}
		target.records = [...byId.values()].sort((a, b) => compareIdbKeys(a.key, b.key));
		if (target.records.length) stores.set(store.name, target);
	}
	const filesystem = stores.get("filesystem");
	if (filesystem) {
		for (const record of filesystem.records) {
			const match = /^worlds\/([^/]+)\//.exec(recordPath(record));
			if (match) listNames.push(match[1]);
		}
		const unique = [
			...new Set(listNames.map((name) => String(name).trim()).filter(Boolean)),
		];
		if (unique.length) {
			filesystem.records.push({
				key: ["worlds_list.txt"],
				value: {
					path: "worlds_list.txt",
					data: {
						$: "arraybuffer",
						v: Buffer.from(unique.join("\n"), "utf8").toString("base64"),
					},
				},
			});
		}
	}
	return {
		...data,
		savedAt: new Date().toISOString(),
		stores: [...stores.values()],
	};
}

function storeSignature(store) {
	return JSON.stringify({
		keyPath: store?.keyPath ?? null,
		autoIncrement: !!store?.autoIncrement,
		indexes: (store?.indexes || [])
			.map((index) => [index.name, index.keyPath, !!index.unique, !!index.multiEntry])
			.sort(),
	});
}

// Diferencia entre dos copias completas, en el mismo formato que un delta de
// subida. Devuelve null si el esquema cambió y el delta no se puede aplicar.
export function snapshotRecordDelta(from, to) {
	if (
		!from ||
		!to ||
		from.version !== 1 ||
		to.version !== 1 ||
		!Array.isArray(from.stores) ||
		!Array.isArray(to.stores) ||
		from.db !== to.db
	) {
		return null;
	}
	const fromStores = new Map(from.stores.map((store) => [store.name, store]));
	const toStores = new Map(to.stores.map((store) => [store.name, store]));
	for (const [name, store] of fromStores) {
		const next = toStores.get(name);
		if (!next || storeSignature(store) !== storeSignature(next)) return null;
	}
	for (const name of toStores.keys()) {
		if (!fromStores.has(name)) return null;
	}
	const puts = [];
	const deletes = [];
	for (const [name, store] of toStores) {
		const previous = fromStores.get(name);
		const previousById = new Map(
			(previous?.records || []).map((record) => [
				stableStringify(record?.key ?? null),
				record,
			]),
		);
		const seen = new Set();
		for (const record of store.records || []) {
			const id = stableStringify(record?.key ?? null);
			seen.add(id);
			const old = previousById.get(id);
			if (!old || stableStringify(old.value) !== stableStringify(record.value)) {
				puts.push({ store: name, key: record.key, value: record.value });
			}
		}
		for (const [id, record] of previousById) {
			if (!seen.has(id)) deletes.push({ store: name, key: record.key });
		}
	}
	return { puts, deletes };
}

// Aplica un delta de registros (puts/deletes) sobre una copia completa de los
// mundos. Se usa para no subir 18 MB cada pocos segundos cuando el juego solo
// ha reescrito unos cuantos ficheros del mundo.
export function applySnapshotDelta(snapshot, delta) {
	if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.stores)) {
		return { error: "invalid-base" };
	}
	if (
		!delta ||
		delta.delta !== true ||
		!Array.isArray(delta.puts) ||
		!Array.isArray(delta.deletes) ||
		delta.puts.length + delta.deletes.length > 20000
	) {
		return { error: "invalid-delta" };
	}
	const stores = new Map();
	for (const store of snapshot.stores) {
		if (!store || typeof store.name !== "string" || !Array.isArray(store.records)) {
			return { error: "invalid-base" };
		}
		const indexById = new Map();
		for (let i = 0; i < store.records.length; i++) {
			indexById.set(stableStringify(store.records[i]?.key ?? null), i);
		}
		stores.set(store.name, {
			// Copia superficial + copia del array: el delta no debe mutar la
			// instantánea original, que se usa para calcular la diferencia.
			store: { ...store, records: store.records.slice() },
			indexById,
			removed: new Set(),
			added: new Map(),
		});
	}
	for (const record of delta.deletes) {
		const entry = stores.get(record?.store);
		if (!entry || !record || !("key" in record)) return { error: "unknown-store" };
		const id = stableStringify(record.key ?? null);
		const index = entry.indexById.get(id);
		if (index !== undefined) {
			entry.removed.add(index);
			entry.indexById.delete(id);
		}
		entry.added.delete(id);
	}
	for (const record of delta.puts) {
		const entry = stores.get(record?.store);
		if (!entry || !record || !("key" in record) || !("value" in record)) {
			return { error: "unknown-store" };
		}
		const id = stableStringify(record.key ?? null);
		const next = { key: record.key, value: record.value };
		const index = entry.indexById.get(id);
		if (index !== undefined) {
			entry.store.records[index] = next;
		} else {
			entry.added.set(id, next);
		}
	}
	const nextStores = [];
	for (const entry of stores.values()) {
		const records = entry.store.records
			.filter((_, index) => !entry.removed.has(index))
			.concat(Array.from(entry.added.values()));
		if (records.length) nextStores.push({ ...entry.store, records });
	}
	return {
		snapshot: {
			...snapshot,
			savedAt: new Date().toISOString(),
			stores: nextStores,
		},
	};
}

export function ensureSharedSnapshot(dir, options = {}) {
	const sharedFile = sharedSnapshotFile(dir);
	if (fs.existsSync(sharedFile)) {
		try {
			const existing = JSON.parse(fs.readFileSync(sharedFile, "utf8"));
			if (existing && existing.version === 1 && Array.isArray(existing.stores)) {
				return { migrated: false, file: sharedFile, snapshot: existing };
			}
		} catch {}
		// Si la copia compartida está corrupta, la apartamos y reconstruimos
		// desde los snapshots por cuenta (que se conservan intactos).
		try {
			fs.renameSync(sharedFile, sharedFile + ".corrupt-" + Date.now());
		} catch {}
	}
	const merged = mergeLegacySnapshots(dir, options);
	if (!merged) return { migrated: false, file: sharedFile, snapshot: null };
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	const tmp = sharedFile + ".tmp";
	const payload = JSON.stringify(merged.snapshot);
	fs.writeFileSync(tmp, payload, { mode: 0o600 });
	fs.renameSync(tmp, sharedFile);
	const version = snapshotVersion(merged.snapshot);
	const meta = {
		version,
		updatedAt: new Date().toISOString(),
		savedBy: "shared-migration",
		size: Buffer.byteLength(payload),
	};
	fs.writeFileSync(snapshotMetaFile(sharedFile), JSON.stringify(meta), { mode: 0o600 });
	return {
		migrated: true,
		file: sharedFile,
		snapshot: merged.snapshot,
		worlds: merged.worlds,
		sources: merged.sources,
		version,
	};
}
