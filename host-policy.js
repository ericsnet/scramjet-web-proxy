import net from "node:net";
import { getSettings } from "./settings.js";
import { isAdHost } from "./adblock.js";
import { categoryBlocked } from "./categories.js";
import { getGroup } from "./groups.js";
import { isWithinSchedule } from "./auth.js";
import { isAdminRole } from "./roles.js";
import { count as metric } from "./metrics.js";

export function matchSite(host, list) {
	const clean = String(host || "").toLowerCase().replace(/\.$/, "");
	for (const item of list || []) {
		const value = String(item || "").toLowerCase().replace(/\.$/, "");
		if (!value) continue;
		if (clean === value || clean.endsWith(`.${value}`)) return value;
	}
	return null;
}

function groupForUser(user) {
	return user?.group ? getGroup(user.group) : null;
}

export function groupRulesForUser(user) {
	return user?.groupRules === false ? null : groupForUser(user);
}

export function isUserScheduleOpen(user, timezone) {
	const group = groupRulesForUser(user);
	const groupSchedule = group?.rules?.schedule || null;
	return (
		isWithinSchedule(user, timezone) &&
		isWithinSchedule({ schedule: groupSchedule }, timezone)
	);
}

export function checkHostPolicy(user, hostname) {
	const settings = getSettings();
	const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
	if (!host) return { blocked: false };

	if (settings.blockAds && isAdHost(host)) {
		metric("ads_blocked_total");
		return {
			blocked: true,
			reason: "adblock",
			message: "Anuncio o rastreador bloqueado para acelerar la navegación.",
		};
	}

	if (!user || isAdminRole(user.role)) return { blocked: false };
	const group = groupRulesForUser(user);
	const rules = group?.rules || {};

	if (matchSite(host, user.unblockOverrides)) return { blocked: false };

	if (net.isIP(host) && settings.accessMode !== "allowlist") {
		return {
			blocked: true,
			reason: "direct-ip",
			message: "No se permite navegar directamente por dirección IP.",
		};
	}

	if (settings.accessMode === "allowlist") {
		const allowed = settings.allowedSites || [];
		if (!allowed.length || !matchSite(host, allowed)) {
			return {
				blocked: true,
				reason: "allowlist",
				message: settings.allowlistMessage || "Este sitio no está permitido.",
			};
		}
	}

	if (rules.accessMode === "allowlist") {
		const allowed = rules.allowedSites || [];
		if (!allowed.length || !matchSite(host, allowed)) {
			return {
				blocked: true,
				reason: "group-allowlist",
				message:
					rules.allowlistMessage ||
					"Este sitio no está permitido para tu grupo.",
			};
		}
	}

	const groupMatch = matchSite(host, rules.blockedSites);
	if (groupMatch) {
		return {
			blocked: true,
			reason: "group",
			message:
				(rules.siteMessages || {})[groupMatch] ||
				settings.defaultBlockMessage ||
				"Este sitio está bloqueado para tu grupo.",
		};
	}

	const userMatch = matchSite(host, user.blockedSites);
	if (userMatch) {
		return {
			blocked: true,
			reason: "user",
			message:
				(user.siteMessages || {})[userMatch] ||
				settings.defaultBlockMessage ||
				"Este sitio está bloqueado.",
		};
	}

	if (settings.accessMode === "allowlist") return { blocked: false };

	const globalMatch = matchSite(host, settings.blockedSites);
	if (globalMatch) {
		return {
			blocked: true,
			reason: "blocked",
			message:
				(settings.siteMessages || {})[globalMatch] ||
				settings.defaultBlockMessage ||
				"Este sitio está bloqueado.",
		};
	}

	const category = categoryBlocked(host, settings.categories || []);
	if (category) {
		return {
			blocked: true,
			reason: "category",
			category,
			message:
				(settings.categoryMessages || {})[category] ||
				settings.defaultBlockMessage ||
				"Este sitio está bloqueado.",
		};
	}

	return { blocked: false };
}

export function checkUrlPolicy(user, value) {
	const settings = getSettings();
	if (!user || isAdminRole(user.role)) return { blocked: false };
	if (settings.quarantineMode) {
		return {
			blocked: true,
			reason: "quarantine",
			message: settings.quarantineMessage || "El proxy está en cuarentena.",
		};
	}
	if (!isUserScheduleOpen(user, settings.timezone)) {
		return {
			blocked: true,
			reason: "schedule",
			message: "El acceso está fuera del horario permitido para tu cuenta.",
		};
	}
	let host;
	try {
		host = new URL(value).hostname;
	} catch {
		return { blocked: false };
	}
	return checkHostPolicy(user, host);
}
