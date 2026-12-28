import { hasCapability } from "./permissions.js";

export const ROLE_LEVELS = Object.freeze({
	user: 1,
	designer: 2,
	pentester: 2,
	qa: 2,
	moderator: 3,
	admin: 4,
	creator: 5,
});

export const ROLE_LABELS = Object.freeze({
	user: "usuario",
	designer: "diseñador gráfico",
	pentester: "pentester",
	qa: "QA / bugs",
	moderator: "moderador",
	admin: "administrador",
	creator: "creador",
});

export const SPECIALIST_ROLES = Object.freeze(["designer", "pentester", "qa"]);

export function roleLevel(role) {
	return ROLE_LEVELS[String(role || "")] || 0;
}

export function isKnownRole(role) {
	return Object.prototype.hasOwnProperty.call(ROLE_LEVELS, String(role || ""));
}

function rolesOf(input) {
	if (Array.isArray(input)) return input.map(String).filter(Boolean);
	if (input && typeof input === "object") {
		if (Array.isArray(input.roles)) return input.roles.map(String).filter(Boolean);
		if (input.role) return [String(input.role)];
	}
	return input ? [String(input)] : [];
}

const STAFF_ROLES = new Set(["moderator", "admin", "creator"]);

export function normalizeRoleList(input) {
	const roles = rolesOf(input).filter(isKnownRole);
	const unique = [...new Set(roles)];
	if (!unique.length) return ["user"];
	// Moderador, administrador y creador no son usuarios normales: su rol
	// sustituye al de usuario en lugar de sumarse a él.
	if (unique.some((role) => STAFF_ROLES.has(role))) {
		return unique.filter((role) => role !== "user");
	}
	return unique.includes("user") ? unique : ["user", ...unique];
}

export function highestRole(input) {
	const roles = normalizeRoleList(input);
	return roles.sort((a, b) => roleLevel(b) - roleLevel(a))[0] || "user";
}

export function hasRole(input, role) {
	return rolesOf(input).some((value) => value === String(role));
}

export function hasAnyRole(input, roles) {
	const wanted = new Set((roles || []).map(String));
	return rolesOf(input).some((value) => wanted.has(value));
}

export function isAdminRole(input) {
	return hasAnyRole(input, ["admin", "creator"]);
}

export function isStaffRole(input) {
	return hasAnyRole(input, ["admin", "creator", "moderator"]);
}

export function isSpecialistRole(input) {
	return hasAnyRole(input, SPECIALIST_ROLES);
}

export function isReportsRole(input) {
	return hasCapability(input, "reports.access");
}

export function canCreateInvites(input) {
	return hasCapability(input, "invites.create");
}

export function canCreateDirectInvites(input) {
	return hasCapability(input, "invites.direct");
}

export function canRequestInvites(input) {
	return hasCapability(input, "invites.request");
}

export function canApproveInviteRequests(input) {
	return hasCapability(input, "invites.approve");
}

const ADMIN_ACTION_CAPABILITIES = [
	"admin.users.create",
	"admin.users.import",
	"admin.users.delete",
	"admin.users.role",
	"admin.users.password",
	"admin.users.mfa_reset",
	"admin.users.block",
	"admin.users.logout",
	"admin.users.group",
	"admin.users.notes",
	"admin.users.block_message",
	"admin.users.sites",
	"admin.users.schedule",
	"admin.users.must_change",
	"admin.users.export",
	"admin.sessions.revoke",
	"admin.tokens.revoke",
	"admin.security.ban",
];

function hasAdminAction(actorRole) {
	return ADMIN_ACTION_CAPABILITIES.some((key) => hasCapability(actorRole, key));
}

export function canAssignRole(actorRole, role) {
	const target = String(role || "");
	if (target === "creator") return false;
	if (!isKnownRole(target)) return false;
	if (!hasCapability(actorRole, "admin.users.role")) return false;
	const actor = highestRole(actorRole);
	if (actor === "creator") return true;
	return roleLevel(target) < roleLevel(actor);
}

export function canManageRole(actorRole, targetRole) {
	const target = String(targetRole || "");
	if (target === "creator") return false;
	const actor = highestRole(actorRole);
	if (actor === "creator") return true;
	if (!isKnownRole(target)) return false;
	if (hasCapability(actorRole, "admin.users.manage")) {
		return roleLevel(target) < roleLevel(actor);
	}
	if (hasCapability(actorRole, "admin.users.restrict")) return target === "user";
	if (!hasAdminAction(actorRole)) return false;
	return roleLevel(target) < roleLevel(actor);
}

export function canViewRole(actorRole, targetRole) {
	const actor = highestRole(actorRole);
	if (actor === "creator") return true;
	return roleLevel(actor) > roleLevel(targetRole);
}
