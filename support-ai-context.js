import { getUser, sessionsForUser } from "./auth.js";
import { getActivity } from "./activity.js";
import { listAudit } from "./audit.js";
import { getGroup } from "./groups.js";
import { listReports } from "./reports.js";
import { listSecurityAlerts } from "./security.js";
import { userSummary as localifySummary } from "./localify.js";

function text(value, max = 300) {
	return String(value ?? "").trim().slice(0, max);
}

function date(value) {
	const raw = String(value || "").trim();
	return raw ? raw : "";
}

function auditMatches(event, username) {
	const wanted = String(username || "").toLowerCase();
	if (!wanted) return false;
	return (
		String(event.actor || "").toLowerCase() === wanted ||
		String(event.target || "").toLowerCase() === wanted
	);
}

/* Contexto reducido para la ruta de IA: solo datos estructurales y de
 * diagnóstico. Sin notas de staff, URLs/búsquedas, IPs ni rutas de alertas;
 * el contexto completo se reserva para la vista de administración. */
export function buildDiagnosticUserContext(username, { tickets = [], support = {} } = {}) {
	const full = buildUserContext(username, { tickets, support });
	if (!full) return null;
	const hostOf = (value) => {
		try {
			return new URL(String(value || "")).hostname.slice(0, 120);
		} catch {
			return "";
		}
	};
	return {
		user: {
			username: full.user.username,
			role: full.user.role,
			roles: full.user.roles,
			group: full.user.group,
			createdAt: full.user.createdAt,
			lastSeenAt: full.user.lastSeenAt,
			online: full.user.online,
			blocked: full.user.blocked,
			mustChangePassword: full.user.mustChangePassword,
		},
		activity: (full.activity || []).slice(0, 10).map((entry) => ({
			at: entry.at,
			host: hostOf(entry.url),
		})),
		audit: (full.audit || []).slice(0, 10).map((event) => ({
			at: event.at,
			action: event.action,
			target: event.target,
		})),
		sessions: (full.sessions || []).slice(0, 5).map((session) => ({
			createdAt: session.createdAt,
			lastSeenAt: session.lastSeenAt,
		})),
		tickets: full.tickets,
		reports: (full.reports || []).map((report) => ({
			title: report.title,
			type: report.type,
			severity: report.severity,
			status: report.status,
			area: report.area,
			createdAt: report.createdAt,
		})),
		securityAlerts: (full.securityAlerts || []).slice(0, 3).map((alert) => ({
			kind: alert.kind,
			reasons: alert.reasons,
			lastSeen: alert.lastSeen,
			statusCode: alert.statusCode,
			count: alert.count,
		})),
		localify: full.localify,
		support: {
			path: full.support.path,
			detail: text(support.detail, 300),
			aiCount: Array.isArray(support.ai) ? support.ai.length : 0,
		},
	};
}

export function buildUserContext(username, { tickets = [], support = {} } = {}) {
	const user = getUser(username);
	if (!user) return null;
	const group = user.group ? getGroup(user.group) : null;
	const lastSeen = new Date(user.lastSeenAt || 0).getTime();
	const online = Number.isFinite(lastSeen) && Date.now() - lastSeen < 5 * 60 * 1000;
	const activity = getActivity({ username: user.username, limit: 20 }).map((entry) => ({
		at: date(entry.at),
		url: text(entry.url, 500),
		query: text(entry.query, 200),
	}));
	const audit = listAudit({ limit: 600 })
		.filter((event) => auditMatches(event, user.username))
		.slice(0, 20)
		.map((event) => ({
			at: date(event.at),
			actor: text(event.actor, 64),
			action: text(event.action, 64),
			target: text(event.target, 64),
			detail: text(event.detail, 300),
			ip: text(event.ip, 64),
			userAgent: text(event.userAgent, 200),
		}));
	const rawSessions = sessionsForUser(user.username);
	const sessionIps = new Set(
		rawSessions.map((session) => String(session.ip || "").trim()).filter(Boolean),
	);
	const sessions = rawSessions.slice(0, 10).map((session) => ({
		createdAt: date(session.createdAt),
		lastSeenAt: date(session.lastSeenAt),
		lastActiveAt: date(session.lastActiveAt || session.lastSeenAt),
		ip: text(session.ip, 64),
		userAgent: text(session.userAgent, 200),
	}));
	const reports = listReports({ username: user.username, limit: 5 }).map((report) => ({
		title: text(report.title, 140),
		type: text(report.type, 32),
		severity: text(report.severity, 32),
		status: text(report.status, 32),
		area: text(report.area, 120),
		description: text(report.description, 400),
		createdAt: date(report.createdAt),
	}));
	const securityAlerts = listSecurityAlerts({ includeDismissed: false, limit: 200 })
		.filter((alert) => {
			if (String(alert.username || "").toLowerCase() === user.username.toLowerCase()) {
				return true;
			}
			const ips = [alert.ip, ...(alert.ips || [])].filter(Boolean);
			return ips.some((ip) => sessionIps.has(String(ip)));
		})
		.slice(0, 5)
		.map((alert) => ({
			kind: text(alert.kind, 64),
			reasons: Array.isArray(alert.reasons) ? alert.reasons.slice(0, 10).map((r) => text(r, 120)) : [],
			lastSeen: date(alert.lastSeen),
			lastPath: text(alert.lastPath, 300),
			statusCode: Number(alert.statusCode) || 0,
			ip: text(alert.ip, 64),
			userAgent: text(alert.userAgent, 200),
			count: Number(alert.count) || 0,
		}));
	let localify = null;
	try {
		localify = localifySummary(user);
	} catch {}
	return {
		user: {
			username: user.username,
			role: user.role,
			roles: Array.isArray(user.roles) ? user.roles : [user.role],
			group: group ? group.name : "",
			groupId: user.group || "",
			createdAt: date(user.createdAt),
			lastSeenAt: date(user.lastSeenAt),
			online,
			blocked: !!user.effectivelyBlocked,
			blockedUntil: date(user.blockedUntil),
			mustChangePassword: !!user.mustChangePassword,
			notes: text(user.notes, 1000),
		},
		activity,
		audit,
		sessions,
		tickets: (Array.isArray(tickets) ? tickets : []).slice(0, 10).map((ticket) => ({
			id: text(ticket.id, 64),
			status: text(ticket.status, 32),
			area: text(ticket.area, 32),
			summary: text(ticket.summary, 600),
			createdAt: date(ticket.createdAt),
			updatedAt: date(ticket.updatedAt),
		})),
		reports,
		securityAlerts,
		localify,
		support: {
			path: (Array.isArray(support.path) ? support.path : [])
				.map((item) => text(item, 80))
				.filter(Boolean)
				.slice(0, 20),
			detail: text(support.detail, 1000),
			ai: (Array.isArray(support.ai) ? support.ai : []).slice(-12).map((message) => ({
				role: message?.role === "assistant" ? "assistant" : "user",
				content: text(message?.content, 800),
			})),
		},
	};
}
