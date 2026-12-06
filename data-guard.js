import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "data");
const GUARD = path.join(DATA_DIR, ".webproxy-data");

const sharedDataRequired = () => process.env.WEBPROXY_REQUIRE_SHARED_DATA === "1";
const localDataAllowed = () => process.env.WEBPROXY_ALLOW_LOCAL_DATA === "1";

let readyCache = { at: 0, value: null };

/**
 * Comprueba que los datos estén disponibles y se puedan escribir. Si el NAS
 * está caído o el montaje es de solo lectura, la app entra en mantenimiento.
 */
export function sharedDataReady() {
	if (!sharedDataRequired() || localDataAllowed()) return true;
	const now = Date.now();
	if (readyCache.value !== null && now - readyCache.at < 1000) {
		return readyCache.value;
	}
	let ready = false;
	try {
		ready =
			fs.statSync(DATA_DIR).isDirectory() &&
			fs.existsSync(GUARD) &&
			(fs.accessSync(DATA_DIR, fs.constants.R_OK | fs.constants.W_OK), true);
	} catch {
		ready = false;
	}
	readyCache = { at: now, value: ready };
	return ready;
}

export function sharedDataReason() {
	if (!sharedDataRequired() || localDataAllowed()) return "";
	try {
		if (!fs.statSync(DATA_DIR).isDirectory()) {
			return "El directorio de datos no existe.";
		}
		if (!fs.existsSync(GUARD)) {
			return "El almacenamiento compartido no está montado.";
		}
		fs.accessSync(DATA_DIR, fs.constants.R_OK | fs.constants.W_OK);
	} catch (err) {
		return err?.code === "EACCES" || err?.code === "EPERM"
			? "El almacenamiento está en solo lectura."
			: "El almacenamiento compartido no responde.";
	}
	return "";
}

function isMountPoint(target) {
	try {
		const real = fs.realpathSync(target);
		const info = fs.readFileSync("/proc/self/mountinfo", "utf8");
		return info
			.split("\n")
			.some((line) => line.split(" ")[4] === real);
	} catch {
		return false;
	}
}

let readOnlyCache = { at: 0, value: null };
let readOnlyLatched = false;

/**
 * Modo solo lectura: los datos locales existen (copia de emergencia) pero el
 * almacenamiento compartido no está montado. Se puede navegar y leer, pero
 * cualquier acción que guarde cambios se rechaza.
 *
 * Una vez activado se mantiene hasta reiniciar el proceso: si el NFS se monta
 * con la app ya en marcha, no debe empezar a escribir estado antiguo encima.
 */
export function sharedDataReadOnly() {
	if (process.env.WEBPROXY_READ_ONLY === "1") return true;
	if (!sharedDataRequired() || localDataAllowed()) return false;
	if (readOnlyLatched) return true;
	const now = Date.now();
	if (readOnlyCache.value !== null && now - readOnlyCache.at < 2000) {
		return readOnlyCache.value;
	}
	const mount = process.env.WEBPROXY_SHARED_MOUNT || "/srv/webproxy-data";
	const value = sharedDataReady() && !isMountPoint(mount);
	readOnlyCache = { at: now, value };
	if (value) readOnlyLatched = true;
	return value;
}

export function strictReadOnly() {
	return process.env.WEBPROXY_READ_ONLY_STRICT === "1";
}
