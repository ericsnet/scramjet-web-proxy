import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { countOpenAlerts } from "./security.js";
import { adblockStats } from "./adblock.js";
import { getSettings } from "./settings.js";
import { AGENDA_STATUS, AGENDA_TYPES, PERSONAL_AGENDA_TYPES, addDays, agendaMonthBounds, agendaTypeLabel, todayKey } from "./agenda.js";
import {
	canApproveInviteRequests,
	canAssignRole,
	canCreateDirectInvites,
	canCreateInvites,
	canManageRole,
	canRequestInvites,
	isAdminRole,
	isReportsRole,
	isStaffRole,
} from "./roles.js";
import { countPendingInviteRequests } from "./invites.js";
import { sharedDataReadOnly } from "./data-guard.js";
import {
	CONCURSO_KIT_FIXED,
	CONCURSO_KITS,
	concursoChampionFor,
	concursoIsPublic,
} from "./concurso.js";
import { getGame } from "./games.js";
import { hasFeature } from "./features.js";
import { hasCapability, PERMISSION_ROLES, PERMISSION_ROLE_LABELS, CAPABILITY_GROUPS } from "./permissions.js";
import { USER_REVIEW_LABELS } from "./user-review.js";

export function esc(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function creatorNamesFromList(explicit) {
	const names = new Set();
	const items =
		explicit instanceof Set || Array.isArray(explicit)
			? [...explicit]
			: explicit
				? [explicit]
				: [];
	for (const item of items) {
		const name = typeof item === "string" ? item : item?.username;
		if (name) names.add(String(name).toLowerCase());
	}
	return names;
}

function hiddenCreatorNames(user, explicit) {
	if (user?.role === "creator") return new Set();
	return creatorNamesFromList(explicit);
}


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSET_DIR = path.join(__dirname, "public");
const assetCache = new Map();

function asset(file) {
	const clean = String(file || "").replace(/^\/+/, "");
	let version = assetCache.get(clean);
	if (!version) {
		try {
			version = Math.floor(fs.statSync(path.join(ASSET_DIR, clean)).mtimeMs).toString(36);
		} catch {
			version = "1";
		}
		assetCache.set(clean, version);
	}
	return `/${clean}?v=${version}`;
}

const THEME_HEAD = `<script>
(() => {
	try {
		const saved = document.cookie.match(/(?:^|; )pw_theme=(dark|light)/);
		const value = saved ? saved[1] : localStorage.getItem("pw-theme");
		if (value === "light" || value === "dark") document.documentElement.dataset.theme = value;
		if (localStorage.getItem("pw-sidebar-collapsed") === "1") {
			document.documentElement.classList.add("sidebar-collapsed");
		}
	} catch {}
})();
</script>
<style id="pw-critical-theme">
html{background:#161513;color-scheme:dark}
html[data-theme="light"]{background:#f7f4ee;color-scheme:light}
html,body{margin:0;background:#161513;color:#efe9de}
html[data-theme="light"],html[data-theme="light"] body{background:#f7f4ee;color:#1f1b16}
</style>
<script src="/theme.js" defer></script>`;

const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <rect width="64" height="64" rx="16" fill="#12110f"/>
  <path d="M14 19c7-3 13-2 18 2v26c-5-4-11-5-18-2z" fill="#8fb6f0"/>
  <path d="M50 19c-7-3-13-2-18 2v26c5-4 11-5 18-2z" fill="#a8c7f5"/>
  <path d="M32 21v26" stroke="#12110f" stroke-width="3"/>
  <path d="M18 25c4-1 8-1 11 1" stroke="#12110f" stroke-width="2" stroke-linecap="round" opacity=".55"/>
  <path d="M46 25c-4-1-8-1-11 1" stroke="#12110f" stroke-width="2" stroke-linecap="round" opacity=".55"/>
</svg>`;

const ICON = {
	chat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.9 8.9 0 0 1-3.6-.8L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5Z"/></svg>`,
	pin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z"/><path d="M12 14v7"/></svg>`,
	smile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9h.01M15 9h.01"/></svg>`,
	reply: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17 4 12l5-5"/><path d="M4 12h9a7 7 0 0 1 7 7"/></svg>`,
	edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
	trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m6 6 1 14h10l1-14"/></svg>`,
	poll: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>`,
	users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
	user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`,
	plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
};

const ERROR_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 21h20Z"/><path d="M12 9v5M12 18h.01"/></svg>`;
const ERROR_ICONS = {
	401: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
	403: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v6c0 4.6 3.2 7.6 7.5 9 4.3-1.4 7.5-4.4 7.5-9V6Z"/></svg>`,
	404: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4Z"/></svg>`,
	408: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
	413: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4Z"/><path d="M4 14h4l2 2h4l2-2h4"/></svg>`,
	418: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><path d="M4 9h13v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z"/><path d="M17 10h2a2 2 0 0 1 0 4h-2"/><path d="M7 3v2M11 3v2"/></svg>`,
	421: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
	429: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
	451: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M5 7h14M7 7l-3 6h6ZM17 7l-3 6h6Z"/></svg>`,
	500: ERROR_ICON,
	501: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6 4 4-8 8H6v-4Z"/><path d="m12 8 4 4"/></svg>`,
	502: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0Z"/><path d="M12 17v4"/></svg>`,
	503: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7h.01M7 16h.01"/></svg>`,
	504: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 16 0"/><path d="M7 12a5 5 0 0 1 10 0"/><path d="M10 12a2 2 0 0 1 4 0"/><path d="M12 12v6"/></svg>`,
};
function errorFamily(code) {
	if (code === 401) return "Autenticación";
	if (code === 403) return "Permisos";
	if (code === 404) return "Página";
	if (code === 408 || code === 429 || code === 504) return "Tiempo";
	if (code >= 500) return "Servidor";
	return "Solicitud";
}

const NAV_ICON = {
	basket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h18l-2 9H5Z"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M9 14v2M12 14v2M15 14v2"/></svg>`,
	home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></svg>`,
	chat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.9 8.9 0 0 1-3.6-.8L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5Z"/></svg>`,
	star: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8L6.6 19.6l1-6L3.3 9.4l6-.9Z"/></svg>`,
	clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
	lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
	user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`,
	mail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>`,
	grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
	users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
	monitor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`,
	shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v6c0 4.6 3.2 7.6 7.5 9 4.3-1.4 7.5-4.4 7.5-9V6Z"/></svg>`,
	activity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2-7 4 14 2-7h6"/></svg>`,
	eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>`,
	list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
	file: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v5h5"/></svg>`,
	inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4Z"/><path d="M4 14h4l2 2h4l2-2h4"/></svg>`,
	flag: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4h12l-2 5 2 5H5"/></svg>`,
	chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-5M13 16V7M18 16v-8"/></svg>`,
	settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg>`,
	cpu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>`,
	terminal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 7 5 5-5 5"/><path d="M12 19h8"/></svg>`,
	layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>`,
	calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>`,
	gamepad: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8h10a5 5 0 0 1 4.6 6.9l-.8 2.2a2.4 2.4 0 0 1-4.1.8L15 16H9l-1.7 1.9a2.4 2.4 0 0 1-4.1-.8l-.8-2.2A5 5 0 0 1 7 8Z"/><path d="M8 11v3M6.5 12.5h3"/><path d="M16 11h.01M18 13h.01"/></svg>`,
	music: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
	trophy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3"/><path d="M12 13v4M9 21h6M10 17h4"/></svg>`,
	megaphone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-6v14L3 13Z"/><path d="M11.5 16.8a3 3 0 0 1-5.7-1.6"/></svg>`,
	pen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
	check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>`,
	tokens: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v3M20 12v2"/></svg>`,
	appeals: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 4 6 6M9 9l6 6M5 19h6M7 17l10-10M4 9l4-4M16 21l4-4"/></svg>`,
	requests: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4"/></svg>`,
	stats: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
	usage: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v9l6 4"/><circle cx="12" cy="12" r="9"/></svg>`,
	minecraft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>`,
	system: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/></svg>`,
	logs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l3 3v15H6Z"/><path d="M9 9h6M9 13h6M9 17h4"/></svg>`,
	pentest: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6V4a4 4 0 0 1 8 0v2M6 9h12v5a6 6 0 0 1-12 0Z"/><path d="M12 9v6M8 12h8M4 11h2M18 11h2M5 18l2-2M19 18l-2-2"/></svg>`,
	qa: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6Z"/><path d="m9 12 2 2 4-4"/></svg>`,
	design: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 0 1 0 18h-1a2 2 0 0 1-1.5-3.3c.8-1 .2-2.7-1.2-2.7H6a2 2 0 0 1-2-2 9 9 0 0 1 8-10Z"/><circle cx="8" cy="10" r="1"/><circle cx="11" cy="7" r="1"/><circle cx="15" cy="8" r="1"/></svg>`,
	adminAgenda: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v15H4Z"/><path d="M8 3v4M16 3v4M4 10h16M8 14h3M8 17h5"/></svg>`,
	schedules: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18M12 14v3l2 1"/></svg>`,
	terbium: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M7 9h4M7 12h7"/></svg>`,
	proxyhd: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z"/><path d="m4 9 2.2-4.5L20 7.2 19 9"/><path d="m8.6 5.2.8 3.8M12.7 6l.8 3M16.8 6.8l.7 2.2"/><path d="M10.2 12.2v4.2l3.8-2.1Z" fill="currentColor" stroke="none"/></svg>`,
	myReports: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18H6Z"/><path d="M9 8h6M9 12h6M9 16h3"/><path d="m15 17 1.5 1.5L20 15"/></svg>`,
};


function avatarColor(name) {
	let hash = 0;
	for (const char of String(name || "?")) hash = (hash * 31 + char.charCodeAt(0)) % 360;
	return `hsl(${hash} 42% 32%)`;
}

function userAvatar(name, icon, className = "user-avatar", role = "user") {
	const initial = esc(String(name || "?").slice(0, 1).toUpperCase());
	const requested = Array.isArray(role)
		? role.find((value) => value && value !== "user") || "user"
		: role;
	const roleKey = ["user", "designer", "pentester", "qa", "moderator", "admin", "creator"].includes(
		String(requested || ""),
	)
		? String(requested)
		: "user";
	const image = icon?.url
		? `<img src="${esc(icon.url)}" alt="" loading="lazy">`
		: initial;
	return `<span class="${esc(className)}" data-role="${roleKey}" style="background:var(--role-${roleKey})">${image}</span>`;
}

function botAvatar(className = "chat-msg-avatar chat-bot-avatar") {
	return `<span class="${esc(className)}" data-role="bot" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/><path d="M2 13h2M20 13h2"/></svg></span>`;
}

function profileLink(name, className = "profile-link", label = name) {
	return `<a class="${esc(className)}" href="/u/${encodeURIComponent(name)}" onclick="event.stopPropagation()">${esc(label)}</a>`;
}

function groupAvatar(name, className = "group-avatar") {
	const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
	const initial = esc(
		(
			parts.length > 1
				? parts.slice(0, 2).map((part) => part[0]).join("")
				: String(name || "?").slice(0, 2)
		).toUpperCase(),
	);
	return `<span class="${esc(className)}" style="background:${avatarColor(name)}">${initial}</span>`;
}

function shell(title, body, { topbar = "", chatFab = true, wide = false, full = false, head = "", user = null } = {}) {
	// Los avisos de ?ok= / ?error= se muestran en la isla y se ocultan del HTML.
	body = body.replace(
		/class="msg (ok|error)"/g,
		(_match, tone) =>
			`class="msg ${tone}" data-island-flash="${tone}"${tone === "error" ? ' role="alert"' : ""}`,
	);
	const bodyClass = `app-body${topbar ? "" : " auth-shell"}${full ? " layout-chat chat-body" : ""}`;
	const usageOn = !!topbar && !!user && getSettings().usageAnalytics !== false && !user.usageOptOut;
	const readOnly = sharedDataReadOnly();
	const adsSettings = getSettings();
	const adsIsPro =
		user &&
		(String(user.plan || "free") === "pro" ||
			["admin", "creator"].includes(String(user.role || "")));
	const adsClient = String(adsSettings.adsenseClient || "").trim();
	const adsSlot = String(adsSettings.adsenseSlot || "").trim();
	const adsenseOn = adsSettings.adsEnabled !== false && !!user && !adsIsPro && !!adsClient && !!adsSlot;
	return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#161513">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Inici">
<title>Inici - Classroom</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" href="/favicon.png?v=20261130b">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=20261130">
${THEME_HEAD}
<script>
(() => {
	if (!location.pathname.startsWith("/admin")) return;
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	document.documentElement.classList.add("admin-motion-ready");
	setTimeout(() => {
		if (!window.__adminMotion) document.documentElement.classList.remove("admin-motion-ready");
	}, 2500);
})();
</script>
<link rel="preload" href="/fonts/ibm-plex-sans-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset("css/tokens.css")}">
<link rel="stylesheet" href="${asset("css/base.css")}">
<link rel="stylesheet" href="${asset("css/form-errors.css")}">
<link rel="stylesheet" href="${asset("css/app.css")}">
<link rel="stylesheet" href="${asset("css/busy.css")}">
<link rel="stylesheet" href="${asset("island/styles.css")}">
<link rel="stylesheet" href="${asset("css/island.css")}">
<link rel="stylesheet" href="${asset("css/localify-page.css")}">
${topbar ? `<link rel="stylesheet" href="${asset("css/screen-share.css")}">` : ""}
<script src="/busy.js"></script>
<script type="module" src="${asset("island/boot.js")}"></script>
<script>
(() => { const title = "Inici - Classroom", icon = "/favicon.png?v=20261130b"; const keep = () => { if (document.title !== title) document.title = title; const links = [...document.querySelectorAll('link[rel~="icon"]')]; let primary = links.shift(); if (!primary) { primary = document.createElement("link"); primary.rel = "icon"; document.head.appendChild(primary); } primary.type = "image/png"; if (primary.getAttribute("href") !== icon) primary.href = icon; links.forEach((link) => link.remove()); }; keep(); setInterval(keep, 2000); })();
</script>
<script src="${asset("island/now-playing.js")}" defer></script>
${topbar ? `<script src="${asset("island/localify-global.js")}" defer></script>` : ""}
${topbar ? `<link rel="stylesheet" href="${asset("css/announcements.css")}"><script src="${asset("announcements.js")}" defer></script>` : ""}
${head}
<script src="/page-i18n.js" defer></script>
${topbar ? `<script src="${asset("session-guard.js")}" defer></script><script src="${asset("screen-share.js")}" defer></script>` : ""}
<script src="/global-search.js?v=3" defer></script>
<script src="${asset("custom-select.js")}" defer></script>
<script type="module" src="${asset("form-errors.js")}"></script>
${usageOn ? `<script src="${asset("usage.js")}" defer></script>` : ""}
${topbar && !full ? '<script src="/vendor/gsap.min.js" defer></script><script src="/admin-motion.js" defer></script>' : ""}
${adsenseOn ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsClient)}" crossorigin="anonymous"></script>` : ""}
</head>
<body class="${bodyClass}" data-usage-enabled="${usageOn ? "1" : "0"}">
${readOnly ? '<div class="readonly-banner" role="status"><strong>Modo solo lectura</strong><span>El almacenamiento compartido no está disponible. Puedes consultar la web, pero no se guardarán mensajes, favoritos ni cambios.</span></div>' : ""}
${adsenseOn ? `<div class="ad-banner" style="max-width:728px;margin:12px auto;text-align:center"><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(adsClient)}" data-ad-slot="${esc(adsSlot)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>` : ""}
<div id="page-progress" class="page-progress" hidden><i></i></div>
${topbar ? '<div class="app-glisse-surface" data-glisse-backdrop>' : ""}
${topbar}
${full
  ? `<main class="wrap full" data-glisse-backdrop>${body}</main>`
  : `<div class="app-frame">
${topbar ? appSidebar(user) : ""}
<div class="app-content">
<main class="wrap${wide ? " wide" : ""}" data-zone="content" data-glisse-backdrop>${body}</main>
<footer class="app-footer" data-zone="footer">Proxy Web</footer>
</div>
</div>`}
${topbar ? "</div>" : ""}
${topbar ? '<button type="button" class="nav-backdrop" id="nav-backdrop" aria-label="Cerrar menú" tabindex="-1"></button>' : ""}
${topbar ? '<form method="post" action="/api/panic" class="panic-button-form" data-zone="panic"><button class="panic-button" type="submit" title="Redirigir este dispositivo a Classroom durante 5 minutos" aria-label="Pánico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 21h20Z"/><path d="M12 9v5M12 18h.01"/></svg><span>Pánico</span></button></form>' : ""}
${topbar && chatFab && getSettings().chatEnabled !== false ? `<a class="chat-fab" href="/chat" data-zone="fab" aria-label="Abrir chat" title="Abrir chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.9 8.9 0 0 1-3.6-.8L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5Z"/></svg></a><script src="${asset("chat-notify.js")}" defer></script>` : ""}
<script>
(() => {
  const toggle = document.getElementById("nav-toggle");
  const backdrop = document.getElementById("nav-backdrop");
  const setNav = (open) => {
    document.body.classList.toggle("nav-open", open);
    if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
  };
  toggle?.addEventListener("click", () => {
    if (document.body.classList.contains("layout-chat")) {
      document.getElementById("chat-sidebar-open")?.click();
      return;
    }
    setNav(!document.body.classList.contains("nav-open"));
  });
  backdrop?.addEventListener("click", () => setNav(false));
  document.getElementById("app-sidebar-close")?.addEventListener("click", () => setNav(false));

  const sidebarToggle = document.getElementById("sidebar-toggle");
  const applySidebar = (collapsed) => {
    document.documentElement.classList.toggle("sidebar-collapsed", collapsed);
    if (sidebarToggle) {
      sidebarToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      sidebarToggle.setAttribute("aria-label", collapsed ? "Expandir menú lateral" : "Contraer menú lateral");
      sidebarToggle.title = collapsed ? "Expandir menú lateral" : "Contraer menú lateral";
    }
    try { localStorage.setItem("pw-sidebar-collapsed", collapsed ? "1" : "0"); } catch {}
  };
  applySidebar(document.documentElement.classList.contains("sidebar-collapsed"));
  sidebarToggle?.addEventListener("click", () => {
    applySidebar(!document.documentElement.classList.contains("sidebar-collapsed"));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setNav(false);
  });

  const path = location.pathname;
  document.querySelectorAll(".app-nav a").forEach((link) => {
    const target = new URL(link.href, location.href).pathname;
    if (target === path) link.classList.add("active");
    else link.classList.remove("active");
  });
})();
</script>
</body>
</html>`;
}

function navFeature(href) {
	const clean = String(href || "/").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
	if (clean === "/") return "nav.home";
	return `nav.${clean.replace(/^\//, "").replace(/\//g, ".")}`;
}

function navLink(href, label, icon = "•") {
	return `<a href="${href}" data-nav="${href}" data-usage="${esc(navFeature(href))}" title="${esc(label)}"><span class="app-nav-icon" aria-hidden="true">${icon}</span><span>${esc(label)}</span></a>`;
}

function appSidebar(user) {
	if (!user) return "";
	const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role];
	const isAdmin = roles.some((role) => ["admin", "creator"].includes(role));
	const isStaff = roles.some((role) => ["admin", "creator", "moderator"].includes(role));
	const isCreator = roles.includes("creator");
	const alertCount = isAdmin ? countOpenAlerts() : 0;
	const features = getSettings();
	const principal = [navLink("/", "Inicio", NAV_ICON.home)];
	if (features.chatEnabled !== false && hasCapability(user, "chat.access")) principal.push(navLink("/chat", "Chat", NAV_ICON.chat));
	if (features.featureAgenda !== false) principal.push(navLink("/agenda", "Agenda", NAV_ICON.calendar));
	if (features.featureGames !== false) principal.push(navLink("/games", "Juegos", NAV_ICON.gamepad));
	if (concursoIsPublic(user)) principal.push(navLink("/concurso", "Torneo Pvp", NAV_ICON.trophy));
	principal.push(navLink("/localify/", "Música", NAV_ICON.music));
	if (getSettings().shopEnabled !== false && hasCapability(user, "shop.buy")) principal.push(navLink("/shop", "Tienda", NAV_ICON.basket));
	if (hasFeature(user.username, "terbium") || isAdmin) principal.push(navLink("/terbium", "Terbium", NAV_ICON.terbium));
	principal.push(navLink("/peliculas", "ProxyHD", NAV_ICON.proxyhd));
	if (features.featureBookmarks !== false) principal.push(navLink("/bookmarks", "Favoritos", NAV_ICON.star));
	if (features.featureHistory !== false) principal.push(navLink("/history", "Historial", NAV_ICON.clock));
	if (features.featureVault !== false) principal.push(navLink("/vault", "Bóveda", NAV_ICON.lock));
	principal.push(navLink("/account", "Mi cuenta", NAV_ICON.user));
	if (canCreateInvites(user) && features.featureInvites !== false) {
		const pendingInvites = canApproveInviteRequests(user) ? countPendingInviteRequests() : 0;
		principal.push(
			navLink(
				"/invites",
				pendingInvites ? `Invitaciones (${pendingInvites})` : "Invitaciones",
				NAV_ICON.mail,
			),
		);
	}
	const admin = [];
	if (hasCapability(user, "admin.overview")) admin.push(navLink("/admin/overview", "Resumen", NAV_ICON.grid));
	if (hasCapability(user, "admin.users.view")) admin.push(navLink("/admin", "Usuarios", NAV_ICON.users));
	if (hasCapability(user, "admin.sessions.view")) admin.push(navLink("/admin/sessions", "Sesiones", NAV_ICON.monitor));
	if (hasCapability(user, "admin.security.view")) admin.push(navLink("/admin/security", `Seguridad${alertCount ? ` (${alertCount})` : ""}`, NAV_ICON.shield));
	if (hasCapability(user, "admin.tokens.view")) admin.push(navLink("/admin/tokens", "Tokens", NAV_ICON.tokens));
	if (hasCapability(user, "admin.traffic.view")) admin.push(navLink("/admin/traffic", "Tráfico", NAV_ICON.activity));
	if (hasCapability(user, "admin.monitor.view")) admin.push(navLink("/admin/monitor", "Vigilancia", NAV_ICON.eye));
	if (hasCapability(user, "admin.minecraft.view")) admin.push(navLink("/admin/minecraft", "Minecraft", NAV_ICON.minecraft));
	if (hasCapability(user, "admin.announcements.view")) admin.push(navLink("/admin/announcements", "Anuncios", NAV_ICON.megaphone));
	if (hasCapability(user, "admin.appeals.view")) admin.push(navLink("/admin/appeals", "Apelaciones", NAV_ICON.appeals));
	if (hasCapability(user, "admin.activity.view")) admin.push(navLink("/admin/activity", "Actividad", NAV_ICON.list));
	if (hasCapability(user, "admin.agenda.view")) admin.push(navLink("/admin/agenda", "Agenda", NAV_ICON.adminAgenda));
	if (hasCapability(user, "admin.audit.view")) admin.push(navLink("/admin/audit", "Auditoría", NAV_ICON.file));
	if (hasCapability(user, "admin.requests.view")) admin.push(navLink("/admin/requests", "Solicitudes", NAV_ICON.requests));
	if (hasCapability(user, "admin.reports.view")) admin.push(navLink("/admin/reports", "Informes", NAV_ICON.flag));
	if (hasCapability(user, "admin.stats")) admin.push(navLink("/admin/stats", "Estadísticas", NAV_ICON.stats));
	if (hasCapability(user, "admin.usage")) admin.push(navLink("/admin/usage", "Uso", NAV_ICON.usage));
	if (hasCapability(user, "admin.shop.view")) admin.push(navLink("/admin/shop", "Tienda", NAV_ICON.basket));
	if (hasCapability(user, "admin.features.view")) admin.push(navLink("/admin/shop", "Funciones", NAV_ICON.tokens));

	const system = [];
	if (hasCapability(user, "admin.system.view")) system.push(navLink("/admin/system", "Sistema", NAV_ICON.system));
	if (hasCapability(user, "admin.settings.view")) system.push(navLink("/admin/settings", "Ajustes", NAV_ICON.settings));
	if (hasCapability(user, "admin.logs.view")) system.push(navLink("/admin/logs", "Logs", NAV_ICON.logs));
	if (hasCapability(user, "admin.templates.view")) system.push(navLink("/admin/templates", "Plantillas", NAV_ICON.layers));
	if (hasCapability(user, "admin.schedules.view")) system.push(navLink("/admin/schedules", "Programaciones", NAV_ICON.schedules));
	if (hasCapability(user, "admin.permissions.view")) system.push(navLink("/admin/permissions", "Permisos", NAV_ICON.shield));

	const tools = [];
	if (isCreator) {
		tools.push(navLink("/design", "Herramientas", NAV_ICON.pen));
	} else {
		if (hasCapability(user, "tools.design")) tools.push(navLink("/design", "Diseño", NAV_ICON.design));
		if (hasCapability(user, "tools.pentest")) tools.push(navLink("/pentest", "Pentest", NAV_ICON.pentest));
		if (hasCapability(user, "tools.qa")) tools.push(navLink("/qa", "QA", NAV_ICON.qa));
		if (features.featureReports !== false && hasCapability(user, "reports.access")) {
			tools.push(navLink("/reports", "Mis informes", NAV_ICON.myReports));
		}
	}

	const section = (label, links) =>
		links.length
			? `<nav class="app-nav" aria-label="${esc(label)}"><p class="app-nav-label">${esc(label)}</p>${links.join("")}</nav>`
			: "";
	return `<aside class="app-sidebar" id="app-sidebar" data-zone="sidebar">
  <div class="chat-sidebar-head">
    <div class="chat-sidebar-brand"><span class="chat-sidebar-mark">◉</span><div><strong>Navegación</strong><small>Proxy Web</small></div></div>
    <button type="button" class="chat-sidebar-close" id="app-sidebar-close" aria-label="Cerrar menú">×</button>
  </div>
  ${section("Principal", principal)}
  ${section("Administración", admin)}
  ${section("Sistema", system)}
  ${section("Herramientas", tools)}
</aside>`;
}

function topbar(user) {
	const roles = Array.isArray(user?.roles) && user.roles.length ? user.roles : [user?.role];
	const canModerateScreens =
		hasCapability(user, "screen.view") ||
		hasCapability(user, "screen.watch") ||
		hasCapability(user, "screen.control");
	const roleNames = roles.map(roleLabel);
	const roleText = `${roleNames.slice(0, 2).join(" + ")}${roleNames.length > 2 ? ` +${roleNames.length - 2}` : ""}`;
	const champion = user ? concursoChampionFor(user.username) : null;
	const avatar = user ? userAvatar(user.username, user.icon, "topbar-avatar", user.role) : "";
	return `<header class="topbar" data-zone="topbar">
  <button type="button" class="nav-toggle" id="nav-toggle" aria-label="Abrir menú" aria-expanded="false" aria-controls="app-sidebar">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>
  <a class="brand" href="/" aria-label="Proxy Web">
    <span class="brand-logo">${LOGO}</span>
    <span class="brand-name">Proxy <em>Web</em></span>
  </a>
  <button type="button" class="icon-btn sidebar-toggle" id="sidebar-toggle" aria-label="Contraer menú lateral" aria-expanded="true" title="Contraer menú lateral">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="m14 9-3 3 3 3"/></svg>
  </button>
  <button type="button" class="topbar-search" data-global-search aria-label="Buscar en la aplicación">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <span>Buscar favoritos, historial, secciones…</span>
    <kbd>Ctrl K</kbd>
  </button>
  <div class="topbar-actions">
    ${canModerateScreens ? `<button type="button" class="icon-btn screen-open-btn" data-screen-open aria-label="Moderación en directo" title="Moderación en directo">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>
    </button>` : ""}
    <button type="button" class="icon-btn theme-toggle" data-theme-toggle aria-label="Cambiar tema" title="Cambiar tema">
      <svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>
      <svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
    </button>
    <a class="topbar-user" href="/account" title="Mi cuenta">
      ${avatar}
      <span class="who"><strong>${esc(user?.username || "")}</strong>${champion ? '<span class="badge champion-badge">Campeón Torneo Pvp</span>' : ""}<small>${esc(roleText)}</small></span>
    </a>
    <form method="post" action="/logout" class="inline-form">
      <button class="icon-btn" type="submit" title="Cerrar sesión" aria-label="Cerrar sesión">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>
      </button>
    </form>
  </div>
</header>`;
}

function roleLabel(role) {
	if (role === "creator") return "creador";
	if (role === "admin") return "administrador";
	if (role === "moderator") return "moderador";
	if (role === "designer") return "diseñador gráfico";
	if (role === "pentester") return "pentester";
	if (role === "qa") return "QA / bugs";
	return "usuario";
}

function roleBadges(roles, fallback = "user") {
	const list = Array.isArray(roles) && roles.length ? roles : [fallback];
	return list
		.map((role) => `<span class="badge role-${esc(role)}">${esc(roleLabel(role))}</span>`)
		.join(" ");
}

const ROLE_META = {
	user: { icon: "", desc: "Navegación, chat y cuenta" },
	moderator: { icon: "", desc: "Moderación y consulta" },
	designer: { icon: "", desc: "Interfaz y sistema visual" },
	pentester: { icon: "", desc: "Seguridad y pentest" },
	qa: { icon: "", desc: "Pruebas y bugs" },
	admin: { icon: "", desc: "Gestión completa" },
	creator: { icon: "", desc: "Cuenta propietaria" },
};

function toolTabs(active, user) {
	const tools = [];
	if (hasCapability(user, "tools.design")) tools.push(["designer", "/design", "Diseño"]);
	if (hasCapability(user, "tools.pentest")) tools.push(["pentester", "/pentest", "Pentest"]);
	if (hasCapability(user, "tools.qa")) tools.push(["qa", "/qa", "QA"]);
	if (hasCapability(user, "reports.access")) tools.push(["reports", "/reports", "Informes"]);
	if (!tools.length) return "";
	return `<nav class="tabs tool-tabs">${tools
		.map(
			([key, href, label]) =>
				`<a href="${href}"${key === active ? ' class="active"' : ""}>${label}</a>`,
		)
		.join("")}</nav>`;
}

function roleOption(role, checked = false) {
	const meta = ROLE_META[role] || { icon: "•", desc: "" };
	return `<label class="role-option${checked ? " selected" : ""}">
  <input type="checkbox" name="roles" value="${esc(role)}"${checked ? " checked" : ""}>
  ${meta.icon ? `<span class="role-option-icon">${esc(meta.icon)}</span>` : ""}
  <span class="role-option-text"><strong>${esc(roleLabel(role))}</strong><small>${esc(meta.desc)}</small></span>
</label>`;
}

const ADMIN_TABS = [
	["overview", "/admin/overview", "Resumen"],
	["users", "/admin", "Usuarios"],
	["sessions", "/admin/sessions", "Sesiones"],
	["security", "/admin/security", "Seguridad"],
	["tokens", "/admin/tokens", "Tokens"],
	["traffic", "/admin/traffic", "Tráfico"],
	["monitor", "/admin/monitor", "Vigilancia"],
	["activity", "/admin/activity", "Actividad"],
	["agenda", "/admin/agenda", "Agenda"],
	["audit", "/admin/audit", "Auditoría"],
	["requests", "/admin/requests", "Solicitudes"],
	["reports", "/admin/reports", "Informes"],
	["stats", "/admin/stats", "Estadísticas"],
	["usage", "/admin/usage", "Uso"],
	["settings", "/admin/settings", "Ajustes"],
	["system", "/admin/system", "Sistema"],
];

function adminTabs(active, role = "admin") {
	const visible = ["admin", "creator"].includes(role)
		? ADMIN_TABS.filter(
				([key]) =>
					role === "creator" || !["reports", "system"].includes(key),
			)
		: ADMIN_TABS.filter(([key]) => !["overview", "usage", "settings", "system", "security", "traffic", "monitor", "reports"].includes(key));
	const separators = new Set(["security", "activity", "settings"]);
	const links = visible
		.map(
			([key, href, label]) =>
				`${separators.has(key) ? '<span class="tab-sep" aria-hidden="true"></span>' : ""}<a href="${href}"${key === active ? ' class="active"' : ""}>${label}</a>`,
		)
		.join("");
	return `<nav class="tabs">${links}</nav>`;
}

function fmtAudioTime(seconds) {
	const total = Math.max(0, Math.round(Number(seconds) || 0));
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function attachmentLabel(attachment) {
	const type = String(attachment?.type || "");
	if (type.startsWith("audio/")) return "Audio";
	if (type.startsWith("image/")) return "Imagen";
	if (attachment) return "Archivo";
	return "Adjunto";
}

function chatFileAttrs(attachment) {
	return `data-chat-file data-file-id="${esc(attachment.id)}" data-file-name="${esc(attachment.name || "archivo")}" data-file-type="${esc(attachment.type || "")}" data-file-size="${esc(attachment.size || 0)}"`;
}

function songPanelMarkup(song, message = null) {
	if (!song) return "";
	const title = String(song.title || "").trim();
	const artist = String(song.artist || "").trim();
	const name = title && artist ? `${artist} · ${title}` : title || artist || "Canción";
	const source = [song.provider, song.source].filter(Boolean).join(" · ");
	const hasLyrics = Boolean(song.hasLyrics);
	const id = message?.id || "";
	return `<details class="chat-song" data-song-message="${esc(id)}" data-song-key="${esc(song.lyricsKey || "")}" data-song-has-lyrics="${hasLyrics ? "1" : "0"}" data-song-title="${esc(title)}" data-song-artist="${esc(artist)}" data-song-channel="${esc(message?.channelId || "")}"${hasLyrics ? " open" : ""}>
      <summary class="chat-song-summary">
        <span class="chat-song-label">${hasLyrics ? "Letras" : "Buscar letras"}</span>
        <span class="chat-song-name">${esc(name)}</span>
        ${source ? `<span class="chat-song-source">${esc(source)}</span>` : ""}
        ${song.provider && song.url ? `<a class="chat-song-link" href="${esc(song.url)}" target="_blank" rel="noreferrer">${esc(song.provider)}</a>` : ""}
      </summary>
      <div class="chat-song-body"><div class="chat-song-lyrics">${hasLyrics ? "Cargando letras…" : ""}</div></div>
    </details>`;
}

function audioPlayerMarkup(attachment, message = null) {
	const duration = Math.max(0, Math.round(Number(attachment?.duration) || 0));
	const waveform = Array.isArray(attachment?.waveform) ? attachment.waveform.join(",") : "";
	const name = attachment?.name || "audio";
	const song = attachment?.song;
	const songAttrs = song
		? ` data-song-title="${esc(song.title || "")}" data-song-artist="${esc(song.artist || "")}" data-song-message="${esc(message?.id || "")}" data-song-channel="${esc(message?.channelId || "")}" data-song-lyrics="${song.hasLyrics ? "1" : "0"}"`
		: "";
	return `<div class="chat-song-attachment">
    <div class="chat-audio" data-audio data-duration="${duration}" data-waveform="${esc(waveform)}">
      <button type="button" class="chat-audio-play" data-audio-play aria-label="Reproducir audio">
        <svg class="icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
        <svg class="icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>
      </button>
      <div class="chat-audio-body">
        <div class="chat-audio-wave" data-audio-wave role="slider" tabindex="0" aria-label="Posición del audio" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
        <div class="chat-audio-meta"><span class="chat-audio-time"><span data-audio-time>0:00</span> / <span data-audio-total>${fmtAudioTime(duration)}</span></span><span class="chat-audio-name" title="${esc(name)}">${esc(name)}</span></div>
      </div>
      <audio data-audio-el preload="metadata" src="/api/chat/files/${esc(attachment.id)}"${songAttrs}></audio>
    </div>
    ${song ? songPanelMarkup(song, message) : ""}
  </div>`;
}

function fmtBytes(bytes) {
	const n = Number(bytes) || 0;
	if (n < 1024) return `${n} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = n / 1024;
	let i = 0;
	while (value >= 1024 && i < units.length - 1) {
		value /= 1024;
		i++;
	}
	return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
}

function fmtDuration(seconds) {
	const s = Math.max(0, Math.floor(Number(seconds) || 0));
	const days = Math.floor(s / 86400);
	const hours = Math.floor((s % 86400) / 3600);
	const mins = Math.floor((s % 3600) / 60);
	if (days) return `${days} d ${hours} h`;
	if (hours) return `${hours} h ${mins} min`;
	return `${mins} min`;
}

function toLocalInput(iso) {
	if (!iso) return "";
	try {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return "";
		const pad = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
			d.getHours(),
		)}:${pad(d.getMinutes())}`;
	} catch {
		return "";
	}
}

export function loginPage({ next = "/", error = "", notice = "", maintenance = "", csrf = "" } = {}) {
	const body = `<div class="card login-card">
  <div class="login-logo">${LOGO}</div>
  <h1>Proxy <span style="color:var(--accent)">Web</span></h1>
  <p class="muted">Acceso privado. Identifícate para usar el proxy.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${maintenance ? `<p class="warn">${esc(maintenance)}</p>` : ""}
  <form method="post" action="/api/login">
    <input type="hidden" name="next" value="${esc(next)}">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label for="username">Usuario</label>
    <input id="username" name="username" autocomplete="username" required autofocus>
    <label for="password">Contraseña</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <button class="primary" type="submit">Entrar</button>
  </form>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
</div>`;
	return shell("Inici - Classroom", body);
}

export function invitePage({
	token = "",
	csrf = "",
	groups = [],
	error = "",
	values = {},
} = {}) {
	const courseCollator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
	const letterCollator = new Intl.Collator("es", { sensitivity: "base" });
	const groupsByCourse = new Map();
	for (const group of groups) {
		const match = String(group.name || "").trim().match(/^(.+?)([A-F])$/i);
		if (!match) continue;
		const course = match[1];
		const letter = match[2].toUpperCase();
		if (!groupsByCourse.has(course)) groupsByCourse.set(course, new Set());
		groupsByCourse.get(course).add(letter);
	}
	const courses = [...groupsByCourse.keys()].sort((a, b) => courseCollator.compare(a, b));
	const courseLetters = Object.fromEntries(
		courses.map((course) => [
			course,
			[...groupsByCourse.get(course)].sort((a, b) => letterCollator.compare(a, b)),
		]),
	);
	const allLetters = [...new Set(Object.values(courseLetters).flat())].sort((a, b) =>
		letterCollator.compare(a, b),
	);
	const selectedGroup = groups.find((group) => group.id === values.group);
	const selectedNameMatch = selectedGroup
		? String(selectedGroup.name || "").trim().match(/^(.+?)([A-F])$/i)
		: null;
	const selectedCourse = String(values.curso || selectedNameMatch?.[1] || "");
	const selectedLetter = String(values.letra || selectedNameMatch?.[2] || "").toUpperCase();
	const noGroups = !groups.length || !courses.length;
	const body = `<div class="card invite-card">
  <div class="login-logo">${LOGO}</div>
  <h1>Crear cuenta</h1>
  <p class="muted">Te han invitado a Inici - Classroom. Elige tu usuario, contraseña, curso y letra de tu grupo de clase.</p>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${
		noGroups
			? '<p class="warn">No hay grupos disponibles. Pide a un administrador que cree uno antes de usar la invitación.</p>'
			: ""
	}
  <form id="invite-form" method="post" action="/api/invite/accept">
    <input type="hidden" name="token" value="${esc(token)}">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label for="invite-username">Usuario</label>
    <input id="invite-username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32" value="${esc(values.username || "")}" required autofocus>
    <label for="invite-password">Contraseña</label>
    <input id="invite-password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
    <label for="invite-confirm">Repetir contraseña</label>
    <input id="invite-confirm" name="confirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
    <div class="group-picker">
      <div>
        <label for="invite-course">Curso</label>
        <select id="invite-course" name="curso" required${noGroups ? " disabled" : ""}>
          <option value="">Elige curso…</option>
          ${courses.map((course) => `<option value="${esc(course)}"${selectedCourse === course ? " selected" : ""}>${esc(course)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label for="invite-letter">Letra</label>
        <select id="invite-letter" name="letra" required${noGroups ? " disabled" : ""}>
          <option value="">Elige letra…</option>
          ${allLetters.map((letter) => `<option value="${esc(letter)}"${selectedLetter === letter ? " selected" : ""}>${esc(letter)}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="invite-avatar-row">
      <img id="invite-avatar-preview" class="invite-avatar-preview" alt="">
      <div>
        <label for="invite-avatar">Foto de perfil (opcional)</label>
        <input id="invite-avatar" type="file" accept="image/png,image/jpeg,image/webp">
        <div id="invite-avatar-msg" class="hint">PNG, JPG o WebP · máximo 2 MB</div>
      </div>
    </div>
    <button class="primary" type="submit" id="invite-submit"${noGroups ? " disabled" : ""}>Crear cuenta</button>
  </form>
  <p class="hint">La cuenta se creará con rol de usuario normal. El navegador puede ofrecerte guardar el usuario y la contraseña.</p>
</div>
<script>
(() => {
  const course = document.getElementById("invite-course");
  const letter = document.getElementById("invite-letter");
  if (!course || !letter) return;
  const lettersByCourse = ${JSON.stringify(courseLetters).replace(/</g, "\\u003c")};
  const sync = () => {
    const allowed = lettersByCourse[course.value] || [];
    for (const option of letter.options) {
      if (!option.value) continue;
      const on = allowed.includes(option.value);
      option.disabled = !on;
      option.hidden = !on;
    }
    if (!allowed.includes(letter.value)) letter.value = "";
  };
  course.addEventListener("change", sync);
  sync();
})();
</script>
<script src="/invite.js?v=1" defer></script>`;
	return shell("Crear cuenta · Proxy Web", body, { chatFab: false });
}

export function invitesPage({
	user,
	invites = [],
	newLink = "",
	notice = "",
	error = "",
	canCreate = canCreateDirectInvites(user),
	canRequest = canRequestInvites(user),
	canApprove = canApproveInviteRequests(user),
	requests = [],
	myRequests = [],
} = {}) {
	const statusLabel = {
		active: "Activa",
		used: "Usada",
		expired: "Caducada",
		revoked: "Revocada",
	};
	const requestStatusLabel = {
		pending: "Pendiente",
		approved: "Aprobada",
		denied: "Denegada",
		fulfilled: "Enlace generado",
	};
	const rows = invites
		.map((invite) => {
			const status = invite.status || "invalid";
			const used = invite.usedBy?.length
				? ` · usada por ${invite.usedBy.map((name) => esc(name)).join(", ")}`
				: "";
			return `<div class="invite-row"${invite.hideAt ? ` data-hide-at="${esc(invite.hideAt)}"` : ""}>
  <div class="invite-row-main">
    <strong>Invitación <span class="invite-status ${esc(status)}">${esc(statusLabel[status] || "No válida")}</span></strong>
    <small>creada ${esc(fmtDate(invite.createdAt))} · caduca ${esc(fmtDate(invite.expiresAt))} · ${invite.uses}/${invite.maxUses} usos${used}</small>
  </div>
  ${
		status === "active"
			? `<form method="post" action="/api/invites/${encodeURIComponent(invite.id)}/revoke">
    <button class="small danger" type="submit">Revocar</button>
  </form>`
			: ""
	}
</div>`;
		})
		.join("");
	const requestRows = requests
		.map(
			(request) => `<div class="invite-row">
  <div class="invite-row-main">
    <strong>${esc(request.username)} <span class="invite-status pending">Pendiente</span></strong>
    <small>${esc(fmtDate(request.createdAt))}${request.reason ? ` · ${esc(request.reason)}` : " · Sin motivo indicado"}</small>
  </div>
  <div class="actions">
    <form method="post" action="/api/invite-requests/${encodeURIComponent(request.id)}/approve">
      <button class="small" type="submit">Aprobar</button>
    </form>
    <form method="post" action="/api/invite-requests/${encodeURIComponent(request.id)}/deny">
      <button class="small danger" type="submit">Denegar</button>
    </form>
  </div>
</div>`,
		)
		.join("");
	const myRequestRows = myRequests
		.map((request) => {
			const status = request.status || "pending";
			const resolved = request.resolvedBy
				? ` · ${status === "denied" ? "denegada" : "aprobada"} por ${esc(request.resolvedBy)}`
				: "";
			const reason = request.reason ? ` · ${esc(request.reason)}` : "";
			return `<div class="invite-row">
  <div class="invite-row-main">
    <strong>Solicitud <span class="invite-status ${esc(status)}">${esc(requestStatusLabel[status] || "Pendiente")}</span></strong>
    <small>creada ${esc(fmtDate(request.createdAt))}${resolved}${reason}</small>
  </div>
  ${
		status === "approved"
			? `<form method="post" action="/api/invite-requests/${encodeURIComponent(request.id)}/claim">
    <button class="small" type="submit">Generar enlace</button>
  </form>`
			: ""
	}
</div>`;
		})
		.join("");
	const openRequest = myRequests.find(
		(request) => request.status === "pending" || request.status === "approved",
	);
	const linkBox = newLink
		? `<div class="invite-link-box">
  <label for="invite-new-link">Enlace recién creado: cópialo ahora, no se volverá a mostrar</label>
  <div class="invite-link-row">
    <input id="invite-new-link" value="${esc(newLink)}" readonly>
    <button class="small" type="button" data-copy-invite>Copiar</button>
  </div>
</div>`
		: "";
	const intro = canCreate
		? "Crea un enlace para que otra persona se registre. El enlace es de un solo uso y caduca en 7 días."
		: "Los moderadores pueden pedir un enlace de invitación. Un administrador o el creador debe aprobarlo.";
	const requestForm = canRequest
		? `<h2>Solicitar enlace</h2>
  <p class="muted">${
		openRequest?.status === "approved"
			? "Tu solicitud está aprobada. Genera el enlace en “Mis solicitudes”."
			: openRequest
				? "Ya tienes una solicitud pendiente. Te avisaremos aquí cuando se resuelva."
				: "Explica para qué lo necesitas. La solicitud quedará pendiente hasta que la revise un administrador o el creador."
	}</p>
  ${
		openRequest
			? ""
			: `<form method="post" action="/api/invite-requests">
    <label for="invite-request-reason">Motivo (opcional)</label>
    <textarea id="invite-request-reason" name="reason" rows="2" maxlength="300" placeholder="Para quién es o por qué lo necesitas"></textarea>
    <button class="primary" type="submit">Solicitar enlace</button>
  </form>`
	}`
		: "";
	const createForm = canCreate
		? `<form method="post" action="/api/invites">
    <button class="primary" type="submit">Crear enlace de invitación</button>
  </form>`
		: "";
	const requestsCard =
		canApprove && requestRows
			? `<div class="card">
  <h2>Solicitudes de moderadores</h2>
  <p class="muted">Aprueba o deniega las peticiones. Al aprobar, el moderador podrá generar su enlace desde esta página.</p>
  <div class="invite-list">${requestRows}</div>
</div>`
			: canApprove
				? `<div class="card">
  <h2>Solicitudes de moderadores</h2>
  <p class="muted">No hay solicitudes pendientes.</p>
</div>`
				: "";
	const invitesCard = canCreate
		? `<div class="card">
  <h2>Mis invitaciones</h2>
  <div class="invite-list" data-invite-list>
    ${rows}
    <p class="muted" data-invite-empty${rows ? " hidden" : ""}>No hay invitaciones que mostrar.</p>
  </div>
  <p class="hint">Las invitaciones revocadas, usadas o caducadas dejan de mostrarse a los 10 minutos. Se conservan guardadas 30 días.</p>
</div>`
		: "";
	const myRequestsCard = canRequest
		? `<div class="card">
  <h2>Mis solicitudes</h2>
  <div class="invite-list" data-invite-list>
    ${myRequestRows}
    <p class="muted" data-invite-empty${myRequestRows ? " hidden" : ""}>Todavía no has pedido ningún enlace.</p>
  </div>
  <p class="hint">Cuando un administrador o el creador apruebe la solicitud, aparecerá aquí el botón para generar el enlace.</p>
</div>`
		: "";
	const body = `<div class="card invite-card">
  <h1>Invitaciones</h1>
  <p class="muted">${esc(intro)}</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${linkBox}
  ${createForm}
  ${requestForm}
</div>
${requestsCard}
${invitesCard}
${myRequestsCard}
<script>
(() => {
  const list = document.querySelector("[data-invite-list]");
  if (!list) return;
  const empty = list.querySelector("[data-invite-empty]");
  const syncEmpty = () => {
    if (!empty) return;
    empty.hidden = Boolean(list.querySelector(".invite-row"));
  };
  for (const row of list.querySelectorAll(".invite-row[data-hide-at]")) {
    const at = new Date(row.dataset.hideAt).getTime();
    if (!Number.isFinite(at)) continue;
    const wait = at - Date.now();
    if (wait <= 0) {
      row.remove();
      continue;
    }
    setTimeout(() => {
      row.remove();
      syncEmpty();
    }, Math.min(wait, 2147483647));
  }
  syncEmpty();
})();
document.querySelector("[data-copy-invite]")?.addEventListener("click", async () => {
  const input = document.getElementById("invite-new-link");
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    const button = document.querySelector("[data-copy-invite]");
    if (button) button.textContent = "Copiado";
  } catch {
    input.select();
    document.execCommand("copy");
  }
});
</script>`;
	return shell("Invitaciones · Proxy Web", body, {
		user, topbar: topbar(user),
		chatFab: false,
	});
}

export function mfaPage({ next = "/", error = "", csrf = "" } = {}) {
	const body = `<div class="card login-card">
  <div class="login-logo">${LOGO}</div>
  <h1>Verificación en dos pasos</h1>
  <p class="muted">Introduce el código de 6 dígitos de tu app de autenticación o uno de tus códigos de recuperación.</p>
  <form method="post" action="/api/login/mfa">
    <input type="hidden" name="next" value="${esc(next)}">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label for="mfa-code">Código</label>
    <input id="mfa-code" name="code" inputmode="text" autocomplete="one-time-code" placeholder="123456 o ABCD-EFGH" required autofocus>
    <button class="primary" type="submit">Verificar</button>
  </form>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <p class="hint"><a href="/login">Volver a iniciar sesión</a></p>
</div>`;
	return shell("Verificación · Proxy Web", body);
}

export function mfaSetupPage({ user, secret = "", uri = "", error = "" } = {}) {
	const body = `
<div class="card" style="max-width:620px;margin:0 auto">
  <h1>Activar MFA</h1>
  <p class="muted">Añade esta cuenta a tu app de autenticación. Puedes escanear el enlace o introducir la clave manualmente.</p>
  <label for="mfa-secret">Clave secreta</label>
  <input id="mfa-secret" value="${esc(secret)}" readonly onclick="this.select()">
  <p class="hint">En la app: “Añadir cuenta” → “Introducir clave de configuración”. Tipo: basado en tiempo. Dígitos: 6. Periodo: 30 s.</p>
  <p class="hint"><a href="${esc(uri)}">Abrir en la app de autenticación</a></p>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <form method="post" action="/api/account/mfa/enable">
    <label for="mfa-confirm">Código de 6 dígitos que muestra la app</label>
    <input id="mfa-confirm" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456" required>
    <button class="primary" type="submit">Confirmar y activar</button>
  </form>
  <p class="hint"><a href="/account">Cancelar</a></p>
</div>`;
	return shell("Activar MFA · Proxy Web", body, { user, topbar: topbar(user) });
}

export function mfaRecoveryPage({ user, codes = [], title = "Códigos de recuperación", message = "" } = {}) {
	const body = `
<div class="card" style="max-width:620px;margin:0 auto">
  <h1>${esc(title)}</h1>
  <p class="muted">${esc(message)}</p>
  <pre class="panel" style="font-size:16px;line-height:1.7">${esc(codes.join("\n"))}</pre>
  <p class="hint">Cada código se puede usar una sola vez. Guárdalos en un lugar seguro y sin conexión.</p>
  <a class="small primary-small" href="/account">He guardado los códigos</a>
</div>`;
	return shell("Códigos de recuperación · Proxy Web", body, { user, topbar: topbar(user) });
}

const HTTP_ERRORS = {
	400: ["Solicitud no válida", "La petición no tiene el formato esperado."],
	401: ["Necesitas iniciar sesión", "Tu sesión no es válida o ha caducado."],
	403: ["Acceso restringido", "No tienes permisos para ver este contenido."],
	404: ["Página no encontrada", "La dirección no existe o se ha movido."],
	405: ["Método no permitido", "Esta acción no está permitida en esta ruta."],
	408: ["Tiempo de espera agotado", "La petición tardó demasiado. Inténtalo de nuevo."],
	413: ["Contenido demasiado grande", "El archivo o formulario supera el límite permitido."],
	418: ["Soy una tetera", "El servidor está haciendo café, no té."],
	421: ["Destino no válido", "El dominio usado para acceder no está permitido."],
	429: ["Demasiadas peticiones", "Has hecho demasiadas solicitudes en poco tiempo."],
	451: ["Contenido no disponible", "Este contenido no está disponible por motivos legales."],
	500: ["Error interno", "Algo falló en el servidor. Ya se está revisando."],
	501: ["Aún no implementado", "Esta función todavía no está disponible."],
	502: ["Pasarela incorrecta", "Un servicio intermedio devolvió una respuesta no válida."],
	503: ["Servicio no disponible", "El servicio está temporalmente fuera de línea."],
	504: ["Pasarela sin respuesta", "El servicio tardó demasiado en responder."],
};

export function errorPage({
	status = 500,
	title = "",
	message = "",
	user = null,
	previewCodes = null,
} = {}) {
	const code = Number(status) || 500;
	const info = HTTP_ERRORS[code] || ["Error del servidor", "No se pudo completar la operación."];
	const heading = title || info[0];
	const detail = message || info[1];
	const preview = Array.isArray(previewCodes) && previewCodes.length
		? `<div class="error-preview">
  <span>Vista previa</span>
  ${previewCodes.map((item) => `<a class="${item === code ? "active" : ""}" href="/admin/error-preview?code=${item}">${item}</a>`).join("")}
</div>`
		: "";
	const body = `<div class="error-screen">
  <div class="error-card" role="alert">
    <div class="error-top">
      <div class="error-orbit" aria-hidden="true">${ERROR_ICONS[code] || ERROR_ICON}</div>
      <span class="error-family">${esc(errorFamily(code))}</span>
    </div>
    <div class="error-code">${esc(code)}</div>
    <h1>${esc(heading)}</h1>
    <p>${esc(detail)}</p>
    <div class="error-actions">
      <a class="small primary-small" href="${user ? "/" : "/login"}">${user ? "Volver al inicio" : "Iniciar sesión"}</a>
      ${user ? '<a class="small" href="/account">Mi cuenta</a>' : '<a class="small" href="/">Ir al inicio</a>'}
      ${code >= 500 ? '<button class="small" type="button" onclick="location.reload()">Reintentar</button>' : ""}
      <button class="small" type="button" onclick="if (history.length > 1) history.back(); else location.href='/'">Volver atrás</button>
    </div>
    ${code >= 500 ? '<p class="hint">Si el problema continúa, contacta con el administrador.</p>' : ""}
    ${preview}
  </div>
</div>`;
	return shell(`${code} · ${heading}`, body, { user, topbar: user ? topbar(user) : "", chatFab: false });
}

export function groupPanelPage({
	user,
	group,
	members = [],
	sessions = [],
	onlineUsers = null,
	activity = [],
	groups = [],
	canEditRules = false,
	notice = "",
	error = "",
} = {}) {
	const rules = group?.rules || {};
	const now = Date.now();
	const liveOnlineSet = Array.isArray(onlineUsers)
		? new Set(onlineUsers.map((name) => String(name).toLowerCase()))
		: null;
	const dayLabels = [
		[0, "D"],
		[1, "L"],
		[2, "M"],
		[3, "X"],
		[4, "J"],
		[5, "V"],
		[6, "S"],
	];
	const sessionStats = new Map();
	for (const session of sessions) {
		const key = String(session.username || "").toLowerCase();
		const current = sessionStats.get(key) || { count: 0, lastActiveAt: null, ip: "" };
		current.count += 1;
		if (
			!current.lastActiveAt ||
			new Date(session.lastActiveAt || session.lastSeenAt) > new Date(current.lastActiveAt)
		) {
			current.lastActiveAt = session.lastActiveAt || session.lastSeenAt;
			current.ip = session.ip || "";
		}
		sessionStats.set(key, current);
	}
	const latest = new Map();
	for (const entry of activity) {
		const key = String(entry.username || "").toLowerCase();
		if (!latest.has(key)) latest.set(key, entry);
	}
	const isMemberOnline = (username, stats) =>
		liveOnlineSet
			? liveOnlineSet.has(String(username).toLowerCase())
			: Boolean(
					stats?.lastActiveAt &&
						now - new Date(stats.lastActiveAt).getTime() < 5 * 60 * 1000,
				);
	const onlineCount = members.filter((member) =>
		isMemberOnline(member.username, sessionStats.get(member.username.toLowerCase())),
	).length;
	const schedule = rules.schedule?.enabled
		? rules.schedule
		: { enabled: false, days: [1, 2, 3, 4, 5], start: "08:00", end: "20:00" };
	const accessLabel =
		rules.accessMode === "allowlist"
			? `Lista blanca del grupo (${(rules.allowedSites || []).length})`
			: rules.accessMode === "blacklist"
				? `Lista negra del grupo (${(rules.blockedSites || []).length})`
				: "Hereda las reglas globales";
	const scheduleLabel = schedule.enabled
		? `${schedule.days.map((day) => dayLabels.find(([value]) => value === day)?.[1] || "?").join("")} · ${schedule.start}-${schedule.end}`
		: "Sin horario propio";
	const limitParts = [];
	if (rules.bandwidthKbps > 0) limitParts.push(`${rules.bandwidthKbps} Kbps`);
	if (rules.maxStreams > 0) limitParts.push(`${rules.maxStreams} streams`);
	if (rules.maxConnections > 0) limitParts.push(`${rules.maxConnections} conexiones`);
	const limitLabel = limitParts.length ? limitParts.join(" · ") : "Hereda los límites globales";
	const blockedText = (rules.blockedSites || [])
		.map((host) =>
			rules.siteMessages?.[host] ? `${host} | ${rules.siteMessages[host]}` : host,
		)
		.join("\n");
	const memberRows = members
		.map((member) => {
			const key = member.username.toLowerCase();
			const stats = sessionStats.get(key);
			const current = latest.get(key);
			const online = isMemberOnline(member.username, stats);
			const manageable =
				member.username.toLowerCase() !== user.username.toLowerCase() &&
				canManageRole(user.role, member.role);
			return `<tr>
  <td><input type="checkbox" name="usernames" value="${esc(member.username)}" form="group-bulk" data-bulk${manageable ? "" : " disabled"} title="${manageable ? "Seleccionar" : "Sin permisos para gestionar esta cuenta"}"></td>
  <td><strong>${profileLink(member.username)}</strong> ${roleBadges(member.roles, member.role)}</td>
  <td><span class="badge ${online ? "monitor-online" : "monitor-offline"}">${online ? "en línea" : "inactivo"}</span> <span class="badge${member.groupRules === false ? "" : " group"}" title="Reglas del grupo">${member.groupRules === false ? "reglas off" : "reglas on"}</span></td>
  <td class="muted">${stats ? `${stats.count} sesión${stats.count === 1 ? "" : "es"}` : "0 sesiones"}</td>
  <td class="mono">${current ? esc(current.game ? `Juego: ${current.game}` : current.url || "Solo búsqueda") : "—"}</td>
  <td><a class="small" href="/admin/activity?user=${encodeURIComponent(member.username)}">Ver actividad</a></td>
</tr>`;
		})
		.join("");
	const body = `
${adminTabs("users", user.role)}
<div class="card" style="margin-bottom:22px">
  <div class="section-title-row">
    <div class="account-head" style="margin:0">
      ${groupAvatar(group.name, "group-avatar group-panel-avatar")}
      <div>
        <h1>${esc(group.name)}</h1>
        <p class="muted">Panel del grupo de clase. Revisa sus reglas, miembros y actividad.</p>
      </div>
    </div>
    <a class="small" href="/admin">Volver a usuarios</a>
  </div>
  <div class="stats">
    <div class="stat"><div class="k">Miembros</div><div class="v">${members.length}</div></div>
    <div class="stat"><div class="k">En línea</div><div class="v">${onlineCount}</div></div>
    <div class="stat"><div class="k">Sesiones</div><div class="v">${sessions.length}</div></div>
    <div class="stat"><div class="k">Sitios bloqueados</div><div class="v">${(rules.blockedSites || []).length}</div></div>
  </div>
  <div class="settings-status">
    <span class="badge group">${esc(accessLabel)}</span>
    <span class="badge">${esc(scheduleLabel)}</span>
    <span class="badge">${esc(limitLabel)}</span>
  </div>
</div>

<div class="card" style="margin-bottom:22px" id="rules">
  <div class="section-title-row">
    <h2>Reglas del grupo</h2>
    ${canEditRules ? '<span class="hint">Solo administradores y creador</span>' : ""}
  </div>
  ${
		canEditRules
			? `<details>
    <summary class="muted" style="cursor:pointer">Editar reglas</summary>
    <form method="post" action="/api/admin/groups/${encodeURIComponent(group.id)}/rules" style="margin-top:14px">
      <div class="grid">
        <div>
          <label for="group-access">Modo de sitios</label>
          <select id="group-access" name="accessMode">
            <option value=""${rules.accessMode === "" ? " selected" : ""}>Heredar reglas globales</option>
            <option value="blacklist"${rules.accessMode === "blacklist" ? " selected" : ""}>Lista negra del grupo</option>
            <option value="allowlist"${rules.accessMode === "allowlist" ? " selected" : ""}>Lista blanca del grupo</option>
          </select>
        </div>
        <div>
          <label for="group-allow-message">Mensaje de lista blanca</label>
          <input id="group-allow-message" name="allowlistMessage" maxlength="300" value="${esc(rules.allowlistMessage || "")}" placeholder="Este sitio no está permitido para tu grupo.">
        </div>
      </div>
      <div class="field-grid">
        <div>
          <label for="group-blocked">Sitios bloqueados del grupo</label>
          <textarea id="group-blocked" name="blockedSites" placeholder="ejemplo.com | No permitido">${esc(blockedText)}</textarea>
        </div>
        <div>
          <label for="group-allowed">Sitios permitidos (lista blanca)</label>
          <textarea id="group-allowed" name="allowedSites" placeholder="classroom.google.com&#10;wikipedia.org">${esc((rules.allowedSites || []).join("\n"))}</textarea>
        </div>
      </div>
      <label class="check"><input type="checkbox" name="scheduleEnabled"${schedule.enabled ? " checked" : ""}> Activar horario del grupo</label>
      <div class="days">${dayLabels
				.map(
					([value, label]) =>
						`<label class="day"><input type="checkbox" name="days" value="${value}"${schedule.days?.includes(value) ? " checked" : ""}> ${label}</label>`,
				)
				.join("")}</div>
      <div class="field-grid">
        <div><label for="group-start">Desde</label><input id="group-start" type="time" name="start" value="${esc(schedule.start)}"></div>
        <div><label for="group-end">Hasta</label><input id="group-end" type="time" name="end" value="${esc(schedule.end)}"></div>
      </div>
      <div class="field-grid">
        <div><label for="group-bandwidth">Ancho de banda (Kbps, 0 = heredar)</label><input id="group-bandwidth" name="bandwidthKbps" type="number" min="0" max="100000" step="250" value="${esc(rules.bandwidthKbps || 0)}"></div>
        <div><label for="group-streams">Streams (0 = heredar)</label><input id="group-streams" name="maxStreams" type="number" min="0" max="128" value="${esc(rules.maxStreams || 0)}"></div>
        <div><label for="group-connections">Conexiones Wisp (0 = heredar)</label><input id="group-connections" name="maxConnections" type="number" min="0" max="10" value="${esc(rules.maxConnections || 0)}"></div>
      </div>
      <p class="hint">Si activas la lista blanca sin añadir sitios, el grupo no podrá navegar. Los límites a 0 heredan el valor global.</p>
      <button class="primary" type="submit" style="margin-top:12px">Guardar reglas del grupo</button>
    </form>
  </details>`
			: '<p class="hint">Solo administradores y creador pueden editar las reglas de este grupo.</p>'
	}
  ${notice ? `<p class="msg ok" style="margin-top:12px">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error" style="margin-top:12px">${esc(error)}</p>` : ""}
</div>

<div class="card">
  <h2>Miembros (${members.length})</h2>
  <form id="group-bulk" method="post" action="/api/admin/groups/${encodeURIComponent(group.id)}/bulk" onsubmit="return confirm('¿Aplicar esta acción a los usuarios seleccionados?')">
    <div class="filter" style="margin-bottom:12px">
      <select name="action" aria-label="Acción masiva">
        <option value="assign">Asignar a otro grupo</option>
        <option value="remove">Quitar del grupo</option>
        <option value="rules-on">Activar reglas del grupo</option>
        <option value="rules-off">Desactivar reglas del grupo</option>
        <option value="block">Bloquear</option>
        <option value="unblock">Desbloquear</option>
        <option value="kick">Echar / cerrar sesiones</option>
      </select>
      <select name="group" aria-label="Grupo de destino">
        ${groups.map((item) => `<option value="${esc(item.id)}"${item.id === group.id ? " selected" : ""}>${esc(item.name)}</option>`).join("")}
      </select>
      <button class="small danger" type="submit">Aplicar a seleccionados</button>
      <button class="small" type="button" onclick="document.querySelectorAll('[data-bulk]:not(:disabled)').forEach(c=>c.checked=true)">Seleccionar todos</button>
    </div>
  </form>
  ${
		members.length
			? `<div class="scroll"><table>
    <thead><tr><th></th><th>Usuario</th><th>Estado</th><th>Sesiones</th><th>Última web</th><th></th></tr></thead>
    <tbody>${memberRows}</tbody>
  </table></div>`
			: '<p class="empty">Este grupo no tiene miembros.</p>'
	}
</div>
<script>
(() => {
  if (location.hash === "#rules") document.querySelector("#rules details")?.setAttribute("open", "");
})();
</script>`;
	return shell(`Grupo ${group.name} · Administración`, body, {
		user, topbar: topbar(user),
		wide: true,
	});
}

export function groupOnboardingPage({
	user,
	groups = [],
	next = "/",
	error = "",
} = {}) {
	const courseCollator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
	const letterCollator = new Intl.Collator("es", { sensitivity: "base" });
	const groupsByCourse = new Map();
	for (const group of groups) {
		const match = String(group.name || "").trim().match(/^(.+?)([A-F])$/i);
		if (!match) continue;
		const course = match[1];
		const letter = match[2].toUpperCase();
		if (!groupsByCourse.has(course)) groupsByCourse.set(course, new Set());
		groupsByCourse.get(course).add(letter);
	}
	const courses = [...groupsByCourse.keys()].sort((a, b) => courseCollator.compare(a, b));
	const courseLetters = Object.fromEntries(
		courses.map((course) => [
			course,
			[...groupsByCourse.get(course)].sort((a, b) => letterCollator.compare(a, b)),
		]),
	);
	const allLetters = [
		...new Set(Object.values(courseLetters).flat()),
	].sort((a, b) => letterCollator.compare(a, b));
	const body = `<div class="card" style="max-width:720px;margin:0 auto">
  <div class="account-head">
    ${userAvatar(user.username, user.icon, "account-avatar", user.role)}
    <div>
      <h1>¿Cuál es tu grupo?</h1>
      <p class="muted">Hola, <strong>${esc(user.username)}</strong>. Elige tu curso y la letra de tu clase para que tu profesor pueda organizarte.</p>
    </div>
  </div>
  <p class="muted">Solo lo preguntamos la primera vez. Si no encuentras tu grupo, pide a un profesor que lo cree.</p>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <form method="post" action="/api/account/group">
    <input type="hidden" name="next" value="${esc(next)}">
    ${
			groups.length && courses.length
				? `<div class="group-picker">
      <div>
        <label for="group-course">Curso</label>
        <select id="group-course" name="curso" required>
          <option value="">Elige curso…</option>
          ${courses.map((course) => `<option value="${esc(course)}">${esc(course)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label for="group-letter">Letra</label>
        <select id="group-letter" name="letra" required>
          <option value="">Elige letra…</option>
          ${allLetters.map((letter) => `<option value="${esc(letter)}">${esc(letter)}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="actions">
      <button class="primary" type="submit">Guardar mi grupo</button>
      <button class="small" type="submit" name="action" value="skip" formnovalidate>Ahora no</button>
    </div>
    <script>
(() => {
  const course = document.getElementById("group-course");
  const letter = document.getElementById("group-letter");
  if (!course || !letter) return;
  const lettersByCourse = ${JSON.stringify(courseLetters).replace(/</g, "\\u003c")};
  const sync = () => {
    const allowed = lettersByCourse[course.value] || [];
    for (const option of letter.options) {
      if (!option.value) continue;
      const on = allowed.includes(option.value);
      option.disabled = !on;
      option.hidden = !on;
    }
    if (!allowed.includes(letter.value)) letter.value = "";
  };
  course.addEventListener("change", sync);
  sync();
})();
    </script>`
				: `<p class="warn">Todavía no hay grupos creados. Puedes continuar y un administrador te asignará uno más tarde.</p>
    <div class="actions">
      <button class="primary" type="submit" name="action" value="skip">Continuar</button>
    </div>`
		}
  </form>
  <p class="hint">Si te equivocas, un moderador o administrador puede cambiarte de grupo.</p>
</div>`;
	return shell("Elige tu grupo · Proxy Web", body, {
		user, topbar: topbar(user),
		chatFab: false,
	});
}

export function profilePage({
	user,
	target,
	groupName = "",
	online = false,
	isSelf = false,
} = {}) {
	const roles = Array.isArray(target.roles) && target.roles.length ? target.roles : [target.role];
	const roleNames = roles.map((role) => roleLabel(role)).join(" · ");
	const body = `<div class="card profile-card">
  <div class="profile-head">
    ${userAvatar(target.username, target.icon, "profile-avatar", target.role)}
    <div>
      <h1>${esc(target.username)}</h1>
      <p class="profile-subtitle">${isSelf ? "Tu perfil público" : "Perfil de usuario"}</p>
      <div class="profile-badges">${roleBadges(roles, target.role)}${groupName ? `<span class="badge group">${esc(groupName)}</span>` : ""}</div>
    </div>
  </div>
  <div class="profile-grid">
    <div class="profile-item"><span>Usuario</span><strong>${esc(target.username)}</strong></div>
    <div class="profile-item"><span>Roles</span><strong>${esc(roleNames)}</strong></div>
    <div class="profile-item"><span>Grupo</span><strong>${esc(groupName || "Sin grupo")}</strong></div>
    <div class="profile-item"><span>Estado</span><strong><span class="profile-presence${online ? "" : " offline"}">${online ? "En línea" : "Desconectado"}</span></strong></div>
    <div class="profile-item"><span>Miembro desde</span><strong>${esc(fmtDate(target.createdAt))}</strong></div>
  </div>
  <div class="profile-actions">
    ${isSelf ? '<a class="small primary-small" href="/account">Editar mi perfil</a>' : ""}
    <a class="small" href="/chat">Ir al chat</a>
    <a class="small" href="/">Volver al inicio</a>
  </div>
</div>`;
	return shell(`Perfil de ${target.username} · Proxy Web`, body, {
		user, topbar: topbar(user),
		chatFab: false,
	});
}

export function accountPage({
	user,
	sessions = [],
	currentId = "",
	allowPasswordChange = true,
	mfa = {},
	group = "",
	forced = false,
	notice = "",
	error = "",
	usage = null,
	shortcuts = null,
	push = null,
} = {}) {
	const shortcutItems = Array.isArray(shortcuts?.items) ? shortcuts.items : [];
	const shortcutSelected = new Set(Array.isArray(shortcuts?.selected) ? shortcuts.selected : []);
	const shortcutRows = shortcutItems
		.map(
			(item) => `<label class="check shortcut-option">
      <input type="checkbox" name="shortcuts" value="${esc(item.key)}"${shortcutSelected.has(item.key) ? " checked" : ""}>
      <span><strong>${esc(item.label)}</strong> <span class="muted">${esc(item.href)}</span></span>
    </label>`,
		)
		.join("");
	const notify = push?.notify || {};
	const pushDevices = Array.isArray(push?.subscriptions) ? push.subscriptions : [];
	const pushDeviceRows = pushDevices
		.map(
			(device) => `<li>
  <div class="info">
    <strong>${esc(device.label)}</strong>
    ${device.current ? '<span class="badge current">este dispositivo</span>' : ""}
    <div class="meta"><span>desde ${esc(fmtDate(device.createdAt))}</span></div>
  </div>
  <form method="post" action="/api/push/revoke" onsubmit="return confirm('¿Revocar este dispositivo?')">
    <input type="hidden" name="id" value="${esc(device.id)}">
    <button class="small danger" type="submit">Revocar</button>
  </form>
</li>`,
		)
		.join("");
	const sessionItems = sessions
		.map((s) => {
			const current = s.id === currentId;
			return `<li>
  <div class="info">
    <span class="badge${current ? " current" : ""}">${current ? "esta sesión" : "sesión"}</span>
    <div class="meta">
      <span>${esc(s.ip || "IP desconocida")}</span>
      <span>${esc((s.userAgent || "navegador desconocido").slice(0, 80))}</span>
      <span>desde ${esc(fmtDate(s.createdAt))}</span>
      <span>último acceso ${esc(fmtDate(s.lastSeenAt))}</span>
    </div>
  </div>
  ${
		current
			? ""
			: `<form method="post" action="/api/account/sessions/${encodeURIComponent(s.id)}/revoke">
      <button class="small danger" type="submit">Cerrar</button>
    </form>`
	}
</li>`;
		})
		.join("");

	const body = `
${
	forced
		? '<p class="msg error force-password" style="margin-top:0">Debes cambiar tu contraseña antes de seguir usando el proxy.</p>'
		: ""
}
<div class="card" style="max-width:620px;margin:0 auto">
  <div class="account-head">
    ${userAvatar(user.username, user.icon, "account-avatar", user.role)}
    <div>
      <h1>Mi cuenta</h1>
      <p class="muted">
        Usuario <strong>${esc(user.username)}</strong> ·
        ${roleLabel(user.role)}
        ${group ? `<span class="badge group">${esc(group)}</span>` : ""}
      </p>
    </div>
  </div>
  <p class="muted">
    <a href="/bookmarks">Favoritos</a> · <a href="/history">Historial</a> · <a href="/vault">Bóveda de contraseñas</a>${canCreateInvites(user) ? ' · <a href="/invites">Invitaciones</a>' : ""} · <a href="/u/${encodeURIComponent(user.username)}">Ver mi perfil</a>
  </p>
  ${
		allowPasswordChange || forced
			? `<h2>Cambiar contraseña</h2>
  <form method="post" action="/api/account/password">
    <label for="current">Contraseña actual</label>
    <input id="current" name="current" type="password" autocomplete="current-password" required>
    <div class="grid">
      <div>
        <label for="password">Nueva contraseña</label>
        <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
      </div>
      <div>
        <label for="confirm">Repetir nueva contraseña</label>
        <input id="confirm" name="confirm" type="password" autocomplete="new-password" minlength="8" required>
      </div>
    </div>
    <button class="primary" type="submit">Guardar nueva contraseña</button>
  </form>
  <p class="hint">Mínimo 8 caracteres. Al cambiarla se cierran las demás sesiones de tu usuario.</p>`
			: '<p class="warn">El administrador ha desactivado el cambio de contraseña.</p>'
	}
  <h2>Verificación en dos pasos (MFA)</h2>
  ${
		mfa.enabled
			? `<p class="msg ok mfa-ok">MFA activada. Códigos de recuperación disponibles: ${esc(mfa.recoveryRemaining ?? 0)}.</p>
  <div class="grid">
    <form method="post" action="/api/account/mfa/recovery">
      <label for="mfa-recovery-current">Contraseña actual</label>
      <input id="mfa-recovery-current" name="current" type="password" autocomplete="current-password" required>
      <label for="mfa-recovery-code">Código actual de 6 dígitos</label>
      <input id="mfa-recovery-code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456" required>
      <button class="small" type="submit">Regenerar códigos de recuperación</button>
    </form>
    <form method="post" action="/api/account/mfa/disable" onsubmit="return confirm('¿Desactivar la verificación en dos pasos?')">
      <label for="mfa-off-current">Contraseña actual</label>
      <input id="mfa-off-current" name="current" type="password" autocomplete="current-password" required>
      <label for="mfa-off-code">Código actual de 6 dígitos</label>
      <input id="mfa-off-code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456" required>
      <button class="small danger" type="submit">Desactivar MFA</button>
    </form>
  </div>`
			: `<p class="muted">Añade un segundo factor con una app de autenticación (Google Authenticator, Aegis, 1Password, etc.). No depende de ningún servicio externo.</p>
  <form method="post" action="/api/account/mfa/start">
    <label for="mfa-start-current">Contraseña actual</label>
    <input id="mfa-start-current" name="current" type="password" autocomplete="current-password" required>
    <button class="primary" type="submit">Activar MFA</button>
  </form>`
	}
  <p class="hint">El administrador puede ver las direcciones y búsquedas que realices con el proxy.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
</div>

<div class="card" style="max-width:620px;margin:18px auto 0">
  <h2>Icono de perfil</h2>
  <div class="account-icon-row">
    ${userAvatar(user.username, user.icon, "account-avatar", user.role)}
    <div class="account-icon-actions">
      <button type="button" class="small primary-small" id="account-icon-pick">Subir icono</button>
      <input id="account-icon-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      ${user.icon ? `<form method="post" action="/api/account/icon/delete"><button class="small danger" type="submit">Quitar icono</button></form>` : ""}
    </div>
  </div>
  <p class="hint" style="margin-top:10px">PNG, JPG o WebP · máximo 2 MB. Se mostrará en el chat, en tu cuenta y en la lista de usuarios.</p>
  <p class="msg" id="account-icon-msg" role="status"></p>
</div>
<script src="/account-icon.js" defer></script>

<div class="card" style="max-width:620px;margin:18px auto 0">
  <h2>Idioma</h2>
  <form method="post" action="/api/account/language" class="actions">
    <input type="hidden" name="next" value="/account">
    <select name="lang" style="width:auto" aria-label="Idioma">
      <option value=""${!user.lang ? " selected" : ""}>Por defecto</option>
      <option value="es"${user.lang === "es" ? " selected" : ""}>Español</option>
      <option value="en"${user.lang === "en" ? " selected" : ""}>English</option>
      <option value="ca"${user.lang === "ca" ? " selected" : ""}>Català</option>
    </select>
    <button class="small" type="submit">Guardar idioma</button>
  </form>
</div>

<div class="card" style="max-width:620px;margin:18px auto 0">
  <h2>Tus accesos</h2>
  <p class="muted">Elige hasta cuatro atajos para la portada. Si no eliges ninguno, se usan los que más utilizas.</p>
  ${
		shortcutRows
			? `<form method="post" action="/api/account/shortcuts">
    <div class="shortcut-options">${shortcutRows}</div>
    <button class="small" type="submit">Guardar accesos</button>
  </form>
  <p class="hint">Los atajos fijados van primero. El resto se completa con tu uso reciente.</p>
  <script>
  (() => {
    const form = document.querySelector('form[action="/api/account/shortcuts"]');
    if (!form) return;
    const boxes = [...form.querySelectorAll('input[name="shortcuts"]')];
    const sync = () => {
      const checked = boxes.filter((box) => box.checked).length;
      for (const box of boxes) {
        if (!box.checked) box.disabled = checked >= 4;
      }
    };
    form.addEventListener("change", sync);
    sync();
  })();
  </script>`
			: '<p class="empty">No hay accesos disponibles para tu cuenta.</p>'
	}
  <h3 style="margin-top:20px">Privacidad</h3>
  ${
		usage && usage.enabled
			? `<form method="post" action="/api/account/usage" class="actions">
    <label class="check"><input type="checkbox" name="usageAnalytics"${usage.optOut ? "" : " checked"}> Usar mi actividad del panel para ordenar los accesos</label>
    <button class="small" type="submit">Guardar</button>
  </form>
  <p class="hint">Solo se registra lo que pulsas en el panel: nunca el contenido de las webs, las direcciones que visitas ni lo que escribes. Si lo desactivas, se borra tu perfil de uso y los atajos siguen funcionando.</p>`
			: `<p class="muted">La analítica está desactivada por el administrador. Tus atajos fijados y los de por defecto siguen funcionando.</p>`
	}
</div>

<div class="card" style="max-width:620px;margin:18px auto 0" id="push-panel"
  data-public-key="${esc(push?.publicKey || "")}"
  data-subscriptions="${pushDevices.length}"
  data-current="${pushDevices.some((device) => device.current) ? "1" : "0"}"
  data-enabled="${push?.enabled ? "1" : "0"}">
  <h2>Notificaciones</h2>
  ${
		push?.enabled
			? `<p class="muted">Avisos del navegador para chats privados y menciones, incluso con el proxy cerrado.</p>
  <p class="msg" id="push-status" role="status">Comprobando…</p>
  <div class="actions">
    <button class="small primary-small" type="button" id="push-enable">Activar en este dispositivo</button>
    <button class="small" type="button" id="push-disable">Desactivar</button>
    <button class="small" type="button" id="push-test">Probar</button>
  </div>
  <p class="hint" id="push-ios" hidden>En iPhone o iPad, para recibir avisos con la pestaña cerrada hay que añadir esta web a la pantalla de inicio.</p>
  <form method="post" action="/api/account/notify" style="margin-top:16px">
    <label class="check"><input type="checkbox" name="dm"${notify.dm !== false ? " checked" : ""}> Chats privados</label>
    <label class="check"><input type="checkbox" name="mentions"${notify.mentions !== false ? " checked" : ""}> Menciones</label>
    <label class="check"><input type="checkbox" name="all"${notify.all === true ? " checked" : ""}> Todos los mensajes de clase y grupo</label>
    <label class="check"><input type="checkbox" name="preview"${notify.preview !== false ? " checked" : ""}> Mostrar el texto del mensaje</label>
    <button class="small" type="submit">Guardar preferencias</button>
  </form>
  <p class="hint">Con la app cerrada se respetan estas preferencias. Los mensajes de clase o grupo solo avisan si marcas «Todos los mensajes de clase y grupo»; los privados y las menciones avisan siempre.</p>
  <h3 style="margin-top:18px">Dispositivos</h3>
  <ul class="session-list">${pushDeviceRows || '<li class="empty">Ningún dispositivo suscrito.</li>'}</ul>
  ${pushDevices.length ? `<form method="post" action="/api/push/unsubscribe-all" onsubmit="return confirm('¿Desactivar las notificaciones en todos los dispositivos?')" style="margin-top:10px"><button class="small danger" type="submit">Desactivar en todos</button></form>` : ""}
  <script src="${asset("push.js")}" defer></script>`
			: `<p class="muted">El administrador ha desactivado las notificaciones push.</p>`
	}
</div>

<div class="card" style="max-width:620px;margin:18px auto 0">
  <h2>Sesiones activas</h2>
  <p class="muted">Estos son los navegadores con sesión iniciada en tu cuenta.</p>
  <form method="post" action="/api/account/sessions/revoke-others" onsubmit="return confirm('¿Cerrar todas las demás sesiones?')" style="margin-bottom:12px">
    <button class="small" type="submit">Cerrar todas las demás</button>
  </form>
  <ul class="session-list">${sessionItems || '<li class="empty">No hay sesiones activas.</li>'}</ul>
</div>`;
	return shell("Mi cuenta · Proxy Web", body, { user, topbar: topbar(user) });
}

function fmtDate(at) {
	try {
		return new Date(at).toLocaleString("es-ES", {
			dateStyle: "short",
			timeStyle: "medium",
			timeZone: "Europe/Madrid",
		});
	} catch {
		return String(at || "");
	}
}

function fmtChatDate(at, timezone = "Europe/Madrid") {
	try {
		return new Date(at).toLocaleString("es-ES", {
			dateStyle: "short",
			timeStyle: "short",
			timeZone: timezone,
		});
	} catch {
		return String(at || "");
	}
}

const AGENDA_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function agendaShiftMonth(month, amount) {
	const [year, number] = String(month).split("-").map(Number);
	const date = new Date(Date.UTC(year, number - 1 + Number(amount || 0), 1));
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function agendaMonthLabel(month) {
	const [year, number] = String(month).split("-").map(Number);
	try {
		return new Intl.DateTimeFormat("es-ES", {
			month: "long",
			year: "numeric",
			timeZone: "UTC",
		}).format(new Date(Date.UTC(year, number - 1, 1)));
	} catch {
		return month;
	}
}

function agendaDateLabel(key, { year = true } = {}) {
	const [y, m, d] = String(key).split("-").map(Number);
	try {
		return new Intl.DateTimeFormat("es-ES", {
			weekday: "long",
			day: "numeric",
			month: "long",
			...(year ? { year: "numeric" } : {}),
			timeZone: "UTC",
		}).format(new Date(Date.UTC(y, m - 1, d, 12)));
	} catch {
		return key;
	}
}

function agendaDayDiff(a, b) {
	const [ay, am, ad] = String(a || "").split("-").map(Number);
	const [by, bm, bd] = String(b || "").split("-").map(Number);
	return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

function agendaDueLabel(entry, today) {
	const diff = agendaDayDiff(entry.dueDate, today);
	if (diff === 0) return entry.dueTime ? `Hoy · ${entry.dueTime}` : "Hoy";
	if (diff === 1) return entry.dueTime ? `Mañana · ${entry.dueTime}` : "Mañana";
	if (diff < 0) {
		const days = Math.abs(diff);
		return `Vencida hace ${days} día${days === 1 ? "" : "s"}`;
	}
	if (diff <= 7) return `En ${diff} días`;
	return "";
}

function agendaTypeBadge(type) {
	return `<span class="badge agenda-type type-${esc(type)}">${esc(agendaTypeLabel(type))}</span>`;
}

function agendaStatusBadge(status) {
	const label = AGENDA_STATUS[status] || "De la clase";
	return `<span class="badge agenda-status status-${esc(status)}">${esc(label)}</span>`;
}

function agendaDateBlock(entry) {
	const parts = String(entry.dueDate || "").split("-");
	const day = Number(parts[2]) || 1;
	const month = AGENDA_MONTHS[Math.max(0, Math.min(11, Number(parts[1]) - 1))] || "";
	return `<div class="agenda-date" aria-hidden="true"><strong>${esc(day)}</strong><span>${esc(month)}</span></div>`;
}

function agendaEditForm(entry, returnTo) {
	const typeOptions = {
		...(entry.personal ? PERSONAL_AGENDA_TYPES : AGENDA_TYPES),
	};
	if (entry.type && !typeOptions[entry.type]) typeOptions[entry.type] = agendaTypeLabel(entry.type);
	return `<details class="agenda-edit">
  <summary>Editar</summary>
  <form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/update" class="grid">
    <input type="hidden" name="next" value="${esc(returnTo)}">
    <div>
      <label for="ag-${esc(entry.id)}-subject">Asignatura</label>
      <input id="ag-${esc(entry.id)}-subject" name="subject" value="${esc(entry.subject)}" maxlength="40" list="agenda-subjects" required>
    </div>
    <div>
      <label for="ag-${esc(entry.id)}-type">Tipo</label>
      <select id="ag-${esc(entry.id)}-type" name="type">
        ${Object.entries(typeOptions).map(([key, label]) => `<option value="${esc(key)}"${entry.type === key ? " selected" : ""}>${esc(label)}</option>`).join("")}
      </select>
    </div>
    <div style="grid-column:1/-1">
      <label for="ag-${esc(entry.id)}-title">Título</label>
      <input id="ag-${esc(entry.id)}-title" name="title" value="${esc(entry.title)}" maxlength="120" required>
    </div>
    <div>
      <label for="ag-${esc(entry.id)}-date">Fecha</label>
      <input id="ag-${esc(entry.id)}-date" name="dueDate" type="date" value="${esc(entry.dueDate)}" required>
    </div>
    <div>
      <label for="ag-${esc(entry.id)}-time">Hora (opcional)</label>
      <input id="ag-${esc(entry.id)}-time" name="dueTime" type="time" value="${esc(entry.dueTime)}">
    </div>
    <div style="grid-column:1/-1">
      <label for="ag-${esc(entry.id)}-link">Enlace (opcional)</label>
      <input id="ag-${esc(entry.id)}-link" name="link" value="${esc(entry.link)}" placeholder="https://…" maxlength="2048">
    </div>
    <div style="grid-column:1/-1">
      <label for="ag-${esc(entry.id)}-notes">Notas (opcional)</label>
      <textarea id="ag-${esc(entry.id)}-notes" name="notes" maxlength="1000" style="min-height:70px">${esc(entry.notes)}</textarea>
    </div>
    <div class="actions" style="grid-column:1/-1">
      <button class="small primary-small" type="submit">Guardar cambios</button>
    </div>
  </form>
</details>`;
}

function agendaItem(entry, { today, memberCount, returnTo, deleteTo = returnTo }) {
	const personal = Boolean(entry.personal);
	const total = Math.max(memberCount || 0, entry.done || 0, 1);
	const percent = Math.min(100, Math.round(((entry.done || 0) / total) * 100));
	const due = agendaDueLabel(entry, today);
	const doneForm = entry.doneable
		? `<form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/done" class="agenda-done">
      <input type="hidden" name="next" value="${esc(returnTo)}">
      <input type="hidden" name="done" value="${entry.mine ? "0" : "1"}">
      <button class="small${entry.mine ? " primary-small" : ""}" type="submit">${personal ? (entry.mine ? "Desmarcar" : "Marcar hecho") : entry.mine ? "Hecho" : "Marcar hecho"}</button>
    </form>`
		: "";
	const deleteForm = entry.canDelete
		? `<form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/delete" onsubmit="return confirm('¿Eliminar esta entrada de la agenda?')">
      <input type="hidden" name="next" value="${esc(deleteTo)}">
      <button class="small danger" type="submit">Eliminar</button>
    </form>`
		: "";
	const verifyForm = entry.canVerify
		? `<form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/verify">
      <input type="hidden" name="next" value="${esc(returnTo)}">
      <button class="small" type="submit">Marcar fiable</button>
    </form>`
		: "";
	const report = personal
		? ""
		: entry.canSeeReports
			? (entry.reportList || []).length
			? `<details class="agenda-reports"><summary>${esc(entry.reports)} aviso${entry.reports === 1 ? "" : "s"}</summary><ul>${entry.reportList.map((item) => `<li><strong>${esc(item.username || "Anónimo")}</strong>: ${esc(item.reason)}</li>`).join("")}</ul></details>`
			: ""
		: `<details class="agenda-report">
      <summary>Avisar de un error</summary>
      <form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/report">
        <input type="hidden" name="next" value="${esc(returnTo)}">
        <label for="rep-${esc(entry.id)}">¿Qué está mal?</label>
        <input id="rep-${esc(entry.id)}" name="reason" maxlength="200" placeholder="La fecha no es correcta…" required>
        <button class="small" type="submit">Enviar aviso</button>
      </form>
    </details>`;
	const author = entry.author
		? `<span class="agenda-author">Creada por ${esc(entry.author)} · ${esc(roleLabel(entry.authorRole))}</span>`
		: "";
	return `<li class="agenda-item${entry.doneable && entry.mine ? " is-done" : ""}${personal ? " is-personal" : ""}${entry.concurso ? " is-concurso" : ""}">
  ${agendaDateBlock(entry)}
  <div class="agenda-body">
    <div class="agenda-meta">
      ${agendaTypeBadge(entry.type)}
      ${personal ? '<span class="badge agenda-status status-personal">Personal</span>' : agendaStatusBadge(entry.status)}
      ${entry.locked ? '<span class="badge agenda-status">Torneo Pvp</span>' : ""}
      ${personal && entry.subject === "Personal" ? "" : `<span class="agenda-subject">${esc(entry.subject)}</span>`}
      ${due ? `<span class="agenda-due">${esc(due)}</span>` : ""}
    </div>
    <h3>${entry.slug ? `<a class="agenda-title-link" href="/agenda/e/${encodeURIComponent(entry.slug)}">${esc(entry.title)}</a>` : esc(entry.title)}</h3>
    ${entry.notes ? `<p class="agenda-notes">${esc(entry.notes)}</p>` : ""}
    ${entry.link ? `<a class="agenda-link" href="${esc(entry.link)}" target="_blank" rel="noopener noreferrer">Abrir enlace</a>` : ""}
    ${
			!personal && entry.doneable
				? `<div class="agenda-progress" title="${esc(entry.done)} de ${esc(total)} han terminado">
      <span class="agenda-progress-bar"><i style="width:${percent}%"></i></span>
      <small>${esc(entry.done)} de ${esc(total)} han terminado</small>
    </div>`
				: ""
		}
    <div class="agenda-actions">
      ${doneForm}
      ${entry.canEdit ? agendaEditForm(entry, returnTo) : ""}
      ${verifyForm}
      ${deleteForm}
      ${report}
    </div>
    ${author}
  </div>
</li>`;
}

export function agendaPage({
	user,
	group = null,
	groups = [],
	entries = [],
	subjects = [],
	types = [],
	filters = {},
	memberCount = 0,
	concursoEntries = [],
	notice = "",
	error = "",
} = {}) {
	const today = todayKey();
	const bounds = agendaMonthBounds(filters.month, today);
	const params = new URLSearchParams();
	if (group && isStaffRole(user.role) && group.id) params.set("group", group.id);
	if (filters.subject) params.set("subject", filters.subject);
	if (filters.type) params.set("type", filters.type);
	const agendaUrl = ({
		month = bounds.month,
		day = "",
		subject = filters.subject,
		type = filters.type,
	} = {}) => {
		const next = new URLSearchParams(params);
		next.set("month", month);
		if (day) next.set("day", day);
		if (subject) next.set("subject", subject);
		else next.delete("subject");
		if (type) next.set("type", type);
		else next.delete("type");
		const value = next.toString();
		return `/agenda${value ? `?${value}` : ""}`;
	};
	const personalLinks = new Set(
		entries.filter((entry) => entry.personal && entry.link).map((entry) => entry.link),
	);
	const sharedEntries = concursoEntries.filter(
		(entry) => entry.concurso && !personalLinks.has(entry.link),
	);
	const calendarEntries = [...entries, ...sharedEntries];
	const byDay = new Map();
	for (const entry of calendarEntries) {
		const list = byDay.get(entry.dueDate) || [];
		list.push(entry);
		byDay.set(entry.dueDate, list);
	}
	const monthEntries = calendarEntries.filter(
		(entry) => entry.dueDate >= bounds.first && entry.dueDate <= bounds.last,
	);
	let selectedDay =
		filters.day && filters.day >= bounds.gridStart && filters.day <= bounds.gridEnd
			? filters.day
			: "";
	if (!selectedDay) {
		selectedDay =
			today >= bounds.first && today <= bounds.last
				? today
				: monthEntries[0]?.dueDate || bounds.first;
	}
	const selectedEntries = byDay.get(selectedDay) || [];
	const returnTo = agendaUrl({ day: selectedDay });
	const calWeeks = [];
	for (let week = 0; week < bounds.weeks; week += 1) {
		const cells = [];
		for (let index = 0; index < 7; index += 1) {
			const date = addDays(bounds.gridStart, week * 7 + index);
			const dayEntries = byDay.get(date) || [];
			const outside = date < bounds.first || date > bounds.last;
			const classes = [
				"cal-cell",
				outside ? "is-outside" : "",
				date === today ? "is-today" : "",
				date === selectedDay ? "is-selected" : "",
				dayEntries.length ? "has-entries" : "",
			]
				.filter(Boolean)
				.join(" ");
			const chips = dayEntries
				.slice(0, 3)
				.map(
					(entry) => `<a class="cal-chip type-${esc(entry.type)}${entry.personal ? " is-personal" : ""}${entry.concurso ? " is-concurso" : ""}" href="/agenda/e/${encodeURIComponent(entry.slug)}" title="${esc(`${entry.concurso ? "Torneo · " : entry.personal ? "Personal · " : ""}${entry.title} · ${entry.subject}`)}">
  ${entry.dueTime ? `<span class="cal-chip-time">${esc(entry.dueTime)}</span>` : ""}<span class="cal-chip-title">${esc(entry.title)}</span>
</a>`,
				)
				.join("");
			const more =
				dayEntries.length > 3
					? `<span class="cal-more">+${dayEntries.length - 3} más</span>`
					: "";
			const dots = dayEntries
				.slice(0, 4)
				.map((entry) => `<i class="type-${esc(entry.type)}"></i>`)
				.join("");
			const count = dayEntries.length;
			cells.push(`<td class="${classes}">
  <a class="cal-day" href="${agendaUrl({ month: outside ? date.slice(0, 7) : bounds.month, day: date })}" aria-label="${esc(agendaDateLabel(date, { year: false }))}${count ? `, ${count} entrada${count === 1 ? "" : "s"}` : ""}"${date === today ? ' aria-current="date"' : date === selectedDay ? ' aria-current="true"' : ""}>${Number(date.slice(8))}</a>
  <div class="cal-chips">${chips}${more}</div>
  <div class="cal-dots" aria-hidden="true">${dots}</div>
</td>`);
		}
		calWeeks.push(`<tr>${cells.join("")}</tr>`);
	}
	const calendar = `<div class="cal-head">
  <div>
    <h2 class="cal-title">${esc(agendaMonthLabel(bounds.month))}</h2>
    <p class="cal-sub">${monthEntries.length ? `${monthEntries.length} entrada${monthEntries.length === 1 ? "" : "s"} este mes` : "Sin entradas este mes"}</p>
  </div>
  <nav class="cal-nav" aria-label="Cambiar de mes">
    <a class="small" href="${agendaUrl({ month: agendaShiftMonth(bounds.month, -1) })}" aria-label="Mes anterior">‹</a>
    <a class="small" href="${agendaUrl({ month: today.slice(0, 7), day: today })}">Hoy</a>
    <a class="small" href="${agendaUrl({ month: agendaShiftMonth(bounds.month, 1) })}" aria-label="Mes siguiente">›</a>
  </nav>
</div>
<table class="cal-table">
  <thead><tr>${["lun", "mar", "mié", "jue", "vie", "sáb", "dom"].map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
  <tbody>${calWeeks.join("")}</tbody>
</table>
${
		monthEntries.length
			? `<ul class="cal-legend" aria-label="Tipos de entrada">
  ${[...new Set(monthEntries.map((entry) => entry.type))]
			.map((type) => `<li><i class="type-${esc(type)}" aria-hidden="true"></i>${esc(agendaTypeLabel(type))}</li>`)
			.join("")}
</ul>`
			: ""
	}`;
	const dayPanel = `<div class="card cal-day-panel" id="agenda-day">
  <div class="cal-day-head">
    <div>
      <h2>${esc(agendaDateLabel(selectedDay))}</h2>
      <p class="muted">${selectedEntries.length ? `${selectedEntries.length} entrada${selectedEntries.length === 1 ? "" : "s"}` : "Nada apuntado para este día."}</p>
    </div>
    <a class="small" href="#agenda-new">Añadir</a>
  </div>
  ${
		selectedEntries.length
			? `<ul class="agenda-list">${selectedEntries.map((entry) => agendaItem(entry, { today, memberCount, returnTo })).join("")}</ul>`
			: '<p class="empty">No hay tareas ni exámenes este día.</p>'
	}
</div>`;
	const staff = isStaffRole(user.role);
	const canPick = isAdminRole(user.role);
	const filterTypes = types.length
		? types
		: Object.keys(group ? AGENDA_TYPES : PERSONAL_AGENDA_TYPES);
	const groupSelector =
		canPick && groups.length
			? `<div class="field-inline">
      <label for="agenda-group">Grupo</label>
      <select id="agenda-group" name="group" aria-label="Grupo">
        ${groups.map((item) => `<option value="${esc(item.id)}"${group?.id === item.id ? " selected" : ""}>${esc(item.name)}</option>`).join("")}
      </select>
    </div>`
			: "";
	const newForm = `<details class="agenda-new" id="agenda-new"${entries.length ? "" : " open"}>
  <summary>${group ? "Añadir tarea, examen o algo personal" : "Añadir algo personal"}</summary>
  <form method="post" action="/api/agenda" class="grid">
    <input type="hidden" name="next" value="${esc(returnTo)}">
    ${canPick ? `<div style="grid-column:1/-1"><label for="agenda-new-group">Grupo</label><select id="agenda-new-group" name="group" required>${groups.map((item) => `<option value="${esc(item.id)}"${group?.id === item.id ? " selected" : ""}>${esc(item.name)}</option>`).join("")}</select></div>` : ""}
    <div style="grid-column:1/-1">
      <label for="agenda-new-scope">¿Para quién es?</label>
      <select id="agenda-new-scope" name="scope">
        ${group ? `<option value="group" selected>Para la clase · ${esc(group.name)}</option>` : ""}
        <option value="personal"${group ? "" : " selected"}>Solo para mí</option>
      </select>
    </div>
    <div>
      <label for="agenda-new-subject" id="agenda-new-subject-label">Asignatura</label>
      <input id="agenda-new-subject" name="subject" maxlength="40" list="agenda-subjects" placeholder="Matemáticas"${group ? " required" : ""}>
    </div>
    <div>
      <label for="agenda-new-type">Tipo</label>
      <select id="agenda-new-type" name="type">
        ${Object.entries(AGENDA_TYPES).map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`).join("")}
      </select>
    </div>
    <div style="grid-column:1/-1">
      <label for="agenda-new-title">Título</label>
      <input id="agenda-new-title" name="title" maxlength="120" placeholder="Ejercicios del tema 4" required>
    </div>
    <div>
      <label for="agenda-new-date">Fecha</label>
      <input id="agenda-new-date" name="dueDate" type="date" value="${esc(selectedDay)}" required>
    </div>
    <div>
      <label for="agenda-new-time">Hora (opcional)</label>
      <input id="agenda-new-time" name="dueTime" type="time">
    </div>
    <div style="grid-column:1/-1">
      <label for="agenda-new-link">Enlace (opcional)</label>
      <input id="agenda-new-link" name="link" placeholder="https://…" maxlength="2048">
    </div>
    <div style="grid-column:1/-1">
      <label for="agenda-new-notes">Notas (opcional)</label>
      <textarea id="agenda-new-notes" name="notes" maxlength="1000" style="min-height:70px"></textarea>
    </div>
    <div class="actions" style="grid-column:1/-1">
      <button class="primary" type="submit">Añadir a la agenda</button>
    </div>
  </form>
  <p class="hint">${group ? "Las entradas de clase las ve todo el grupo. " : ""}Las personales solo las ves tú y no aparecen en el panel del centro.</p>
  <script>
  (() => {
    const form = document.querySelector('form[action="/api/agenda"]');
    if (!form) return;
    const scope = form.querySelector("#agenda-new-scope");
    const type = form.querySelector("#agenda-new-type");
    const subject = form.querySelector("#agenda-new-subject");
    const label = form.querySelector("#agenda-new-subject-label");
    const groupSelect = form.querySelector("#agenda-new-group");
    if (!scope || !type) return;
    const CLASS_TYPES = ${JSON.stringify(AGENDA_TYPES)};
    const PERSONAL_TYPES = ${JSON.stringify(PERSONAL_AGENDA_TYPES)};
    const fillTypes = (personal) => {
      const options = personal ? PERSONAL_TYPES : CLASS_TYPES;
      const current = type.value;
      type.replaceChildren(
        ...Object.entries(options).map(([value, text]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = text;
          return option;
        }),
      );
      type.value = current in options ? current : Object.keys(options)[0];
    };
    const sync = () => {
      const personal = scope.value === "personal";
      if (label) label.textContent = personal ? "Categoría (opcional)" : "Asignatura";
      if (subject) {
        subject.required = !personal;
        subject.placeholder = personal ? "Salud, casa, recados…" : "Matemáticas";
      }
      if (groupSelect) {
        groupSelect.disabled = personal;
        groupSelect.dispatchEvent(new CustomEvent("cselect:refresh"));
      }
      fillTypes(personal);
      type.dispatchEvent(new CustomEvent("cselect:refresh"));
    };
    scope.addEventListener("change", sync);
    for (const link of document.querySelectorAll('a[href="#agenda-new"]')) {
      link.addEventListener("click", () => {
        const panel = form.closest("details");
        if (panel) panel.open = true;
      });
    }
    sync();
  })();
  </script>
</details>`;
	const body = `
<div class="page-head">
  <div>
    <h1>${group ? "Agenda de clase" : "Mi agenda"}</h1>
    <p class="muted">${group ? `Tareas y exámenes de <strong>${esc(group.name)}</strong> y tus entradas personales. ${esc(memberCount)} personas en el grupo.` : "Solo tú ves las entradas personales de esta agenda."}</p>
  </div>
  <div class="actions">
    <a class="small" href="/concurso">Torneo Pvp</a>
    <a class="small" href="/agenda/historial${group && isStaffRole(user.role) ? `?group=${encodeURIComponent(group.id)}` : ""}">Historial de borrados</a>
  </div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
${
	group
		? ""
		: '<p class="msg warn">No tienes grupo asignado. Aquí puedes apuntar tus cosas; pide a tu administrador que te añada a un grupo para ver la agenda de clase.</p>'
}
<div class="card">
  <form method="get" action="/agenda" class="filter" style="flex-wrap:wrap">
    ${groupSelector}
    <input type="hidden" name="month" value="${esc(bounds.month)}">
    <input type="hidden" name="day" value="${esc(selectedDay)}">
    <select name="subject" aria-label="Asignatura o categoría">
      <option value="">Todas las asignaturas</option>
      ${subjects.map((subject) => `<option value="${esc(subject)}"${filters.subject === subject ? " selected" : ""}>${esc(subject)}</option>`).join("")}
    </select>
    <select name="type" aria-label="Tipo">
      <option value="">Todos los tipos</option>
      ${filterTypes.map((key) => `<option value="${esc(key)}"${filters.type === key ? " selected" : ""}>${esc(agendaTypeLabel(key))}</option>`).join("")}
    </select>
    <button class="small" type="submit">Filtrar</button>
    ${filters.subject || filters.type ? `<a href="${agendaUrl({ subject: "", type: "" })}">Quitar filtros</a>` : ""}
  </form>
</div>
<datalist id="agenda-subjects">${subjects.map((subject) => `<option value="${esc(subject)}"></option>`).join("")}</datalist>
<div class="card cal-card">${calendar}</div>
${dayPanel}
${newForm}`;
	return shell("Agenda · Proxy Web", body, { user, topbar: topbar(user), wide: true });
}

export function agendaHistoryPage({
	user,
	group = null,
	groups = [],
	canPickGroup = false,
	entries = [],
	filters = {},
	notice = "",
	error = "",
} = {}) {
	const groupsById = new Map(groups.map((item) => [item.id, item.name]));
	const rows = entries
		.map(
			(entry) => `<tr>
      <td class="mono">${esc(entry.dueDate || "")}${entry.dueTime ? ` · ${esc(entry.dueTime)}` : ""}</td>
      <td>${entry.personal ? "Personal" : groupsById.has(entry.groupId) ? `<a href="/agenda?group=${encodeURIComponent(entry.groupId)}">${esc(groupsById.get(entry.groupId))}</a>` : "—"}</td>
      <td><strong>${esc(entry.title)}</strong><br><span class="muted">${esc(entry.subject || "")}</span>${entry.notes ? `<br><span class="muted">${esc(entry.notes.slice(0, 120))}${entry.notes.length > 120 ? "…" : ""}</span>` : ""}</td>
      <td>${agendaTypeBadge(entry.type)}</td>
      <td>${esc(fmtDate(entry.deletedAt))}${entry.deletedBy ? `<br><span class="muted">${esc(entry.deletedBy)}</span>` : ""}</td>
      <td class="actions">
        <form method="post" action="/api/agenda/historial/${encodeURIComponent(entry.id)}/restore" onsubmit="return confirm('¿Restaurar esta entrada en la agenda?')">
          <input type="hidden" name="next" value="${esc(filters.returnTo || "/agenda/historial")}">
          <button class="small" type="submit">Restaurar</button>
        </form>
      </td>
    </tr>`,
		)
		.join("");
	const body = `
<div class="page-head">
  <div>
    <h1>Historial de borrados</h1>
    <p class="muted">Las entradas borradas se guardan aquí para siempre. Puedes restaurarlas cuando quieras.</p>
  </div>
  <div class="actions"><a class="small" href="${esc(filters.returnTo || "/agenda")}">Volver a la agenda</a></div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <form method="get" action="/agenda/historial" class="filter" style="flex-wrap:wrap">
    ${
			canPickGroup && groups.length
				? `<div class="field-inline">
      <label for="history-group">Grupo</label>
      <select id="history-group" name="group">
        <option value="">Todos los grupos</option>
        ${groups.map((item) => `<option value="${esc(item.id)}"${filters.group === item.id ? " selected" : ""}>${esc(item.name)}</option>`).join("")}
      </select>
    </div>`
				: ""
		}
    <input name="q" value="${esc(filters.q || "")}" placeholder="Buscar en el historial" aria-label="Buscar en el historial">
    <button class="small" type="submit">Buscar</button>
    ${filters.q || filters.group ? `<a href="/agenda/historial">Quitar filtros</a>` : ""}
  </form>
</div>
<div class="card">
  <table>
    <thead><tr><th>Fecha</th><th>Grupo</th><th>Entrada</th><th>Tipo</th><th>Borrada</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="empty">No hay entradas borradas todavía.</td></tr>'}</tbody>
  </table>
</div>`;
	return shell("Historial de borrados · Agenda", body, { user, topbar: topbar(user), wide: true });
}

export function agendaEntryPage({
	user,
	entry,
	group = null,
	memberCount = 0,
	returnTo = "",
} = {}) {
	const today = todayKey();
	const backParams = new URLSearchParams();
	if (group) backParams.set("group", group.id);
	if (entry.dueDate) {
		backParams.set("month", entry.dueDate.slice(0, 7));
		backParams.set("day", entry.dueDate);
	}
	const back = `/agenda${backParams.size ? `?${backParams.toString()}` : ""}`;
	const body = `
<div class="page-head">
  <div>
    <h1>${entry.personal ? "Entrada personal" : "Entrada de la agenda"}</h1>
    <p class="muted">${group ? `<a href="${back}">${esc(group.name)}</a> · ` : ""}${esc(entry.subject)}${entry.personal ? " · solo tú puedes verla" : ""}</p>
  </div>
  <div class="actions"><a class="small" href="${back}">Volver a la agenda</a></div>
</div>
<ul class="agenda-list">${agendaItem(entry, {
		today,
		memberCount,
		returnTo: returnTo || `/agenda/e/${entry.slug}`,
		deleteTo: back,
	})}</ul>
`;
	return shell("Entrada de la agenda · Proxy Web", body, { user, topbar: topbar(user), wide: true });
}

export function agendaAdminPage({
	user,
	groups = [],
	canPickGroup = true,
	entries = [],
	filters = {},
	subjects = [],
	notice = "",
	error = "",
	importResult = null,
} = {}) {
	const groupsById = new Map(groups.map((group) => [group.id, group.name]));
	const rows = entries
		.map(
			(entry) => `<tr>
      <td class="mono">${esc(entry.dueDate)}${entry.dueTime ? ` · ${esc(entry.dueTime)}` : ""}</td>
      <td>${groupsById.has(entry.groupId) ? `<a href="/agenda?group=${encodeURIComponent(entry.groupId)}">${esc(groupsById.get(entry.groupId))}</a>` : "—"}</td>
      <td><a href="/agenda/e/${encodeURIComponent(entry.slug)}"><strong>${esc(entry.title)}</strong></a><br><span class="muted">${esc(entry.subject)}</span></td>
      <td>${agendaTypeBadge(entry.type)}</td>
      <td>${agendaStatusBadge(entry.status)}</td>
      ${canPickGroup ? `<td>${entry.author ? `${esc(entry.author)}<br><span class="muted">${esc(roleLabel(entry.authorRole))}</span>` : "—"}</td>` : ""}
      <td class="num">${entry.doneable ? esc(entry.done) : "—"}</td>
      <td>${entry.reports ? `<details><summary>${esc(entry.reports)} aviso${entry.reports === 1 ? "" : "s"}</summary><ul>${entry.reportList.map((report) => `<li><strong>${esc(report.username || "Anónimo")}</strong>: ${esc(report.reason)}</li>`).join("")}</ul></details>` : "—"}</td>
      <td class="actions">
        ${
					entry.canVerify
						? `<form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/verify"><input type="hidden" name="next" value="/admin/agenda"><button class="small" type="submit">Fiable</button></form>`
						: ""
				}
        <form method="post" action="/api/agenda/${encodeURIComponent(entry.id)}/delete" onsubmit="return confirm('¿Eliminar esta entrada?')"><input type="hidden" name="next" value="/admin/agenda"><button class="small danger" type="submit">Borrar</button></form>
      </td>
    </tr>`,
		)
		.join("");
	const importBox = importResult
		? `<div class="msg ${importResult.errors?.length ? "warn" : "ok"} import-result">
  <p>Importadas ${esc(importResult.created)} · saltadas ${esc(importResult.skipped)} · errores ${esc(importResult.errors?.length || 0)}.</p>
  ${importResult.errors?.length ? `<ul>${importResult.errors.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}
</div>`
		: "";
	const body = `
${adminTabs("agenda", user.role)}
<div class="page-head">
  <div>
    <h1>Agenda del centro</h1>
    <p class="muted">Modera, verifica y limpia las entradas. Para editar el contenido, abre la agenda del grupo.</p>
  </div>
  <div class="actions"><a class="small" href="/agenda">Ver agenda</a><a class="small" href="/agenda/historial${filters.groupId && canPickGroup ? `?group=${encodeURIComponent(filters.groupId)}` : ""}">Historial de borrados</a></div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
${importBox}
<div class="card">
  <form method="get" action="/admin/agenda" class="filter" style="flex-wrap:wrap">
    ${
			canPickGroup
				? `<select name="group" aria-label="Grupo">
      <option value="">Todos los grupos</option>
      ${groups.map((group) => `<option value="${esc(group.id)}"${filters.groupId === group.id ? " selected" : ""}>${esc(group.name)}</option>`).join("")}
    </select>`
				: `<span class="badge">${esc(groups[0]?.name || "Sin grupo")}</span>`
		}
    <select name="status" aria-label="Estado">
      <option value="">Todos los estados</option>
      ${Object.entries(AGENDA_STATUS).map(([key, label]) => `<option value="${esc(key)}"${filters.status === key ? " selected" : ""}>${esc(label)}</option>`).join("")}
    </select>
    <input name="q" value="${esc(filters.query)}" placeholder="Buscar título, asignatura…" aria-label="Buscar">
    <button class="small" type="submit">Filtrar</button>
    <a href="/admin/agenda">Quitar filtros</a>
  </form>
</div>
<div class="card">
  <h2>Asignaturas</h2>
  <p class="muted">Añade, renombra o elimina asignaturas de la agenda.</p>
  <form method="post" action="/api/admin/agenda/subjects" class="filter" style="margin-bottom:10px">
    <input name="name" maxlength="40" placeholder="Nueva asignatura" required>
    <button class="small primary" type="submit">Añadir</button>
  </form>
  ${subjects.length
		? `<div class="agenda-subjects-list">${subjects.map((subject) => `<div class="agenda-subject-row">
    <form method="post" action="/api/admin/agenda/subjects/rename" class="agenda-subject-rename">
      <input type="hidden" name="oldName" value="${esc(subject)}">
      <input name="newName" value="${esc(subject)}" maxlength="40" required>
      <button class="small" type="submit">Renombrar</button>
    </form>
    <form method="post" action="/api/admin/agenda/subjects/delete" onsubmit="return confirm('¿Eliminar esta asignatura?')">
      <input type="hidden" name="name" value="${esc(subject)}">
      <button class="small danger" type="submit">Eliminar</button>
    </form>
  </div>`).join("")}</div>`
		: '<p class="muted">No hay asignaturas guardadas.</p>'}
</div>
<div class="card">
  <h2>Entradas (${esc(entries.length)})</h2>
  <div class="table-wrap">
    <table class="table agenda-admin-table">
      <thead><tr><th>Fecha</th><th>Grupo</th><th>Título</th><th>Tipo</th><th>Estado</th>${canPickGroup ? "<th>Autor</th>" : ""}<th class="num">Hecho</th><th>Avisos</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="${canPickGroup ? 9 : 8}" class="empty">No hay entradas.</td></tr>`}</tbody>
    </table>
  </div>
</div>
${canPickGroup ? `<div class="card">
  <details class="agenda-new">
    <summary>Importar CSV</summary>
    <p class="hint">Una línea por entrada: <code>grupo;asignatura;título;tipo;fecha;hora;notas;enlace</code>. La cabecera es opcional. Tipo: tarea, examen, trabajo o aviso. Fecha: 2026-12-03 o 03/12/2026.</p>
    <form method="post" action="/api/admin/agenda/import">
      <label for="agenda-csv">CSV</label>
      <textarea id="agenda-csv" name="csv" rows="8" placeholder="2nA;Matemáticas;Ejercicios tema 4;tarea;2026-12-03;;Página 45;https://…" required></textarea>
      <div class="actions"><button class="primary" type="submit">Importar</button></div>
    </form>
    <div class="actions" style="margin-top:10px">
      <a class="small" href="/admin/agenda.csv">Exportar CSV</a>
    </div>
  </details>
</div>` : `<div class="card"><a class="small" href="/admin/agenda.csv">Exportar CSV de mi grupo</a></div>`}`;
	return shell("Agenda del centro · Proxy Web", body, { user, topbar: topbar(user), wide: true });
}

function gameValueLabel(game, value) {
	if (game?.metric === "none") return "—";
	const number = Number(value);
	if (!Number.isFinite(number)) return "—";
	if (game?.unit === "s") {
		const total = Math.max(0, Math.round(number));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	}
	if (game?.unit === "ms") {
		const total = Math.max(0, Math.round(number));
		const minutes = Math.floor(total / 60000);
		const seconds = Math.floor((total % 60000) / 1000);
		const millis = total % 1000;
		return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
	}
	return `${new Intl.NumberFormat("es-ES").format(Math.round(number))} pts`;
}

function gameMetricHint(game) {
	if (game?.metric === "none") return "Sin puntuación; solo conducir";
	if (game?.unit === "s" || game?.unit === "ms") {
		return game.higherIsBetter ? "Más tiempo, mejor" : "Menos tiempo, mejor";
	}
	return "Más puntos, mejor";
}

function gameRankingList(rows, game, limit = 10) {
	if (!rows.length) return '<p class="empty">Todavía no hay marcas en este grupo.</p>';
	return `<ol class="game-ranking">${rows
		.slice(0, limit)
		.map(
			(row) => `<li>
  <span class="game-rank">${esc(row.rank)}</span>
  <span class="game-rank-name">${esc(row.username)}</span>
  <span class="game-rank-value">${esc(gameValueLabel(game, row.value))}</span>
</li>`,
		)
		.join("")}</ol>`;
}

export function gamesPage({
	user,
	games = [],
	bests = {},
	rankings = {},
	group = null,
	groups = [],
	canPickGroup = false,
	notice = "",
	error = "",
} = {}) {
	const groupSelector =
		canPickGroup && groups.length
			? `<form method="get" action="/games" class="filter">
  <label for="games-group" class="muted">Grupo</label>
  <select id="games-group" name="group" onchange="this.form.submit()">
    ${groups.map((item) => `<option value="${esc(item.id)}"${group?.id === item.id ? " selected" : ""}>${esc(item.name)}</option>`).join("")}
  </select>
</form>`
			: group
				? `<span class="badge">${esc(group.name)}</span>`
				: "";
	const cards = games
		.map((game) => {
			const best = bests[game.id];
			const top = rankings[game.id] || [];
			const podium = top
				.slice(0, 3)
				.map(
					(row) => `<li><span>${esc(row.username)}</span><strong>${esc(gameValueLabel(game, row.value))}</strong></li>`,
				)
				.join("");
			return `<a class="game-card" href="/games/play/${encodeURIComponent(game.id)}${group ? `?group=${encodeURIComponent(group.id)}` : ""}">
  <img class="game-card-thumb" src="/games/thumbs/${encodeURIComponent(game.id)}.webp" alt="" width="800" height="450" loading="lazy">
  <div class="game-card-top">
    <span class="game-card-tags">${game.tags.map((tag) => `<span>${esc(tag)}</span>`).join("")}</span>
  </div>
  <h2>${esc(game.title)}</h2>
  <p class="game-card-subtitle">${esc(game.subtitle)}</p>
  <p class="game-card-description">${esc(game.description)}</p>
  <div class="game-card-best">
    <span>${game.metric === "none" ? "Juego libre, sin puntuación" : best ? `Tu mejor marca: <strong>${esc(gameValueLabel(game, best.value))}</strong>` : "Todavía no tienes marca"}</span>
    <span class="game-card-play">Jugar</span>
  </div>
  ${
		podium
			? `<div class="game-card-podium"><span>Top del grupo</span><ol>${podium}</ol></div>`
			: ""
	}
</a>`;
		})
		.join("");
	const body = `
<div class="page-head">
  <div>
    <h1>Juegos</h1>
    <p class="muted">Juegos ligeros dentro del panel. Sin anuncios, sin ventanas externas y con ranking de tu grupo.</p>
  </div>
  <div class="actions">
    ${groupSelector}
    <a class="small" href="/games/credits">Créditos</a>
  </div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="game-grid">${cards || '<p class="empty">No hay juegos disponibles.</p>'}</div>`;
	return shell("Juegos · Proxy Web", body, {
		user,
		topbar: topbar(user),
		wide: true,
		head: `<link rel="stylesheet" href="${asset("css/games.css")}">`,
	});
}

export function gamePage({
	user,
	game,
	best = null,
	ranking = [],
	group = null,
	notice = "",
	error = "",
	privateAccess = false,
	concursoAccess = false,
} = {}) {
	if (!game) return "";
	const eaglerClient = game.id === "eaglercraft" || game.id === "eaglercraft-fly";
	const extraParams = [];
	if (eaglerClient && concursoAccess) extraParams.push("concurso=1");
	let gamePath =
		eaglerClient && extraParams.length
			? game.path + (game.path.includes("?") ? "&" : "?") + extraParams.join("&")
			: game.path;

	const rankingHtml = gameRankingList(ranking, game, 10);
	const bestText = best ? gameValueLabel(game, best.value) : "Sin marca";
	const scoreless = game.metric === "none";
	const sidePanel = scoreless
		? `<div class="card">
      <h2>Juego libre</h2>
      <p class="muted">Este juego no tiene puntuación ni ranking. Juega y disfruta.</p>
      <p class="hint">${esc(game.controls)}</p>
    </div>`
		: `<div class="card">
      <h2>Tu mejor marca</h2>
      <p class="game-big-value" id="game-best-value">${esc(bestText)}</p>
      <p class="hint">${esc(gameMetricHint(game))}</p>
    </div>
    <div class="card">
      <h2>Ranking${group ? ` · ${esc(group.name)}` : ""}</h2>
      <div id="game-ranking">${rankingHtml}</div>
    </div>`;
	const body = `
<div class="page-head game-page-head">
  <div>
    <p class="muted"><a href="/games">← Todos los juegos</a></p>
    <h1>${esc(game.title)}</h1>
    <p class="muted">${esc(game.subtitle)} · ${esc(gameMetricHint(game))}</p>
  </div>
  <div class="actions">
    <a class="small" href="/games">Volver</a>
  </div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="game-layout">
  <div class="game-main">
    <div class="game-stage" id="game-stage">
      <div class="game-frame-wrap" id="game-frame-wrap" style="aspect-ratio:${esc(game.aspect)}">
        <iframe
          id="game-frame"
          data-glisse-backdrop
          src="${esc(gamePath)}"
          title="${esc(game.title)}"
          tabindex="0"
          allow="autoplay; fullscreen; gamepad; clipboard-write; microphone"
          allowfullscreen
          referrerpolicy="no-referrer"
        ></iframe>
        <div class="game-frame-loading" id="game-frame-loading"><span class="spinner" aria-hidden="true"></span><span>Cargando juego…</span></div>
        <button class="touch-toggle" id="touch-toggle" type="button" hidden aria-label="Mostrar controles táctiles">🎮</button>
        <div class="touch-pad" id="touch-pad" hidden aria-label="Controles táctiles">
          <div class="touch-dpad" aria-label="Dirección">
            <button type="button" class="touch-key up" data-key="ArrowUp" aria-label="Arriba">▲</button>
            <button type="button" class="touch-key left" data-key="ArrowLeft" aria-label="Izquierda">◀</button>
            <button type="button" class="touch-key down" data-key="ArrowDown" aria-label="Abajo">▼</button>
            <button type="button" class="touch-key right" data-key="ArrowRight" aria-label="Derecha">▶</button>
          </div>
          <div class="touch-actions" aria-label="Acciones">
            <button type="button" class="touch-key act" data-key="Space" aria-label="Acción">A</button>
            <button type="button" class="touch-key act" data-key="ShiftLeft" aria-label="Nitro o turbo">B</button>
            <button type="button" class="touch-key act" data-key="Enter" aria-label="Empezar">⏎</button>
            <button type="button" class="touch-key act" data-key="Escape" aria-label="Menú o pausa">Esc</button>
          </div>
        </div>
      </div>
    </div>
    <div class="game-controls">
      <button type="button" class="small" id="game-restart">Reiniciar</button>
      <button type="button" class="small" id="game-fullscreen">Pantalla completa</button>
      ${eaglerClient ? '<button type="button" class="small" id="game-save">Guardar mundo</button><button type="button" class="small" id="game-force-save" hidden>Sobrescribir</button><button type="button" class="small" id="game-reload-save" hidden>Recargar del servidor</button><span class="hint" id="game-save-status" role="status"></span>' : ""}
      <span class="hint">${esc(game.controls)}</span>
    </div>
    <p class="hint">${esc(game.scoreHint || "La marca se guarda al terminar la partida.")} Si el juego no responde, reinícialo. Si el teclado no funciona, haz clic dentro del juego. Esc abre el menú del juego; Esc dos veces sale de pantalla completa.</p>
  </div>
  <aside class="game-side">
    ${sidePanel}
    <div class="card game-credits-mini">
      <p class="muted">${esc(game.title)} · ${esc(game.author)} · ${esc(game.license)}</p>
      <a class="small" href="/games/credits">Ver créditos</a>
    </div>
  </aside>
</div>
<p class="msg" id="game-status" role="status"></p>
<script>
(() => {
	const gameId = ${JSON.stringify(game.id)};
	const unit = ${JSON.stringify(game.unit)};
	const scoreless = ${JSON.stringify(scoreless)};
	const frame = document.getElementById("game-frame");
	const wrap = document.getElementById("game-frame-wrap");
	const stage = document.getElementById("game-stage");
	const loading = document.getElementById("game-frame-loading");
	const status = document.getElementById("game-status");
	const bestValue = document.getElementById("game-best-value");
	const rankingBox = document.getElementById("game-ranking");
	const restart = document.getElementById("game-restart");
	const fullscreen = document.getElementById("game-fullscreen");
	const saveButton = document.getElementById("game-save");
	const saveStatus = document.getElementById("game-save-status");
	const forceSaveButton = document.getElementById("game-force-save");
	const reloadSaveButton = document.getElementById("game-reload-save");
	const privateListButton = document.getElementById("game-private-list");
	const privateShareButton = document.getElementById("game-private-share");
	const privateUnshareButton = document.getElementById("game-private-unshare");
	const privateWorldSelect = document.getElementById("game-private-world");
	const privateStatus = document.getElementById("game-private-status");
	const showSaveActions = (force, reload) => {
		if (forceSaveButton) forceSaveButton.hidden = !force;
		if (reloadSaveButton) reloadSaveButton.hidden = !reload;
	};
	let saveIslandActive = false;
	const saveIsland = (tone, title, description = "", extra = {}) => {
		const app = window.ProxyIsland;
		if (!app) return;
		const payload = { id: "eagler-save", title, description, ...extra };
		if (!saveIslandActive) {
			app.loading({
				...payload,
				onDismiss: () => {
					saveIslandActive = false;
				},
			});
			saveIslandActive = true;
			if (tone === "loading") return;
		}
		app.update("eagler-save", { type: tone, ...payload });
	};
	if (!frame) return;

	// Si el juego pide pantalla completa desde dentro del iframe (Eaglercraft,
	// por ejemplo), se redirige al contenedor para que el pánico y la isla
	// sigan visibles. Solo funciona en iframes del mismo origen.
	const patchFrameFullscreen = () => {
		const win = frame.contentWindow;
		if (!win) return;
		try {
			const proto = win.Element.prototype;
			if (proto.__iniciFullscreenPatched) return;
			proto.__iniciFullscreenPatched = true;
			const request = () => {
				if (document.fullscreenElement) return Promise.resolve();
				return wrap.requestFullscreen
					? wrap.requestFullscreen().catch(() => {})
					: Promise.resolve();
			};
			for (const name of [
				"requestFullscreen",
				"webkitRequestFullscreen",
				"mozRequestFullScreen",
				"msRequestFullscreen",
			]) {
				if (typeof proto[name] === "function") proto[name] = request;
			}
			const docProto = win.Document.prototype;
			const exit = () => {
				if (!document.fullscreenElement) return Promise.resolve();
				return document.exitFullscreen
					? document.exitFullscreen().catch(() => {})
					: Promise.resolve();
			};
			for (const name of [
				"exitFullscreen",
				"webkitExitFullscreen",
				"mozCancelFullScreen",
				"msExitFullscreen",
			]) {
				if (typeof docProto[name] === "function") docProto[name] = exit;
			}
			for (const name of [
				"fullscreenElement",
				"webkitFullscreenElement",
				"mozFullScreenElement",
				"msFullscreenElement",
			]) {
				try {
					Object.defineProperty(docProto, name, {
						configurable: true,
						get() {
							return document.fullscreenElement ? win.document.documentElement : null;
						},
					});
				} catch {}
			}
			for (const name of [
				"fullscreenEnabled",
				"webkitFullscreenEnabled",
				"mozFullScreenEnabled",
				"msFullscreenEnabled",
			]) {
				try {
					Object.defineProperty(docProto, name, {
						configurable: true,
						get() {
							return true;
						},
					});
				} catch {}
			}
		} catch {}
	};
	frame.addEventListener("load", patchFrameFullscreen);
	patchFrameFullscreen();
	document.addEventListener("fullscreenchange", () => {
		try {
			const win = frame.contentWindow;
			const doc = frame.contentDocument;
			if (!win || !doc) return;
			doc.dispatchEvent(new win.Event("fullscreenchange", { bubbles: true }));
		} catch {}
	});

	// Teclado táctil genérico: los juegos siguen siendo los originales, pero
	// reciben eventos de teclado como si se pulsara un teclado físico.
	const touchPad = document.getElementById("touch-pad");
	const touchToggle = document.getElementById("touch-toggle");
	const keyInfo = {
		ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
		ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
		ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
		ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
		Space: { key: " ", code: "Space", keyCode: 32 },
		ShiftLeft: { key: "Shift", code: "ShiftLeft", keyCode: 16 },
		Enter: { key: "Enter", code: "Enter", keyCode: 13 },
		Escape: { key: "Escape", code: "Escape", keyCode: 27 },
	};
	const heldKeys = new Set();
	const dispatchKey = (type, code) => {
		const info = keyInfo[code];
		const win = frame.contentWindow;
		const doc = frame.contentDocument;
		if (!info || !win || !doc) return;
		let event;
		try {
			event = new win.KeyboardEvent(type, {
				key: info.key,
				code: info.code,
				bubbles: true,
				cancelable: true,
				shiftKey: info.key === "Shift",
			});
		} catch {
			return;
		}
		for (const property of ["keyCode", "which"]) {
			try {
				Object.defineProperty(event, property, { get: () => info.keyCode });
			} catch {}
		}
		try {
			doc.dispatchEvent(event);
		} catch {}
	};

	// Si el iframe pierde el foco, el teclado fisico se quedaria en la pagina
	// padre. Reenviamos las teclas al juego para que WASD, E, F, etc. funcionen
	// aunque el usuario no haya hecho clic dentro del canvas.
	const frameFocused = () => {
		try {
			// Si el iframe es el elemento activo pero su documento no tiene el
			// foco real, las teclas se quedan en la pagina padre. En ese caso
			// hay que reenviarlas.
			return !!frame.contentDocument?.hasFocus();
		} catch {
			return document.activeElement === frame;
		}
	};
	const isTypingTarget = (target) => {
		const tag = target?.tagName;
		return tag === "INPUT" || tag === "TEXTAREA" || !!target?.isContentEditable;
	};
	const forwardableKey = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return false;
		return !["Tab", "F5", "F11", "F12"].includes(event.key);
	};
	const forwardKey = (type, event) => {
		const win = frame.contentWindow;
		const doc = frame.contentDocument;
		if (!win || !doc) return false;
		try {
			const forwarded = new win.KeyboardEvent(type, {
				key: event.key,
				code: event.code,
				location: event.location,
				ctrlKey: event.ctrlKey,
				shiftKey: event.shiftKey,
				altKey: event.altKey,
				metaKey: event.metaKey,
				repeat: event.repeat,
				bubbles: true,
				cancelable: true,
			});
			for (const property of ["keyCode", "which", "charCode"]) {
				try {
					Object.defineProperty(forwarded, property, {
						get: () => event[property],
					});
				} catch {}
			}
			try {
				forwarded.__iniciForwarded = true;
			} catch {}
			return doc.dispatchEvent(forwarded);
		} catch {
			return false;
		}
	};
	window.addEventListener("keydown", (event) => {
		if (frameFocused() || isTypingTarget(event.target) || !forwardableKey(event)) return;
		if (event.key === "Escape") handleEscape();
		if (forwardKey("keydown", event)) {
			event.preventDefault();
			event.stopPropagation();
		}
	}, true);
	window.addEventListener("keyup", (event) => {
		if (frameFocused() || isTypingTarget(event.target) || !forwardableKey(event)) return;
		if (forwardKey("keyup", event)) {
			event.preventDefault();
			event.stopPropagation();
		}
	}, true);

	let lastRealEscape = 0;
	let lastInputAt = 0;
	let escapeAt = 0;
	let escapeCount = 0;
	const exitFullscreen = () => {
		try {
			if (document.fullscreenElement) {
				document.exitFullscreen?.().catch(() => {});
			}
		} catch {}
	};
	const handleEscape = () => {
		const now = Date.now();
		if (now - escapeAt < 150) return;
		if (now - escapeAt > 1800) escapeCount = 0;
		escapeAt = now;
		escapeCount += 1;
		if (escapeCount >= 2) {
			escapeCount = 0;
			exitFullscreen();
		}
	};

	window.addEventListener("message", (event) => {
		if (event.origin !== location.origin) return;
		if (event.data && event.data.type === "inici-game-escape") handleEscape();
	});

	const releaseTouchKeys = () => {
		for (const code of heldKeys) dispatchKey("keyup", code);
		heldKeys.clear();
		for (const button of touchPad.querySelectorAll(".touch-key.active")) {
			button.classList.remove("active");
		}
	};
	const setTouchVisible = (visible) => {
		if (!touchPad || !touchToggle) return;
		touchPad.hidden = !visible;
		touchToggle.textContent = visible ? "×" : "🎮";
		touchToggle.setAttribute(
			"aria-label",
			visible ? "Ocultar controles táctiles" : "Mostrar controles táctiles",
		);
	};
	// Detecta pantallas táctiles de verdad: puntero grueso (móvil/tablet),
	// cualquier puntero táctil (portátil convertible) o eventos touch.
	let touchDetected =
		window.matchMedia?.("(pointer: coarse)").matches ||
		window.matchMedia?.("(any-pointer: coarse)").matches ||
		"ontouchstart" in window ||
		(navigator.maxTouchPoints || 0) > 0;
	const showTouchControls = () => {
		if (!touchDetected || !touchPad || !touchToggle) return;
		touchToggle.hidden = false;
		let preferred = null;
		try { preferred = localStorage.getItem("game-touch-pad"); } catch {}
		setTouchVisible(preferred !== "0");
	};
	if (touchDetected) showTouchControls();
	window.addEventListener("touchstart", () => {
		touchDetected = true;
		showTouchControls();
	}, { once: true, passive: true });
	touchToggle?.addEventListener("click", () => {
		const visible = touchPad.hidden;
		setTouchVisible(visible);
		try { localStorage.setItem("game-touch-pad", visible ? "1" : "0"); } catch {}
	});
	touchPad?.querySelectorAll("[data-key]").forEach((button) => {
		const code = button.dataset.key;
		const press = (event) => {
			event.preventDefault();
			if (heldKeys.has(code)) return;
			button.setPointerCapture?.(event.pointerId);
			button.classList.add("active");
			heldKeys.add(code);
			dispatchKey("keydown", code);
		};
		const release = (event) => {
			event.preventDefault();
			if (!heldKeys.has(code)) return;
			button.classList.remove("active");
			heldKeys.delete(code);
			dispatchKey("keyup", code);
		};
		button.addEventListener("pointerdown", press);
		button.addEventListener("pointerup", release);
		button.addEventListener("pointercancel", release);
		button.addEventListener("lostpointercapture", release);
	});
	frame.addEventListener("load", releaseTouchKeys);
	window.addEventListener("blur", releaseTouchKeys);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) releaseTouchKeys();
	});

	const formatValue = (value) => {
		const number = Number(value);
		if (!Number.isFinite(number)) return "—";
		if (unit === "s") {
			const total = Math.max(0, Math.round(number));
			return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
		}
		if (unit === "ms") {
			const total = Math.max(0, Math.round(number));
			const minutes = Math.floor(total / 60000);
			const seconds = Math.floor((total % 60000) / 1000);
			const millis = total % 1000;
			return minutes + ":" + String(seconds).padStart(2, "0") + "." + String(millis).padStart(3, "0");
		}
		return new Intl.NumberFormat("es-ES").format(Math.round(number)) + " pts";
	};
	const renderRanking = (rows) => {
		if (!rankingBox) return;
		if (!Array.isArray(rows) || !rows.length) {
			rankingBox.innerHTML = '<p class="empty">Todavía no hay marcas en este grupo.</p>';
			return;
		}
		const list = document.createElement("ol");
		list.className = "game-ranking";
		for (const row of rows.slice(0, 10)) {
			const item = document.createElement("li");
			const rank = document.createElement("span");
			rank.className = "game-rank";
			rank.textContent = String(row.rank);
			const name = document.createElement("span");
			name.className = "game-rank-name";
			name.textContent = row.username;
			const value = document.createElement("span");
			value.className = "game-rank-value";
			value.textContent = formatValue(row.value);
			item.append(rank, name, value);
			list.appendChild(item);
		}
		rankingBox.replaceChildren(list);
	};
	frame.addEventListener("load", () => {
		if (loading) loading.hidden = true;
		try {
			frame.contentDocument?.addEventListener("pointerdown", () => {
				lastInputAt = Date.now();
				try { frame.focus(); } catch {}
			});
			const doc = frame.contentDocument;
			const win = frame.contentWindow;
			doc?.addEventListener("keydown", (event) => {
				lastInputAt = Date.now();
				if (event.key !== "Escape" || event.__iniciForwarded) return;
				lastRealEscape = Date.now();
				try {
					window.parent.postMessage({ type: "inici-game-escape" }, location.origin);
				} catch {}
			}, true);
			if (doc && win) {
				let wasLocked = !!doc.pointerLockElement;
				doc.addEventListener("pointerlockchange", () => {
					const locked = !!doc.pointerLockElement;
					// Chrome/Firefox suelen consumir Esc para salir del pointer
					// lock. Si no llego el keydown, se lo mandamos al juego.
					if (
						wasLocked &&
						!locked &&
						Date.now() - lastRealEscape > 500 &&
						Date.now() - lastInputAt > 800
					) {
						try {
							const down = new win.KeyboardEvent("keydown", {
								key: "Escape",
								code: "Escape",
								bubbles: true,
								cancelable: true,
							});
							for (const property of ["keyCode", "which"]) {
								try {
									Object.defineProperty(down, property, { get: () => 27 });
								} catch {}
							}
							down.__iniciForwarded = true;
							doc.dispatchEvent(down);
							const up = new win.KeyboardEvent("keyup", {
								key: "Escape",
								code: "Escape",
								bubbles: true,
								cancelable: true,
							});
							for (const property of ["keyCode", "which"]) {
								try {
									Object.defineProperty(up, property, { get: () => 27 });
								} catch {}
							}
							up.__iniciForwarded = true;
							doc.dispatchEvent(up);
						} catch {}
						handleEscape();
					}
					wasLocked = locked;
				});
			}
		} catch {}
		try { frame.focus(); } catch {}
		setTimeout(() => { try { frame.focus(); } catch {} }, 250);
	});
	restart?.addEventListener("click", () => {
		if (loading) loading.hidden = false;
		frame.src = frame.src;
	});
	const updateFullscreenLabel = () => {
		if (!fullscreen) return;
		fullscreen.textContent = document.fullscreenElement ? "Salir de pantalla completa" : "Pantalla completa";
	};
	document.addEventListener("fullscreenchange", updateFullscreenLabel);
	fullscreen?.addEventListener("click", async () => {
		try {
			if (!document.fullscreenElement) await wrap.requestFullscreen();
			else await document.exitFullscreen();
		} catch {}
		updateFullscreenLabel();
	});
	saveButton?.addEventListener("click", () => {
		if (saveStatus) saveStatus.textContent = "Guardando mundo...";
		saveIsland("loading", "Guardando mundo…");
		try {
			const cloud = frame.contentWindow?.__eaglercraftCloud;
			if (cloud && typeof cloud.upload === "function") {
				cloud.upload(true);
			} else if (saveStatus) {
				saveStatus.textContent = "El juego aún no está listo.";
			}
		} catch {
			if (saveStatus) saveStatus.textContent = "No se pudo guardar el mundo.";
		}
	});
	forceSaveButton?.addEventListener("click", () => {
		const cloud = frame.contentWindow?.__eaglercraftCloud;
		if (!cloud || typeof cloud.upload !== "function") return;
		if (
			!window.confirm(
				"Vas a sobrescribir la versión del servidor con la de este dispositivo. ¿Continuar?",
			)
		) {
			return;
		}
		if (saveStatus) saveStatus.textContent = "Sobrescribiendo la versión del servidor...";
		saveIsland("loading", "Sobrescribiendo el servidor…");
		showSaveActions(false, false);
		cloud.upload(true, { force: true });
	});
	reloadSaveButton?.addEventListener("click", () => {
		if (saveStatus) saveStatus.textContent = "Recargando desde el servidor...";
		saveIsland("info", "Recargando desde el servidor…", "", { duration: 4000 });
		showSaveActions(false, false);
		const cloud = frame.contentWindow?.__eaglercraftCloud;
		if (cloud && typeof cloud.reloadFromServer === "function") cloud.reloadFromServer();
		else frame.src = frame.src;
	});
	const updatePrivateAccess = async (action) => {
		const label = action === "share" ? "dar acceso" : "quitar acceso";
		const username = window.prompt("Usuario del proxy al que " + label + ":");
		if (!username || !username.trim()) return;
		const world = privateWorldSelect ? privateWorldSelect.value : "";
		if (action === "share" && !world) {
			if (privateStatus) privateStatus.textContent = "No hay ningún mundo guardado para compartir. Pulsa Guardar mundo primero.";
			return;
		}
		if (privateStatus) privateStatus.textContent = action === "share" ? "Dando acceso y sincronizando el mundo..." : "Quitando acceso...";
		try {
			const payload = { username: username.trim() };
			if (action === "share") payload.world = world;
			const response = await fetch("/api/eaglercraft/private/" + action, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload),
			});
			const data = await response.json().catch(() => ({}));
			if (!response.ok) {
				if (privateStatus) {
					privateStatus.textContent =
						data.error === "unknown-user"
							? "Ese usuario del proxy no existe."
							: data.error === "world-required"
								? "Selecciona un mundo."
								: data.error === "sync-failed"
									? "No se pudo sincronizar el mundo: " + (data.message || "error")
									: "No se pudo actualizar el acceso.";
				}
				return;
			}
			if (privateStatus) {
				privateStatus.textContent =
					action === "share"
						? "Acceso concedido a " +
							username.trim() +
							" para el mundo " +
							(data.world || world) +
							". El servidor se está reiniciando con tu mundo; espera unos segundos."
						: "Acceso retirado a " + username.trim() + ". Con acceso: " + data.users.join(", ");
			}
		} catch {
			if (privateStatus) privateStatus.textContent = "No se pudo conectar con el servidor.";
		}
	};
	const loadPrivateWorlds = async () => {
		if (!privateWorldSelect) return;
		try {
			const response = await fetch("/api/eaglercraft/private/worlds", { cache: "no-store" });
			const data = await response.json().catch(() => ({}));
			privateWorldSelect.innerHTML = "";
			const worlds = Array.isArray(data.worlds) ? data.worlds : [];
			if (!worlds.length) {
				const option = document.createElement("option");
				option.value = "";
				option.textContent = "Sin mundos guardados";
				privateWorldSelect.appendChild(option);
				return;
			}
			for (const world of worlds) {
				const option = document.createElement("option");
				option.value = world.name;
				option.textContent = world.name + " (" + world.files + " archivos)";
				privateWorldSelect.appendChild(option);
			}
		} catch {}
	};
	loadPrivateWorlds();
	privateShareButton?.addEventListener("click", () => updatePrivateAccess("share"));
	privateUnshareButton?.addEventListener("click", () => updatePrivateAccess("unshare"));
	privateListButton?.addEventListener("click", async () => {
		if (privateStatus) privateStatus.textContent = "Consultando accesos...";
		try {
			const response = await fetch("/api/eaglercraft/private", { cache: "no-store" });
			const data = await response.json().catch(() => ({}));
			if (!response.ok) {
				if (privateStatus) privateStatus.textContent = "No se pudieron consultar los accesos.";
				return;
			}
			if (privateStatus) {
				privateStatus.textContent = "Con acceso: " + (data.users || []).join(", ");
			}
		} catch {
			if (privateStatus) privateStatus.textContent = "No se pudo conectar con el servidor.";
		}
	});
	window.addEventListener("message", (event) => {
		if (event.origin !== location.origin || !saveStatus) return;
		if (!event.data || event.data.type !== "inici-eagler-save") return;
		const at = Number(event.data.at) || 0;
		const time = at
			? new Date(at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
			: "";
		const status = event.data.status;
		if (status === "conflict") {
			const text =
				"Conflicto: otra cuenta o dispositivo guardó cambios." +
				(time ? " Última versión: " + time + "." : "") +
				" Puedes recargar la versión del servidor o sobrescribirla con la de este dispositivo.";
			saveStatus.textContent = text;
			saveIsland("warning", "Conflicto al guardar", text, {
				duration: null,
				button: {
					title: "Ver opciones",
					onClick: () =>
						saveStatus?.scrollIntoView({ behavior: "smooth", block: "center" }),
				},
			});
			showSaveActions(true, true);
			return;
		}
		if (status === "remote") {
			const text =
				"Hay una versión más nueva en el servidor" +
				(time ? " (" + time + ")" : "") +
				". Recarga el mundo para cargarla.";
			saveStatus.textContent = text;
			saveIsland("info", "Versión más nueva", text, {
				duration: null,
				button: {
					title: "Ver opciones",
					onClick: () =>
						saveStatus?.scrollIntoView({ behavior: "smooth", block: "center" }),
				},
			});
			showSaveActions(false, true);
			return;
		}
		if (status === "saved") {
			const text = "Mundo guardado en el servidor" + (time ? " · " + time : "") + ".";
			saveStatus.textContent = text;
			saveIsland("success", "Mundo guardado", time ? "Última versión: " + time : "", {
				duration: 3500,
			});
			showSaveActions(false, false);
			return;
		}
		if (status === "empty") {
			saveStatus.textContent = "No hay ningún mundo que guardar todavía.";
			saveIsland("info", "No hay mundo que guardar", "", { duration: 5000 });
			showSaveActions(false, false);
			return;
		}
		if (status === "error") {
			saveStatus.textContent = "No se pudo guardar el mundo.";
			saveIsland("error", "No se pudo guardar el mundo", "", {
				duration: 6500,
				button: {
					title: "Reintentar",
					onClick: () => saveButton?.click(),
				},
			});
			return;
		}
		saveStatus.textContent = "Guardando mundo...";
		saveIsland("loading", "Guardando mundo…");
	});
	window.addEventListener("message", async (event) => {
		if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
		const data = event.data;
		if (!data || data.type !== "inici-score") return;
		if (scoreless) {
			status.textContent = "Este juego no guarda puntuación.";
			return;
		}
		status.textContent = "Guardando marca…";
		try {
			const response = await fetch("/api/games/" + encodeURIComponent(gameId) + "/score", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ value: data.value, meta: data.meta || {} }),
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				status.textContent = result.error === "value" ? "La marca no es válida." : "No se pudo guardar la marca.";
				return;
			}
			if (bestValue) bestValue.textContent = formatValue(result.best);
			renderRanking(result.ranking);
			const place = result.rank ? " Puesto " + result.rank + " de " + result.total + "." : "";
			status.textContent = result.improved
				? "¡Nueva mejor marca!" + place
				: "Marca recibida. No mejora tu récord." + place;
		} catch {
			status.textContent = "No se pudo guardar la marca.";
		}
	});
})();
</script>`;
	return shell(`${game.title} · Juegos`, body, {
		user,
		topbar: topbar(user),
		wide: true,
		head: `<link rel="stylesheet" href="${asset("css/games.css")}">`,
	});
}

export function gamesCreditsPage({ user, games = [] } = {}) {
	const rows = games
		.map(
			(game) => `<tr>
  <td><strong>${esc(game.title)}</strong><br><span class="muted">${esc(game.subtitle)}</span></td>
  <td>${esc(game.author)}</td>
  <td><span class="badge">${esc(game.license)}</span></td>
  <td><a class="small" href="${esc(game.source)}" target="_blank" rel="noopener noreferrer">Código original</a></td>
</tr>`,
		)
		.join("");
	const body = `
<div class="page-head">
  <div>
    <p class="muted"><a href="/games">← Juegos</a></p>
    <h1>Créditos de los juegos</h1>
    <p class="muted">Juegos open source autoalojados. Cada uno conserva su licencia y su autoría.</p>
  </div>
</div>
<div class="card">
  <div class="table-wrap">
    <table class="table">
      <thead><tr><th>Juego</th><th>Autor</th><th>Licencia</th><th>Fuente</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
<p class="hint">Las adaptaciones de puntuación y el alojamiento dentro de Inici no cambian la autoría original.</p>`;
	return shell("Créditos de juegos · Proxy Web", body, {
		user,
		topbar: topbar(user),
		wide: true,
		head: `<link rel="stylesheet" href="${asset("css/games.css")}">`,
	});
}

export function bookmarksPage({ user, bookmarks = [], notice = "", error = "" } = {}) {
	const rows = bookmarks
		.map(
			(b) => `<div class="user">
  <div class="user-head">
    <strong>${esc(b.label)}</strong>
    <span class="meta">${esc(fmtDate(b.createdAt))}</span>
  </div>
  <form method="post" action="/api/bookmarks/${encodeURIComponent(b.id)}/update" class="actions" style="margin-bottom:8px">
    <input name="label" value="${esc(b.label)}" maxlength="60" aria-label="Nombre">
    <input name="url" value="${esc(b.url)}" aria-label="URL">
    <button class="small" type="submit">Guardar</button>
  </form>
  <div class="actions">
    <a class="small" href="/?goto=${encodeURIComponent(b.url)}">Abrir</a>
    <form method="post" action="/api/bookmarks/${encodeURIComponent(b.id)}/delete" onsubmit="return confirm('¿Eliminar este favorito?')">
      <button class="small danger" type="submit">Eliminar</button>
    </form>
  </div>
</div>`,
		)
		.join("");

	const body = `
<div class="card">
  <h1>Favoritos</h1>
  <p class="muted">Tus enlaces guardados. Aparecen también en la portada.</p>
  <form method="post" action="/api/bookmarks" class="grid">
    <div>
      <label for="bm-label">Nombre</label>
      <input id="bm-label" name="label" maxlength="60" placeholder="Mi favorito">
    </div>
    <div>
      <label for="bm-url">URL</label>
      <input id="bm-url" name="url" placeholder="https://ejemplo.com">
    </div>
    <button class="primary" type="submit" style="grid-column:1/-1">Añadir favorito</button>
  </form>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
</div>
<div class="card">
  <h2>Favoritos (${bookmarks.length})</h2>
  ${rows || '<p class="empty">Todavía no tienes favoritos.</p>'}
</div>`;
	return shell("Favoritos · Proxy Web", body, { user, topbar: topbar(user) });
}

export function historyPage({
	user,
	activity = [],
	total = 0,
	page = 1,
	pages = 1,
	search = "",
	type = "",
	fromDate = "",
	toDate = "",
	canClear = false,
	notice = "",
	error = "",
} = {}) {
	const params = new URLSearchParams();
	if (search) params.set("q", search);
	if (type) params.set("type", type);
	if (fromDate) params.set("from", fromDate);
	if (toDate) params.set("to", toDate);
	const filterQuery = params.toString();
	const pageQuery = filterQuery ? `&${filterQuery}` : "";
	const csvQuery = filterQuery ? `?${filterQuery}` : "";
	const returnParams = new URLSearchParams(params);
	if (page > 1) returnParams.set("page", String(page));
	const returnTo = `/history${returnParams.size ? `?${returnParams.toString()}` : ""}`;
	const items = activity
		.map((e) => {
			const remove =
				canClear && e.id
					? `<form method="post" action="/api/account/history/${encodeURIComponent(e.id)}/delete" class="entry-delete" onsubmit="return confirm('¿Borrar esta entrada del historial?')">
      <input type="hidden" name="next" value="${esc(returnTo)}">
      <button class="small danger" type="submit" title="Borrar esta entrada">Borrar</button>
    </form>`
					: "";
			return `<li>
  <span class="when">${esc(fmtDate(e.at))}</span>
  <span class="what">${activityTarget(e)}</span>
  ${remove}
</li>`;
		})
		.join("");
	const hasFilters = Boolean(search || type || fromDate || toDate);
	const body = `
<div class="card">
  <h1>Mi historial</h1>
  <p class="muted">Direcciones, juegos y búsquedas que has introducido. Total: ${esc(total)}.</p>
  <form method="get" action="/history" class="filter" style="flex-wrap:wrap">
    <input name="q" value="${esc(search)}" placeholder="Buscar en el historial" aria-label="Buscar">
    <label class="muted" for="history-from" style="font-size:12px">Desde</label>
    <input id="history-from" name="from" type="date" value="${esc(fromDate)}" aria-label="Desde">
    <label class="muted" for="history-to" style="font-size:12px">Hasta</label>
    <input id="history-to" name="to" type="date" value="${esc(toDate)}" aria-label="Hasta">
    <select name="type" aria-label="Tipo">
      <option value=""${type ? "" : " selected"}>Todo</option>
      <option value="url"${type === "url" ? " selected" : ""}>Solo webs</option>
      <option value="game"${type === "game" ? " selected" : ""}>Solo juegos</option>
      <option value="search"${type === "search" ? " selected" : ""}>Solo búsquedas</option>
    </select>
    <button class="small" type="submit">Filtrar</button>
    ${hasFilters ? '<a href="/history">Quitar filtros</a>' : ""}
  </form>
  <div class="filter" style="margin-bottom:16px">
    <a class="small" href="/history.csv${csvQuery}">Exportar CSV</a>
    ${canClear ? `<form method="post" action="/api/account/history/clear" onsubmit="return confirm('¿Vaciar todo tu historial?')" style="display:inline">
      <button class="small danger" type="submit">Vaciar historial</button>
    </form>` : ""}
  </div>
  ${
		canClear
			? `<details class="card" style="margin-bottom:16px;background:rgba(255,255,255,.015)">
    <summary class="muted" style="cursor:pointer">Borrar solo un rango de fechas</summary>
    <form method="post" action="/api/account/history/delete-range" class="filter" style="margin-top:12px;flex-wrap:wrap" onsubmit="return confirm('¿Borrar el historial de ese rango?')">
      <label class="muted" for="delete-from" style="font-size:12px">Desde</label>
      <input id="delete-from" name="from" type="date" value="${esc(fromDate)}" required>
      <label class="muted" for="delete-to" style="font-size:12px">Hasta</label>
      <input id="delete-to" name="to" type="date" value="${esc(toDate)}" required>
      <button class="small danger" type="submit">Borrar rango</button>
    </form>
  </details>`
			: ""
	}
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${items ? `<ul class="activity">${items}</ul>` : '<p class="empty">No hay resultados.</p>'}
  ${
		pages > 1
			? `<div class="filter" style="margin-top:16px">
    ${page > 1 ? `<a class="small" href="/history?page=${page - 1}${pageQuery}">Anterior</a>` : ""}
    <span class="muted">Página ${page} de ${pages}</span>
    ${page < pages ? `<a class="small" href="/history?page=${page + 1}${pageQuery}">Siguiente</a>` : ""}
  </div>`
			: ""
	}
</div>`;
	return shell("Historial · Proxy Web", body, { user, topbar: topbar(user) });
}

export function chatPage({
	user,
	settings,
	messages = [],
	pinned = [],
	readSeq = 0,
	readSeqs = {},
	hasMore = false,
	latestSeq = 0,
	revision = 0,
	online = 0,
	onlineUsers = [],
	channels = [],
	currentChannel = "general",
	users = [],
	friends = [],
	incomingRequests = [],
	outgoingRequests = [],
	requestableUsers = [],
	canModerate = false,
	canDelete = false,
	notice = "",
	error = "",
} = {}) {
	const current = String(user?.username || "");
	const enabled = !!settings.chatEnabled;
	const chatDisplayTitle =
		settings.chatTitle === "Chat de usuarios" ? "Chat" : settings.chatTitle || "Chat";
	const allowDelete = !!settings.chatAllowUserDelete;
	const userByName = new Map();
	for (const entry of users) {
		userByName.set(String(entry.username).toLowerCase(), entry);
	}
	if (user) userByName.set(String(user.username).toLowerCase(), user);
	const canAddAnyone = user?.role === "creator";
	const dmCandidates = canAddAnyone ? users : friends;
	const returnTo =
		currentChannel === "general"
			? "/chat"
			: `/chat?channel=${encodeURIComponent(currentChannel)}`;
	const entryFor = (name) =>
		userByName.get(String(name).toLowerCase()) || { username: name };
	const incomingEntries = incomingRequests.map(entryFor);
	const outgoingEntries = outgoingRequests.map(entryFor);
	const pendingCount = incomingEntries.length;
	const channelIcon = (channel) =>
		channel.type === "public"
			? "#"
			: channel.type === "class"
				? "C"
				: channel.type === "group"
					? "G"
					: channel.name.slice(0, 1).toUpperCase();
	const channelAvatar = (channel) =>
		channel?.type === "dm" && channel.icon?.url
			? `<img src="${esc(channel.icon.url)}" alt="">`
			: esc(channelIcon(channel));
	const onlineSet = new Set(
		(Array.isArray(onlineUsers) ? onlineUsers : []).map((name) =>
			String(name).toLowerCase(),
		),
	);
	const channelPresence = (channel) => {
		if (!settings.chatShowOnline) return "";
		if (channel.type === "public") {
			return `${onlineSet.size} en línea`;
		}
		if (channel.type === "group" || channel.type === "class") {
			const count = (channel.members || []).filter((member) =>
				onlineSet.has(String(member).toLowerCase()),
			).length;
			return `${count} en línea`;
		}
		if (channel.type === "support") return "bot";
		if (channel.type === "staff") return "staff";
		return onlineSet.has(String(channel.presenceName || channel.name).toLowerCase())
			? "en línea"
			: "desconectado";
	};
	const channelItems = channels
		.filter(
			(channel) =>
				!(
					channel.type === "support" &&
					String(channel.owner || "").toLowerCase() === current.toLowerCase()
				),
		)
		.map((channel) => {
			const special = ["support", "staff", "class", "group"].includes(channel.type);
			return `<button type="button" class="chat-channel-item${special ? " special" : ""}${channel.id === currentChannel ? " active" : ""}" data-channel-id="${esc(channel.id)}" data-channel-type="${esc(channel.type)}">
  <span class="chat-channel-avatar">${channelAvatar(channel)}</span>
  <span class="chat-channel-text"><strong>${esc(channel.name)}</strong><small>${channel.type === "public" ? "Canal público" : channel.type === "class" ? "Grupo de clase" : channel.type === "group" ? "Grupo" : channel.type === "support" ? "Soporte privado" : channel.type === "staff" ? "Canal de staff" : "Privado"}${channelPresence(channel) ? ` · <span class="chat-channel-presence">${esc(channelPresence(channel))}</span>` : ""}</small></span>
  ${channel.unread ? `<span class="chat-unread">${channel.unread > 99 ? "99+" : channel.unread}</span>` : ""}
</button>`;
		})
		.join("");
	const supportSpotlight = `<a class="chat-support-spotlight" href="/chat/soporte">
  ${botAvatar("chat-support-spotlight-icon")}
  <span class="chat-support-spotlight-text"><strong>Soporte</strong><small>Privado · bot</small></span>
  <span class="chat-support-spotlight-badge">BOT</span>
</a>`;
	const currentInfo = channels.find((channel) => channel.id === currentChannel) || channels[0] || { name: "General", type: "public" };
	const currentSpecial = ["support", "staff", "class", "group"].includes(currentInfo.type);
	const canClearSupport =
		currentInfo.type === "support" &&
		String(currentInfo.owner || "").toLowerCase() === current.toLowerCase();
	const canStaffContext =
		isStaffRole(current.role) &&
		currentInfo.type === "support" &&
		!!currentInfo.support?.escalatedTo;
	const channelMeta =
		currentInfo.type === "public"
			? "Canal público"
			: currentInfo.type === "class"
				? `Grupo de clase · ${currentInfo.members?.length || 0} miembros`
				: currentInfo.type === "group"
					? `Grupo · ${currentInfo.members?.length || 0} miembros`
					: currentInfo.type === "support"
						? "Soporte privado · bot"
						: currentInfo.type === "staff"
							? "Canal de staff"
							: "Chat privado";
	const currentAliasTarget =
		currentInfo.type === "dm"
			? currentInfo.aliasTarget ||
				(currentInfo.members || []).find(
					(member) => String(member).toLowerCase() !== current.toLowerCase(),
				) ||
				""
			: "";
	const channelOptions = channels
		.map(
			(channel) =>
				`<option value="${esc(channel.id)}"${channel.id === currentChannel ? " selected" : ""}>${esc(channel.name)}${channel.unread ? ` (${channel.unread})` : ""}</option>`,
		)
		.join("");
	const dmResults = dmCandidates
		.map((entry) => `<button type="button" class="friend-result dm-result" data-dm-user="${esc(entry.username)}" data-dm-name="${esc(entry.username.toLowerCase())}">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span class="friend-name">${esc(entry.username)}</span>
      <span class="badge">Privado</span>
    </button>`)
		.join("");
	const memberOptions = dmCandidates
		.map(
			(entry) => `<label class="chat-member-option" data-member-name="${esc(entry.username.toLowerCase())}">
      <input type="checkbox" name="members" value="${esc(entry.username)}">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span>${esc(entry.username)}</span>
    </label>`,
		)
		.join("");
	const friendResults = requestableUsers
		.map((entry) => `<form method="post" action="/api/friends/request" class="friend-result" data-friend-name="${esc(entry.username.toLowerCase())}">
      <input type="hidden" name="username" value="${esc(entry.username)}">
      <input type="hidden" name="next" value="${esc(returnTo)}">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span class="friend-name">${profileLink(entry.username)}</span>
      <button class="small primary-small" type="submit">Enviar solicitud</button>
    </form>`)
		.join("");
	const friendRows = friends
		.map((entry) => `<div class="friend-row">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span class="friend-name">${profileLink(entry.username)}</span>
      <form method="post" action="/api/friends/remove"><input type="hidden" name="username" value="${esc(entry.username)}"><input type="hidden" name="next" value="${esc(returnTo)}"><button class="small danger" type="submit">Quitar</button></form>
    </div>`)
		.join("");
	const incomingRows = incomingEntries
		.map((entry) => `<div class="friend-row">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span class="friend-name">${profileLink(entry.username)}</span>
      <div class="actions">
        <form method="post" action="/api/friends/accept"><input type="hidden" name="username" value="${esc(entry.username)}"><input type="hidden" name="next" value="${esc(returnTo)}"><button class="small primary-small" type="submit">Aceptar</button></form>
        <form method="post" action="/api/friends/reject"><input type="hidden" name="username" value="${esc(entry.username)}"><input type="hidden" name="next" value="${esc(returnTo)}"><button class="small danger" type="submit">Rechazar</button></form>
      </div>
    </div>`)
		.join("");
	const outgoingRows = outgoingEntries
		.map((entry) => `<div class="friend-row">
      ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
      <span class="friend-name">${profileLink(entry.username)}</span>
      <span class="badge">pendiente</span>
      <form method="post" action="/api/friends/cancel"><input type="hidden" name="username" value="${esc(entry.username)}"><input type="hidden" name="next" value="${esc(returnTo)}"><button class="small" type="submit">Cancelar</button></form>
    </div>`)
		.join("");
	const reactionSet = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
	const formatText = (text) =>
		esc(text).replace(
			/@([A-Za-z0-9._-]{3,32})/g,
			(_match, name) => `<span class="chat-mention">@${esc(name)}</span>`,
		);
	const roleBadge = (role, roles = []) => {
		const list = (Array.isArray(roles) && roles.length ? roles : [role]).filter(
			(value) => value && value !== "user",
		);
		return list
			.map((value) => `<span class="badge role-${esc(value)}">${esc(roleLabel(value))}</span>`)
			.join(" ");
	};
	const seenText = (seen) => {
		if (!seen) return "";
		if (seen.total === 1) return seen.all ? "Visto" : "No visto";
		return seen.count ? `Visto por ${seen.count}` : "No visto";
	};

	const rows = messages
		.map((m, index) => {
			const role = String(m.role || "user");
			const own = String(m.username).toLowerCase() === current.toLowerCase();
			const bot =
				!!m.bot || String(m.username || "").toLowerCase() === "soporte";
			const previous = messages[index - 1];
			const grouped =
				!!previous &&
				String(previous.username).toLowerCase() === String(m.username).toLowerCase() &&
				new Date(m.at).getTime() - new Date(previous.at).getTime() < 5 * 60 * 1000;
			const canDeleteMessage =
				!bot &&
				enabled &&
				(canDelete || (!isStaffRole(user?.role) && allowDelete && own));
			const attachment = m.attachment
				? m.attachment.type?.startsWith("image/")
					? `<a class="chat-attachment" href="/api/chat/files/${esc(m.attachment.id)}" ${chatFileAttrs(m.attachment)} title="Abrir en el chat"><img src="/api/chat/files/${esc(m.attachment.id)}" alt="${esc(m.attachment.name)}" loading="lazy"></a>`
					: m.attachment.type?.startsWith("audio/")
						? audioPlayerMarkup(m.attachment, m)
						: `<a class="chat-attachment file" href="/api/chat/files/${esc(m.attachment.id)}" ${chatFileAttrs(m.attachment)} title="Abrir en el chat">${esc(m.attachment.name)} · ${esc(fmtBytes(m.attachment.size))}</a>`
				: "";
			const poll = m.poll
				? `<div class="chat-poll">${(m.poll.options || [])
						.map((option, index) => {
							const mine = option.votes?.some(
								(vote) => String(vote).toLowerCase() === current.toLowerCase(),
							);
							return `<button type="button" class="chat-poll-option${mine ? " mine" : ""}" data-chat-vote="${index}"><span>${esc(option.text)}</span><b>${option.votes?.length || 0}</b></button>`;
						})
						.join("")}</div>`
				: "";
			const supportOptions =
				Array.isArray(m.support?.options) && m.support.options.length
					? `<div class="chat-support-options" data-support-node="${esc(m.support.node || "")}">${m.support.options
							.map(
								(option) =>
									`<button type="button" class="chat-support-option" data-support-choice="${esc(option.value)}" data-support-label="${esc(option.label)}">${esc(option.label)}</button>`,
							)
							.join("")}</div>`
					: "";
			const ticketStatus = String(m.ticket?.status || "open");
			const ticketFinished =
				ticketStatus === "closed" || ticketStatus === "discarded";
			const ticketStatusLabel =
				ticketStatus === "in_progress"
					? "en curso"
					: ticketStatus === "closed"
						? "cerrado"
						: ticketStatus === "discarded"
							? "descartado"
							: "abierto";
			const ticketActions =
				!m.ticket || ticketFinished
					? ""
					: `<div class="chat-ticket-actions">
    ${m.ticket.supportChannelId ? `<a class="small" href="/chat?channel=${encodeURIComponent(m.ticket.supportChannelId)}">Abrir hilo</a>` : ""}
    ${m.ticket.supportChannelId ? `<button type="button" class="small" data-ticket-context data-channel-id="${esc(m.ticket.supportChannelId)}">Ficha</button>` : ""}
    <button type="button" class="small" data-ticket-action="claim" data-ticket-id="${esc(m.ticket.id)}">En curso</button>
    <button type="button" class="small danger" data-ticket-action="close" data-ticket-id="${esc(m.ticket.id)}">Cerrar y borrar</button>
    <button type="button" class="small danger" data-ticket-action="discard" data-ticket-id="${esc(m.ticket.id)}">Descartar</button>
  </div>`;
			const ticketCard = m.ticket
				? `<div class="chat-ticket" data-ticket-id="${esc(m.ticket.id)}">
  <div class="chat-ticket-head"><strong>Ticket ${esc(m.ticket.id)}</strong><span class="badge ticket-status-${esc(ticketStatus)}">${esc(ticketStatusLabel)}</span></div>
  <p class="chat-ticket-summary">${esc(m.ticket.summary || "")}</p>
  ${ticketActions}
</div>`
				: "";
			const staffReply = m.staffReply
				? `<div class="chat-staff-by">Respondido por <strong>${esc(m.staffReply.by || "")}</strong>${m.staffReply.area ? ` · ${esc(m.staffReply.area)}` : ""}</div>`
				: "";
			const reactions =
				Object.entries(m.reactions || {})
					.filter(([, votes]) => votes?.length)
					.map(
						([emoji, votes]) =>
							`<button type="button" class="chat-reaction${votes.some((v) => String(v).toLowerCase() === current.toLowerCase()) ? " mine" : ""}" data-chat-reaction="${esc(emoji)}">${esc(emoji)} ${votes.length}</button>`,
					)
					.join("");
			const picker = `<details class="chat-reaction-menu"><summary title="Reaccionar" aria-label="Reaccionar">${ICON.smile}</summary><div class="chat-reaction-picker">${reactionSet
				.map(
					(emoji) =>
						`<button type="button" data-chat-react="${esc(emoji)}" aria-label="Reaccionar con ${esc(emoji)}">${esc(emoji)}</button>`,
				)
				.join("")}</div></details>`;
			const replyQuote = m.replyTo
				? `<div class="chat-reply-quote"><strong>@${profileLink(m.replyTo.username, "profile-link", m.replyTo.displayName || m.replyTo.username)}</strong><span>${esc((m.replyTo.text || "").slice(0, 140) || attachmentLabel(m.replyTo.attachment))}</span></div>`
				: "";
			const edited = m.editedAt
				? `<span class="chat-edited" title="Editado ${esc(fmtDate(m.editedAt))}">editado</span>`
				: "";
			const seen = m.seen
				? `<span class="chat-seen${m.seen.all ? "" : " unseen"}">${esc(seenText(m.seen))}</span>`
				: "";
			const pinBadge = m.pinned ? `<span class="chat-pin-badge" title="Mensaje fijado">${ICON.pin}</span>` : "";
			const tools = bot ? "" : `<div class="chat-msg-tools">
        <button type="button" class="chat-tool" data-chat-reply="${esc(m.id)}" title="Responder" aria-label="Responder">${ICON.reply}</button>
        ${m.canEdit ? `<button type="button" class="chat-tool" data-chat-edit="${esc(m.id)}" title="Editar" aria-label="Editar">${ICON.edit}</button>` : ""}
        ${m.canPin ? `<button type="button" class="chat-tool" data-chat-pin="${esc(m.id)}" data-pinned="${m.pinned ? "1" : "0"}" title="${m.pinned ? "Desfijar" : "Fijar"}" aria-label="${m.pinned ? "Desfijar" : "Fijar"}">${ICON.pin}</button>` : ""}
        ${canDeleteMessage ? `<button type="button" class="chat-tool danger" data-chat-delete="${esc(m.id)}" title="Eliminar" aria-label="Eliminar">${ICON.trash}</button>` : ""}
      </div>`;
			const authorHtml =
				own || grouped
					? ""
					: bot
						? `<span class="chat-author chat-bot-author">${esc(m.displayName || "Soporte")}</span><span class="badge bot">BOT</span>`
						: `<a class="chat-author profile-link" href="/u/${encodeURIComponent(m.username)}">${esc(m.displayName || m.username)}</a>`;
			return `<article class="chat-message${own ? " own" : ""}${grouped ? " grouped" : ""}${m.pinned ? " pinned" : ""}${bot ? " bot" : ""}${m.ticket ? " ticket-message" : ""}" data-chat-message data-chat-id="${esc(m.id)}" data-chat-seq="${esc(m.seq)}">
  ${own ? "" : grouped ? '<span class="chat-msg-avatar-spacer"></span>' : bot ? botAvatar() : userAvatar(m.displayName || m.username, m.icon, "chat-msg-avatar", m.role)}
  <div class="chat-bubble">
    ${replyQuote}
    <div class="chat-meta">
      ${authorHtml}
      ${grouped || bot ? "" : roleBadge(role, m.roles)}
      ${concursoChampionFor(m.username) ? '<span class="badge champion-badge">Campeón Torneo Pvp</span>' : ""}
      ${pinBadge}
      <time datetime="${esc(m.at)}">${esc(fmtChatDate(m.at, settings.timezone))}</time>
      ${edited}
      ${seen}
    </div>
    ${m.ticket ? "" : m.text ? `<p class="chat-text">${formatText(m.text)}</p>` : ""}
    ${staffReply}
    ${ticketCard}
    ${supportOptions}
    ${attachment}
    ${m.song && !m.attachment?.song ? songPanelMarkup(m.song, m) : ""}
    ${poll}
    <div class="chat-reactions">${reactions}${picker}</div>
    ${tools}
  </div>
</article>`;
		})
		.join("");

	const pinnedHtml = pinned.length
		? pinned
				.slice(0, 3)
				.map(
					(message) =>
						`<button type="button" class="chat-pin-chip" data-chat-jump="${esc(message.id)}" title="${esc(message.text || "")}">${ICON.pin}<strong>${esc(message.displayName || message.username)}</strong><small>${esc((message.text || "").slice(0, 80) || attachmentLabel(message.attachment))}</small></button>`,
				)
				.join("")
		: "";
	const detailNames = (Array.isArray(currentInfo.members) && currentInfo.members.length
		? currentInfo.members
		: currentInfo.type === "public"
			? onlineUsers
			: [current]
	)
		.map((name) => String(name || ""))
		.filter(Boolean);
	const detailSeen = new Set();
	const detailMembersHtml = detailNames
		.filter((name) => {
			const key = name.toLowerCase();
			if (detailSeen.has(key)) return false;
			detailSeen.add(key);
			return true;
		})
		.map((name) => {
			const entry = entryFor(name);
			const online = onlineSet.has(String(name).toLowerCase());
			return `<div class="chat-member-row">${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}<span>${esc(entry.username)}</span><span class="presence-dot${online ? " online" : ""}" title="${online ? "En línea" : "Desconectado"}"></span></div>`;
		})
		.join("");
	const detailPinsHtml = pinned.length
		? pinned
				.map(
					(message) =>
						`<button type="button" class="chat-detail-pin" data-chat-jump="${esc(message.id)}"><strong>${esc(message.displayName || message.username)}</strong><span>${esc((message.text || "").slice(0, 140) || attachmentLabel(message.attachment))}</span></button>`,
				)
				.join("")
		: '<p class="chat-detail-empty">No hay mensajes fijados en este canal.</p>';
	const body = enabled ? `
<div class="chat-app details-hidden" data-show-online="${settings.chatShowOnline ? "1" : "0"}">
  <button type="button" class="chat-backdrop" id="chat-backdrop" aria-label="Cerrar panel" tabindex="-1"></button>
  <aside class="chat-sidebar">
    <div class="chat-sidebar-head">
      <div class="chat-sidebar-brand"><span class="chat-sidebar-mark">${ICON.chat}</span><div><strong>${esc(chatDisplayTitle)}</strong><small>Canales y mensajes</small></div></div>
      <button type="button" class="chat-sidebar-close" id="chat-sidebar-close" aria-label="Cerrar canales">×</button>
    </div>
    ${supportSpotlight}
    <div class="chat-sidebar-label">Conversaciones</div>
    <div class="chat-channel-list" id="chat-channel-list">${channelItems}</div>
  </aside>
  <section class="chat-main">
    <header class="chat-header">
      <div class="chat-header-info${currentSpecial ? " special" : ""}" data-channel-type="${esc(currentInfo.type)}" data-channel-id="${esc(currentInfo.id || "")}">
        <span class="chat-channel-avatar large${currentSpecial ? " special" : ""}" data-channel-type="${esc(currentInfo.type)}" data-channel-id="${esc(currentInfo.id || "")}">${channelAvatar(currentInfo)}</span>
        <div>
          <h1 id="chat-channel-name">${esc(currentInfo.name)}</h1>
          <p><span id="chat-channel-meta">${esc(channelMeta)}</span></p>
        </div>
      </div>
      <select id="chat-mobile-channel" class="chat-mobile-channel" aria-label="Canal">${channelOptions}</select>
      <div class="chat-header-actions">
        <button class="chat-action chat-sidebar-open-btn" type="button" id="chat-sidebar-open" title="Canales" aria-label="Abrir canales">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Canales</span>
        </button>
        <button class="chat-action" type="button" id="chat-staff-context" title="Historial y herramientas del usuario"${canStaffContext ? "" : " hidden"}>
          ${ICON.users}<span>Ficha</span>
        </button>
        <button class="chat-action" type="button" id="chat-support-clear" title="Borrar esta conversación y empezar de cero"${canClearSupport ? "" : " hidden"}>
          ${ICON.trash}<span>Limpiar</span>
        </button>
        <button class="chat-action" type="button" id="chat-alias-open" title="Poner un apodo privado"${currentInfo.type === "dm" ? "" : " hidden"}>
          ${ICON.edit}<span>Apodo</span>
        </button>
        <button class="chat-action" type="button" id="chat-search-open" title="Buscar mensajes">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Buscar</span>
        </button>
        <button class="chat-action" type="button" id="chat-friends" title="Amigos">
          ${ICON.users}<span>Amigos</span>${pendingCount ? `<b class="friend-badge">${pendingCount}</b>` : ""}
        </button>
        <details class="chat-new-menu">
          <summary class="chat-action chat-new-trigger" title="Crear">${ICON.plus}<span>Nuevo</span></summary>
          <div class="chat-new-list">
            <button type="button" id="chat-new-dm">${ICON.user}<span>Chat privado</span></button>
            <button type="button" id="chat-new-group">${ICON.users}<span>Grupo</span></button>
            <button type="button" id="chat-new-poll">${ICON.poll}<span>Encuesta</span></button>
          </div>
        </details>
        <button class="chat-action chat-details-open-btn" type="button" id="chat-details-open" title="Detalles del canal" aria-label="Abrir detalles del canal">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg><span>Detalles</span>
        </button>
        <a class="chat-action chat-exit" href="/" title="Salir del chat" aria-label="Salir del chat">×</a>
      </div>
    </header>
    ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
    ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
    <p class="msg error" id="chat-error" hidden></p>
    <div class="chat-pinned-bar" id="chat-pinned-bar"${pinned.length ? "" : " hidden"}>
      <span class="chat-pinned-label">${ICON.pin}Fijados</span>
      <div class="chat-pinned-list" id="chat-pinned-list">${pinnedHtml}</div>
    </div>
    <button type="button" class="chat-load-older" id="chat-load-older"${hasMore ? "" : " hidden"}>Mensajes anteriores</button>
    <div class="chat-messages" id="chat-messages"
      data-channel="${esc(currentChannel)}"
      data-support-status="${esc(currentInfo.support?.status || "")}"
      data-support-ai="${settings.supportAiEnabled ? "1" : "0"}"
      data-last-seq="${esc(latestSeq)}"
      data-read-seq="${esc(readSeq)}"
      data-read-seqs="${esc(JSON.stringify(readSeqs))}"
      data-has-more="${hasMore ? "1" : "0"}"
      data-revision="${esc(revision)}"
      data-current-user="${esc(current)}"
      data-max-length="${esc(settings.chatMaxLength)}"
      data-can-moderate="${canModerate ? "1" : "0"}"
      data-allow-delete="${allowDelete ? "1" : "0"}">
      ${rows || '<div class="chat-empty"><span class="chat-empty-icon">${ICON.chat}</span><strong>Todavía no hay mensajes</strong><span>Escribe el primero en este canal.</span></div>'}
    </div>
    <div class="chat-typing" id="chat-typing" hidden></div>
    <div class="chat-context-bar" id="chat-context" hidden>
      <span class="chat-context-label" id="chat-context-label"></span>
      <span class="chat-context-text" id="chat-context-text"></span>
      <button type="button" class="chat-context-cancel" id="chat-context-cancel" aria-label="Cancelar">×</button>
    </div>
    <div class="chat-upload-progress" id="chat-upload-progress" hidden><span id="chat-upload-bar"></span></div>
    <div class="chat-recorder" id="chat-recorder" hidden>
      <span class="chat-rec-dot"></span>
      <span class="chat-rec-time" id="chat-rec-time">0:00</span>
      <div class="chat-rec-wave" id="chat-rec-wave" aria-hidden="true"></div>
      <div class="chat-rec-preview" id="chat-rec-preview" hidden></div>
      <button type="button" class="chat-rec-btn" id="chat-rec-stop">Detener</button>
      <button type="button" class="chat-rec-btn primary" id="chat-rec-send" hidden>Enviar audio</button>
      <button type="button" class="chat-rec-btn danger" id="chat-rec-cancel">Descartar</button>
    </div>
    <form method="post" action="/api/chat/messages" class="chat-composer" id="chat-form" autocomplete="off">
      <input type="hidden" name="channel" id="chat-channel-hidden" value="${esc(currentChannel)}">
      <label class="chat-lyrics-choice" id="chat-lyrics-toggle" hidden>
        <input type="checkbox" id="chat-include-lyrics" checked>
        <span>Incluir letras</span>
      </label>
      <label class="chat-attach" for="chat-file" title="Adjuntar archivo" aria-label="Adjuntar archivo">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
      </label>
      <input id="chat-file" type="file" accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,audio/*" hidden>
      <button type="button" class="chat-attach" id="chat-share-track" title="Compartir pista de Localify" aria-label="Compartir pista de Localify">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
      </button>
      <button type="button" class="chat-attach" id="chat-share-link" title="Compartir enlace" aria-label="Compartir enlace">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
      </button>
      <button type="button" class="chat-mic" id="chat-mic" title="Grabar audio" aria-label="Grabar audio">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1"/><path d="M12 18v4"/><path d="M8 22h8"/></svg>
      </button>
      <div class="chat-compose-input">
        <textarea id="chat-input" name="text" maxlength="${esc(settings.chatMaxLength)}" rows="1" placeholder="Mensaje" aria-label="Mensaje"></textarea>
        <div class="chat-compose-meta"><span id="chat-file-name" class="muted"></span><span class="chat-counter"><span id="chat-counter">0</span>/${esc(settings.chatMaxLength)}</span></div>
      </div>
      <button class="chat-send" type="submit" id="chat-send" title="Enviar" aria-label="Enviar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
      </button>
    </form>
  </section>
  <aside class="chat-details" id="chat-details" aria-label="Detalles del canal">
    <div class="chat-details-head"><strong>Detalles</strong><button type="button" class="chat-details-close" id="chat-details-close" aria-label="Cerrar detalles">×</button></div>
    <div class="chat-details-tabs" role="tablist">
      <button type="button" class="chat-details-tab active" data-details-tab="members" role="tab" aria-selected="true">Miembros (${detailNames.length})</button>
      <button type="button" class="chat-details-tab" data-details-tab="pinned" role="tab" aria-selected="false">Fijados (${pinned.length})</button>
    </div>
    <div class="chat-details-panel active" data-details-panel="members">
      <p class="chat-detail-title">En este canal</p>
      ${detailMembersHtml || '<p class="chat-detail-empty">No hay miembros visibles.</p>'}
    </div>
    <div class="chat-details-panel" data-details-panel="pinned">
      <p class="chat-detail-title">Mensajes fijados</p>
      ${detailPinsHtml}
    </div>
  </aside>
</div>
<dialog id="chat-dm-dialog" class="chat-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Nuevo chat privado</h2>
    <p class="muted">Solo vosotros podréis leer este canal. Solo aparecen tus amigos.</p>
    ${dmResults ? `<div class="friend-search-box">
      <input id="chat-dm-search" type="search" placeholder="Escribe el nombre de la persona…" autocomplete="off" aria-label="Buscar amigo">
      <p class="muted" id="chat-dm-hint">Escribe un nombre para buscar.</p>
      <div id="chat-dm-results" class="friend-results" hidden>${dmResults}</div>
      <p class="muted" id="chat-dm-empty" hidden>No hay amigos que coincidan.</p>
    </div>` : '<p class="muted">No tienes amigos todavía. Añádelos desde el botón Amigos.</p>'}
    <div class="dialog-actions">
      <button class="small" type="button" data-close-dialog>Cancelar</button>
    </div>
  </form>
</dialog>
<dialog id="chat-group-dialog" class="chat-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Nuevo grupo</h2>
    <p class="muted">Elige un nombre y los miembros del grupo.</p>
    <label for="chat-group-name">Nombre</label>
    <input id="chat-group-name" maxlength="40" placeholder="Equipo, amigos…">
    <label for="chat-group-search">Miembros</label>
    <input id="chat-group-search" class="chat-member-search" type="search" placeholder="Buscar usuario…" autocomplete="off">
    <div id="chat-group-members" class="chat-member-picker">${memberOptions || '<span class="muted">Añade amigos para crear un grupo.</span>'}</div>
    <p class="muted" id="chat-group-empty" hidden style="padding:8px 4px">No hay usuarios que coincidan.</p>
    <div class="dialog-actions">
      <button class="small" type="button" data-close-dialog>Cancelar</button>
      <button class="small primary-small" type="button" id="chat-group-create">Crear grupo</button>
    </div>
  </form>
</dialog>
<dialog id="chat-poll-dialog" class="chat-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Nueva encuesta</h2>
    <p class="muted">Añade una pregunta y entre 2 y 6 opciones.</p>
    <label for="chat-poll-question">Pregunta</label>
    <input id="chat-poll-question" maxlength="120" placeholder="¿Qué opción prefieres?">
    <label for="chat-poll-options">Opciones (una por línea)</label>
    <textarea id="chat-poll-options" rows="4" placeholder="Opción 1&#10;Opción 2"></textarea>
    <div class="dialog-actions">
      <button class="small" type="button" data-close-dialog>Cancelar</button>
      <button class="small primary-small" type="button" id="chat-poll-create">Crear encuesta</button>
    </div>
  </form>
</dialog>
<dialog id="chat-alias-dialog" class="chat-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Apodo privado</h2>
    <p class="muted">Solo tú verás este nombre. No cambia el nombre real de la otra persona ni cómo te ve ella a ti.</p>
    <label for="chat-alias-input">Apodo para ${esc(currentAliasTarget || currentInfo.name)}</label>
    <input id="chat-alias-input" maxlength="32" value="${esc(currentInfo.alias || "")}" placeholder="Escribe un apodo…" autocomplete="off">
    <input type="hidden" id="chat-alias-target" value="${esc(currentAliasTarget)}">
    <div class="dialog-actions">
      <button class="small" type="button" id="chat-alias-clear">Quitar apodo</button>
      <button class="small primary-small" type="button" id="chat-alias-save">Guardar apodo</button>
    </div>
  </form>
</dialog>
<dialog id="chat-friends-dialog" class="chat-dialog friend-dialog">
  <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Amigos</h2>
    <p class="muted">Para hablar en privado o crear grupos primero debes ser amigo.</p>
    <h3>Solicitudes recibidas (${incomingEntries.length})</h3>
    <div class="friend-list">${incomingRows || '<p class="muted">No tienes solicitudes pendientes.</p>'}</div>
    <h3>Amigos (${friends.length})</h3>
    <div class="friend-list">${friendRows || '<p class="muted">Todavía no tienes amigos.</p>'}</div>
    <h3>Añadir amigo</h3>
    ${friendResults ? `<div class="friend-search-box">
      <input id="friend-search" type="search" placeholder="Escribe el nombre de la persona…" autocomplete="off" aria-label="Buscar persona">
      <p class="muted" id="friend-search-hint">Escribe un nombre para buscar.</p>
      <div id="friend-results" class="friend-results" hidden>${friendResults}</div>
      <p class="muted" id="friend-search-empty" hidden>No hay usuarios que coincidan.</p>
    </div>` : '<p class="muted">No hay usuarios disponibles para enviar solicitud.</p>'}
    <h3>Solicitudes enviadas (${outgoingEntries.length})</h3>
    <div class="friend-list">${outgoingRows || '<p class="muted">No tienes solicitudes enviadas.</p>'}</div>
</dialog>
<dialog id="chat-staff-context-dialog" class="chat-dialog chat-staff-context-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2 id="chat-staff-context-title">Ficha del usuario</h2>
    <div id="chat-staff-context-body" class="chat-staff-context-body">
      <p class="muted">Cargando…</p>
    </div>
  </form>
</dialog>
<dialog id="chat-search-dialog" class="chat-dialog chat-search-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-close-dialog aria-label="Cerrar">×</button>
    <h2>Buscar mensajes</h2>
    <p class="muted">Busca en todos tus canales o solo en el actual.</p>
    <div class="chat-search-row">
      <input id="chat-search-input" type="search" placeholder="Texto o usuario…" autocomplete="off" aria-label="Buscar mensajes">
      <label class="check"><input type="checkbox" id="chat-search-current"> Solo este canal</label>
    </div>
    <div id="chat-search-results" class="chat-search-results"></div>
  </form>
</dialog>
<script src="${asset("chat.js")}" defer></script>` : `
<div class="card">
  <div class="chat-disabled">
    <p class="muted">El chat está desactivado por la administración.</p>
    ${["admin", "creator"].includes(user?.role) ? '<a class="small" href="/admin/settings">Activar en Ajustes</a>' : '<a class="small" href="/">Volver al proxy</a>'}
  </div>
</div>`;
	return shell(`${chatDisplayTitle} · Proxy Web`, body, {
		user, topbar: topbar(user),
		chatFab: false,
		wide: true,
		full: true,
		head: `<link rel="stylesheet" href="${asset("css/chat.css")}">`,
	});
}

export function statsPage({
	user,
	topHosts = [],
	byUser = [],
	failed = [],
	categories = {},
} = {}) {
	const hostRows = topHosts
		.map(([host, count]) => `<tr><td class="mono">${esc(host)}</td><td>${count}</td></tr>`)
		.join("");
	const userRows = byUser
		.map(([name, count]) => `<tr><td>${esc(name)}</td><td>${count}</td></tr>`)
		.join("");
	const failRows = failed
		.map(([name, count]) => `<tr><td>${esc(name)}</td><td>${count}</td></tr>`)
		.join("");
	const categoryRows = Object.entries(categories)
		.map(
			([name, info]) =>
				`<tr><td>${esc(name)}</td><td>${info.count || 0}</td><td class="mono">${esc(info.updatedAt ? fmtDate(info.updatedAt) : "sin datos")}</td></tr>`,
		)
		.join("");
	return shell(
		"Estadísticas · Administración",
		`${adminTabs("stats", user.role)}
<div class="card">
  <h1>Estadísticas</h1>
  <p class="muted">Resumen simple basado en actividad y auditoría.</p>
  <div class="grid">
    <div>
      <h2>Dominios más visitados</h2>
      ${hostRows ? `<table><tbody>${hostRows}</tbody></table>` : '<p class="empty">Sin datos.</p>'}
    </div>
    <div>
      <h2>Actividad por usuario</h2>
      ${userRows ? `<table><tbody>${userRows}</tbody></table>` : '<p class="empty">Sin datos.</p>'}
    </div>
  </div>
  <div class="grid" style="margin-top:20px">
    <div>
      <h2>Logins fallidos/bloqueados</h2>
      ${failRows ? `<table><tbody>${failRows}</tbody></table>` : '<p class="empty">Sin datos.</p>'}
    </div>
    <div>
      <h2>Categorías</h2>
      <table><tbody>${categoryRows}</tbody></table>
    </div>
  </div>
</div>`,
		{ user, topbar: topbar(user) },
	);
}

export function requestsPage({
	user,
	requests = [],
	status = "pending",
	canManage = false,
} = {}) {
	const rows = requests
		.map(
			(r) => `<tr>
  <td><strong>${esc(r.username)}</strong></td>
  <td class="mono">${esc(r.host)}</td>
  <td>${esc(r.reason || "—")}</td>
  <td class="mono">${esc(fmtDate(r.createdAt))}</td>
  <td><span class="badge${r.status === "pending" ? " blocked" : ""}">${esc(r.status)}</span></td>
  <td>${
		r.status === "pending" && canManage
			? `<div class="actions">
      <form method="post" action="/api/admin/requests/${encodeURIComponent(r.id)}/approve"><button class="small" type="submit">Aprobar</button></form>
      <form method="post" action="/api/admin/requests/${encodeURIComponent(r.id)}/deny"><button class="small danger" type="submit">Denegar</button></form>
    </div>`
			: ""
	}</td>
</tr>`,
		)
		.join("");
	return shell(
		"Solicitudes · Administración",
		`${adminTabs("requests", user.role)}
<div class="card">
  <h1>Solicitudes de desbloqueo</h1>
  <p class="muted">Peticiones de usuarios para acceder a dominios bloqueados. Al aprobar se crea una excepción solo para ese usuario.</p>
  <div class="filter">
    <a class="small${status === "pending" ? " active" : ""}" href="/admin/requests?status=pending">Pendientes</a>
    <a class="small" href="/admin/requests?status=approved">Aprobadas</a>
    <a class="small" href="/admin/requests?status=denied">Denegadas</a>
  </div>
  ${
		rows
			? `<div class="scroll"><table>
    <thead><tr><th>Usuario</th><th>Dominio</th><th>Motivo</th><th>Fecha</th><th>Estado</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`
			: '<p class="empty">No hay solicitudes.</p>'
	}
</div>`,
		{ user, topbar: topbar(user) },
	);
}

export function announcementsPage({
	user,
	announcements = [],
	editing = null,
	notice = "",
	error = "",
} = {}) {
	const okMessages = {
		create: "Anuncio publicado.",
		update: "Anuncio actualizado.",
		delete: "Anuncio eliminado.",
		toggle: "Estado del anuncio actualizado.",
	};
	const errorMessages = {
		empty: "Escribe un título o contenido.",
		notfound: "Anuncio no encontrado.",
		action: "Acción no válida.",
	};
	const noticeText = okMessages[notice] || "";
	const errorText = errorMessages[error] || "";
	const initialJson = JSON.stringify(editing?.html || "").replace(/</g, "\\u003c");
	const items = announcements.length
		? announcements
				.map(
					(item) => {
						const visibility =
							!item.active
								? "Oculto"
								: item.visibleFrom &&
									  new Date(item.visibleFrom).getTime() > Date.now()
									? "Programado"
									: item.visibleUntil &&
										  new Date(item.visibleUntil).getTime() <= Date.now()
										? "Caducado"
										: "Activo";
						return `<article class="ann-admin-item">
  <div class="ann-admin-main">
    <div class="ann-admin-title">
      <strong>${esc(item.title || "Sin título")}</strong>
      <span class="badge${visibility === "Activo" ? " ok" : ""}">${esc(visibility)}</span>
    </div>
    <p class="muted">${esc(item.author || "sistema")} · ${esc(fmtDate(item.createdAt))}${item.visibleFrom ? ` · visible desde ${esc(fmtDate(item.visibleFrom))}` : ""}${item.visibleUntil ? ` · hasta ${esc(fmtDate(item.visibleUntil))}` : ""}</p>
    <div class="ann-admin-preview">${item.html || '<span class="muted">Sin contenido.</span>'}</div>
  </div>
  <div class="ann-admin-actions">
    <a class="small" href="/admin/announcements?edit=${encodeURIComponent(item.id)}">Editar</a>
    <form method="post" action="/api/admin/announcements">
      <input type="hidden" name="action" value="toggle">
      <input type="hidden" name="id" value="${esc(item.id)}">
      <input type="hidden" name="active" value="${item.active ? "0" : "1"}">
      <button class="small" type="submit">${item.active ? "Ocultar" : "Activar"}</button>
    </form>
    <form method="post" action="/api/admin/announcements" onsubmit="return confirm('¿Borrar este anuncio?')">
      <input type="hidden" name="action" value="delete">
      <input type="hidden" name="id" value="${esc(item.id)}">
      <button class="small danger" type="submit">Borrar</button>
    </form>
  </div>
</article>`;
					},
				)
				.join("")
		: '<p class="empty">Todavía no hay anuncios.</p>';
	const form = `<form method="post" action="/api/admin/announcements" class="card ann-form" id="ann-form">
  <input type="hidden" name="action" value="${editing ? "update" : "create"}">
  ${editing ? `<input type="hidden" name="id" value="${esc(editing.id)}">` : ""}
  <div class="ann-form-head">
    <h2>${editing ? "Editar anuncio" : "Nuevo anuncio"}</h2>
    ${editing ? '<a class="small" href="/admin/announcements">Cancelar edición</a>' : ""}
  </div>
  <label for="ann-title">Título</label>
  <input id="ann-title" name="title" maxlength="160" value="${esc(editing?.title || "")}" placeholder="Título del anuncio">
  <label>Contenido</label>
  <div class="ann-toolbar" id="ann-toolbar" role="toolbar" aria-label="Formato del anuncio">
    <button type="button" data-cmd="bold" title="Negrita" aria-label="Negrita"><b>B</b></button>
    <button type="button" data-cmd="italic" title="Cursiva" aria-label="Cursiva"><i>I</i></button>
    <button type="button" data-cmd="underline" title="Subrayado" aria-label="Subrayado"><u>U</u></button>
    <button type="button" data-cmd="strikeThrough" title="Tachado" aria-label="Tachado"><s>S</s></button>
    <span class="ann-toolbar-sep" aria-hidden="true"></span>
    <button type="button" data-cmd="formatBlock" data-value="h2" title="Título grande" aria-label="Título grande">H2</button>
    <button type="button" data-cmd="insertUnorderedList" title="Lista" aria-label="Lista">• Lista</button>
    <button type="button" data-cmd="createLink" title="Enlace" aria-label="Insertar enlace">Enlace</button>
    <button type="button" data-cmd="insertImage" title="Imagen por URL" aria-label="Insertar imagen por URL">Imagen URL</button>
    <button type="button" id="ann-upload" title="Subir imagen" aria-label="Subir imagen">Subir imagen</button>
    <input type="file" id="ann-image" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
    <button type="button" id="ann-upload-audio" title="Subir audio" aria-label="Subir audio">Subir audio</button>
    <input type="file" id="ann-audio" accept="audio/*" hidden>
    <button type="button" data-cmd="removeFormat" title="Quitar formato" aria-label="Quitar formato">Limpiar</button>
  </div>
  <div class="ann-editor" id="ann-editor" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="Escribe el anuncio..."></div>
  <span class="hint" id="ann-upload-status" role="status"></span>
  <textarea name="html" id="ann-html" hidden></textarea>
  <div class="field-grid">
    <div>
      <label for="ann-visible-from">Visible desde</label>
      <input id="ann-visible-from" name="visibleFrom" type="datetime-local" value="${editing?.visibleFrom ? esc(String(editing.visibleFrom).slice(0, 16)) : ""}">
      <span class="hint">Vacío = inmediato.</span>
    </div>
    <div>
      <label for="ann-visible-until">Visible hasta</label>
      <input id="ann-visible-until" name="visibleUntil" type="datetime-local" value="${editing?.visibleUntil ? esc(String(editing.visibleUntil).slice(0, 16)) : ""}">
      <span class="hint">Vacío = sin caducidad.</span>
    </div>
  </div>
  <div class="ann-form-row">
    <label class="check"><input type="checkbox" name="active" value="1"${!editing || editing.active ? " checked" : ""}> Activo</label>
    ${editing ? '<label class="check"><input type="checkbox" name="resetSeen" value="1" checked> Volver a mostrar a todos al guardar</label>' : ""}
  </div>
  <div class="actions">
    <button class="primary" type="submit">${editing ? "Guardar cambios" : "Publicar anuncio"}</button>
  </div>
  <p class="hint">Se muestra una vez a cada persona al entrar. Admite negrita, cursiva, subrayado, listas, enlaces e imágenes por URL o subidas desde tu equipo.</p>
</form>
<script type="application/json" id="ann-initial">${initialJson}</script>
<script>
(() => {
  const editor = document.getElementById("ann-editor");
  const hidden = document.getElementById("ann-html");
  const form = document.getElementById("ann-form");
  const toolbar = document.getElementById("ann-toolbar");
  if (!editor || !hidden || !form) return;
  try {
    const initial = document.getElementById("ann-initial");
    editor.innerHTML = JSON.parse(initial?.textContent || '""');
  } catch {}
  try { document.execCommand("styleWithCSS", false, false); } catch {}
  toolbar?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-cmd]");
    if (!button) return;
    event.preventDefault();
    const cmd = button.dataset.cmd;
    editor.focus();
    if (cmd === "createLink") {
      const url = prompt("URL del enlace (https://...)");
      if (!url) return;
      if (!/^(https?:|mailto:)/i.test(url)) { alert("URL no válida."); return; }
      document.execCommand("createLink", false, url);
    } else if (cmd === "insertImage") {
      const url = prompt("URL directa de la imagen (https://...)");
      if (!url) return;
      if (!/^(https?:|data:image\\/)/i.test(url)) { alert("URL de imagen no válida."); return; }
      document.execCommand("insertImage", false, url);
    } else if (cmd === "formatBlock") {
      document.execCommand("formatBlock", false, button.dataset.value || "p");
    } else {
      document.execCommand(cmd, false, null);
    }
  });
  const uploadButton = document.getElementById("ann-upload");
  const fileInput = document.getElementById("ann-image");
  const uploadStatus = document.getElementById("ann-upload-status");
  uploadButton?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (uploadStatus) uploadStatus.textContent = "Subiendo imagen...";
    window.ProxyIsland?.loading({
      id: "announcement-upload",
      title: "Subiendo imagen",
      description: file.name,
    });
    try {
      const data = new FormData();
      data.append("image", file);
      const response = await fetch("/api/admin/announcements/upload", {
        method: "POST",
        credentials: "same-origin",
        body: data,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        throw new Error(result.message || "No se pudo subir la imagen.");
      }
      editor.focus();
      document.execCommand("insertImage", false, result.url);
      if (uploadStatus) uploadStatus.textContent = "Imagen insertada.";
      window.ProxyIsland?.success("Imagen insertada", {
        id: "announcement-upload",
        duration: 3000,
      });
    } catch (err) {
      if (uploadStatus) uploadStatus.textContent = err.message || "Error al subir la imagen.";
      window.ProxyIsland?.error(err.message || "Error al subir la imagen.", {
        id: "announcement-upload",
        duration: 6500,
      });
    } finally {
      fileInput.value = "";
    }
  });
  const audioButton = document.getElementById("ann-upload-audio");
  const audioInput = document.getElementById("ann-audio");
  audioButton?.addEventListener("click", () => audioInput?.click());
  audioInput?.addEventListener("change", async () => {
    const file = audioInput.files && audioInput.files[0];
    if (!file) return;
    if (uploadStatus) uploadStatus.textContent = "Subiendo audio...";
    window.ProxyIsland?.loading({
      id: "announcement-audio",
      title: "Subiendo audio",
      description: file.name,
    });
    try {
      const data = new FormData();
      data.append("image", file);
      const response = await fetch("/api/admin/announcements/upload", {
        method: "POST",
        credentials: "same-origin",
        body: data,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        throw new Error(result.message || "No se pudo subir el audio.");
      }
      const escaped = (value) =>
        String(value || "").replace(/[&<>"']/g, (char) =>
          ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]),
        );
      const song = result.song || null;
      const title = song?.title || file.name;
      const artist = song?.artist || "";
      const lyricsText = song?.lyrics?.synced?.length
        ? song.lyrics.synced.map((line) => line.text).join("\\n")
        : song?.lyrics?.plain || "";
      let html =
        '<div class="ann-audio"><audio controls preload="metadata" src="' +
        escaped(result.url) +
        '"';
      if (song) {
        html +=
          ' data-song-title="' +
          escaped(title) +
          '" data-song-artist="' +
          escaped(artist) +
          '" data-song-lyrics="' +
          (song.hasLyrics ? "1" : "0") +
          '"';
      }
      html += '></audio>';
      if (lyricsText) {
        html +=
          '<details class="ann-lyrics" open><summary class="ann-lyrics-summary">Letras · ' +
          escaped(artist ? artist + " - " + title : title) +
          '</summary><pre class="ann-lyrics-text">' +
          escaped(lyricsText.slice(0, 20000)) +
          "</pre></details>";
      }
      html += "</div>";
      editor.focus();
      document.execCommand("insertHTML", false, html);
      if (uploadStatus) {
        uploadStatus.textContent = song?.hasLyrics
          ? "Audio y letras insertados."
          : "Audio insertado.";
      }
      window.ProxyIsland?.success(
        song?.hasLyrics ? "Letras encontradas" : "Audio insertado",
        {
          id: "announcement-audio",
          description: (artist ? artist + " - " : "") + title,
          duration: 4000,
        },
      );
    } catch (err) {
      if (uploadStatus) uploadStatus.textContent = err.message || "Error al subir el audio.";
      window.ProxyIsland?.error(err.message || "Error al subir el audio.", {
        id: "announcement-audio",
        duration: 6500,
      });
    } finally {
      audioInput.value = "";
    }
  });
  form.addEventListener("submit", () => {
    hidden.value = editor.innerHTML;
  });
})();
</script>`;
	const body = `<div class="page-head">
  <div>
    <p class="muted"><a href="/admin">← Administración</a></p>
    <h1>Anuncios</h1>
    <p class="muted">Mensajes que cada persona verá una vez al entrar en el panel.</p>
  </div>
</div>
${noticeText ? `<p class="msg ok">${esc(noticeText)}</p>` : ""}
${errorText ? `<p class="msg error">${esc(errorText)}</p>` : ""}
<div class="ann-admin-layout">
  <div class="card ann-admin-list">
    <div class="ann-form-head"><h2>Publicados</h2><span class="muted">${announcements.length}</span></div>
    ${items}
  </div>
  ${form}
</div>`;
	return shell("Anuncios · Administración", body, {
		user,
		topbar: topbar(user),
		wide: true,
	});
}

export function adminPage({
	user,
	users,
	counts = {},
	canManage = false,
	blockTemplates = [],
	groups = [],
	notice = "",
	error = "",
} = {}) {
	const visibleUsers =
		user.role === "creator" ? users : users.filter((entry) => entry.role !== "creator");
	const groupMap = new Map(groups.map((group) => [group.id, group]));
	const groupCounts = new Map();
	for (const entry of visibleUsers) {
		if (entry.group && groupMap.has(entry.group)) {
			groupCounts.set(entry.group, (groupCounts.get(entry.group) || 0) + 1);
		}
	}
	const groupBadge = (id) => {
		const group = groupMap.get(String(id || ""));
		return group ? `<span class="badge group">${esc(group.name)}</span>` : "";
	};
	const groupCourse = (name) => {
		const match = String(name || "").trim().match(/^(.+?)([A-F])$/i);
		return match ? match[1] : "Otros";
	};
	const courseCollator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
	const groupsByCourse = new Map();
	for (const group of groups) {
		const course = groupCourse(group.name);
		if (!groupsByCourse.has(course)) groupsByCourse.set(course, []);
		groupsByCourse.get(course).push(group);
	}
	for (const list of groupsByCourse.values()) {
		list.sort((a, b) => courseCollator.compare(String(a.name), String(b.name)));
	}
	const courses = [...groupsByCourse.keys()].sort((a, b) => {
		if (a === "Otros") return 1;
		if (b === "Otros") return -1;
		return courseCollator.compare(String(a), String(b));
	});
	const groupOptions = (selected) =>
		`<option value="">Sin grupo</option>${courses
			.map(
				(course) =>
					`<optgroup label="${esc(course)}">${groupsByCourse
						.get(course)
						.map(
							(group) =>
								`<option value="${esc(group.id)}"${selected === group.id ? " selected" : ""}>${esc(group.name)}</option>`,
						)
						.join("")}</optgroup>`,
			)
			.join("")}`;
	const groupCard = (group) => `<div class="group-card">
      ${groupAvatar(group.name)}
      <strong>${esc(group.name)}</strong>
      <small>${groupCounts.get(group.id) || 0} usuario${groupCounts.get(group.id) === 1 ? "" : "s"}</small>
      <div class="group-card-actions">
        <a class="small" href="/admin/groups/${encodeURIComponent(group.id)}">Abrir panel</a>
        ${canManage ? `<a class="small" href="/admin/groups/${encodeURIComponent(group.id)}#rules">Reglas</a>` : ""}
        ${
				canManage
					? `<form method="post" action="/api/admin/groups/${encodeURIComponent(group.id)}/delete" onsubmit="return confirm('¿Eliminar este grupo? Sus usuarios quedarán sin grupo.')">
        <button class="small danger" type="submit">Eliminar</button>
      </form>`
					: ""
			}
      </div>
    </div>`;
	const courseGroupsHtml = courses
		.map((course) => {
			const list = groupsByCourse.get(course) || [];
			const courseUsers = list.reduce((sum, group) => sum + (groupCounts.get(group.id) || 0), 0);
			return `<details class="group-course">
      <summary>
        <span class="group-course-name">${esc(course)}</span>
        <span class="group-course-meta">${list.length} grupo${list.length === 1 ? "" : "s"} · ${courseUsers} usuario${courseUsers === 1 ? "" : "s"}</span>
      </summary>
      <div class="groups-grid">${list.map(groupCard).join("")}</div>
    </details>`;
		})
		.join("");
	const assignableRoles = ["user", "moderator", "designer", "pentester", "qa", "admin"].filter(
		(role) => canAssignRole(user.role, role),
	);
	const dayLabels = [
		[0, "D"],
		[1, "L"],
		[2, "M"],
		[3, "X"],
		[4, "J"],
		[5, "V"],
		[6, "S"],
	];
	const cards = visibleUsers
		.map((u) => {
			const self = u.username.toLowerCase() === user.username.toLowerCase();
			const visits = counts[u.username] || 0;
			const tempBlocked = !!u.blockedUntil;
			const manageable = u.role !== "creator" && canManageRole(user.role, u.role);
			if (u.role === "creator" || !manageable) {
				const isCreator = u.role === "creator";
				const wrapper = `user admin-user${isCreator ? " protected-user" : " readonly-user"}${self ? " self-user" : ""}`;
				const reason = isCreator
					? "Cuenta protegida · solo el creador puede usar su cuenta"
					: self
						? "Tu cuenta se gestiona desde Mi cuenta"
						: u.role === "admin"
							? "Solo el creador puede gestionar administradores"
							: "Sin permisos para gestionar esta cuenta";
				const creatorGroupForm =
					isCreator && self
						? `<div class="user-body" style="padding-top:14px">
  <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/group" class="user-group-form" style="margin-bottom:0">
    <label for="group-${esc(u.username)}">Grupo de clase</label>
    <select id="group-${esc(u.username)}" name="group">${groupOptions(u.group)}</select>
    <input type="hidden" name="groupRulesPresent" value="1">
    <label class="check" style="margin:0"><input type="checkbox" name="groupRules" value="1"${u.groupRules === false ? "" : " checked"}> Aplicar reglas del grupo</label>
    <button class="small" type="submit">Guardar grupo</button>
  </form>
</div>`
						: "";
				const summaryMain = `<span class="user-summary-main">
      ${userAvatar(u.username, u.icon, "user-avatar", u.role)}
      <strong class="user-name">${profileLink(u.username)}</strong>
      ${roleBadges(u.roles, u.role)}
      ${groupBadge(u.group)}
      ${u.testUser ? '<span class="badge bot">modo prueba</span>' : ""}
      ${u.group && u.groupRules === false ? '<span class="badge">reglas de grupo off</span>' : ""}
      ${self ? '<span class="badge">tú</span>' : ""}
    </span>`;
				const summaryMeta = `<span class="user-summary-meta">${self ? '<a class="small" href="/account">Mi cuenta</a>' : ""}${esc(reason)}</span>`;
				if (creatorGroupForm) {
					return `<details class="${wrapper} creator-summary">
  <summary class="user-summary">
    ${summaryMain}
    ${summaryMeta}
    <span class="user-chevron" aria-hidden="true">▾</span>
  </summary>
  ${creatorGroupForm}
</details>`;
				}
				return `<div class="${wrapper}">
  <div class="user-summary">
    ${summaryMain}
    ${summaryMeta}
  </div>
</div>`;
			}
			const schedule = u.schedule || { enabled: false, days: [1, 2, 3, 4, 5], start: "08:00", end: "20:00" };
			const dayChecks = dayLabels
				.map(
					([value, label]) =>
						`<label class="day"><input type="checkbox" name="days" value="${value}"${
							schedule.days?.includes(value) ? " checked" : ""
						}> ${label}</label>`,
				)
				.join("");
			const currentRoles = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role];
			const roleForm = `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/role" class="role-form">
        <fieldset class="role-picker">
          <legend>Roles de ${esc(u.username)}</legend>
          ${assignableRoles.map((role) => roleOption(role, currentRoles.includes(role))).join("")}
        </fieldset>
        <p class="hint">Moderador y administrador sustituyen al rol de usuario y son excluyentes entre sí.</p>
        <button class="small" type="submit">Guardar roles</button>
      </form>`;
			const blockForm = `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/block">
        <input type="hidden" name="blocked" value="${u.blocked ? "0" : "1"}">
        ${
					u.blocked
						? ""
						: `<input name="message" value="${esc(u.blockMessage || "")}" placeholder="Mensaje al bloquear (opcional)" aria-label="Mensaje de bloqueo">`
				}
        <button class="small${u.blocked ? "" : " danger"}" type="submit"${
					self ? " disabled title='No puedes bloquear tu propia cuenta'" : ""
				}>${u.blocked ? "Quitar bloqueo" : "Bloquear"}</button>
      </form>`;
			const tempForm = `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/block-until">
        <input type="datetime-local" name="until" value="${esc(toLocalInput(u.blockedUntil))}" required aria-label="Bloquear hasta">
        <input name="message" value="${esc(u.blockMessage || "")}" placeholder="Mensaje (opcional)" aria-label="Mensaje de bloqueo temporal">
        <button class="small" type="submit"${self ? " disabled" : ""}>Bloquear hasta</button>
      </form>${
				tempBlocked
					? `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/block-until">
        <input type="hidden" name="until" value="">
        <button class="small" type="submit">Quitar temporal</button>
      </form>`
					: ""
			}`;
			const deleteForm = `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/delete"
        onsubmit="return confirm('¿Eliminar este usuario?')">
        <button class="small danger" type="submit"${
					self ? " disabled title='No puedes eliminarte a ti mismo'" : ""
				}>Eliminar</button>
      </form>`;
			const mustChangeForm = `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/must-change">
        <input type="hidden" name="value" value="${u.mustChangePassword ? "0" : "1"}">
        <button class="small" type="submit">${u.mustChangePassword ? "Quitar cambio obligatorio" : "Exigir cambio de contraseña"}</button>
      </form>`;
			const details = canManage
				? `<div class="user-extra">
    <div class="actions">
      <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/password">
        <input name="password" type="password" placeholder="Nueva contraseña" minlength="8" required aria-label="Nueva contraseña de ${esc(u.username)}">
        <button class="small" type="submit">Cambiar contraseña</button>
      </form>
      ${roleForm}
      ${mustChangeForm}
      ${u.mfaEnabled ? `<form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/mfa-reset" onsubmit="return confirm('¿Resetear la MFA de este usuario?')"><button class="small danger" type="submit">Resetear MFA</button></form>` : ""}
      ${tempForm}
      ${deleteForm}
    </div>
    <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/block-message" style="margin-top:12px">
      <label for="blockmsg-${esc(u.username)}">Mensaje de bloqueo</label>
      ${blockTemplates.length ? `<select aria-label="Plantilla de bloqueo" onchange="document.getElementById('blockmsg-${esc(u.username)}').value=this.value;this.selectedIndex=0">
        <option value="">Usar plantilla…</option>
        ${blockTemplates.map((template) => `<option value="${esc(template.text)}">${esc(template.label)}</option>`).join("")}
      </select>` : ""}
      <textarea id="blockmsg-${esc(u.username)}" name="message" maxlength="500" placeholder="Se mostrará al usuario cuando intente entrar bloqueado">${esc(u.blockMessage || "")}</textarea>
      <div class="actions" style="margin-top:8px">
        <button class="small" type="submit">Guardar mensaje</button>
        <a class="small" href="/admin/templates">Gestionar plantillas</a>
      </div>
    </form>
    <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/sites" style="margin-top:12px">
      <label for="sites-${esc(u.username)}">Sitios prohibidos de este usuario</label>
      <textarea id="sites-${esc(u.username)}" name="sites" placeholder="ejemplo.com | No permitido&#10;otro-sitio.org">${esc(
					(u.blockedSites || [])
						.map((h) =>
							u.siteMessages?.[h] ? `${h} | ${u.siteMessages[h]}` : h,
						)
						.join("\n"),
				)}</textarea>
      <button class="small" type="submit" style="margin-top:8px">Guardar sitios</button>
    </form>
    <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/schedule" style="margin-top:12px">
      <label class="check"><input type="checkbox" name="enabled" value="1"${schedule.enabled ? " checked" : ""}> Activar horario de acceso</label>
      <div class="days">${dayChecks}</div>
      <div class="field-grid">
        <div><label for="start-${esc(u.username)}">Desde</label><input id="start-${esc(u.username)}" type="time" name="start" value="${esc(schedule.start)}" required></div>
        <div><label for="end-${esc(u.username)}">Hasta</label><input id="end-${esc(u.username)}" type="time" name="end" value="${esc(schedule.end)}" required></div>
      </div>
      <button class="small" type="submit" style="margin-top:8px">Guardar horario</button>
    </form>
    <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/notes" style="margin-top:12px">
      <label for="notes-${esc(u.username)}">Notas internas</label>
      <textarea id="notes-${esc(u.username)}" name="notes" maxlength="500" placeholder="Solo visibles para administradores">${esc(u.notes || "")}</textarea>
      <button class="small" type="submit" style="margin-top:8px">Guardar notas</button>
    </form>
  </div>`
				: "";
			return `<details class="user admin-user">
  <summary class="user-summary">
    <span class="user-summary-main">
      ${userAvatar(u.username, u.icon, "user-avatar", u.role)}
      <strong class="user-name">${profileLink(u.username)}</strong>
      ${roleBadges(u.roles, u.role)}
      ${groupBadge(u.group)}
      ${u.testUser ? '<span class="badge bot">modo prueba</span>' : ""}
      ${u.group && u.groupRules === false ? '<span class="badge">reglas de grupo off</span>' : ""}
      ${u.blocked ? '<span class="badge blocked">bloqueado</span>' : ""}
      ${tempBlocked ? `<span class="badge blocked">hasta ${esc(fmtDate(u.blockedUntil))}</span>` : ""}
      ${u.mustChangePassword ? '<span class="badge">cambio obligatorio</span>' : ""}
      ${self ? '<span class="badge">tú</span>' : ""}
    </span>
    <span class="user-summary-meta">
      <span><b>${visits}</b> visitas</span>
      <span><b>${u.sessionCount || 0}</b> sesiones</span>
      <span><b>${u.loginCount || 0}</b> logins</span>
      <span>${u.lastSeenAt ? `visto ${esc(fmtDate(u.lastSeenAt))}` : "sin actividad"}</span>
    </span>
    <span class="user-chevron" aria-hidden="true">▾</span>
  </summary>
  <div class="user-body">
  <div class="user-stats">
    <span>creado ${esc((u.createdAt || "").slice(0, 10))}</span>
    <span>último login ${esc(u.lastLoginAt ? fmtDate(u.lastLoginAt) : "nunca")}</span>
    <span>última actividad ${esc(u.lastSeenAt ? fmtDate(u.lastSeenAt) : "—")}</span>
  </div>
  <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/group" class="user-group-form">
    <label for="group-${esc(u.username)}">Grupo de ${esc(u.username)}</label>
    <select id="group-${esc(u.username)}" name="group">${groupOptions(u.group)}</select>
    <input type="hidden" name="groupRulesPresent" value="1">
    <label class="check" style="margin:0"><input type="checkbox" name="groupRules" value="1"${u.groupRules === false ? "" : " checked"}> Aplicar reglas del grupo</label>
    <button class="small" type="submit">Guardar grupo</button>
  </form>
  <div class="actions">
    <a class="small" href="/admin/activity?user=${encodeURIComponent(u.username)}">Ver actividad</a>
    <a class="small" href="/admin/sessions?user=${encodeURIComponent(u.username)}">Ver sesiones</a>
    <form method="post" action="/api/admin/users/${encodeURIComponent(u.username)}/logout" onsubmit="return confirm('¿Echar a este usuario ahora? Se cerrarán todas sus sesiones y pestañas inmediatamente.')">
      <button class="small danger" type="submit"${
				self
					? " disabled title='Usa Salir para cerrar tu propia sesión'"
					: u.sessionCount
						? " title='Cierra sus sesiones y pestañas al instante'"
						: " disabled title='Sin sesiones activas'"
			}>Echar ahora</button>
    </form>
    ${blockForm}
  </div>
  ${details}
  </div>
</details>`;
		})
		.join("\n");

	const visibleGroupIds = new Set(groups.map((group) => group.id));
	const rolesOf = (member) =>
		Array.isArray(member.roles) && member.roles.length ? member.roles : [member.role];
	const roleMembers = (role) => {
		const names = visibleUsers
			.filter((member) => rolesOf(member).includes(role))
			.map((member) => member.username);
		return `<span class="role-members${names.length ? "" : " empty"}">${
			names.length ? names.map((name) => profileLink(name)).join(" · ") : "Sin usuarios"
		}</span>`;
	};

	const body = `
${adminTabs("users", user.role)}
<div class="card" style="margin-bottom:22px">
  <h2>Escala de privilegios</h2>
  <ol class="role-scale">
    <li class="role-user"><strong>Usuario</strong><span>Navegación, chat, favoritos, historial propio y cuenta.</span>${roleMembers("user")}</li>
    <li class="role-designer"><strong>Diseñador gráfico</strong><span>Herramientas de diseño, sistema visual, revisión de interfaz e informes de problemas visuales.</span>${roleMembers("designer")}</li>
    <li class="role-pentester"><strong>Pentester</strong><span>Checklist de seguridad, resumen de exposición e informes de vulnerabilidades. Sin acceso a datos de administración.</span>${roleMembers("pentester")}</li>
    <li class="role-qa"><strong>QA / bugs</strong><span>Casos de prueba, entorno del navegador e informes de fallos con pasos para reproducirlos.</span>${roleMembers("qa")}</li>
    <li class="role-moderator"><strong>Moderador</strong><span>Consulta usuarios, actividad, sesiones, auditoría y solicitudes; puede bloquear o cerrar sesión solo a usuarios.</span>${roleMembers("moderator")}</li>
    <li class="role-admin"><strong>Administrador</strong><span>Gestiona usuarios y moderadores, ajustes, seguridad y copias; no puede gestionar a otros administradores ni al creador.</span>${roleMembers("admin")}</li>
    <li class="role-creator"><strong>Creador</strong><span>Acceso total y cuenta protegida. <b>Único</b> que puede crear, ascender, degradar, resetear o eliminar administradores.</span>${roleMembers("creator")}</li>
  </ol>
  <p class="hint">Tu rol actual: <strong>${esc(roleLabel(user.role))}</strong>.</p>
</div>
<div class="card" style="margin-bottom:22px">
  <h2>Grupos (${groups.length})</h2>
  <p class="muted">Organiza a los usuarios por clase o equipo. Los moderadores pueden asignar usuarios a grupos existentes; solo administradores y creador pueden crear o eliminar grupos.</p>
  ${
		canManage
			? `<form method="post" action="/api/admin/groups" class="actions" style="margin-bottom:4px">
    <input name="name" maxlength="40" placeholder="Nombre del grupo (ej. 1rA)" aria-label="Nombre del grupo" required>
    <button class="small primary-small" type="submit">Crear grupo</button>
  </form>`
			: '<p class="hint">Solo administradores y el creador pueden crear grupos.</p>'
	}
  ${
		groups.length
			? `<div class="group-courses">${courseGroupsHtml}</div>`
			: '<p class="empty">Todavía no hay grupos.</p>'
	}
</div>
<div class="card">
  <h1>Usuarios</h1>
  <p class="muted">
    ${canManage ? "Gestiona usuarios, contraseñas, roles, bloqueos, sitios y horarios." : "Puedes consultar usuarios, actividad y sesiones, y bloquear cuentas."}
    <a href="/admin/activity">Ver toda la actividad</a>.
    ${canManage ? '<a href="/admin/users.csv">Exportar usuarios CSV</a>.' : ""}
  </p>
  ${
		canManage
			? `<h2>Crear usuario</h2>
  <form method="post" action="/api/admin/users">
    <div class="grid">
      <div>
        <label for="new-user">Usuario</label>
        <input id="new-user" name="username" pattern="[A-Za-z0-9._-]{3,32}" title="3-32 caracteres: letras, números, punto, guion o guion bajo" required>
      </div>
      <div>
        <label for="new-pass">Contraseña</label>
        <div class="pw-row">
          <input id="new-pass" name="password" type="password" minlength="8" required>
          <button class="small" type="button" onclick="genPass()">Generar</button>
        </div>
      </div>
    </div>
    <fieldset class="role-picker">
      <legend>Roles (puedes elegir varios)</legend>
      ${assignableRoles.map((role) => roleOption(role, role === "user")).join("")}
    </fieldset>
        <p class="hint">Moderador y administrador sustituyen al rol de usuario y son excluyentes entre sí.</p>
    <label class="check" style="margin-top:10px"><input type="checkbox" name="testUser" value="1"> Crear como usuario de prueba (sandbox, datos ficticios)</label>
    <p class="hint">Una cuenta de prueba queda aislada por completo: ve un entorno ficticio, no puede leer ni modificar nada real y, aunque tenga permisos altos o sea comprometida, sus acciones no afectan a la aplicación.</p>
    <button class="primary" type="submit">Crear usuario</button>
  </form>
  <p class="hint">Las contraseñas se guardan con hash scrypt: no se pueden ver, solo cambiar.</p>
  <details class="card" style="margin-top:16px;background:rgba(255,255,255,.015)">
    <summary class="muted" style="cursor:pointer">Importar usuarios desde CSV</summary>
    <p class="hint">Columnas: usuario, roles, contraseña. Los roles se separan con <code>|</code> (ej.: user|designer|pentester). Son opcionales; si faltan, se usa usuario y se genera una contraseña temporal.</p>
    <input id="users-import-file" type="file" accept=".csv,text/csv">
    <button id="users-import-run" class="small" type="button" style="margin-top:10px">Importar CSV</button>
    <pre id="users-import-result" class="panel" style="display:none;white-space:pre-wrap;margin-top:12px"></pre>
    <script src="/admin-users-import.js" defer></script>
  </details>`
			: ""
	}
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
</div>

<div class="card">
  <h2>Usuarios (${visibleUsers.length})</h2>
  <p class="muted">Tarjetas de usuario. Pulsa una para desplegar toda su información y sus acciones.</p>
  <div class="users-grid">${cards}</div>
</div>
<script>
function genPass() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_";
  const values = new Uint32Array(16);
  crypto.getRandomValues(values);
  const input = document.getElementById("new-pass");
  if (!input) return;
  input.value = [...values].map((n) => chars[n % chars.length]).join("");
  input.type = "text";
  input.focus();
  input.select();
}
</script>
<script src="/role-picker.js" defer></script>`;
	return shell("Usuarios · Administración", body, { user, topbar: topbar(user), wide: true });
}

function internalPathLabel(value) {
	const path = String(value || "");
	const match = path.match(/^\/games\/play\/([^/?#]+)/);
	if (match) {
		try {
			const game = getGame(decodeURIComponent(match[1]));
			if (game) return `Juego: ${game.creatorOnly ? "Juego privado" : game.title}`;
		} catch {}
	}
	return path;
}

function activityTarget(e) {
	if (e?.game) {
		return `<span class="game">Juego: <strong>${esc(e.game)}</strong></span>${e.url ? `<span class="url">${esc(e.url)}</span>` : ""}`;
	}
	return `${e?.query ? `<span class="query">Búsqueda: ${esc(e.query)}</span>` : ""}${e?.url ? `<span class="url">${esc(e.url)}</span>` : ""}`;
}

export function activityPage({
	user,
	users,
	counts = {},
	activity = [],
	filter = "",
	search = "",
	matchedUsers = [],
	notice = "",
	retention = 0,
	activityEnabled = true,
	canManage = false,
	protectedHistory = [],
	error = "",
} = {}) {
	const activityUrl = (username = filter) => {
		const params = new URLSearchParams();
		if (username) params.set("user", username);
		if (search) params.set("q", search);
		const query = params.toString();
		return `/admin/activity${query ? `?${query}` : ""}`;
	};
	const matchedRows = (Array.isArray(matchedUsers) ? matchedUsers : [])
		.map(
			(entry) =>
				`<a class="activity-user-chip" href="${esc(activityUrl(entry.username))}" title="Ver las entradas de ${esc(entry.username)}">${esc(entry.username)} <small>${entry.count}</small></a>`,
		)
		.join("");
	const protectedSet = new Set(
		(Array.isArray(protectedHistory) ? protectedHistory : []).map((name) =>
			String(name || "").toLowerCase(),
		),
	);
	const filterProtected = filter && protectedSet.has(String(filter).toLowerCase());
	const viewerIsAdminOnly = canManage && isAdminRole(user) && user?.role !== "creator";
	const options = users
		.map(
			(u) =>
				`<option value="${esc(u.username)}"${filter.toLowerCase() === u.username.toLowerCase() ? " selected" : ""}>${esc(
					u.username,
				)}${u.blocked ? " (bloqueado)" : ""} · ${counts[u.username] || 0}</option>`,
		)
		.join("");

	const items = activity
		.map((e) => {
			const protectedEntry = protectedSet.has(String(e.username || "").toLowerCase());
			const remove =
				canManage && e.id && !protectedEntry
					? `<form method="post" action="/api/admin/activity/${encodeURIComponent(e.id)}/delete" class="entry-delete" onsubmit="return confirm('¿Borrar esta entrada de la actividad?')">
      <input type="hidden" name="user" value="${esc(filter)}">
      <button class="small danger" type="submit" title="Borrar esta entrada">Borrar</button>
    </form>`
					: "";
			return `<li>
  <span class="when">${esc(fmtDate(e.at))}</span>
  ${filter ? "" : `<span class="who">${esc(e.username)}</span>`}
  <span class="what">${activityTarget(e)}</span>
  ${remove}
</li>`;
		})
		.join("\n");

	const body = `
${adminTabs("activity", user.role)}
<div class="card">
  <h1>Actividad</h1>
  <p class="muted">
    Direcciones, juegos y búsquedas de cada usuario.
    ${Number(retention) > 0 ? `Se guardan las últimas ${esc(retention)} por usuario.` : "Se conserva todo el historial, sin límite."}
    Las redirecciones internas de las webs no se registran.
  </p>
  ${!activityEnabled ? '<p class="warn">El registro de actividad está desactivado en Ajustes.</p>' : ""}
  <form method="get" action="/admin/activity" class="filter">
    <input type="search" name="q" value="${esc(search)}" maxlength="200" placeholder="Buscar página, dominio, juego o búsqueda…" aria-label="Buscar página">
    <select name="user" aria-label="Filtrar por usuario">
      <option value="">Todos los usuarios</option>
      ${options}
    </select>
    <button class="small" type="submit">Buscar</button>
    <a href="/admin/activity">Quitar filtros</a>
    ${
			canManage
				? `<a class="small" href="/admin/activity.csv${activityUrl().replace("/admin/activity", "")}" style="margin-left:auto">Exportar CSV</a>`
				: ""
		}
  </form>
  ${
		search
			? `<div class="activity-search-summary">
    <strong>${matchedRows ? `${matchedUsers.length} usuario${matchedUsers.length === 1 ? "" : "s"} han visitado o buscado “${esc(search)}”` : `Nadie ha visitado ni buscado “${esc(search)}”`}</strong>
    ${matchedRows ? `<div class="activity-user-chips">${matchedRows}</div>` : '<p class="hint">Prueba con otra página, dominio o término.</p>'}
  </div>`
			: ""
	}
  ${
		canManage && !filterProtected
			? `<form method="post" action="/api/admin/activity/clear" class="filter"
    onsubmit="return confirm('${
			filter
				? `¿Vaciar el historial de este usuario?`
				: viewerIsAdminOnly
					? "¿Vaciar el historial de todos los usuarios? Se conservarán los historiales de administradores, del creador y el tuyo propio."
					: "¿Vaciar todo el historial?"
		}')">
    <input type="hidden" name="user" value="${esc(filter)}">
    <button class="small danger" type="submit">Vaciar ${
			filter ? `historial de ${esc(filter)}` : viewerIsAdminOnly ? "historial de usuarios" : "todo el historial"
		}</button>
  </form>`
			: filterProtected
				? '<p class="hint">No puedes vaciar el historial de administradores, del creador ni el tuyo propio.</p>'
				: ""
	}
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${
		items
			? `<ul class="activity">${items}</ul>`
			: '<p class="empty">Todavía no hay actividad registrada.</p>'
	}
</div>`;
	return shell("Actividad · Administración", body, { user, topbar: topbar(user) });
}

export function sessionsPage({
	user,
	users = [],
	sessions = [],
	filter = "",
	currentId = "",
	notice = "",
	error = "",
} = {}) {
	const options = users
		.map(
			(u) =>
				`<option value="${esc(u.username)}"${filter.toLowerCase() === u.username.toLowerCase() ? " selected" : ""}>${esc(u.username)}</option>`,
		)
		.join("");
	const rows = sessions
		.map(
			(s) => `<tr>
  <td><strong>${esc(s.username)}</strong>${s.id === currentId ? ' <span class="badge current">actual</span>' : ""}</td>
  <td class="mono">${esc(s.ip || "—")}</td>
  <td>${esc((s.userAgent || "—").slice(0, 70))}</td>
  <td class="mono">${esc(fmtDate(s.createdAt))}</td>
  <td class="mono">${esc(fmtDate(s.lastSeenAt))}</td>
  <td>${
		s.id === currentId || !s.canRevoke
			? ""
			: `<form method="post" action="/api/admin/sessions/${encodeURIComponent(s.id)}/revoke">
      <button class="small danger" type="submit">Cerrar</button>
    </form>`
	}</td>
</tr>`,
		)
		.join("");

	const body = `
${adminTabs("sessions", user.role)}
<div class="card">
  <h1>Sesiones activas</h1>
  <p class="muted">Sesiones iniciadas ahora mismo. Se pierden al reiniciar el servicio.</p>
  <form method="get" action="/admin/sessions" class="filter">
    <select name="user" aria-label="Filtrar por usuario">
      <option value="">Todos los usuarios</option>
      ${options}
    </select>
    <button class="small" type="submit">Filtrar</button>
    <a href="/admin/sessions">Quitar filtro</a>
  </form>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${
		rows
			? `<div class="scroll"><table>
    <thead><tr><th>Usuario</th><th>IP</th><th>Navegador</th><th>Creada</th><th>Último acceso</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`
			: '<p class="empty">No hay sesiones activas.</p>'
	}
</div>`;
	return shell("Sesiones · Administración", body, { user, topbar: topbar(user) });
}

export function tokensPage({
	user,
	tokens = [],
	users = [],
	creatorUsernames = [],
	currentSessionId = "",
	notice = "",
	error = "",
} = {}) {
	const viewerIsCreator = user?.role === "creator";
	const roleByUsername = new Map();
	for (const entry of Array.isArray(users) ? users : []) {
		const name = String(entry?.username || "").toLowerCase();
		if (!name) continue;
		const listed = Array.isArray(entry.roles) ? entry.roles.map(String) : [];
		const role =
			entry.role || (listed.includes("creator") ? "creator" : listed[0] || "");
		if (role) roleByUsername.set(name, role);
	}
	const hiddenCreators = hiddenCreatorNames(user, creatorUsernames);
	for (const entry of Array.isArray(users) ? users : []) {
		if (!viewerIsCreator && roleByUsername.get(String(entry?.username || "").toLowerCase()) === "creator") {
			hiddenCreators.add(String(entry.username).toLowerCase());
		}
	}
	const visibleTokens = (Array.isArray(tokens) ? tokens : []).filter((token) => {
		if (viewerIsCreator) return true;
		const username = String(token?.username || "").toLowerCase();
		const role =
			token?.role || token?.ownerRole || roleByUsername.get(username) || "";
		return role !== "creator" && !hiddenCreators.has(username);
	});
	const STATUS_LABEL = {
		active: "activo",
		expired: "caducado",
		revoked: "revocado",
	};
	const REASON_LABEL = {
		logout: "cierre de sesión",
		"session-limit": "límite de sesiones",
		"other-session": "otra sesión",
		"user-sessions": "cierre de todas sus sesiones",
		"session-closed": "sesión cerrada",
		blocked: "cuenta bloqueada",
		banned: "cuenta bloqueada por seguridad",
		"device-banned": "dispositivo bloqueado",
		expired: "caducidad",
		idle: "inactividad",
		admin: "revocado por un administrador",
		"token-revoked": "token revocado",
		"token-missing": "token ausente",
		"token-invalid": "token no válido",
		"token-revoked": "token revocado",
		"token-expired": "token caducado",
	};
	const rows = visibleTokens
		.map((token) => {
			const status = String(token.status || "active");
			const badge = status === "active" ? "current" : "blocked";
			const ownerRole =
				token.role ||
				token.ownerRole ||
				roleByUsername.get(String(token.username || "").toLowerCase()) ||
				"";
			const manageable =
				viewerIsCreator ||
				(ownerRole !== "" &&
					ownerRole !== "creator" &&
					canManageRole(user.role, ownerRole));
			const action =
				status === "active"
					? manageable
						? `<form method="post" action="/api/admin/tokens/${encodeURIComponent(token.id)}/revoke" onsubmit="return confirm('¿Revocar este token y cerrar su sesión?')">
      <button class="small danger" type="submit">Revocar</button>
    </form>`
						: `<span class="muted">Sin permisos para revocar este token</span>`
					: `<span class="muted">${esc(REASON_LABEL[token.reason] || token.reason || "")}</span>`;
			return `<tr>
  <td><strong>${esc(token.username || "—")}</strong><br><span class="mono" title="${esc(token.id)}">${esc(String(token.id || "").slice(0, 10))}…</span></td>
  <td><span class="badge ${badge}">${esc(STATUS_LABEL[status] || status)}</span>${token.sessionId === currentSessionId ? ' <span class="badge">actual</span>' : ""}</td>
  <td class="mono">${esc(fmtDate(token.createdAt))}</td>
  <td class="mono">${esc(fmtDate(token.lastSeenAt))}</td>
  <td class="mono">${esc(token.ip || "—")}<br><span class="muted">${esc((token.deviceId || "—").slice(0, 12))}</span></td>
  <td class="mono">${esc(token.lastMethod || "")} ${esc(internalPathLabel(token.lastPath || ""))}</td>
  <td>${action}</td>
</tr>`;
		})
		.join("");

	const body = `
${adminTabs("tokens", user.role)}
<div class="card">
  <h1>Tokens de acceso</h1>
  <p class="muted">Cada sesión tiene un token propio. El token en claro no se guarda; aquí ves el historial, el dispositivo, la IP y la última ruta visitada.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${
		rows
			? `<div class="table-wrap"><table>
    <thead><tr><th>Usuario / token</th><th>Estado</th><th>Creado</th><th>Última actividad</th><th>IP / dispositivo</th><th>Última ruta</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`
			: '<p class="empty">Todavía no hay tokens registrados.</p>'
	}
</div>`;
	return shell("Tokens · Proxy Web", body, {
		user,
		topbar: topbar(user),
		wide: true,
	});
}

function jevPercent(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) return 0;
	return Math.round(Math.max(0, Math.min(1, number)) * 100);
}

function jevVerdictMeta(jev) {
	if (!jev || jev.status === "unavailable" || jev.status === "error") {
		return { key: "pending", label: "Sin evaluar", badge: "status-4xx" };
	}
	if (jev.status !== "ok") {
		return { key: "pending", label: "Sin evaluar", badge: "status-4xx" };
	}
	if (jev.verdict === "attack") {
		return { key: "attack", label: "Ataque", badge: "blocked" };
	}
	if (jev.verdict === "normal") {
		return { key: "normal", label: "Usuario normal", badge: "status-2xx" };
	}
	return { key: "unclear", label: "Dudoso", badge: "status-4xx" };
}

function isJevNormal(alert) {
	return alert?.jev?.status === "ok" && alert.jev.verdict === "normal";
}

function jevCell(jev, alertStatus = "open") {
	if (!jev) {
		return alertStatus === "open"
			? '<span class="badge status-4xx">Sin evaluar</span>'
			: '<span class="muted">—</span>';
	}
	const meta = jevVerdictMeta(jev);
	if (jev.status !== "ok") {
		const detail =
			jev.status === "unavailable"
				? "falta OPENCODE_API_KEY"
				: String(jev.error || "error de Jev").slice(0, 80);
		return `<span class="badge ${meta.badge}">${esc(meta.label)}</span><br><span class="muted" title="${esc(jev.error || detail)}">${esc(detail)}</span>`;
	}
	return `<span class="badge ${meta.badge}">${esc(meta.label)}</span><br><span class="muted">Ataque ${jevPercent(jev.attackProbability)}% · Normal ${jevPercent(jev.normalProbability)}%</span><br><span class="mono muted">${esc(fmtDate(jev.at))}</span>`;
}

function jevAlertTable(rows, emptyText = "") {
	if (!rows) return emptyText ? `<p class="empty">${esc(emptyText)}</p>` : "";
	return `<div class="scroll"><table>
    <thead><tr><th>Detección</th><th>IP / usuario</th><th>Puntuación</th><th>Jev 1.14</th><th>Motivos</th><th>Última petición</th><th>Acciones</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

export function securityPage({
	user,
	alerts = [],
	jevStatus = {},
	jevFailures = [],
	bans = [],
	summary = {},
	currentIp = "",
	currentDevice = "",
	quarantineAttempts = [],
	includeDismissed = false,
	userReview = null,
	creatorUsernames = [],
	notice = "",
	error = "",
} = {}) {
	const hiddenCreators = hiddenCreatorNames(user, creatorUsernames);
	const visibleAlerts = (Array.isArray(alerts) ? alerts : []).filter(
		(alert) => !hiddenCreators.has(String(alert?.username || "").toLowerCase()),
	);
	const visibleBans = (Array.isArray(bans) ? bans : []).filter(
		(ban) =>
			!(
				ban?.type === "user" &&
				hiddenCreators.has(String(ban.value || ban.key || "").toLowerCase())
			),
	);
	const visibleQuarantineAttempts = (
		Array.isArray(quarantineAttempts) ? quarantineAttempts : []
	).filter(
		(entry) =>
			!hiddenCreators.has(String(entry?.actor || "").toLowerCase()) &&
			!hiddenCreators.has(String(entry?.target || "").toLowerCase()),
	);
	const renderAlertRows = (list) =>
		list
			.map((a) => {
				const reasons = (a.reasons || [])
					.map((reason) => `<span class="badge">${esc(reason)}</span>`)
					.join(" ");
				const attack = (a.reasons || []).some((reason) =>
					/^(Ruta de escaneo|Inyección|XSS|Path traversal|Exploit|Byte nulo|Destino local)/.test(
						String(reason),
					),
				);
				const kind =
					a.kind === "bot"
						? "bot"
						: a.kind === "hack"
							? "hacking"
							: attack
								? "hacking"
								: a.bot
									? "bot"
									: "alerta";
				const badge = `<span class="badge ${kind === "bot" ? "bot" : "blocked"}">${kind}</span>`;
				const botExtra = a.bot && kind === "hacking" ? ' <span class="badge bot">bot</span>' : "";
				return `<tr>
  <td>${badge}${botExtra}<br><span class="mono">${esc(fmtDate(a.lastSeen))}</span></td>
  <td><strong class="mono">${esc(a.ip)}</strong>${a.banned ? '<br><span class="badge blocked">bloqueado</span>' : ""}<br><span class="muted">${esc(a.username || "sin sesión")}</span>${a.device ? `<br><span class="mono" title="ID de dispositivo">${esc(a.device.slice(0, 10))}…</span>` : ""}</td>
  <td><strong>${esc(a.score)}</strong><br><span class="muted">${esc(a.count)} eventos</span></td>
  <td>${jevCell(a.jev, a.status)}</td>
  <td>${reasons || "—"}</td>
  <td class="mono">${esc(a.lastMethod || "")} ${esc(internalPathLabel(a.lastPath || ""))}<br><span class="muted">${esc(a.userAgent || "sin user-agent")}</span></td>
  <td><div class="actions">
    <a class="small" href="/admin/security/alerts/${encodeURIComponent(a.id)}">Ver movimientos${Array.isArray(a.events) && a.events.length ? ` (${a.events.length})` : ""}</a>
    ${
			a.status === "open"
				? `<form method="post" action="/api/admin/security/dismiss">
      <input type="hidden" name="id" value="${esc(a.id)}">
      <button class="small" type="submit">Descartar</button>
    </form>`
				: '<span class="muted">descartada</span>'
		}
    ${(() => {
			const currentBans = a.bans || [];
			const has = (type) => currentBans.some((b) => b.type === type);
			const kindValue = kind === "bot" ? "bot" : "hack";
			const forms = [];
			if (a.device && !has("device")) {
				forms.push(`<form method="post" action="/api/admin/security/ban" onsubmit="return confirm('¿Bloquear este dispositivo/navegador? Solo se bloqueará este navegador, no toda la IP.')">
          <input type="hidden" name="type" value="device">
          <input type="hidden" name="target" value="${esc(a.device)}">
          <input type="hidden" name="alert" value="${esc(a.id)}">
          <input type="hidden" name="kind" value="${kindValue}">
          <button class="small danger" type="submit"${a.device === currentDevice ? " disabled" : ""}>Banear dispositivo</button>
        </form>`);
			}
			if (a.username && !has("user")) {
				forms.push(`<form method="post" action="/api/admin/security/ban" onsubmit="return confirm('¿Bloquear esta cuenta? Se cerrarán sus sesiones y no podrá iniciar sesión hasta desbanearla.')">
          <input type="hidden" name="type" value="user">
          <input type="hidden" name="target" value="${esc(a.username)}">
          <input type="hidden" name="alert" value="${esc(a.id)}">
          <input type="hidden" name="kind" value="user">
          <button class="small danger" type="submit">Banear usuario</button>
        </form>`);
			}
			if (!has("ip")) {
				forms.push(`<form method="post" action="/api/admin/security/ban" onsubmit="return confirm('¿Banear la IP completa? Afectará a todos los dispositivos de esa conexión, incluida tu casa si comparten IP.')">
          <input type="hidden" name="type" value="ip">
          <input type="hidden" name="target" value="${esc(a.ip)}">
          <input type="hidden" name="alert" value="${esc(a.id)}">
          <input type="hidden" name="kind" value="${kindValue}">
          <button class="small danger" type="submit"${a.ip === currentIp ? " disabled" : ""}>Banear IP</button>
        </form>`);
			}
			for (const ban of currentBans) {
				forms.push(`<form method="post" action="/api/admin/security/unban">
          <input type="hidden" name="key" value="${esc(ban.key)}">
          <button class="small" type="submit">Desbanear ${ban.type === "device" ? "dispositivo" : ban.type === "user" ? "usuario" : "IP"}</button>
        </form>`);
			}
			return forms.join("");
		})()}
  </div></td>
</tr>`;
			})
			.join("");
	const banRows = visibleBans
		.map(
			(b) => `<tr>
  <td class="mono">${esc(b.value || b.key)}</td>
  <td><span class="badge ${b.type === "device" ? "admin" : "blocked"}">${b.type === "device" ? "dispositivo" : b.type === "user" ? "usuario" : "IP"}</span></td>
  <td><span class="badge ${b.kind === "bot" ? "bot" : "blocked"}">${b.kind === "bot" ? "bot" : b.kind === "hack" ? "hacking" : "manual"}</span></td>
  <td>${esc(b.by || "—")}</td>
  <td>${esc(b.reason || "—")}</td>
  <td class="mono">${esc(fmtDate(b.at))}</td>
  <td><form method="post" action="/api/admin/security/unban" onsubmit="return confirm('¿Quitar este bloqueo?')">
    <input type="hidden" name="key" value="${esc(b.key)}">
    <button class="small" type="submit">Desbanear</button>
  </form></td>
</tr>`,
		)
		.join("");
	const quarantineRows = visibleQuarantineAttempts
		.map(
			(e) => `<tr><td class="mono">${esc(fmtDate(e.at))}</td><td><strong>${esc(e.actor)}</strong></td><td class="mono">${esc(e.target || "—")}</td><td>${esc(e.detail || "")}</td><td class="mono">${esc(e.ip || "—")}</td><td>${esc((e.userAgent || "").slice(0, 50))}</td></tr>`,
		)
		.join("");

	const openAlerts = visibleAlerts.filter((a) => a.status === "open");
	const normalOpen = openAlerts.filter(isJevNormal);
	const possibleOpen = openAlerts.filter((a) => !isJevNormal(a));
	const allRows = renderAlertRows(visibleAlerts);
	const possibleRows = renderAlertRows(
		includeDismissed ? visibleAlerts : possibleOpen,
	);
	const normalRows = renderAlertRows(normalOpen);
	const failureMessages = [
		...new Set(
			(Array.isArray(jevFailures) ? jevFailures : [])
				.map((failure) => String(failure?.message || "").trim())
				.filter(Boolean),
		),
	].slice(0, 3);
	const failuresWarning =
		Array.isArray(jevFailures) && jevFailures.length
			? `<p class="warn">No se pudieron evaluar ${esc(jevFailures.length)} alerta(s) con Jev 1.14: ${failureMessages.map(esc).join(" · ")}. Las alertas afectadas se muestran sin clasificar para revisión manual.</p>`
			: "";
	const reviewCounts = userReview?.counts || {};
	const reviewTop = Array.isArray(userReview?.top) ? userReview.top : [];
	const reviewCard = `<div class="card">
  <div class="actions" style="justify-content:space-between;align-items:flex-start">
    <div>
      <h2>Revisión de usuarios con Jev 1.14</h2>
      <p class="muted">Revisión manual, usuario por usuario: Jev analiza la actividad reciente de un usuario concreto para valorar si puede ser peligroso para la web y detectar patrones como ve mucho porno, juega mucho o envía muchos mensajes. No se ejecuta automáticamente.</p>
    </div>
    <a class="small" href="/admin/security/review">Ver revisión por usuario</a>
  </div>
  ${
		userReview?.date
			? `<p class="hint">Última revisión guardada: <strong>${esc(userReview.date)}</strong>${userReview.lastRunAt ? ` · ${esc(fmtDate(userReview.lastRunAt))}` : ""} · Peligrosos: <strong>${esc(reviewCounts.dangerous || 0)}</strong> · Normales: <strong>${esc(reviewCounts.normal || 0)}</strong> · Dudoso: <strong>${esc(reviewCounts.unclear || 0)}</strong> · Errores: <strong>${esc(reviewCounts.errors || 0)}</strong>${reviewTop.length ? ` · Revisar: ${reviewTop.map((item) => `${esc(item.username)} (${jevPercent(item.probability)}%)`).join(", ")}` : " · Sin usuarios marcados como peligrosos."}</p>`
			: '<p class="hint">Todavía no hay ninguna revisión guardada. Entra para revisar usuarios manualmente.</p>'
	}
  ${userReview && !userReview.keyConfigured ? '<p class="warn">Falta OPENCODE_API_KEY; no se pueden ejecutar revisiones con Jev.</p>' : ""}
  <div class="actions" style="margin-top:10px">
    <a class="small" href="/admin/security/review">Abrir revisión manual</a>
  </div>
</div>`;
	const body = `
${adminTabs("security", user.role)}
<div class="stats">
  <div class="stat"><div class="k">Alertas abiertas</div><div class="v">${esc(summary.open || 0)}</div></div>
  <div class="stat"><div class="k">Posibles ataques (Jev)</div><div class="v">${esc(possibleOpen.length)}</div></div>
  <div class="stat"><div class="k">Usuarios normales (Jev)</div><div class="v">${esc(normalOpen.length)}</div></div>
  <div class="stat"><div class="k">Bloqueos activos</div><div class="v">${esc(summary.banned || 0)}</div></div>
  <div class="stat"><div class="k">Últimas 24 h</div><div class="v">${esc(summary.last24h || 0)}</div></div>
</div>
<div class="card">
  <h1>Escáner de seguridad</h1>
  <p class="muted">
    El escáner observa peticiones y comportamiento: rutas de escaneo, intentos de inyección, accesos no autorizados,
    enumeración de API, ráfagas, intervalos automatizados y user-agents de bot. No bloquea automáticamente.
    Antes de mostrar una alerta abierta como posible ataque, <strong>Jev 1.14</strong> evalúa todo el historial registrado
    de sus cuentas, IP y dispositivo (solicitudes, actividad, auditoría e inicios de sesión) para distinguir un ataque
    de un usuario normal. Las clasificadas como usuario normal se separan para evitar falsos positivos.
    Puedes bloquear un <strong>dispositivo/navegador</strong>, una <strong>cuenta</strong> o una <strong>IP completa</strong>;
    la IP afecta a todos los dispositivos de esa conexión.
  </p>
  <p class="hint">
    Modelo: <strong>${esc(jevStatus?.model || "jev-1.14")}</strong> · OpenCode Go: <strong>${jevStatus?.keyConfigured ? "API key configurada" : "falta OPENCODE_API_KEY"}</strong>.
    Las evaluaciones se reutilizan unos minutos; pulsa «Reevaluar con Jev» para actualizarlas con el historial más reciente.
  </p>
  <div class="filter">
    <a class="small${includeDismissed ? "" : " active"}" href="/admin/security">Abiertas</a>
    <a class="small${includeDismissed ? " active" : ""}" href="/admin/security?all=1">Todas</a>
    <form method="post" action="/api/admin/security/jev/refresh" style="margin-left:auto">
      <button class="small" type="submit">Reevaluar con Jev</button>
    </form>
  </div>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${failuresWarning}
  ${
		includeDismissed
			? `<h2>Todas las alertas (${visibleAlerts.length})</h2>
  <p class="muted">Incluye alertas abiertas y descartadas. Las abiertas se evalúan con Jev 1.14; las descartadas muestran su última evaluación guardada.</p>
  ${jevAlertTable(allRows, "No hay alertas de seguridad.")}`
			: `<h2>Posibles ataques (${possibleOpen.length})</h2>
  <p class="muted">Alertas abiertas que Jev 1.14 no ha clasificado como usuario normal. Las que aparecen como «Dudoso» o «Sin evaluar» conviene revisarlas manualmente.</p>
  ${jevAlertTable(allRows ? possibleRows : "", "No hay posibles ataques abiertos según Jev.")}`
	}
</div>
${reviewCard}
${
	!includeDismissed && normalOpen.length
		? `<div class="card">
  <h2>Evaluados como usuario normal (${normalOpen.length})</h2>
  <p class="muted">Jev 1.14 revisó el historial de estas alertas y concluyó que corresponden a usuarios normales. No se han borrado ni bloqueado; se muestran aparte para no confundirlas con ataques.</p>
  ${jevAlertTable(normalRows)}
</div>`
		: ""
}
<div class="card">
  <h2>Bloqueos activos (${visibleBans.length})</h2>
  ${banRows ? `<div class="scroll"><table><thead><tr><th>Objetivo</th><th>Tipo</th><th>Categoría</th><th>Por</th><th>Motivo</th><th>Fecha</th><th></th></tr></thead><tbody>${banRows}</tbody></table></div>` : '<p class="empty">No hay bloqueos activos.</p>'}
</div>
<div class="card">
  <h2>Intentos durante la cuarentena</h2>
  <p class="muted">Peticiones rechazadas mientras la cuarentena estaba activa. Se muestran las últimas 20 y se limpian automáticamente tras 10 minutos desde la primera vista.</p>
  ${quarantineRows ? `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Destino</th><th>Detalle</th><th>IP</th><th>Navegador</th></tr></thead><tbody>${quarantineRows}</tbody></table></div>` : '<p class="empty">No hay intentos registrados.</p>'}
</div>`;
	return shell("Seguridad · Administración", body, { user, topbar: topbar(user) });
}

export function securityAlertPage({
	user,
	alert,
	jevStatus = {},
	creatorUsernames = [],
	notice = "",
	error = "",
} = {}) {
	if (
		alert &&
		hiddenCreatorNames(user, creatorUsernames).has(
			String(alert.username || "").toLowerCase(),
		)
	) {
		return shell(
			"Seguridad · Administración",
			`${adminTabs("security", user.role)}<div class="card"><h1>Alerta no encontrada</h1><p class="muted">Esa alerta no está disponible.</p><p><a class="small" href="/admin/security">Volver al escáner</a></p></div>`,
			{ user, topbar: topbar(user) },
		);
	}
	const events = Array.isArray(alert?.events) ? [...alert.events].reverse() : [];
	const reasons = Array.isArray(alert?.reasons) ? alert.reasons : [];
	const kind = alert?.kind === "bot" || alert?.bot
		? "bot"
		: alert?.kind === "hack"
			? "hacking"
			: "alerta";
	const jev = alert?.jev || null;
	const jevMeta = jev ? jevVerdictMeta(jev) : null;
	let jevPanel = "";
	if (jev?.status === "ok") {
		const evidence = jev.evidence || {};
		const evidenceText = [
			`Solicitudes: ${Number(evidence.solicitudes) || 0}`,
			`Cuentas: ${Number(evidence.cuentas) || 0}`,
			Number(evidence.cuentas_misma_ip)
				? `Cuentas en la misma IP: ${Number(evidence.cuentas_misma_ip)}`
				: "",
			`Actividades: ${Number(evidence.actividades) || 0}`,
			`Acciones de auditoría: ${Number(evidence.acciones_auditoria) || 0}`,
			Number(evidence.acciones_auditoria_por_ip)
				? `Acciones de auditoría de la IP: ${Number(evidence.acciones_auditoria_por_ip)}`
				: "",
			`Inicios de sesión: ${Number(evidence.inicios_sesion) || 0}`,
		]
			.filter(Boolean)
			.join(" · ");
		jevPanel = `
  <div class="filter" style="margin-top:12px">
    <span class="badge ${jevMeta.badge}">${esc(jevMeta.label)}</span>
    <span class="badge">Probabilidad de ataque: ${jevPercent(jev.attackProbability)}%</span>
    <span class="badge">Probabilidad de usuario normal: ${jevPercent(jev.normalProbability)}%</span>
    <span class="badge">${esc(jev.model || "jev-1.14")}</span>
  </div>
  <p class="muted" style="margin-top:10px">Evaluado ${esc(fmtDate(jev.at))} con todo el historial disponible: ${esc(evidenceText)}.</p>
  ${jev.evidence?.recortado ? '<p class="warn">Por tamaño, se omitieron algunos registros antiguos al enviar el historial a Jev.</p>' : ""}`;
	} else if (jev?.status === "error" || jev?.status === "unavailable") {
		jevPanel = `<p class="warn" style="margin-top:12px">No se pudo evaluar con Jev 1.14: ${esc(jev.error || "error desconocido")}. La alerta se muestra sin clasificar para revisión manual.</p>`;
	} else {
		jevPanel = `<p class="muted" style="margin-top:12px">Todavía no hay una evaluación de Jev para esta alerta. Pulsa «Reevaluar con Jev» para generarla.</p>`;
	}
	const reasonCounts = new Map();
	for (const event of events) {
		for (const reason of event.reasons || []) {
			reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
		}
	}
	const reasonSummary = [...reasonCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 12)
		.map(([reason, count]) => `<span class="badge">${esc(reason)} · ${count}</span>`)
		.join(" ");
	const rows = events
		.map(
			(event) => `<tr>
  <td class="mono">${esc(fmtDate(event.at))}</td>
  <td><span class="badge status-${Math.floor((Number(event.status) || 0) / 100)}xx">${esc(event.status)}</span></td>
  <td class="mono"><strong>${esc(event.method || "")}</strong> ${esc(event.path || "")}</td>
  <td><strong>${esc(event.totalScore || event.requestScore || 0)}</strong></td>
  <td>${(event.reasons || []).map((reason) => `<span class="badge">${esc(reason)}</span>`).join(" ") || "—"}</td>
  <td class="mono">${esc(event.userAgent || "sin user-agent")}${event.device ? `<br><span class="muted">${esc(event.device.slice(0, 12))}…</span>` : ""}${event.username ? `<br><span class="muted">${esc(event.username)}</span>` : ""}</td>
</tr>`,
		)
		.join("");
	const body = `
${adminTabs("security", user.role)}
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <div class="actions" style="justify-content:space-between;align-items:flex-start">
    <div>
      <h1>Movimientos de la alerta</h1>
      <p class="muted">${esc(alert?.ip || "IP desconocida")} · ${esc(alert?.username || "sin sesión")} · ${esc(alert?.firstSeen ? fmtDate(alert.firstSeen) : "—")} → ${esc(alert?.lastSeen ? fmtDate(alert.lastSeen) : "—")}</p>
    </div>
    <a class="small" href="/admin/security">Volver al escáner</a>
  </div>
  <div class="filter" style="margin-top:12px"><span class="badge ${kind === "bot" ? "bot" : "blocked"}">${kind}</span><span class="badge">${esc(alert?.score || 0)} puntos</span><span class="badge">${events.length} movimientos</span>${alert?.status === "open" ? '<span class="badge blocked">abierta</span>' : '<span class="badge">descartada</span>'}</div>
  ${reasonSummary ? `<p class="muted" style="margin-top:12px">Motivos más repetidos:</p><div class="actions">${reasonSummary}</div>` : ""}
  ${alert?.status === "open" ? `<form method="post" action="/api/admin/security/dismiss" style="margin-top:14px"><input type="hidden" name="id" value="${esc(alert.id)}"><button class="small" type="submit">Descartar alerta</button></form>` : ""}
</div>
<div class="card">
  <div class="actions" style="justify-content:space-between;align-items:flex-start">
    <div>
      <h2>Evaluación de Jev 1.14</h2>
      <p class="muted">Clasificación automática de todo lo registrado para esta alerta como ataque o usuario normal.</p>
    </div>
    <form method="post" action="/api/admin/security/jev/refresh" style="margin:0">
      <input type="hidden" name="id" value="${esc(alert.id)}">
      <button class="small" type="submit">Reevaluar con Jev</button>
    </form>
  </div>
  ${jevPanel}
</div>
<div class="card">
  <h2>Peticiones registradas (${events.length})</h2>
  ${rows ? `<div class="scroll"><table><thead><tr><th>Hora</th><th>Estado</th><th>Petición</th><th>Riesgo</th><th>Motivos</th><th>Navegador / dispositivo</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">Todavía no hay movimientos detallados para esta alerta.</p>'}
  ${reasons.length ? `<p class="hint">Motivos agregados: ${reasons.map((reason) => `<span class="badge">${esc(reason)}</span>`).join(" ")}</p>` : ""}
</div>`;
	return shell("Movimientos · Seguridad", body, { user, topbar: topbar(user), wide: true });
}

export function userReviewPage({
	user,
	date = "",
	availableDates = [],
	day = null,
	status = {},
	users = [],
	notice = "",
	error = "",
} = {}) {
	const reviewUsers = Array.isArray(users) ? users : [];
	const entries = day?.users && typeof day.users === "object" ? day.users : {};
	const byLower = new Map(
		Object.entries(entries).map(([name, entry]) => [
			name.toLowerCase(),
			{ username: name, ...entry },
		]),
	);
	const combined = [];
	const seen = new Set();
	for (const entryUser of reviewUsers) {
		const key = String(entryUser.username || "").toLowerCase();
		if (!key) continue;
		seen.add(key);
		const review = byLower.get(key) || null;
		combined.push({
			username: entryUser.username,
			role: entryUser.role || "",
			group: entryUser.group || "",
			entry: review,
		});
	}
	for (const [key, entry] of byLower) {
		if (seen.has(key)) continue;
		combined.push({
			username: entry.username || key,
			role: entry.role || "",
			group: "",
			entry,
		});
	}
	const rank = (entry) => {
		if (!entry) return 4;
		if (entry.status !== "ok") return 3;
		if (entry.verdict === "dangerous") return 0;
		if (entry.verdict === "unclear") return 1;
		return 2;
	};
	combined.sort((a, b) => {
		const diff = rank(a.entry) - rank(b.entry);
		if (diff) return diff;
		const pa = Number(a.entry?.dangerousProbability) || 0;
		const pb = Number(b.entry?.dangerousProbability) || 0;
		if (pb !== pa) return pb - pa;
		return String(a.username).localeCompare(String(b.username), "es");
	});
	const okEntries = combined.map((item) => item.entry).filter((entry) => entry?.status === "ok");
	const stats = {
		total: combined.length,
		reviewed: okEntries.length,
		dangerous: okEntries.filter((entry) => entry.verdict === "dangerous").length,
		normal: okEntries.filter((entry) => entry.verdict === "normal").length,
		unclear: okEntries.filter((entry) => entry.verdict === "unclear").length,
		errors: combined.filter((item) => item.entry && item.entry.status !== "ok").length,
		pending: combined.filter((item) => !item.entry).length,
	};
	const renderEntry = (entry) => {
		if (!entry) {
			return '<span class="badge">Pendiente</span><br><span class="muted">Sin revisar todavía</span>';
		}
		const at = entry.at ? `<br><span class="mono muted">${esc(fmtDate(entry.at))}</span>` : "";
		if (entry.status !== "ok") {
			return `<span class="badge status-4xx">Sin evaluar</span><br><span class="muted">${esc(entry.error || "Error de Jev")}</span>${at}`;
		}
		const dangerPct = jevPercent(entry.dangerousProbability);
		const risk = Number.isFinite(Number(entry.riskScore))
			? Number(entry.riskScore).toFixed(1)
			: "—";
		if (entry.verdict === "dangerous") {
			return `<span class="badge blocked">Peligroso</span><br><span class="muted">Probabilidad ${dangerPct}% · riesgo ${risk}/3</span>${at}`;
		}
		if (entry.verdict === "normal") {
			return `<span class="badge status-2xx">Normal</span><br><span class="muted">Probabilidad de peligro ${dangerPct}% · riesgo ${risk}/3</span>${at}`;
		}
		return `<span class="badge status-4xx">Dudoso</span><br><span class="muted">Probabilidad de peligro ${dangerPct}% · riesgo ${risk}/3</span>${at}`;
	};
	const renderLabels = (entry) => {
		if (!entry || entry.status !== "ok") return '<span class="muted">—</span>';
		const labels = Array.isArray(entry.labels) ? entry.labels : [];
		if (!labels.length) return '<span class="muted">Sin etiquetas destacadas</span>';
		return labels
			.map((key) => {
				const label = USER_REVIEW_LABELS[key] || key;
				const probability = entry.probabilities?.[key];
				const pct = Number.isFinite(Number(probability))
					? ` · ${jevPercent(probability)}%`
					: "";
				return `<span class="badge" title="${esc(label)}">${esc(label)}${esc(pct)}</span>`;
			})
			.join(" ");
	};
	const renderMetrics = (entry) => {
		if (!entry?.metrics) return '<span class="muted">—</span>';
		const m = entry.metrics;
		return `<span class="muted">7d: ${esc(m.web7d || 0)} webs · ${esc(m.busquedas7d || 0)} búsquedas · ${esc(m.juegos7d || 0)} juegos · ${esc(m.mensajes7d || 0)} mensajes</span><br><span class="muted">24 h: ${esc(m.actividad24h || 0)} actividad · ${esc(m.mensajes24h || 0)} mensajes${Number(m.mensajesSoporte7d) ? ` · soporte 7d: ${esc(m.mensajesSoporte7d)}` : ""}${Number(m.alertasAbiertas) ? ` · alertas: ${esc(m.alertasAbiertas)}` : ""}</span>`;
	};
	const rows = combined
		.map(
			({ username, role, group, entry }) => `<tr>
  <td><strong>${esc(username)}</strong><br><span class="muted">${esc(role || "user")}${group ? ` · ${esc(group)}` : ""}</span><br><a class="small" href="/admin/activity?user=${encodeURIComponent(username)}">Ver actividad</a></td>
  <td>${renderEntry(entry)}</td>
  <td>${renderLabels(entry)}</td>
  <td>${renderMetrics(entry)}</td>
  <td>
    <form method="post" action="/api/admin/security/review/run" style="margin:0">
      <input type="hidden" name="username" value="${esc(username)}">
      <button class="small" type="submit">${entry ? "Revisar de nuevo" : "Revisar con Jev"}</button>
    </form>
  </td>
</tr>`,
		)
		.join("");
	const select =
		Array.isArray(availableDates) && availableDates.length > 1
			? `<form method="get" action="/admin/security/review" class="filter" style="margin-top:8px"><label for="review-date">Fecha</label><select id="review-date" name="date" onchange="this.form.submit()">${availableDates.map((item) => `<option value="${esc(item)}"${item === date ? " selected" : ""}>${esc(item)}</option>`).join("")}</select></form>`
			: "";
	const statusLine = day
		? `Última revisión guardada: <strong>${esc(date || day.date || "")}</strong>${day.finishedAt ? ` · ${esc(fmtDate(day.finishedAt))}` : ""}${day.usage ? ` · ${esc(day.usage.requests || 0)} consultas Jev · ${esc(day.usage.inputTokens || 0)} tokens` : ""}. Revisión manual bajo demanda: no se ejecuta automáticamente.`
		: "Todavía no hay ninguna revisión guardada. Pulsa «Revisar con Jev» en un usuario para evaluarlo manualmente.";
	const body = `
${adminTabs("security", user.role)}
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <div class="actions" style="justify-content:space-between;align-items:flex-start">
    <div>
      <p class="muted"><a href="/admin/security">← Volver al escáner</a></p>
      <h1>Revisión de usuarios con Jev 1.14</h1>
      <p class="muted">
        Revisión manual, usuario por usuario: al pulsar <strong>Revisar con Jev</strong>, Jev analiza la actividad reciente
        de ese usuario (historial web, búsquedas, juegos, chat, soporte, seguridad y auditoría) para valorar si puede ser
        peligroso para la web y detectar patrones como <strong>ve mucho porno</strong>, <strong>juega mucho</strong> o
        <strong>envía muchos mensajes</strong>. No se ejecuta automáticamente. Las clasificaciones son orientativas y no
        bloquean cuentas.
      </p>
    </div>
    <span class="badge">Manual</span>
  </div>
  <p class="hint">${statusLine}</p>
  ${status && !status.keyConfigured ? '<p class="warn">Falta OPENCODE_API_KEY; no se pueden ejecutar revisiones con Jev.</p>' : ""}
  ${select}
</div>
<div class="stats">
  <div class="stat"><div class="k">Usuarios</div><div class="v">${esc(stats.total)}</div></div>
  <div class="stat"><div class="k">Peligrosos</div><div class="v">${esc(stats.dangerous)}</div></div>
  <div class="stat"><div class="k">Normales</div><div class="v">${esc(stats.normal)}</div></div>
  <div class="stat"><div class="k">Dudoso</div><div class="v">${esc(stats.unclear)}</div></div>
  <div class="stat"><div class="k">Errores / pendientes</div><div class="v">${esc(stats.errors + stats.pending)}</div></div>
</div>
<div class="card">
  <h2>Evaluación por usuario${date ? ` · ${esc(date)}` : ""}</h2>
  <p class="muted">Ordenado por riesgo: primero los clasificados como peligrosos, luego dudosos, pendientes y normales. Usa «Revisar con Jev» en cada usuario para lanzar su revisión manual.</p>
  ${rows ? `<div class="scroll"><table><thead><tr><th>Usuario</th><th>Evaluación Jev 1.14</th><th>Clasificaciones</th><th>Actividad reciente (24 h / 7 días)</th><th>Acciones</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">No hay usuarios para revisar todavía.</p>'}
</div>`;
	return shell("Revisión de usuarios · Seguridad", body, { user, topbar: topbar(user), wide: true });
}

export function trafficPage({
	user,
	snapshot = {},
	sessions = 0,
	security = {},
	creatorUsernames = [],
} = {}) {
	const hiddenCreators = hiddenCreatorNames(user, creatorUsernames);
	const isHiddenCreator = (name) =>
		hiddenCreators.has(String(name || "").toLowerCase());
	const http = snapshot.http || {};
	const wisp = snapshot.wisp || {};
	const recent = (http.recent || []).filter((entry) => !isHiddenCreator(entry?.user));
	const hostRows = (wisp.hosts || []).slice(0, 15).map((h) => `<tr>
  <td class="mono">${esc(h.host)}</td><td>${esc(h.active)}</td><td>${esc(h.opened)}</td>
  <td>${esc(fmtBytes(h.bytesOut || 0))}</td><td>${esc((h.users || []).filter((name) => !isHiddenCreator(name)).slice(0, 3).join(", ") || "—")}</td>
</tr>`).join("");
	const requestRows = recent.slice(0, 20).map((r) => `<tr>
  <td class="mono">${esc((r.at || "").slice(11, 19))}</td>
  <td><span class="badge status-${Math.floor((r.status || 0) / 100)}xx">${esc(r.status)}</span></td>
  <td class="mono">${esc(r.method)} ${esc(r.path)}</td>
  <td>${esc(r.ms)} ms</td>
  <td>${esc(r.user || r.ip || "—")}</td>
</tr>`).join("");
	const streamRows = (wisp.streams || []).filter((stream) => !isHiddenCreator(stream?.username)).slice(0, 20).map((stream) => `<tr>
  <td class="mono">${esc(stream.host)}:${esc(stream.port)}</td>
  <td>${esc(stream.type)}</td><td>${esc(stream.username || "—")}</td>
  <td>${esc(fmtBytes((stream.bytesIn || 0) + (stream.bytesOut || 0)))}</td>
</tr>`).join("");
	const body = `
${adminTabs("traffic", user.role)}
<div class="traffic-head">
  <div><h1>Tráfico en tiempo real</h1><p class="muted">Peticiones HTTP, actividad Wisp, destinos y usuarios conectados.</p></div>
  <span class="traffic-live" id="traffic-live"><i></i> En directo</span>
</div>
<div class="stats">
  <div class="stat"><div class="k">Peticiones por segundo</div><div class="v" id="traffic-rps">${esc(http.requestsPerSecond || 0)}</div></div>
  <div class="stat"><div class="k">Último minuto</div><div class="v" id="traffic-minute">${esc(http.lastMinute || 0)}</div></div>
  <div class="stat"><div class="k">Usuarios activos</div><div class="v" id="traffic-users">${esc(http.activeUsers || 0)}</div></div>
  <div class="stat"><div class="k">Sesiones</div><div class="v" id="traffic-sessions">${esc(sessions || 0)}</div></div>
  <div class="stat"><div class="k">Streams Wisp</div><div class="v" id="traffic-streams-count">${esc(wisp.activeStreams || 0)}</div></div>
  <div class="stat"><div class="k">Tráfico Wisp</div><div class="v" id="traffic-bytes">${esc(fmtBytes((wisp.bytesIn || 0) + (wisp.bytesOut || 0)))}</div></div>
  <div class="stat"><div class="k">Alertas seguridad</div><div class="v" id="traffic-alerts">${esc(security.open || 0)}</div></div>
</div>
<div class="grid traffic-visuals">
  <div class="card">
    <h2>Actividad HTTP</h2>
    <div class="traffic-sparkline" id="traffic-sparkline" aria-label="Actividad de peticiones"></div>
    <div class="traffic-legend"><span><i class="dot-ok"></i>Peticiones por segundo</span><span id="traffic-spark-max">máx. —</span></div>
  </div>
  <div class="card">
    <h2>Estados HTTP</h2>
    <div class="traffic-bars" id="traffic-status-bars">${["2xx", "3xx", "4xx", "5xx"].map((code) => {
			const count = http.statusCounts?.[code] || 0;
			const total = Object.values(http.statusCounts || {}).reduce((sum, n) => sum + n, 0) || 1;
			return `<div class="traffic-bar-row"><span>${code}</span><div class="traffic-bar"><i class="bar-${code}" style="width:${Math.round((count / total) * 100)}%"></i></div><b>${count}</b></div>`;
		}).join("")}</div>
    <h2 style="margin-top:20px">Rutas más usadas</h2>
    <div class="traffic-bars" id="traffic-top-paths">${(http.topPaths || []).slice(0, 6).map((item) => {
			const max = http.topPaths?.[0]?.count || 1;
			return `<div class="traffic-bar-row"><span class="mono">${esc(item.path)}</span><div class="traffic-bar"><i class="bar-path" style="width:${Math.round((item.count / max) * 100)}%"></i></div><b>${item.count}</b></div>`;
		}).join("") || '<p class="empty">Sin datos todavía.</p>'}</div>
  </div>
</div>
<div class="grid">
  <div class="card">
    <h2>Peticiones HTTP recientes <small>últimas 20</small></h2>
    <div class="scroll"><table><thead><tr><th>Hora</th><th>Estado</th><th>Ruta</th><th>Duración</th><th>Usuario / IP</th></tr></thead><tbody id="traffic-requests">${requestRows || '<tr><td colspan="5" class="empty">Esperando tráfico…</td></tr>'}</tbody></table></div>
  </div>
  <div class="card">
    <h2>Destinos Wisp</h2>
    <div class="scroll"><table><thead><tr><th>Destino</th><th>Activos</th><th>Abiertos</th><th>Descarga</th><th>Usuarios</th></tr></thead><tbody id="traffic-hosts">${hostRows || '<tr><td colspan="5" class="empty">Sin conexiones Wisp.</td></tr>'}</tbody></table></div>
  </div>
</div>
<div class="card">
  <h2>Streams activos</h2>
  <div class="scroll"><table><thead><tr><th>Destino</th><th>Tipo</th><th>Usuario</th><th>Tráfico</th></tr></thead><tbody id="traffic-active-streams">${streamRows || '<tr><td colspan="4" class="empty">Sin streams activos.</td></tr>'}</tbody></table></div>
  <p class="hint" id="traffic-updated">Actualizado: ${esc(fmtDate(snapshot.generatedAt || new Date().toISOString()))}</p>
</div>
<script src="/traffic.js" defer></script>`;
	return shell("Tráfico · Administración", body, { user, topbar: topbar(user) });
}

export function overviewPage({ user, data = {} } = {}) {
	const stats = data.stats || {};
	const actions = data.actions || [];
	const recent = data.recent || [];
	const status = data.status || {};
	const statCards = [
		["Usuarios", stats.users, "/admin"],
		["En línea", stats.online, "/admin/monitor"],
		["Sesiones", stats.sessions, "/admin/sessions"],
		["Alertas abiertas", stats.alerts, "/admin/security"],
		["Solicitudes", stats.requests, "/admin/requests?status=pending"],
		["Invitaciones", stats.invites, "/invites"],
		["Copias", stats.backups, "/admin/system"],
		["Informes", stats.reports, "/admin/reports"],
		["Peticiones/min", stats.requestsPerMinute, "/admin/traffic"],
		["Streams Wisp", stats.streams, "/admin/traffic"],
	]
		.filter(([label, value]) => value !== undefined && (label !== "Copias" || user.role === "creator"))
		.map(
			([label, value, href]) => `<a class="overview-stat" href="${href}"><span>${esc(label)}</span><strong>${esc(value ?? 0)}</strong></a>`,
		)
		.join("");
	const actionCards = actions
		.map(
			(action) => `<a class="overview-action${action.danger ? " danger" : ""}" href="${esc(action.href)}"><span><strong>${esc(action.label)}</strong><small>${esc(action.detail || "")}</small></span></a>`,
		)
		.join("");
	const controlCards = `
<form method="post" action="/api/admin/maintenance" class="overview-action-form">
  <input type="hidden" name="enabled" value="${status.maintenance ? "0" : "1"}">
  <input type="hidden" name="next" value="/admin/overview">
  <button class="overview-action${status.maintenance ? " danger" : ""}" type="submit"><span><strong>${status.maintenance ? "Desactivar mantenimiento" : "Activar mantenimiento"}</strong><small>${status.maintenance ? "Los usuarios ya pueden entrar" : "Solo administradores podrán entrar"}</small></span></button>
</form>
<form method="post" action="/api/admin/quarantine" class="overview-action-form">
  <input type="hidden" name="enabled" value="${status.quarantine ? "0" : "1"}">
  <input type="hidden" name="next" value="/admin/overview">
  <button class="overview-action${status.quarantine ? " danger" : ""}" type="submit"><span><strong>${status.quarantine ? "Desactivar cuarentena" : "Activar cuarentena"}</strong><small>${status.quarantine ? "Volver a permitir conexiones" : "Cortar conexiones y bloquear webs"}</small></span></button>
</form>`;
	const recentRows = recent
		.map(
			(event) => `<tr><td class="mono">${esc(fmtDate(event.at))}</td><td><strong>${esc(event.actor || "sistema")}</strong></td><td>${esc(event.action || "")}</td><td>${esc(event.target || "—")}</td></tr>`,
		)
		.join("");
	const statusBadges = [
		[status.maintenance ? "Mantenimiento activo" : "Sin mantenimiento", status.maintenance ? "blocked" : ""],
		[status.quarantine ? "Cuarentena activa" : "Sin cuarentena", status.quarantine ? "blocked" : ""],
		[status.chat ? "Chat activo" : "Chat desactivado", status.chat ? "" : "blocked"],
		[status.accessMode === "allowlist" ? "Lista blanca" : "Lista negra", ""],
	]
		.map(([label, tone]) => `<span class="badge ${tone}">${esc(label)}</span>`)
		.join(" ");
	const body = `
${adminTabs("overview", user.role)}
<div class="overview-hero">
  <div>
    <span class="overview-kicker">Panel de control</span>
    <h1>Resumen</h1>
    <p class="muted">Estado rápido del proxy, usuarios y seguridad.</p>
    <div class="settings-status">${statusBadges}</div>
  </div>
  <span class="traffic-live"><i></i> ${data.online ? "En directo" : "Sistema activo"}</span>
</div>
<div class="overview-stats">${statCards}</div>
<div class="grid overview-lower">
  <div class="card">
    <div class="section-title-row"><h2>Acciones rápidas</h2></div>
    <div class="overview-actions">${actionCards}${controlCards}</div>
  </div>
  <div class="card">
    <div class="section-title-row"><h2>Últimos movimientos</h2><a class="small" href="/admin/audit">Ver auditoría</a></div>
    ${recentRows ? `<div class="scroll"><table><thead><tr><th>Hora</th><th>Actor</th><th>Acción</th><th>Objetivo</th></tr></thead><tbody>${recentRows}</tbody></table></div>` : '<p class="empty">Sin movimientos recientes.</p>'}
  </div>
</div>`;
	return shell("Resumen · Administración", body, { user, topbar: topbar(user), wide: true });
}

export function monitorPage({ user, snapshot = {}, creatorUsernames = [] } = {}) {
	const hiddenCreators = hiddenCreatorNames(user, creatorUsernames);
	const isHiddenCreator = (entry) =>
		String(entry?.role || "").toLowerCase() === "creator" ||
		hiddenCreators.has(String(entry?.username || "").toLowerCase());
	const users = (Array.isArray(snapshot.users) ? snapshot.users : []).filter(
		(entry) => user?.role === "creator" || !isHiddenCreator(entry),
	);
	const recent = (Array.isArray(snapshot.recent) ? snapshot.recent : []).filter(
		(entry) => user?.role === "creator" || !isHiddenCreator(entry),
	);
	const stats = snapshot.stats || {};
	const userCard = (entry) => {
		const current = entry.current;
		const canKick = entry.canKick === true;
		const streams = (entry.streams || [])
			.map((stream) => `<span class="monitor-stream" title="${esc(stream.host)}:${esc(stream.port)}">${esc(stream.host)}:${esc(stream.port)}</span>`)
			.join("");
		return `<div class="monitor-user">
  <div class="monitor-user-head">
    ${userAvatar(entry.username, entry.icon, "user-avatar", entry.role)}
    <div class="monitor-user-title">
      <strong>${profileLink(entry.username)}</strong>
      <span class="badge role-${esc(entry.role)}">${esc(roleLabel(entry.role))}</span>
      <span class="badge ${entry.online ? "monitor-online" : "monitor-offline"}">${entry.online ? "en línea" : "inactivo"}</span>
    </div>
    <span class="monitor-time" title="Última actividad">${esc(fmtDate(entry.lastActiveAt || entry.lastSeenAt))}</span>
  </div>
  <div class="monitor-current">
    <span class="monitor-label">${current?.game ? "Último juego" : "Última web"}</span>
    ${current
		? current.game
			? `<span class="monitor-url">Juego: <strong>${esc(current.game)}</strong></span>${current.url ? `<span class="monitor-query">${esc(current.url)}</span>` : ""}`
			: `<span class="monitor-url" title="${esc(current.url || current.query)}">${esc(current.url || "Solo búsqueda")}</span>${current.query ? `<span class="monitor-query">Búsqueda: ${esc(current.query)}</span>` : ""}`
		: '<span class="monitor-url">Sin navegación registrada</span>'}
  </div>
  <div class="monitor-meta"><span>${esc((entry.ips || []).join(" · ") || "IP desconocida")}</span><span>${esc(entry.sessions)} sesión${entry.sessions === 1 ? "" : "es"}</span><span title="${esc(entry.userAgent || "")}">${esc((entry.userAgent || "").slice(0, 60))}</span></div>
  ${streams ? `<div class="monitor-streams">${streams}</div>` : ""}
  <div class="monitor-actions">
    <a class="small" href="/admin/activity?user=${encodeURIComponent(entry.username)}">Ver historial</a>
    ${canKick ? `<button class="small danger" type="button" data-kick="${esc(entry.username)}" title="Cierra sus sesiones y pestañas al instante">Echar ahora</button>` : ""}
  </div>
</div>`;
	};
	const recentRow = (entry) => `<tr>
  <td class="mono">${esc(fmtDate(entry.at))}</td>
  <td><strong>${esc(entry.username)}</strong></td>
  <td class="mono">${entry.game ? `Juego: <strong>${esc(entry.game)}</strong>${entry.url ? `<br><span class="muted">${esc(entry.url)}</span>` : ""}` : `${esc(entry.url || "—")}${entry.query ? `<br><span class="muted">Búsqueda: ${esc(entry.query)}</span>` : ""}`}</td>
</tr>`;
	const body = `
${adminTabs("monitor", user.role)}
<div class="card">
  <div class="traffic-head">
    <div><h1>Vigilancia</h1><p class="muted">Quién está usando el proxy ahora, qué webs visita y qué juegos está jugando. Se actualiza en directo.</p></div>
    <span class="traffic-live"><i></i> En directo</span>
  </div>
  <div class="stats">
    <div class="stat"><div class="k">Usuarios en línea</div><div class="v" id="monitor-online">${esc(stats.online || 0)}</div></div>
    <div class="stat"><div class="k">Sesiones activas</div><div class="v" id="monitor-sessions">${esc(stats.sessions || 0)}</div></div>
    <div class="stat"><div class="k">Streams Wisp</div><div class="v" id="monitor-streams">${esc(stats.streams || 0)}</div></div>
    <div class="stat"><div class="k">Actividad 24 h</div><div class="v" id="monitor-recent">${esc(stats.recent || 0)}</div></div>
  </div>
  <h2>Usuarios con sesión <small id="monitor-user-count">${users.length}</small></h2>
  <div class="monitor-grid" id="monitor-users" data-current-user="${esc(user.username)}">${users.map(userCard).join("") || '<p class="empty">No hay sesiones activas.</p>'}</div>
</div>
<div class="card">
  <h2>Actividad reciente</h2>
  <p class="muted">Últimas webs, juegos y búsquedas registradas. El historial completo está en <a href="/admin/activity">Actividad</a>.</p>
  <div class="scroll"><table class="monitor-recent"><thead><tr><th>Hora</th><th>Usuario</th><th>Web / búsqueda</th></tr></thead><tbody id="monitor-recent-body">${recent.map(recentRow).join("") || '<tr><td colspan="3" class="empty">Sin actividad reciente.</td></tr>'}</tbody></table></div>
  <p class="hint" id="monitor-updated">Actualizado: ${esc(fmtDate(snapshot.generatedAt || new Date().toISOString()))}</p>
</div>
<script src="/monitor.js?v=20261218a" defer></script>`;
	return shell("Vigilancia · Administración", body, { user, topbar: topbar(user), wide: true });
}

export function usagePage({ user, snapshot = {}, days = 30, notice = "", error = "" } = {}) {
	const features = Array.isArray(snapshot.features) ? snapshot.features : [];
	const used = features.filter((f) => f.count > 0);
	const unused = features.filter((f) => f.count === 0);
	const max = used[0]?.count || 1;
	const pct = (count) => Math.max(3, Math.round((count / max) * 100));
	const featureRows = used
		.map(
			(f) => `<tr>
      <td><strong>${esc(f.label)}</strong><br><span class="muted mono">${esc(f.key)}</span></td>
      <td class="usage-cell"><span class="usage-bar" aria-hidden="true"><i style="width:${pct(f.count)}%"></i></span></td>
      <td class="num">${esc(f.count)}</td>
      <td class="num muted">${esc(f.total)}</td>
      <td class="muted">${f.lastAt ? esc(fmtDate(f.lastAt)) : "—"}</td>
    </tr>`,
		)
		.join("");
	const pages = (snapshot.pages || []).slice(0, 12);
	const pageMax = pages[0]?.count || 1;
	const pageRows = pages
		.map(
			(p) => `<tr>
      <td class="mono">${esc(p.key)}</td>
      <td class="usage-cell"><span class="usage-bar" aria-hidden="true"><i style="width:${Math.max(3, Math.round((p.count / pageMax) * 100))}%"></i></span></td>
      <td class="num">${esc(p.count)}</td>
    </tr>`,
		)
		.join("");
	const users = (snapshot.users || []).slice(0, 20);
	const userRows = users
		.map(
			(u) => `<tr>
      <td><a href="/u/${encodeURIComponent(u.username)}">${esc(u.username)}</a></td>
      <td class="num">${esc(u.events || 0)}</td>
      <td class="muted">${u.lastAt ? esc(fmtDate(u.lastAt)) : "—"}</td>
      <td>${(u.top || []).map((t) => `<span class="badge">${esc(t.label)}</span>`).join(" ") || '<span class="muted">Sin datos</span>'}</td>
    </tr>`,
		)
		.join("");
	const roleRows = Object.entries(snapshot.roles || {})
		.map(([role, counts]) => {
			const entries = Object.entries(counts)
				.sort((a, b) => b[1] - a[1])
				.slice(0, 5)
				.map(([key, count]) => `<span class="badge">${esc(features.find((f) => f.key === key)?.label || key)} · ${esc(count)}</span>`)
				.join(" ");
			return `<tr><td><span class="badge role-${esc(role)}">${esc(roleLabel(role))}</span></td><td>${entries || '<span class="muted">—</span>'}</td></tr>`;
		})
		.join("");
	const zoneTotals = (snapshot.zones || []).map((z) => `${z.key}: ${z.count}`).join(" · ") || "Sin datos";
	const unusedChips = unused.slice(0, 24).map((f) => `<span class="badge muted-badge">${esc(f.label)}</span>`).join(" ");
	const windowLink = (value, label) =>
		`<a class="small${value === days ? " active" : ""}" href="/admin/usage?days=${value}">${label}</a>`;

	const body = `
${adminTabs("usage", user.role)}
<div class="page-head">
  <div>
    <h1>Uso del panel</h1>
    <p class="muted">Qué funciones se usan de verdad, medidas solo dentro del proxy. Los perfiles decaen con el tiempo: lo reciente pesa más que lo antiguo.</p>
  </div>
  <div class="actions">${windowLink(7, "7 días")} ${windowLink(30, "30 días")} ${windowLink(90, "90 días")}</div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}

<div class="stat-grid">
  <div class="stat"><span class="stat-label">Acciones registradas</span><strong>${esc(snapshot.actions || 0)}</strong><small>últimos ${esc(days)} días</small></div>
  <div class="stat"><span class="stat-label">Usuarios activos</span><strong>${esc(snapshot.activeUsers || 0)}</strong><small>con actividad en la ventana</small></div>
  <div class="stat"><span class="stat-label">Funciones usadas</span><strong>${esc(used.length)}</strong><small>de ${esc(features.length)} instrumentadas</small></div>
  <div class="stat"><span class="stat-label">Sin uso</span><strong>${esc(unused.length)}</strong><small>candidatas a revisar</small></div>
</div>

<div class="card">
  <h2>Funciones más usadas</h2>
  <div class="table-wrap">
    <table class="table">
      <thead><tr><th>Función</th><th>Peso</th><th class="num">${esc(days)} días</th><th class="num">Total</th><th>Último uso</th></tr></thead>
      <tbody>${featureRows || '<tr><td colspan="5" class="empty">Todavía no hay datos.</td></tr>'}</tbody>
    </table>
  </div>
</div>

<div class="grid-2">
  <div class="card">
    <h2>Páginas más vistas</h2>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Página</th><th>Peso</th><th class="num">Vistas</th></tr></thead>
        <tbody>${pageRows || '<tr><td colspan="3" class="empty">Sin datos.</td></tr>'}</tbody>
      </table>
    </div>
    <p class="hint">Zonas de clic: ${esc(zoneTotals)}</p>
  </div>

  <div class="card">
    <h2>Uso por rol</h2>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Rol</th><th>Funciones principales</th></tr></thead>
        <tbody>${roleRows || '<tr><td colspan="2" class="empty">Sin datos.</td></tr>'}</tbody>
      </table>
    </div>
  </div>
</div>

<div class="card">
  <h2>Funciones sin uso en ${esc(days)} días</h2>
  <p class="muted">Si algo lleva meses a cero, probablemente sobra o no se descubre. También puede ser una pista de que la interfaz lo esconde.</p>
  <p>${unusedChips || '<span class="muted">Todo se ha usado al menos una vez.</span>'}</p>
</div>

<div class="card">
  <h2>Perfil por usuario</h2>
  <p class="muted">Ranking con decaimiento: cada acción pesa menos a medida que pasa el tiempo. Solo administradores.</p>
  <div class="table-wrap">
    <table class="table">
      <thead><tr><th>Usuario</th><th class="num">Acciones</th><th>Última</th><th>Funciones con más peso</th></tr></thead>
      <tbody>${userRows || '<tr><td colspan="4" class="empty">Sin datos.</td></tr>'}</tbody>
    </table>
  </div>
</div>

<div class="card">
  <h2>Qué se guarda y qué no</h2>
  <ul class="plain-list">
    <li>Se guarda: función pulsada, zona de la interfaz, tipo de control, página del panel y tiempo en tramos.</li>
    <li>No se guarda: contenido de las webs, direcciones visitadas, texto escrito, teclas, movimientos del ratón ni nada dentro del iframe.</li>
    <li>Retención: 90 días. El peso decae con semivida de 7 días. Cada usuario puede desactivarlo y borrar su perfil desde Mi cuenta.</li>
  </ul>
</div>`;
	return shell("Uso del panel · Proxy Web", body, { user, topbar: topbar(user), wide: true });
}

export function settingsPage({
	user,
	settings,
	notice = "",
	error = "",
	adblock = adblockStats(),
	supportAi = {},
} = {}) {
	const linkRows = settings.quickLinks
		.map(
			(link) => `<div class="link-row">
  <input name="linkLabel" value="${esc(link.label)}" maxlength="40" placeholder="Nombre" aria-label="Nombre">
  <input name="linkUrl" value="${esc(link.url)}" placeholder="https://…" aria-label="URL">
  <button class="small danger" type="button" onclick="this.parentElement.remove()">Quitar</button>
</div>`,
		)
		.join("");

	const body = `
${adminTabs("settings")}
<form method="post" action="/api/admin/settings" autocomplete="off">
<input type="hidden" name="revision" value="${esc(settings.revision || "")}">
<input type="hidden" name="_changed" id="settings-changed" value="">
<div class="card">
  <h1>Ajustes</h1>
  <p class="muted">Los cambios se aplican sin reiniciar la aplicación.</p>
  <p class="hint">Se guardan al pulsar “Guardar ajustes” o con <kbd>Ctrl</kbd> + <kbd>S</kbd>. Si otra pestaña ha cambiado los ajustes, se mostrará un aviso en vez de sobrescribirlos.</p>

  <div class="settings-toolbar">
    <label class="settings-search"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span><input id="settings-search" type="search" placeholder="Buscar ajuste: chat, sesiones, bloqueo…" aria-label="Buscar ajuste"></label>
    <span class="settings-dirty" id="settings-dirty" aria-live="polite">Sin cambios</span>
    <button class="primary" type="submit">Guardar ajustes</button>
  </div>
  <div class="settings-jump">
    <a href="#settings-security">Seguridad</a>
    <a href="#settings-performance">Rendimiento</a>
    <a href="#settings-activity">Actividad</a>
    <a href="#settings-usage">Uso</a>
    <a href="#settings-chat">Chat</a>
    <a href="#settings-support-ai">IA de soporte</a>
    <a href="#settings-localify">Localify</a>
    <a href="#settings-maintenance">Mantenimiento</a>
    <a href="#settings-quarantine">Cuarentena</a>
    <a href="#settings-sites">Sitios</a>
    <a href="#settings-language">Idioma</a>
    <a href="#settings-backups">Copias</a>
    <a href="#settings-landing">Portada</a>
  </div>
  <div class="settings-status">
    <span class="badge">Sesión: ${esc(settings.sessionHours)} h</span>
    <span class="badge">Inactividad: ${esc(settings.sessionIdleHours || 12)} h</span>
    <span class="badge">${settings.chatEnabled ? "Chat activo" : "Chat desactivado"}</span>
    <span class="badge">${settings.maintenanceMode ? "Mantenimiento activo" : "Sin mantenimiento"}</span>
    <span class="badge">${settings.accessMode === "allowlist" ? "Lista blanca" : "Lista negra"}</span>
    <span class="badge">${settings.backupEnabled ? "Copias activas" : "Copias desactivadas"}</span>
  </div>
  <p class="empty" id="settings-empty" hidden>No hay ajustes que coincidan con la búsqueda.</p>

  <div class="section settings-block" id="settings-security" data-settings-search="seguridad sesiones login contraseña inactividad bloqueo zona horaria intentos">
    <h3>Seguridad y sesiones</h3>
    ${settings.requireMfaForStaff ? "" : '<p class="warn">Recomendado: exige MFA al personal antes de dar acceso al panel.</p>'}
    <div class="field-grid">
      <div>
        <label for="sessionHours">Duración de sesión (horas)</label>
        <input id="sessionHours" name="sessionHours" type="number" min="1" max="8760" value="${settings.sessionHours}" required>
      </div>
      <div>
        <label for="maxSessionsPerUser">Máximo de sesiones por usuario (admins exentos)</label>
        <input id="maxSessionsPerUser" name="maxSessionsPerUser" type="number" min="1" max="50" value="${settings.maxSessionsPerUser}" required>
      </div>
      <div>
        <label for="sessionIdleHours">Cierre por inactividad (horas)</label>
        <input id="sessionIdleHours" name="sessionIdleHours" type="number" min="1" max="720" value="${settings.sessionIdleHours || 12}" required>
      </div>
      <div>
        <label for="loginAttemptsPerMinute">Intentos de login por minuto y IP</label>
        <input id="loginAttemptsPerMinute" name="loginAttemptsPerMinute" type="number" min="5" max="100" value="${settings.loginAttemptsPerMinute || 20}" required>
      </div>
      <div>
        <label for="maxLoginAttempts">Intentos fallidos por usuario antes del bloqueo</label>
        <input id="maxLoginAttempts" name="maxLoginAttempts" type="number" min="3" max="20" value="${settings.maxLoginAttempts}" required>
      </div>
      <div>
        <label for="lockoutMinutes">Minutos de bloqueo por intentos</label>
        <input id="lockoutMinutes" name="lockoutMinutes" type="number" min="1" max="1440" value="${settings.lockoutMinutes}" required>
      </div>
      <div>
        <label for="timezone">Zona horaria</label>
        <input id="timezone" name="timezone" value="${esc(settings.timezone || "Europe/Madrid")}" placeholder="Europe/Madrid" required>
      </div>
    </div>
    <label class="check"><input type="checkbox" name="allowUserPasswordChange"${settings.allowUserPasswordChange ? " checked" : ""}> Permitir que los usuarios cambien su contraseña (los admins siempre pueden)</label>
    <label class="check"><input type="checkbox" name="requireMfaForStaff"${settings.requireMfaForStaff ? " checked" : ""}> Exigir verificación en dos pasos (MFA) a administradores y moderadores</label>
    <p class="hint">Actívalo después de configurar tu propia MFA. Si te quedas fuera, usa <code>npm run mfa:reset -- usuario</code>.</p>
  </div>

  <div class="section settings-block" id="settings-activity" data-settings-search="actividad historial navegación usuarios límites">
    <h3>Actividad</h3>
    <label class="check"><input type="checkbox" name="activityEnabled"${settings.activityEnabled ? " checked" : ""}> Registrar actividad de navegación y juegos</label>
    <label class="check"><input type="checkbox" name="allowUserHistoryClear"${settings.allowUserHistoryClear ? " checked" : ""}> Permitir que los usuarios vacíen su propio historial</label>
    <div class="field-grid">
      <div>
        <label for="activityPerUser">Máximo por usuario</label>
        <input id="activityPerUser" name="activityPerUser" type="number" min="0" max="2000" value="${settings.activityPerUser}" required>
      </div>
      <div>
        <label for="activityTotal">Máximo total</label>
        <input id="activityTotal" name="activityTotal" type="number" min="0" max="10000" value="${settings.activityTotal}" required>
      </div>
    </div>
    <p class="hint">0 significa sin límite: el historial se conserva para siempre.</p>
  </div>

  <div class="section settings-block" id="settings-usage" data-settings-search="uso analítica analitica preferencias clics funciones algoritmo">
    <h3>Uso del panel</h3>
    <label class="check"><input type="checkbox" name="usageAnalytics"${settings.usageAnalytics !== false ? " checked" : ""}> Registrar qué funciones del panel se usan</label>
    <p class="hint">Guarda clics, envíos de formularios y tiempo por página dentro del panel. No guarda el contenido de las webs, las direcciones visitadas ni lo que se escribe. El perfil de cada usuario decae con el tiempo y se borra a los 90 días. Cada usuario puede desactivarlo en su cuenta.</p>
  </div>

  <div class="section settings-block" id="settings-performance" data-settings-search="rendimiento ancho banda wisp streams conexiones buffer latencia juegos">
    <h3>Rendimiento del proxy</h3>
    <div class="field-grid">
      <div>
        <label for="proxyBandwidthPerUserKbps">Ancho de banda por usuario (Kbps, 0 = sin límite)</label>
        <input id="proxyBandwidthPerUserKbps" name="proxyBandwidthPerUserKbps" type="number" min="0" max="100000" step="250" value="${esc(settings.proxyBandwidthPerUserKbps ?? 25000)}" required>
      </div>
      <div>
        <label for="proxyMaxStreamsPerUser">Máximo de streams por usuario</label>
        <input id="proxyMaxStreamsPerUser" name="proxyMaxStreamsPerUser" type="number" min="8" max="128" value="${esc(settings.proxyMaxStreamsPerUser ?? 64)}" required>
      </div>
      <div>
        <label for="proxyMaxConnectionsPerUser">Conexiones Wisp simultáneas por usuario</label>
        <input id="proxyMaxConnectionsPerUser" name="proxyMaxConnectionsPerUser" type="number" min="1" max="10" value="${esc(settings.proxyMaxConnectionsPerUser ?? 6)}" required>
      </div>
      <div>
        <label for="proxyWispBufferMB">Búfer de descarga por conexión (MB)</label>
        <input id="proxyWispBufferMB" name="proxyWispBufferMB" type="number" min="1" max="32" value="${esc(settings.proxyWispBufferMB ?? 8)}" required>
      </div>
    </div>
    <label class="check"><input type="checkbox" name="blockAds"${settings.blockAds ? " checked" : ""}> Bloquear anuncios y rastreadores (mejora Poki y webs con mucha publicidad)</label>
    <label class="check"><input type="checkbox" name="adsEnabled"${settings.adsEnabled !== false ? " checked" : ""}> Mostrar anuncios en la app (solo usuarios Free)</label>
    <label>Anuncios cada (páginas vistas)</label>
    <input type="number" name="adsEveryNPages" min="1" max="50" value="${esc(settings.adsEveryNPages ?? 10)}" style="width:120px">
    <label>ID de cliente AdSense (ca-pub-…)</label>
    <input name="adsenseClient" value="${esc(settings.adsenseClient || "")}" placeholder="ca-pub-1234567890123456">
    <label>Slot de AdSense</label>
    <input name="adsenseSlot" value="${esc(settings.adsenseSlot || "")}" placeholder="1234567890">
    <p class="hint">El límite de ancho de banda es por usuario y suma subida y bajada; ${esc(settings.proxyBandwidthPerUserKbps ?? 25000)} Kbps ≈ ${esc(Math.round((settings.proxyBandwidthPerUserKbps ?? 25000) / 1000))} Mbps (0 = sin límite). El vídeo de los CDN conocidos usa un cupo aparte para que las miniaturas no le quiten velocidad al reproductor. Un stream es una conexión de red de la web (imágenes, vídeo, juegos…). Si hay muchos usuarios, baja el ancho de banda o los streams antes que el búfer.</p>
    <p class="hint">La cuenta del creador queda fuera de estos límites: sin tope de ancho de banda, streams ni conexiones, aunque el grupo tenga reglas más bajas.</p>
    <p class="hint">Lista real de bloqueo: <b>${esc(adblock.count || 0)}</b> dominios${adblock.updatedAt ? ` · actualizada ${esc(fmtDate(adblock.updatedAt))}` : " · pendiente de descargar"}.</p>
    <form method="post" action="/api/admin/adblock/update" style="margin-top:8px" data-island-busy="Actualizando lista…">
      <button class="small" type="submit">Actualizar lista de anuncios</button>
    </form>
  </div>

  <div class="section settings-block" id="settings-chat" data-settings-search="chat mensajes usuarios grupos privados retención adjuntos">
    <h3>Chat</h3>
    <label class="check"><input type="checkbox" name="chatEnabled"${settings.chatEnabled ? " checked" : ""}> Activar el chat entre usuarios</label>
    <label class="check"><input type="checkbox" name="chatShowOnline"${settings.chatShowOnline ? " checked" : ""}> Mostrar cuántos usuarios están conectados</label>
    <label class="check"><input type="checkbox" name="chatAllowUserDelete"${settings.chatAllowUserDelete ? " checked" : ""}> Permitir que cada usuario borre sus propios mensajes</label>
    <label class="check"><input type="checkbox" name="pushEnabled"${settings.pushEnabled !== false ? " checked" : ""}> Enviar notificaciones push del chat al navegador</label>
    <div class="field-grid">
      <div>
        <label for="chatTitle">Título visible</label>
        <input id="chatTitle" name="chatTitle" value="${esc(settings.chatTitle || "")}" maxlength="60" required>
      </div>
      <div>
        <label for="chatMaxLength">Longitud máxima por mensaje</label>
        <input id="chatMaxLength" name="chatMaxLength" type="number" min="20" max="2000" value="${settings.chatMaxLength}" required>
      </div>
      <div>
        <label for="chatSlowModeSeconds">Espera entre mensajes (segundos)</label>
        <input id="chatSlowModeSeconds" name="chatSlowModeSeconds" type="number" min="0" max="300" value="${settings.chatSlowModeSeconds}" required>
      </div>
      <div>
        <label for="chatMaxPerMinute">Máximo de mensajes por minuto</label>
        <input id="chatMaxPerMinute" name="chatMaxPerMinute" type="number" min="1" max="120" value="${settings.chatMaxPerMinute}" required>
      </div>
      <div>
        <label for="chatMaxMessages">Mensajes guardados (máximo)</label>
        <input id="chatMaxMessages" name="chatMaxMessages" type="number" min="100" max="5000" value="${settings.chatMaxMessages}" required>
      </div>
      <div>
        <label for="chatRetentionDays">Días de retención</label>
        <input id="chatRetentionDays" name="chatRetentionDays" type="number" min="1" max="365" value="${settings.chatRetentionDays}" required>
      </div>
      <div>
        <label for="chatUploadMaxPerMinute">Subidas por minuto</label>
        <input id="chatUploadMaxPerMinute" name="chatUploadMaxPerMinute" type="number" min="1" max="60" value="${settings.chatUploadMaxPerMinute}" required>
      </div>
      <div>
        <label for="chatUploadMaxTotalMB">Almacenamiento total de adjuntos (MB)</label>
        <input id="chatUploadMaxTotalMB" name="chatUploadMaxTotalMB" type="number" min="16" max="4096" value="${settings.chatUploadMaxTotalMB}" required>
      </div>
      <div>
        <label for="chatUploadMaxPerUserMB">Almacenamiento por usuario (MB)</label>
        <input id="chatUploadMaxPerUserMB" name="chatUploadMaxPerUserMB" type="number" min="8" max="1024" value="${settings.chatUploadMaxPerUserMB}" required>
      </div>
    </div>
    <label for="chatWelcome">Mensaje de bienvenida</label>
    <textarea id="chatWelcome" name="chatWelcome" maxlength="200" style="min-height:60px">${esc(settings.chatWelcome || "")}</textarea>
    <p class="hint">Los mensajes son texto plano: no se interpreta HTML ni Markdown. Los administradores y moderadores pueden borrar cualquier mensaje desde el chat.</p>
    <button class="small danger" type="submit" formaction="/api/admin/chat/clear" formmethod="post" onclick="return confirm('¿Vaciar todo el chat? Esta acción no se puede deshacer.')">Vaciar chat</button>
  </div>

  <div class="section settings-block" id="settings-localify" data-settings-search="localify música enlaces públicos compartir sin cuenta">
    <h3>Localify</h3>
    <label class="check"><input type="checkbox" name="localifyPublicLinks"${settings.localifyPublicLinks !== false ? " checked" : ""}> Permitir enlaces públicos de canciones (sin cuenta)</label>
    <p class="hint">Si se desactiva, no se podrán crear enlaces nuevos y los existentes dejarán de abrir. Cada dueño decide canción por canción; el creador y los admins pueden desactivarlos.</p>
  </div>

  <div class="section settings-block" id="settings-support-ai" data-settings-search="ia soporte asistente opencode go hy4 flash modelo consumo tokens errores jev 1.14 clasificar clasificación mensaje error pregunta solicitud queja falta de respeto agradecimiento">
    <h3>IA de soporte</h3>
    <label class="check"><input type="checkbox" name="supportAiEnabled"${settings.supportAiEnabled ? " checked" : ""}> Activar la IA de soporte (Hy4 Flash)</label>
    <p class="hint">Flujo: primero los presets, después la IA y, si no se resuelve, el staff. La IA no ejecuta acciones ni cierra el chat sin confirmación del usuario.</p>
    <p class="hint">Cada mensaje del usuario se envía a <strong>Jev 1.14</strong> (OpenCode Go, la misma clave API) para clasificarlo como error, pregunta, solicitud, queja, falta de respeto, agradecimiento u otro antes de responder. La clasificación se pasa a la IA de soporte y queda en la ficha del staff.</p>
    <div class="field-grid">
      <div>
        <label for="supportAiModel">Modelo</label>
        <select id="supportAiModel" name="supportAiModel">
          <option value="hy4-flash"${settings.supportAiModel === "hy4-flash" ? " selected" : ""}>Hy4 Flash</option>
          <option value="hy4"${settings.supportAiModel === "hy4" ? " selected" : ""}>Hy4</option>
        </select>
      </div>
      <div>
        <label for="supportAiCodeAccess">Acceso al código</label>
        <select id="supportAiCodeAccess" name="supportAiCodeAccess">
          <option value="all"${(settings.supportAiCodeAccess || "all") === "all" ? " selected" : ""}>Todos (con filtro anti-fuga)</option>
          <option value="staff"${settings.supportAiCodeAccess === "staff" ? " selected" : ""}>Solo staff y creador</option>
          <option value="off"${settings.supportAiCodeAccess === "off" ? " selected" : ""}>Desactivado</option>
        </select>
      </div>
      <div>
        <label for="supportAiMaxMessages">Mensajes de contexto</label>
        <input id="supportAiMaxMessages" name="supportAiMaxMessages" type="number" min="4" max="24" value="${esc(settings.supportAiMaxMessages ?? 12)}" required>
      </div>
      <div>
        <label for="supportAiMaxPerHour">Consultas por hora y usuario</label>
        <input id="supportAiMaxPerHour" name="supportAiMaxPerHour" type="number" min="1" max="200" value="${esc(settings.supportAiMaxPerHour ?? 30)}" required>
      </div>
      <div>
        <label for="supportAiTimeoutMs">Tiempo máximo (ms)</label>
        <input id="supportAiTimeoutMs" name="supportAiTimeoutMs" type="number" min="3000" max="60000" step="1000" value="${esc(settings.supportAiTimeoutMs ?? 15000)}" required>
      </div>
    </div>
    <p class="hint">Estado: <b>${supportAi.keyConfigured ? "API key configurada" : "falta OPENCODE_API_KEY"}</b> · Modelo: <b>${esc(supportAi.model || settings.supportAiModel || "hy4-flash")}</b> · Clasificador: <b>${esc(supportAi.jevModel || "jev-1.14")} (cada mensaje)</b> · Código: <b>${esc(supportAi.codeAccess || settings.supportAiCodeAccess || "all")}</b></p>
    <div class="field-grid">
      <div><span class="muted">Consultas (7 días)</span><strong>${esc(supportAi.usage?.total?.requests || 0)}</strong></div>
      <div><span class="muted">Tokens entrada</span><strong>${esc(supportAi.usage?.total?.input || 0)}</strong></div>
      <div><span class="muted">Tokens salida</span><strong>${esc(supportAi.usage?.total?.output || 0)}</strong></div>
      <div><span class="muted">Coste estimado</span><strong>$${esc(Number(supportAi.usage?.total?.cost || 0).toFixed(4))}</strong></div>
      <div><span class="muted">Errores</span><strong>${esc(supportAi.usage?.total?.errors || 0)}</strong></div>
      <div><span class="muted">Búsquedas de código</span><strong>${esc(supportAi.usage?.total?.codeSearches || 0)}</strong></div>
      <div><span class="muted">Lecturas de código</span><strong>${esc(supportAi.usage?.total?.codeReads || 0)}</strong></div>
      <div><span class="muted">Intentos bloqueados</span><strong>${esc(supportAi.usage?.total?.leaks || 0)}</strong></div>
      <div><span class="muted">Clasificaciones Jev (7 días)</span><strong>${esc(supportAi.usage?.total?.classificationRequests || 0)}</strong></div>
      <div><span class="muted">Errores Jev</span><strong>${esc(supportAi.usage?.total?.classificationErrors || 0)}</strong></div>
    </div>
    ${supportAi.usage?.lastError ? `<p class="warn">Último error: ${esc(supportAi.usage.lastError.message)} · ${esc(fmtDate(supportAi.usage.lastError.at))}</p>` : ""}
    ${supportAi.usage?.lastClassificationError ? `<p class="warn">Último error de clasificación Jev: ${esc(supportAi.usage.lastClassificationError.message)} · ${esc(fmtDate(supportAi.usage.lastClassificationError.at))}</p>` : ""}
    <div class="actions" style="margin-top:10px">
      <button class="small" type="button" id="support-ai-test">Probar IA</button>
      <span class="muted" id="support-ai-test-result" style="white-space:pre-wrap"></span>
    </div>
  </div>

  <div class="section settings-block" id="settings-maintenance" data-settings-search="mantenimiento aviso acceso administradores">
    <h3>Mantenimiento</h3>
    <label class="check"><input type="checkbox" name="maintenanceMode"${settings.maintenanceMode ? " checked" : ""}> Activar modo mantenimiento (solo administradores)</label>
    <label for="maintenanceMessage">Mensaje para los usuarios</label>
    <textarea id="maintenanceMessage" name="maintenanceMessage" maxlength="300" style="min-height:60px">${esc(settings.maintenanceMessage)}</textarea>
  </div>

  <div class="section settings-block" id="settings-quarantine" data-settings-search="cuarentena seguridad bloqueo conexiones">
    <h3>Cuarentena</h3>
    <label class="check"><input type="checkbox" name="quarantineMode"${settings.quarantineMode ? " checked" : ""}> Activar cuarentena (solo administradores)</label>
    <label for="quarantineMessage">Mensaje para los usuarios</label>
    <textarea id="quarantineMessage" name="quarantineMessage" maxlength="300" style="min-height:60px">${esc(settings.quarantineMessage || "")}</textarea>
    <p class="hint">Al activarla se rechazan nuevas peticiones de webs y se cierran las conexiones abiertas de usuarios.</p>
    <p class="hint"><a class="small" href="/admin/schedules">Programar mantenimiento y cuarentena</a></p>
  </div>

  <div class="section settings-block" id="settings-sites" data-settings-search="sitios dominios permitidos prohibidos lista negra blanca categorías adultos apuestas social">
    <h3>Sitios y modo de acceso</h3>
    <label class="check"><input type="checkbox" name="proxyAllowStaffBrowsing"${settings.proxyAllowStaffBrowsing ? " checked" : ""}> Permitir que administradores y moderadores naveguen por webs de terceros (no recomendado)</label>
    <p class="hint">Por seguridad, las cuentas de gestión no navegan por el proxy. Si lo activas, una web maliciosa podría intentar actuar con los permisos de esa cuenta.</p>
    <label for="accessMode">Modo</label>
    <select id="accessMode" name="accessMode">
      <option value="blacklist"${settings.accessMode === "blacklist" ? " selected" : ""}>Lista negra: se permite todo salvo los prohibidos</option>
      <option value="allowlist"${settings.accessMode === "allowlist" ? " selected" : ""}>Lista blanca: solo se permiten los listados</option>
    </select>
    <label for="allowedSites">Dominios permitidos (uno por línea)</label>
    <textarea id="allowedSites" name="allowedSites" style="min-height:100px" placeholder="ejemplo.com&#10;otro-sitio.org">${esc((settings.allowedSites || []).join("\n"))}</textarea>
    <label for="blockedSites">Dominios prohibidos (uno por línea, opcional: dominio | mensaje)</label>
    <textarea id="blockedSites" name="blockedSites" style="min-height:120px" placeholder="ejemplo.com | No permitido&#10;otro-sitio.org">${esc(
			(settings.blockedSites || [])
				.map((h) =>
					settings.siteMessages?.[h] ? `${h} | ${settings.siteMessages[h]}` : h,
				)
				.join("\n"),
		)}</textarea>
    <div class="field-grid">
      <div>
        <label for="defaultBlockMessage">Mensaje de bloqueo por defecto</label>
        <input id="defaultBlockMessage" name="defaultBlockMessage" value="${esc(settings.defaultBlockMessage || "")}" maxlength="300">
      </div>
      <div>
        <label for="allowlistMessage">Mensaje de lista blanca</label>
        <input id="allowlistMessage" name="allowlistMessage" value="${esc(settings.allowlistMessage || "")}" maxlength="300">
      </div>
    </div>
    <h3 style="margin-top:24px">Categorías</h3>
    <label class="check"><input type="checkbox" name="categories" value="adult"${settings.categories?.includes("adult") ? " checked" : ""}> Adultos</label>
    <label class="check"><input type="checkbox" name="categories" value="gambling"${settings.categories?.includes("gambling") ? " checked" : ""}> Apuestas</label>
    <label class="check"><input type="checkbox" name="categories" value="social"${settings.categories?.includes("social") ? " checked" : ""}> Redes sociales</label>
    <div class="field-grid">
      <div><label for="categoryMessageAdult">Mensaje adultos</label><input id="categoryMessageAdult" name="categoryMessageAdult" value="${esc(settings.categoryMessages?.adult || "")}" maxlength="300"></div>
      <div><label for="categoryMessageGambling">Mensaje apuestas</label><input id="categoryMessageGambling" name="categoryMessageGambling" value="${esc(settings.categoryMessages?.gambling || "")}" maxlength="300"></div>
    </div>
    <label for="categoryMessageSocial">Mensaje redes sociales</label>
    <input id="categoryMessageSocial" name="categoryMessageSocial" value="${esc(settings.categoryMessages?.social || "")}" maxlength="300">
    <button class="small" type="submit" formaction="/api/admin/categories/refresh" formmethod="post" style="margin-top:10px">Actualizar listas ahora</button>
    <p class="hint">Se bloquea el dominio completo y sus subdominios. En modo lista blanca, la lista de prohibidos y las categorías se ignoran. Los administradores pueden acceder.</p>
  </div>

  <div class="section settings-block" id="settings-language" data-settings-search="idioma español inglés catalán language">
    <h3>Idioma de la interfaz</h3>
    <label for="language">Idioma por defecto</label>
    <select id="language" name="language">
      <option value="es"${settings.language === "es" ? " selected" : ""}>Español</option>
      <option value="en"${settings.language === "en" ? " selected" : ""}>English</option>
      <option value="ca"${settings.language === "ca" ? " selected" : ""}>Català</option>
    </select>
  </div>

  <div class="section settings-block" id="settings-backups" data-settings-search="copias backup métricas token retención">
    <h3>Copias y métricas</h3>
    <label class="check"><input type="checkbox" name="backupEnabled"${settings.backupEnabled ? " checked" : ""}> Copia automática diaria (sobre las 03:00)</label>
    <div class="field-grid">
      <div>
        <label for="backupRetentionDays">Días de retención</label>
        <input id="backupRetentionDays" name="backupRetentionDays" type="number" min="1" max="90" value="${settings.backupRetentionDays}" required>
      </div>
      <div>
        <label for="metricsToken">Token de /metrics (vacío = desactivado)</label>
        <input id="metricsToken" name="metricsToken" value="${esc(settings.metricsToken || "")}" maxlength="64">
      </div>
    </div>
  </div>

  <div class="section settings-block" id="settings-landing" data-settings-search="portada título subtítulo buscador enlaces rápidos favoritos">
    <h3>Portada y búsqueda</h3>
    <div class="field-grid">
      <div>
        <label for="landingTitle">Título</label>
        <input id="landingTitle" name="landingTitle" value="${esc(settings.landingTitle)}" maxlength="60" required>
      </div>
      <div>
        <label for="defaultSearchEngine">Buscador por defecto</label>
        <select id="defaultSearchEngine" name="defaultSearchEngine">
          <option value="duckduckgo"${settings.defaultSearchEngine === "duckduckgo" ? " selected" : ""}>DuckDuckGo</option>
          <option value="google"${settings.defaultSearchEngine === "google" ? " selected" : ""}>Google</option>
          <option value="bing"${settings.defaultSearchEngine === "bing" ? " selected" : ""}>Bing</option>
        </select>
      </div>
    </div>
    <label for="landingSubtitle">Subtítulo</label>
    <textarea id="landingSubtitle" name="landingSubtitle" maxlength="200" style="min-height:60px">${esc(settings.landingSubtitle)}</textarea>
    <label>Enlaces rápidos (máximo 8)</label>
    <div id="links-editor">${linkRows}</div>
    <button class="small" type="button" onclick="addLink()">Añadir enlace</button>
  </div>

  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <div class="settings-final-actions">
    <button class="primary" type="submit">Guardar ajustes</button>
    <span class="settings-dirty" id="settings-dirty-bottom" aria-live="polite">Sin cambios</span>
  </div>
</div>
</form>

<div class="card">
  <h2>Restablecer</h2>
  <p class="muted">Vuelve a los valores de fábrica. No afecta a usuarios ni contraseñas.</p>
  <form method="post" action="/api/admin/settings/reset" onsubmit="return confirm('¿Restablecer todos los ajustes?')">
    <button class="small danger" type="submit">Restablecer ajustes</button>
  </form>
</div>
<script>
function addLink() {
  const row = document.createElement("div");
  row.className = "link-row";
  row.innerHTML = '<input name="linkLabel" maxlength="40" placeholder="Nombre" aria-label="Nombre">' +
    '<input name="linkUrl" placeholder="https://…" aria-label="URL">' +
    '<button class="small danger" type="button">Quitar</button>';
  row.querySelector("button").addEventListener("click", () => row.remove());
  document.getElementById("links-editor").appendChild(row);
}
const settingsForm = document.querySelector('form[action="/api/admin/settings"]');
if (settingsForm) settingsForm.reset();
if (settingsForm) {
  const changedField = document.getElementById("settings-changed");
  const nameLabels = {
    linkLabel: "Enlaces rápidos",
    linkUrl: "Enlaces rápidos",
    linkIcon: "Enlaces rápidos",
    blockedSites: "Sitios bloqueados",
    allowedSites: "Sitios permitidos",
    categories: "Categorías",
    categoryMessageAdult: "Mensaje de categoría",
    categoryMessageGambling: "Mensaje de categoría",
    categoryMessageSocial: "Mensaje de categoría",
  };
  const fieldLabel = (el) => {
    if (nameLabels[el.name]) return nameLabels[el.name];
    const text = el.labels?.[0]?.textContent || "";
    if (text.trim()) return text.replace(/\\s+/g, " ").trim().slice(0, 80);
    if (el.id) {
      const label = settingsForm.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (label?.textContent?.trim()) {
        return label.textContent.replace(/\\s+/g, " ").trim().slice(0, 80);
      }
    }
    return el.getAttribute("aria-label") || el.name || "";
  };
  const collectChanged = () => {
    const changed = [];
    for (const el of settingsForm.elements) {
      if (!el.name || el.type === "hidden" || el.disabled) continue;
      if (["submit", "button", "reset", "file"].includes(el.type)) continue;
      let isChanged = false;
      if (el.type === "checkbox" || el.type === "radio") {
        isChanged = el.checked !== el.defaultChecked;
      } else if (el.tagName === "SELECT") {
        const now = [...el.selectedOptions].map((option) => option.value).join("\\u0000");
        const initial = [...el.options]
          .filter((option) => option.defaultSelected)
          .map((option) => option.value)
          .join("\\u0000");
        isChanged = now !== initial;
      } else {
        isChanged = el.value !== el.defaultValue;
      }
      if (isChanged) changed.push(fieldLabel(el));
    }
    const unique = [...new Set(changed)].filter(Boolean);
    return unique.slice(0, 12).join(", ") + (unique.length > 12 ? " (+" + (unique.length - 12) + ")" : "");
  };
  const search = document.getElementById("settings-search");
  const blocks = [...document.querySelectorAll(".settings-block")];
  const empty = document.getElementById("settings-empty");
  const dirtyLabels = [
    document.getElementById("settings-dirty"),
    document.getElementById("settings-dirty-bottom"),
  ].filter(Boolean);
  let dirty = false;
  const updateDirty = (value) => {
    dirty = value;
    for (const label of dirtyLabels) {
      label.textContent = dirty ? "Cambios sin guardar" : "Sin cambios";
      label.classList.toggle("dirty", dirty);
    }
  };
  settingsForm.addEventListener("input", (event) => {
    if (event.target.id !== "settings-search") updateDirty(true);
  });
  settingsForm.addEventListener("change", (event) => {
    if (event.target.id !== "settings-search") updateDirty(true);
  });
  settingsForm.addEventListener("submit", () => {
    updateDirty(false);
    if (changedField) changedField.value = collectChanged();
  });
  if (search) {
    search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
    search.addEventListener("input", () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      for (const block of blocks) {
        const haystack = ((block.dataset.settingsSearch || "") + " " + block.textContent).toLowerCase();
        const matches = !query || haystack.includes(query);
        block.hidden = !matches;
        if (matches) visible += 1;
      }
      if (empty) empty.hidden = visible > 0;
    });
  }
  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      settingsForm.requestSubmit();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });
}
const aiTest = document.getElementById("support-ai-test");
if (aiTest) {
  aiTest.addEventListener("click", async () => {
    const out = document.getElementById("support-ai-test-result");
    aiTest.disabled = true;
    if (out) out.textContent = "Probando…";
    try {
      const response = await fetch("/api/admin/support-ai/test", {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "La prueba falló.");
      const cls = data.classification;
      const clsText = cls
        ? cls.status === "ok"
          ? " · Jev: " + (cls.label || cls.type || "otro") + " (" + Math.round((Number(cls.probability || cls.confidence) || 0) * 100) + "%)"
          : " · Jev: error (" + (cls.error || "sin clasificar") + ")"
        : "";
      if (out) out.textContent = (data.model || "hy4-flash") + " · " + (data.action || "continue") + clsText + "\\n" + (data.reply || "");
    } catch (error) {
      if (out) out.textContent = error.message;
    } finally {
      aiTest.disabled = false;
    }
  });
}
</script>`;
	return shell("Ajustes · Administración", body, { user, topbar: topbar(user), wide: true });
}

export function auditPage({
	user,
	events = [],
	users = [],
	actions = [],
	filters = {},
	canManage = false,
	canClear = false,
	integrity = { ok: true, count: 0 },
	notice = "",
} = {}) {
	const actorOptions = users
		.map(
			(u) =>
				`<option value="${esc(u.username)}"${filters.actor?.toLowerCase() === u.username.toLowerCase() ? " selected" : ""}>${esc(u.username)}</option>`,
		)
		.join("");
	const actionOptions = actions
		.map(
			(a) =>
				`<option value="${esc(a)}"${filters.action === a ? " selected" : ""}>${esc(a)}</option>`,
		)
		.join("");
	const query = new URLSearchParams();
	if (filters.actor) query.set("actor", filters.actor);
	if (filters.action) query.set("action", filters.action);
	const csvQuery = query.toString() ? `?${query}` : "";

	const rows = events
		.map(
			(e) => `<tr>
  <td class="mono">${esc(fmtDate(e.at))}</td>
  <td><strong>${esc(e.actor)}</strong></td>
  <td class="mono">${esc(e.action)}</td>
  <td>${esc(e.target || "—")}</td>
  <td>${esc(e.detail || "")}</td>
  <td class="mono">${esc(e.ip || "—")}</td>
  <td>${esc((e.userAgent || "").slice(0, 60))}</td>
</tr>`,
		)
		.join("");

	const body = `
${adminTabs("audit", user.role)}
<div class="card">
  <h1>Auditoría</h1>
  <p class="muted">Registro de accesos y acciones de administración. Últimos 300 eventos filtrados.</p>
  ${integrity.ok ? `<p class="msg ok integrity-ok">Cadena de integridad verificada (${esc(integrity.count)} eventos).</p>` : `<p class="msg error integrity-error">La cadena de auditoría está rota en el evento ${esc(integrity.index)}. Revisa si alguien ha modificado <code>data/audit.json</code>. Si hiciste una limpieza manual, ejecuta <code>npm run audit:rebuild</code>.</p>`}
  <form method="get" action="/admin/audit" class="filter">
    <select name="actor" aria-label="Filtrar por usuario">
      <option value="">Todos los usuarios</option>
      ${actorOptions}
    </select>
    <select name="action" aria-label="Filtrar por acción">
      <option value="">Todas las acciones</option>
      ${actionOptions}
    </select>
    <button class="small" type="submit">Filtrar</button>
    <a href="/admin/audit">Quitar filtros</a>
    ${canManage ? `<a class="small" href="/admin/audit.csv${csvQuery}" style="margin-left:auto">Exportar CSV</a>` : ""}
  </form>
  ${canClear ? `<form method="post" action="/api/admin/audit/clear" class="filter" onsubmit="return confirm('¿Vaciar toda la auditoría?')">
    <button class="small danger" type="submit">Vaciar auditoría</button>
  </form>` : ""}
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${
		rows
			? `<div class="scroll"><table>
    <thead><tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Objetivo</th><th>Detalle</th><th>IP</th><th>Navegador</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`
			: '<p class="empty">No hay eventos para estos filtros.</p>'
	}
</div>`;
	return shell("Auditoría · Administración", body, { user, topbar: topbar(user) });
}

export function systemFilesPage({
	user,
	roots = [],
	root = "pi",
	currentPath = "",
	entries = null,
	file = null,
	truncated = false,
} = {}) {
	const rootInfo = roots.find((item) => item.key === root) || roots[0] || {};
	const rootHref = `/admin/system/files?root=${encodeURIComponent(root)}`;
	const segments = String(currentPath || "").split("/").filter(Boolean);
	const crumbs = [`<a href="${rootHref}">${esc(rootInfo.label || root)}</a>`];
	let accumulated = "";
	for (const segment of segments) {
		accumulated = accumulated ? `${accumulated}/${segment}` : segment;
		crumbs.push(
			`<a href="${rootHref}&path=${encodeURIComponent(accumulated)}">${esc(segment)}</a>`,
		);
	}
	const rootTabs = roots
		.map(
			(item) =>
				`<a class="small${item.key === root ? " primary-small" : ""}" href="/admin/system/files?root=${encodeURIComponent(item.key)}">${esc(item.label)}</a>`,
		)
		.join("");
	const parent = segments.length ? segments.slice(0, -1).join("/") : "";
	const rows = (entries || [])
		.map((entry) => {
			const href =
				entry.type === "link"
					? ""
					: `${rootHref}&path=${encodeURIComponent(entry.path)}`;
			const name = href
				? `<a href="${href}">${esc(entry.name)}</a>`
				: `<span>${esc(entry.name)}</span>`;
			const type =
				entry.type === "directory"
					? '<span class="badge">carpeta</span>'
					: entry.type === "link"
						? '<span class="badge">enlace</span>'
						: '<span class="badge muted-badge">archivo</span>';
			const download =
				entry.type === "file"
					? `<a class="small" href="${rootHref}&path=${encodeURIComponent(entry.path)}&download=1">Descargar</a>`
					: "";
			return `<tr>
  <td>${name}${entry.type === "link" ? `<br><span class="muted mono">${esc(entry.link)}</span>` : ""}</td>
  <td>${type}</td>
  <td class="num">${entry.type === "file" ? esc(fmtBytes(entry.size)) : "—"}</td>
  <td class="mono">${esc(fmtDate(entry.mtime))}</td>
  <td class="actions">${download}</td>
</tr>`;
		})
		.join("");
	const listing = `<div class="file-path">${crumbs.join('<span aria-hidden="true">/</span>')}</div>
<p class="hint">Enlaces simbólicos no se siguen. Solo se muestran archivos dentro del contexto del proxy.</p>
${truncated ? '<p class="warn">Mostrando las primeras 500 entradas.</p>' : ""}
<div class="table-wrap">
  <table class="table system-files-table">
    <thead><tr><th>Nombre</th><th>Tipo</th><th class="num">Tamaño</th><th>Modificado</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="empty">Carpeta vacía.</td></tr>'}</tbody>
  </table>
</div>`;
	const preview = file
		? `<div class="file-path">${crumbs.join('<span aria-hidden="true">/</span>')}</div>
<p class="muted">${esc(fmtBytes(file.size))} · ${esc(fmtDate(file.mtime))}</p>
${file.binary ? '<p class="empty">Es un archivo binario; no se muestra el contenido.</p>' : `<pre class="panel file-preview">${esc(file.text)}</pre>`}
${file.truncated ? '<p class="hint">Vista previa limitada a 128 KB.</p>' : ""}
<div class="actions">
  <a class="small" href="${rootHref}${parent ? `&path=${encodeURIComponent(parent)}` : ""}">Volver a la carpeta</a>
  <a class="small primary-small" href="${rootHref}&path=${encodeURIComponent(currentPath)}&download=1">Descargar archivo</a>
</div>`
		: "";
	const body = `
${adminTabs("system", "creator")}
<div class="page-head">
  <div>
    <h1>Archivos del proxy</h1>
    <p class="muted">Solo el creador. Puede contener datos sensibles del proxy.</p>
  </div>
  <div class="actions"><a class="small" href="/admin/system">Volver a Sistema</a></div>
</div>
<div class="card">
  <div class="actions" style="margin-bottom:14px">${rootTabs}</div>
  ${file ? preview : listing}
</div>`;
	return shell("Archivos del sistema · Administración", body, {
		user,
		topbar: topbar(user),
		wide: true,
	});
}

export function systemPage({
	user,
	stats,
	services = {},
	funnel = {},
	counts = {},
	url = "",
	backups = [],
	nodes = {},
	notice = "",
	error = "",
} = {}) {
	const serviceRow = (name, state) =>
		`<tr><td><strong>${esc(name)}</strong></td><td><span class="badge${state === "active" ? " current" : " blocked"}">${esc(state)}</span></td></tr>`;
	const diskPercent = stats.disk.total
		? Math.round((stats.disk.used / stats.disk.total) * 100)
		: 0;
	const appNode = nodes.app || {};
	const dataNode = nodes.data || {};
	const workerNode = nodes.worker || {};
	const diskLabel = (disk) =>
		disk?.total ? `${fmtBytes(disk.free)} libres de ${fmtBytes(disk.total)}` : "—";
	const loadLabel = (load) =>
		Array.isArray(load) && load.length
			? load.map((value) => Number(value).toFixed(2)).join(" · ")
			: "—";
	const nodeBadge = (online, text) =>
		`<span class="badge${online ? " current" : " blocked"}">${esc(text)}</span>`;

	const body = `
${adminTabs("system")}
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <h1>Sistema</h1>
  <p class="muted">Estado del servidor y del proxy.</p>
  <div class="system-nodes">
    <section class="system-node">
      <span class="badge">Aplicación y Wisp principal</span>
      <h2>${esc(appNode.hostname || "—")}</h2>
      <p class="node-host">${esc(appNode.address || "")}</p>
      <dl>
        <dt>Sistema</dt><dd>${esc(appNode.platform || "—")} · ${esc(appNode.arch || "")}</dd>
        <dt>Node</dt><dd>${esc(appNode.node || "—")}</dd>
        <dt>Uptime</dt><dd>${appNode.uptime ? esc(fmtDuration(appNode.uptime)) : "—"}</dd>
        <dt>Carga</dt><dd>${esc(loadLabel(appNode.load))}</dd>
        <dt>RAM</dt><dd>${appNode.memTotal ? `${esc(fmtBytes(appNode.memFree))} libres de ${esc(fmtBytes(appNode.memTotal))}` : "—"}</dd>
        <dt>Disco del sistema</dt><dd>${esc(diskLabel(appNode.disk))}</dd>
      </dl>
    </section>
    <section class="system-node">
      <span class="badge">Datos y copias</span>
      <h2>${esc(dataNode.hostname || "—")}</h2>
      <p class="node-host">${esc(dataNode.source || "")}</p>
      <dl>
        <dt>Estado</dt><dd>${nodeBadge(dataNode.online, dataNode.online ? "montado" : "sin montar")}</dd>
        <dt>Montaje en la Pi</dt><dd class="mono">${esc(dataNode.mountpoint || "—")}</dd>
        <dt>Sistema de archivos</dt><dd>${esc(dataNode.fstype || "—")}</dd>
        <dt>Espacio</dt><dd>${esc(diskLabel(dataNode.disk))}</dd>
        <dt>Uso</dt><dd>${dataNode.disk?.total ? `${Math.round((dataNode.disk.used / dataNode.disk.total) * 100)} %` : "—"}</dd>
      </dl>
    </section>
    <section class="system-node">
      <span class="badge">Wisp secundario</span>
      <h2>${esc(workerNode.hostname || "PC")}</h2>
      <p class="node-host">${esc(workerNode.address || "")}</p>
      <dl>
        <dt>Estado</dt><dd>${nodeBadge(workerNode.online, workerNode.online ? "en espera" : "sin conexión")}</dd>
        <dt>Sistema</dt><dd>${workerNode.online ? `${esc(workerNode.platform || "—")} · ${esc(workerNode.arch || "")}` : "—"}</dd>
        <dt>Uptime</dt><dd>${workerNode.online ? esc(fmtDuration(workerNode.uptime || 0)) : "—"}</dd>
        <dt>Carga</dt><dd>${workerNode.online ? esc(loadLabel(workerNode.load)) : "—"}</dd>
        <dt>RAM</dt><dd>${workerNode.online ? `${esc(fmtBytes(workerNode.memFree || 0))} libres de ${esc(fmtBytes(workerNode.memTotal || 0))}` : "—"}</dd>
        <dt>Conexiones</dt><dd>${workerNode.online ? `${esc(workerNode.connections || 0)} · ${esc(workerNode.streams || 0)} streams` : "—"}</dd>
      </dl>
    </section>
  </div>
  <p class="hint">La aplicación y el Wisp principal corren en la Pi. Los datos viven en el PC por NFS. El Wisp secundario del PC está encendido con peso 0 y solo entra cuando el balanceador lo activa.</p>
  <div class="card">
    <h2>Archivos del proxy</h2>
    <p class="muted">Explora las carpetas de la Pi y del PC. El contenido no se muestra hasta abrir el explorador.</p>
    <a class="small" href="/admin/system/files">Explorar archivos</a>
  </div>
  <div class="stats">
    <div class="stat"><div class="k">Uptime</div><div class="v">${esc(fmtDuration(stats.uptime))}</div></div>
    <div class="stat"><div class="k">Memoria del proceso</div><div class="v">${esc(fmtBytes(stats.procRss))}</div></div>
    <div class="stat"><div class="k">Memoria libre</div><div class="v">${esc(fmtBytes(stats.memFree))} <small>/ ${esc(fmtBytes(stats.memTotal))}</small></div></div>
    <div class="stat"><div class="k">Carga</div><div class="v">${stats.load.map((n) => n.toFixed(2)).join(" · ")}</div></div>
    <div class="stat"><div class="k">Disco</div><div class="v">${diskPercent}% <small>${esc(fmtBytes(stats.disk.free))} libres</small></div></div>
    <div class="stat"><div class="k">Node</div><div class="v">${esc(stats.node)}</div></div>
    <div class="stat"><div class="k">Proxy</div><div class="v">${esc(stats.version || "?")}</div></div>
  </div>
  <div class="grid">
    <div>
      <h2>Servicios</h2>
      <table><tbody>${serviceRow("webproxy", services.webproxy || "desconocido")}${serviceRow("apache2", services.apache2 || "desconocido")}</tbody></table>
    </div>
    <div>
      <h2>Datos</h2>
      <div class="stats" style="grid-template-columns:1fr 1fr">
        <div class="stat"><div class="k">Usuarios</div><div class="v">${counts.users || 0}</div></div>
        <div class="stat"><div class="k">Sesiones</div><div class="v">${counts.sessions || 0}</div></div>
        <div class="stat"><div class="k">Actividad</div><div class="v">${counts.activity || 0}</div></div>
        <div class="stat"><div class="k">Auditoría</div><div class="v">${counts.audit || 0}</div></div>
      </div>
    </div>
  </div>
  <div class="actions" style="margin:18px 0">
    <a class="small" href="/admin/logs">Ver logs del sistema</a>
  </div>
  <h2>Tailscale Funnel</h2>
  <p class="muted">URL pública: <a href="${esc(url)}">${esc(url)}</a></p>
  <pre class="panel">${esc(funnel.output || "Sin información")}</pre>
  <h2>Copias de seguridad</h2>
  <p class="muted">Cifradas con AES-256-GCM. No incluyen hashes de contraseña, notas, IPs, mensajes de bloqueo ni historial/chat. Al restaurar se conservan las contraseñas actuales de las cuentas existentes.</p>
  <div class="actions" style="margin-bottom:14px">
    <form method="post" action="/api/admin/backup/create" data-island-busy="Creando copia…">
      <button class="small" type="submit">Crear copia ahora</button>
    </form>
  </div>
  ${
		backups.length
			? `<div class="scroll"><table>
    <thead><tr><th>Archivo</th><th>Fecha</th><th>Tamaño</th><th></th></tr></thead>
    <tbody>${backups
			.map(
				(b) => `<tr>
      <td class="mono">${esc(b.name)}</td>
      <td class="mono">${esc(fmtDate(b.createdAt))}</td>
      <td>${esc(fmtBytes(b.size))}</td>
      <td><span class="muted">cifrada</span></td>
    </tr>`,
			)
			.join("")}</tbody>
  </table></div>
  <form method="post" action="/api/admin/backup/download" class="actions" style="margin-top:16px"
    onsubmit="return confirm('¿Descargar esta copia cifrada?')">
    <select name="name" required aria-label="Copia a descargar">
      ${backups.map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join("")}
    </select>
    <input name="password" type="password" placeholder="Tu contraseña" required aria-label="Contraseña para descargar">
    <button class="small" type="submit">Descargar cifrada</button>
  </form>
  <form method="post" action="/api/admin/backup/restore" style="margin-top:16px" data-island-busy="Restaurando copia…"
    onsubmit="return confirm('¿Restaurar esta copia? Se sobrescribirán los datos actuales.')">
    <label for="restore-name">Restaurar copia</label>
    <select id="restore-name" name="name" required>
      ${backups.map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join("")}
    </select>
    <div class="field-grid">
      <div><label for="restore-pass">Tu contraseña</label><input id="restore-pass" name="password" type="password" required></div>
      <div><label for="restore-confirm">Escribe RESTAURAR</label><input id="restore-confirm" name="confirm" required></div>
    </div>
    <button class="small danger" type="submit" style="margin-top:10px">Restaurar y reiniciar</button>
  </form>`
			: '<p class="empty">Todavía no hay copias guardadas.</p>'
	}
</div>`;
	return shell("Sistema · Administración", body, { user, topbar: topbar(user) });
}


const REPORT_TYPE_LABELS = {
	bug: "Bug funcional",
	security: "Seguridad",
	design: "Diseño / interfaz",
};
const REPORT_SEVERITY_LABELS = {
	low: "Baja",
	medium: "Media",
	high: "Alta",
	critical: "Crítica",
};
const REPORT_STATUS_LABELS = {
	open: "Abierto",
	triaged: "Triado",
	in_progress: "En curso",
	fixed: "Corregido",
	dismissed: "Descartado",
};

function reportStatusBadge(status) {
	return `<span class="badge report-status-${esc(status)}">${esc(REPORT_STATUS_LABELS[status] || status)}</span>`;
}

function reportForm(user, browser = "") {
	return `<div class="card report-form-card">
  <h2>Nuevo informe</h2>
  <p class="muted">Cuéntanos qué falla y dónde. Cuanto más concreto, más rápido se puede arreglar.</p>
  <form method="post" action="/api/reports">
    <div class="field-grid">
      <div>
        <label for="report-title">Título</label>
        <input id="report-title" name="title" maxlength="140" required placeholder="Ej.: El botón de enviar no responde en móvil">
      </div>
      <div>
        <label for="report-type">Tipo</label>
        <select id="report-type" name="type">
          <option value="bug">Bug funcional</option>
          <option value="security">Seguridad</option>
          <option value="design">Diseño / interfaz</option>
        </select>
      </div>
      <div>
        <label for="report-severity">Gravedad</label>
        <select id="report-severity" name="severity">
          <option value="low">Baja</option>
          <option value="medium" selected>Media</option>
          <option value="high">Alta</option>
          <option value="critical">Crítica</option>
        </select>
      </div>
      <div>
        <label for="report-area">Zona o página</label>
        <input id="report-area" name="area" maxlength="120" placeholder="Ej.: /chat, /admin/settings, /login">
      </div>
    </div>
    <label for="report-url">URL exacta (opcional)</label>
    <input id="report-url" name="url" maxlength="500" placeholder="https://…">
    <label for="report-description">Qué falla</label>
    <textarea id="report-description" name="description" maxlength="4000" required placeholder="Describe el problema…"></textarea>
    <label for="report-steps">Pasos para reproducirlo</label>
    <textarea id="report-steps" name="steps" maxlength="4000" placeholder="1. Entra en…&#10;2. Pulsa…&#10;3. Ocurre…"></textarea>
    <div class="field-grid">
      <div>
        <label for="report-expected">Resultado esperado</label>
        <textarea id="report-expected" name="expected" maxlength="1000"></textarea>
      </div>
      <div>
        <label for="report-actual">Resultado real</label>
        <textarea id="report-actual" name="actual" maxlength="1000"></textarea>
      </div>
    </div>
    <label for="report-browser">Navegador / dispositivo</label>
    <input id="report-browser" name="browser" maxlength="200" value="${esc(browser)}">
    <button class="primary" type="submit">Enviar informe</button>
  </form>
</div>`;
}

function reportTable(reports, { admin = false } = {}) {
	if (!reports.length) return '<p class="empty">Todavía no hay informes.</p>';
	const rows = reports
		.map(
			(report) => `<tr>
  <td class="mono">${esc(fmtDate(report.createdAt))}</td>
  ${admin ? `<td><strong>${esc(report.createdBy)}</strong></td>` : ""}
  <td><span class="badge report-type-${esc(report.type)}">${esc(REPORT_TYPE_LABELS[report.type] || report.type)}</span></td>
  <td><span class="badge report-severity-${esc(report.severity)}">${esc(REPORT_SEVERITY_LABELS[report.severity] || report.severity)}</span></td>
  <td>${esc(report.area || "—")}</td>
  <td>
    <details class="report-detail">
      <summary>${esc(report.title)}</summary>
      <div class="report-detail-body">
        <p><strong>Qué falla:</strong> ${esc(report.description)}</p>
        ${report.steps ? `<p><strong>Pasos:</strong> ${esc(report.steps)}</p>` : ""}
        ${report.expected ? `<p><strong>Esperado:</strong> ${esc(report.expected)}</p>` : ""}
        ${report.actual ? `<p><strong>Real:</strong> ${esc(report.actual)}</p>` : ""}
        ${report.url ? `<p><strong>URL:</strong> <span class="mono">${esc(report.url)}</span></p>` : ""}
        ${report.browser ? `<p><strong>Navegador:</strong> ${esc(report.browser)}</p>` : ""}
        ${report.adminNote ? `<p><strong>Nota del equipo:</strong> ${esc(report.adminNote)}</p>` : ""}
      </div>
    </details>
  </td>
  <td>${reportStatusBadge(report.status)}</td>
  ${admin ? `<td><a class="small" href="/admin/reports/${encodeURIComponent(report.id)}">Abrir ficha</a></td>` : ""}
</tr>`,
		)
		.join("");
	return `<div class="scroll"><table>
    <thead><tr><th>Fecha</th>${admin ? "<th>Reportero</th>" : ""}<th>Tipo</th><th>Gravedad</th><th>Zona</th><th>Informe</th><th>Estado</th>${admin ? "<th></th>" : ""}</tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

export function reportsPage({ user, reports = [], notice = "", error = "", browser = "" } = {}) {
	const body = `
${toolTabs("reports", user)}
<div class="card">
  <h1>Informes de fallos</h1>
  <p class="muted">Sección común para diseño, pentest y QA. Puedes enviar un informe y seguir su estado.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
</div>
${reportForm(user, browser)}
<div class="card">
  <h2>Mis informes</h2>
  ${reportTable(reports)}
</div>`;
	return shell("Informes · Proxy Web", body, { user, topbar: topbar(user) });
}

export function adminReportsPage({ user, reports = [], status = "", notice = "", error = "" } = {}) {
	const body = `
${adminTabs("reports", user.role)}
<div class="card">
  <h1>Informes</h1>
  <p class="muted">Informes enviados por cualquier usuario desde el botón «Informar» de una página, o por diseño, pentest y QA. Revisa, comenta y cambia el estado.</p>
  <div class="filter">
    <a class="small${status === "" ? " active" : ""}" href="/admin/reports">Todos</a>
    ${Object.entries(REPORT_STATUS_LABELS).map(([value, label]) => `<a class="small${status === value ? " active" : ""}" href="/admin/reports?status=${value}">${label}</a>`).join("")}
  </div>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${reportTable(reports, { admin: true })}
</div>`;
	return shell("Informes · Administración", body, { user, topbar: topbar(user) });
}

export function adminReportDetailPage({ user, report, notice = "", error = "" } = {}) {
	const body = `
${adminTabs("reports", user.role)}
<div class="card report-detail-card">
  <p><a class="small" href="/admin/reports">← Volver a informes</a></p>
  <div class="report-detail-head">
    <div>
      <h1>${esc(report.title)}</h1>
      <p class="muted">Enviado por <strong>${esc(report.createdBy)}</strong> · ${esc(fmtDate(report.createdAt))}${report.updatedAt ? ` · actualizado ${esc(fmtDate(report.updatedAt))}` : ""}</p>
      <div class="actions">
        <span class="badge report-type-${esc(report.type)}">${esc(REPORT_TYPE_LABELS[report.type] || report.type)}</span>
        <span class="badge report-severity-${esc(report.severity)}">${esc(REPORT_SEVERITY_LABELS[report.severity] || report.severity)}</span>
        ${reportStatusBadge(report.status)}
      </div>
    </div>
    <span class="report-detail-id mono">#${esc(report.id)}</span>
  </div>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <div class="report-detail-grid">
    <section>
      <h2>Zona / página</h2>
      <p>${esc(report.area || "—")}</p>
      ${report.url ? `<p class="mono">${esc(report.url)}</p>` : ""}
      ${report.source === "page" ? '<p class="hint">Enviado desde el botón «Informar» de la página proxificada.</p>' : ""}
    </section>
    <section>
      <h2>Navegador / dispositivo</h2>
      <p>${esc(report.browser || "—")}</p>
    </section>
  </div>
  <h2>Qué falla</h2>
  <p class="report-long-text">${esc(report.description)}</p>
  ${report.steps ? `<h2>Pasos para reproducirlo</h2><p class="report-long-text">${esc(report.steps)}</p>` : ""}
  <div class="report-detail-grid">
    <section><h2>Resultado esperado</h2><p class="report-long-text">${esc(report.expected || "—")}</p></section>
    <section><h2>Resultado real</h2><p class="report-long-text">${esc(report.actual || "—")}</p></section>
  </div>
  <h2>Gestión</h2>
  <form method="post" action="/api/admin/reports/${encodeURIComponent(report.id)}" class="report-management">
    <label for="report-admin-note">Nota interna</label>
    <textarea id="report-admin-note" name="note" maxlength="2000" placeholder="Qué se ha hecho, quién lo revisa, etc.">${esc(report.adminNote || "")}</textarea>
    <div class="actions">
      <button class="small" type="submit" name="action" value="save">Guardar nota</button>
      <button class="small" type="submit" name="action" value="triaged">Marcar triado</button>
      <button class="small" type="submit" name="action" value="in_progress">Marcar en curso</button>
      <button class="small" type="submit" name="action" value="fixed" onclick="return confirm('¿Marcar como corregido? El informe se eliminará.')">Corregido y eliminar</button>
      <button class="small danger" type="submit" name="action" value="dismissed" onclick="return confirm('¿Descartar el informe? Se eliminará.')">Descartar y eliminar</button>
    </div>
  </form>
</div>`;
	return shell(`Informe · ${report.title}`, body, { user, topbar: topbar(user), wide: true });
}

const TOOL_CONFIG = {
	designer: {
		path: "/design",
		title: "Diseño gráfico",
		intro: "Herramientas para revisar la interfaz, el sistema visual y reportar problemas de diseño.",
		checklist: [
			"Contraste legible en tema oscuro y en móvil.",
			"Estados hover, focus, activo y deshabilitado en botones y enlaces.",
			"Espaciados consistentes entre tarjetas, formularios y tablas.",
			"Tipografía: jerarquía, tamaños y saltos de línea.",
			"Responsive: 390 px, 768 px y 1440 px.",
			"Iconos alineados y con texto alternativo.",
			"Modales, diálogos y menús: apertura, cierre y foco.",
		],
	},
	pentester: {
		path: "/pentest",
		title: "Pentest",
		intro: "Checklist y resumen de exposición. Sin acceso a datos sensibles de administración.",
		checklist: [
			"Autenticación: login, logout, MFA y recuperación.",
			"Sesiones: expiración, revocación y cookies.",
			"Roles: usuario, moderador, admin, creador y especialistas.",
			"CSRF, Origin y Sec-Fetch-Site en formularios y APIs.",
			"SSRF, IPs privadas, redirecciones y cabeceras Host.",
			"Subidas: tipo real, tamaño, cuota y nombre de archivo.",
			"Rate limits en login, chat, subidas e informes.",
			"Cabeceras: CSP, HSTS, XFO, nosniff.",
		],
	},
	qa: {
		path: "/qa",
		title: "QA / bugs",
		intro: "Casos de prueba y entorno para reproducir fallos con pasos claros.",
		checklist: [
			"Login, logout y cambio de contraseña.",
			"Navegación por el proxy y webs con vídeo/audio.",
			"Favoritos, historial, búsqueda y pestañas.",
			"Chat: enviar, responder, editar, fijar, buscar y adjuntar.",
			"Panel de administración: usuarios, ajustes, sesiones y copias.",
			"Móvil: teclado, scroll, modales y botones.",
			"Idiomas: español, inglés y catalán.",
			"Errores esperados: 403, 404, 429 y mantenimiento.",
		],
	},
};

export function specialistWorkspacePage({
	user,
	tool = "qa",
	reports = [],
	security = {},
	notice = "",
	error = "",
} = {}) {
	const config = TOOL_CONFIG[tool] || TOOL_CONFIG.qa;
	const checklist = config.checklist
		.map((item) => `<li>${esc(item)}</li>`)
		.join("");
	const stats =
		tool === "pentester"
			? `<div class="stats">
    <div class="stat"><div class="k">Alertas abiertas</div><div class="v">${esc(security.open || 0)}</div></div>
    <div class="stat"><div class="k">Bots detectados</div><div class="v">${esc(security.bots || 0)}</div></div>
    <div class="stat"><div class="k">Bloqueos activos</div><div class="v">${esc(security.banned || 0)}</div></div>
    <div class="stat"><div class="k">Últimas 24 h</div><div class="v">${esc(security.last24h || 0)}</div></div>
  </div>`
			: "";
	const designSwatches =
		tool === "designer"
			? `<div class="design-swatches">
    ${[
			["Fondo", "#161513"],
			["Superficie", "#1c1a18"],
			["Borde", "#3a3733"],
			["Texto", "#efe9de"],
			["Muted", "#9b948a"],
			["Acento", "#8fb6f0"],
			["Éxito", "#5aa87a"],
			["Error", "#e88b8b"],
		]
			.map(([name, color]) => `<div class="design-swatch"><span style="background:${color}"></span><strong>${esc(name)}</strong><small>${esc(color)}</small></div>`)
			.join("")}
  </div>
  <h2 style="margin-top:22px">Componentes</h2>
  <div class="actions" style="align-items:center">
    <button class="small primary-small" type="button">Botón primario</button>
    <button class="small" type="button">Botón secundario</button>
    <span class="badge">Badge</span>
    <span class="badge role-designer">Diseño</span>
    <span class="badge report-status-open">Abierto</span>
  </div>`
			: "";
	let toolPanel = "";
	let toolScript = "";
	if (tool === "designer") {
		toolPanel = `<div class="grid tool-tools">
  <div class="card">
    <h2>Comprobador de contraste</h2>
    <p class="muted">Calcula el contraste WCAG entre texto y fondo.</p>
    <div class="tool-inline">
      <label>Texto <input type="color" id="design-fg" value="#efe9de"></label>
      <label>Fondo <input type="color" id="design-bg" value="#161513"></label>
    </div>
    <div class="contrast-preview" id="design-contrast-preview">Texto de ejemplo</div>
    <p class="tool-result" id="design-contrast-result"></p>
  </div>
  <div class="card">
    <h2>Paleta a partir de un color</h2>
    <div class="tool-inline">
      <label>Color base <input type="color" id="design-palette-base" value="#8fb6f0"></label>
      <button class="small" type="button" id="design-palette-copy">Copiar CSS</button>
    </div>
    <div class="design-swatches" id="design-palette"></div>
    <pre class="tool-output" id="design-palette-css"></pre>
  </div>
</div>`;
		toolScript = '<script src="/design-tools.js" defer></script>';
	} else if (tool === "pentester") {
		toolPanel = `<div class="grid tool-tools">
  <div class="card">
    <h2>Analizador de cabeceras</h2>
    <p class="muted">Pega las cabeceras de una respuesta HTTP y revisa las protecciones.</p>
    <textarea id="pentest-headers" style="min-height:130px" placeholder="HTTP/1.1 200 OK&#10;content-type: text/html&#10;strict-transport-security: max-age=..."></textarea>
    <button class="small primary-small" type="button" id="pentest-headers-btn">Analizar cabeceras</button>
    <pre class="tool-output" id="pentest-headers-result"></pre>
  </div>
  <div class="card">
    <h2>Inspector JWT</h2>
    <p class="muted">Decodifica header y payload. No verifica la firma.</p>
    <textarea id="pentest-jwt" style="min-height:130px" placeholder="eyJhbGciOi..."></textarea>
    <button class="small primary-small" type="button" id="pentest-jwt-btn">Decodificar JWT</button>
    <pre class="tool-output" id="pentest-jwt-result"></pre>
  </div>
</div>
<div class="grid tool-tools">
  <div class="card">
    <h2>Analizador de URL</h2>
    <div class="tool-inline">
      <input id="pentest-url" placeholder="https://ejemplo.com/ruta?x=1">
      <button class="small" type="button" id="pentest-url-btn">Analizar</button>
    </div>
    <ul class="tool-output" id="pentest-url-result"></ul>
  </div>
  <div class="card">
    <h2>Hash y codificación</h2>
    <textarea id="pentest-hash-input" style="min-height:80px" placeholder="Texto…"></textarea>
    <div class="tool-inline">
      <select id="pentest-hash-alg">
        <option value="SHA-256">SHA-256</option>
        <option value="SHA-1">SHA-1</option>
        <option value="SHA-512">SHA-512</option>
      </select>
      <button class="small" type="button" id="pentest-hash-btn">Calcular</button>
      <button class="small" type="button" id="pentest-b64-btn">Base64</button>
    </div>
    <pre class="tool-output" id="pentest-hash-result"></pre>
  </div>
</div>`;
		toolScript = '<script src="/pentest-tools.js" defer></script>';
	} else if (tool === "qa") {
		toolPanel = `<div class="grid tool-tools">
  <div class="card">
    <h2>Banco de pruebas</h2>
    <p class="muted">Marca cada caso como pendiente, pasa, falla o bloqueado. Se guarda en este navegador.</p>
    <div id="qa-tests" class="qa-tests"></div>
    <form id="qa-add-form" class="tool-inline">
      <input id="qa-new-title" maxlength="120" placeholder="Nuevo caso de prueba…">
      <button class="small" type="submit">Añadir caso</button>
    </form>
    <div class="actions">
      <button class="small" type="button" id="qa-reset">Restablecer banco</button>
      <button class="small" type="button" id="qa-export">Exportar JSON</button>
    </div>
  </div>
  <div class="card">
    <h2>Entorno de prueba</h2>
    <pre class="tool-output" id="qa-env"></pre>
    <button class="small" type="button" id="qa-copy-env">Copiar entorno</button>
  </div>
</div>`;
		toolScript = '<script src="/qa-tools.js" defer></script>';
	}
	const body = `
${toolTabs(tool, user)}
<div class="card">
  <h1>${esc(config.title)}</h1>
  <p class="muted">${esc(config.intro)}</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <div class="actions">
    <a class="small primary-small" href="/reports">Enviar informe</a>
    <a class="small" href="/reports">Ver mis informes</a>
  </div>
</div>
${stats}
${designSwatches ? `<div class="card">${designSwatches}</div>` : ""}
${toolPanel}
<div class="grid">
  <div class="card">
    <h2>Checklist</h2>
    <ul class="tool-checklist">${checklist}</ul>
  </div>
  <div class="card">
    <h2>Últimos informes</h2>
    ${reportTable(reports.slice(0, 5))}
  </div>
</div>
${toolScript}`;
	return shell(`${config.title} · Herramientas`, body, { user, topbar: topbar(user), wide: true });
}

export function vaultPage({ user } = {}) {
	const body = `
<div class="card vault-shell" id="vault-app">
  <div class="vault-head">
    <div>
      <h1>Bóveda de contraseñas</h1>
      <p class="muted">Cifrada en tu navegador con AES-GCM. La contraseña maestra no se envía al servidor y no se guarda.</p>
  <p class="warn">Por seguridad, la bóveda no autocompleta dentro del contenido proxificado. Abre la bóveda y copia las credenciales manualmente.</p>
    </div>
    <span class="vault-badge">Privada</span>
  </div>
  <p class="vault-warning">Si olvidas la contraseña maestra, no se puede recuperar. El servidor solo guarda datos cifrados.</p>
  <p class="muted" id="vault-loading">Cargando bóveda…</p>

  <section id="vault-setup" hidden>
    <h2>Crear bóveda</h2>
    <p class="muted">Elige una contraseña maestra larga y distinta de la de tu cuenta.</p>
    <div class="field-grid">
      <div>
        <label for="vault-new-password">Contraseña maestra</label>
        <input id="vault-new-password" type="password" minlength="12" autocomplete="new-password" placeholder="Mínimo 12 caracteres">
      </div>
      <div>
        <label for="vault-confirm-password">Repetir contraseña maestra</label>
        <input id="vault-confirm-password" type="password" minlength="12" autocomplete="new-password">
      </div>
    </div>
    <button class="primary" type="button" id="vault-setup-btn">Crear bóveda</button>
    <p class="msg error" id="vault-setup-error" hidden></p>
  </section>

  <section id="vault-unlock" hidden>
    <h2>Desbloquear</h2>
    <p class="muted">Introduce tu contraseña maestra para descifrar las entradas en este navegador.</p>
    <label for="vault-unlock-password">Contraseña maestra</label>
    <input id="vault-unlock-password" type="password" autocomplete="current-password" placeholder="Contraseña maestra">
    <button class="primary" type="button" id="vault-unlock-btn">Desbloquear</button>
    <p class="msg error" id="vault-unlock-error" hidden></p>
    <p class="hint"><a href="#" id="vault-reset-link">He olvidado la contraseña maestra</a></p>
  </section>

  <section id="vault-content" hidden>
    <div class="vault-toolbar">
      <input id="vault-search" type="search" placeholder="Buscar por título, usuario o web…" aria-label="Buscar en la bóveda">
      <button class="small primary-small" type="button" id="vault-add-btn">＋ Añadir</button>
      <button class="small" type="button" id="vault-lock-btn">Bloquear</button>
    </div>
    <div id="vault-list" class="vault-list"></div>
    <p class="empty" id="vault-empty" hidden>No hay entradas todavía. Añade la primera.</p>
  </section>
</div>

<dialog id="vault-dialog" class="chat-dialog vault-dialog">
  <form method="dialog">
    <button type="button" class="dialog-x" data-vault-close aria-label="Cerrar">×</button>
    <h2 id="vault-dialog-title">Nueva contraseña</h2>
    <input type="hidden" id="vault-entry-id">
    <div class="field-grid">
      <div>
        <label for="vault-entry-title">Título</label>
        <input id="vault-entry-title" maxlength="100" placeholder="Ej.: Correo personal" required>
      </div>
      <div>
        <label for="vault-entry-category">Categoría</label>
        <select id="vault-entry-category">
          <option value="general">General</option>
          <option value="email">Correo</option>
          <option value="social">Redes sociales</option>
          <option value="banking">Banca</option>
          <option value="work">Trabajo</option>
          <option value="other">Otra</option>
        </select>
      </div>
      <div>
        <label for="vault-entry-username">Usuario</label>
        <input id="vault-entry-username" maxlength="200" autocomplete="off">
      </div>
      <div>
        <label for="vault-entry-url">Web</label>
        <input id="vault-entry-url" maxlength="500" placeholder="https://…">
      </div>
    </div>
    <label for="vault-entry-password">Contraseña</label>
    <div class="vault-password-row">
      <input id="vault-entry-password" type="password" maxlength="500" autocomplete="new-password">
      <button class="small" type="button" id="vault-toggle-password">Ver</button>
      <button class="small" type="button" id="vault-generate-password">Generar</button>
    </div>
    <label for="vault-entry-notes">Notas</label>
    <textarea id="vault-entry-notes" maxlength="4000" style="min-height:70px"></textarea>
    <p class="msg error" id="vault-dialog-error" hidden></p>
    <div class="dialog-actions">
      <button class="small" type="button" data-vault-close>Cancelar</button>
      <button class="small primary-small" type="button" id="vault-save-entry">Guardar</button>
    </div>
  </form>
</dialog>
<p class="vault-toast" id="vault-toast" hidden></p>
<script src="/vault.js" defer></script>`;
	return shell("Bóveda · Proxy Web", body, {
		user, topbar: topbar(user),
		head: `<link rel="stylesheet" href="${asset("css/vault.css")}">`,
	});
}

export function adminLogsPage({ user, unit = "webproxy", lines = 200, output = "", error = "" } = {}) {
	const body = `
${adminTabs("system", user.role)}
<div class="card">
  <h1>Logs del sistema</h1>
  <p class="muted">Últimas líneas del servicio seleccionado. Solo lectura.</p>
  <form method="get" action="/admin/logs" class="filter">
    <select name="unit" aria-label="Servicio">
      <option value="webproxy"${unit === "webproxy" ? " selected" : ""}>webproxy</option>
      <option value="apache2"${unit === "apache2" ? " selected" : ""}>apache2</option>
    </select>
    <select name="lines" aria-label="Líneas">
      ${[100, 200, 500, 1000].map((n) => `<option value="${n}"${Number(lines) === n ? " selected" : ""}>${n} líneas</option>`).join("")}
    </select>
    <button class="small" type="submit">Actualizar</button>
  </form>
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <pre class="panel" style="white-space:pre-wrap;max-height:70vh;overflow:auto">${esc(output || "Sin entradas.")}</pre>
</div>`;
	return shell("Logs · Administración", body, { user, topbar: topbar(user) });
}

export function schedulesPage({ user, jobs = [], notice = "", error = "" } = {}) {
	const now = Date.now();
	const rows = jobs
		.map((job) => {
			const start = new Date(job.start).getTime();
			const end = new Date(job.end).getTime();
			const status =
				now >= start && now < end ? "activo" : now < start ? "próximo" : "pasado";
			return `<tr>
      <td><strong>${esc(job.type === "quarantine" ? "Cuarentena" : "Mantenimiento")}</strong></td>
      <td class="mono">${esc(fmtDate(job.start))}</td>
      <td class="mono">${esc(fmtDate(job.end))}</td>
      <td><span class="badge${status === "activo" ? " current" : status === "pasado" ? " blocked" : ""}">${status}</span></td>
      <td>${esc(job.createdBy || "—")}</td>
      <td><form method="post" action="/api/admin/schedules/${esc(job.id)}/delete" onsubmit="return confirm('¿Eliminar esta programación?')">
        <button class="small danger" type="submit">Eliminar</button>
      </form></td>
    </tr>`;
		})
		.join("");
	const body = `
${adminTabs("settings", user.role)}
<div class="card">
  <h1>Programación</h1>
  <p class="muted">Activa mantenimiento o cuarentena automáticamente en una ventana de tiempo. La programación tiene prioridad sobre el botón manual.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  ${rows ? `<div class="scroll"><table><thead><tr><th>Tipo</th><th>Inicio</th><th>Fin</th><th>Estado</th><th>Creada por</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">No hay programaciones.</p>'}
  <h2 style="margin-top:24px">Nueva programación</h2>
  <form method="post" action="/api/admin/schedules">
    <div class="field-grid">
      <div>
        <label for="schedule-type">Tipo</label>
        <select id="schedule-type" name="type">
          <option value="maintenance">Mantenimiento</option>
          <option value="quarantine">Cuarentena</option>
        </select>
      </div>
      <div>
        <label for="schedule-start">Inicio</label>
        <input id="schedule-start" name="start" type="datetime-local" required>
      </div>
      <div>
        <label for="schedule-end">Fin</label>
        <input id="schedule-end" name="end" type="datetime-local" required>
      </div>
    </div>
    <label for="schedule-message">Mensaje (opcional)</label>
    <textarea id="schedule-message" name="message" maxlength="300" style="min-height:60px"></textarea>
    <button class="primary" type="submit">Crear programación</button>
  </form>
</div>`;
	return shell("Programación · Administración", body, { user, topbar: topbar(user) });
}

export function templatesPage({
	user,
	blockTemplates = [],
	notesTemplates = [],
	notice = "",
	error = "",
} = {}) {
	const rows = (list, kind) =>
		list
			.map(
				(entry) => `<tr>
      <td><strong>${esc(entry.label)}</strong></td>
      <td>${esc(entry.text)}</td>
      <td><form method="post" action="/api/admin/templates/${esc(entry.id)}/delete" onsubmit="return confirm('¿Eliminar esta plantilla?')">
        <input type="hidden" name="kind" value="${kind}">
        <button class="small danger" type="submit">Eliminar</button>
      </form></td>
    </tr>`,
			)
			.join("");
	const body = `
${adminTabs("settings", user.role)}
<div class="card">
  <h1>Plantillas de mensajes</h1>
  <p class="muted">Mensajes reutilizables para bloqueos y notas internas.</p>
  ${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <h2>Bloqueos</h2>
  ${blockTemplates.length ? `<div class="scroll"><table><thead><tr><th>Nombre</th><th>Texto</th><th></th></tr></thead><tbody>${rows(blockTemplates, "block")}</tbody></table></div>` : '<p class="empty">No hay plantillas de bloqueo.</p>'}
  <h2 style="margin-top:24px">Notas internas</h2>
  ${notesTemplates.length ? `<div class="scroll"><table><thead><tr><th>Nombre</th><th>Texto</th><th></th></tr></thead><tbody>${rows(notesTemplates, "notes")}</tbody></table></div>` : '<p class="empty">No hay plantillas de notas.</p>'}
  <h2 style="margin-top:24px">Añadir plantilla</h2>
  <form method="post" action="/api/admin/templates">
    <div class="field-grid">
      <div>
        <label for="template-kind">Tipo</label>
        <select id="template-kind" name="kind">
          <option value="block">Bloqueo</option>
          <option value="notes">Nota interna</option>
        </select>
      </div>
      <div>
        <label for="template-label">Nombre</label>
        <input id="template-label" name="label" maxlength="60" required>
      </div>
    </div>
    <label for="template-text">Texto</label>
    <textarea id="template-text" name="text" maxlength="500" required></textarea>
    <button class="primary" type="submit">Crear plantilla</button>
  </form>
</div>`;
	return shell("Plantillas · Administración", body, { user, topbar: topbar(user) });
}

function statusScreen({ code = 503, family = "Servidor", title = "", message = "", actions = "", hint = "", icon = "" } = {}) {
	const body = `<div class="error-screen">
  <div class="error-card" role="alert">
    <div class="error-top">
      <div class="error-orbit" aria-hidden="true">${icon || ERROR_ICONS[code] || ERROR_ICON}</div>
      <span class="error-family">${esc(family)}</span>
    </div>
    <div class="error-code">${esc(code)}</div>
    <h1>${esc(title)}</h1>
    <p>${esc(message)}</p>
    <div class="error-actions">${actions}</div>
    ${hint ? `<p class="hint">${esc(hint)}</p>` : ""}
  </div>
</div>`;
	return shell(title, body);
}

export function maintenancePage({ settings, user = null } = {}) {
	const actions = `${user ? '<form method="post" action="/logout" class="inline-form"><button class="small" type="submit">Cerrar sesión</button></form>' : '<a class="small primary-small" href="/login">Volver al login</a>'}
  <button class="small" type="button" onclick="location.reload()">Reintentar</button>`;
	const body = statusScreen({
		code: 503,
		family: "Servidor",
		title: "En mantenimiento",
		message: settings.maintenanceMessage,
		actions,
		hint: "El acceso se restablecerá automáticamente cuando termine el mantenimiento.",
	});
	return shell("En mantenimiento · Proxy Web", body);
}

export function quarantinePage({ settings, user = null } = {}) {
	const actions = `${user ? '<form method="post" action="/logout" class="inline-form"><button class="small" type="submit">Cerrar sesión</button></form>' : '<a class="small primary-small" href="/login">Volver al login</a>'}
  <button class="small" type="button" onclick="location.reload()">Reintentar</button>`;
	const body = statusScreen({
		code: 503,
		family: "Seguridad",
		title: "Cuarentena activa",
		message: settings.quarantineMessage,
		actions,
		hint: "Solo los administradores pueden entrar mientras la cuarentena esté activa.",
		icon: ERROR_ICONS[403],
	});
	return shell("Cuarentena · Proxy Web", body);
}

export function blockedPage({ title = "Cuenta bloqueada", message = "", user = null, token = "", username = "", appeals = [], sent = false, error = "" } = {}) {
	const actions = `${user ? '<form method="post" action="/logout" class="inline-form"><button class="small" type="submit">Cerrar sesión</button></form>' : '<a class="small primary-small" href="/login">Volver al login</a>'}`;
	const thread = Array.isArray(appeals) && appeals.length
		? appeals.map((appeal) => `
<div class="card" style="margin-top:12px">
  <p class="muted">Estado: ${esc(appeal.status || "open")}</p>
  ${(appeal.messages || []).map((item) => `<p><strong>${esc(item.by)}</strong>: ${esc(item.text)}</p>`).join("")}
  ${(appeal.replies || []).map((item) => `<p><strong>Staff (${esc(item.by)})</strong>: ${esc(item.text)}</p>`).join("")}
</div>`).join("")
		: "";
	const appealForm = token && username
		? `<div class="card" style="margin-top:16px">
  <h2>Hablar con el staff</h2>
  <p class="muted">Explica tu caso a moderadores, administradores o al creador.</p>
  ${sent ? '<p class="msg ok">Mensaje enviado al staff.</p>' : ""}
  ${error ? `<p class="msg error">${esc(error)}</p>` : ""}
  <form method="post" action="/api/appeal">
    <input type="hidden" name="token" value="${esc(token)}">
    <textarea name="message" rows="4" maxlength="2000" placeholder="Cuéntanos qué ha pasado…" required></textarea>
    <button class="primary" type="submit">Enviar al staff</button>
  </form>
</div>`
		: "";
	const body = statusScreen({
		code: 403,
		family: "Permisos",
		title,
		message: message || "Esta cuenta está bloqueada. Contacta con el administrador.",
		actions,
		hint: "Si crees que es un error, habla con el administrador del centro.",
	}) + appealForm + thread;
	return shell(`${esc(title)} · Proxy Web`, body);
}

export function appealsAdminPage({ user, appeals = [] } = {}) {
	const rows = appeals.map((appeal) => `
<div class="card">
  <h2>${esc(appeal.username)} <span class="badge">${esc(appeal.status || "open")}</span></h2>
  <p class="muted">${esc(appeal.createdAt || "")}</p>
  ${(appeal.messages || []).map((item) => `<p><strong>${esc(item.by)}</strong>: ${esc(item.text)}</p>`).join("")}
  ${(appeal.replies || []).map((item) => `<p><strong>Staff (${esc(item.by)})</strong>: ${esc(item.text)}</p>`).join("")}
  <form method="post" action="/api/admin/appeals/${esc(appeal.id)}/reply">
    <textarea name="text" rows="2" placeholder="Responder al usuario…" required></textarea>
    <button class="small primary" type="submit">Responder</button>
  </form>
  <form method="post" action="/api/admin/appeals/${esc(appeal.id)}/status" style="margin-top:6px">
    <input type="hidden" name="status" value="${appeal.status === "open" ? "closed" : "open"}">
    <button class="small" type="submit">${appeal.status === "open" ? "Cerrar" : "Reabrir"}</button>
  </form>
</div>`).join("");
	const body = `
<div class="card">
  <h1>Apelaciones de cuentas bloqueadas</h1>
  <p class="muted">Mensajes de usuarios bloqueados para recuperar su cuenta.</p>
</div>
${rows || '<p class="muted">No hay apelaciones.</p>'}`;
	return shell("Apelaciones · Administración", body, { user, topbar: topbar(user), wide: true });
}

// Localify se sirve como la app en sí: se inyectan el cristal de la isla y
// sus scripts en el HTML original, sin iframe ni shell intermedio.
export function publicMusicPage({
	track = {},
	coverUrl = "",
	streamUrl = "",
	origin = "",
} = {}) {
	const title = String(track.title || "Canción");
	const artist = String(track.artist || "Artista desconocido");
	const album = String(track.album || "");
	const pageTitle = `${artist} - ${title}`;
	const image = coverUrl ? `${origin}${coverUrl}` : "";
	const audio = streamUrl ? `${origin}${streamUrl}` : "";
	const seconds = Math.max(0, Math.floor(Number(track.duration) || 0));
	const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
	return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#0a0a0a">
<link rel="icon" type="image/png" href="/favicon.png?v=20261130b">
<link rel="stylesheet" href="${asset("css/localify-monochrome.css")}">
<title>Inici - Classroom</title>
<meta property="og:type" content="music.song">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(`Escucha ${title} de ${artist} en Localify.`)}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ""}
${audio ? `<meta property="og:audio" content="${esc(audio)}">` : ""}
<style>
:root{color-scheme:dark;--bg:#0d0e0c;--panel:#171915;--line:#2e3328;--text:#f2f3ec;--muted:#a5aa9c;--accent:#c7fb62}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 50% 0,#242b1b,var(--bg) 55%);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.card{width:min(520px,100%);padding:24px;border:1px solid var(--line);border-radius:22px;background:var(--panel);box-shadow:0 30px 80px #0008;text-align:center}
.cover{width:min(300px,72vw);aspect-ratio:1;margin:0 auto 20px;border-radius:16px;overflow:hidden;background:linear-gradient(135deg,#303726,#171a14);display:grid;place-items:center;color:var(--accent);font-size:64px}
.cover img{width:100%;height:100%;object-fit:cover}
h1{margin:0;font-size:clamp(22px,5vw,30px);line-height:1.15;letter-spacing:-.6px}
.artist{margin:8px 0 0;color:var(--accent);font-weight:700}
.meta{margin:6px 0 20px;color:var(--muted);font-size:13px}
audio{width:100%;margin:8px 0 14px}
.foot{color:var(--muted);font-size:11px;line-height:1.5}
.foot strong{color:var(--text)}
</style>
</head>
<body class="localify-public">
<main class="card">
<div class="cover">${coverUrl ? `<img src="${esc(coverUrl)}" alt="Portada de ${esc(title)}">` : "♪"}</div>
<h1>${esc(title)}</h1>
<p class="artist">${esc(artist)}</p>
<p class="meta">${album ? `${esc(album)} · ` : ""}${duration}</p>
${streamUrl ? `<audio id="public-audio" controls preload="metadata" src="${esc(streamUrl)}" aria-label="${esc(pageTitle)}"></audio>` : '<p class="meta">Audio no disponible.</p>'}
${streamUrl ? `<div class="lyrics-box"><am-lyrics id="public-lyrics" song-title="${esc(title)}" song-artist="${esc(artist)}" song-album="${esc(album)}" song-duration="${Math.round(Number(track.duration) || 0) * 1000}" query="${esc(`${artist} ${title}`)}" highlight-color="#f5f5f5" font-family="Inter, system-ui, sans-serif" autoscroll interpolate></am-lyrics></div>` : ""}
<p class="foot"><strong>Localify</strong><br>Enlace compartido para escuchar sin cuenta.</p>
</main>
<script type="module" src="${asset("vendor/am-lyrics.js")}"></script>
<script>
(() => {
  const audio = document.getElementById("public-audio");
  const lyrics = document.getElementById("public-lyrics");
  if (!audio || !lyrics) return;
  const sync = () => {
    const ms = Math.round((audio.currentTime || 0) * 1000);
    lyrics.setAttribute("currenttime", String(ms));
    lyrics.toggleAttribute("paused", audio.paused || audio.ended);
    try { lyrics.currentTime = ms; lyrics.paused = audio.paused || audio.ended; } catch {}
  };
  audio.addEventListener("timeupdate", sync);
  audio.addEventListener("seeked", sync);
  audio.addEventListener("play", sync);
  audio.addEventListener("pause", sync);
  audio.addEventListener("ended", sync);
  audio.addEventListener("loadedmetadata", sync);
  lyrics.addEventListener("line-click", (event) => {
    const ms = Number(event.detail?.timestamp);
    if (Number.isFinite(ms) && ms >= 0) audio.currentTime = ms / 1000;
  });
  sync();
})();
</script>
</body>
</html>`;
}

let localifyTemplateCache = null;

function readLocalifyTemplate() {
	const file = path.join(__dirname, "localify", "index.html");
	const stat = fs.statSync(file);
	if (localifyTemplateCache && localifyTemplateCache.mtimeMs === stat.mtimeMs) {
		return localifyTemplateCache.source;
	}
	const source = fs.readFileSync(file, "utf8");
	localifyTemplateCache = { mtimeMs: stat.mtimeMs, source };
	return source;
}

export function localifyPage(user = null) {
	let source = "";
	try {
		source = readLocalifyTemplate();
	} catch {
		return shell(
			"Localify · Proxy Web",
			`<div class="card"><h1>Localify no está instalado</h1><p class="muted">Falta el archivo localify/index.html.</p></div>`,
		);
	}
	const head = `<link rel="stylesheet" href="${asset("island/styles.css")}">
<link rel="stylesheet" href="${asset("css/island.css")}">
<link rel="stylesheet" href="${asset("css/localify-page.css")}">
<link rel="stylesheet" href="${asset("css/localify-monochrome.css")}">
<link rel="stylesheet" href="${asset("css/form-errors.css")}">
<link rel="stylesheet" href="${asset("css/screen-share.css")}">
<script type="module" src="${asset("island/boot.js")}"></script>
<script type="module" src="${asset("form-errors.js")}"></script>
<script src="${asset("island/localify-player.js")}" defer></script>
<script src="${asset("chat-notify.js")}" defer></script>
<script src="${asset("session-guard.js")}" defer></script>
<script src="${asset("screen-share.js")}" defer></script>`;
	const sidebarLinks = `<a class="full lfic-back" href="/">
  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/><path d="M8 12h12"/></svg>
  <span class="btn-label">Abrir Proxy Web</span>
</a>
<button class="full" type="button" data-screen-open hidden>Moderación</button>
<form method="post" action="/api/panic" class="lfic-panic">
  <button type="submit">Pánico</button>
</form>`;
	let html = source
		.replace(
			"<head>",
			`<head><link rel="stylesheet" href="${asset("css/busy.css")}"><script src="/busy.js"></script>`,
		)
		.replace("</head>", `${head}</head>`)
		.replace("<body>", '<body class="localify-page">')
		.replace(
			'if ("serviceWorker" in navigator && location.protocol !== "file:") {',
			"if (false) {",
		);
	html = html.replace(
		'<button class="full" id="side-import">',
		`${sidebarLinks}<button class="full" id="side-import">`,
	);
	const userJson = JSON.stringify({
		username: user?.username || "",
		role: user?.role || "user",
		group: user?.group || "",
	}).replace(/</g, "\\u003c");
	const amLyricsSrc = JSON.stringify(asset("vendor/am-lyrics.js")).replace(/</g, "\\u003c");
	const serverScripts = `<script>window.LOCALIFY_USER = ${userJson};window.LOCALIFY_AM_LYRICS_SRC = ${amLyricsSrc};</script>
<script src="${asset("localify-server.js")}" defer></script>
<script src="${asset("island/localify-am-lyrics.js")}" defer></script>`;
	html = html.replace("</body>", `${serverScripts}</body>`);
	return html;
}

function concursoFmtDate(iso, withTime = true) {
	if (!iso) return "Sin fecha";
	try {
		const options = {
			timeZone: getSettings().timezone || "Europe/Madrid",
			weekday: "short",
			day: "2-digit",
			month: "short",
		};
		if (withTime) {
			options.hour = "2-digit";
			options.minute = "2-digit";
			options.hour12 = false;
		}
		return new Intl.DateTimeFormat("es-ES", options).format(new Date(iso));
	} catch {
		return String(iso).slice(0, 16).replace("T", " ");
	}
}


function concursoLocalInput(iso) {
	if (!iso) return "";
	try {
		return new Intl.DateTimeFormat("sv-SE", {
			timeZone: getSettings().timezone || "Europe/Madrid",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		})
			.format(new Date(iso))
			.replace(" ", "T");
	} catch {
		return String(iso).slice(0, 16);
	}
}

function concursoStatusBadge(status) {
	const labels = {
		setup: "Preparación",
		open: "Inscripciones abiertas",
		closed: "Inscripciones cerradas",
		live: "En directo",
		finished: "Finalizado",
	};
	return `<span class="badge concurso-status status-${esc(status)}">${esc(labels[status] || status)}</span>`;
}

function concursoMatchStatus(status) {
	const labels = {
		pending: "Pendiente",
		called: "Llamado",
		live: "En curso",
		review: "VAR",
		done: "Finalizado",
		forfeit: "Incomparecencia",
		bye: "Pase directo",
		"needs-staff": "Revisar",
	};
	return labels[status] || status;
}

function concursoPlayer(name, fallback = "Por determinar") {
	return name ? esc(name) : `<span class="muted">${esc(fallback)}</span>`;
}

function concursoMatchCard(match, { compact = false } = {}) {
	if (!match) return "";
	const score = `${match.scoreA ?? 0}–${match.scoreB ?? 0}`;
	const modifier = match.modifierLabel
		? `<span class="badge">${esc(match.modifierLabel)}</span>`
		: "";
	const when = match.scheduledAt ? concursoFmtDate(match.scheduledAt) : "Sin hora";
	const label = match.roundLabel || (match.phase === "group" ? `Grupo ${match.group}` : "");
	return `<article class="concurso-match${compact ? " is-compact" : ""} status-${esc(match.status)}">
  <div class="concurso-match-top">
    <span class="concurso-match-round">${esc(label)}</span>
    <span class="badge status-${esc(match.status)}">${esc(concursoMatchStatus(match.status))}</span>
  </div>
  <div class="concurso-duel">
    <span class="concurso-player">${concursoPlayer(match.playerA, match.sourceLabelA || "Por determinar")}</span>
    <strong class="concurso-score">${esc(score)}</strong>
    <span class="concurso-player">${concursoPlayer(match.playerB, match.sourceLabelB || "Por determinar")}</span>
  </div>
  <div class="concurso-match-meta">
    <span>${esc(when)}</span>
    ${modifier}
    ${match.handicap ? `<span class="badge">Hándicap: ${esc(match.handicap.player)} · ${esc(match.handicap.modifier)}</span>` : ""}
  </div>
</article>`;
}

function concursoBracket(state) {
	if (!state.draw) {
		return '<p class="empty">Todavía no hay cuadro. El staff debe cerrar las inscripciones y hacer el sorteo.</p>';
	}
	const byId = new Map((state.matches || []).map((match) => [match.id, match]));
	const rounds = state.draw.bracket?.rounds || [];
	return `<div class="concurso-bracket">${rounds
		.map((round, index) => {
			const matches = round.map((id) => byId.get(id)).filter(Boolean);
			const label = matches[0]?.roundLabel || `Ronda ${index + 1}`;
			return `<div class="concurso-bracket-round">
  <h3>${esc(label)}</h3>
  ${matches.map((match) => concursoMatchCard(match, { compact: true })).join("")}
</div>`;
		})
		.join("")}</div>`;
}

function concursoGroups(state) {
	if (!state.draw?.groups?.length) return '<p class="empty">Sin grupos todavía.</p>';
	return `<div class="concurso-groups">${state.draw.groups
		.map((group) => {
			const rows = state.standings?.[group.id] || [];
			return `<section class="tv-group">
  <div class="concurso-group-head">
    <h3>${esc(group.name)}</h3>
    <span class="muted">${group.players.length} jugadores</span>
  </div>
  <div class="scroll"><table>
    <thead><tr><th>#</th><th>Jugador</th><th>PJ</th><th>V</th><th>D</th><th>Asaltos</th><th>Dif</th><th>Pts</th></tr></thead>
    <tbody>${rows
			.map(
				(row) => `<tr>
      <td>${row.position}${row.position <= 2 ? '<span class="tv-qualify">Pasa</span>' : ""}</td>
      <td><strong>${esc(row.username)}</strong></td>
      <td>${row.played}</td>
      <td>${row.wins}</td>
      <td>${row.losses}</td>
      <td>${row.roundsWon}–${row.roundsLost}</td>
      <td>${row.diff > 0 ? "+" : ""}${row.diff}</td>
      <td><strong>${row.points}</strong></td>
    </tr>`,
			)
			.join("")}</tbody>
  </table></div>
</section>`;
		})
		.join("")}</div>`;
}

function concursoMySchedule(state, user) {
	const name = user?.username || "";
	const matches = (state.matches || []).filter(
		(match) =>
			String(match.playerA || "").toLowerCase() === name.toLowerCase() ||
			String(match.playerB || "").toLowerCase() === name.toLowerCase(),
	);
	if (!matches.length) {
		const staffNote = state.canVar || state.canManage
			? '<p class="muted">Como staff, consulta el horario completo en Cuadro y en la agenda compartida.</p>'
			: "";
		return `<p class="empty">No tienes combates. Si te has apuntado, aparecerán aquí cuando se haga el sorteo.</p>${staffNote}`;
	}
	return `<div class="concurso-schedule">${matches
		.map(
			(match) => `<article class="concurso-schedule-item">
  <div>
    <strong>${esc(match.roundLabel || (match.phase === "group" ? `Grupo ${match.group}` : "Eliminatoria"))}</strong>
    <p class="muted">vs ${esc(
			String(match.playerA || "").toLowerCase() === name.toLowerCase()
				? match.playerB || "por determinar"
				: match.playerA || "por determinar",
		)}</p>
  </div>
  <div class="concurso-schedule-when">
    <strong>${esc(concursoFmtDate(match.scheduledAt))}</strong>
    <span class="badge status-${esc(match.status)}">${esc(concursoMatchStatus(match.status))}</span>
  </div>
</article>`,
		)
		.join("")}</div>`;
}


function concursoPrizePanel(state, user) {
	if (!state.champion) return "";
	const champion = String(state.champion).toLowerCase();
	const me = String(user?.username || "").toLowerCase();
	const isChampion = champion === me;
	if (!isChampion && !state.canManage) return "";
	const prize = state.prize;
	const messages = (prize?.messages || [])
		.map((message) => `<p class="concurso-comment"><strong>${esc(message.by)}</strong> <span class="muted">${esc(concursoFmtDate(message.at))}</span><br>${esc(message.text)}</p>`)
		.join("");
	return `<div class="card">
  <h2>Premio del campeón</h2>
  <p class="muted">El campeón es <strong>${esc(state.champion)}</strong>. Puede pedir algo al staff; el staff estudia si es viable y propone alternativas hasta cerrar el premio.</p>
  ${prize ? `<p>Estado: <span class="badge">${esc(prize.status)}</span></p>${messages || '<p class="empty">Sin mensajes todavía.</p>'}` : '<p class="empty">Todavía no hay petición.</p>'}
  ${isChampion ? `<form method="post" action="/api/concurso/action">
    <input type="hidden" name="action" value="${prize ? "prize-message" : "prize-create"}">
    <label for="prize-text">${prize ? "Responder o proponer" : "¿Qué quieres pedir?"}</label>
    <textarea id="prize-text" name="text" maxlength="1000" required></textarea>
    <button class="small primary" type="submit">${prize ? "Enviar mensaje" : "Enviar petición"}</button>
  </form>` : ""}
  ${state.canManage && prize ? `<div class="actions">
    <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="prize-decide"><input type="hidden" name="status" value="accepted"><button class="small" type="submit">Aceptar</button></form>
    <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="prize-decide"><input type="hidden" name="status" value="delivered"><button class="small primary" type="submit">Entregado</button></form>
    <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="prize-decide"><input type="hidden" name="status" value="rejected"><button class="small danger" type="submit">Rechazar</button></form>
  </div>
  <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="prize-message"><label for="prize-staff-text">Mensaje del staff</label><textarea id="prize-staff-text" name="text" maxlength="1000" required></textarea><button class="small" type="submit">Enviar</button></form>` : ""}
</div>`;
}



const CONCURSO_WEEKDAYS = [
	{ value: 1, label: "L" },
	{ value: 2, label: "M" },
	{ value: 3, label: "X" },
	{ value: 4, label: "J" },
	{ value: 5, label: "V" },
	{ value: 6, label: "S" },
	{ value: 0, label: "D" },
];

function concursoDayRow(day = {}) {
	return `<div class="tv-schedule-row" data-row="day">
    <label><span>Fecha</span><input type="date" data-day-date value="${esc(day.date || "")}"></label>
    <label><span>Inicio</span><input type="time" data-day-start value="${esc(day.start || "")}"></label>
    <label><span>Fin</span><input type="time" data-day-end value="${esc(day.end || "")}"></label>
    <button type="button" class="small" data-schedule-remove aria-label="Quitar jornada">Quitar</button>
  </div>`;
}

function concursoPatternRow(pattern = {}) {
	const selected = new Set((pattern.weekdays || []).map(Number));
	return `<div class="tv-schedule-row tv-schedule-row-pattern" data-row="pattern">
    <div class="tv-weekdays" role="group" aria-label="Días de la semana">
      ${CONCURSO_WEEKDAYS.map((day) => `<label class="tv-weekday"><input type="checkbox" data-weekday value="${day.value}"${selected.has(day.value) ? " checked" : ""}><span>${day.label}</span></label>`).join("")}
    </div>
    <label><span>Inicio</span><input type="time" data-pattern-start value="${esc(pattern.start || "")}"></label>
    <label><span>Fin</span><input type="time" data-pattern-end value="${esc(pattern.end || "")}"></label>
    <label><span>Desde</span><input type="date" data-pattern-from value="${esc(pattern.from || "")}"></label>
    <label><span>Hasta</span><input type="date" data-pattern-until value="${esc(pattern.until || "")}"></label>
    <button type="button" class="small" data-schedule-remove aria-label="Quitar patrón">Quitar</button>
  </div>`;
}

function concursoCancelledRow(date = "") {
	return `<div class="tv-schedule-row" data-row="cancelled">
    <label><span>Fecha cancelada</span><input type="date" data-cancelled-date value="${esc(date)}"></label>
    <button type="button" class="small" data-schedule-remove aria-label="Quitar fecha cancelada">Quitar</button>
  </div>`;
}


const CONCURSO_EVENT_LABELS = {
	hit: "Golpe",
	death: "Muerte",
	round: "Asalto",
	join: "Entrada",
	quit: "Salida",
};

function concursoFeedItem(event) {
	if (!event) return "";
	return `<p class="tv-feed-item">
  <time>${esc(concursoFmtDate(event.at))}</time>
  <strong>${esc(CONCURSO_EVENT_LABELS[event.type] || event.type || "Evento")}</strong>
  ${esc(event.player || "")} ${esc(event.detail || "")}
</p>`;
}

function concursoNextStep(state) {
	const current = state.currentMatch;
	const calendar = state.schedule?.calendar || [];
	const count = state.participantCount || 0;
	const automatic = state.automation || {};
	let title = "Siguiente paso";
	let body = "";
	let actions = "";
	if (state.status === "setup") {
		if (!calendar.length) {
			title = "Falta el calendario";
			body = "Añade al menos una jornada para poder abrir las inscripciones. Después el proxy se encarga del sorteo y del horario.";
			actions = '<a class="primary" href="#concurso-settings">Configurar calendario</a>';
		} else {
			title = "Abre las inscripciones";
			body = "El calendario ya está listo. Abre inscripciones y deja que el proxy cierre, sortee y programe el inicio.";
			actions = '<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="open"><button class="primary" type="submit">Abrir inscripciones</button></form>';
		}
	} else if (state.status === "open") {
		title = "Cierra y sortea";
		body = `${count} apuntados. Necesitas al menos 4. El proxy repartirá grupos, creará el cuadro y asignará las jornadas.`;
		actions = count >= 4
			? '<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="close"><button class="primary" type="submit">Cerrar inscripciones y sortear</button></form>'
			: '<button class="primary" type="button" disabled>Faltan participantes</button>';
	} else if (state.status === "closed") {
		title = "Inicia el torneo";
		body = state.scheduledStartAt
			? `Inicio programado para ${concursoFmtDate(state.scheduledStartAt)}. El proxy cerrará y arrancará solo.`
			: "El cuadro ya está hecho. Puedes iniciar ahora o programar la hora.";
		actions = `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="start"><button class="primary" type="submit">Iniciar ahora</button></form>
      <form method="post" action="/api/concurso/action" class="inline-form">
        <input type="hidden" name="action" value="schedule-start">
        <label class="sr-only" for="concurso-schedule-start">Fecha y hora de inicio</label>
        <input id="concurso-schedule-start" name="at" type="datetime-local" value="${state.scheduledStartAt ? esc(concursoLocalInput(state.scheduledStartAt)) : ""}">
        <button class="small" type="submit">Programar inicio</button>
      </form>
      ${state.scheduledStartAt ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="cancel-start"><button class="small" type="submit">Cancelar programación</button></form>` : ""}`;
	} else if (state.status === "live") {
		if (current) {
			const auto = state.automation?.autoResults !== false;
			title = auto ? "El proxy está gestionando el combate" : "Resultados manuales";
			body = auto
				? `${current.playerA || "?"} vs ${current.playerB || "?"}. El proxy llama los asaltos y marca el ganador cuando detecta una muerte. Interviene solo si hay empate, desconexión o una duda.`
				: `${current.playerA || "?"} vs ${current.playerB || "?"}. Los resultados son manuales: marca cada asalto desde las herramientas del combate.`;
			actions = `<a class="small" href="#concurso-match-tools">Abrir herramientas del combate</a>
        ${current.status === "live" || current.status === "called" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="var-pause"><input type="hidden" name="matchId" value="${esc(current.id)}"><button class="small" type="submit">Pausar VAR</button></form>` : ""}`;
		} else {
			title = "El torneo sigue solo";
			body = "No hay combate activo. El proxy llamará al siguiente cuando toque. Si hay retraso, reajusta el horario.";
			actions = '<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="reflow"><button class="small" type="submit">Reajustar horario</button></form>';
		}
	} else {
		title = "Abre otra edición";
		body = "El torneo ha terminado. Puedes preparar una nueva edición sin tocar los datos anteriores.";
		actions = '<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="open"><button class="primary" type="submit">Abrir nueva edición</button></form>';
	}
	const autoText = automatic.autoResults === false
		? "Resultados manuales: el staff marca cada asalto."
		: "El proxy llama los combates, aplica los 5 minutos, marca el asalto cuando hay una muerte y avanza el cuadro. El staff solo interviene en empates, dudas o incomparecencias.";
	return `<section class="card tv-next-step">
  <div class="tv-next-head">
    <h2>${esc(title)}</h2>
    ${state.demo ? '<span class="badge demo-badge">Demo staff</span>' : ""}
  </div>
  <p>${esc(body)}</p>
  <div class="actions">${actions}</div>
  <p class="hint">${esc(autoText)}</p>
</section>`;
}

const CONCURSO_KIT_LABELS = {
	LEATHER_HELMET: "Casco de cuero",
	CHAINMAIL_HELMET: "Casco de malla",
	IRON_HELMET: "Casco de hierro",
	GOLD_HELMET: "Casco de oro",
	DIAMOND_HELMET: "Casco de diamante",
	LEATHER_CHESTPLATE: "Pechera de cuero",
	CHAINMAIL_CHESTPLATE: "Pechera de malla",
	IRON_CHESTPLATE: "Pechera de hierro",
	GOLD_CHESTPLATE: "Pechera de oro",
	DIAMOND_CHESTPLATE: "Pechera de diamante",
	LEATHER_LEGGINGS: "Pantalones de cuero",
	CHAINMAIL_LEGGINGS: "Pantalones de malla",
	IRON_LEGGINGS: "Pantalones de hierro",
	GOLD_LEGGINGS: "Pantalones de oro",
	DIAMOND_LEGGINGS: "Pantalones de diamante",
	LEATHER_BOOTS: "Botas de cuero",
	CHAINMAIL_BOOTS: "Botas de malla",
	IRON_BOOTS: "Botas de hierro",
	GOLD_BOOTS: "Botas de oro",
	DIAMOND_BOOTS: "Botas de diamante",
	WOOD_SWORD: "Espada de madera",
	STONE_SWORD: "Espada de piedra",
	IRON_SWORD: "Espada de hierro",
	GOLD_SWORD: "Espada de oro",
	DIAMOND_SWORD: "Espada de diamante",
	WOOD_AXE: "Hacha de madera",
	STONE_AXE: "Hacha de piedra",
	IRON_AXE: "Hacha de hierro",
	DIAMOND_AXE: "Hacha de diamante",
	BOW: "Arco",
	ARROW: "Flechas",
	COOKED_BEEF: "Filete",
	BREAD: "Pan",
	APPLE: "Manzana",
	GOLDEN_APPLE: "Manzana dorada",
	GOLDEN_CARROT: "Zanahoria dorada",
	FISHING_ROD: "Caña de pescar",
	SNOWBALL: "Bolas de nieve",
	EGG: "Huevos",
	ENDER_PEARL: "Perla de ender",
};

function concursoKitLabel(material) {
	const id = String(material || "");
	return (
		CONCURSO_KIT_LABELS[id] ||
		id
			.toLowerCase()
			.replaceAll("_", " ")
			.replace(/\b\w/g, (letter) => letter.toUpperCase())
	);
}

function concursoKitPreset(id) {
	return CONCURSO_KITS.find((kit) => kit.id === id) || CONCURSO_KITS[0];
}

function concursoKitExtrasText(kit) {
	return (kit.items || [])
		.filter((item) => item.material !== CONCURSO_KIT_FIXED.sword)
		.map((item) => `${concursoKitLabel(item.material)} ×${item.amount}`)
		.join(" · ");
}

function concursoKitEditor(participant) {
	const selected = concursoKitPreset(participant.kitId);
	return `<details class="kit-editor" data-username="${esc(participant.username)}">
  <summary><strong>${esc(participant.username)}</strong> <span class="muted">${esc(participant.role || "user")}</span> <span class="badge">${esc(selected.name)}</span></summary>
  <form method="post" action="/api/concurso/action">
    <input type="hidden" name="action" value="kit">
    <input type="hidden" name="username" value="${esc(participant.username)}">
    <div class="kit-choice-grid">
      ${CONCURSO_KITS.map(
				(kit) => `<label class="kit-choice">
        <input type="radio" name="kitId" value="${esc(kit.id)}"${kit.id === selected.id ? " checked" : ""}>
        <span class="kit-choice-body">
          <strong>${esc(kit.name)}</strong>
          <span class="muted">${esc(kit.description)}</span>
          <span class="kit-choice-items">${esc(concursoKitExtrasText(kit))}</span>
        </span>
      </label>`,
			).join("")}
    </div>
    <div class="actions"><button class="primary" type="submit">Guardar kit</button></div>
  </form>
</details>`;
}

function concursoKitCards(currentKitId) {
	return `<div class="kit-choice-grid kit-choice-grid-static">${CONCURSO_KITS.map(
		(kit) => `<div class="kit-choice${kit.id === currentKitId ? " is-current" : ""}">
  <span class="kit-choice-body">
    <strong>${esc(kit.name)}${kit.id === currentKitId ? ' <span class="badge kit-current">Tu kit</span>' : ""}</strong>
    <span class="muted">${esc(kit.description)}</span>
    <span class="kit-choice-items">${esc(concursoKitExtrasText(kit))}</span>
  </span>
</div>`,
	).join("")}</div>`;
}

function concursoKitMessages(messages = []) {
	const labels = { player: "Jugador", staff: "Staff", system: "Sistema" };
	return (
		(messages || [])
			.map(
				(message) => `<div class="kit-msg is-${esc(message.from || "system")}">
  <span class="kit-msg-who">${esc(labels[message.from] || "Sistema")}</span>
  <p>${esc(message.text)}</p>
  <time>${esc(concursoFmtDate(message.at))}</time>
</div>`,
			)
			.join("") || '<p class="empty">Todavía no hay mensajes.</p>'
	);
}

function concursoKitChat(request, { staff = false } = {}) {
	const active = ["open", "approved"].includes(request.status);
	const offered = request.offeredKitId
		? concursoKitPreset(request.offeredKitId)
		: null;
	const requested = concursoKitPreset(request.requestedKitId);
	const current = concursoKitPreset(request.currentKitId);
	const approved = request.approvedKitId
		? concursoKitPreset(request.approvedKitId)
		: null;
	return `<div class="kit-request-thread" data-kit-request-panel data-kit-request-id="${esc(request.id)}" data-kit-request-status="${esc(request.status)}" data-kit-request-offer="${esc(request.offeredKitId)}">
  <div class="kit-request-head">
    <strong>${staff ? `Solicitud ${esc(request.code)}` : "Solicitud al staff"}</strong>
    <span class="badge">${esc(request.statusLabel || request.status)}</span>
  </div>
  <p class="hint">Jugador anónimo. Kit actual: <strong>${esc(current.name)}</strong> · Pide: <strong>${esc(requested.name)}</strong>${offered ? ` · Oferta del staff: <strong>${esc(offered.name)}</strong>` : ""}${approved ? ` · Aprobado: <strong>${esc(approved.name)}</strong>` : ""}.</p>
  <div class="kit-chat-messages" data-kit-chat-messages>${concursoKitMessages(request.messages)}</div>
  ${
		active
			? `<form method="post" action="/api/concurso/kit-request" class="kit-chat-form">
      <input type="hidden" name="action" value="message">
      <label class="sr-only" for="kit-message-${esc(request.id)}">Mensaje</label>
      <textarea id="kit-message-${esc(request.id)}" name="text" maxlength="500" placeholder="Escribe al staff..." required></textarea>
      <button class="small" type="submit">Enviar</button>
    </form>`
			: ""
	}
  ${
		active && offered
			? `<form method="post" action="/api/concurso/kit-request" class="kit-chat-action">
      <input type="hidden" name="action" value="accept-offer">
      <input type="hidden" name="requestId" value="${esc(request.id)}">
      <button class="small" type="submit">Aceptar el kit ${esc(offered.name)}</button>
    </form>`
			: ""
	}
  ${
		active && !staff
			? `<form method="post" action="/api/concurso/kit-request" class="kit-chat-action" onsubmit="return confirm('¿Retirar la solicitud de kit?')">
      <input type="hidden" name="action" value="withdraw">
      <input type="hidden" name="requestId" value="${esc(request.id)}">
      <button class="small danger" type="submit">Retirar solicitud</button>
    </form>`
			: ""
	}
  ${request.status === "approved" ? '<p class="hint">Aprobado. El staff entregará el kit cuando pueda; no hace falta esperar en la misma sesión.</p>' : ""}
</div>`;
}

function concursoMyKitPanel(state) {
	if (!state.joined) return "";
	const current = concursoKitPreset(state.myKitId);
	const request = state.kitRequest;
	const active = request && ["open", "approved"].includes(request.status);
	const options = CONCURSO_KITS.filter((kit) => kit.id !== current.id);
	return `<section class="card kit-my-panel" id="kit-request">
  <div class="kit-my-head">
    <div>
      <h2>Tu kit</h2>
      <p class="muted">Llevas el kit <strong>${esc(current.name)}</strong>. La armadura y la espada son iguales en los cuatro niveles.</p>
    </div>
    <span class="badge kit-current">${esc(current.name)}</span>
  </div>
  ${concursoKitCards(current.id)}
  ${request ? concursoKitChat(request) : ""}
  ${
		!active && options.length
			? `<details class="kit-request-form">
    <summary class="small">Pedir otro kit al staff</summary>
    <form method="post" action="/api/concurso/kit-request">
      <input type="hidden" name="action" value="create">
      <label for="kit-request-kind">Kit que quieres</label>
      <select id="kit-request-kind" name="kitId" required>
        ${options.map((kit) => `<option value="${esc(kit.id)}">${esc(kit.name)} — ${esc(kit.description)}</option>`).join("")}
      </select>
      <label for="kit-request-text">Mensaje para el staff</label>
      <textarea id="kit-request-text" name="text" maxlength="500" placeholder="Cuéntale al staff por qué quieres cambiar de kit..."></textarea>
      <button class="small" type="submit">Enviar solicitud</button>
    </form>
  </details>`
			: ""
	}
</section>`;
}

function concursoKitStaffPanel(state) {
	const requests = state.kitRequests || [];
	const rows = requests
		.map((request) => {
			const current = concursoKitPreset(request.currentKitId);
			const requested = concursoKitPreset(request.requestedKitId);
			const offered = request.offeredKitId
				? concursoKitPreset(request.offeredKitId)
				: null;
			const approved = request.approvedKitId
				? concursoKitPreset(request.approvedKitId)
				: null;
			const active = ["open", "approved"].includes(request.status);
			return `<details class="kit-staff-thread" data-kit-staff-panel data-kit-staff-id="${esc(request.id)}" data-kit-staff-stamp="${esc(request.updatedAt)}">
  <summary>
    <strong>Solicitud ${esc(request.code)}</strong>
    <span class="badge">${esc(request.statusLabel || request.status)}</span>
    <span class="muted">${esc(current.name)} → ${esc(requested.name)}</span>
  </summary>
  <div class="kit-staff-body">
    <p class="hint">Jugador anónimo. Actual: <strong>${esc(current.name)}</strong> · Pide: <strong>${esc(requested.name)}</strong>${offered ? ` · Oferta: <strong>${esc(offered.name)}</strong>` : ""}${approved ? ` · Aprobado: <strong>${esc(approved.name)}</strong>` : ""}</p>
    <div class="kit-chat-messages" data-kit-chat-messages>${concursoKitMessages(request.messages)}</div>
    ${
			active
				? `<form method="post" action="/api/concurso/kit-request" class="kit-chat-form">
      <input type="hidden" name="action" value="staff-message">
      <input type="hidden" name="requestId" value="${esc(request.id)}">
      <label class="sr-only" for="staff-kit-message-${esc(request.id)}">Respuesta</label>
      <textarea id="staff-kit-message-${esc(request.id)}" name="text" maxlength="500" placeholder="Responde al jugador..." required></textarea>
      <button class="small" type="submit">Responder</button>
    </form>
    <div class="kit-staff-actions">
      <form method="post" action="/api/concurso/kit-request">
        <input type="hidden" name="action" value="staff-offer">
        <input type="hidden" name="requestId" value="${esc(request.id)}">
        <label class="sr-only" for="offer-${esc(request.id)}">Ofrecer otro kit</label>
        <select id="offer-${esc(request.id)}" name="kitId">${CONCURSO_KITS.map((kit) => `<option value="${esc(kit.id)}"${kit.id === (request.offeredKitId || request.requestedKitId) ? " selected" : ""}>Ofrecer ${esc(kit.name)}</option>`).join("")}</select>
        <button class="small" type="submit">Ofrecer</button>
      </form>
      <form method="post" action="/api/concurso/kit-request">
        <input type="hidden" name="action" value="staff-approve">
        <input type="hidden" name="requestId" value="${esc(request.id)}">
        <label class="sr-only" for="approve-${esc(request.id)}">Aprobar kit</label>
        <select id="approve-${esc(request.id)}" name="kitId">${CONCURSO_KITS.map((kit) => `<option value="${esc(kit.id)}"${kit.id === (request.approvedKitId || request.offeredKitId || request.requestedKitId) ? " selected" : ""}>Aprobar ${esc(kit.name)}</option>`).join("")}</select>
        <button class="small" type="submit">Aprobar</button>
      </form>
      <form method="post" action="/api/concurso/kit-request" onsubmit="return confirm('¿Rechazar esta solicitud?')">
        <input type="hidden" name="action" value="staff-deny">
        <input type="hidden" name="requestId" value="${esc(request.id)}">
        <button class="small danger" type="submit">Rechazar</button>
      </form>
      ${request.status === "approved" ? `<form method="post" action="/api/concurso/kit-request"><input type="hidden" name="action" value="staff-deliver"><input type="hidden" name="requestId" value="${esc(request.id)}"><button class="small primary" type="submit">Entregar ${esc(approved.name)}</button></form>` : ""}
    </div>`
				: ""
		}
  </div>
</details>`;
		})
		.join("");
	return `<section class="card" id="concurso-kit-requests" data-kit-staff-list>
  <h2>Solicitudes de kit</h2>
  <p class="hint">Chat anónimo entre jugador y staff. No se muestran nombres; se decide por la solicitud y el acuerdo. La entrega puede hacerse ahora o más tarde.</p>
  ${rows || '<p class="empty">No hay solicitudes de kit.</p>'}
</section>`;
}

function concursoAdminPanel(state, user) {
	if (!state.canManage) return "";
	const daysText = (state.schedule?.days || [])
		.map((day) => `${day.date},${day.start},${day.end}`)
		.join("\n");
	const patternsText = (state.schedule?.patterns || [])
		.map(
			(pattern) =>
				`${(pattern.weekdays || []).join(" ")},${pattern.start},${pattern.end},${pattern.from},${pattern.until}`,
		)
		.join("\n");
	const cancelledText = (state.schedule?.cancelled || []).join("\n");
	const modifierChecks = Object.entries(state.modifiers?.catalog || {})
		.map(
			([id, item]) => `<label class="check"><input type="checkbox" name="modifier" value="${esc(id)}"${state.modifiers.enabled.includes(id) ? " checked" : ""}> ${esc(item.label)}</label>`,
		)
		.join("");
	const current = state.currentMatch;
	return `<div class="concurso-admin">
  ${concursoNextStep(state)}
  ${state.demo ? `<section class="card">
    <h2>Modo demo</h2>
    <p class="muted">Estos participantes, horarios y combates son datos de demostración. No son un torneo real y solo los ve el staff.</p>
    <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="demo-exit"><button class="small danger" type="submit">Salir de la demo y volver a setup</button></form>
  </section>` : ""}
  <section class="card">
    <h2>Ayudas en directo</h2>
    <div id="concurso-admin-hints" class="concurso-hints"><p class="muted">Esperando datos del servidor…</p></div>
  </section>
  <section class="card">
    <h2>Estado y sorteo</h2>
    <div class="actions">
      ${state.status === "open" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="close"><button class="primary" type="submit">Cerrar inscripciones y sortear</button></form>` : ""}
      ${state.status === "closed" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="start"><button class="primary" type="submit">Iniciar ahora</button></form>
      <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="redraw"><button class="small" type="submit">Rehacer sorteo</button></form>` : ""}
      ${state.status === "live" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="finish"><button class="small danger" type="submit">Finalizar torneo</button></form>` : ""}
      ${state.status === "setup" || state.status === "finished" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="open"><button class="primary" type="submit">Abrir inscripciones</button></form>` : ""}
      ${state.status === "setup" && !state.participantCount ? `<details class="tv-demo-tools"><summary class="small">Herramientas de prueba</summary><form method="post" action="/api/concurso/action" onsubmit="return confirm('¿Cargar la demo staff? Reemplaza el torneo actual y solo la ve el staff.')"><input type="hidden" name="action" value="demo-create"><input type="hidden" name="confirm" value="demo"><button class="small" type="submit">Cargar demo staff</button></form></details>` : ""}
    </div>
    <p class="muted">Estado: ${esc(state.statusLabel)} · ${state.participantCount} apuntados · Sorteo: ${state.draw ? esc(concursoFmtDate(state.draw.at)) : "pendiente"}</p>
  </section>

  ${state.participants?.length ? `<section class="card" id="concurso-kits">
    <h2>Participantes y kits</h2>
    <p class="hint">Cuatro niveles: <strong>Base</strong>, <strong>Mejorado</strong>, <strong>Avanzado</strong> y <strong>Élite</strong>. Todos llevan casco, pechera, pantalones y botas de hierro y espada de hierro; cada nivel mejora los extras. Se aplica al empezar cada asalto; si el combate ya está en curso, se usará en el siguiente. Los modificadores se aplican después.</p>
    <div class="kit-list">${state.participants.map(concursoKitEditor).join("")}</div>
  </section>` : ""}

  ${current ? `<section class="card" id="concurso-match-tools">
    <h2>Herramientas del combate</h2>
    ${concursoMatchCard(current)}
    <div class="actions">
      ${current.status === "pending" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="call"><input type="hidden" name="matchId" value="${esc(current.id)}"><button class="primary" type="submit">Llamar combate</button></form>` : ""}
      ${current.status === "called" || current.status === "live" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="round"><input type="hidden" name="matchId" value="${esc(current.id)}"><input type="hidden" name="winner" value="A"><button class="small concurso-win" type="submit">Gana ${esc(current.playerA || "A")}</button></form>
      <form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="round"><input type="hidden" name="matchId" value="${esc(current.id)}"><input type="hidden" name="winner" value="B"><button class="small concurso-win" type="submit">Gana ${esc(current.playerB || "B")}</button></form>` : ""}
      ${current.status === "live" || current.status === "called" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="var-pause"><input type="hidden" name="matchId" value="${esc(current.id)}"><button class="small" type="submit">Pausar VAR</button></form>` : ""}
      ${current.status === "review" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="var-resume"><input type="hidden" name="matchId" value="${esc(current.id)}"><button class="primary" type="submit">Reanudar</button></form>` : ""}
      ${current.status === "done" || current.status === "forfeit" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="reopen"><input type="hidden" name="matchId" value="${esc(current.id)}"><button class="small" type="submit">Reabrir asalto</button></form>` : ""}
    </div>
    <div class="actions">
      <form method="post" action="/api/concurso/action" class="inline-form">
        <input type="hidden" name="action" value="forfeit">
        <input type="hidden" name="matchId" value="${esc(current.id)}">
        <label class="sr-only" for="forfeit-winner-${esc(current.id)}">Ganador por incomparecencia</label>
        <select id="forfeit-winner-${esc(current.id)}" name="winner"><option value="A">${esc(current.playerA || "A")}</option><option value="B">${esc(current.playerB || "B")}</option></select>
        <button class="small" type="submit">Dar por incomparecencia</button>
      </form>
    </div>
  </section>` : ""}

  <section class="card" id="concurso-settings">
    <h2>Calendario</h2>
    <form method="post" action="/api/concurso/action" id="concurso-settings-form">
      <input type="hidden" name="action" value="settings">
      <input type="hidden" name="daysJson" value="${esc(JSON.stringify(state.schedule?.days || []))}">
      <input type="hidden" name="patternsJson" value="${esc(JSON.stringify(state.schedule?.patterns || []))}">
      <input type="hidden" name="cancelledJson" value="${esc(JSON.stringify(state.schedule?.cancelled || []))}">
      <div class="field-grid">
        <div><label for="concurso-name">Nombre</label><input id="concurso-name" name="name" value="${esc(state.name)}" maxlength="80"></div>
        <div><label for="concurso-groups">Grupos</label><select id="concurso-groups" name="groups"><option value="auto"${state.format.groups === "auto" ? " selected" : ""}>Automático</option>${Array.from({ length: 16 }, (_, i) => i + 1).map((n) => `<option value="${n}"${Number(state.format.groups) === n ? " selected" : ""}>${n}</option>`).join("")}</select></div>
        <div><label for="concurso-qualifiers">Pasan por grupo</label><input id="concurso-qualifiers" name="qualifiersPerGroup" type="number" min="1" max="4" value="${state.format.qualifiersPerGroup}"></div>
        <div><label for="concurso-bestof">Mejor de</label><select id="concurso-bestof" name="bestOf"><option value="1"${state.format.bestOf === 1 ? " selected" : ""}>1</option><option value="3"${state.format.bestOf === 3 ? " selected" : ""}>3</option></select></div>
        <div><label for="concurso-round">Minutos por asalto</label><input id="concurso-round" name="roundMinutes" type="number" min="1" max="30" value="${state.format.roundMinutes}"></div>
        <div><label for="concurso-entry">Minutos para entrar</label><input id="concurso-entry" name="entryMinutes" type="number" min="1" max="30" value="${state.format.entryMinutes}"></div>
        <div><label for="concurso-break">Descanso entre combates</label><input id="concurso-break" name="breakMinutes" type="number" min="0" max="60" value="${state.schedule.breakMinutes}"></div>
        <div><label for="concurso-final-break">Descanso antes de la final</label><input id="concurso-final-break" name="finalBreakMinutes" type="number" min="0" max="120" value="${state.schedule.finalBreakMinutes}"></div>
      </div>
      <div class="tv-schedule-editor" data-schedule-editor>
        <section class="tv-schedule-block">
          <div class="tv-schedule-head"><h3>Jornadas</h3><button type="button" class="small" data-schedule-add="day">Añadir jornada</button></div>
          <div data-schedule-list="day">${(state.schedule?.days?.length ? state.schedule.days : [{}]).map(concursoDayRow).join("")}</div>
        </section>
        <section class="tv-schedule-block">
          <div class="tv-schedule-head"><h3>Patrones semanales</h3><button type="button" class="small" data-schedule-add="pattern">Añadir patrón</button></div>
          <div data-schedule-list="pattern">${(state.schedule?.patterns || []).map(concursoPatternRow).join("")}</div>
        </section>
        <section class="tv-schedule-block">
          <div class="tv-schedule-head"><h3>Fechas canceladas</h3><button type="button" class="small" data-schedule-add="cancelled">Añadir fecha</button></div>
          <div data-schedule-list="cancelled">${(state.schedule?.cancelled || []).map(concursoCancelledRow).join("")}</div>
        </section>
      </div>
      <div class="field-grid">
        <div><label for="concurso-public">Visible desde</label><input id="concurso-public" name="publicFrom" type="datetime-local" value="${state.publicFrom ? esc(concursoLocalInput(state.publicFrom)) : ""}"></div>
        <div><label for="concurso-announce">Anuncio visible desde</label><input id="concurso-announce" name="announcementAt" type="datetime-local" value="${state.announcementAt ? esc(concursoLocalInput(state.announcementAt)) : ""}"></div>
      </div>
      <fieldset>
        <legend>Automatización</legend>
        <label class="check"><input type="checkbox" name="autoStart" value="1"${state.automation?.autoStart !== false ? " checked" : ""}> Cerrar, sortear e iniciar a la hora programada</label>
        <label class="check"><input type="checkbox" name="autoResults" value="1"${state.automation?.autoResults !== false ? " checked" : ""}> Marcar el asalto cuando muere un jugador</label>
        <label class="check"><input type="checkbox" name="autoAnnounce" value="1"${state.automation?.autoAnnounce !== false ? " checked" : ""}> Anunciar el inicio y el campeón</label>
      </fieldset>
      <fieldset><legend>Modificadores activos</legend><div class="concurso-modifiers">${modifierChecks}</div></fieldset>
      <div class="field-grid">
        <div><label for="concurso-minx">Arena min X</label><input id="concurso-minx" name="minX" type="number" value="${state.arena.minX}"></div>
        <div><label for="concurso-maxx">Arena max X</label><input id="concurso-maxx" name="maxX" type="number" value="${state.arena.maxX}"></div>
        <div><label for="concurso-minz">Arena min Z</label><input id="concurso-minz" name="minZ" type="number" value="${state.arena.minZ}"></div>
        <div><label for="concurso-maxz">Arena max Z</label><input id="concurso-maxz" name="maxZ" type="number" value="${state.arena.maxZ}"></div>
      </div>
      <button class="primary" type="submit">Guardar configuración</button>
    </form>
  </section>

  <section class="card">
    <h2>Comentario en directo</h2>
    <form method="post" action="/api/concurso/action">
      <input type="hidden" name="action" value="comment">
      <label for="concurso-comment">Mensaje</label>
      <textarea id="concurso-comment" name="text" maxlength="500" placeholder="Gabi remonta el asalto..."></textarea>
      <button class="small" type="submit">Publicar comentario</button>
    </form>
  </section>
</div>`;
}

export function concursoPage({ user, state, notice = "", error = "" } = {}) {
	const s = state || {};
	const joined = Boolean(s.joined);
	const noticeLabel = notice === "kit-request" ? "Solicitud o mensaje enviado." : notice;
	const kitErrors = {
		active: "Ya tienes una solicitud de kit abierta.",
		same: "Ya tienes ese kit.",
		"no-request": "No hay una solicitud de kit activa.",
		"no-offer": "El staff no ha ofrecido otro kit.",
		empty: "Escribe un mensaje.",
		kit: "Ese kit no es válido.",
		forbidden: "No tienes permiso para esa acción.",
		notfound: "No se encontró la solicitud.",
		status: "La solicitud ya no está en ese estado.",
	};
	const errorLabel = kitErrors[error] || error;
	const participantText = joined ? "Estás apuntado." : "No estás apuntado.";
	const registration = s.status === "open"
		? joined
			? `<form method="post" action="/api/concurso/leave"><button class="small danger" type="submit">Salir del torneo</button></form>`
			: s.canJoin
				? `<form method="post" action="/api/concurso/join"><button class="primary" type="submit">Apuntarme</button></form>`
				: `<p class="muted">No puedes apuntarte con este rol o ya está lleno.</p>`
		: s.status === "live"
			? `<a class="primary" href="/games/play/eaglercraft">${joined ? "Entrar al torneo" : "Entrar como espectador"}</a>`
			: `<p class="muted">${s.status === "setup" ? "Las inscripciones todavía no están abiertas." : s.status === "closed" ? "Sorteo hecho. Espera la fecha de inicio." : "El torneo ha terminado."}</p>`;
	const champion = s.champion
		? `<p class="concurso-champion">Campeón: <strong>${esc(s.champion)}</strong></p>`
		: "";
	const nextMatch =
		s.currentMatch ||
		(s.matches || [])
			.filter((match) => ["pending", "called", "live", "review"].includes(match.status) && match.scheduledAt)
			.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)))[0] ||
		null;
	const upcomingMatch =
		(s.matches || [])
			.filter(
				(match) =>
					match.status === "pending" &&
					match.playerA &&
					match.playerB &&
					match.scheduledAt &&
					match.id !== s.currentMatch?.id &&
					(!s.currentMatch?.scheduledAt ||
						String(match.scheduledAt) >= String(s.currentMatch.scheduledAt)),
			)
			.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)))[0] ||
		null;
	const recentResults = (s.matches || [])
		.filter((match) => ["done", "forfeit"].includes(match.status))
		.slice(-4)
		.reverse();
	const liveFeed = (s.live?.events || []).slice(-6).reverse();
	const initial = JSON.stringify(s).replace(/</g, "\\u003c");
	const tabs = [
		["info", "Información"],
		["cuadro", "Cuadro"],
		["horario", "Mi horario"],
		["directo", "Directo"],
	];
	if (s.isStaff) tabs.push(["solicitudes", "Solicitudes"]);
	if (s.canVar) tabs.push(["var", "VAR"]);
	if (s.canManage) tabs.push(["admin", "Administración"]);
	const tabsHtml = tabs
		.map(
			([id, label], index) =>
				`<button type="button" class="concurso-tab${index === 0 ? " active" : ""}" data-concurso-tab="${id}" aria-selected="${index === 0 ? "true" : "false"}">${esc(label)}</button>`,
		)
		.join("");
	const body = `
<div class="concurso-shell">
  <header class="tv-hero">
    <div class="tv-hero-main">
      <p class="tv-status-line"><span class="tv-dot is-${esc(s.status || "setup")}"></span>${esc(s.statusLabel || "")} <span class="tv-sep">/</span> ${s.participantCount || 0} apuntados ${s.demo ? '<span class="badge demo-badge">Demo staff</span>' : ""}</p>
      <h1>${esc(s.name || "Torneo Pvp")}</h1>
      <p class="tv-lede">${s.status === "live" ? "El torneo está en directo. El mundo está abierto en Multijugador." : s.status === "open" ? "Inscripciones abiertas. El cuadro y los horarios se publican al cerrar." : s.status === "closed" ? "Sorteo hecho. Espera la fecha de inicio." : s.status === "finished" ? "Torneo finalizado. El cuadro y los resultados quedan como archivo." : "El staff está preparando la próxima edición."}</p>
      <p class="tv-meta">1 vs 1 <span>·</span> Grupos + eliminación <span>·</span> Mejor de ${s.format?.bestOf || 3} <span>·</span> ${s.format?.roundMinutes || 5} min por asalto</p>
      ${champion}
    </div>
    <aside class="tv-hero-side">
      <p class="tv-side-label">${s.currentMatch ? "Ahora" : nextMatch ? "Próximo" : "Sorteo"}</p>
      ${nextMatch ? concursoMatchCard(nextMatch, { compact: true }) : '<p class="tv-empty">El cuadro aparecerá cuando el staff cierre las inscripciones.</p>'}
      <div class="tv-hero-actions">${registration}</div>
    </aside>
  </header>
  ${s.joined ? concursoMyKitPanel(s) : ""}
  ${notice ? `<p class="msg ok">${esc(noticeLabel)}</p>` : ""}
  ${error ? `<p class="msg error">${esc(errorLabel)}</p>` : ""}
  <nav class="concurso-tabs" role="tablist" aria-label="Secciones del torneo">${tabsHtml}</nav>

  <section class="concurso-panel active" data-concurso-panel="info">
    <div class="card">
      <h2>Cómo funciona</h2>
      <ul class="concurso-rules">
        <li>Todos los combates son 1 vs 1.</li>
        <li>Fase de grupos + eliminación directa.</li>
        <li>Mejor de ${s.format?.bestOf || 3} asaltos; cada asalto dura ${s.format?.roundMinutes || 5} minutos.</li>
        <li>5 minutos para entrar desde la llamada.</li>
        <li>El mundo solo lo ve el staff hasta que empieza el torneo.</li>
        <li>Al empezar, cualquiera puede entrar. Los participantes juegan; el resto mira.</li>
        <li>Los horarios se añaden a tu agenda y al calendario compartido.</li>
      </ul>
    </div>
    <div class="card">
      <div class="concurso-group-head">
        <h2>Calendario</h2>
        <a class="small" href="/agenda">Ver en la agenda</a>
      </div>
      ${(s.schedule?.calendar || []).length ? `<div class="concurso-calendar">${s.schedule.calendar.map((day) => `<div class="concurso-calendar-day"><strong>${esc(concursoFmtDate(day.date + "T00:00:00", false))}</strong><span>${esc(day.start)}–${esc(day.end)}</span></div>`).join("")}</div>` : '<p class="empty">El staff todavía no ha fijado jornadas.</p>'}
      <p class="muted">Los combates aparecen en tu agenda personal y en el calendario compartido.</p>
    </div>
    ${concursoPrizePanel(s, user)}
  </section>

  <section class="concurso-panel" data-concurso-panel="cuadro">
    <div class="card"><h2>Grupos</h2>${concursoGroups(s)}</div>
    <div class="card"><h2>Eliminatorias</h2>${concursoBracket(s)}</div>
  </section>

  <section class="concurso-panel" data-concurso-panel="horario">
    <div class="card"><h2>Mi horario</h2>${concursoMySchedule(s, user)}</div>
  </section>

  <section class="concurso-panel" data-concurso-panel="directo">
    <div class="tv-live">
      <section class="tv-live-stage">
        <div class="tv-live-bar">
          <span class="tv-onair"><i></i> En directo</span>
          <span class="tv-live-clock" id="concurso-live-status">${s.currentMatch ? "Actualizando..." : "Sin combate activo."}</span>
          <span class="tv-live-presence" id="concurso-live-presence">${s.live?.available ? "Servidor conectado" : "Sin datos del servidor"}</span>
        </div>
        <div id="concurso-current">${concursoMatchCard(s.currentMatch)}</div>
        <div class="tv-map-frame">
          <canvas id="concurso-map" width="960" height="540" aria-label="Mapa táctico del combate"></canvas>
          <span class="tv-map-label">Arena · 2D</span>
        </div>
        <section class="tv-live-feed">
          <h2>Últimos movimientos</h2>
          <div id="concurso-live-feed">${liveFeed.length ? liveFeed.map(concursoFeedItem).join("") : '<p class="tv-empty">Esperando movimientos del servidor.</p>'}</div>
        </section>
      </section>
      <aside class="tv-live-side">
        <section class="card tv-live-card">
          <h2>Siguiente</h2>
          <div id="concurso-next">${upcomingMatch ? concursoMatchCard(upcomingMatch, { compact: true }) : '<p class="empty">No hay más combates pendientes.</p>'}</div>
        </section>
        <section class="card tv-live-card">
          <h2>Resultados</h2>
          <div id="concurso-live-table">${recentResults.length ? recentResults.map((match) => concursoMatchCard(match, { compact: true })).join("") : '<p class="empty">Todavía no hay resultados.</p>'}</div>
        </section>
        <section class="card tv-live-card">
          <h2>Comentarios</h2>
          <div id="concurso-comments">${(s.comments || []).map((comment) => `<p class="concurso-comment"><strong>${esc(comment.by)}</strong> <span class="muted">${esc(concursoFmtDate(comment.at))}</span><br>${esc(comment.text)}</p>`).join("") || '<p class="empty">Sin comentarios todavía.</p>'}</div>
          ${s.canVar ? `<form method="post" action="/api/concurso/action" class="concurso-comment-form"><input type="hidden" name="action" value="comment"><label class="sr-only" for="concurso-comment-live">Comentario</label><input id="concurso-comment-live" name="text" maxlength="500" placeholder="Comenta el combate..."><button class="small" type="submit">Enviar</button></form>` : ""}
        </section>
      </aside>
    </div>
  </section>

  ${s.isStaff ? `<section class="concurso-panel" data-concurso-panel="solicitudes">${concursoKitStaffPanel(s)}</section>` : ""}

  ${s.canVar ? `<section class="concurso-panel" data-concurso-panel="var">
    <div class="card">
      <h2>VAR · revisión sin vídeo</h2>
      <p class="muted">Datos del servidor: posiciones, salud, daños, muertes y desconexiones. No hay vídeo ni grabaciones.</p>
      <div id="concurso-var-current">${concursoMatchCard(s.currentMatch)}</div>
      <div class="concurso-map-wrap"><canvas id="concurso-var-map" width="960" height="540" aria-label="Mapa del VAR"></canvas></div>
      <div id="concurso-var-events" class="concurso-var-events"><p class="empty">Selecciona un combate en directo para ver sus eventos.</p></div>
      ${s.canManage ? `<div class="actions">
        ${s.currentMatch && ["called", "live"].includes(s.currentMatch.status) ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="var-pause"><input type="hidden" name="matchId" value="${esc(s.currentMatch.id)}"><button class="small" type="submit">Pausar para VAR</button></form>` : ""}
        ${s.currentMatch?.status === "review" ? `<form method="post" action="/api/concurso/action"><input type="hidden" name="action" value="var-resume"><input type="hidden" name="matchId" value="${esc(s.currentMatch.id)}"><button class="primary" type="submit">Reanudar combate</button></form>` : ""}
      </div>` : ""}
    </div>
  </section>` : ""}

  ${s.canManage ? `<section class="concurso-panel" data-concurso-panel="admin">${concursoAdminPanel(s, user)}</section>` : ""}
</div>
<script type="application/json" id="concurso-initial">${initial}</script>`;
	return shell(`${esc(s.name || "Torneo Pvp")} · Proxy Web`, body, {
		user,
		topbar: topbar(user),
		wide: true,
		head: `<link rel="stylesheet" href="${asset("css/concurso.css")}"><script src="${asset("concurso.js")}" defer></script>`,
	});
}

export function minecraftPage({ user } = {}) {
	const body = `
<div class="card">
  <h1>Vigilancia Minecraft (solo creador)</h1>
  <p class="muted">Panel de auditoría en tiempo real. Ubicación omitida.</p>
  <div class="grid">
    <div>
      <label for="mc-user">Jugador</label>
      <select id="mc-user"></select>
    </div>
    <div>
      <label for="mc-limit">Límite</label>
      <input id="mc-limit" type="number" min="1" max="200" value="50" style="width:120px">
    </div>
    <div style="align-self:end">
      <button class="small" type="button" id="mc-refresh">Actualizar</button>
    </div>
  </div>
  <div class="stats" style="margin-top:12px">
    <div class="stat"><div class="k">TPS / Jugadores</div><div class="v" id="mc-status">—</div></div>
  </div>
</div>

<div class="card">
  <h2>Bloques minados/colocados</h2>
  <div id="mc-blocks" class="scroll"></div>
</div>

<div class="card">
  <h2>Chat</h2>
  <div id="mc-chat" class="scroll"></div>
</div>

<div class="card">
  <h2>Comandos</h2>
  <div id="mc-commands" class="scroll"></div>
</div>

<div class="card">
  <h2>Sesiones</h2>
  <div id="mc-sessions" class="scroll"></div>
</div>

<div class="card">
  <h2>Contenedores</h2>
  <div id="mc-containers" class="scroll"></div>
</div>

<script src="/minecraft-admin.js" defer></script>`;
	return shell("Minecraft · Administración", body, { user, topbar: topbar(user), wide: true });
}

function shopPlanFeatureKeys(product) {
	if (!product) return [];
	const out = [];
	const add = (value) => {
		for (const part of String(value ?? "").split(/[,;]+/)) {
			const key = part.trim().slice(0, 60);
			if (key && !out.includes(key)) out.push(key);
		}
	};
	if (Array.isArray(product.featureKeys)) product.featureKeys.forEach(add);
	if (product.featureKey) add(product.featureKey);
	return out;
}

function shopPlanKey(keys) {
	return [...keys].sort().join("+");
}

function shopPlanBaseTitle(product) {
	const title = String(product?.title || "").trim();
	return title.replace(/\s*[—–-]\s*\d+\s*mes(?:es)?\s*$/i, "").trim() || title || "Plan";
}

function shopPlanPrice(value) {
	const n = Number(value) || 0;
	if (n === 0) return "Gratis";
	return Number.isInteger(n) ? `${n} €` : `${n.toFixed(2).replace(".", ",")} €`;
}

function shopPlanDate(value) {
	if (!value) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	try {
		return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" }).format(date);
	} catch {
		return "";
	}
}

function shopPlanActiveInfo(keys, featureStatus) {
	const status = featureStatus && typeof featureStatus === "object" ? featureStatus : {};
	if (!keys.length) return null;
	let active = true;
	let expires = null;
	for (const key of keys) {
		const item = status[key];
		if (!item?.active) {
			active = false;
			break;
		}
		if (item.expiresAt) {
			const ms = new Date(item.expiresAt).getTime();
			if (Number.isFinite(ms) && (!expires || ms < expires)) expires = ms;
		}
	}
	if (!active) return null;
	return { expiresAt: expires ? new Date(expires).toISOString() : null };
}

function shopPlanPurchasedKeys(purchases = [], user, products = []) {
	const buyer = String(user?.username || "").toLowerCase();
	const byId = new Map(products.map((product) => [String(product.id), product]));
	const out = new Set();
	if (!buyer) return out;
	for (const purchase of purchases) {
		if (String(purchase?.buyer || "").toLowerCase() !== buyer) continue;
		if (!(purchase.status === "delivered" || purchase.status === "paid" || purchase.featureGranted)) continue;
		const product = byId.get(String(purchase.productId));
		const keys = shopPlanFeatureKeys(product);
		if (!keys.length) continue;
		out.add(shopPlanKey(keys));
	}
	return out;
}

function shopPlanWasPurchased(group, purchasedKeys) {
	if (!group?.keys?.length) return false;
	if (purchasedKeys.has(group.key)) return true;
	for (const purchasedKey of purchasedKeys) {
		const keys = String(purchasedKey).split("+").filter(Boolean);
		if (group.keys.every((key) => keys.includes(key))) return true;
	}
	return false;
}

function shopPlanContent(keys) {
	const hasNoAds = keys.includes("no_ads");
	const hasLive = keys.includes("live_tv");
	if (hasNoAds && hasLive) {
		return {
			tagline: "Todo ProxyHD en un solo plan",
			features: [
				"Incluye Sin anuncios: Online 2 y Online 3 desbloqueados",
				"Incluye Directo: TV española en directo",
				"Descargas de películas, series y ánime",
				"Sin anuncios ni ventanas emergentes",
			],
			icon: "sparkles",
		};
	}
	if (hasNoAds) {
		return {
			tagline: "Reproducción limpia y proveedores premium",
			features: [
				"Desbloquea Online 2 y Online 3",
				"Sin anuncios ni ventanas emergentes",
				"Descargas de películas, series y ánime",
				"Online 1 disponible siempre",
			],
			icon: "play",
		};
	}
	if (hasLive) {
		return {
			tagline: "TV española en directo",
			features: [
				"Canales españoles de todas las categorías",
				"Favoritos, último canal y zapping",
				"Guía de programación (EPG) cuando está disponible",
				"Selector de calidad y pantalla completa",
			],
			icon: "tv",
		};
	}
	return {
		tagline: "Suscripción ProxyHD",
		features: ["Acceso al plan durante el periodo contratado"],
		icon: "play",
	};
}

function shopPlanIcon(name) {
	if (name === "tv") {
		return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 21h8M12 17v4"/></svg>';
	}
	if (name === "sparkles") {
		return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8ZM5 15l.6 1.4L7 17l-1.4.6L5 19l-.6-1.4L3 17l1.4-.6Z"/></svg>';
	}
	return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5v14l11-7Z"/></svg>';
}

function shopPlanCheck() {
	return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>';
}

function shopPlanGroups(products = []) {
	const groups = new Map();
	for (const product of products) {
		if (!product || product.category !== "peliculas") continue;
		if (Number(product.subscriptionMonths) <= 0) continue;
		const keys = shopPlanFeatureKeys(product);
		if (!keys.length) continue;
		const groupKey = shopPlanKey(keys);
		if (!groups.has(groupKey)) {
			groups.set(groupKey, { key: groupKey, keys, name: shopPlanBaseTitle(product), products: [] });
		}
		groups.get(groupKey).products.push(product);
	}
	const order = ["no_ads", "live_tv", "live_tv+no_ads"];
	return [...groups.values()]
		.map((group) => {
			group.products.sort((a, b) => Number(a.subscriptionMonths) - Number(b.subscriptionMonths) || Number(a.price) - Number(b.price));
			group.name = shopPlanBaseTitle(group.products[0]);
			const content = shopPlanContent(group.keys);
			return { ...group, ...content };
		})
		.sort((a, b) => {
			const ai = order.indexOf(a.key);
			const bi = order.indexOf(b.key);
			if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
			return a.name.localeCompare(b.name, "es");
		});
}

function shopPlanSavings(group, allGroups) {
	const months = Number(group.products[0]?.subscriptionMonths) || 1;
	if (group.keys.length < 2) return 0;
	let total = 0;
	for (const key of group.keys) {
		const single = allGroups.find((item) => item.key === key);
		const variant = single?.products.find((item) => Number(item.subscriptionMonths) === months);
		if (!variant) return 0;
		total += Number(variant.price) || 0;
	}
	return Math.max(0, total - (Number(group.products[0]?.price) || 0));
}

export function shopPlansPage({
	user,
	products = [],
	purchases = [],
	featureStatus = {},
	notice = "",
	error = "",
} = {}) {
	const groups = shopPlanGroups(products);
	const allGroups = groups.slice();
	const purchasedKeys = shopPlanPurchasedKeys(purchases, user, products);
	const cards = groups.map((group) => {
		const byMonths = new Map(group.products.map((product) => [Number(product.subscriptionMonths), product]));
		const first = group.products[0];
		const hasBoth = byMonths.has(1) && byMonths.has(6);
		const featured = group.keys.includes("no_ads") && group.keys.includes("live_tv");
		const wasPurchased = shopPlanWasPurchased(group, purchasedKeys);
		const active = wasPurchased ? shopPlanActiveInfo(group.keys, featureStatus) : null;
		const activeLabel = active ? (active.expiresAt ? `Activa hasta ${shopPlanDate(active.expiresAt)}` : "Activa") : "";
		const ctaLabel = wasPurchased ? "Renovar" : "Suscribirse";
		const savings1 = shopPlanSavings({ ...group, products: byMonths.has(1) ? [byMonths.get(1)] : [] }, allGroups);
		const savings6 = shopPlanSavings({ ...group, products: byMonths.has(6) ? [byMonths.get(6)] : [] }, allGroups);
		const priceBlock = (product) => {
			const months = Number(product.subscriptionMonths) || 1;
			const price = Number(product.price) || 0;
			const perMonth = months > 1 ? (price / months).toFixed(2).replace(".", ",") : "";
			return `<span class="plan-price-${months}"><strong>${esc(shopPlanPrice(price))}</strong><small>/ ${months === 1 ? "mes" : `${months} meses`}</small>${perMonth ? `<em>${esc(perMonth)} €/mes</em>` : ""}</span>`;
		};
		const ctaLink = (product) => {
			if (!product) return "";
			const token = product.token || product.id;
			return `<a class="plan-cta plan-cta-${Number(product.subscriptionMonths) || 1}${featured ? " is-featured" : ""}" href="/shop/peliculas/${encodeURIComponent(token)}">${esc(ctaLabel)}</a>`;
		};
		const priceHtml = [byMonths.get(1), byMonths.get(6)].filter(Boolean).map(priceBlock).join("");
		const ctaHtml = [byMonths.get(1), byMonths.get(6)].filter(Boolean).map(ctaLink).join("");
		const saveHtml = hasBoth
			? `${savings1 > 0 ? `<span class="plan-save plan-save-1">Ahorra ${esc(shopPlanPrice(savings1))}</span>` : ""}${savings6 > 0 ? `<span class="plan-save plan-save-6">Ahorra ${esc(shopPlanPrice(savings6))}</span>` : ""}`
			: "";
		return `<article class="plan-card${featured ? " is-featured" : ""}">
  <div class="plan-card-head">
    <div class="plan-card-top">
      <span class="plan-icon">${shopPlanIcon(group.icon)}</span>
      ${featured ? '<span class="plan-badge">Recomendado</span>' : ""}
      ${active ? `<span class="plan-active">${esc(activeLabel)}</span>` : ""}
    </div>
    <h2>${esc(group.name)}</h2>
    <p class="plan-tagline">${esc(group.tagline)}</p>
  </div>
  <div class="plan-pricing">
    <div class="plan-price">${priceHtml || `<strong>${esc(shopPlanPrice(first?.price))}</strong>`}</div>
    <div class="plan-save-wrap">${saveHtml}</div>
  </div>
  <ul class="plan-features">
    ${group.features.map((feature) => `<li><span class="plan-check">${shopPlanCheck()}</span><span>${esc(feature)}</span></li>`).join("")}
  </ul>
  <div class="plan-card-foot">
    ${ctaHtml || `<a class="plan-cta${featured ? " is-featured" : ""}" href="/shop/peliculas/${encodeURIComponent(first?.token || first?.id || "")}">${esc(ctaLabel)}</a>`}
    <p class="plan-renew">Renovación manual · el tiempo se acumula</p>
  </div>
</article>`;
	}).join("");
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="plans-page" data-plans data-billing="1">
  <header class="plans-hero">
    <div class="plans-hero-copy">
      <p class="plans-kicker">Suscripciones · ProxyHD</p>
      <h1>Elige tu plan</h1>
      <p class="plans-sub">Películas, series, ánime y TV en directo. Sin pagos automáticos: pagas y el responsable activa tu suscripción por chat.</p>
    </div>
    <div class="plans-billing" role="group" aria-label="Duración de la suscripción">
      <button type="button" class="is-active" data-billing-btn="1" aria-pressed="true">1 mes</button>
      <button type="button" data-billing-btn="6" aria-pressed="false">6 meses <span>Ahorra más</span></button>
    </div>
  </header>
  ${cards ? `<div class="plans-grid">${cards}</div>` : '<div class="card"><p class="muted">No hay planes disponibles.</p></div>'}
  <p class="plans-footnote">El pago y la entrega se gestionan por chat con el responsable (<strong>${esc(products[0]?.seller || "eric")}</strong>). La renovación es manual y, si compras antes de que caduque, el tiempo se suma.</p>
</div>
<script>
(() => {
  const root = document.querySelector("[data-plans]");
  if (!root) return;
  const buttons = [...root.querySelectorAll("[data-billing-btn]")];
  const setBilling = (value) => {
    root.dataset.billing = value;
    for (const button of buttons) {
      const on = button.dataset.billingBtn === value;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
  };
  for (const button of buttons) {
    button.addEventListener("click", () => setBilling(button.dataset.billingBtn));
  }
})();
</script>`;
	return shell("Planes · ProxyHD", body, { user, topbar: topbar(user), wide: true });
}

export function shopPlanPage({
	user,
	product = {},
	products = [],
	purchases = [],
	featureStatus = {},
	notice = "",
	error = "",
} = {}) {
	const keys = shopPlanFeatureKeys(product);
	const groupKey = shopPlanKey(keys);
	const allGroups = shopPlanGroups(products);
	const group = allGroups.find((item) => item.key === groupKey) || {
		key: groupKey,
		keys,
		name: shopPlanBaseTitle(product),
		products: [product],
		...shopPlanContent(keys),
	};
	const months = Number(product.subscriptionMonths) || 1;
	const price = Number(product.price) || 0;
	const savings = shopPlanSavings({ ...group, products: [product] }, allGroups);
	const purchaseSource = products.some((item) => String(item.id) === String(product.id)) ? products : [...products, product];
	const purchasedKeys = shopPlanPurchasedKeys(purchases, user, purchaseSource);
	const wasPurchased = shopPlanWasPurchased(group, purchasedKeys);
	const active = wasPurchased ? shopPlanActiveInfo(keys, featureStatus) : null;
	const activeLabel = active ? (active.expiresAt ? `Activa hasta ${shopPlanDate(active.expiresAt)}` : "Activa") : "";
	const ctaLabel = wasPurchased ? "Renovar suscripción" : "Suscribirse";
	const alternatives = group.products
		.map(
			(item) =>
				`<a class="plan-alt${item.id === product.id ? " is-current" : ""}" href="/shop/peliculas/${encodeURIComponent(item.token || item.id)}">${esc(Number(item.subscriptionMonths) === 1 ? "1 mes" : `${Number(item.subscriptionMonths)} meses`)} · ${esc(shopPlanPrice(item.price))}</a>`,
		)
		.join("");
	const comments = Array.isArray(product.comments) ? product.comments : [];
	const token = product.token || product.id;
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="plan-detail-page">
  <p><a class="small" href="/shop/peliculas">← Volver a los planes</a></p>
  <div class="plan-detail-grid">
    <section class="plan-detail-card${group.keys.length > 1 ? " is-featured" : ""}">
      <div class="plan-card-top">
        <span class="plan-icon">${shopPlanIcon(group.icon)}</span>
        <span class="plan-badge">Suscripción</span>
        ${active ? `<span class="plan-active">${esc(activeLabel)}</span>` : ""}
      </div>
      <p class="plans-kicker">Plan ProxyHD</p>
      <h1>${esc(group.name)}</h1>
      <p class="plan-detail-tagline">${esc(group.tagline)}</p>
      <div class="plan-detail-price">
        <strong>${esc(shopPlanPrice(price))}</strong>
        <span>/ ${months === 1 ? "mes" : `${months} meses`}</span>
        ${savings > 0 ? `<em>Ahorra ${esc(shopPlanPrice(savings))} frente a los planes separados</em>` : ""}
      </div>
      <ul class="plan-features">
        ${group.features.map((feature) => `<li><span class="plan-check">${shopPlanCheck()}</span><span>${esc(feature)}</span></li>`).join("")}
      </ul>
      <div class="plan-detail-alternatives">
        <span>Duración:</span>
        ${alternatives}
      </div>
      <form method="post" action="/api/shop/buy" class="plan-detail-form">
        <input type="hidden" name="productId" value="${esc(product.id)}">
        <button class="primary" type="submit">${esc(ctaLabel)}</button>
      </form>
      <p class="plan-renew">Renovación manual · si compras antes de caducar, el tiempo se suma</p>
    </section>
    <aside class="plan-detail-side">
      <section class="plan-detail-info">
        <h2>Detalles del plan</h2>
        <p class="plan-detail-desc">${esc(product.description || "").replaceAll("\n", "<br>")}</p>
        <div class="plan-detail-meta">
          <div><span>Duración</span><strong>${months === 1 ? "1 mes" : `${months} meses`}</strong></div>
          <div><span>Precio</span><strong>${esc(shopPlanPrice(price))}</strong></div>
          <div><span>Responsable</span><strong>${esc(product.seller || "eric")}</strong></div>
        </div>
        <p class="plan-detail-note">El pago y la entrega se gestionan por chat con el responsable. La suscripción se activa al confirmar el pago y no se renueva automáticamente.</p>
      </section>
    </aside>
  </div>
  <section class="card plan-comments">
    <h2>Comentarios</h2>
    ${comments.length ? comments.map((comment) => `<p><strong>${esc(comment.username)}</strong>: ${esc(comment.text)}</p>`).join("") : '<p class="muted">Sin comentarios todavía.</p>'}
    <form method="post" action="/api/shop/products/${esc(product.id)}/comments">
      <textarea name="text" rows="2" placeholder="Escribe un comentario público"></textarea>
      <button class="small" type="submit">Comentar</button>
    </form>
  </section>
</div>`;
	return shell(`${esc(group.name)} · Suscripción · ProxyHD`, body, { user, topbar: topbar(user), wide: true });
}

export function shopPage({
	user,
	products = [],
	purchases = [],
	notice = "",
	error = "",
	heading = "Tienda",
	subtitle = "Productos y servicios digitales. Sin pagos online: contacta con el responsable.",
	productBase = "/shop/p",
	showManage = true,
} = {}) {
	const cards = products.map((product) => {
		const token = product.token || product.id;
		return `<a class="shop-card" href="${esc(productBase)}/${encodeURIComponent(token)}">
  <div class="shop-card-image">
    ${product.imagePath ? `<img src="/api/shop/products/${esc(product.id)}/image" alt="${esc(product.title)}" loading="lazy">` : `<span class="shop-card-placeholder">${esc((product.title || "?").slice(0, 1).toUpperCase())}</span>`}
  </div>
  <div class="shop-card-body">
    <strong>${esc(product.title)}</strong>
    <span>${esc(Number(product.price || 0) === 0 ? "Gratis" : `${Number(product.price).toFixed(2)} €`)}</span>
  </div>
</a>`;
	}).join("");
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <h1>${esc(heading)}</h1>
  <p class="muted">${esc(subtitle)}</p>
  ${showManage ? '<a class="primary" href="/shop/manage">Subir producto</a>' : ""}
  ${productBase === "/shop/p" ? '<a class="small" href="/shop/peliculas">Películas</a>' : ""}
</div>
${cards ? `<div class="shop-grid">${cards}</div>` : '<p class="muted">No hay productos disponibles.</p>'}`;
	return shell("Tienda · Proxy Web", body, { user, topbar: topbar(user), wide: true });
}

export function shopProductPage({
	user,
	product = {},
	notice = "",
	error = "",
	backHref = "/shop",
	backLabel = "← Volver a la tienda",
	movieSlug = "",
	movieTitle = "",
} = {}) {
	const token = product.token || product.id;
	const comments = Array.isArray(product.comments) ? product.comments : [];
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <p><a class="small" href="${esc(backHref)}">${esc(backLabel)}</a></p>
  ${product.imagePath ? `<img src="/api/shop/products/${esc(product.id)}/image" alt="${esc(product.title)}" style="max-width:100%;max-height:360px;border-radius:16px;object-fit:cover" loading="lazy">` : ""}
  <h1>${esc(product.title)}</h1>
  ${movieTitle ? `<p class="mono">Película: ${esc(movieTitle)}</p>` : ""}
  <p class="muted" style="white-space:pre-line">${esc(product.description || "")}</p>
  <p><strong>Precio:</strong> ${esc(Number(product.price || 0) === 0 ? "Gratis" : `${Number(product.price).toFixed(2)} €`)}</p>
  ${Number(product.subscriptionMonths) > 0 ? `<p><strong>Duración:</strong> ${esc(String(Number(product.subscriptionMonths)))} ${Number(product.subscriptionMonths) === 1 ? "mes" : "meses"}</p>` : ""}
  <p><strong>Tipo:</strong> ${esc(product.type === "file" ? "Archivo" : product.type === "feature" ? "Función activable" : "Servicio personalizado")}</p>
  <p><strong>Responsable:</strong> ${esc(product.seller)}</p>
  ${
		product.movieIndividual && !movieSlug
			? '<p class="warn">Para comprar una película individual, pulsa «Descargar» o «Guardar en servidor» en la ficha de la película y se enlazará automáticamente.</p>'
			: `<form method="post" action="/api/shop/buy">
    <input type="hidden" name="productId" value="${esc(product.id)}">
    ${movieSlug ? `<input type="hidden" name="movieSlug" value="${esc(movieSlug)}">` : ""}
    ${movieTitle ? `<input type="hidden" name="movieTitle" value="${esc(movieTitle)}">` : ""}
    <button class="primary" type="submit">Comprar</button>
  </form>`
	}
</div>
<div class="card">
  <h2>Comentarios</h2>
  ${comments.length ? comments.map((comment) => `<p><strong>${esc(comment.username)}</strong>: ${esc(comment.text)}</p>`).join("") : '<p class="muted">Sin comentarios todavía.</p>'}
  <form method="post" action="/api/shop/products/${esc(product.id)}/comments">
    <textarea name="text" rows="2" placeholder="Escribe un comentario público"></textarea>
    <button class="small" type="submit">Comentar</button>
  </form>
</div>`;
	return shell(`${esc(product.title)} · ${esc(backHref === "/shop/peliculas" ? "Películas" : "Tienda")}`, body, { user, topbar: topbar(user), wide: true });
}

export function shopManagePage({ user, products = [], purchases = [], users = [], notice = "", error = "" } = {}) {
	const isCreator = user?.role === "creator" || (Array.isArray(user?.roles) && user.roles.includes("creator"));
	const rows = products.map((product) => `
<div class="card">
  <h2>${esc(product.title)} ${product.active ? "" : "(inactivo)"}</h2>
  ${product.imagePath ? `<img src="/api/shop/products/${esc(product.id)}/image" alt="${esc(product.title)}" style="max-width:100%;max-height:220px;border-radius:12px;object-fit:cover" loading="lazy">` : ""}
  <p class="muted">${esc(product.description || "")}</p>
  <p><strong>Precio:</strong> ${esc(Number(product.price || 0) === 0 ? "Gratis" : `${Number(product.price).toFixed(2)} €`)} · <strong>Tipo:</strong> ${esc(product.type)} · <strong>Responsable:</strong> ${esc(product.seller)}</p>
  <form method="post" action="/api/shop/manage/products/${esc(product.id)}/toggle" style="display:inline">
    <button class="small" type="submit">${product.active ? "Desactivar" : "Activar"}</button>
  </form>
  <form method="post" action="/api/shop/manage/products/${esc(product.id)}/delete" style="display:inline" onsubmit="return confirm('¿Eliminar este producto?')">
    <button class="small danger" type="submit">Eliminar</button>
  </form>
</div>`).join("");
	const purchaseRows = purchases.map((purchase) => `
<tr>
  <td>${esc(purchase.productTitle)}</td>
  <td>${esc(purchase.buyer)}</td>
  <td>${esc(purchase.seller)}</td>
  <td>${esc(purchase.status)}</td>
  <td>${esc(purchase.createdAt)}</td>
</tr>`).join("");
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <h1>Gestión de tienda</h1>
  <p class="muted">Crea y gestiona tus productos.</p>
</div>

<div class="card">
  <h2>Nuevo producto</h2>
  <form method="post" action="/api/shop/manage/products" enctype="multipart/form-data">
    <label>Título</label>
    <input name="title" required>
    <label>Descripción</label>
    <textarea name="description" rows="3"></textarea>
    <label>Precio</label>
    <input name="price" type="number" step="0.01" min="0" value="0">
    <label>Categoría</label>
    <input name="category" value="general">
    <label>Tipo</label>
    <select name="type">
      <option value="file">Archivo</option>
      <option value="service">Servicio personalizado</option>
      ${isCreator ? '<option value="feature">Función activable</option>' : ""}
    </select>
    ${isCreator ? `<label>Clave(s) de función (separadas por comas si son varias)</label>
    <input name="featureKey" placeholder="no_ads,live_tv" list="shop-feature-keys">
    <datalist id="shop-feature-keys">
      ${[...new Set(products.flatMap((product) => [...(Array.isArray(product.featureKeys) ? product.featureKeys : []), product.featureKey]).map((key) => String(key || "").trim()).filter(Boolean))].map((key) => `<option value="${esc(key)}"></option>`).join("")}
    </datalist>` : ""}
    ${isCreator ? `<label>Meses de suscripción (0 = permanente)</label>
    <input name="subscriptionMonths" type="number" min="0" step="1" value="0">` : ""}
    <label>Responsable de ventas</label>
    <div class="cselect shop-seller-cselect">
      <button type="button" class="cselect-button" aria-haspopup="listbox" aria-expanded="false">
        <span class="cselect-label">Elige un responsable…</span>
        <span class="cselect-chevron"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
      </button>
      <div class="cselect-menu" role="listbox">
        <input type="search" class="shop-seller-search" placeholder="Buscar usuario…" autocomplete="off" aria-label="Buscar responsable de ventas">
        <div class="shop-seller-options">
          ${users.map((entry) => `<button type="button" class="cselect-option shop-seller-option" data-value="${esc(entry.username)}">
            ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
            <span class="shop-seller-name">${esc(entry.username)}</span>
            <span class="badge">${esc(roleLabel(entry.role))}</span>
          </button>`).join("")}
        </div>
      </div>
      <input type="hidden" name="seller" class="shop-seller-value" required>
    </div>
    <label for="shop-file">Archivo del producto (cualquier tipo, también de prueba)</label>
    <input id="shop-file" class="shop-file-input" type="file" name="file">
    <label for="shop-image">Imagen del producto (PNG, JPG, GIF o WebP)</label>
    <input id="shop-image" class="shop-file-input" type="file" name="image" accept="image/png,image/jpeg,image/gif,image/webp">
    <label class="check"><input type="checkbox" name="active" checked> Activo</label>
    <button class="primary" type="submit">Crear producto</button>
  </form>
  <script>
  (() => {
    const form = document.querySelector('form[enctype="multipart/form-data"]');
    if (!form) return;
    const picker = form.querySelector(".shop-seller-cselect");
    if (!picker) return;
    const button = picker.querySelector(".cselect-button");
    const label = picker.querySelector(".cselect-label");
    const search = picker.querySelector(".shop-seller-search");
    const value = picker.querySelector(".shop-seller-value");
    const options = [...picker.querySelectorAll(".shop-seller-option")];
    const setOpen = (open) => {
      picker.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) setTimeout(() => search.focus(), 20);
    };
    button.addEventListener("click", () => setOpen(!picker.classList.contains("is-open")));
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const option of options) {
        const match = !q || option.dataset.value.toLowerCase().includes(q);
        option.hidden = !match;
        option.style.display = match ? "" : "none";
      }
    });
    picker.querySelector(".shop-seller-options").addEventListener("click", (event) => {
      const option = event.target.closest(".shop-seller-option");
      if (!option) return;
      value.value = option.dataset.value;
      label.textContent = option.dataset.value;
      setOpen(false);
    });
    document.addEventListener("click", (event) => {
      if (!picker.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") setOpen(false);
    });
    const typeSelect = form.querySelector('select[name="type"]');
    const fileInput = form.querySelector('input[name="file"]');
    const fileLabel = form.querySelector('label[for="shop-file"]');
    const syncFileField = () => {
      if (!typeSelect || !fileInput) return;
      const isService = typeSelect.value === "service" || typeSelect.value === "feature";
      fileInput.disabled = isService;
      fileInput.required = !isService;
      if (isService) fileInput.value = "";
      if (fileLabel) fileLabel.style.opacity = isService ? "0.5" : "";
    };
    typeSelect?.addEventListener("change", syncFileField);
    syncFileField();
    form.addEventListener("submit", (event) => {
      if (!value.value) {
        event.preventDefault();
        alert("Elige un responsable de ventas.");
      }
    });
  })();
  </script>
</div>

<div class="card">
  <h2>Productos</h2>
  ${rows || '<p class="muted">No hay productos.</p>'}
</div>

<div class="card">
  <h2>Compras</h2>
  <div class="scroll"><table><thead><tr><th>Producto</th><th>Comprador</th><th>Responsable</th><th>Estado</th><th>Fecha</th></tr></thead><tbody>${purchaseRows}</tbody></table></div>
</div>`;
	return shell("Tienda · Administración", body, { user, topbar: topbar(user), wide: true });
}
export function shopAdminPage({ user, products = [], purchases = [], users = [], features = [], trials = [], notice = "", error = "" } = {}) {
	const rows = products.map((product) => `
<div class="card">
  <h2>${esc(product.title)} ${product.active ? "" : "(inactivo)"}</h2>
  ${product.imagePath ? `<img src="/api/shop/products/${esc(product.id)}/image" alt="${esc(product.title)}" style="max-width:100%;max-height:220px;border-radius:12px;object-fit:cover" loading="lazy">` : ""}
  <p class="muted">${esc(product.description || "")}</p>
  <p><strong>Precio:</strong> ${esc(Number(product.price || 0) === 0 ? "Gratis" : `${Number(product.price).toFixed(2)} €`)} · <strong>Tipo:</strong> ${esc(product.type)} · <strong>Responsable:</strong> ${esc(product.seller)}</p>
  <form method="post" action="/api/admin/shop/products/${esc(product.id)}/toggle" style="display:inline">
    <button class="small" type="submit">${product.active ? "Desactivar" : "Activar"}</button>
  </form>
  <form method="post" action="/api/admin/shop/products/${esc(product.id)}/delete" style="display:inline" onsubmit="return confirm('¿Eliminar este producto?')">
    <button class="small danger" type="submit">Eliminar</button>
  </form>
</div>`).join("");
	const purchaseRows = purchases.map((purchase) => `
<tr>
  <td>${esc(purchase.productTitle)}</td>
  <td>${esc(purchase.buyer)}</td>
  <td>${esc(purchase.seller)}</td>
  <td>${esc(purchase.status)}</td>
  <td>${esc(purchase.createdAt)}</td>
</tr>`).join("");
	const body = `
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<div class="card">
  <h1>Administración de tienda</h1>
  <p class="muted">Crea productos, sube archivos y gestiona ventas.</p>
</div>

<div class="card">
  <h2>Nuevo producto</h2>
  <form method="post" action="/api/admin/shop/products" enctype="multipart/form-data">
    <label>Título</label>
    <input name="title" required>
    <label>Descripción</label>
    <textarea name="description" rows="3"></textarea>
    <label>Precio</label>
    <input name="price" type="number" step="0.01" min="0" value="0">
    <label>Categoría</label>
    <input name="category" value="general">
    <label>Tipo</label>
    <select name="type">
      <option value="file">Archivo</option>
      <option value="service">Servicio personalizado</option>
      <option value="feature">Función activable</option>
    </select>
    <label>Clave(s) de función (separadas por comas si son varias)</label>
    <input name="featureKey" placeholder="no_ads,live_tv" list="admin-feature-keys">
    <datalist id="admin-feature-keys">
      ${[...new Set(products.flatMap((product) => [...(Array.isArray(product.featureKeys) ? product.featureKeys : []), product.featureKey]).map((key) => String(key || "").trim()).filter(Boolean))].map((key) => `<option value="${esc(key)}"></option>`).join("")}
    </datalist>
    <label>Meses de suscripción (0 = permanente)</label>
    <input name="subscriptionMonths" type="number" min="0" step="1" value="0">
    <label>Responsable de ventas</label>
    <div class="cselect shop-seller-cselect">
      <button type="button" class="cselect-button" aria-haspopup="listbox" aria-expanded="false">
        <span class="cselect-label">Elige un responsable…</span>
        <span class="cselect-chevron"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
      </button>
      <div class="cselect-menu" role="listbox">
        <input type="search" class="shop-seller-search" placeholder="Buscar usuario…" autocomplete="off" aria-label="Buscar responsable de ventas">
        <div class="shop-seller-options">
          ${users.map((entry) => `<button type="button" class="cselect-option shop-seller-option" data-value="${esc(entry.username)}">
            ${userAvatar(entry.username, entry.icon, "chat-member-avatar", entry.role)}
            <span class="shop-seller-name">${esc(entry.username)}</span>
            <span class="badge">${esc(roleLabel(entry.role))}</span>
          </button>`).join("")}
        </div>
      </div>
      <input type="hidden" name="seller" class="shop-seller-value" required>
    </div>
    <label for="shop-file">Archivo del producto (cualquier tipo, también de prueba)</label>
    <input id="shop-file" class="shop-file-input" type="file" name="file">
    <label for="shop-image">Imagen del producto (PNG, JPG, GIF o WebP)</label>
    <input id="shop-image" class="shop-file-input" type="file" name="image" accept="image/png,image/jpeg,image/gif,image/webp">
    <label class="check"><input type="checkbox" name="active" checked> Activo</label>
    <button class="primary" type="submit">Crear producto</button>
  </form>
  <script>
  (() => {
    const form = document.querySelector('form[enctype="multipart/form-data"]');
    if (!form) return;
    const picker = form.querySelector(".shop-seller-cselect");
    if (!picker) return;
    const button = picker.querySelector(".cselect-button");
    const label = picker.querySelector(".cselect-label");
    const search = picker.querySelector(".shop-seller-search");
    const value = picker.querySelector(".shop-seller-value");
    const options = [...picker.querySelectorAll(".shop-seller-option")];
    const setOpen = (open) => {
      picker.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) setTimeout(() => search.focus(), 20);
    };
    button.addEventListener("click", () => setOpen(!picker.classList.contains("is-open")));
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const option of options) {
        const match = !q || option.dataset.value.toLowerCase().includes(q);
        option.hidden = !match;
        option.style.display = match ? "" : "none";
      }
    });
    picker.querySelector(".shop-seller-options").addEventListener("click", (event) => {
      const option = event.target.closest(".shop-seller-option");
      if (!option) return;
      value.value = option.dataset.value;
      label.textContent = option.dataset.value;
      setOpen(false);
    });
    document.addEventListener("click", (event) => {
      if (!picker.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") setOpen(false);
    });
    const typeSelect = form.querySelector('select[name="type"]');
    const fileInput = form.querySelector('input[name="file"]');
    const fileLabel = form.querySelector('label[for="shop-file"]');
    const syncFileField = () => {
      if (!typeSelect || !fileInput) return;
      const isService = typeSelect.value === "service" || typeSelect.value === "feature";
      fileInput.disabled = isService;
      fileInput.required = !isService;
      if (isService) fileInput.value = "";
      if (fileLabel) fileLabel.style.opacity = isService ? "0.5" : "";
    };
    typeSelect?.addEventListener("change", syncFileField);
    syncFileField();
    form.addEventListener("submit", (event) => {
      if (!value.value) {
        event.preventDefault();
        alert("Elige un responsable de ventas.");
      }
    });
  })();
  </script>
</div>

<div class="card">
  <h2>Productos</h2>
  ${rows || '<p class="muted">No hay productos.</p>'}
</div>

<div class="card">
  <h2>Compras</h2>
  <div class="scroll"><table><thead><tr><th>Producto</th><th>Comprador</th><th>Responsable</th><th>Estado</th><th>Fecha</th></tr></thead><tbody>${purchaseRows}</tbody></table></div>
</div>`;
const featureRows = features.map((entry) => `<tr><td>${esc(entry.username)}</td><td>${esc(entry.grantedAt || "")}</td><td><form method="post" action="/api/admin/features/revoke" style="display:inline"><input type="hidden" name="username" value="${esc(entry.username)}"><input type="hidden" name="key" value="terbium"><button class="small danger" type="submit">Revocar</button></form></td></tr>`).join("");
const trialRows = trials.map((entry) => `<tr><td>${esc(entry.username)}</td><td>${esc(entry.until || "")}</td><td>${new Date(entry.until || 0).getTime() > Date.now() ? "Activa" : "Expirada"}</td></tr>`).join("");
const featuresCard = `<div class="card">
  <h2>Funciones activadas (Terbium)</h2>
  <form method="post" action="/api/admin/features/grant" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px">
    <div><label>Usuario</label><input name="username" required></div>
    <div><label>Clave</label><input name="key" value="terbium" required></div>
    <button class="small primary" type="submit">Otorgar</button>
  </form>
  <div class="scroll"><table><thead><tr><th>Usuario</th><th>Activada</th><th></th></tr></thead><tbody>${featureRows || '<tr><td colspan="3" class="muted">Nadie tiene la función.</td></tr>'}</tbody></table></div>
  <h3 style="margin-top:16px">Pruebas de 48 h</h3>
  <div class="scroll"><table><thead><tr><th>Usuario</th><th>Expira</th><th>Estado</th></tr></thead><tbody>${trialRows || '<tr><td colspan="3" class="muted">Nadie ha usado la prueba.</td></tr>'}</tbody></table></div>
</div>`;
body = featuresCard + body;
	return shell("Tienda · Administración", body, { user, topbar: topbar(user), wide: true });
}

export function permissionsAdminPage({ user, capabilities = [], notice = "", error = "" } = {}) {
	const roles = PERMISSION_ROLES.filter((role) => role !== "creator");
	const groups = CAPABILITY_GROUPS.map((group) => {
		const rows = capabilities
			.filter((cap) => cap.group === group)
			.map((cap) => {
				const cells = roles
					.map((role) => {
						const checked = cap.roles.includes(role) ? " checked" : "";
						return `<td><label class="perm-check"><input type="checkbox" name="perm|${esc(cap.key)}|${esc(role)}" value="1"${checked}><span>${checked ? "Sí" : "No"}</span></label></td>`;
					})
					.join("");
				return `<tr>
<td><input type="hidden" name="cap|${esc(cap.key)}" value="1"><strong>${esc(cap.label)}</strong> <code class="perm-key">${esc(cap.key)}</code><br><span class="muted">${esc(cap.description || "")}</span></td>
<td><span class="badge" title="El creador siempre tiene todos los permisos">${esc(PERMISSION_ROLE_LABELS.creator)}</span></td>
${cells}
</tr>`;
			})
			.join("");
		if (!rows) return "";
		return `<div class="card">
  <h2>${esc(group)}</h2>
  <div class="scroll"><table class="perm-table">
    <thead><tr><th>Acción</th>${PERMISSION_ROLES.map((role) => `<th>${esc(PERMISSION_ROLE_LABELS[role] || role)}</th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
</div>`;
	}).join("");
	const body = `
<div class="page-head">
  <div>
    <h1>Permisos por rol</h1>
    <p class="muted">Lo que puede hacer cada rol ahora mismo. Los cambios se aplican al instante y las funciones nuevas aparecen aquí automáticamente.</p>
  </div>
</div>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ""}
${error ? `<p class="msg error">${esc(error)}</p>` : ""}
<form method="post" action="/api/admin/permissions">
  <div class="card">
    <p class="hint">El <strong>creador</strong> siempre tiene todos los permisos y no se puede quitar. Marca o desmarca los permisos del resto de roles y pulsa guardar.</p>
    <label for="perm-search" class="muted">Buscar permiso</label>
    <input id="perm-search" type="search" placeholder="Buscar por acción, descripción o grupo…" autocomplete="off" style="width:100%;max-width:520px">
    <div style="margin-top:10px"><button class="primary" type="submit">Guardar cambios</button></div>
  </div>
  ${groups}
  <div class="card"><button class="primary" type="submit">Guardar cambios</button></div>
</form>
<form method="post" action="/api/admin/permissions/reset" onsubmit="return confirm('¿Restaurar todos los permisos por defecto?')">
  <div class="card"><button class="small danger" type="submit">Restaurar permisos por defecto</button></div>
</form>
<script>
(() => {
  const input = document.getElementById("perm-search");
  if (!input) return;
  const cards = [...document.querySelectorAll(".perm-table")].map((table) => ({
    table,
    card: table.closest(".card"),
    rows: [...table.querySelectorAll("tbody tr")],
  }));
  const apply = () => {
    const q = input.value.trim().toLowerCase();
    for (const group of cards) {
      let visible = 0;
      for (const row of group.rows) {
        const match = !q || row.textContent.toLowerCase().includes(q);
        row.hidden = !match;
        if (match) visible += 1;
      }
      if (group.card) group.card.hidden = visible === 0;
    }
  };
  input.addEventListener("input", apply);
})();
</script>`;
	return shell("Permisos · Administración", body, { user, topbar: topbar(user), wide: true });
}
