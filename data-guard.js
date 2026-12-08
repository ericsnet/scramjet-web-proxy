import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "data");
const GUARD = path.join(DATA_DIR, ".webproxy-data");

const sharedDataRequired = () => process.env.WEBPROXY_REQUIRE_SHARED_DATA === "1";
const localDataAllowed = () => process.env.WEBPROXY_ALLOW_LOCAL_DATA === "1";

const NAS_HOST = process.env.WEBPROXY_NAS_HOST || "192.168.1.250";
const NAS_PORT = Number(process.env.WEBPROXY_NAS_PORT) || 2049;
const SHARED_MOUNT = process.env.WEBPROXY_SHARED_MOUNT || "/srv/webproxy-data";

// Sonda TCP rápida al NAS. Sirve para no hacer `stat` sobre un NFS muerto:
// con un montaje `hard` esa llamada puede bloquear la petición minutos.
let nasUp = null;
let nasProbeRunning = false;

function probeNas() {
	if (nasProbeRunning) return;
	nasProbeRunning = true;
	let settled = false;
	const socket = net.connect({ host: NAS_HOST, port: NAS_PORT });
	const finish = (up) => {
		if (settled) return;
		settled = true;
		nasUp = up;
		nasProbeRunning = false;
		socket.destroy();
	};
	socket.setTimeout(1000);
	socket.once("connect", () => finish(true));
	socket.once("timeout", () => finish(false));
	socket.once("error", () => finish(false));
}

if (sharedDataRequired() && !localDataAllowed()) {
	probeNas();
	const probeTimer = setInterval(probeNas, 3000);
	if (probeTimer.unref) probeTimer.unref();
}

function dataTarget() {
	try {
		return path.resolve(path.dirname(DATA_DIR), fs.readlinkSync(DATA_DIR));
	} catch {
		return DATA_DIR;
	}
}

function usesSharedMount() {
	const target = dataTarget();
	return target === SHARED_MOUNT || target.startsWith(`${SHARED_MOUNT}${path.sep}`);
}

function nasKnownDown() {
	return usesSharedMount() && nasUp === false;
}

let readyCache = { at: 0, value: null };

/**
 * Comprueba que los datos estén disponibles y se puedan escribir. Si el NAS
 * está caído o el montaje es de solo lectura, la app entra en mantenimiento.
 */
export function sharedDataReady() {
	if (!sharedDataRequired() || localDataAllowed()) return true;
	// Si el enlace apunta al NAS y la sonda TCP dice que no responde, no se
	// toca el sistema de archivos: se responde mantenimiento al instante.
	if (nasKnownDown()) return false;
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
	if (nasKnownDown()) {
		return `El NAS (${NAS_HOST}:${NAS_PORT}) no responde.`;
	}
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
		const info = fs.readFileSync("/proc/self/mountinfo", "utf8");
		return info
			.split("\n")
			.some((line) => line.split(" ")[4] === target);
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
	const mount = SHARED_MOUNT;
	const value = sharedDataReady() && !isMountPoint(mount);
	readOnlyCache = { at: now, value };
	if (value) readOnlyLatched = true;
	return value;
}

export function strictReadOnly() {
	return process.env.WEBPROXY_READ_ONLY_STRICT === "1";
}
