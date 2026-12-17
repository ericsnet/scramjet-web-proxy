import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD_FILE = path.join(__dirname, ".rcon");

function password() {
	if (process.env.WEBPROXY_RCON_PASSWORD) return process.env.WEBPROXY_RCON_PASSWORD;
	try {
		return fs.readFileSync(PASSWORD_FILE, "utf8").trim();
	} catch {
		return "";
	}
}

function packet(id, type, body) {
	const payload = Buffer.from(String(body || ""), "utf8");
	const data = Buffer.alloc(4 + 4 + 4 + payload.length + 2);
	data.writeInt32LE(payload.length + 10, 0);
	data.writeInt32LE(id, 4);
	data.writeInt32LE(type, 8);
	payload.copy(data, 12);
	data.writeInt16LE(0, 12 + payload.length);
	return data;
}

function readPacket(socket) {
	return new Promise((resolve, reject) => {
		let buffer = Buffer.alloc(0);
		const onData = (chunk) => {
			buffer = Buffer.concat([buffer, chunk]);
			if (buffer.length < 4) return;
			const size = buffer.readInt32LE(0);
			if (buffer.length < size + 4) return;
			const body = buffer.subarray(12, 4 + size - 2).toString("utf8");
			socket.off("data", onData);
			socket.off("error", onError);
			resolve({ id: buffer.readInt32LE(4), type: buffer.readInt32LE(8), body });
		};
		const onError = (err) => {
			socket.off("data", onData);
			socket.off("error", onError);
			reject(err);
		};
		socket.on("data", onData);
		socket.on("error", onError);
	});
}

export async function rconCommand(command, options = {}) {
	const secret = password();
	if (!secret) return { ok: false, error: "no-password" };
	const host = options.host || process.env.WEBPROXY_RCON_HOST || "192.168.1.250";
	const port = Number(options.port || process.env.WEBPROXY_RCON_PORT || 25575);
	const timeout = Number(options.timeout || 2500);
	return new Promise((resolve) => {
		const socket = net.createConnection({ host, port });
		let settled = false;
		const finish = (result) => {
			if (settled) return;
			settled = true;
			try { socket.destroy(); } catch {}
			resolve(result);
		};
		const timer = setTimeout(() => finish({ ok: false, error: "timeout" }), timeout);
		timer.unref?.();
		socket.once("error", (err) => {
			clearTimeout(timer);
			finish({ ok: false, error: err.code || "socket" });
		});
		socket.once("connect", async () => {
			try {
				socket.write(packet(1, 3, secret));
				const login = await readPacket(socket);
				if (login.id === -1) {
					clearTimeout(timer);
					return finish({ ok: false, error: "auth" });
				}
				socket.write(packet(2, 2, command));
				const response = await readPacket(socket);
				clearTimeout(timer);
				finish({ ok: true, body: response.body });
			} catch (err) {
				clearTimeout(timer);
				finish({ ok: false, error: err.code || "protocol" });
			}
		});
	});
}

function jsonText(value) {
	return JSON.stringify({ text: String(value || "") });
}

export async function rconBroadcast(message) {
	return rconCommand(`tellraw @a ${jsonText(message)}`);
}

export async function rconTitle(player, title, subtitle = "") {
	const name = String(player || "").replace(/[^A-Za-z0-9_]/g, "");
	if (!name) return { ok: false, error: "player" };
	const first = await rconCommand(`title ${name} title ${jsonText(title)}`);
	if (subtitle) await rconCommand(`title ${name} subtitle ${jsonText(subtitle)}`);
	await rconCommand(`title ${name} times 10 50 10`);
	return first;
}

export async function rconPrivate(player, message) {
	const name = String(player || "").replace(/[^A-Za-z0-9_]/g, "");
	if (!name) return { ok: false, error: "player" };
	return rconCommand(`tellraw ${name} ${jsonText(message)}`);
}
