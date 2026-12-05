import { canCreateInvites } from "./roles.js";

export const SHORTCUTS = Object.freeze({
	"nav.chat": { label: "Chat", href: "/chat", icon: "chat" },
	"nav.agenda": { label: "Agenda", href: "/agenda", icon: "calendar" },
	"nav.games": { label: "Juegos", href: "/games", icon: "gamepad" },
	"nav.bookmarks": { label: "Favoritos", href: "/bookmarks", icon: "star" },
	"nav.history": { label: "Historial", href: "/history", icon: "clock" },
	"nav.vault": { label: "Bóveda", href: "/vault", icon: "lock" },
	"nav.account": { label: "Mi cuenta", href: "/account", icon: "user" },
	"nav.invites": { label: "Invitaciones", href: "/invites", icon: "mail", invites: true },
});

export const DEFAULT_SHORTCUTS = Object.freeze([
	"nav.chat",
	"nav.agenda",
	"nav.bookmarks",
	"nav.history",
]);

export const MAX_SHORTCUTS = 4;

export function availableShortcuts(user) {
	return Object.entries(SHORTCUTS)
		.filter(([, item]) => !item.invites || canCreateInvites(user))
		.map(([key, item]) => ({ key, label: item.label, href: item.href, icon: item.icon }));
}

export function normalizeShortcuts(input) {
	const list = Array.isArray(input) ? input : input ? [input] : [];
	const out = [];
	for (const value of list) {
		const key = String(value || "");
		if (!SHORTCUTS[key] || out.includes(key)) continue;
		out.push(key);
		if (out.length >= MAX_SHORTCUTS) break;
	}
	return out;
}

export function resolveShortcuts({ user, pins = [], affinity = [] } = {}) {
	const available = availableShortcuts(user);
	const byKey = new Map(available.map((item) => [item.key, item]));
	const ordered = [];
	const seen = new Set();
	const candidates = [
		...normalizeShortcuts(pins),
		...affinity.map((item) => item.key),
		...DEFAULT_SHORTCUTS,
	];
	for (const key of candidates) {
		if (seen.has(key) || !byKey.has(key)) continue;
		seen.add(key);
		ordered.push(byKey.get(key));
		if (ordered.length >= MAX_SHORTCUTS) break;
	}
	return ordered;
}
