import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "data");
const guard = path.join(dataDir, ".webproxy-data");

const required = process.env.WEBPROXY_REQUIRE_SHARED_DATA === "1";
if (
	required &&
	process.env.WEBPROXY_ALLOW_LOCAL_DATA !== "1" &&
	!fs.existsSync(guard)
) {
	console.error(
		"Los datos no están en el almacenamiento compartido. " +
			"Monta /srv/webproxy-data antes de arrancar. " +
			"Para usar datos locales, define WEBPROXY_ALLOW_LOCAL_DATA=1.",
	);
	process.exit(1);
}
