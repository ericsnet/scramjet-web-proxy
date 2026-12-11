import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGE_FILE = path.join(__dirname, "public", "error-storage.html");

let pageCache = "";

const FALLBACK_PAGE = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Inici - Classroom</title><link rel="icon" type="image/png" href="/favicon.png">
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:#161513;color:#efe9de;font-family:system-ui,sans-serif}.card{max-width:560px;padding:32px;border:1px solid rgba(239,233,222,.09);border-radius:16px;background:#1c1a18}h1{margin:0 0 12px;font-size:28px}p{margin:0;color:#aaa398;line-height:1.6}</style>
</head><body><main class="card"><h1>Almacenamiento no disponible</h1><p>El servicio está en modo mantenimiento y no puede acceder a los datos. Se reactivará automáticamente cuando el almacenamiento vuelva.</p></main></body></html>`;

function page() {
	if (!pageCache) {
		try {
			pageCache = fs.readFileSync(PAGE_FILE, "utf8");
		} catch {
			pageCache = FALLBACK_PAGE;
		}
	}
	return pageCache;
}

export function sendMaintenancePage(req, res) {
	if (res.headersSent) return;
	const body = page();
	res.statusCode = 503;
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
	res.setHeader("Retry-After", "15");
	res.setHeader("X-Webproxy-Mode", "maintenance");
	res.end(req.method === "HEAD" ? undefined : body);
}

/**
 * Servidor mínimo mientras no hay almacenamiento. No importa la aplicación
 * ni toca `data/`: solo sirve esta pantalla y responde a /healthz para que
 * Apache/HAProxy no sustituyan la página por su 503 genérico.
 *
 * Devuelve una promesa que se resuelve cuando el almacenamiento vuelve.
 */
export function startMaintenanceServer({ host, port, isReady, reason = "" }) {
	return new Promise((resolve, reject) => {
		let closing = false;
		const server = http.createServer((req, res) => {
			const url = String(req.url || "/").split("?")[0];
			if (url === "/healthz") {
				res.writeHead(200, {
					"Content-Type": "text/plain; charset=utf-8",
					"Cache-Control": "no-store",
					"X-Webproxy-Mode": "maintenance",
				});
				res.end(req.method === "HEAD" ? undefined : "maintenance");
				return;
			}
			if (url === "/favicon.ico" || url === "/favicon.png" || url === "/favicon.svg") {
				res.writeHead(204, { "Cache-Control": "no-store" });
				res.end();
				return;
			}
			sendMaintenancePage(req, res);
		});

		server.on("error", (err) => {
			console.error(`[mantenimiento] No se pudo escuchar en ${host}:${port}:`, err.message);
			reject(err);
		});

		server.listen(port, host, () => {
			console.warn(
				`[mantenimiento] La app está en modo mantenimiento en http://${host}:${port}` +
					(reason ? ` (${reason})` : ""),
			);
			console.warn(
				"[mantenimiento] No se tocará el almacenamiento hasta que vuelva a estar disponible.",
			);
		});

		const timer = setInterval(() => {
			if (closing || !isReady()) return;
			closing = true;
			clearInterval(timer);
			console.log("[mantenimiento] Almacenamiento disponible; arrancando la aplicación.");
			server.close(() => resolve());
			// Por si alguna conexión keep-alive retrasa el cierre.
			setTimeout(resolve, 3000).unref();
		}, 4000);
		timer.unref();
	});
}
