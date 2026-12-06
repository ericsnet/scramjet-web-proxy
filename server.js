import { sharedDataReady, sharedDataReason } from "./data-guard.js";
import { startMaintenanceServer } from "./maintenance.js";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT) || 3030;

// Mientras no haya almacenamiento no se importa `app.js`: así ningún módulo
// de la aplicación lee ni escribe en `data/`. Solo se sirve la pantalla de
// mantenimiento. Cuando el almacenamiento vuelve, se arranca la app normal.
if (sharedDataReady()) {
	await import("./app.js");
} else {
	const reason = sharedDataReason();
	console.warn(`[arranque] Datos no disponibles: ${reason}`);
	await startMaintenanceServer({
		host: HOST,
		port: PORT,
		isReady: sharedDataReady,
		reason,
	});
	await import("./app.js");
}
