import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const SECRET_FILE =
	process.env.WISP_TOKEN_SECRET_FILE || path.join(DATA_DIR, "wisp-secret");

function loadSecret() {
	try {
		const value = fs.readFileSync(SECRET_FILE, "utf8").trim();
		if (value.length >= 32) return value;
	} catch {}
	const secret = crypto.randomBytes(32).toString("base64url");
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
		fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
	} catch {}
	return secret;
}

const secret = loadSecret();

function sign(body) {
	return crypto.createHmac("sha256", secret).update(body).digest("base64url");
}

export function createWispToken({
	username,
	sessionId = "",
	maxStreams = 64,
	maxConnections = 6,
	bandwidthKbps = 0,
	ttlSeconds = 8 * 60 * 60,
} = {}) {
	const payload = {
		v: 1,
		u: String(username || ""),
		sid: String(sessionId || ""),
		exp: Math.floor(Date.now() / 1000) + Math.max(60, Number(ttlSeconds) || 28800),
		s: Math.max(1, Number(maxStreams) || 64),
		c: Math.max(1, Number(maxConnections) || 6),
		b: Math.max(0, Number(bandwidthKbps) || 0),
	};
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	return `${body}.${sign(body)}`;
}

export function verifyWispToken(token) {
	const value = String(token || "");
	const dot = value.lastIndexOf(".");
	if (dot <= 0) return null;
	const body = value.slice(0, dot);
	const signature = value.slice(dot + 1);
	const expected = sign(body);
	const a = Buffer.from(signature);
	const b = Buffer.from(expected);
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
	let payload;
	try {
		payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
	} catch {
		return null;
	}
	if (!payload || payload.v !== 1 || !payload.u) return null;
	if (Number(payload.exp) * 1000 < Date.now()) return null;
	return payload;
}
