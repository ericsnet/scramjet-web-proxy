import { sharedDataReady, sharedDataReadOnly, strictReadOnly } from "./data-guard.js";
import {
	applySnapshotDelta,
	ensureSharedSnapshot,
	hasWorldFiles,
	normalizeSnapshot,
	readSnapshotMeta,
	snapshotMetaFile,
	snapshotRecordDelta,
	snapshotUpdatedAt,
	snapshotVersion,
	legacySnapshotFile,
	sharedSnapshotFile,
} from "./eaglercraft-worlds.js";
import { formErrorMiddleware } from "./form-error-middleware.js";
import { handleSandboxRequest, isSandboxOnboarded } from "./sandbox.js";
import { sendMaintenancePage } from "./maintenance.js";

import http from "node:http";
import https from "node:https";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import { server as wisp, logging as wispLogging, packet as wispPacket } from "@mercuryworkshop/wisp-js/server";

import {
	clearSessionCookie,
	sessionCookie,
	createSession,
	destroySession,
	destroySessionsOf,
	destroyOtherSessions,
	getSession,
	activeTestSession,
	verifyLogin,
	verifyUserPassword,
	recordFailedLogin,
	clearFailedLogins,
	validateUsername,
	validatePassword,
	listUsers,
	getUser,
	createUser,
	deleteUser,
	setPassword,
	setRole,
	setRoles,
	setBlocked,
	setBlockUntil,
	setBlockMessage,
	setUserGroup,
	setUserGroupRules,
	markGroupOnboarded,
	clearGroupAssignments,
	reloadUsersFromDisk,
	setNotes,
	setMustChangePassword,
	clearMfa,
	setUserBlockedSites,
	setUserSchedule,
	isWithinSchedule,
	setUserLanguage,
	setUserTheme,
	setUserUsageOptOut,
	setUserNotify,
	setUserShortcuts,
	isSecureRequest,
	addUnblockOverride,
	recordLoginSuccess,
	listUserChatMeta,
	listSessions,
	sessionsForUser,
	sessionCount,
	revokeSessionById,
	revokeUserSessions,
	isIpRateLimited,
	isAccountIpRateLimited,
	isRateLimited,
	clearIpFailures,
	clearAccountIpFailures,
	recordIpFailure,
	recordAccountIpFailure,
	isMfaRateLimited,
	recordMfaFailure,
	clearMfaFailures,
	clampSessionsToHours,
	flushSessions,
	flushUsers,
	flushAttempts,
} from "./auth.js";
import {
	createAccessToken,
	lookupAccessToken,
	touchAccessToken,
	revokeAccessToken,
	listAccessTokens,
	sessionHasAccessToken,
	flushAccessTokens,
} from "./access-tokens.js";
import {
	loginPage,
	mfaPage,
	mfaSetupPage,
	mfaRecoveryPage,
	invitePage,
	invitesPage,
	accountPage,
	profilePage,
	errorPage,
	adminPage,
	overviewPage,
	activityPage,
	sessionsPage,
	tokensPage,
	securityPage,
	securityAlertPage,
	userReviewPage,
	trafficPage,
	monitorPage,
	shopPage,
	shopPlansPage,
	shopPlanPage,
	shopProductPage,
	shopAdminPage,
	shopManagePage,
	appealsAdminPage,
	minecraftPage,
	settingsPage,
	auditPage,
	systemPage,
	systemFilesPage,
	adminLogsPage,
	reportsPage,
	adminReportDetailPage,
	vaultPage,
	adminReportsPage,
	groupOnboardingPage,
	groupPanelPage,
	specialistWorkspacePage,
	templatesPage,
	schedulesPage,
	maintenancePage,
	blockedPage,
	quarantinePage,
	requestsPage,
	permissionsAdminPage,
	statsPage,
	usagePage,
	agendaPage,
	agendaAdminPage,
	agendaHistoryPage,
	agendaEntryPage,
	gamesPage,
	gamePage,
	gamesCreditsPage,
	localifyPage,
	publicMusicPage,
	announcementsPage,
	concursoPage,
	bookmarksPage,
	historyPage,
	chatPage,
} from "./pages.js";
import {
	recordActivity,
	getActivity,
	countActivity,
	activityUsersForSearch,
	activityCounts,
	clearActivity,
	clearActivityExcept,
	getActivityById,
	deleteActivity,
	deleteActivityRange,
	trimActivity,
	exportActivity,
	flushActivity,
} from "./activity.js";
import {
	addAudit,
	listAudit,
	clearAudit,
	auditToCsv,
	auditActions,
	verifyAudit,
	auditCount,
	exportAudit,
	clearQuarantineAttempts,
	flushAudit,
} from "./audit.js";
import { getSettings, saveSettings, resetSettings } from "./settings.js";
import { askSupportAi, buildSupportAiPrompt, supportAiStatus } from "./support-ai.js";
import { buildUserContext } from "./support-ai-context.js";
import {
	createTrack as createLocalifyTrack,
	listTracks as listLocalifyTracks,
	getTrack as getLocalifyTrack,
	getPublicTrack as getPublicLocalifyTrack,
	publicTrack as publicLocalifyTrack,
	trackLyrics as localifyTrackLyrics,
	updateTrack as updateLocalifyTrack,
	updateTrackMetadata as updateLocalifyMetadata,
	deleteTrack as deleteLocalifyTrack,
	deleteTracksByOwner as deleteLocalifyTracksByOwner,
	stripSharesForUser as stripLocalifySharesForUser,
	retryTrack as retryLocalifyTrack,
	quota as localifyQuota,
	shareOptions as localifyShareOptions,
	LOCALIFY_MAX_FILE,
	INCOMING_DIR as LOCALIFY_INCOMING_DIR,
	AUDIO_DIR as LOCALIFY_AUDIO_DIR,
	COVERS_DIR as LOCALIFY_COVERS_DIR,
} from "./localify.js";
import {
	allScores,
	bestScore,
	getGame,
	isCreatorAccount,
	listGameBests,
	listGames,
	listGamesForUser,
	canAccessGame,
	submitGameScore,
} from "./games.js";
import { getGameSave, putGameSave, deleteGameSave } from "./game-saves.js";
import { terbiumHttpProxy, terbiumAccess, terbiumUpgrade } from "./terbium.js";
import { proxyhdHttpProxy } from "./proxyhd.js";
import {
	PROXYHUB_BUILD_DIR,
	proxyhubJson,
	proxyhubCdn,
	proxyhubDownload,
} from "./proxyhub.js";
import {
	getConcursoState,
	getConcursoPublicState,
	getConcursoLive,
	concursoIsPublic,
	concursoJoin,
	concursoLeave,
	concursoOpen,
	concursoCloseAndDraw,
	concursoStartNow,
	concursoFinishNow,
	concursoScheduleStart,
	concursoCancelStart,
	concursoRedraw,
	concursoUpdateSettings,
	concursoSetParticipantKit,
	concursoKitRequestState,
	concursoKitRequestPlayerAction,
	concursoKitRequestStaffAction,
	concursoSetAnnouncement,
	concursoSetHandicap,
	concursoReportRound,
	concursoReopenRound,
	concursoForfeit,
	concursoReschedule,
	concursoReflow,
	concursoCallMatch,
	concursoAddComment,
	concursoTick,
	concursoSetVarReview,
	concursoCreatePrize,
	concursoPrizeMessage,
	concursoDecidePrize,
	concursoAccessKind,
	concursoCreateDemo,
	concursoExitDemo,
	flushConcurso,
	MODIFIERS,
} from "./concurso.js";
import { availableShortcuts, resolveShortcuts } from "./shortcuts.js";
import {
	joinRoom as joinBeachRoom,
	updateRoomPlayer as updateBeachRoomPlayer,
	leaveRoom as leaveBeachRoom,
	roomSnapshot as beachRoomSnapshot,
	listRooms as listBeachRooms,
	startRace as startBeachRace,
	stopRace as stopBeachRace,
} from "./beachroad-multiplayer.js";
import { checkHostPolicy, checkUrlPolicy, groupRulesForUser, isUserScheduleOpen, matchSite } from "./host-policy.js";
import { createWispToken } from "./wisp-token.js";
import {
	agendaEntryBySlug,
	agendaMonthBounds,
	agendaSubjects,
	listAgendaSubjects,
	addAgendaSubject,
	renameAgendaSubject,
	deleteAgendaSubject,
	agendaTypes,
	agendaUpcoming,
	createAgendaEntry,
	deleteAgendaEntry,
	flushAgenda,
	getAgendaEntry,
	importAgendaCsv,
	listAgenda,
	listAgendaAdmin,
	listAgendaDeleted,
	listConcursoAgenda,
	reportAgendaEntry,
	restoreAgendaEntry,
	setAgendaDone,
	updateAgendaEntry,
	verifyAgendaEntry,
} from "./agenda.js";
import {
	flushAnnouncements,
	listAnnouncements,
	getAnnouncement,
	unseenAnnouncements,
	markAnnouncementsSeen,
	createAnnouncement,
	updateAnnouncement,
	deleteAnnouncement,
	toggleAnnouncement,
	setAnnouncementVisibility,
	announcementState,
} from "./announcements.js";
import {
	claimDevice,
	flushPush,
	listSubscriptions,
	pushPublicKey,
	sendToUser,
	subscribe as subscribePush,
	unsubscribe as unsubscribePush,
	unsubscribeAll as unsubscribeAllPush,
	unsubscribeDevice as unsubscribeDevicePush,
} from "./push.js";
import {
	affinityFor,
	clearUsage,
	flushUsage,
	recordUsage,
	usageEnabled,
	usageEnabledFor,
	usageSnapshot,
	userUsageEvents,
} from "./usage.js";
import { listTemplates, addTemplate, deleteTemplate } from "./templates.js";
import { listSchedules, addSchedule, deleteSchedule, activeJob } from "./schedules.js";
import { rconBroadcast, rconTitle, rconPrivate, rconCommand } from "./rcon.js";
import {
	getVault,
	initVault,
	saveEntry as saveVaultEntry,
	deleteEntry as deleteVaultEntry,
	resetVault,
	deleteVault,
} from "./vault.js";
import {
	listReports,
	createReport,
	getReport,
	updateReport,
	deleteReport,
	countOpenReports,
} from "./reports.js";
import {
	mfaStatus,
	enrollmentInfo,
	startEnrollment,
	confirmEnrollment,
	disableMfa,
	verifySecondFactor,
	regenerateRecoveryCodes,
	isMfaEnabled,
} from "./mfa.js";
import {
	listBookmarks,
	addBookmark,
	updateBookmark,
	deleteBookmark,
	deleteUserBookmarks,
	exportBookmarks,
} from "./bookmarks.js";
import {
	listGroups,
	getGroup,
	createGroup,
	updateGroupRules,
	deleteGroup,
} from "./groups.js";
import {
	createInvite,
	createInviteRequest,
	findInviteByToken,
	fulfillInviteRequest,
	getInviteRequest,
	inviteStatus,
	listInviteRequests,
	listInvites,
	consumeInvite,
	revokeInvite,
	resolveInviteRequest,
	countPendingInviteRequests,
	flushInvites,
} from "./invites.js";
import {
	createBackup,
	listBackups,
	backupPath,
	restoreBackup,
	pruneBackups,
	backupCount,
} from "./backup.js";
import { count as metric, metricsSnapshot } from "./metrics.js";
import { avatarFile, deleteAvatar, saveAvatar, avatarType } from "./avatars.js";
import { normalizeIp } from "./ip.js";
import { isAdHost, adblockStats, updateBlocklist } from "./adblock.js";
import { activatePanic, panicUntil, flushPanic, CLASSROOM_URL } from "./panic.js";
import { handleHtcpcp } from "./htcpcp.js";
import {
	areFriends,
	acceptFriendRequest,
	cancelFriendRequest,
	getFriendState,
	rejectFriendRequest,
	removeFriend,
	sendFriendRequest,
	flushFriends,
} from "./friends.js";
import { isPrivateDestination } from "./net-guard.js";
import {
	listAppeals,
	getAppeal,
	listAppealsForUser,
	createAppeal,
	addReply as addAppealReply,
	setAppealStatus,
} from "./appeals.js";
import {
	listProducts,
	getProduct,
	getProductByToken,
	productToken,
	createProduct,
	updateProduct,
	deleteProduct,
	addComment,
	createPurchase,
	findMovieIndividualProduct,
	cancelPurchase,
	getPurchase,
	setPurchaseChannel,
	listPurchases,
	markPaid,
	deliverPurchase,
	getDownload,
	markDownloadUsed,
	formatPrice,
	productImagePath,
} from "./shop.js";
import {
	hasFeature,
	featureExpiresAt,
	grantFeature,
	revokeFeature,
	requestTrial,
	trialUntil,
	hasUsedTrial,
	listFeatureUsers,
	listTrialUsers,
} from "./features.js";
import {
	hasCapability,
	capabilityForRequest,
	listPermissions,
	setCapabilityRoles,
	resetCapability,
	PERMISSION_ROLES,
	PERMISSION_ROLE_LABELS,
	isOverridden,
} from "./permissions.js";
import { recordHttp, trafficSnapshot, wispOpen, wispClose, wispBytes } from "./traffic.js";
import {
	isAdminRole,
	isStaffRole,
	isSpecialistRole,
	isReportsRole,
	hasAnyRole,
	normalizeRoleList,
	highestRole,
	roleLevel,
	canManageRole,
	canAssignRole,
	canCreateInvites,
	canCreateDirectInvites,
	canRequestInvites,
	canApproveInviteRequests,
	SPECIALIST_ROLES,
} from "./roles.js";
import {
	securityMiddleware,
	securitySummary,
	listSecurityAlerts,
	listBans,
	banTarget,
	unbanTarget,
	isUserBanned,
	isBanned,
	isDeviceBannedFor,
	dismissAlert,
	loginSeenBefore,
	recordSuccessfulLogin,
	flushSecurity,
} from "./security.js";
import {
	evaluateSecurityAlerts,
	securityJevStatus,
} from "./security-jev.js";
import {
	getUserReviewDay,
	getUserReviewStatus,
	getUserReviewSummary,
	runUserReview,
} from "./user-review.js";
import {
	refreshCategories,
	categoryBlocked,
	categoryStats,
	initCategories,
} from "./categories.js";
import {
	createRequest,
	listRequests,
	countPendingRequests,
	resolveRequest,
	exportRequests,
} from "./requests.js";
import {
	postChatMessage,
	postChatPoll,
	votePoll,
	toggleReaction,
	listChat,
	listChatChannels,
	listChatPinned,
	searchChat,
	editChatMessage,
	pinChatMessage,
	createGroupChannel,
	syncClassChannels,
	getOrCreateDmChannel,
	createPurchaseDmChannel,
	deleteDmChannel,
	saveChatUpload,
	getChatAttachment,
	getChatAttachmentMessage,
	isChannelMember,
	getChatMessage,
	getChatUnread,
	listChatNotifications,
	markChatRead,
	deleteChatMessage,
	deleteChatMessagesByUser,
	getChatSeen,
	getChannelReadSeqs,
	getChatAlias,
	setChatAlias,
	getChatChannel,
	startSupportChat,
	handleSupportMessage,
	staffReplyToSupport,
	claimSupportTicket,
	closeSupportTicket,
	clearSupportChat,
	getSupportTicket,
	listSupportTickets,
	markSupportOpened,
	clearChat,
	flushChat,
	touchChat,
} from "./chat.js";
import {
	enrichMessageSong,
	findSongLink,
	resolveSongLink,
	enrichSongMetadata,
	readSongFromBuffer,
} from "./songs.js";
import {
	lookupLyrics,
	getCachedLyrics,
	flushLyrics,
} from "./lyrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INTERNAL_API_SECRET_FILE = path.join(__dirname, "data", "internal-api-secret");

function ensureInternalApiSecret() {
	try {
		const existing = fs.readFileSync(INTERNAL_API_SECRET_FILE, "utf8").trim();
		if (existing.length >= 32) return existing;
	} catch {}
	try {
		fs.mkdirSync(path.dirname(INTERNAL_API_SECRET_FILE), { recursive: true, mode: 0o700 });
		const generated = crypto.randomBytes(32).toString("hex");
		try {
			fs.writeFileSync(INTERNAL_API_SECRET_FILE, `${generated}\n`, { mode: 0o600, flag: "wx" });
			return generated;
		} catch (error) {
			if (error?.code !== "EEXIST") throw error;
			return fs.readFileSync(INTERNAL_API_SECRET_FILE, "utf8").trim();
		}
	} catch (error) {
		console.error("[internal] no se pudo preparar el secreto interno:", error?.message || error);
		return "";
	}
}

const INTERNAL_API_SECRET = ensureInternalApiSecret();

function isInternalLoopback(req) {
	const address = String(req.socket?.remoteAddress || "");
	return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function isInternalAuthorized(req) {
	const provided = String(req.get("x-webproxy-internal-token") || "");
	if (!INTERNAL_API_SECRET || !provided) return false;
	const expected = Buffer.from(INTERNAL_API_SECRET);
	const actual = Buffer.from(provided);
	return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const ANNOUNCEMENT_IMAGE_DIR = path.join(__dirname, "data", "announcement-images");
const ANNOUNCEMENT_AUDIO_DIR = path.join(__dirname, "data", "announcement-audio");
const ANNOUNCEMENT_IMAGE_TYPES = {
	"image/png": ".png",
	"image/jpeg": ".jpg",
	"image/gif": ".gif",
	"image/webp": ".webp",
};
const ANNOUNCEMENT_AUDIO_TYPES = {
	"audio/mpeg": ".mp3",
	"audio/mp3": ".mp3",
	"audio/mp4": ".m4a",
	"audio/x-m4a": ".m4a",
	"audio/ogg": ".ogg",
	"audio/opus": ".opus",
	"audio/webm": ".webm",
	"audio/wav": ".wav",
	"audio/x-wav": ".wav",
	"audio/flac": ".flac",
	"audio/x-flac": ".flac",
};
const ANNOUNCEMENT_UPLOAD_TYPES = {
	...ANNOUNCEMENT_IMAGE_TYPES,
	...ANNOUNCEMENT_AUDIO_TYPES,
};
const announcementUpload = multer({
	storage: multer.diskStorage({
		destination: (req, file, callback) => {
			try {
				const audio = String(file.mimetype || "").startsWith("audio/");
				const dir = audio ? ANNOUNCEMENT_AUDIO_DIR : ANNOUNCEMENT_IMAGE_DIR;
				fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
				callback(null, dir);
			} catch (err) {
				callback(err);
			}
		},
		filename: (req, file, callback) => {
			const ext = ANNOUNCEMENT_UPLOAD_TYPES[file.mimetype] || "";
			callback(null, crypto.randomUUID() + ext);
		},
	}),
	limits: { fileSize: 8 * 1024 * 1024, files: 1 },
	fileFilter: (req, file, callback) => {
		callback(null, !!ANNOUNCEMENT_UPLOAD_TYPES[file.mimetype]);
	},
});

try {
	fs.mkdirSync(LOCALIFY_INCOMING_DIR, { recursive: true, mode: 0o700 });
} catch (error) {
	console.error("No se pudo preparar la carpeta de subida de Localify:", error.message);
}
const localifyUpload = multer({
	storage: multer.diskStorage({
		destination: (req, file, callback) => callback(null, LOCALIFY_INCOMING_DIR),
		filename: (req, file, callback) =>
			callback(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`),
	}),
	limits: {
		fileSize: LOCALIFY_MAX_FILE,
		files: 1,
		fields: 12,
		fieldSize: 4 * 1024 * 1024,
	},
});

const SHOP_INCOMING_DIR = path.join(__dirname, "data", "shop-incoming");
try {
	fs.mkdirSync(SHOP_INCOMING_DIR, { recursive: true, mode: 0o700 });
} catch {}
const shopUpload = multer({
	storage: multer.diskStorage({
		destination: (req, file, callback) => callback(null, SHOP_INCOMING_DIR),
		filename: (req, file, callback) =>
			callback(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`),
	}),
	limits: {
		fileSize: 50 * 1024 * 1024,
		files: 2,
		fields: 20,
		fieldSize: 4 * 1024 * 1024,
	},
});
// Presupuesto agregado de campos de texto y concurrencia por usuario:
// antes una petición podía retener hasta 80 MiB en memoria.
const LOCALIFY_FIELDS_MAX_BYTES = 8 * 1024 * 1024;
const localifyUploadActive = new Map();

let creatorCache = { at: 0, set: new Set() };

function creatorNameSet() {
	const now = Date.now();
	if (now - creatorCache.at < 10_000) return creatorCache.set;
	const set = new Set();
	for (const entry of listUserChatMeta()) {
		if (entry.role === "creator") set.add(String(entry.username).toLowerCase());
	}
	creatorCache = { at: now, set };
	return set;
}

const ALLOWED_HOSTS_FILE = path.join(__dirname, "data", "allowed-hosts.txt");
let allowedHostsCache = { at: 0, entries: [] };

function readHostList(file) {
	try {
		return fs.readFileSync(file, "utf8").split(/[\s,]+/);
	} catch {
		return [];
	}
}

function normalizeHostEntry(value) {
	const raw = String(value || "").trim();
	if (!raw) return "";
	if (raw === "*" || raw.startsWith("*.")) {
		return raw === "*" ? "*" : `*.${raw.slice(2).toLowerCase().replace(/:\d+$/, "")}`;
	}
	let host = raw;
	try {
		if (host.includes("://")) host = new URL(host).hostname;
	} catch {}
	host = host.toLowerCase();
	if (host.startsWith("[")) {
		const end = host.indexOf("]");
		if (end > 0) host = host.slice(0, end + 1);
	} else {
		host = host.replace(/:\d+$/, "").replace(/\/.*$/, "");
	}
	return host;
}

// Se relee cada pocos segundos para que el setup pueda añadir el dominio
// del túnel sin reiniciar la app.
function allowedHostEntries() {
	const now = Date.now();
	if (allowedHostsCache.entries.length && now - allowedHostsCache.at < 5000) {
		return allowedHostsCache.entries;
	}
	const entries = new Set();
	for (const value of [
		...(process.env.ALLOWED_HOSTS || "").split(","),
		...readHostList(ALLOWED_HOSTS_FILE),
		...readHostList(path.join(__dirname, "data", "public-url.txt")),
		"raspi-eric.tail41ccf3.ts.net",
		"*.trycloudflare.com",
		"*.ts.net",
		"localhost",
		"127.0.0.1",
		"[::1]",
	]) {
		const host = normalizeHostEntry(value);
		if (host) entries.add(host);
	}
	allowedHostsCache = { at: now, entries: [...entries] };
	return allowedHostsCache.entries;
}

function isAllowedHost(host) {
	for (const entry of allowedHostEntries()) {
		if (entry === "*") return true;
		if (entry.startsWith("*.")) {
			if (host.endsWith(entry.slice(1))) return true;
		} else if (entry === host) {
			return true;
		}
	}
	return false;
}

function hostName(req) {
	const raw = String(req.headers.host || "").trim().toLowerCase();
	if (raw.startsWith("[")) {
		const end = raw.indexOf("]");
		return end > 0 ? raw.slice(0, end + 1) : raw;
	}
	return raw.split(":")[0];
}

function hideCreatorData(req, items, getUsername) {
	if (req.user?.role === "creator") return items;
	const creators = creatorNameSet();
	return items.filter(
		(item) => !creators.has(String(getUsername(item) || "").toLowerCase()),
	);
}
const VERSION = (() => {
	try {
		return JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version;
	} catch {
		return "?";
	}
})();
const nm = (pkg, sub) => path.join(__dirname, "node_modules/@mercuryworkshop", pkg, sub);

const WISP_LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3, none: 4 };
wispLogging.set_level(
	WISP_LOG_LEVELS[String(process.env.WISP_LOG_LEVEL || "error").toLowerCase()] ?? 3,
);
const execFileAsync = promisify(execFile);

const app = express();
const adsPageViews = new Map(); // sessionId -> count
// Confía en el proxy local y en redes privadas (p. ej. Caddy en Docker),
// no en cualquier cabecera X-Forwarded-For de Internet.
function isTrustedProxyAddress(address) {
	const ip = normalizeIp(address || "");
	if (!ip) return false;
	if (ip === "::1" || ip === "127.0.0.1") return true;
	if (/^10\./.test(ip) || /^192\.168\./.test(ip)) return true;
	if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
	if (/^f[cd][0-9a-f]{2}:/i.test(ip) || ip === "::ffff:127.0.0.1") return true;
	return false;
}
app.set("trust proxy", (address) => isTrustedProxyAddress(address));
app.disable("x-powered-by");
// Durante una restauración no se aceptan peticiones que puedan guardar el
// estado viejo en memoria encima de los datos restaurados.
let restoringData = false;
app.use((req, res, next) => {
	if (!restoringData) return next();
	res.status(503).set("Cache-Control", "no-store").type("text/plain").send("Restaurando copia de seguridad…");
});

// Si el almacenamiento desaparece con la app ya arrancada, se bloquea toda
// petición (incluidas escrituras) y se muestra la pantalla de mantenimiento.
// /healthz sigue respondiendo 200 para que Apache/HAProxy no oculten la página.
app.use((req, res, next) => {
	// Solo las páginas HTML: los assets conservan su caché y los módulos de la
	// isla se revalidan con ETag (maxAge 0) para no quedarse viejos una hora.
	if (req.method === "GET" && !path.extname(req.path)) {
		res.set("Cache-Control", "no-store");
	}
	next();
});

app.use((req, res, next) => {
	if (sharedDataReady()) return next();
	if (req.path === "/healthz") {
		return res
			.set("Cache-Control", "no-store")
			.type("text/plain; charset=utf-8")
			.send("maintenance");
	}
	return sendMaintenancePage(req, res);
});

// Modo solo lectura: el almacenamiento compartido no está montado y se está
// usando una copia local. Se permite navegar, pero no guardar contenido.
// Se dejan pasar el login/logout (bookkeeping de sesión) y el pánico, que es
// una acción de seguridad, salvo que se active WEBPROXY_READ_ONLY_STRICT=1.
const READ_ONLY_AUTH_PATHS = new Set([
	"/api/login",
	"/api/login/mfa",
	"/logout",
	"/api/panic",
]);
app.use((req, res, next) => {
	if (!sharedDataReadOnly()) return next();
	if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
		return next();
	}
	if (!strictReadOnly() && READ_ONLY_AUTH_PATHS.has(req.path)) return next();
	return sendHttpError(
		req,
		res,
		503,
		"Modo solo lectura",
		"El almacenamiento compartido no está disponible. Puedes consultar la web, pero no se pueden guardar mensajes, favoritos ni ningún otro cambio.",
	);
});
// Las cuentas de prueba nunca entran en las rutas reales: se atienden en un
// sandbox en memoria antes de los parsers de cuerpo y de cualquier acceso a
// datos. Solo se dejan pasar logout, healthz y el favicon estático.
const SANDBOX_ASSET_PREFIXES = ["/css/", "/island/", "/fonts/", "/games/vendor/", "/games/thumbs/", "/vendor/"];
function isSandboxAssetPath(pathname) {
	const value = String(pathname || "");
	if (SANDBOX_ASSET_PREFIXES.some((prefix) => value.startsWith(prefix))) return true;
	return /\.(?:js|css|png|jpe?g|gif|webp|svg|ico|woff2?)$/i.test(value) && !value.startsWith("/api/");
}
function isSandboxPassthroughPath(pathname) {
	return isSandboxAssetPath(pathname) || pathname === "/" || pathname === "/index.html";
}
const SANDBOX_UPSTREAM = String(process.env.WEBPROXY_SANDBOX_URL || "").replace(/\/+$/, "");
const SANDBOX_SECRET = String(process.env.WEBPROXY_SANDBOX_SECRET || "");
const SANDBOX_UPSTREAM_MODE = process.env.WEBPROXY_SANDBOX_UPSTREAM === "1";

function sandboxSecretMatches(provided) {
	try {
		const a = Buffer.from(String(provided || ""));
		const b = Buffer.from(SANDBOX_SECRET);
		return a.length === b.length && crypto.timingSafeEqual(a, b);
	} catch {
		return false;
	}
}

// Solo en la instancia demo (loopback): el proxy de la instancia principal
// identifica al usuario de prueba con cabeceras firmadas por el secreto.
app.use((req, res, next) => {
	if (!SANDBOX_UPSTREAM_MODE || !SANDBOX_SECRET) return next();
	const username = String(req.headers["x-sandbox-user"] || "").trim();
	if (!username || !sandboxSecretMatches(req.headers["x-sandbox-secret"])) return next();
	const demoUser =
		getUser(username) ||
		{ username, role: "user", roles: ["user"], group: "", testUser: true, createdAt: new Date().toISOString() };
	req._sandboxUserTrust = demoUser.username;
	req.user = {
		id: "sandbox-upstream",
		username: demoUser.username,
		role: demoUser.role,
		roles: Array.isArray(demoUser.roles) && demoUser.roles.length ? demoUser.roles : [demoUser.role],
		group: demoUser.group || "",
		icon: demoUser.icon || null,
		testUser: !!demoUser.testUser,
		mustChangePassword: false,
		lang: demoUser.lang || "",
		usageOptOut: !!demoUser.usageOptOut,
		notify: demoUser.notify || {},
		shortcuts: demoUser.shortcuts || [],
		createdAt: demoUser.createdAt,
		lastActiveAt: demoUser.lastActiveAt,
		lastSeenAt: demoUser.lastSeenAt,
	};
	return next();
});

function proxySandboxRequest(req, res, testUser) {
	if (!SANDBOX_UPSTREAM || !SANDBOX_SECRET) {
		return handleSandboxRequest(req, res, { user: testUser });
	}
	let target;
	try {
		target = new URL(SANDBOX_UPSTREAM);
	} catch {
		return handleSandboxRequest(req, res, { user: testUser });
	}
	const client = target.protocol === "https:" ? https : http;
	const headers = {
		...req.headers,
		"x-sandbox-user": testUser.username,
		"x-sandbox-secret": SANDBOX_SECRET,
	};
	const upstream = client.request(
		{
			hostname: target.hostname,
			port: target.port || (target.protocol === "https:" ? 443 : 80),
			path: req.originalUrl || req.url,
			method: req.method,
			headers,
		},
		(upRes) => {
			res.status(upRes.statusCode || 502);
			for (const [name, value] of Object.entries(upRes.headers)) {
				if (value !== undefined) res.setHeader(name, value);
			}
			upRes.pipe(res);
		},
	);
	upstream.on("error", (err) => {
		console.error("[sandbox] upstream error:", err.message);
		if (!res.headersSent) {
			res.status(502).type("text/plain").send("Sandbox backend no disponible");
		} else {
			try { res.end(); } catch {}
		}
	});
	req.pipe(upstream);
}

app.use((req, res, next) => {
	const testUsername = activeTestSession(req);
	if (!testUsername) return next();
	if (!isAllowedHost(hostName(req))) {
		return res.status(421).type("text/plain").send("Destino no válido");
	}
	if ((req.method === "GET" || req.method === "HEAD") && isSandboxPassthroughPath(req.path)) {
		req._testUser = testUsername;
		return next();
	}
	if (
		req.path === "/logout" ||
		req.path === "/healthz" ||
		req.path === "/favicon.png" ||
		req.path === "/favicon.ico" ||
		req.path === "/apple-touch-icon.png"
	) {
		req._testUser = testUsername;
		return next();
	}
	const testUser = getUser(testUsername);
	return proxySandboxRequest(req, res, testUser);
});
// El snapshot de los mundos de Eaglercraft puede pesar varios MB, asi que
// este endpoint tiene su propio limite antes del parser general. Se exige
// sesion antes de aceptar el cuerpo para no permitir subidas anonimas grandes.
app.use("/api/eaglercraft/snapshot", (req, res, next) => {
	if (req.method === "POST" && !getSession(req)) {
		return res.status(401).json({ error: "unauthorized" });
	}
	next();
});
app.use("/api/eaglercraft/snapshot", express.json({ limit: "64mb" }));
app.use("/api/admin/announcements", (req, res, next) => {
	if (req.method === "POST") {
		const session = getSession(req);
		if (!session || !hasCapability(session, "admin.announcements.manage")) {
			return res.status(403).json({ error: "forbidden" });
		}
	}
	next();
});
app.use("/api/admin/announcements", express.urlencoded({ extended: false, limit: "512kb" }));
// La reparación de metadatos puede incluir una portada en base64.
app.use("/api/localify/tracks/metadata", express.json({ limit: "2mb" }));
// Las vistas en directo envían instantáneas HTML de la página o de la web proxificada.
// La sesión se exige antes de parsear el cuerpo: sin esto, peticiones
// anónimas de 4 MB se parseaban antes de poder rechazarse.
app.use("/api/screen/frame", (req, res, next) => {
	if (req.method === "POST") {
		const session = getSession(req);
		if (!session || session.testUser) {
			return res.status(401).json({ error: "unauthorized" });
		}
	}
	next();
});
app.use("/api/screen/frame", express.json({ limit: "4mb" }));
// Los saves de juegos pueden pesar más que el límite general de 64 KB.
app.use("/api/games", (req, res, next) => {
	if (req.method !== "PUT" || !/^\/[^/]+\/save\/?$/.test(req.path)) return next();
	const session = getSession(req);
	if (!session) return res.status(401).json({ error: "unauthorized" });
	return express.json({ limit: "1.1mb" })(req, res, next);
});
// La matriz de permisos envía muchas casillas y puede superar 64 KB.
app.use((req, res, next) => {
	if (req.method === "POST" && req.path === "/api/admin/permissions") {
		return express.urlencoded({ extended: false, limit: "512kb" })(req, res, next);
	}
	next();
});
app.use(express.urlencoded({ extended: false, limit: "64kb" }));
app.use(express.json({ limit: "64kb" }));
app.use(formErrorMiddleware());

app.use((req, res, next) => {
	res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
	res.setHeader("Permissions-Policy", "geolocation=(), microphone=(self), camera=()");
	if (req.path.startsWith("/peliculas")) {
		// ProxyHD incrusta reproductores externos (YouTube, proveedores).
		res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
	} else {
		res.setHeader("X-Frame-Options", "SAMEORIGIN");
		res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
	}
	next();
});
app.use("/games/vendor", (req, res, next) => {
	res.setHeader("X-Frame-Options", "SAMEORIGIN");
	next();
});
app.use((req, res, next) => {
	const host = hostName(req);
	if (
		req.path === "/healthz" &&
		["localhost", "127.0.0.1", "[::1]"].includes(host) &&
		!req.headers["x-forwarded-for"] &&
		!req.headers["forwarded"]
	) {
		return next();
	}
	if (!isAllowedHost(host)) {
		return sendHttpError(req, res, 421, "Destino no válido", "El dominio usado para acceder no está permitido.");
	}
	next();
});
app.use(securityMiddleware);
app.use((req, res, next) => {
	const until = panicUntil(req._deviceId);
	if (!until) return next();
	res.set("Cache-Control", "no-store");
	if (req.path === "/api/panic" || req.path === "/healthz") return next();
	if (req.path.startsWith("/api/")) {
		return res.status(403).json({
			error: "panic",
			message: "Modo pánico activo. Vuelve en unos minutos.",
		});
	}
	return res.redirect(302, CLASSROOM_URL);
});
app.use((req, res, next) => {
	const startedAt = Date.now();
	res.once("finish", () => recordHttp(req, res, startedAt));
	next();
});
app.use((req, res, next) => {
	metric("requests_total");
	next();
});

/* ------------------------------- utilidades ------------------------------- */

function escapeRegExp(value) {
	return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const wispUserConnections = new Map();
const wispUserStreams = new Map();
const wispBuckets = new Map();
const eaglerConnections = new Map();

// CDN de vídeo y streaming. Su tráfico usa un cubo de ancho de banda propio
// para que las miniaturas y los scripts de una página cargada de imágenes
// (Pornhub, YouTube, TikTok…) no dejen sin velocidad al reproductor.
const MEDIA_HOSTS = new Set([
	"phncdn.com", // Pornhub: vídeo (ev/phncdn), miniaturas y estáticos
	"phprcdn.com",
	"pornhub.com",
	"googlevideo.com",
	"video.twimg.com",
	"tiktokcdn.com",
	"tiktokcdn-us.com",
	"ttvnw.net",
	"twitch.tv",
	"vimeocdn.com",
	"fbcdn.net",
	"cdninstagram.com",
	"gdn.poki.com",
	"poki-gdn.com",
	"a.poki-cdn.com",
	"game-cdn.poki.com",
]);

function isMediaHost(hostname) {
	let candidate = String(hostname || "").toLowerCase().replace(/\.$/, "");
	while (candidate) {
		if (MEDIA_HOSTS.has(candidate)) return true;
		const dot = candidate.indexOf(".");
		if (dot < 0) break;
		candidate = candidate.slice(dot + 1);
	}
	return false;
}

function wispUserKey(username) {
	return String(username || "anónimo").toLowerCase().slice(0, 64);
}

const CREATOR_MAX_STREAMS = 1_000_000;
const CREATOR_MAX_CONNECTIONS = 1_000_000;

function isCreatorUser(user) {
	return Boolean(user) && (user.role === "creator" || hasAnyRole(user.roles, ["creator"]));
}

function effectiveWispLimits(username) {
	const user = getUser(username);
	if (isCreatorUser(user)) {
		return {
			bandwidthKbps: 0,
			maxStreams: CREATOR_MAX_STREAMS,
			maxConnections: CREATOR_MAX_CONNECTIONS,
		};
	}
	const group = groupRulesForUser(user);
	const rules = group?.rules || {};
	const settings = getSettings();
	const choose = (override, fallback, min, max) => {
		const value = Number(override) || 0;
		if (!value) return fallback;
		return Math.min(max, Math.max(min, value));
	};
	return {
		bandwidthKbps: choose(
			rules.bandwidthKbps,
			Math.max(0, Number(settings.proxyBandwidthPerUserKbps) || 0),
			256,
			100000,
		),
		maxStreams: choose(
			rules.maxStreams,
			Math.max(8, Number(settings.proxyMaxStreamsPerUser) || 64),
			8,
			128,
		),
		maxConnections: choose(
			rules.maxConnections,
			Math.max(1, Number(settings.proxyMaxConnectionsPerUser) || 6),
			1,
			10,
		),
	};
}

function wispConnectionLimit(username) {
	const max = effectiveWispLimits(username).maxConnections;
	const key = wispUserKey(username);
	return { allowed: (wispUserConnections.get(key) || 0) < max, key, max };
}

function wispStreamLimit(username) {
	const max = effectiveWispLimits(username).maxStreams;
	const key = wispUserKey(username);
	return { allowed: (wispUserStreams.get(key) || 0) < max, key, max };
}

function wispStreamAdd(key) {
	wispUserStreams.set(key, (wispUserStreams.get(key) || 0) + 1);
}

function wispStreamRemove(key) {
	const next = (wispUserStreams.get(key) || 0) - 1;
	if (next > 0) wispUserStreams.set(key, next);
	else wispUserStreams.delete(key);
}

async function throttleWisp(username, bytes, bandwidthKbps = 0, channel = "") {
	const kbps = Math.max(0, Number(bandwidthKbps) || 0);
	const amount = Math.max(0, Number(bytes) || 0);
	if (!kbps || !amount) return;
	const rate = kbps * 125; // Kbps -> bytes/s
	const burst = Math.max(64 * 1024, rate);
	const key = channel
		? `${wispUserKey(username)}|${channel}`
		: wispUserKey(username);
	let bucket = wispBuckets.get(key);
	if (!bucket) {
		bucket = { tokens: burst, last: Date.now(), chain: Promise.resolve() };
		wispBuckets.set(key, bucket);
	}
	const task = bucket.chain.then(async () => {
		const now = Date.now();
		const elapsed = Math.max(0, now - bucket.last) / 1000;
		bucket.tokens = Math.min(burst, bucket.tokens + elapsed * rate);
		bucket.last = now;
		if (bucket.tokens >= amount) {
			bucket.tokens -= amount;
			return;
		}
		const waitMs = Math.ceil(((amount - bucket.tokens) / rate) * 1000);
		bucket.tokens = 0;
		bucket.last = now + waitMs;
		await new Promise((resolve) => setTimeout(resolve, waitMs));
	});
	bucket.chain = task.catch(() => {});
	await task;
}

function patchWispStream(stream, limits = null) {
	const socket = stream?.socket;
	if (!socket || socket.__wispRatePatched) return;
	socket.__wispRatePatched = true;
	const username = stream.conn?.username;
	const bandwidthKbps = limits?.bandwidthKbps || 0;
	const channel = limits?.channel || "";
	const recv = typeof socket.recv === "function" ? socket.recv.bind(socket) : null;
	const send = typeof socket.send === "function" ? socket.send.bind(socket) : null;
	if (recv) {
		socket.recv = async (...args) => {
			const data = await recv(...args);
			const bytes = data?.length || data?.byteLength || 0;
			if (bytes) await throttleWisp(username, bytes, bandwidthKbps, channel);
			return data;
		};
	}
	if (send) {
		socket.send = async (data) => {
			const bytes = data?.length || data?.byteLength || 0;
			if (bytes) await throttleWisp(username, bytes, bandwidthKbps, channel);
			return send(data);
		};
	}
}

function instrumentWispTraffic() {
	if (!wisp.ServerConnection?.prototype || !wisp.ServerStream?.prototype) return;
	const connection = wisp.ServerConnection.prototype;
	const stream = wisp.ServerStream.prototype;
	if (connection.__trafficPatched) return;
	connection.__trafficPatched = true;
	const setupConnection = connection.setup;
	connection.setup = function (...args) {
		if (this.ws) {
			const mb = Math.max(
				1,
				Math.min(32, Number(getSettings().proxyWispBufferMB) || 4),
			);
			this.ws.send_buffer_size = mb * 1024 * 1024;
		}
		return setupConnection.apply(this, args);
	};
	const createStream = connection.create_stream;
	connection.create_stream = function (streamId, type, hostname, port) {
		const limits = effectiveWispLimits(this.username);
		if (isMediaHost(hostname)) limits.channel = "media";
		const limit = wispStreamLimit(this.username);
		if (!limit.allowed) {
			metric("wisp_streams_throttled_total");
			try {
				this.send_close_packet(streamId, wispPacket.close_reasons.ConnThrottled);
			} catch {}
			return;
		}
		wispStreamAdd(limit.key);
		let result;
		try {
			result = createStream.apply(this, arguments);
		} catch (error) {
			wispStreamRemove(limit.key);
			throw error;
		}
		if (!result) {
			wispStreamRemove(limit.key);
			return result;
		}
		try {
			wispOpen(this, streamId, type, hostname, port);
		} catch {}
		patchWispStream(result, limits);
		return result;
	};
	const closeStream = connection.close_stream;
	connection.close_stream = function (streamId) {
		const key = wispUserKey(this.username);
		const existed = !!this.streams[streamId];
		const result = closeStream.apply(this, arguments);
		if (existed) {
			try {
				wispClose(this, streamId);
			} catch {}
			wispStreamRemove(key);
		}
		return result;
	};
	const putData = stream.put_data;
	stream.put_data = function (data) {
		try {
			wispBytes(this.conn, this.stream_id, "in", data?.length || data?.byteLength || 0);
		} catch {}
		return putData.apply(this, arguments);
	};
	const tcpToWs = stream.tcp_to_ws;
	stream.tcp_to_ws = function () {
		const socket = this.socket;
		if (socket && !socket.__trafficRecv) {
			socket.__trafficRecv = true;
			const recv = socket.recv.bind(socket);
			socket.recv = async () => {
				const data = await recv();
				try {
					wispBytes(this.conn, this.stream_id, "out", data?.length || data?.byteLength || 0);
				} catch {}
				return data;
			};
		}
		return tcpToWs.apply(this, arguments);
	};
}

function applyWispBlocklist() {
	if (!wisp.options) return;
	// El bloqueo se decide por conexión para respetar listas por usuario,
	// categorías y excepciones aprobadas.
	wisp.options.hostname_whitelist = null;
	wisp.options.hostname_blacklist = null;
}

applyWispBlocklist();
wisp.options.allow_direct_ip = false;
wisp.options.allow_udp_streams = false;
wisp.options.stream_limit_total = 128;
wisp.options.stream_limit_per_host = 64;
wisp.options.dns_ttl = 600;
wisp.options.dns_cache_size = 8192;
wisp.options.port_blacklist = [
	[22, 22],
	[23, 23],
	[25, 25],
	[53, 53],
	[110, 110],
	[135, 135],
	[137, 139],
	[143, 143],
	[445, 445],
	[465, 465],
	[587, 587],
	[993, 993],
	[995, 995],
	[1433, 1433],
	[1521, 1521],
	[2049, 2049],
	[2375, 2375],
	[3306, 3306],
	[3389, 3389],
	[5432, 5432],
	[5900, 5900],
	[6379, 6379],
	[11211, 11211],
	[27017, 27017],
];
instrumentWispTraffic();
initCategories().then(() => {
	if ((getSettings().categories || []).length) {
		return refreshCategories(false);
	}
}).catch((err) => console.error("Categorías:", err.message));

function isLoopbackAddress(value) {
	const address = String(value || "");
	return (
		address === "::1" ||
		address === "127.0.0.1" ||
		address.startsWith("127.") ||
		address === "::ffff:127.0.0.1"
	);
}

function clientIp(req) {
	const remote = String(req.socket?.remoteAddress || "");
	if (req.ip) return normalizeIp(req.ip.slice(0, 64));
	if (isLoopbackAddress(remote)) {
		const forwarded = String(req.headers["x-forwarded-for"] || "")
			.split(",")[0]
			.trim();
		if (forwarded) return normalizeIp(forwarded.slice(0, 64));
	}
	return normalizeIp(remote.slice(0, 64));
}

function clientUa(req) {
	return String(req.headers["user-agent"] || "").slice(0, 200);
}

function browserLabel(userAgent) {
	const ua = String(userAgent || "");
	if (/Edg\//.test(ua)) return "Edge";
	if (/OPR\//.test(ua)) return "Opera";
	if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
	if (/Firefox\//.test(ua)) return "Firefox";
	if (/Chrome\//.test(ua)) return "Chrome";
	if (/Safari\//.test(ua)) return "Safari";
	return "un navegador";
}

function notifyNewDevice(username, req, ip) {
	sendUserEvent(username, "security-alert", {
		kind: "new-device",
		browser: browserLabel(clientUa(req)),
		ip,
		at: Date.now(),
	});
}

function audit(req, action, target = "", detail = "") {
	if (req.user?.testUser) return;
	addAudit({
		actor: req.user?.username || "sistema",
		action,
		target,
		detail,
		ip: clientIp(req),
		userAgent: clientUa(req),
	});
}

const quarantineAttempts = new Map(); // clave -> timestamp (anti-flood)
let quarantineWindow = 0;
let quarantineCount = 0;
const QUARANTINE_VIEW_FILE = path.join(__dirname, "data/quarantine-view.json");
const QUARANTINE_VIEW_MS = 10 * 60 * 1000;

function readQuarantineView() {
	try {
		return JSON.parse(fs.readFileSync(QUARANTINE_VIEW_FILE, "utf8"));
	} catch {
		return null;
	}
}

function writeQuarantineView(value) {
	try {
		if (!value) {
			fs.rmSync(QUARANTINE_VIEW_FILE, { force: true });
			return;
		}
		fs.writeFileSync(QUARANTINE_VIEW_FILE, JSON.stringify(value), { mode: 0o600 });
	} catch {}
}

function hasQuarantineAttempts() {
	return listAudit({ action: "quarantine.attempt", limit: 1 }).length > 0;
}

function purgeQuarantineIfDue() {
	const marker = readQuarantineView();
	if (!marker) return;
	if (Date.now() - Number(marker.firstViewedAt || 0) < QUARANTINE_VIEW_MS) return;
	clearQuarantineAttempts();
	writeQuarantineView(null);
}

function touchQuarantineView() {
	purgeQuarantineIfDue();
	if (!hasQuarantineAttempts()) {
		writeQuarantineView(null);
		return;
	}
	let marker = readQuarantineView();
	if (!marker) {
		marker = { firstViewedAt: Date.now() };
		writeQuarantineView(marker);
	}
	const remaining = QUARANTINE_VIEW_MS - (Date.now() - marker.firstViewedAt);
	if (remaining > 0 && remaining < 2_147_483_647) {
		const timer = setTimeout(() => {
			purgeQuarantineIfDue();
		}, remaining + 250);
		timer.unref?.();
	}
}

setInterval(purgeQuarantineIfDue, 30_000).unref();

function requestTarget(req) {
	try {
		const match = String(req.path || "").match(/\/~\/sj\/[^/]+\/[^/]+\/(.+)$/);
		if (match) {
			return decodeURIComponent(match[1]).slice(0, 2048);
		}
	} catch {}
	try {
		const url = new URL(String(req.originalUrl || req.path || ""), "http://internal");
		url.searchParams.delete("t");
		return `${url.pathname}${url.search}`.slice(0, 2048);
	} catch {
		return String(req.path || "").slice(0, 2048);
	}
}

function recordQuarantineAttempt(req, session, target, detail = "") {
	const actor = session?.username || "desconocido";
	const cleanTarget = String(target || "desconocido").slice(0, 2048);
	const key = `${actor}|${cleanTarget}`;
	const now = Date.now();
	metric("quarantine_rejected_total");
	if (now - quarantineWindow > 60_000) {
		quarantineWindow = now;
		quarantineCount = 0;
	}
	if (quarantineCount >= 200) return;
	const last = quarantineAttempts.get(key) || 0;
	if (now - last < 5000) return;
	quarantineCount++;
	quarantineAttempts.set(key, now);
	if (quarantineAttempts.size > 5000) quarantineAttempts.clear();
	addAudit({
		actor,
		action: "quarantine.attempt",
		target: cleanTarget,
		detail,
		ip: clientIp(req),
		userAgent: clientUa(req),
	});
}

function normalizeUsername(value) {
	return String(value || "")
		.normalize("NFKC")
		.trim()
		.replace(/\s+/g, " ");
}

function safeNext(next) {
	if (typeof next !== "string") return "/";
	if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
	if (/[\u0000-\u001f\u007f]/.test(next)) return "/";
	try {
		const parsed = new URL(next, "http://local.invalid");
		if (parsed.origin !== "http://local.invalid") return "/";
		return `${parsed.pathname}${parsed.search}${parsed.hash}`;
	} catch {
		return "/";
	}
}

function wantsJsonRequest(req) {
	return (
		req.path.startsWith("/api/") ||
		req.is("application/json") ||
		String(req.get("accept") || "").includes("application/json")
	);
}

function sendHttpError(req, res, status, title = "", message = "") {
	if (res.headersSent) return;
	if (wantsJsonRequest(req)) {
		return res.status(status).json({
			error: title || `http_${status}`,
			message: message || "No se pudo completar la petición.",
		});
	}
	return res
		.status(status)
		.type("html")
		.send(errorPage({ status, title, message, user: req.user || null }));
}

const FEATURE_KEYS = Object.freeze({
	games: "featureGames",
	agenda: "featureAgenda",
	bookmarks: "featureBookmarks",
	history: "featureHistory",
	vault: "featureVault",
	invites: "featureInvites",
	reports: "featureReports",
	chat: "chatEnabled",
	push: "pushEnabled",
	activity: "activityEnabled",
	analytics: "usageAnalytics",
	adblock: "blockAds",
	backups: "backupEnabled",
});

function featureEnabled(name) {
	const key = FEATURE_KEYS[name];
	return !key || getSettings()[key] !== false;
}

function requireFeature(name) {
	return (req, res, next) => {
		if (featureEnabled(name)) return next();
		return sendHttpError(
			req,
			res,
			404,
			"Función desactivada",
			"Esta funcionalidad está desactivada en la configuración del proxy.",
		);
	};
}

// Las funciones desactivadas en ajustes tampoco responden por su API JSON
// (no solo por la página): sin esto, vault/agenda/chat/etc. seguían
// accesibles llamando a la ruta directamente.
app.use("/api/vault", requireFeature("vault"));
app.use("/api/invite", requireFeature("invites"));
app.use("/api/invites", requireFeature("invites"));
app.use("/api/invite-requests", requireFeature("invites"));
app.use("/api/agenda", requireFeature("agenda"));
app.use("/api/bookmarks", requireFeature("bookmarks"));
app.use("/api/history", requireFeature("history"));
app.use("/api/chat", requireFeature("chat"));
app.use("/api/reports", requireFeature("reports"));

function accessTokenFailure(req, res, session, reason = "invalid") {
	if (session) {
		addAudit({
			actor: session.username,
			action: "token.reject",
			target: req.path,
			detail: reason,
			ip: clientIp(req),
			userAgent: clientUa(req),
		});
		destroySession(session.token, "token-" + reason);
	}
	res.setHeader("Set-Cookie", [...clearSessionCookie(req), ...clearAccessCookie(req)]);
	if (wantsJsonError(req)) {
		return res.status(401).json({ error: "access_token", reason });
	}
	return res.redirect(303, "/login?error=token");
}

function accessTokenMatches(record, session) {
	if (!record || record.status !== "active") return false;
	if (record.sessionId !== session.id) return false;
	if (Number(record.expiresAt || 0) <= Date.now()) return false;
	const recordUser = String(record.username || "").toLowerCase();
	const sessionUser = String(session.username || "").toLowerCase();
	if (recordUser && recordUser !== sessionUser) return false;
	// Tokens creados antes del arreglo del login no guardaban el usuario.
	if (!recordUser) record.username = session.username;
	return true;
}

function ensureAccessToken(req, res, session) {
	const { raw, source } = accessTokenFromRequest(req);
	const queryToken = accessTokenFromQuery(req);
	if (raw) {
		const record = lookupAccessToken(raw);
		if (!accessTokenMatches(record, session)) {
			return { ok: false, reason: record?.status || "invalid" };
		}
		touchAccessToken(record, {
			path: req.originalUrl || req.path,
			method: req.method,
			ip: clientIp(req),
			userAgent: clientUa(req),
			expiresAt: session.expires,
		});
		if (source === "query") {
			req._accessCookie = accessCookie(req, raw, session.expires);
		}
		// Solo limpiamos ?t= cuando es nuestro token de acceso. Así no se
		// rompen URLs de webs proxeadas que usen su propio parámetro t.
		if (
			queryToken &&
			queryToken === raw &&
			req.method === "GET" &&
			!req.path.startsWith("/api/")
		) {
			req._cleanTokenUrl = stripAccessToken(req.originalUrl || req.path);
		}
		return { ok: true, record, raw, source };
	}

	if (sessionHasAccessToken(session.id)) return { ok: false, reason: "missing" };
	const access = createAccessToken({
		sessionId: session.id,
		username: session.username,
		deviceId: req._deviceId || "",
		ip: clientIp(req),
		userAgent: clientUa(req),
		expiresAt: session.expires,
	});
	req._accessCookie = accessCookie(req, access.raw, session.expires);
	return { ok: true, record: access.record, raw: access.raw, source: "legacy" };
}

function isApiLikePath(pathname) {
	return pathname.startsWith("/api/") || pathname.startsWith("/peliculas/api/");
}

function isProxyHdClientFetch(req) {
	return (
		req.path.startsWith("/peliculas/") &&
		(req.headers.rsc === "1" ||
			Boolean(req.headers["next-router-state-tree"]) ||
			Boolean(req.headers["next-router-prefetch"]))
	);
}

function wantsJsonError(req) {
	return isApiLikePath(req.path) || isProxyHdClientFetch(req);
}

function requireAuth(req, res, next) {
	if (req._sandboxUserTrust) return next();
	const session = getSession(req);
	if (!session) {
		if (wantsJsonError(req)) {
			return res.status(401).json({ error: "unauthorized" });
		}
		const nextUrl = encodeURIComponent(req.originalUrl || "/");
		return res.redirect(303, `/login?next=${nextUrl}`);
	}

	if (session.testUser) {
		req.user = session;
		if (
			(req.method === "GET" || req.method === "HEAD") &&
			isSandboxPassthroughPath(req.path)
		) {
			return next();
		}
		return handleSandboxRequest(req, res, {
			user: {
				username: session.username,
				role: session.role,
				roles: session.roles,
				group: session.group || "",
			},
		});
	}

	if (isUserBanned(session.username)) {
		destroySession(session.token, "banned");
		const token = createBlockFlash(
			"Tu cuenta está bloqueada por seguridad. Contacta con un administrador.",
			session.username,
		);
		if (wantsJsonError(req)) {
			return res.status(403).json({ error: "user_banned" });
		}
		return res.redirect(303, `/blocked?t=${token}`);
	}
	if (isDeviceBannedFor(req._deviceId, session.username, clientIp(req))) {
		destroySession(session.token, "device-banned");
		const token = createBlockFlash(
			"Este dispositivo está bloqueado por seguridad. Contacta con un administrador.",
			session.username,
		);
		if (wantsJsonError(req)) {
			return res.status(403).json({ error: "device_banned" });
		}
		return res.redirect(303, `/blocked?t=${token}`);
	}

	const access = ensureAccessToken(req, res, session);
	if (!access.ok) return accessTokenFailure(req, res, session, access.reason);
	if (req._cleanTokenUrl) {
		if (req._accessCookie) res.append("Set-Cookie", req._accessCookie);
		return res.redirect(303, req._cleanTokenUrl);
	}
	if (req._accessCookie) res.append("Set-Cookie", req._accessCookie);

	const settings = getSettings();
	if (settings.quarantineMode && !isAdminRole(session.role)) {
		if (req.path === "/api/navigate-check") {
			req.user = session;
			return next();
		}
		recordQuarantineAttempt(
			req,
			session,
			requestTarget(req),
			`${req.method} ${req.originalUrl || req.path}`,
		);
		if (wantsJsonError(req)) {
			return res.status(503).json({ error: "quarantine" });
		}
		return res.redirect(303, "/quarantine");
	}
	if (settings.maintenanceMode && !isAdminRole(session.role)) {
		if (wantsJsonError(req)) {
			return res.status(503).json({ error: "maintenance" });
		}
		return res.redirect(303, "/maintenance");
	}

	if (
		!isAdminRole(session.role) &&
		!isUserScheduleOpen(getUser(session.username), settings.timezone)
	) {
		if (wantsJsonError(req)) {
			return res.status(403).json({ error: "outside_hours" });
		}
		return res.redirect(303, "/denied?reason=schedule");
	}

	if (session.mustChangePassword) {
		const allowed = ["/account", "/api/account/password", "/api/me", "/logout"];
		if (!allowed.includes(req.path)) {
			if (wantsJsonError(req)) {
				return res.status(403).json({ error: "password_change_required" });
			}
			return res.redirect(303, "/account?force=1");
		}
	}

	req.user = session;
	const isAsset =
		req.path.startsWith("/scramjet") ||
		req.path.startsWith("/controller") ||
		req.path.startsWith("/libcurl") ||
		req.path === "/scramjet-utils.js" ||
		req.path === "/sw.js" ||
		req.path.startsWith("/favicon");
	if (
		req.method === "GET" &&
		!isApiLikePath(req.path) &&
		!isProxyHdClientFetch(req) &&
		!req.path.startsWith("/peliculas/_next/") &&
		!isAsset
	) {
		res.append("Set-Cookie", sessionCookie(req, session.token, session.expires));
	}
	// Anuncios: solo en HTML, solo free (Pro sin anuncios), no bloques.
	const userRecord = getUser(session.username) || {};
	const plan = String(userRecord.plan || session.plan || "free").toLowerCase();
	const isProUser = plan === "pro" || isAdminRole(session.role);
	const adsSettings = getSettings();
	if (
		adsSettings.adsEnabled !== false &&
		!!adsSettings.adsenseClient &&
		!!adsSettings.adsenseSlot &&
		!isProUser &&
		(req.method === "GET" || req.method === "HEAD") &&
		!req.path.startsWith("/api/") &&
		!isAsset
	) {
		const counter = (adsPageViews.get(session.id) || 0) + 1;
		adsPageViews.set(session.id, counter);
		const threshold = Math.max(1, Number(adsSettings.adsEveryNPages) || 10);
		const showAd = counter > 50 ? true : counter % threshold === 0;
		if (showAd) {
			const originalSend = res.send.bind(res);
			res.send = (body) => {
				if (typeof body === "string" && body.includes("</body>")) {
					const attr = (value) => String(value || "").replace(/[^a-zA-Z0-9_-]/g, "");
					const adClient = attr(adsSettings.adsenseClient);
					const adSlot = attr(adsSettings.adsenseSlot);
					const adBody =
						adClient && adSlot
							? `<ins class="adsbygoogle" style="display:block;min-height:250px" data-ad-client="${adClient}" data-ad-slot="${adSlot}" data-ad-format="auto" data-full-width-responsive="true"></ins>
    <script>(adsbygoogle=window.adsbygoogle||[]).push({});</script>`
							: `<p style="margin:0 0 12px;opacity:.85">Este es un anuncio. Puedes cerrarlo y seguir navegando.</p>`;
					const adHtml = `<div id="ad-popup" style="position:fixed;inset:0;display:grid;place-items:center;background:rgba(0,0,0,.55);z-index:9999">
  <div style="max-width:520px;width:92%;background:#111;color:#fff;padding:18px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.4)">
    <h3 style="margin:0 0 8px">Publicidad</h3>
    ${adBody}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <a href="/planes" style="color:#9cf;text-decoration:none">Quitar anuncios con Pro</a>
      <button onclick="document.getElementById('ad-popup').remove()" style="padding:6px 10px;border-radius:8px;border:0;background:#333;color:#fff;cursor:pointer">Cerrar</button>
    </div>
  </div>
</div>`;
					body = body.replace("</body>", `${adHtml}</body>`);
				}
				return originalSend(body);
			};
		}
	}
	next();
}

function requireAdmin(req, res, next) {
	const capability = capabilityForRequest(req.method, req.path);
	if (capability) {
		if (!req.user || !hasCapability(req.user, capability)) {
			return sendHttpError(req, res, 403, "Acceso restringido", "No tienes permiso para esta acción.");
		}
		return next();
	}
	if (!req.user || !isAdminRole(req.user.role)) {
		return sendHttpError(req, res, 403, "Acceso restringido", "Solo administradores.");
	}
	next();
}

function requireCapability(key, message = "No tienes permiso para esta acción.") {
	return (req, res, next) => {
		if (!req.user || !hasCapability(req.user, key)) {
			return sendHttpError(req, res, 403, "Acceso restringido", message);
		}
		next();
	};
}

function requireInviter(req, res, next) {
	if (!canCreateInvites(req.user)) {
		return sendHttpError(
			req,
			res,
			403,
			"Acceso restringido",
			"No puedes acceder a las invitaciones con este rol.",
		);
	}
	next();
}

function requireDirectInviter(req, res, next) {
	if (!canCreateDirectInvites(req.user)) {
		return sendHttpError(
			req,
			res,
			403,
			"Acceso restringido",
			"Los moderadores deben solicitar un enlace y esperar su aprobación.",
		);
	}
	next();
}

function requireInviteRequester(req, res, next) {
	if (!canRequestInvites(req.user)) {
		return sendHttpError(
			req,
			res,
			403,
			"Acceso restringido",
			"Solo los moderadores pueden solicitar un enlace.",
		);
	}
	next();
}

function requireCreator(req, res, next) {
	const capability = capabilityForRequest(req.method, req.path);
	if (capability) {
		if (!req.user || !hasCapability(req.user, capability)) {
			return sendHttpError(req, res, 403, "Acceso restringido", "No tienes permiso para esta acción.");
		}
		return next();
	}
	if (!req.user || req.user.role !== "creator") {
		return sendHttpError(req, res, 403, "Acceso restringido", "Solo el creador puede acceder a esta sección.");
	}
	next();
}

function requireStaff(req, res, next) {
	const capability = capabilityForRequest(req.method, req.path);
	if (capability) {
		if (!req.user || !hasCapability(req.user, capability)) {
			return sendHttpError(req, res, 403, "Acceso restringido", "No tienes permiso para esta acción.");
		}
		return next();
	}
	if (!req.user || !isStaffRole(req.user.role)) {
		return sendHttpError(req, res, 403, "Acceso restringido", "Solo administradores o moderadores.");
	}
	next();
}

function hasToolAccess(user, tool) {
	return !!user && hasCapability(user, `tools.${tool}`);
}

function requireTool(tool) {
	return (req, res, next) => {
		if (!hasToolAccess(req.user, tool)) {
			return sendHttpError(req, res, 403, "Acceso restringido", "No tienes acceso a esta herramienta.");
		}
		next();
	};
}

function requireReportsAccess(req, res, next) {
	if (!req.user || !hasCapability(req.user, "reports.access")) {
		return sendHttpError(req, res, 403, "Acceso restringido", "Solo diseño, pentest, QA y administración pueden ver los informes.");
	}
	next();
}

const CHAT_ERRORS = {
	disabled: "El chat está desactivado.",
	empty: "Escribe un mensaje.",
	too_long: "El mensaje es demasiado largo.",
	slow: "Espera unos segundos antes de enviar otro mensaje.",
	rate: "Has enviado demasiados mensajes. Espera un minuto.",
	forbidden: "No puedes borrar ese mensaje.",
	channel: "No tienes acceso a ese canal.",
	channel_required: "Indica el canal del mensaje.",
	notfound: "Ese mensaje ya no existe.",
	edit_window: "Ya no puedes editar este mensaje.",
	edit_forbidden: "No puedes editar el mensaje de otra persona.",
};

const FRIEND_ERRORS = {
	"invalid-user": "Usuario no válido.",
	"unavailable": "No se pudo completar la solicitud.",
	"already-friends": "Ya sois amigos.",
	pending: "Ya hay una solicitud pendiente.",
	limit: "Tienes demasiadas solicitudes pendientes.",
	notfound: "La solicitud o amistad ya no existe.",
	"not-friends": "Solo puedes hacer esto con amigos.",
};

function isChatModerator(user) {
	return !!user && hasCapability(user, "chat.moderate");
}

function chatOnlineCount() {
	return liveOnlineUsers().length;
}

let chatMetaCache = { at: 0, map: new Map() };

function chatUserMeta() {
	const now = Date.now();
	if (now - chatMetaCache.at < 5000) return chatMetaCache.map;
	const map = new Map();
	for (const entry of listUserChatMeta()) {
		map.set(String(entry.username).toLowerCase(), {
			role: entry.role,
			roles: entry.roles,
			icon: entry.icon,
		});
	}
	chatMetaCache = { at: now, map };
	return map;
}

function decorateChatChannels(channels, meta = chatUserMeta()) {
	for (const channel of channels) {
		if (channel.type !== "dm") continue;
		const peer = meta.get(
			String(channel.aliasTarget || channel.name || "").toLowerCase(),
		);
		if (!peer) continue;
		channel.icon = peer.icon || null;
		channel.role = peer.role || "user";
		channel.roles = peer.roles || [peer.role || "user"];
	}
	return channels;
}

function enrichChatMessage(message, user, meta) {
	const own =
		String(message.username).toLowerCase() ===
		String(user?.username || "").toLowerCase();
	const entry = meta.get(String(message.username).toLowerCase()) || {};
	const ownAndRecent =
		own && Date.now() - new Date(message.at).getTime() <= 15 * 60 * 1000;
	const moderator = isChatModerator(user);
	const bot =
		!!message.bot ||
		String(message.username || "").toLowerCase() === "soporte";
	const displayName =
		message.displayName ||
		(bot ? "Soporte" : getChatAlias(user?.username, message.username) || message.username);
	const replyTo = message.replyTo
		? {
				...message.replyTo,
				displayName:
					getChatAlias(user?.username, message.replyTo.username) ||
					message.replyTo.username,
			}
		: message.replyTo;
	return {
		...message,
		displayName,
		replyTo,
		role: bot ? "bot" : entry.role || "user",
		roles: bot ? ["bot"] : entry.roles || [entry.role || "user"],
		icon: entry.icon || null,
		bot,
		canDelete:
			!bot &&
			(hasCapability(user, "chat.delete.any") ||
				(own &&
					!!getSettings().chatAllowUserDelete &&
					hasCapability(user, "chat.delete.own"))),
		canEdit: !bot && ownAndRecent && hasCapability(user, "chat.edit.own"),
		canPin: !bot && hasCapability(user, "chat.pin"),
		seen: bot ? null : getChatSeen(message, user?.username),
	};
}

function wantsChatJson(req) {
	return (
		req.is("application/json") ||
		String(req.get("accept") || "").includes("application/json")
	);
}

// Protección CSRF: exige Origin válido en peticiones que cambian estado.
function sameOrigin(req, res, next) {
	const site = req.headers["sec-fetch-site"];
	if (site && site !== "same-origin" && site !== "none") {
		return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
	}
	const origin = req.headers.origin;
	if (!origin || origin === "null") {
		// Algunos navegadores no envían Origin en formularios same-origin,
		// especialmente si la página usa Referrer-Policy: no-referrer (como la
		// invitación, para no filtrar el token). Sec-Fetch-Site lo pone el
		// navegador y no puede falsificarse desde JavaScript.
		if (site === "same-origin") return next();
		const referer = req.headers.referer;
		if (referer) {
			try {
				const parsed = new URL(referer);
				const local =
					parsed.protocol === "http:" &&
					["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
				if ((parsed.protocol === "https:" || local) && parsed.host === req.headers.host) {
					return next();
				}
			} catch {}
		}
		return sendHttpError(req, res, 403, "Origen requerido", "Falta la cabecera de origen de la petición.");
	}
	try {
		const parsed = new URL(origin);
		const local =
			parsed.protocol === "http:" &&
			["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
		if (parsed.protocol !== "https:" && !local) {
			return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
		}
		if (parsed.host !== req.headers.host) {
			return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
		}
	} catch {
		return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
	}
	next();
}

// Para descargas GET: bloquea navegación cruzada si el navegador lo indica.
function sameSiteRequest(req, res, next) {
	const site = req.headers["sec-fetch-site"];
	if (site && site !== "same-origin" && site !== "none") {
		return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
	}
	const referer = req.headers.referer;
	if (referer) {
		try {
			if (new URL(referer).host !== req.headers.host) {
				return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
			}
		} catch {
			return sendHttpError(req, res, 403, "Origen no válido", "La petición no proviene del origen correcto.");
		}
	}
	next();
}

const blockFlashes = new Map(); // token -> { message, expires }

function createBlockFlash(message, username = "") {
	const token = crypto.randomBytes(18).toString("hex");
	blockFlashes.set(token, {
		message: String(message || "").slice(0, 500),
		username: String(username || "").slice(0, 64),
		expires: Date.now() + 24 * 60 * 60 * 1000,
	});
	return token;
}

const MFA_COOKIE = "__Host-pw_mfa";
const LEGACY_MFA_COOKIE = "pw_mfa";
const MFA_PENDING_MS = 10 * 60 * 1000;
const mfaPending = new Map();

function hashMfaToken(token) {
	return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function mfaCookie(req, token, maxAge = MFA_PENDING_MS / 1000) {
	const secure = isSecureRequest(req);
	const name = secure ? MFA_COOKIE : LEGACY_MFA_COOKIE;
	return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function clearMfaCookie(req) {
	const secure = isSecureRequest(req);
	const suffix = secure ? "; Secure" : "";
	return [
		`${MFA_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${suffix}`,
		`${LEGACY_MFA_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${suffix}`,
	];
}

function createMfaPending(req, username, next) {
	const token = crypto.randomBytes(32).toString("hex");
	mfaPending.set(hashMfaToken(token), {
		username,
		next: safeNext(next),
		ip: clientIp(req),
		userAgent: clientUa(req),
		attempts: 0,
		expires: Date.now() + MFA_PENDING_MS,
	});
	return token;
}

function readMfaPending(req) {
	const cookies = {};
	for (const part of String(req.headers.cookie || "").split(";")) {
		const [key, ...rest] = part.trim().split("=");
		if (key) cookies[key] = rest.join("=");
	}
	const token = cookies[MFA_COOKIE] || cookies[LEGACY_MFA_COOKIE];
	if (!token) return null;
	const key = hashMfaToken(token);
	const entry = mfaPending.get(key);
	if (!entry) return null;
	if (entry.expires <= Date.now()) {
		mfaPending.delete(key);
		return null;
	}
	if (entry.ip !== clientIp(req) || entry.userAgent !== clientUa(req)) {
		mfaPending.delete(key);
		return null;
	}
	return { token, key, entry };
}

function destroyMfaPending(req) {
	const pending = readMfaPending(req);
	if (pending) mfaPending.delete(pending.key);
	return pending;
}

setInterval(() => {
	const now = Date.now();
	for (const [key, entry] of mfaPending) {
		if (entry.expires <= now) mfaPending.delete(key);
	}
}, 5 * 60 * 1000).unref();

/* ------------------------- conexiones Wisp activas ------------------------- */

const wispConnections = new Map(); // sessionId -> Set<{ username, socket }>
const chatUploadBuckets = new Map(); // username:ip -> [timestamps]
const chatTyping = new Map(); // channelId -> Map(lowerUsername -> { name, at })
const reportBuckets = new Map(); // username -> [timestamps]
const gameScoreBuckets = new Map(); // username:game -> [timestamps]
const vaultBuckets = new Map(); // username -> [timestamps]

function allowVault(username) {
	const key = String(username || "").toLowerCase();
	const now = Date.now();
	const bucket = (vaultBuckets.get(key) || []).filter((at) => now - at < 60_000);
	if (bucket.length >= 120) {
		vaultBuckets.set(key, bucket);
		return false;
	}
	bucket.push(now);
	vaultBuckets.set(key, bucket);
	return true;
}

function allowReport(username) {
	const key = String(username || "").toLowerCase();
	const now = Date.now();
	const bucket = (reportBuckets.get(key) || []).filter((at) => now - at < 60 * 60 * 1000);
	if (bucket.length >= 10) {
		reportBuckets.set(key, bucket);
		return false;
	}
	bucket.push(now);
	reportBuckets.set(key, bucket);
	return true;
}

function allowGameScore(username, gameId) {
	const key = `${String(username || "").toLowerCase()}:${String(gameId || "")}`;
	const now = Date.now();
	const bucket = (gameScoreBuckets.get(key) || []).filter((at) => now - at < 60 * 60 * 1000);
	if (bucket.length >= 120 || (bucket.length && now - bucket[bucket.length - 1] < 2000)) {
		gameScoreBuckets.set(key, bucket);
		return false;
	}
	bucket.push(now);
	gameScoreBuckets.set(key, bucket);
	return true;
}

function noteChatTyping(channelId, username) {
	const key = String(channelId || "general");
	let map = chatTyping.get(key);
	if (!map) {
		map = new Map();
		chatTyping.set(key, map);
	}
	map.set(String(username || "").toLowerCase(), {
		name: String(username || ""),
		at: Date.now(),
	});
	if (map.size > 500) {
		for (const [name, entry] of map) {
			if (Date.now() - entry.at > 6000) map.delete(name);
		}
	}
}

function typingUsers(channelId, exclude) {
	const map = chatTyping.get(String(channelId || "general"));
	if (!map) return [];
	const lower = String(exclude || "").toLowerCase();
	const now = Date.now();
	const names = [];
	for (const [key, entry] of map) {
		if (now - entry.at > 6000) {
			map.delete(key);
			continue;
		}
		if (key !== lower) names.push(entry.name);
	}
	return names.slice(0, 5);
}

function allowChatUpload(username, ip) {
	const key = `${String(username || "").toLowerCase()}:${ip || ""}`;
	const now = Date.now();
	const max = Math.max(1, Number(getSettings().chatUploadMaxPerMinute) || 6);
	const bucket = (chatUploadBuckets.get(key) || []).filter((at) => now - at < 60_000);
	if (bucket.length >= max) {
		chatUploadBuckets.set(key, bucket);
		return false;
	}
	bucket.push(now);
	chatUploadBuckets.set(key, bucket);
	if (chatUploadBuckets.size > 5000) {
		for (const [entry, values] of chatUploadBuckets) {
			if (!values.some((at) => now - at < 60_000)) chatUploadBuckets.delete(entry);
		}
	}
	return true;
}

function trackWisp(sessionId, username, socket, device = "") {
	let set = wispConnections.get(sessionId);
	if (!set) {
		set = new Set();
		wispConnections.set(sessionId, set);
	}
	const entry = { username, socket, device };
	set.add(entry);
	const key = wispUserKey(username);
	wispUserConnections.set(key, (wispUserConnections.get(key) || 0) + 1);
	socket.on("close", () => {
		set.delete(entry);
		if (!set.size) wispConnections.delete(sessionId);
		const next = (wispUserConnections.get(key) || 0) - 1;
		if (next > 0) wispUserConnections.set(key, next);
		else wispUserConnections.delete(key);
	});
}

function trackEagler(sessionId, username, socket, kind = "", device = "") {
	let set = eaglerConnections.get(sessionId);
	if (!set) {
		set = new Set();
		eaglerConnections.set(sessionId, set);
	}
	const entry = { username, socket, kind, device };
	set.add(entry);
	socket.on("close", () => {
		set.delete(entry);
		if (!set.size) eaglerConnections.delete(sessionId);
	});
}

function closeSessionConnections(sessionId) {
	const set = wispConnections.get(sessionId);
	if (set) {
		for (const { socket } of set) {
			try {
				socket.destroy();
			} catch {}
		}
		wispConnections.delete(sessionId);
	}
	const eaglerSet = eaglerConnections.get(sessionId);
	if (eaglerSet) {
		for (const { socket } of eaglerSet) {
			try {
				socket.destroy();
			} catch {}
		}
		eaglerConnections.delete(sessionId);
	}
	// La sesión revocada tampoco conserva sus streams SSE de presencia ni
	// las vigilancias de pantalla de su usuario objetivo.
	for (const [key, entries] of [...sessionStreams]) {
		for (const entry of [...entries]) {
			if (entry.sessionId !== sessionId) continue;
			try {
				sendSessionEnd(entry.res, "revoked");
			} catch {}
			try {
				entry.res.end();
			} catch {}
			entries.delete(entry);
		}
		if (!entries.size) sessionStreams.delete(key);
	}
}

const sessionStreams = new Map();

function registerSessionStream(username, sessionId, res) {
	const key = String(username).toLowerCase();
	let set = sessionStreams.get(key);
	if (!set) {
		set = new Set();
		sessionStreams.set(key, set);
	}
	const entry = { key, sessionId, res };
	set.add(entry);
	schedulePresenceBroadcast();
	return entry;
}

function removeSessionStream(entry) {
	const set = sessionStreams.get(entry.key);
	if (!set) return;
	set.delete(entry);
	if (!set.size) sessionStreams.delete(entry.key);
	schedulePresenceBroadcast();
}

function sendUserEvent(username, event, data) {
	const key = String(username || "").toLowerCase();
	const set = sessionStreams.get(key);
	if (!set) return 0;
	const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
	let count = 0;
	for (const entry of [...set]) {
		try {
			if (entry.res.writableEnded) throw new Error("closed");
			entry.res.write(frame);
			count += 1;
		} catch {
			try {
				entry.res.end();
			} catch {}
			set.delete(entry);
		}
	}
	if (!set.size) sessionStreams.delete(key);
	return count;
}

const SCREEN_WATCH_OFFLINE_MS = 20_000;
const SCREEN_PRESENCE_TTL_MS = 20_000;
const screenWatches = new Map();
const screenPresence = new Map();

function canModerateScreens(user) {
	if (!user) return false;
	return (
		hasCapability(user, "screen.view") ||
		hasCapability(user, "screen.watch") ||
		hasCapability(user, "screen.control")
	);
}

function screenRank(user) {
	if (!user) return 0;
	const roles =
		Array.isArray(user.roles) && user.roles.length ? user.roles : [user.role || "user"];
	return roleLevel(highestRole(roles));
}

function canViewScreenTarget(viewer, target) {
	if (!viewer || !target || !canModerateScreens(viewer)) return false;
	if (viewer.effectivelyBlocked || target.effectivelyBlocked) return false;
	return screenRank(viewer) > screenRank(target);
}

function stopScreenWatchesForUser(username, reason = "revoked") {
	const key = String(username || "").toLowerCase();
	if (!key) return 0;
	let count = 0;
	for (const watch of [...screenWatches.values()]) {
		if (
			String(watch.from || "").toLowerCase() === key ||
			String(watch.to || "").toLowerCase() === key
		) {
			if (stopScreenWatch(watch.watchId, { notifyTarget: true, notifyCreator: true, reason })) count++;
		}
	}
	return count;
}

function canModerateScreenRequest(req) {
	const user = req.user ? getUser(req.user.username) || req.user : null;
	if (!user) return false;
	const key = capabilityForRequest(req.method, req.path);
	if (key && key.startsWith("screen.")) return hasCapability(user, key);
	return canModerateScreens(user);
}

const SCREEN_PRESENCE_MAX_TABS = 16;

function touchScreenPresence(username, clientId = "tab", now = Date.now()) {
	const key = String(username || "").toLowerCase();
	if (!key) return;
	const id = String(clientId || "tab").slice(0, 80) || "tab";
	let tabs = screenPresence.get(key);
	const isNew = !tabs || !tabs.has(id);
	if (!tabs) {
		tabs = new Map();
		screenPresence.set(key, tabs);
	}
	for (const [tabId, at] of tabs) {
		if (now - Number(at || 0) > SCREEN_PRESENCE_TTL_MS) tabs.delete(tabId);
	}
	// Tope de pestañas por usuario: sin él, IDs inventados agotan memoria.
	if (isNew && tabs.size >= SCREEN_PRESENCE_MAX_TABS) return;
	tabs.set(id, now);
	if (!tabs.size) screenPresence.delete(key);
	if (isNew) schedulePresenceBroadcast();
}

function leaveScreenPresence(username, clientId = "", now = Date.now()) {
	const key = String(username || "").toLowerCase();
	const tabs = screenPresence.get(key);
	if (!tabs) return;
	const id = String(clientId || "").slice(0, 80);
	const had = id ? tabs.has(id) : tabs.size > 0;
	if (id) tabs.delete(id);
	else tabs.clear();
	for (const [tabId, at] of tabs) {
		if (now - Number(at || 0) > SCREEN_PRESENCE_TTL_MS) tabs.delete(tabId);
	}
	if (!tabs.size) screenPresence.delete(key);
	if (had) schedulePresenceBroadcast();
}

function isScreenTargetOnline(username, now = Date.now()) {
	const key = String(username || "").toLowerCase();
	if (!key) return false;
	if (sessionStreams.has(key)) return true;
	const tabs = screenPresence.get(key);
	if (!tabs || !tabs.size) return false;
	let online = false;
	for (const [tabId, at] of tabs) {
		if (now - Number(at || 0) <= SCREEN_PRESENCE_TTL_MS) online = true;
		else tabs.delete(tabId);
	}
	if (!tabs.size) screenPresence.delete(key);
	return online;
}

function activeScreenWatchFor(username) {
	const key = String(username || "").toLowerCase();
	let latest = null;
	for (const watch of screenWatches.values()) {
		if (String(watch.to || "").toLowerCase() !== key) continue;
		if (!latest || Number(watch.createdAt || 0) > Number(latest.createdAt || 0)) {
			latest = watch;
		}
	}
	return latest;
}

function stopScreenWatch(watchId, { notifyTarget = true, notifyCreator = false, reason = "stopped" } = {}) {
	const watch = screenWatches.get(String(watchId || ""));
	if (!watch) return false;
	screenWatches.delete(watch.watchId);
	if (notifyTarget) {
		sendUserEvent(watch.to, "screen-watch-stop", { watchId: watch.watchId, reason });
	}
	if (notifyCreator) {
		sendUserEvent(watch.from, "screen-watch-ended", { watchId: watch.watchId, reason });
	}
	return true;
}

function closeOldScreenWatches(creatorName) {
	const key = String(creatorName || "").toLowerCase();
	for (const watch of [...screenWatches.values()]) {
		if (String(watch.from || "").toLowerCase() !== key) continue;
		stopScreenWatch(watch.watchId, { notifyTarget: true, notifyCreator: false, reason: "replaced" });
	}
}

function pruneScreenWatches(now = Date.now()) {
	for (const watch of [...screenWatches.values()]) {
		const viewer = getUser(watch.from);
		const target = getUser(watch.to);
		if (!viewer || !target || !canViewScreenTarget(viewer, target)) {
			stopScreenWatch(watch.watchId, {
				notifyTarget: true,
				notifyCreator: true,
				reason: "forbidden",
			});
			continue;
		}
		if (sessionsForUser(watch.to).length === 0) {
			stopScreenWatch(watch.watchId, { notifyTarget: false, notifyCreator: true, reason: "revoked" });
			continue;
		}
		const online = isScreenTargetOnline(watch.to, now);
		const seen = Math.max(watch.lastSeen || 0, watch.lastFrameAt || 0, watch.createdAt || 0);
		if (!online && now - seen > SCREEN_WATCH_OFFLINE_MS) {
			stopScreenWatch(watch.watchId, { notifyTarget: false, notifyCreator: true, reason: "offline" });
		}
	}
	for (const [key, tabs] of [...screenPresence]) {
		for (const [tabId, at] of [...tabs]) {
			if (now - Number(at || 0) > SCREEN_PRESENCE_TTL_MS) tabs.delete(tabId);
		}
		if (!tabs.size) screenPresence.delete(key);
	}
}

function onlineModerationUsers(excludeName, viewerUser = null) {
	const exclude = String(excludeName || "").toLowerCase();
	const viewer = viewerUser || getUser(excludeName);
	const names = new Map();
	const add = (key) => {
		if (!key || key === exclude) return;
		const user = getUser(key);
		if (!user || user.effectivelyBlocked) return;
		if (viewer && !canViewScreenTarget(viewer, user)) return;
		names.set(String(user.username).toLowerCase(), user.username);
	};
	for (const key of sessionStreams.keys()) add(key);
	for (const key of screenPresence.keys()) {
		if (isScreenTargetOnline(key)) add(key);
	}
	return [...names.values()].sort((a, b) => a.localeCompare(b, "es"));
}

// Presencia en vivo: conexiones SSE abiertas, latidos de presencia recientes
// y actividad real de los últimos 30 s. Es lo que usan "En línea" y Vigilancia.
function liveOnlineUsers(now = Date.now()) {
	const names = new Map();
	const add = (name) => {
		const key = String(name || "").toLowerCase();
		if (!key) return;
		const user = getUser(key);
		if (!user || user.effectivelyBlocked) return;
		names.set(key, user.username);
	};
	for (const key of sessionStreams.keys()) add(key);
	for (const [key, tabs] of screenPresence) {
		for (const at of tabs.values()) {
			if (now - Number(at || 0) <= SCREEN_PRESENCE_TTL_MS) {
				add(key);
				break;
			}
		}
	}
	for (const session of listSessions()) {
		const seen = new Date(session.lastActiveAt || session.lastSeenAt).getTime();
		if (Number.isFinite(seen) && now - seen <= 30_000) add(session.username);
	}
	return [...names.values()].sort((a, b) => a.localeCompare(b, "es"));
}

function isUserLiveOnline(username, now = Date.now()) {
	const key = String(username || "").toLowerCase();
	if (!key) return false;
	const set = sessionStreams.get(key);
	if (set && set.size) return true;
	const tabs = screenPresence.get(key);
	if (tabs) {
		for (const at of tabs.values()) {
			if (now - Number(at || 0) <= SCREEN_PRESENCE_TTL_MS) return true;
		}
	}
	for (const session of sessionsForUser(username)) {
		const seen = new Date(session.lastActiveAt || session.lastSeenAt).getTime();
		if (Number.isFinite(seen) && now - seen <= 30_000) return true;
	}
	return false;
}

let presenceBroadcastTimer = null;
function schedulePresenceBroadcast() {
	if (presenceBroadcastTimer) return;
	presenceBroadcastTimer = setTimeout(() => {
		presenceBroadcastTimer = null;
		const frame = `event: presence-update\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`;
		for (const set of [...sessionStreams.values()]) {
			for (const entry of [...set]) {
				try {
					if (entry.res.writableEnded) throw new Error("closed");
					entry.res.write(frame);
				} catch {
					try {
						entry.res.end();
					} catch {}
					set.delete(entry);
				}
			}
		}
	}, 100);
	presenceBroadcastTimer.unref?.();
}

const screenControlBuckets = new Map();

function screenControlRateOk(username) {
	const key = String(username || "").toLowerCase();
	const now = Date.now();
	const bucket = (screenControlBuckets.get(key) || []).filter((at) => now - at < 60_000);
	if (bucket.length >= 1_500) return false;
	bucket.push(now);
	screenControlBuckets.set(key, bucket);
	return true;
}

const screenWatchTimer = setInterval(() => pruneScreenWatches(), 10_000);
if (screenWatchTimer.unref) screenWatchTimer.unref();

function sendSessionEnd(res, reason) {
	try {
		res.write(`event: session-end\ndata: ${JSON.stringify({ reason })}\n\n`);
		res.end();
		return true;
	} catch {
		try {
			res.end();
		} catch {}
		return false;
	}
}

function notifyUserLogout(username, reason = "forced") {
	const key = String(username).toLowerCase();
	const set = sessionStreams.get(key);
	if (!set) return 0;
	let count = 0;
	for (const entry of [...set]) {
		if (sendSessionEnd(entry.res, reason)) count++;
		set.delete(entry);
	}
	sessionStreams.delete(key);
	return count;
}

function notifySessionLogout(sessionId, reason = "revoked") {
	let count = 0;
	for (const [key, set] of [...sessionStreams]) {
		for (const entry of [...set]) {
			if (entry.sessionId !== sessionId) continue;
			if (sendSessionEnd(entry.res, reason)) count++;
			set.delete(entry);
		}
		if (!set.size) sessionStreams.delete(key);
	}
	return count;
}

function closeUserConnections(username, exceptSessionId = "") {
	const wanted = String(username).toLowerCase();
	for (const map of [wispConnections, eaglerConnections]) {
		for (const [id, set] of map) {
			if (exceptSessionId && id === exceptSessionId) continue;
			let hasUser = false;
			for (const entry of set) {
				if (String(entry.username || "").toLowerCase() === wanted) hasUser = true;
			}
			if (!hasUser) continue;
			for (const { socket } of set) {
				try {
					socket.destroy();
				} catch {}
			}
			map.delete(id);
		}
	}
	stopScreenWatchesForUser(username);
}

const scheduledActive = { maintenance: null, quarantine: null };

function applySchedules() {
	for (const type of ["maintenance", "quarantine"]) {
		const job = activeJob(type);
		if (job && scheduledActive[type] !== job.id) {
			const patch =
				type === "maintenance"
					? {
							maintenanceMode: true,
							maintenanceMessage:
								job.message || getSettings().maintenanceMessage,
						}
					: {
							quarantineMode: true,
							quarantineMessage:
								job.message || getSettings().quarantineMessage,
						};
			const result = saveSettings(patch);
			if (!result.error) {
				closeNonAdminConnections();
				scheduledActive[type] = job.id;
				addAudit({
					actor: "sistema",
					action: `${type}.schedule.start`,
					target: job.id,
					detail: `${job.start} → ${job.end}`,
				});
			}
		} else if (!job && scheduledActive[type]) {
			const result = saveSettings(
				type === "maintenance"
					? { maintenanceMode: false }
					: { quarantineMode: false },
			);
			if (!result.error) {
				scheduledActive[type] = null;
				addAudit({
					actor: "sistema",
					action: `${type}.schedule.end`,
					target: "",
					detail: "",
				});
			}
		}
	}
}

function closeConnectionsForDevice(device) {
	if (!device) return;
	for (const map of [wispConnections, eaglerConnections]) {
		for (const [id, set] of [...map]) {
			for (const entry of [...set]) {
				if (entry.device !== device) continue;
				try {
					entry.socket.destroy();
				} catch {}
			}
		}
	}
}

function closeConnectionsForIp(ip) {
	const wanted = normalizeIp(ip || "");
	if (!wanted) return;
	for (const session of listSessions()) {
		if (normalizeIp(session.ip || "") === wanted) closeSessionConnections(session.id);
	}
}

function closeStaffConnections({ onlyWithoutMfa = false } = {}) {
	for (const map of [wispConnections, eaglerConnections]) {
		for (const [id, set] of [...map]) {
			let close = false;
			for (const entry of set) {
				const user = getUser(entry.username);
				if (!user || !isStaffRole(user.role)) continue;
				if (onlyWithoutMfa && isMfaEnabled(entry.username)) continue;
				close = true;
			}
			if (!close) continue;
			for (const { socket } of set) {
				try {
					socket.destroy();
				} catch {}
			}
			map.delete(id);
		}
	}
}

function closeNonAdminConnections() {
	const settings = getSettings();
	for (const map of [wispConnections, eaglerConnections]) {
		for (const [id, set] of map) {
			let keep = true;
			for (const entry of set) {
				const user = getUser(entry.username);
				if (!user || !isAdminRole(user.role) || user.effectivelyBlocked) keep = false;
			}
			if (keep) continue;
			for (const { socket } of set) {
				try {
					socket.destroy();
				} catch {}
			}
			map.delete(id);
		}
	}
	// El personal afectado por cuarentena/mantenimiento no conserva vigilancias.
	for (const watch of [...screenWatches.values()]) {
		const viewer = getUser(watch.from);
		if (!viewer || viewer.effectivelyBlocked || !isAdminRole(viewer.role)) {
			if (settings.quarantineMode || settings.maintenanceMode) {
				stopScreenWatch(watch.watchId, { notifyTarget: true, notifyCreator: true, reason: "blocked" });
			}
		}
	}
}
const LOGIN_ERRORS = {
	1: "Usuario o contraseña incorrectos.",
	password: "La contraseña no es correcta.",
	rate: "Demasiados intentos fallidos. Espera unos minutos.",
	blocked: "Esta cuenta está bloqueada. Contacta con el administrador.",
	temporary: "Esta cuenta está bloqueada temporalmente. Contacta con el administrador.",
	maintenance: "El proxy está en mantenimiento. Solo los administradores pueden entrar.",
	mfa: "El código de verificación no es válido o ha caducado. Vuelve a iniciar sesión.",
	token: "Tu token de acceso ha caducado o fue revocado. Vuelve a iniciar sesión.",
};

const SESSION_END_NOTICES = {
	forced: "Un administrador ha cerrado tu sesión.",
	revoked: "Un administrador ha cerrado esta sesión.",
	blocked: "Tu cuenta ha sido bloqueada. Contacta con un administrador.",
	banned: "Tu cuenta ha sido bloqueada por seguridad. Contacta con un administrador.",
	deleted: "Tu cuenta ya no está disponible.",
	password: "Un administrador ha cambiado tu contraseña. Vuelve a iniciar sesión.",
	expired: "Tu sesión ha caducado. Vuelve a iniciar sesión.",
};

const CSRF_COOKIE = "pw_csrf";
const HOST_CSRF_COOKIE = "__Host-pw_csrf";
const ACCESS_COOKIE = "__Host-pw_access";
const LEGACY_ACCESS_COOKIE = "pw_access";

function cookieValue(req, name) {
	for (const part of String(req.headers.cookie || "").split(";")) {
		const index = part.indexOf("=");
		if (index < 0) continue;
		if (part.slice(0, index).trim() === name) {
			try {
				return decodeURIComponent(part.slice(index + 1).trim());
			} catch {
				return part.slice(index + 1).trim();
			}
		}
	}
	return "";
}

function accessCookie(req, token, expires) {
	const secure = isSecureRequest(req);
	const maxAge = Math.max(
		0,
		Math.floor(((Number(expires) || Date.now() + 24 * 60 * 60 * 1000) - Date.now()) / 1000),
	);
	const name = secure ? ACCESS_COOKIE : LEGACY_ACCESS_COOKIE;
	return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function clearAccessCookie(req) {
	const secure = isSecureRequest(req);
	const suffix = secure ? "; Secure" : "";
	return [
		`${ACCESS_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${suffix}`,
		`${LEGACY_ACCESS_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${suffix}`,
	];
}

function accessCookieValue(req) {
	const secure = isSecureRequest(req);
	return cookieValue(req, secure ? ACCESS_COOKIE : LEGACY_ACCESS_COOKIE) || cookieValue(req, LEGACY_ACCESS_COOKIE);
}

function accessTokenFromQuery(req) {
	const value = req.query?.t;
	return typeof value === "string" ? value : Array.isArray(value) ? String(value[0] || "") : "";
}

function withAccessToken(url, token) {
	try {
		const parsed = new URL(String(url || "/"), "http://internal");
		// No pisamos un ?t= que ya forme parte de la URL de destino.
		if (!parsed.searchParams.has("t")) parsed.searchParams.set("t", token);
		return parsed.pathname + parsed.search + parsed.hash;
	} catch {
		return url;
	}
}

function stripAccessToken(url) {
	try {
		const parsed = new URL(String(url || "/"), "http://internal");
		parsed.searchParams.delete("t");
		return parsed.pathname + parsed.search + parsed.hash;
	} catch {
		return url;
	}
}

function accessTokenFromRequest(req) {
	const cookie = accessCookieValue(req);
	if (cookie) return { raw: cookie, source: "cookie" };
	const query = accessTokenFromQuery(req);
	if (query) return { raw: query, source: "query" };
	return { raw: "", source: "" };
}

function ensureCsrf(req, res) {
	let token = cookieValue(req, HOST_CSRF_COOKIE) || cookieValue(req, CSRF_COOKIE);
	if (!/^[a-f0-9]{48}$/.test(token)) {
		token = crypto.randomBytes(24).toString("hex");
		const secure = isSecureRequest(req);
		const name = secure ? HOST_CSRF_COOKIE : CSRF_COOKIE;
		const cookie = `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${secure ? "; Secure" : ""}`;
		try {
			res.append("Set-Cookie", cookie);
		} catch {
			res.setHeader("Set-Cookie", cookie);
		}
	}
	return token;
}

function validCsrfValue(req, provided) {
	const token = cookieValue(req, HOST_CSRF_COOKIE) || cookieValue(req, CSRF_COOKIE);
	const value = String(provided || "");
	if (!/^[a-f0-9]{48}$/.test(token) || !/^[a-f0-9]{48}$/.test(value)) return false;
	return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(value));
}

function validCsrf(req) {
	return validCsrfValue(req, req.body?.csrf);
}

function validCsrfHeader(req) {
	return validCsrfValue(req, req.headers["x-csrf-token"]);
}

const ACCOUNT_ERRORS = {
	icon: "No se pudo eliminar el icono.",
	current: "La contraseña actual no es correcta.",
	match: "Las contraseñas nuevas no coinciden.",
	short: "La nueva contraseña debe tener entre 8 y 128 caracteres.",
	same: "La nueva contraseña debe ser distinta de la actual.",
	disabled: "El administrador ha desactivado el cambio de contraseña.",
	notfound: "La sesión ya no existe.",
	"mfa-code": "El código MFA no es válido.",
	mfa: "No se pudo iniciar la activación de MFA.",
	"mfa-enabled": "MFA ya está activada en esta cuenta.",
};

const ADMIN_ERRORS = {
	self: "No puedes eliminarte ni quitarte el rol de administrador a ti mismo.",
	"self-block": "No puedes bloquear tu propia cuenta.",
	"self-logout": "Usa “Salir” para cerrar tu propia sesión.",
	exists: "Ese usuario ya existe.",
	"invalid-user": "Usuario no válido: de 3 a 32 caracteres (letras, números, punto, guion o guion bajo).",
	"invalid-password": "La contraseña debe tener entre 8 y 128 caracteres.",
	"invalid-role": "Rol no válido.",
	"role-conflict": "Un usuario no puede ser moderador y administrador a la vez.",
	"invalid-date": "La fecha de bloqueo no es válida o ya ha pasado.",
	"invalid-schedule": "Horario no válido: elige al menos un día y horas correctas.",
	notfound: "Usuario no encontrado.",
	"last-admin": "Debe quedar al menos un administrador activo.",
	"group-invalid": "El nombre del grupo no es válido (máx. 40 caracteres).",
	"group-exists": "Ya existe un grupo con ese nombre.",
	"group-limit": "Has alcanzado el máximo de grupos.",
	"group-notfound": "Ese grupo ya no existe.",
	"group-forbidden": "No tienes permisos para gestionar ese grupo.",
	"schedule-invalid": "El horario del grupo no es válido.",
	"limit-invalid": "Alguno de los límites del grupo no es válido.",
	"sites-invalid": "Revisa los sitios: hay alguna entrada no válida.",
	"bulk-invalid": "Acción masiva no válida.",
	"bulk-empty": "Selecciona al menos un usuario.",
	"creator-protected": "La cuenta del creador está protegida y no puede modificarse.",
	protected: "La cuenta del creador está protegida y no puede modificarse.",
	forbidden: "No tienes permisos sobre un administrador.",
};

const ADMIN_OK = {
	created: "Usuario creado.",
	deleted: "Usuario eliminado.",
	reset: "Contraseña actualizada.",
	"mfa-reset": "MFA restablecida.",
	role: "Rol actualizado.",
	blocked: "Cuenta bloqueada permanentemente.",
	unblocked: "Cuenta desbloqueada.",
	tempblocked: "Cuenta bloqueada temporalmente.",
	tempcleared: "Bloqueo temporal retirado.",
	logout: "Usuario expulsado: sesiones y pestañas cerradas al instante.",
	"group-created": "Grupo creado.",
	"group-deleted": "Grupo eliminado. Sus usuarios han quedado sin grupo.",
	group: "Grupo del usuario actualizado.",
	rules: "Reglas del grupo guardadas.",
	notes: "Notas guardadas.",
	blockmessage: "Mensaje de bloqueo guardado.",
	sites: "Sitios del usuario actualizados.",
	schedule: "Horario actualizado.",
	mustchange: "Se exigirá cambio de contraseña en el próximo acceso.",
	mustchange_off: "Ya no se exigirá cambio de contraseña.",
	revoked: "Sesión cerrada.",
	saved: "Ajustes guardados.",
	reset_settings: "Ajustes restablecidos.",
	chat_cleared: "Chat vaciado.",
	adblock: "Lista de anuncios actualizada.",
	backup: "Copia de seguridad creada.",
};

/* --------------------------- rutas públicas --------------------------- */

app.get("/healthz", (req, res) => res.type("text/plain").send("ok"));

app.get("/api/internal/presence", (req, res) => {
	res.set("Cache-Control", "no-store, no-cache, must-revalidate");
	if (!isInternalLoopback(req) || !isInternalAuthorized(req)) {
		return res.status(403).json({ error: "forbidden" });
	}
	const onlineUsers = liveOnlineUsers();
	const liveSessionIds = new Set();
	for (const set of sessionStreams.values()) {
		for (const entry of set) {
			if (entry.sessionId) liveSessionIds.add(entry.sessionId);
		}
	}
	let activeSessions = liveSessionIds.size;
	for (const name of onlineUsers) {
		if (!sessionStreams.has(String(name).toLowerCase())) activeSessions += 1;
	}
	res.json({
		generatedAt: new Date().toISOString(),
		onlineUsers,
		onlineCount: onlineUsers.length,
		activeSessions,
	});
});

app.get("/robots.txt", (req, res) => {
	res.type("text/plain").send("User-agent: *\nDisallow: /\n");
});

app.get("/.well-known/security.txt", (req, res) => {
	res.type("text/plain").send(
		[
			"Contact: https://github.com/ericsnet/scramjet-web-proxy/security/advisories/new",
			"Preferred-Languages: es, en",
			"Canonical: https://raspi-eric.tail41ccf3.ts.net:8443/.well-known/security.txt",
			"Expires: 2027-11-24T00:00:00Z",
			"",
		].join("\n"),
	);
});

app.get("/favicon.png", (req, res) => {
	res.set("Cache-Control", "public, max-age=86400");
	res.type("image/png").sendFile(path.join(__dirname, "public/favicon.png"));
});

app.get("/apple-touch-icon.png", (req, res) => {
	res.set("Cache-Control", "public, max-age=86400");
	res.type("image/png").sendFile(path.join(__dirname, "public/apple-touch-icon.png"));
});

app.get(["/favicon.svg", "/favicon.ico"], (req, res) => res.redirect(302, "/favicon.png"));

app.get("/manifest.webmanifest", (req, res) => {
	res.set("Cache-Control", "no-cache");
	res.type("application/manifest+json").sendFile(path.join(__dirname, "public/manifest.webmanifest"));
});

app.get(["/icon-192.png", "/icon-512.png"], (req, res) => {
	const name = req.path.includes("512") ? "icon-512.png" : "icon-192.png";
	res.set("Cache-Control", "public, max-age=86400");
	res.type("image/png").sendFile(path.join(__dirname, "public", name));
});

app.get("/page-i18n.js", (req, res) => {
	setAssetCacheHeaders(req, res, "public, max-age=3600");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/page-i18n.js"));
});

app.get("/global-search.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-store, no-cache, must-revalidate");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/global-search.js"));
});

app.get("/api/config", requireAuth, (req, res) => {
	const settings = getSettings();
	const session = getSession(req);
	const payload = {
		landingTitle: settings.landingTitle,
		landingSubtitle: settings.landingSubtitle,
		quickLinks: settings.quickLinks,
		defaultSearchEngine: settings.defaultSearchEngine,
		maintenanceMode: settings.maintenanceMode,
		maintenanceMessage: settings.maintenanceMessage,
		features: Object.fromEntries(
			Object.entries(FEATURE_KEYS).map(([name, key]) => [name, settings[key] !== false]),
		),
	};
	if (session) {
		payload.blockedSites = settings.blockedSites || [];
		payload.allowedSites = settings.allowedSites || [];
		payload.accessMode = settings.accessMode;
	}
	res.set("Cache-Control", "no-store");
	res.json(payload);
});

app.post("/api/usage", requireAuth, sameOrigin, (req, res) => {
	if (!usageEnabledFor(req.user)) return res.set("Cache-Control", "no-store").status(204).end();
	const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 40) : [];
	recordUsage({
		user: req.user,
		role: req.user.role,
		page: req.body?.page,
		view: req.body?.view === true,
		events,
	});
	res.set("Cache-Control", "no-store").status(204).end();
});

app.get("/api/shortcuts", requireAuth, (req, res) => {
	const user = getUser(req.user.username);
	const enabled = usageEnabledFor(req.user);
	const items = resolveShortcuts({
		user,
		pins: user?.shortcuts || [],
		affinity: enabled ? affinityFor(req.user.username, 8) : [],
	});
	res.set("Cache-Control", "no-store");
	res.json({ items, pins: user?.shortcuts || [], enabled });
});

app.get("/api/usage/affinity", requireAuth, (req, res) => {
	const enabled = usageEnabledFor(req.user);
	res.set("Cache-Control", "no-store");
	res.json({
		enabled,
		events: enabled ? userUsageEvents(req.user.username) : 0,
		top: enabled ? affinityFor(req.user.username, 8) : [],
	});
});

app.get("/metrics", (req, res) => {
	const settings = getSettings();
	const token = settings.metricsToken;
	if (!token) return res.status(404).end();
	const provided =
		String(req.query.token || "") ||
		String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
	const a = crypto.createHash("sha256").update(String(provided)).digest();
	const b = crypto.createHash("sha256").update(String(token)).digest();
	if (!crypto.timingSafeEqual(a, b)) return res.status(404).end();

	const snap = metricsSnapshot();
	let wisp = 0;
	for (const set of wispConnections.values()) wisp += set.size;
	const lines = [
		`webproxy_uptime_seconds ${Math.floor(process.uptime())}`,
		`webproxy_users_total ${listUsers().length}`,
		`webproxy_sessions_active ${sessionCount()}`,
		`webproxy_activity_entries ${exportActivity().length}`,
		`webproxy_audit_events ${auditCount()}`,
		`webproxy_backups_total ${backupCount()}`,
		`webproxy_wisp_connections ${wisp}`,
		`webproxy_blocked_sites ${(settings.blockedSites || []).length}`,
		`webproxy_allowed_sites ${(settings.allowedSites || []).length}`,
		`webproxy_memory_rss_bytes ${process.memoryUsage().rss}`,
		...Object.entries(snap).map(([name, value]) => `webproxy_${name} ${value}`),
	];
	res.type("text/plain; version=0.0.4; charset=utf-8").send(lines.join("\n") + "\n");
});

app.get("/api/lang", (req, res) => {
	const settings = getSettings();
	const session = getSession(req);
	const user = session ? getUser(session.username) : null;
	let cookieLang = "";
	for (const part of String(req.headers.cookie || "").split(";")) {
		const [key, value] = part.trim().split("=");
		if (key === "pw_lang") cookieLang = decodeURIComponent(value || "");
	}
	const lang = user?.lang || cookieLang || settings.language || "es";
	res.set("Cache-Control", "no-store");
	res.json({ lang: ["es", "en", "ca"].includes(lang) ? lang : "es" });
});

app.get("/login", (req, res) => {
	const settings = getSettings();
	const session = getSession(req);
	if (session) {
		if (settings.maintenanceMode && !isAdminRole(session.role)) {
			return res.redirect(303, "/maintenance");
		}
		return res.redirect(303, "/");
	}
	const error = LOGIN_ERRORS[req.query.error] || "";
	const kicked = String(req.query.kicked || "");
	const notice =
		SESSION_END_NOTICES[kicked] ||
		(kicked ? SESSION_END_NOTICES.forced : "");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		loginPage({
			next: safeNext(req.query.next),
			error,
			notice,
			maintenance: settings.maintenanceMode ? settings.maintenanceMessage : "",
			csrf: ensureCsrf(req, res),
		}),
	);
});

app.get("/quarantine", (req, res) => {
	const settings = getSettings();
	const session = getSession(req);
	if (isAdminRole(session?.role)) return res.redirect(303, "/");
	res.status(503).set("Cache-Control", "no-store").type("html").send(
		quarantinePage({ settings, user: session || null }),
	);
});

app.get("/maintenance", (req, res) => {
	const settings = getSettings();
	const session = getSession(req);
	if (isAdminRole(session?.role)) return res.redirect(303, "/");
	res.status(503).set("Cache-Control", "no-store").type("html").send(
		maintenancePage({ settings, user: session || null }),
	);
});

app.get("/blocked", (req, res) => {
	const token = String(req.query.t || "");
	const entry = blockFlashes.get(token);
	if (!entry || entry.expires < Date.now()) {
		blockFlashes.delete(token);
		return res.redirect(303, "/login?error=blocked");
	}
	const appeals = entry.username ? listAppealsForUser(entry.username) : [];
	res.status(403).set("Cache-Control", "no-store").type("html").send(
		blockedPage({
			message: entry.message,
			token,
			username: entry.username,
			appeals,
			sent: req.query.sent === "1",
			error: req.query.error === "1" ? "No se pudo enviar el mensaje." : "",
		}),
	);
});

app.post("/api/appeal", sameOrigin, (req, res) => {
	const token = String(req.body?.token || "");
	const entry = blockFlashes.get(token);
	if (!entry || entry.expires < Date.now() || !entry.username) {
		return res.redirect(303, "/login?error=blocked");
	}
	const result = createAppeal(entry.username, req.body?.message);
	if (result.error) return res.redirect(303, `/blocked?t=${encodeURIComponent(token)}&error=1`);
	res.redirect(303, `/blocked?t=${encodeURIComponent(token)}&sent=1`);
});

app.get("/denied", (req, res) => {
	const session = getSession(req);
	const settings = getSettings();
	if (isAdminRole(session?.role)) return res.redirect(303, "/");
	const reason = String(req.query.reason || "schedule");
	const schedule = reason === "schedule";
	res.status(403).set("Cache-Control", "no-store").type("html").send(
		blockedPage({
			title: schedule ? "Fuera de horario" : "Acceso denegado",
			message: schedule
				? "El acceso a tu cuenta está fuera del horario permitido. Vuelve a intentarlo dentro de tu horario."
				: "No tienes acceso en este momento.",
			user: session || null,
		}),
	);
});

/* Grupos a los que un usuario puede autoinscribirse: solo grupos de clase
 * (curso+letra, como ofrece la pantalla), nunca grupos de personal ni
 * nombres arbitrarios elegidos por API. */
function isSelfEnrollableGroup(group) {
	if (!group) return false;
	const name = String(group.name || "").trim();
	if (!/^.+[A-F]$/i.test(name)) return false;
	if (/^(staff|profesor|profesores|admin|administradores|equipo)/i.test(name)) return false;
	return true;
}

function needsGroupOnboarding(user) {
	return (
		!!user &&
		!isStaffRole(user.role) &&
		!user.group &&
		!user.groupOnboarded &&
		listGroups().length > 0
	);
}

function groupOnboardingRedirect(next) {
	const target = safeNext(next);
	return `/welcome?next=${encodeURIComponent(target === "/welcome" ? "/" : target)}`;
}

function newAccessForSession(req, session) {
	return createAccessToken({
		sessionId: session.id,
		username: session.username,
		deviceId: req._deviceId || "",
		ip: clientIp(req),
		userAgent: clientUa(req),
		expiresAt: session.expires,
	});
}

function sendLoginRedirect(req, res, session, target, extraCookies = []) {
	const access = newAccessForSession(req, session);
	const extras = Array.isArray(extraCookies) ? extraCookies.flat(Infinity) : [extraCookies];
	res.setHeader("Set-Cookie", [
		sessionCookie(req, session.token, session.expires),
		accessCookie(req, access.raw, session.expires),
		...extras.filter(Boolean),
	]);
	res.redirect(303, withAccessToken(target, access.raw));
}

app.post("/api/login", sameOrigin, async (req, res) => {
	if (!validCsrf(req)) {
		return sendHttpError(req, res, 403, "Token de seguridad no válido", "Recarga el login e inténtalo de nuevo.");
	}
	const username = normalizeUsername(req.body.username);
	const password = String(req.body.password || "");
	const next = safeNext(req.body.next);
	const settings = getSettings();
	const ip = clientIp(req);

	if (isIpRateLimited(ip) || isAccountIpRateLimited(ip, username)) {
		metric("logins_failed_total");
		addAudit({
			actor: username || "desconocido",
			action: "login.rate",
			ip,
			userAgent: clientUa(req),
		});
		res.set("Retry-After", "600");
		const wantsJson =
			req.is("application/json") ||
			String(req.get("accept") || "").includes("application/json");
		if (wantsJson) return res.status(429).json({ error: "rate" });
		return res.status(429).type("html").send(
			loginPage({
				next,
				error: LOGIN_ERRORS.rate,
				maintenance: settings.maintenanceMode ? settings.maintenanceMessage : "",
				csrf: ensureCsrf(req, res),
			}),
		);
	}

	const testLoginAccount = !!getUser(username)?.testUser;
	// Reserva síncrona de los contadores ANTES de verificar: los logins
	// concurrentes ya cuentan contra los límites por IP y por cuenta+IP.
	// El contador global por cuenta no bloquea al titular (un tercero no
	// puede dejar la cuenta bloqueada desde otra IP); solo los límites
	// por IP bloquean antes de comprobar la contraseña. Si la contraseña
	// es correcta, la reserva se libera abajo.
	recordFailedLogin(username);
	recordIpFailure(ip);
	recordAccountIpFailure(ip, username);
	const user = await verifyLogin(username, password);
	if (!user) {
		metric("logins_failed_total");
		if (!testLoginAccount) {
			addAudit({
				actor: username || "desconocido",
				action: "login.fail",
				ip,
				userAgent: clientUa(req),
			});
		}
		return res.redirect(303, `/login?error=1&next=${encodeURIComponent(next)}`);
	}
	// Contraseña correcta: la reserva se libera.
	clearFailedLogins(username);
	clearIpFailures(ip);
	clearAccountIpFailures(ip, username);
	if (user.testUser) {
		if (isUserBanned(user.username) || user.blocked) {
			return res.redirect(303, `/login?error=blocked&next=${encodeURIComponent(next)}`);
		}
		clearFailedLogins(username);
		const session = createSession(user.username, {
			ip,
			userAgent: clientUa(req),
		});
		for (const revokedId of session.revoked || []) closeSessionConnections(revokedId);
		sendLoginRedirect(req, res, session, safeNext(next), clearMfaCookie(req));
		return;
	}
	if (isUserBanned(user.username)) {
		metric("logins_blocked_total");
		addAudit({
			actor: user.username,
			action: "login.banned",
			ip,
			userAgent: clientUa(req),
		});
		const token = createBlockFlash(
			"Tu cuenta está bloqueada por seguridad. Contacta con un administrador.",
			user.username,
		);
		return res.redirect(303, `/blocked?t=${token}`);
	}
	if (user.blocked) {
		metric("logins_blocked_total");
		addAudit({
			actor: user.username,
			action: "login.blocked",
			ip,
			userAgent: clientUa(req),
		});
		const message =
			user.blockMessage ||
			(user.blockedUntil
				? "Esta cuenta está bloqueada temporalmente."
				: "Esta cuenta está bloqueada.");
		const token = createBlockFlash(message, user.username);
		return res.redirect(303, `/blocked?t=${token}`);
	}
	if (settings.quarantineMode && !isAdminRole(user.role)) {
		addAudit({
			actor: user.username,
			action: "login.quarantine",
			ip,
			userAgent: clientUa(req),
		});
		return res.redirect(303, "/quarantine");
	}
	if (settings.maintenanceMode && !isAdminRole(user.role)) {
		addAudit({
			actor: user.username,
			action: "login.maintenance",
			ip,
			userAgent: clientUa(req),
		});
		return res.redirect(303, `/login?error=maintenance&next=${encodeURIComponent(next)}`);
	}
	if (
		!isAdminRole(user.role) &&
		!isUserScheduleOpen(getUser(user.username), settings.timezone)
	) {
		addAudit({
			actor: user.username,
			action: "login.schedule",
			ip,
			userAgent: clientUa(req),
		});
		return res.redirect(303, "/denied?reason=schedule");
	}

	if (isMfaEnabled(user.username)) {
		const token = createMfaPending(req, user.username, next);
		addAudit({
			actor: user.username,
			action: "login.mfa.required",
			ip,
			userAgent: clientUa(req),
		});
		res.setHeader("Set-Cookie", mfaCookie(req, token));
		return res.redirect(303, "/mfa");
	}

	if (!loginSeenBefore(user.username, req._deviceId || "", ip)) {
		addAudit({
			actor: user.username,
			action: "login.new_device",
			detail: "dispositivo o IP nuevos",
			ip,
			userAgent: clientUa(req),
		});
		notifyNewDevice(user.username, req, ip);
	}

	recordSuccessfulLogin(user.username, ip, {
		exempt: user.role === "creator",
		device: req._deviceId || "",
		userAgent: clientUa(req),
	});

	clearFailedLogins(username);
	clearIpFailures(ip);
	clearAccountIpFailures(ip, username);
	metric("logins_success_total");
	const session = createSession(user.username, {
		ip,
		userAgent: clientUa(req),
	});
	for (const revokedId of session.revoked || []) closeSessionConnections(revokedId);
	claimDevice({ deviceId: req._deviceId || "", username: user.username });
	recordLoginSuccess(user.username, ip);
	addAudit({
		actor: user.username,
		action: "login.success",
		ip,
		userAgent: clientUa(req),
	});
	const freshUser = getUser(user.username);
	sendLoginRedirect(
		req,
		res,
		session,
		needsGroupOnboarding(freshUser) ? groupOnboardingRedirect(next) : next,
		clearMfaCookie(req),
	);
});

app.post("/logout", sameOrigin, (req, res) => {
	const session = getSession(req);
	if (session) {
		if (!session.testUser) {
			addAudit({
				actor: session.username,
				action: "logout",
				ip: clientIp(req),
				userAgent: clientUa(req),
			});
			unsubscribeDevicePush({
				deviceId: req._deviceId || "",
				username: session.username,
			});
		}
		destroySession(session.token);
		closeSessionConnections(session.id);
	}
	res.setHeader("Set-Cookie", [
		...clearSessionCookie(req),
		...clearAccessCookie(req),
		`wisp_token=; Path=/wisp/; Max-Age=0; HttpOnly; SameSite=Lax${isSecureRequest(req) ? "; Secure" : ""}`,
	]);
	res.redirect(303, "/login");
});

app.get("/mfa", (req, res) => {
	const session = getSession(req);
	if (session) return res.redirect(303, "/");
	const pending = readMfaPending(req);
	if (!pending) return res.redirect(303, "/login?error=mfa");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		mfaPage({
			next: pending.entry.next,
			error: req.query.error === "1" ? LOGIN_ERRORS.mfa : "",
			csrf: ensureCsrf(req, res),
		}),
	);
});

app.post("/api/login/mfa", sameOrigin, async (req, res) => {
	if (!validCsrf(req)) {
		return sendHttpError(req, res, 403, "Token de seguridad no válido", "Recarga la página e inténtalo de nuevo.");
	}
	const pending = readMfaPending(req);
	if (!pending) return res.redirect(303, "/login?error=mfa");
	const { entry } = pending;
	const mfaIp = clientIp(req);
	if (entry.attempts >= 5 || isMfaRateLimited(entry.username, mfaIp)) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, "/login?error=mfa");
	}
	const result = verifySecondFactor(entry.username, req.body.code);
	if (result.error) {
		entry.attempts += 1;
		recordMfaFailure(entry.username, mfaIp);
		addAudit({
			actor: entry.username,
			action: "login.mfa.fail",
			ip: clientIp(req),
			userAgent: clientUa(req),
		});
		return res.redirect(303, "/mfa?error=1");
	}
	const user = getUser(entry.username);
	if (!user) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, "/login?error=1");
	}
	if (isUserBanned(user.username) || user.blocked) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, "/login?error=blocked");
	}
	const settings = getSettings();
	if (settings.quarantineMode && !isAdminRole(user.role)) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, "/quarantine");
	}
	if (settings.maintenanceMode && !isAdminRole(user.role)) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, `/login?error=maintenance&next=${encodeURIComponent(entry.next)}`);
	}
	if (!isAdminRole(user.role) && !isUserScheduleOpen(getUser(user.username), settings.timezone)) {
		destroyMfaPending(req);
		res.setHeader("Set-Cookie", clearMfaCookie(req));
		return res.redirect(303, "/denied?reason=schedule");
	}

	destroyMfaPending(req);
	clearMfaFailures(user.username, mfaIp);
	const ip = clientIp(req);
	if (!loginSeenBefore(user.username, req._deviceId || "", ip)) {
		addAudit({
			actor: user.username,
			action: "login.new_device",
			detail: "dispositivo o IP nuevos",
			ip,
			userAgent: clientUa(req),
		});
		notifyNewDevice(user.username, req, ip);
	}
	recordSuccessfulLogin(user.username, ip, {
		exempt: user.role === "creator",
		device: req._deviceId || "",
		userAgent: clientUa(req),
	});
	clearFailedLogins(user.username);
	clearIpFailures(ip);
	clearAccountIpFailures(ip, user.username);
	const session = createSession(user.username, { ip, userAgent: clientUa(req) });
	for (const revokedId of session.revoked || []) closeSessionConnections(revokedId);
	claimDevice({ deviceId: req._deviceId || "", username: user.username });
	recordLoginSuccess(user.username, ip);
	addAudit({
		actor: user.username,
		action: "login.mfa.success",
		detail: result.method,
		ip,
		userAgent: clientUa(req),
	});
	sendLoginRedirect(
		req,
		res,
		session,
		needsGroupOnboarding(user) ? groupOnboardingRedirect(entry.next) : entry.next,
		clearMfaCookie(req),
	);
});

/* --------------------------- a partir de aquí, login --------------------------- */

const INVITE_AVATAR_DIR = path.join(__dirname, "data", "invite-avatars");
const inviteAvatarBuckets = new Map();

function inviteAvatarPath(tokenHash) {
	return path.join(INVITE_AVATAR_DIR, `${String(tokenHash || "").replace(/[^a-f0-9]/gi, "")}.bin`);
}

function cleanupInviteAvatars() {
	if (sharedDataReadOnly()) return;
	try {
		if (!fs.existsSync(INVITE_AVATAR_DIR)) return;
		const cutoff = Date.now() - 60 * 60 * 1000;
		for (const name of fs.readdirSync(INVITE_AVATAR_DIR)) {
			const full = path.join(INVITE_AVATAR_DIR, name);
			try {
				if (fs.statSync(full).mtimeMs < cutoff) fs.rmSync(full, { force: true });
			} catch {}
		}
	} catch {}
}

function allowInviteAvatar(ip) {
	const key = String(ip || "unknown");
	const now = Date.now();
	const bucket = (inviteAvatarBuckets.get(key) || []).filter((at) => now - at < 60_000);
	if (bucket.length >= 10) {
		inviteAvatarBuckets.set(key, bucket);
		return false;
	}
	bucket.push(now);
	inviteAvatarBuckets.set(key, bucket);
	if (inviteAvatarBuckets.size > 2000) {
		for (const [entry, values] of inviteAvatarBuckets) {
			if (!values.some((at) => now - at < 60_000)) inviteAvatarBuckets.delete(entry);
		}
	}
	return true;
}

function inviteProblem(res, status, title, message) {
	res.status(status)
		.set("Cache-Control", "no-store")
		.set("Referrer-Policy", "no-referrer")
		.type("html")
		.send(errorPage({ status, title, message, user: null }));
}

function activeInvite(token) {
	const invite = findInviteByToken(token);
	if (!invite) return { status: 404, title: "Invitación no válida", message: "Este enlace no existe." };
	const creator = getUser(invite.createdBy);
	if (!creator || creator.effectivelyBlocked || !canCreateInvites(creator)) {
		return {
			status: 410,
			title: "Invitación no disponible",
			message: "La cuenta que creó esta invitación ya no está disponible.",
		};
	}
	const status = inviteStatus(invite);
	if (status === "expired") {
		return {
			status: 410,
			title: "Invitación caducada",
			message: "Este enlace ha caducado. Pide uno nuevo.",
		};
	}
	if (status === "used") {
		return {
			status: 410,
			title: "Invitación ya utilizada",
			message: "Este enlace ya se ha usado. Pide uno nuevo.",
		};
	}
	if (status === "revoked") {
		return {
			status: 403,
			title: "Invitación revocada",
			message: "Este enlace ya no es válido.",
		};
	}
	if (status !== "active") {
		return { status: 404, title: "Invitación no válida", message: "Este enlace no es válido." };
	}
	return { invite, creator };
}

app.get("/invite/:token", (req, res) => {
	const token = String(req.params.token || "");
	const checked = activeInvite(token);
	if (checked.status) {
		return inviteProblem(res, checked.status, checked.title, checked.message);
	}
	const settings = getSettings();
	if (settings.quarantineMode || settings.maintenanceMode) {
		return inviteProblem(
			res,
			503,
			"Registro no disponible",
			"El servicio está en mantenimiento. Inténtalo más tarde.",
		);
	}
	if (getSession(req)) {
		return inviteProblem(
			res,
			400,
			"Ya has iniciado sesión",
			"Cierra sesión para usar esta invitación con una cuenta nueva.",
		);
	}
	const csrf = ensureCsrf(req, res);
	res.set("Cache-Control", "no-store");
	res.set("Referrer-Policy", "no-referrer");
	res.type("html").send(
		invitePage({
			token,
			csrf,
			groups: listGroups().filter(isSelfEnrollableGroup),
		}),
	);
});

app.post(
	"/api/invite/avatar",
	sameOrigin,
	express.raw({
		type: ["image/png", "image/jpeg", "image/webp", "application/octet-stream"],
		limit: "2mb",
	}),
	(req, res) => {
		if (!validCsrfHeader(req)) {
			return res.status(403).json({ error: "csrf", message: "Token de seguridad no válido." });
		}
		const checked = activeInvite(String(req.headers["x-invite-token"] || ""));
		if (checked.status) {
			return res.status(checked.status).json({
				error: "invite",
				message: checked.message,
			});
		}
		const modeSettings = getSettings();
		if (modeSettings.quarantineMode || modeSettings.maintenanceMode) {
			return res.status(503).json({ error: "unavailable", message: "El servicio está en mantenimiento." });
		}
		if (!allowInviteAvatar(clientIp(req))) {
			return res.status(429).json({ error: "rate", message: "Espera un minuto antes de subir otra foto." });
		}
		const type = avatarType(req.body);
		if (!type) {
			return res.status(400).json({
				error: "invalid_type",
				message: "La foto debe ser PNG, JPG o WebP.",
			});
		}
		try {
			fs.mkdirSync(INVITE_AVATAR_DIR, { recursive: true, mode: 0o700 });
			const target = inviteAvatarPath(checked.invite.tokenHash);
			const tmp = `${target}.tmp`;
			fs.writeFileSync(tmp, req.body, { mode: 0o600 });
			fs.renameSync(tmp, target);
			cleanupInviteAvatars();
			res.set("Cache-Control", "no-store").json({ ok: true });
		} catch (err) {
			console.error("No se pudo guardar la foto de invitación:", err.message);
			res.status(500).json({ error: "save_failed", message: "No se pudo guardar la foto." });
		}
	},
);

app.post("/api/invite/accept", sameOrigin, (req, res) => {
	const settings = getSettings();
	if (settings.quarantineMode || settings.maintenanceMode) {
		return inviteProblem(
			res,
			503,
			"Registro no disponible",
			"El servicio está en mantenimiento. Inténtalo más tarde.",
		);
	}
	if (getSession(req)) {
		return inviteProblem(
			res,
			400,
			"Ya has iniciado sesión",
			"Cierra sesión para usar esta invitación con una cuenta nueva.",
		);
	}
	if (!validCsrf(req)) {
		return inviteProblem(
			res,
			403,
			"Token de seguridad no válido",
			"Recarga la página y vuelve a intentarlo.",
		);
	}
	const token = String(req.body.token || "");
	const checked = activeInvite(token);
	if (checked.status) {
		return inviteProblem(res, checked.status, checked.title, checked.message);
	}
	const username = normalizeUsername(req.body.username);
	const password = String(req.body.password || "");
	const confirm = String(req.body.confirm || "");
	const groupId = String(req.body.group || "").trim();
	const course = String(req.body.curso || "").trim();
	const letter = String(req.body.letra || "").trim().toUpperCase();
	let group = groupId ? getGroup(groupId) : null;
	if (!group && course && /^[A-F]$/.test(letter)) {
		const wanted = `${course}${letter}`.toLowerCase();
		group =
			listGroups().find((entry) => String(entry.name).toLowerCase() === wanted) || null;
	}
	const values = { username, curso: course, letra: letter, group: groupId };
	const fail = (message, status = 400) => {
		const csrf = ensureCsrf(req, res);
		res.status(status)
			.set("Cache-Control", "no-store")
			.set("Referrer-Policy", "no-referrer")
			.type("html")
			.send(
				invitePage({
					token,
					csrf,
					groups: listGroups(),
					error: message,
					values,
				}),
			);
	};
	if (!validateUsername(username)) {
		return fail("El usuario debe tener entre 3 y 32 caracteres y solo puede usar letras, números, punto, guion o guion bajo.");
	}
	if (!validatePassword(password)) {
		return fail("La contraseña debe tener entre 8 y 128 caracteres.");
	}
	if (password !== confirm) return fail("Las contraseñas no coinciden.");
	if (!group || !isSelfEnrollableGroup(group)) {
		return fail("Elige un curso y una letra de grupo válidos.");
	}

	const created = createUser(username, password, "user");
	if (created.error) {
		return fail(
			created.error === "exists"
				? "Ese nombre de usuario ya existe."
				: created.error === "invalid-password"
					? "La contraseña debe tener entre 8 y 128 caracteres."
					: "No se pudo crear la cuenta.",
		);
	}
	const actualName = created.user?.username || username;
	setUserGroup(actualName, group.id);
	syncClassChats();
	const consumed = consumeInvite(token, actualName);
	if (consumed.error) {
		try {
			deleteUser(actualName);
		} catch {}
		return inviteProblem(
			res,
			410,
			"Invitación no disponible",
			"Este enlace ya no se puede usar.",
		);
	}
	try {
		const avatar = inviteAvatarPath(checked.invite.tokenHash);
		if (fs.existsSync(avatar)) {
			saveAvatar(actualName, fs.readFileSync(avatar));
			fs.rmSync(avatar, { force: true });
		}
	} catch (err) {
		console.error("No se pudo aplicar la foto de invitación:", err.message);
	}
	const session = createSession(actualName, {
		ip: clientIp(req),
		userAgent: clientUa(req),
	});
	claimDevice({ deviceId: req._deviceId || "", username: actualName });
	recordLoginSuccess(actualName, clientIp(req));
	addAudit({
		actor: actualName,
		action: "invite.accept",
		target: checked.invite.id,
		detail: group.name,
		ip: clientIp(req),
		userAgent: clientUa(req),
	});
	sendLoginRedirect(req, res, session, "/");
});

function setAssetCacheHeaders(req, res, fallback) {
	if (req.query?.v) res.set("Cache-Control", "public, max-age=31536000, immutable");
	else res.set("Cache-Control", fallback);
}

function versionedStatic(rootDir, options = {}) {
	const base = express.static(rootDir, options);
	const versioned = express.static(rootDir, { ...options, maxAge: "365d", immutable: true });
	return (req, res, next) => (req.query?.v ? versioned(req, res, next) : base(req, res, next));
}

app.use("/css", versionedStatic(path.join(__dirname, "public/css"), { maxAge: "1h" }));
app.use("/fonts", express.static(path.join(__dirname, "public/fonts"), { maxAge: "30d", immutable: true }));
app.use("/island", versionedStatic(path.join(__dirname, "public/island"), { maxAge: 0, etag: true, lastModified: true }));
app.use("/vendor", express.static(path.join(__dirname, "public/vendor"), { maxAge: "30d", immutable: true }));
app.get("/theme.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/theme.js"));
});
app.get("/busy.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/busy.js"));
});
app.get("/custom-select.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/custom-select.js"));
});
app.get("/usage.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public/usage.js"));
});
app.get("/form-error-rules.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public", "form-error-rules.js"));
});
app.get("/form-errors.js", (req, res) => {
	setAssetCacheHeaders(req, res, "no-cache");
	res.type("application/javascript").sendFile(path.join(__dirname, "public", "form-errors.js"));
});
app.get("/password-manager.css", (req, res) => {
	setAssetCacheHeaders(req, res, "public, max-age=3600");
	res.type("text/css").sendFile(path.join(__dirname, "public/password-manager.css"));
});

const publicMusicHits = new Map();
function publicMusicLimit(req, res, next) {
	const key = clientIp(req) || "unknown";
	const now = Date.now();
	const list = (publicMusicHits.get(key) || []).filter((at) => now - at < 60_000);
	if (list.length >= 240) {
		res.set("Retry-After", "60");
		return res.status(429).type("text/plain").send("Demasiadas peticiones. Inténtalo en un minuto.");
	}
	list.push(now);
	publicMusicHits.set(key, list);
	if (publicMusicHits.size > 2000) {
		for (const [ip, hits] of publicMusicHits) {
			if (!hits.length || now - hits[hits.length - 1] > 60_000) publicMusicHits.delete(ip);
		}
	}
	next();
}

const publicStreamActive = new Map();
function publicStreamLimit(req, res, next) {
	const key = clientIp(req) || "unknown";
	const active = publicStreamActive.get(key) || 0;
	if (active >= 6) {
		res.set("Retry-After", "10");
		return res.status(429).type("text/plain").send("Demasiadas reproducciones a la vez.");
	}
	publicStreamActive.set(key, active + 1);
	res.on("close", () => {
		const remaining = (publicStreamActive.get(key) || 1) - 1;
		if (remaining > 0) publicStreamActive.set(key, remaining);
		else publicStreamActive.delete(key);
	});
	next();
}

function sendPublicMusicMissing(res) {
	res.status(404);
	res.set("Cache-Control", "no-store");
	res.set("X-Robots-Tag", "noindex, nofollow");
	res.type("html").send(
		'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enlace no disponible</title><body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#0d0e0c;color:#f2f3ec;font-family:system-ui,sans-serif;text-align:center;padding:24px"><main><h1 style="font-size:22px;margin:0 0 8px">Enlace no disponible</h1><p style="color:#a5aa9c;margin:0">Esta canción ya no se comparte o el enlace ha cambiado.</p></main></body></html>',
	);
}

app.get("/localify/track/:id", publicMusicLimit, (req, res, next) => {
	const token = String(req.query.k || "");
	if (!token) return next();
	const session = getSession(req);
	if (session) {
		const user = getUser(session.username) || session;
		if (getLocalifyTrack(req.params.id, user)) return next();
	}
	const settings = getSettings();
	if (settings.localifyPublicLinks === false) return sendPublicMusicMissing(res);
	if (settings.maintenanceMode || settings.quarantineMode) {
		res.status(503).type("text/plain").send("Servicio no disponible temporalmente.");
		return;
	}
	const track = getPublicLocalifyTrack(req.params.id, token);
	if (!track) return sendPublicMusicMissing(res);
	const key = encodeURIComponent(token);
	const origin = `${req.protocol}://${req.get("host")}`;
	const coverUrl = track.coverFile
		? `/api/public/music/${encodeURIComponent(track.id)}/cover?k=${key}`
		: "";
	const streamUrl = `/api/public/music/${encodeURIComponent(track.id)}/stream?k=${key}`;
	res.set("Cache-Control", "no-store");
	res.set("Referrer-Policy", "no-referrer");
	res.set("X-Robots-Tag", "noindex, nofollow");
	res.type("html").send(publicMusicPage({ track, coverUrl, streamUrl, origin }));
});

app.get("/api/public/music/:id/stream", publicMusicLimit, publicStreamLimit, (req, res) => {
	const settings = getSettings();
	if (settings.localifyPublicLinks === false || settings.maintenanceMode || settings.quarantineMode) {
		return res.status(404).json({ error: "notfound" });
	}
	const track = getPublicLocalifyTrack(req.params.id, req.query.k);
	if (!track) return res.status(404).json({ error: "notfound" });
	const root = path.resolve(LOCALIFY_AUDIO_DIR);
	const file = path.resolve(root, track.audioFile || "");
	if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Accept-Ranges", "bytes");
	res.set("Cache-Control", "private, no-store");
	res.set("X-Robots-Tag", "noindex, nofollow");
	res.type("audio/mp4");
	res.sendFile(file);
});

app.get("/api/public/music/:id/cover", publicMusicLimit, (req, res) => {
	const settings = getSettings();
	if (settings.localifyPublicLinks === false || settings.maintenanceMode || settings.quarantineMode) {
		return res.status(404).json({ error: "notfound" });
	}
	const track = getPublicLocalifyTrack(req.params.id, req.query.k);
	if (!track || !track.coverFile) return res.status(404).json({ error: "notfound" });
	const root = path.resolve(LOCALIFY_COVERS_DIR);
	const file = path.resolve(root, track.coverFile);
	if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Cache-Control", "private, no-store");
	res.set("X-Robots-Tag", "noindex, nofollow");
	res.sendFile(file);
});

// Recursos estáticos de ProxyHub que el navegador puede pedir sin cookies
// (manifest, service worker, chunks, runtimes y assets). Los datos del juego,
// catálogo y API siguen requiriendo sesión.
const proxyhubStaticOptions = {
	extensions: ["html"],
	index: false,
	maxAge: 0,
	setHeaders(res, filePath) {
		if (filePath.includes(`${path.sep}_app${path.sep}immutable${path.sep}`)) {
			res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
		} else if (filePath.includes(`${path.sep}rt${path.sep}`) || filePath.includes(`${path.sep}assets${path.sep}`)) {
			res.setHeader("Cache-Control", "public, max-age=2592000");
		}
		if (/service-worker\.js$/.test(filePath)) {
			res.setHeader("Cache-Control", "no-cache");
		}
		res.setHeader("Service-Worker-Allowed", "/games/proxyhub/");
	},
};
const proxyhubStatic = express.static(PROXYHUB_BUILD_DIR, proxyhubStaticOptions);
const PROXYHUB_PUBLIC_FILES = new Set([
	"/manifest.json",
	"/service-worker.js",
	"/sw-cache.js",
	"/favicon.ico",
	"/apple-touch-icon.png",
]);
app.use("/games/proxyhub", (req, res, next) => {
	const p = req.path || "/";
	const isPublic =
		PROXYHUB_PUBLIC_FILES.has(p) ||
		p.startsWith("/_app/") ||
		p.startsWith("/rt/") ||
		p.startsWith("/assets/");
	if (!isPublic) return next();
	proxyhubStatic(req, res, next);
});

// Assets estáticos de Terbium que el navegador puede pedir sin cookies
// (service worker, runtimes y assets). La app y la API siguen requiriendo sesión.
const TERBIUM_PUBLIC_FILES = new Set([
	"/anura-sw.js",
	"/manifest.json",
	"/favicon.ico",
	"/favicon.png",
	"/apple-touch-icon.png",
]);
app.use("/terbium", (req, res, next) => {
	const p = req.path || "/";
	const isPublic =
		TERBIUM_PUBLIC_FILES.has(p) ||
		p.startsWith("/assets/") ||
		p.startsWith("/tfs/") ||
		p.startsWith("/scram/") ||
		p.startsWith("/sj-control/") ||
		p.startsWith("/lib/");
	if (!isPublic) return next();
	terbiumHttpProxy(req, res);
});

// ProxyHD solo está disponible para usuarios autenticados.
app.use("/peliculas", (req, res, next) => {
	return requireAuth(req, res, () => {
		return proxyhdHttpProxy(req, res, req.user.username, req.user.role || "");
	});
});

app.use(requireAuth);

app.use("/api/chat", (req, res, next) => {
	if (hasCapability(req.user, "chat.access")) return next();
	return sendHttpError(req, res, 403, "Acceso restringido", "No tienes permiso para usar el chat.");
});

// TerbiumOS como función independiente, activada por feature o prueba.
app.use("/terbium", (req, res, next) => {
	if (req.user.role !== "creator" && req.user.role !== "admin" && !hasFeature(req.user.username, "terbium")) {
		return res.status(403).type("text/plain").send("Terbium no está activado para esta cuenta.");
	}
	terbiumHttpProxy(req, res);
});

app.get("/api/terbium/status", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({
		hasAccess: req.user.role === "creator" || req.user.role === "admin" || hasFeature(req.user.username, "terbium"),
		trialUsed: hasUsedTrial(req.user.username, "terbium"),
		trialUntil: trialUntil(req.user.username, "terbium"),
	});
});

app.post("/api/terbium/trial", sameOrigin, (req, res) => {
	const result = requestTrial(req.user.username, "terbium", 48);
	if (result.error) return res.status(400).json({ error: result.error });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true, until: result.until });
});

app.get("/api/admin/features", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({
		features: listFeatureUsers("terbium"),
		trials: listTrialUsers("terbium"),
	});
});

app.post("/api/admin/features/grant", requireAdmin, sameOrigin, (req, res) => {
	const result = grantFeature(req.body?.username, req.body?.key || "terbium", req.user.username);
	if (result.error) return res.status(400).json({ error: result.error });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true });
});

app.post("/api/admin/features/revoke", requireAdmin, sameOrigin, (req, res) => {
	const result = revokeFeature(req.body?.username, req.body?.key || "terbium", req.user.username);
	if (result.error) return res.status(400).json({ error: result.error });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true });
});

// ProxyHub: portal de juegos self-hosted con catálogo y assets locales/proxy.
app.use("/games/proxyhub/api/catalog", requireFeature("games"), proxyhubJson("catalog.json"));
app.use("/games/proxyhub/api/collections", requireFeature("games"), proxyhubJson("collections.json"));
app.use("/games/proxyhub/api/porters", requireFeature("games"), proxyhubJson("porters.json"));
app.get("/games/proxyhub/api/download/:id", requireFeature("games"), proxyhubDownload);
app.use("/games/proxyhub/api", requireFeature("games"), (req, res) => {
	res.status(404).json({ error: "notfound" });
});
app.use("/games/proxyhub/cdn", requireFeature("games"), proxyhubCdn);
app.use(
	"/games/proxyhub",
	requireFeature("games"),
	(req, res, next) => {
		// Sin COEP credentialless: si no, el navegador omite cookies en
		// recursos no-cors (manifest, service worker, imágenes, iframes).
		res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader("Service-Worker-Allowed", "/games/proxyhub/");
		next();
	},
	proxyhubStatic,
	(req, res, next) => {
		if (req.method !== "GET" && req.method !== "HEAD") return next();
		const p = req.path || "/";
		const blocked = ["/_app/", "/rt/", "/assets/", "/cdn/", "/api/"];
		if (blocked.some((prefix) => p.startsWith(prefix)) || /\.[a-zA-Z0-9]+$/.test(p)) {
			return next();
		}
		res.set("Cache-Control", "no-store");
		res.sendFile(path.join(PROXYHUB_BUILD_DIR, "index.html"));
	},
);

// Contenido privado del creador: ni la página ni sus archivos estáticos
// deben ser accesibles para otras cuentas (incluidas las de prueba).
app.use("/games/vendor/fabledevil", (req, res, next) => {
	if (isCreatorAccount(req.user)) return next();
	return sendHttpError(req, res, 404, "Página no encontrada", "La dirección no existe o se ha movido.");
});

app.use(
	"/announcement-images",
	express.static(ANNOUNCEMENT_IMAGE_DIR, { maxAge: "7d", immutable: true }),
);
app.use(
	"/announcement-audio",
	express.static(ANNOUNCEMENT_AUDIO_DIR, { maxAge: "7d", immutable: true }),
);

app.get("/api/beachroad/rooms", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ rooms: listBeachRooms() });
});

app.post("/api/beachroad/join", sameOrigin, (req, res) => {
	const result = joinBeachRoom({
		room: req.body?.room,
		username: req.user.username,
		name: req.body?.name,
		car: req.body?.car,
		paint: req.body?.paint,
		topSpeed: req.body?.topSpeed,
	});
	if (result.error) {
		return res.status(result.error === "full" ? 409 : 400).json({
			error: result.error,
			message: result.error === "full" ? "La sala está llena." : "No se pudo entrar en la sala.",
		});
	}
	res.set("Cache-Control", "no-store");
	res.json(result);
});

app.post("/api/beachroad/state", sameOrigin, (req, res) => {
	const result = updateBeachRoomPlayer({
		room: req.body?.room,
		playerId: req.body?.playerId,
		username: req.user.username,
		z: req.body?.z,
		off: req.body?.off,
		yaw: req.body?.yaw,
		v: req.body?.v,
	});
	if (result.error) {
		return res.status(result.error === "forbidden" ? 403 : 404).json({ error: result.error });
	}
	res.status(204).end();
});

app.post("/api/beachroad/leave", sameOrigin, (req, res) => {
	const result = leaveBeachRoom({
		room: req.body?.room,
		playerId: req.body?.playerId,
		username: req.user.username,
	});
	if (result.error) {
		return res.status(result.error === "forbidden" ? 403 : 404).json({ error: result.error });
	}
	res.status(204).end();
});

app.post("/api/beachroad/race/start", sameOrigin, (req, res) => {
	const result = startBeachRace({
		room: req.body?.room,
		playerId: req.body?.playerId,
		username: req.user.username,
	});
	if (result.error) {
		return res.status(result.error === "notfound" ? 404 : 409).json({
			error: result.error,
			message:
				result.error === "running"
					? "Ya hay una carrera en marcha."
					: "No se pudo iniciar la carrera.",
		});
	}
	res.set("Cache-Control", "no-store").json(result);
});

app.post("/api/beachroad/race/stop", sameOrigin, (req, res) => {
	const result = stopBeachRace({
		room: req.body?.room,
		playerId: req.body?.playerId,
		username: req.user.username,
	});
	if (result.error) {
		return res.status(result.error === "forbidden" ? 403 : 404).json({ error: result.error });
	}
	res.status(204).end();
});

app.get("/api/beachroad/snapshot", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json(
		beachRoomSnapshot({
			room: req.query.room,
			playerId: req.query.player,
		}),
	);
});

const linkPreviewCache = new Map();

function runRemoteMcLog(args) {
	return new Promise((resolve) => {
		const safeArgs = args.map((value) => String(value || "").replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 64));
		execFile(
			"ssh",
			["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "ericsf@192.168.1.250", "python3", "/home/ericsf/mc-log.py", ...safeArgs],
			{ timeout: 10000 },
			(err, stdout) => {
				if (err) return resolve({ error: String(err.message || err).slice(0, 200) });
				try {
					resolve(JSON.parse(String(stdout || "[]")));
				} catch {
					resolve({ error: "parse", raw: String(stdout || "").slice(0, 500) });
				}
			},
		);
	});
}

async function minecraftStatus() {
	const [tps, list] = await Promise.all([rconCommand("tps"), rconCommand("list")]);
	const tpsText = String(tps?.body || "").replace(/\u00a7[0-9a-fk-or]/g, "").trim();
	const listText = String(list?.body || "").replace(/\u00a7[0-9a-fk-or]/g, "").trim();
	const tpsMatch = tpsText.match(/([0-9]+\.[0-9]+)/);
	const playersMatch = listText.match(/Hay\s+(\d+)\s+jugadores de un m[aá]ximo de\s+(\d+)/i);
	const tpsValue = tpsMatch ? tpsMatch[1] : tpsText;
	const playersValue = playersMatch ? `${playersMatch[1]}/${playersMatch[2]}` : listText;
	return { tps: tpsValue, players: playersValue };
}

function stripLocation(rows) {
	if (!Array.isArray(rows)) return rows;
	return rows.map((row) => {
		const out = { ...row };
		delete out.x;
		delete out.y;
		delete out.z;
		delete out.wid;
		return out;
	});
}

app.get("/api/chat/link-preview", requireAuth, requireCapability("chat.link_preview"), async (req, res) => {
	const raw = String(req.query.url || "").trim();
	let parsed;
	try {
		parsed = new URL(raw);
	} catch {
		return res.status(400).json({ error: "invalid-url" });
	}
	if (!/^https?:$/i.test(parsed.protocol)) {
		return res.status(400).json({ error: "invalid-protocol" });
	}
	if (await isPrivateDestination(parsed.hostname)) {
		return res.status(403).json({ error: "private-destination" });
	}
	const key = parsed.href;
	const cached = linkPreviewCache.get(key);
	if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
		return res.json(cached.data);
	}
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 5000);
		const response = await fetch(parsed.href, {
			signal: controller.signal,
			headers: { "User-Agent": "ProxyWeb-LinkPreview/1.0", Accept: "text/html" },
		});
		clearTimeout(timer);
		if (!response.ok) {
			return res.status(502).json({ error: "fetch-failed" });
		}
		const text = (await response.text()).slice(0, 300000);
		const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
		const descMatch =
			text.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
			text.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i) ||
			text.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);
		const imageMatch =
			text.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i) ||
			text.match(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:image["']/i);
		const title = (titleMatch ? titleMatch[1] : "").replace(/\s+/g, " ").trim().slice(0, 160);
		const description = (descMatch ? descMatch[1] : "").replace(/\s+/g, " ").trim().slice(0, 240);
		const image = imageMatch ? imageMatch[1].trim().slice(0, 500) : "";
		const favicon = `${parsed.protocol}//${parsed.host}/favicon.ico`;
		const data = {
			url: parsed.href,
			title: title || parsed.hostname,
			description,
			image,
			favicon,
			siteName: parsed.hostname.replace(/^www\./, ""),
		};
		linkPreviewCache.set(key, { at: Date.now(), data });
		if (linkPreviewCache.size > 500) {
			const oldest = [...linkPreviewCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
			if (oldest) linkPreviewCache.delete(oldest[0]);
		}
		res.json(data);
	} catch (error) {
		res.status(502).json({ error: "preview-failed", message: String(error.message || error).slice(0, 120) });
	}
});

app.get("/api/chat/presence", requireCapability("chat.presence"), (req, res) => {
	// getSession actualiza lastActiveAt solo con actividad real, no con el
	// polling periódico del chat.
	markChatOpen(req.user.username);
	res.set("Cache-Control", "no-store").status(204).end();
});

app.get("/api/screen/users", (req, res) => {
	res.set("Cache-Control", "no-store");
	if (!canModerateScreenRequest(req)) {
		return res.status(403).json({ error: "forbidden", message: "Solo creador, administradores y moderadores pueden usar esta herramienta." });
	}
	const viewer = getUser(req.user.username) || req.user;
	res.json({
		users: onlineModerationUsers(req.user.username, viewer).map((username) => ({
			username,
			online: true,
		})),
	});
});

app.post("/api/screen/presence", sameOrigin, (req, res) => {
	res.set("Cache-Control", "no-store");
	const clientId = String(req.body?.id || "tab").slice(0, 80) || "tab";
	touchScreenPresence(req.user.username, clientId);
	let watch = activeScreenWatchFor(req.user.username);
	if (watch) {
		const viewer = getUser(watch.from);
		const target = getUser(req.user.username);
		if (!viewer || !target || !canViewScreenTarget(viewer, target)) {
			stopScreenWatch(watch.watchId, {
				notifyTarget: false,
				notifyCreator: true,
				reason: "forbidden",
			});
			watch = null;
		}
	}
	res.json({
		ok: true,
		watch: watch ? { watchId: watch.watchId, from: watch.from } : null,
	});
});

app.post("/api/screen/presence/leave", (req, res) => {
	const clientId = String(req.body?.id || "").slice(0, 80);
	leaveScreenPresence(req.user.username, clientId);
	res.status(204).end();
});

app.post("/api/screen/watch", sameOrigin, (req, res) => {
	res.set("Cache-Control", "no-store");
	if (!canModerateScreenRequest(req)) {
		return res.status(403).json({ error: "forbidden", message: "Solo creador, administradores y moderadores pueden usar esta herramienta." });
	}
	const action = String(req.body?.action || "start");
	const key = String(req.user.username || "").toLowerCase();
	if (action === "stop") {
		const watchId = String(req.body?.watchId || "").slice(0, 80);
		const watch = screenWatches.get(watchId);
		if (watch && String(watch.from || "").toLowerCase() === key) {
			stopScreenWatch(watchId, { notifyTarget: true, reason: "creator-stopped" });
		}
		return res.json({ ok: true });
	}
	if (action !== "start") {
		return res.status(400).json({ error: "invalid-action", message: "Acción no válida." });
	}
	const target = getUser(String(req.body?.to || "").trim());
	if (!target) return res.status(404).json({ error: "notfound", message: "Ese usuario no existe." });
	if (String(target.username).toLowerCase() === key) {
		return res.status(400).json({ error: "self", message: "No puedes mirar tu propia pantalla." });
	}
	const viewer = getUser(req.user.username) || req.user;
	if (!canViewScreenTarget(viewer, target)) {
		return res.status(403).json({
			error: "forbidden",
			message:
				"Solo puedes mirar la pantalla de usuarios de rango inferior al tuyo.",
		});
	}
	if (target.effectivelyBlocked) {
		return res.status(403).json({ error: "blocked", message: "Ese usuario está bloqueado." });
	}
	if (!isScreenTargetOnline(target.username)) {
		return res.status(409).json({
			error: "offline",
			message: "Ese usuario no está conectado ahora mismo.",
		});
	}
	closeOldScreenWatches(req.user.username);
	const watchId = crypto.randomBytes(12).toString("base64url");
	const now = Date.now();
	const watch = {
		watchId,
		from: req.user.username,
		to: target.username,
		createdAt: now,
		lastSeen: now,
		lastFrameAt: 0,
		updatedAt: 0,
		frame: null,
	};
	screenWatches.set(watchId, watch);
	// La petición se entrega al instante por SSE. Si esa conexión no está
	// disponible, la pestaña del usuario la recoge en su siguiente ping de
	// presencia; por eso no se cancela la vigilancia si SSE no entrega nada.
	sendUserEvent(target.username, "screen-watch", {
		watchId,
		from: req.user.username,
		at: now,
	});
	res.json({ ok: true, watchId, to: target.username });
});

app.post("/api/screen/frame", sameOrigin, (req, res) => {
	res.set("Cache-Control", "no-store");
	const watchId = String(req.body?.watchId || "").slice(0, 80);
	const watch = screenWatches.get(watchId);
	if (
		!watch ||
		String(watch.to || "").toLowerCase() !== String(req.user.username || "").toLowerCase()
	) {
		return res.status(404).json({ error: "notfound", message: "La vista en directo ya no está activa." });
	}
	const watchViewer = getUser(watch.from);
	const watchTarget = getUser(watch.to);
	if (
		!watchViewer ||
		!watchTarget ||
		!canViewScreenTarget(watchViewer, watchTarget)
	) {
		stopScreenWatch(watchId, {
			notifyTarget: true,
			notifyCreator: true,
			reason: "forbidden",
		});
		return res.status(403).json({ error: "forbidden", message: "La vista en directo ya no está permitida." });
	}
	const html = String(req.body?.html || "");
	if (!html) return res.status(400).json({ error: "empty", message: "La instantánea está vacía." });
	if (html.length > 3_000_000) {
		return res.status(413).json({ error: "too-large", message: "La página es demasiado grande." });
	}
	const mode = req.body?.mode === "web" ? "web" : "page";
	const label = String(req.body?.label || "").slice(0, 180);
	const scrollX = Math.max(0, Math.min(1_000_000, Number(req.body?.scrollX) || 0));
	const scrollY = Math.max(0, Math.min(1_000_000, Number(req.body?.scrollY) || 0));
	const width = Math.max(0, Math.min(10_000, Number(req.body?.width) || 0));
	const height = Math.max(0, Math.min(10_000, Number(req.body?.height) || 0));
	const now = Date.now();
	watch.lastSeen = now;
	watch.lastFrameAt = now;
	watch.updatedAt = now;
	watch.frame = { html, mode, label, scrollX, scrollY, width, height };
	res.json({ ok: true, updatedAt: now });
});

app.get("/api/screen/frame", (req, res) => {
	res.set("Cache-Control", "no-store");
	if (!canModerateScreenRequest(req)) {
		return res.status(403).json({ error: "forbidden", message: "Solo creador, administradores y moderadores pueden usar esta herramienta." });
	}
	const watchId = String(req.query.watchId || "").slice(0, 80);
	const watch = screenWatches.get(watchId);
	if (
		!watch ||
		String(watch.from || "").toLowerCase() !== String(req.user.username || "").toLowerCase()
	) {
		return res.status(404).json({ error: "notfound", message: "La vista en directo ya no está activa." });
	}
	const viewer = getUser(req.user.username);
	const target = getUser(watch.to);
	if (!viewer || !target || !canViewScreenTarget(viewer, target)) {
		stopScreenWatch(watchId, {
			notifyTarget: true,
			notifyCreator: false,
			reason: "forbidden",
		});
		return res.status(403).json({
			error: "forbidden",
			message: "Ya no tienes permiso para mirar la pantalla de este usuario.",
		});
	}
	const online = isScreenTargetOnline(watch.to);
	const latest = Math.max(watch.lastSeen || 0, watch.lastFrameAt || 0, watch.createdAt || 0);
	if (!online && Date.now() - latest > SCREEN_WATCH_OFFLINE_MS) {
		stopScreenWatch(watchId, { notifyTarget: false, notifyCreator: false, reason: "offline" });
		return res.json({ active: false, reason: "offline", to: watch.to });
	}
	if (!watch.frame) {
		if (Date.now() - (watch.createdAt || 0) > 20_000) {
			stopScreenWatch(watchId, { notifyTarget: true, notifyCreator: false, reason: "timeout" });
			return res.json({ active: false, reason: "timeout", to: watch.to });
		}
		return res.json({ active: true, waiting: true, to: watch.to });
	}
	const since = Number(req.query.since) || 0;
	if (since && since === watch.updatedAt) {
		return res.json({ active: true, unchanged: true, updatedAt: watch.updatedAt, to: watch.to });
	}
	res.json({
		active: true,
		to: watch.to,
		updatedAt: watch.updatedAt,
		...watch.frame,
	});
});

app.post("/api/screen/control", sameOrigin, (req, res) => {
	res.set("Cache-Control", "no-store");
	if (!canModerateScreenRequest(req)) {
		return res.status(403).json({ error: "forbidden", message: "Solo creador, administradores y moderadores pueden usar esta herramienta." });
	}
	if (!screenControlRateOk(req.user.username)) {
		return res.status(429).json({ error: "rate", message: "Demasiados controles seguidos." });
	}
	const watchId = String(req.body?.watchId || "").slice(0, 80);
	const watch = screenWatches.get(watchId);
	if (
		!watch ||
		String(watch.from || "").toLowerCase() !== String(req.user.username || "").toLowerCase()
	) {
		return res.status(404).json({ error: "notfound", message: "La vista en directo ya no está activa." });
	}
	const viewer = getUser(req.user.username);
	const target = getUser(watch.to);
	if (!viewer || !target || !canViewScreenTarget(viewer, target)) {
		stopScreenWatch(watchId, {
			notifyTarget: true,
			notifyCreator: false,
			reason: "forbidden",
		});
		return res.status(403).json({
			error: "forbidden",
			message: "Ya no tienes permiso para controlar la pantalla de este usuario.",
		});
	}
	const event = req.body?.event;
	if (!event || typeof event !== "object" || Array.isArray(event)) {
		return res.status(400).json({ error: "invalid-event", message: "Evento de control no válido." });
	}
	const type = String(event.type || "");
	if (!["click", "move", "input", "key", "scroll", "drag", "wheel"].includes(type)) {
		return res.status(400).json({ error: "invalid-type", message: "Tipo de control no válido." });
	}
	let size = 0;
	try {
		size = JSON.stringify(event).length;
	} catch {
		return res.status(400).json({ error: "invalid-event", message: "Evento de control no válido." });
	}
	if (size > 12_000) {
		return res.status(413).json({ error: "too-large", message: "El evento de control es demasiado grande." });
	}
	watch.lastControlAt = Date.now();
	const delivered = sendUserEvent(watch.to, "screen-control", {
		watchId,
		from: req.user.username,
		event,
	});
	res.json({ ok: true, delivered });
});

const INVITE_NOTICES = {
	created: "Enlace de invitación creado.",
	revoked: "Invitación revocada.",
	requested: "Solicitud enviada. Un administrador o el creador la revisará.",
	approved: "Solicitud aprobada. El moderador ya puede generar su enlace.",
	denied: "Solicitud denegada.",
};

function invitesView(req, extra = {}) {
	const canCreate = canCreateDirectInvites(req.user);
	const canRequest = canRequestInvites(req.user);
	const canApprove = canApproveInviteRequests(req.user);
	return {
		user: req.user,
		canCreate,
		canRequest,
		canApprove,
		invites: canCreate ? listInvites(req.user.username) : [],
		requests: canApprove ? listInviteRequests({ status: "pending" }) : [],
		myRequests: canRequest ? listInviteRequests({ username: req.user.username }) : [],
		...extra,
	};
}

app.get("/invites", requireFeature("invites"), requireInviter, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		invitesPage(
			invitesView(req, {
				notice: INVITE_NOTICES[req.query.ok] || "",
				error: req.query.error ? String(req.query.error).slice(0, 200) : "",
			}),
		),
	);
});

app.post("/api/invites", requireDirectInviter, sameOrigin, (req, res) => {
	const result = createInvite(req.user.username);
	if (result.error) {
		res.set("Cache-Control", "no-store");
		return res.status(400).type("html").send(
			invitesPage(
				invitesView(req, {
					error:
						result.error === "limit"
							? `Has alcanzado el límite de ${result.limit} invitaciones activas.`
							: "No se pudo crear la invitación.",
				}),
			),
		);
	}
	audit(req, "invite.create", result.invite.id, "1 uso / 7 días");
	const origin = `${req.protocol}://${req.get("host")}`;
	const link = new URL(`/invite/${result.token}`, origin).href;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		invitesPage(
			invitesView(req, {
				newLink: link,
				notice: "Enlace creado. Cópialo ahora: no se volverá a mostrar.",
			}),
		),
	);
});

app.post("/api/invites/:id/revoke", sameOrigin, (req, res) => {
	const result = revokeInvite(req.params.id, req.user.username, {
		admin: req.user.role === "creator",
	});
	if (result.error) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("No se pudo revocar esa invitación.")}`,
		);
	}
	audit(req, "invite.revoke", req.params.id, "");
	res.redirect(303, "/invites?ok=revoked");
});

app.post("/api/invite-requests", requireInviteRequester, sameOrigin, (req, res) => {
	const result = createInviteRequest(req.user.username, req.body?.reason);
	if (result.error) {
		const message =
			result.error === "exists"
				? "Ya tienes una solicitud pendiente o aprobada."
				: result.error === "cooldown"
					? "Espera unos minutos antes de volver a solicitar un enlace."
					: "No se pudo enviar la solicitud.";
		return res.redirect(303, `/invites?error=${encodeURIComponent(message)}`);
	}
	audit(req, "invite.request.create", result.request.id, result.request.reason || "Sin motivo");
	res.redirect(303, "/invites?ok=requested");
});

app.post("/api/invite-requests/:id/approve", requireAdmin, sameOrigin, (req, res) => {
	const request = getInviteRequest(req.params.id);
	if (!request) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud ya no existe.")}`,
		);
	}
	const requester = getUser(request.username);
	if (!requester || requester.effectivelyBlocked || !canRequestInvites(requester)) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("El solicitante ya no es moderador o su cuenta no está disponible.")}`,
		);
	}
	if (String(request.username).toLowerCase() === String(req.user.username).toLowerCase()) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("No puedes aprobar tu propia solicitud.")}`,
		);
	}
	const result = resolveInviteRequest(request.id, "approved", req.user.username);
	if (result.error) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud ya no está pendiente.")}`,
		);
	}
	audit(req, "invite.request.approve", request.username, request.reason || "");
	res.redirect(303, "/invites?ok=approved");
});

app.post("/api/invite-requests/:id/deny", requireAdmin, sameOrigin, (req, res) => {
	const request = getInviteRequest(req.params.id);
	if (!request) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud ya no existe.")}`,
		);
	}
	const result = resolveInviteRequest(request.id, "denied", req.user.username);
	if (result.error) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud ya no está pendiente.")}`,
		);
	}
	audit(req, "invite.request.deny", request.username, request.reason || "");
	res.redirect(303, "/invites?ok=denied");
});

app.post("/api/invite-requests/:id/claim", sameOrigin, (req, res) => {
	const request = getInviteRequest(req.params.id);
	if (!request) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud ya no existe.")}`,
		);
	}
	if (String(request.username).toLowerCase() !== String(req.user.username).toLowerCase()) {
		return sendHttpError(req, res, 403, "Acceso restringido", "Esta solicitud no es tuya.");
	}
	if (!canRequestInvites(req.user)) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("Ya no tienes permiso para generar invitaciones.")}`,
		);
	}
	if (
		request.resolvedAt &&
		Date.now() - new Date(request.resolvedAt).getTime() > 7 * 24 * 60 * 60 * 1000
	) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La aprobación caducó. Pide una nueva solicitud.")}`,
		);
	}
	if (request.status === "fulfilled") {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("Ya generaste el enlace de esta solicitud. Si lo perdiste, pide otro.")}`,
		);
	}
	if (request.status !== "approved") {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("La solicitud todavía no está aprobada.")}`,
		);
	}
	const created = createInvite(req.user.username);
	if (created.error) {
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent(
				created.error === "limit"
					? `Has alcanzado el límite de ${created.limit} invitaciones activas.`
					: "No se pudo generar el enlace.",
			)}`,
		);
	}
	const fulfilled = fulfillInviteRequest(request.id, req.user.username, created.invite.id);
	if (fulfilled.error) {
		revokeInvite(created.invite.id, req.user.username, { admin: true });
		return res.redirect(
			303,
			`/invites?error=${encodeURIComponent("No se pudo completar la solicitud. Inténtalo de nuevo.")}`,
		);
	}
	const origin = `${req.protocol}://${req.get("host")}`;
	const link = new URL(`/invite/${created.token}`, origin).href;
	audit(req, "invite.request.claim", created.invite.id, "Enlace generado");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		invitesPage(
			invitesView(req, {
				newLink: link,
				notice: "Solicitud aprobada. Enlace generado: cópialo ahora, no se volverá a mostrar.",
			}),
		),
	);
});

app.get("/welcome", (req, res) => {
	const user = getUser(req.user.username);
	if (!needsGroupOnboarding(user)) {
		const target = safeNext(req.query.next);
		return res.redirect(303, target === "/welcome" ? "/" : target);
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		groupOnboardingPage({
			user,
			groups: listGroups().filter(isSelfEnrollableGroup),
			next: safeNext(req.query.next),
			error: req.query.error === "invalid" ? "Ese grupo ya no existe. Elige otro." : "",
		}),
	);
});

app.post("/api/account/group", sameOrigin, (req, res) => {
	const user = getUser(req.user.username);
	if (!user) return res.redirect(303, "/login");
	const target = safeNext(req.body.next);
	const next = target === "/welcome" || target.startsWith("/welcome?") ? "/" : target;
	if (isStaffRole(user.role) || user.group) {
		if (!user.groupOnboarded) markGroupOnboarded(user.username);
		return res.redirect(303, next);
	}
	if (user.groupOnboarded) return res.redirect(303, next);
	if (String(req.body.action || "") === "skip") {
		markGroupOnboarded(user.username);
		audit(req, "group.skip", "");
		return res.redirect(303, next);
	}
	const groupId = String(req.body.group || "").trim();
	let group = groupId ? getGroup(groupId) : null;
	if (!group) {
		const course = String(req.body.curso || "").trim();
		const letter = String(req.body.letra || "").trim().toUpperCase();
		if (course && /^[A-F]$/.test(letter)) {
			const wanted = `${course}${letter}`.toLowerCase();
			group =
				listGroups().find((entry) => String(entry.name).toLowerCase() === wanted) || null;
		}
	}
	if (!group || !isSelfEnrollableGroup(group)) {
		return res.redirect(
			303,
			`/welcome?error=invalid&next=${encodeURIComponent(next)}`,
		);
	}
	setUserGroup(user.username, group.id);
	closeUserConnections(user.username);
	syncClassChats();
	audit(req, "group.self", group.name);
	res.redirect(303, next);
});

app.use((req, res, next) => {
	if (
		req.method !== "GET" ||
		req.path === "/welcome" ||
		req.path.startsWith("/api/")
	) {
		return next();
	}
	const accept = String(req.get("accept") || "");
	if (!accept.includes("text/html")) return next();
	const user = getUser(req.user.username);
	// Si debe cambiar la contraseña, /account tiene prioridad. Si no, el aviso de
	// onboarding lo devolvería a /welcome y /welcome volvería a /account.
	if (
		req.user.mustChangePassword &&
		(req.path === "/account" || req.path.startsWith("/account/"))
	) {
		return next();
	}
	if ((req.user?.testUser || req._testUser) && SANDBOX_UPSTREAM && !SANDBOX_UPSTREAM_MODE) {
		// Con backend demo activo, el onboarding lo hace la instancia demo
		// con su BD; el estado en memoria de esta instancia no aplica.
		return next();
	}
	const needsOnboarding =
		req.user?.testUser || req._testUser
			? !isSandboxOnboarded(req.user?.username || req._testUser)
			: needsGroupOnboarding(user);
	if (!needsOnboarding) return next();
	const nextUrl = req.originalUrl || "/";
	return res.redirect(303, `/welcome?next=${encodeURIComponent(nextUrl)}`);
});

app.use((req, res, next) => {
	const settings = getSettings();
	if (!settings.requireMfaForStaff || !isStaffRole(req.user.role)) return next();
	if (isMfaEnabled(req.user.username)) return next();
	const allowed =
		req.path === "/account" ||
		req.path === "/account/mfa" ||
		req.path.startsWith("/api/account/mfa/") ||
		req.path === "/logout" ||
		req.path === "/api/me" ||
		req.path === "/api/session/events" ||
		req.path.startsWith("/api/account/password");
	if (allowed) return next();
	if (req.path.startsWith("/api/")) {
		return res.status(403).json({ error: "mfa_required" });
	}
	return res.redirect(303, "/account?mfa=required");
});

app.param("username", (req, res, next, value) => {
	if (!isStaffRole(req.user?.role)) return next();
	const target = getUser(value);
	if (!target) return next();
	if (target.username.toLowerCase() === String(req.user.username).toLowerCase()) {
		return next();
	}
	if (target.role === "creator") {
		return res.redirect(303, "/admin?error=creator-protected");
	}
	if (req.user?.role === "creator") return next();
	if (!canManageRole(req.user?.role, target.role)) {
		addAudit({
			actor: req.user?.username || "",
			action: "admin.forbidden",
			target: target.username,
			detail: `${req.user?.role || "sin rol"} -> ${target.role}`,
			ip: clientIp(req),
			userAgent: clientUa(req),
		});
		return res.redirect(303, "/admin?error=forbidden");
	}
	next();
});

app.all(
	["/coffee", "/teapot"],
	express.text({ type: "message/coffeepot", limit: "4kb" }),
	handleHtcpcp,
);

app.post("/api/panic", requireAuth, sameOrigin, (req, res) => {
	const until = activatePanic(req._deviceId);
	closeConnectionsForDevice(req._deviceId);
	audit(req, "panic.activate", "", `hasta ${new Date(until).toISOString()}`);
	res.redirect(303, CLASSROOM_URL);
});

app.get("/api/me", (req, res) => {
	const user = getUser(req.user.username);
	res.set("Cache-Control", "no-store");
	res.json({
		username: req.user.username,
		role: req.user.role,
		roles: Array.isArray(user?.roles) && user.roles.length ? user.roles : [req.user.role],
		mustChangePassword: req.user.mustChangePassword,
		icon: user?.icon || null,
		blockedSites: user?.blockedSites || [],
		schedule: user?.schedule || null,
	});
});

app.get("/api/session/events", (req, res) => {
	res.status(200).set({
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache, no-store, must-revalidate",
		Connection: "keep-alive",
		"X-Accel-Buffering": "no",
	});
	if (typeof res.flushHeaders === "function") res.flushHeaders();
	res.write("retry: 2000\n\n");
	const entry = registerSessionStream(req.user.username, req.user.id, res);
	res.write(`event: ready\ndata: ${JSON.stringify({ username: req.user.username })}\n\n`);
	const viewerKey = String(req.user.username || "").toLowerCase();
	for (const watch of screenWatches.values()) {
		if (String(watch.to || "").toLowerCase() !== viewerKey) continue;
		const watchViewer = getUser(watch.from);
		const watchTarget = getUser(watch.to);
		if (
			!watchViewer ||
			!watchTarget ||
			!canViewScreenTarget(watchViewer, watchTarget)
		) {
			continue;
		}
		try {
			watch.lastSeen = Date.now();
			res.write(
				`event: screen-watch\ndata: ${JSON.stringify({ watchId: watch.watchId, from: watch.from })}\n\n`,
			);
		} catch {}
	}
	const heartbeat = setInterval(() => {
		try {
			res.write(": keep-alive\n\n");
		} catch {}
	}, 25_000);
	if (heartbeat.unref) heartbeat.unref();
	const cleanup = () => {
		clearInterval(heartbeat);
		removeSessionStream(entry);
	};
	req.on("close", cleanup);
	res.on("close", cleanup);
});

app.get("/avatar/:user", (req, res) => {
	const target = getUser(req.params.user);
	if (!target) return res.status(404).end();
	const file = avatarFile(target.username);
	if (!file) return res.status(404).end();
	res.set("Cache-Control", "private, max-age=300");
	res.set("X-Content-Type-Options", "nosniff");
	res.set("Content-Disposition", 'inline; filename="avatar"');
	res.type(file.type).sendFile(file.path);
});

app.get("/api/search", (req, res) => {
	const q = String(req.query.q || "").trim().slice(0, 100);
	if (q.length < 2) {
		return res.json({ bookmarks: [], history: [], sections: [] });
	}
	const lower = q.toLowerCase();
	const bookmarks = listBookmarks(req.user.username)
		.filter(
			(entry) =>
				String(entry.label || "").toLowerCase().includes(lower) ||
				String(entry.url || "").toLowerCase().includes(lower),
		)
		.slice(0, 6)
		.map((entry) => ({ label: entry.label, url: entry.url }));
	const history = getActivity({ username: req.user.username, limit: 6, search: q }).map(
		(entry) => ({
			label: entry.query ? `Búsqueda: ${entry.query}` : entry.url,
			url: entry.url || "",
			query: entry.query || "",
			at: entry.at,
		}),
	);
	const sections = [
		["Inicio", "/"],
		["Agenda", "/agenda"],
		["Favoritos", "/bookmarks"],
		["Historial", "/history"],
		["Chat", "/chat"],
		["Juegos", "/games"],
		["Mi cuenta", "/account"],
	];
	if (isStaffRole(req.user.role)) {
		sections.push(
			["Resumen de administración", "/admin/overview"],
			["Usuarios", "/admin"],
			["Sesiones", "/admin/sessions"],
			["Actividad", "/admin/activity"],
			["Auditoría", "/admin/audit"],
			["Solicitudes", "/admin/requests"],
			["Estadísticas", "/admin/stats"],
			["Agenda del centro", "/admin/agenda"],
		);
	}
	if (isAdminRole(req.user.role)) {
		sections.push(
			["Seguridad", "/admin/security"],
			["Tráfico", "/admin/traffic"],
			["Vigilancia", "/admin/monitor"],
			["Uso del panel", "/admin/usage"],
			["Ajustes", "/admin/settings"],
		);
	}
	if (req.user.role === "creator") {
		sections.push(["Sistema", "/admin/system"]);
	}
	res.set("Cache-Control", "no-store");
	res.json({
		bookmarks,
		history,
		sections: sections
			.filter(([label]) => label.toLowerCase().includes(lower))
			.slice(0, 8)
			.map(([label, href]) => ({ label, href })),
	});
});

app.get("/api/navigate-check", async (req, res) => {
	if (isStaffRole(req.user.role) && !getSettings().proxyAllowStaffBrowsing) {
		return res.status(200).json({
			blocked: true,
			reason: "staff",
			message:
				"La navegación está desactivada para cuentas de administración y moderación. Usa una cuenta de alumno para navegar.",
		});
	}
	const url = String(req.query.url || "");
	let parsed;
	try {
		parsed = new URL(url);
		if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) {
			throw new Error("bad");
		}
	} catch {
		return res.status(400).json({ error: "invalid-url" });
	}
	if (await isPrivateDestination(parsed.hostname)) {
		return res.status(200).json({
			blocked: true,
			reason: "private",
			message: "Los destinos locales o privados no están permitidos.",
			host: parsed.hostname,
		});
	}
	const result = checkUrlPolicy(getUser(req.user.username), parsed.href);
	if (result.reason === "quarantine") {
		recordQuarantineAttempt(
			req,
			req.user,
			parsed.href,
			`Intento de navegación a ${parsed.hostname}`,
		);
	}
	res.set("Cache-Control", "no-store");
	res.json({ ...result, host: parsed.hostname });
});

app.post("/api/activity", sameOrigin, (req, res) => {
	recordActivity(req.user.username, {
		url: typeof req.body.url === "string" ? req.body.url : "",
		query: typeof req.body.query === "string" ? req.body.query : "",
	});
	res.status(204).end();
});

/* ------------------------------ chat interno ------------------------------ */

function chatOnlineUsers() {
	return liveOnlineUsers();
}

function chatOnlineIcons(names) {
	const wanted = new Set((names || []).map((name) => String(name).toLowerCase()));
	const out = {};
	for (const entry of listUsers()) {
		if (entry.icon && wanted.has(String(entry.username).toLowerCase())) {
			out[entry.username] = entry.icon;
		}
	}
	return out;
}

function chatChannelOf(req, fallback = "general") {
	return String(req.query.channel || req.body?.channel || fallback).slice(0, 80) || "general";
}

function chatEnriched(messages, user, meta) {
	return messages.map((message) => enrichChatMessage(message, user, meta));
}

const lastChatPush = new Map();
const chatOpenAt = new Map();

function markChatOpen(username) {
	const key = String(username || "").toLowerCase();
	if (key) chatOpenAt.set(key, Date.now());
}

function broadcastChatUpdate(message) {
	const channel = getChatChannel(message.channelId);
	if (!channel) return;
	const payload = {
		channelId: channel.id,
		messageId: message.id,
		username: message.username,
		at: message.at,
	};
	for (const username of [...sessionStreams.keys()]) {
		if (isChannelMember(username, channel.id)) {
			sendUserEvent(username, "chat-update", payload);
		}
	}
}

function broadcastSupportRemoved(owner, channelId, reason, { skipOwner = false } = {}) {
	if (!channelId) return;
	const payload = {
		channelId,
		owner: owner || "",
		reason: String(reason || "closed"),
	};
	const recipients = new Set();
	if (!skipOwner && owner) recipients.add(String(owner).toLowerCase());
	for (const entry of listUsers()) {
		if (["creator", "admin", "moderator"].includes(entry.role)) {
			recipients.add(String(entry.username || "").toLowerCase());
		}
	}
	for (const name of recipients) sendUserEvent(name, "chat-channel-removed", payload);
}

async function notifyChatMessage(message, sender) {
	if (!getSettings().pushEnabled) return;
	const channel = getChatChannel(message.channelId);
	if (!channel) return;
	const users = listUsers();
	const senderInfo = users.find((user) => user.username.toLowerCase() === sender.toLowerCase());
	const icon = senderInfo?.icon?.url || "/icon.png";
	const mentions = new Set(
		(Array.isArray(message.mentions) ? message.mentions : []).map((name) =>
			String(name).toLowerCase(),
		),
	);
	const text = String(message.text || "").trim();
	const baseBody = text || (message.attachment ? "Te ha enviado un archivo" : "Nuevo mensaje");
	const now = Date.now();
	const busy = new Set();
	const activeCutoff = now - 8_000;
	for (const [name, at] of chatOpenAt) {
		if (at >= activeCutoff) busy.add(name);
		else chatOpenAt.delete(name);
	}
	for (const user of users) {
		if (user.username.toLowerCase() === sender.toLowerCase()) continue;
		if (user.effectivelyBlocked) continue;
		if (
			channel.type !== "public" &&
			!channel.members.some(
				(member) => String(member).toLowerCase() === user.username.toLowerCase(),
			)
		) {
			continue;
		}
		const notify = user.notify || {};
		const mentioned = mentions.has(user.username.toLowerCase());
		let title = "";
		if (channel.type === "dm") {
			if (notify.dm === false) continue;
			title = sender;
		} else if (mentioned) {
			if (notify.mentions === false) continue;
			title = `${sender} te ha mencionado`;
		} else if (channel.type === "class" || channel.type === "group") {
			if (notify.all !== true) continue;
			title = `${channel.name} · ${sender}`;
		} else {
			continue;
		}
		if (busy.has(user.username.toLowerCase())) continue;
		if (channel.type !== "dm" && !mentioned) {
			const key = `${user.username.toLowerCase()}:${channel.id}`;
			const last = lastChatPush.get(key) || 0;
			if (now - last < 60_000) continue;
			lastChatPush.set(key, now);
		}
		const body =
			notify.preview === false ? "Tienes un mensaje nuevo" : baseBody.slice(0, 140);
		await sendToUser(user.username, {
			title,
			body,
			icon,
			url: `/chat?channel=${encodeURIComponent(channel.id)}&message=${encodeURIComponent(message.id)}`,
			tag: `chat-${channel.id}`,
		});
	}
}

app.get(["/chat/soporte", "/chat/support"], requireFeature("chat"), requireCapability("chat.access"), (req, res) => {
	const channel = startSupportChat(req.user.username);
	const closed = req.query.closed
		? req.query.discarded
			? "&ok=support_discarded"
			: "&ok=support_closed"
		: "";
	res.redirect(303, `/chat?channel=${encodeURIComponent(channel.id)}${closed}`);
});

app.get("/chat", requireFeature("chat"), requireCapability("chat.access"), (req, res) => {
	const settings = getSettings();
	const canModerate = isChatModerator(req.user);
	const friendNotices = {
		"friend-request": "Solicitud de amistad enviada.",
		"friend-accepted": "Solicitud aceptada. Ya sois amigos.",
		"friend-rejected": "Solicitud rechazada.",
		"friend-cancelled": "Solicitud cancelada.",
		"friend-removed": "Amistad eliminada.",
	};
	const notice =
		req.query.ok === "sent"
			? "Mensaje enviado."
			: req.query.ok === "deleted"
				? "Mensaje eliminado."
				: req.query.ok === "support_closed"
					? "El caso de soporte se ha cerrado y su conversación se ha borrado."
					: req.query.ok === "support_discarded"
						? "El caso de soporte se ha descartado y su conversación se ha borrado."
						: req.query.ok === "support_cleared"
							? "Has limpiado la conversación de soporte. Empiezas de cero."
							: req.query.ok === "support_cleared_ticket"
								? "Has limpiado la conversación y cancelado el ticket de soporte. Empiezas de cero."
								: friendNotices[req.query.ok] || "";
	const error = CHAT_ERRORS[req.query.error] || FRIEND_ERRORS[req.query.error] || "";
	const roles = chatUserMeta();
	if (settings.chatEnabled && isStaffRole(req.user.role)) {
		markSupportOpened(chatChannelOf(req), req.user.username);
	}
	const channels = settings.chatEnabled
		? decorateChatChannels(listChatChannels(req.user.username), roles)
		: [];
	const onlineUsers = settings.chatShowOnline
		? hideCreatorData(req, chatOnlineUsers(), (name) => name)
		: [];
	const allChatUsers = hideCreatorData(req, listUsers(), (entry) => entry.username).filter(
		(entry) =>
			entry.username.toLowerCase() !== req.user.username.toLowerCase() &&
			!entry.effectivelyBlocked,
	);
	const friendState = getFriendState(req.user.username);
	const friendSet = new Set(friendState.friends.map((name) => name.toLowerCase()));
	const incomingSet = new Set(friendState.incoming.map((name) => name.toLowerCase()));
	const outgoingSet = new Set(friendState.outgoing.map((name) => name.toLowerCase()));
	const friendEntries = allChatUsers.filter((entry) =>
		friendSet.has(entry.username.toLowerCase()),
	);
	const requestableUsers = allChatUsers.filter((entry) => {
		const name = entry.username.toLowerCase();
		return !friendSet.has(name) && !incomingSet.has(name) && !outgoingSet.has(name);
	});
	let currentChannel = chatChannelOf(req);
	if (!channels.some((channel) => channel.id === currentChannel)) {
		currentChannel = channels[0]?.id || "general";
	}
	let messages = [];
	let latestSeq = 0;
	let revision = 0;
	let pinned = [];
	let readSeq = 0;
	let readSeqs = {};
	let hasMore = false;
	if (settings.chatEnabled) {
		const result = listChat({
			username: req.user.username,
			channelId: currentChannel,
			after: 0,
			limit: 200,
		});
		if (!result.error) {
			messages = chatEnriched(result.messages, req.user, roles);
			latestSeq = result.latestSeq;
			revision = result.revision;
			pinned = chatEnriched(result.pinned || [], req.user, roles);
			readSeq = result.readSeq || 0;
			readSeqs = getChannelReadSeqs(currentChannel);
			hasMore = !!result.hasMore;
		}
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		chatPage({
			user: req.user,
			settings,
			messages,
			pinned,
			readSeq,
			readSeqs,
			hasMore,
			latestSeq,
			revision,
			online: onlineUsers.length,
			onlineUsers,
			channels,
			currentChannel,
			users: allChatUsers,
			friends: friendEntries,
			incomingRequests: friendState.incoming,
			outgoingRequests: friendState.outgoing,
			requestableUsers,
			canModerate,
			canDelete: hasCapability(req.user, "chat.delete.any"),
			notice,
			error,
		}),
	);
});

app.get("/api/chat/unread", (req, res) => {
	const settings = getSettings();
	if (!settings.chatEnabled) return res.json({ enabled: false, unread: 0, latestSeq: 0 });
	markChatOpen(req.user.username);
	res.set("Cache-Control", "no-store");
	res.json({ enabled: true, ...getChatUnread(req.user.username), currentUser: req.user.username });
});

app.get("/api/chat/channels", (req, res) => {
	const settings = getSettings();
	if (!settings.chatEnabled) return res.status(403).json({ error: "disabled" });
	markChatOpen(req.user.username);
	const online = settings.chatShowOnline
		? hideCreatorData(req, chatOnlineUsers(), (name) => name)
		: [];
	res.set("Cache-Control", "no-store");
	res.json({
		channels: decorateChatChannels(listChatChannels(req.user.username)),
		online,
		onlineIcons: chatOnlineIcons(online),
	});
});

app.post("/api/chat/channels/dm", sameOrigin, (req, res) => {
	const target = getUser(req.body.username || "");
	if (!target || target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.status(403).json({
			error: "not_friends",
			message: "Solo puedes abrir un chat privado con amigos.",
		});
	}
	if (!hasCapability(req.user, "chat.dm.anyone") && !areFriends(req.user.username, target.username)) {
		return res.status(403).json({
			error: "not_friends",
			message: "Solo puedes abrir un chat privado con amigos.",
		});
	}
	const result = getOrCreateDmChannel(req.user.username, target.username);
	if (result.error) return res.status(400).json({ error: result.error });
	res.status(201).json({ channel: decorateChatChannels([result.channel])[0] });
});

app.post("/api/chat/channels/group", sameOrigin, requireCapability("chat.group.create"), (req, res) => {
	const known = new Set(listUsers().map((entry) => entry.username.toLowerCase()));
	const members = (Array.isArray(req.body.members) ? req.body.members : [req.body.members])
		.map((member) => String(member || "").trim())
		.filter((member) => member && known.has(member.toLowerCase()));
	if (!hasCapability(req.user, "chat.group.anyone")) {
		const nonFriend = members.find(
			(member) =>
				member.toLowerCase() !== req.user.username.toLowerCase() &&
				!areFriends(req.user.username, member),
		);
		if (nonFriend) {
			return res.status(400).json({
				error: "not_friends",
				message: `${nonFriend} no es tu amigo. Añádelo primero.`,
			});
		}
	}
	const result = createGroupChannel(req.user.username, req.body.name, members);
	if (result.error) return res.status(400).json({ error: result.error });
	audit(req, "chat.channel", result.channel.name, "grupo");
	res.status(201).json({ channel: result.channel });
});

function friendRedirect(req, res, key, value) {
	const next = safeNext(req.body.next || "/chat");
	const parsed = new URL(next, "http://local.invalid");
	parsed.searchParams.set(key, value);
	return res.redirect(303, `${parsed.pathname}${parsed.search}`);
}

app.post("/api/friends/request", sameOrigin, (req, res) => {
	const target = getUser(req.body.username || "");
	if (!target || target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return friendRedirect(req, res, "error", "unavailable");
	}
	const result = sendFriendRequest(req.user.username, target.username);
	if (result.error) return friendRedirect(req, res, "error", result.error.replaceAll("_", "-"));
	audit(req, result.accepted ? "friend.accept" : "friend.request", target.username);
	return friendRedirect(req, res, "ok", result.accepted ? "friend-accepted" : "friend-request");
});

app.post("/api/friends/accept", sameOrigin, (req, res) => {
	const result = acceptFriendRequest(req.user.username, req.body.username || "");
	if (result.error) return friendRedirect(req, res, "error", result.error);
	audit(req, "friend.accept", req.body.username || "");
	return friendRedirect(req, res, "ok", "friend-accepted");
});

app.post("/api/friends/reject", sameOrigin, (req, res) => {
	const result = rejectFriendRequest(req.user.username, req.body.username || "");
	if (result.error) return friendRedirect(req, res, "error", result.error);
	audit(req, "friend.reject", req.body.username || "");
	return friendRedirect(req, res, "ok", "friend-rejected");
});

app.post("/api/friends/cancel", sameOrigin, (req, res) => {
	const result = cancelFriendRequest(req.user.username, req.body.username || "");
	if (result.error) return friendRedirect(req, res, "error", result.error);
	audit(req, "friend.cancel", req.body.username || "");
	return friendRedirect(req, res, "ok", "friend-cancelled");
});

app.post("/api/friends/remove", sameOrigin, (req, res) => {
	const result = removeFriend(req.user.username, req.body.username || "");
	if (result.error) return friendRedirect(req, res, "error", result.error);
	stripLocalifySharesForUser(req.body.username || "");
	audit(req, "friend.remove", req.body.username || "");
	return friendRedirect(req, res, "ok", "friend-removed");
});

app.post("/api/chat/read", sameOrigin, (req, res) => {
	if (!getSettings().chatEnabled) return res.status(403).json({ error: "disabled" });
	const result = markChatRead(req.user.username, chatChannelOf(req), req.body.seq);
	if (result.error) return res.status(403).json({ error: result.error });
	res.status(204).end();
});

app.get("/api/chat/notifications", (req, res) => {
	const settings = getSettings();
	if (!settings.chatEnabled) return res.json({ enabled: false, messages: [], latestSeq: 0, unread: 0 });
	markChatOpen(req.user.username);
	const after = Math.max(0, Number.parseInt(req.query.after, 10) || 0);
	const result = listChatNotifications(req.user.username, { after, limit: 10 });
	res.set("Cache-Control", "no-store");
	res.json({
		enabled: true,
		messages: chatEnriched(result.messages, req.user, chatUserMeta()),
		latestSeq: result.latestSeq,
		unread: result.unread,
		currentUser: req.user.username,
	});
});

app.get("/api/chat/messages", (req, res) => {
	const settings = getSettings();
	if (!settings.chatEnabled) return res.status(403).json({ error: "disabled" });
	markChatOpen(req.user.username);
	const channelId = chatChannelOf(req);
	const after = Math.max(0, Number.parseInt(req.query.after, 10) || 0);
	const before = Math.max(0, Number.parseInt(req.query.before, 10) || 0);
	const result = listChat({
		username: req.user.username,
		channelId,
		after,
		before,
		limit: 200,
	});
	if (result.error) return res.status(403).json({ error: result.error });
	const roles = chatUserMeta();
	const online = settings.chatShowOnline
		? hideCreatorData(req, chatOnlineUsers(), (name) => name)
		: null;
	res.set("Cache-Control", "no-store");
	res.json({
		...result,
		messages: chatEnriched(result.messages, req.user, roles),
		pinned: chatEnriched(result.pinned || [], req.user, roles),
		readSeqs: getChannelReadSeqs(channelId),
		typing: typingUsers(channelId, req.user.username).map(
			(name) => getChatAlias(req.user.username, name) || name,
		),
		online,
		onlineIcons: chatOnlineIcons(online || []),
		canModerate: isChatModerator(req.user),
		allowUserDelete: !!settings.chatAllowUserDelete,
		maxLength: settings.chatMaxLength,
		currentUser: req.user.username,
		unread: getChatUnread(req.user.username).unread,
	});
});

app.post("/api/chat/messages", sameOrigin, requireCapability("chat.send"), async (req, res) => {
	const json = wantsChatJson(req);
	const includeLyrics = String(req.body.includeLyrics ?? "1") !== "0";
	const requestedChannel = String(req.body.channel || "").trim();
	if (!requestedChannel) {
		if (!json) return res.redirect(303, "/chat?error=channel_required");
		return res.status(400).json({
			error: "channel_required",
			message: CHAT_ERRORS.channel_required,
		});
	}
	const supportChoice = String(req.body.supportChoice || "").trim();
	const result = postChatMessage(req.user.username, req.body.text, {
		channelId: requestedChannel,
		attachmentId: String(req.body.attachment || ""),
		replyTo: String(req.body.reply || ""),
	});
	if (result.error) {
		if (!json) return res.redirect(303, `/chat?error=${encodeURIComponent(result.error)}`);
		const status = result.error === "disabled" ? 403 : result.error === "slow" || result.error === "rate" ? 429 : 400;
		return res.status(status).json({
			error: result.error,
			message: CHAT_ERRORS[result.error] || "No se pudo enviar el mensaje.",
			retryAfter: result.retryAfter || 0,
		});
	}
	if (findSongLink(result.message.text)) {
		const candidate = { ...result.message };
		try {
			await Promise.race([
				enrichMessageSong(candidate, { lyrics: includeLyrics }),
				new Promise((_, reject) => setTimeout(() => reject(new Error("lyrics timeout")), 7000)),
			]);
			if (candidate.song) {
				result.message.song = candidate.song;
				touchChat();
			}
		} catch {}
	}
	broadcastChatUpdate(result.message);
	notifyChatMessage(result.message, req.user.username).catch(() => {});
	const support = await handleSupportMessage(requestedChannel, req.user.username, {
		text: String(req.body.text || ""),
		supportChoice,
	});
	const supportMessages = Array.isArray(support.messages) ? support.messages : [];
	for (const supportMessage of supportMessages) {
		broadcastChatUpdate(supportMessage);
		notifyChatMessage(supportMessage, supportMessage.username).catch(() => {});
	}
	if (support.deletedChannelId) {
		broadcastSupportRemoved(
			support.owner || req.user.username,
			support.deletedChannelId,
			support.discarded ? "discarded" : "closed",
			{ skipOwner: !!support.resolved || !!support.discarded },
		);
	}
	if (support.resolved || support.discarded) {
		if (!json) {
			return res.redirect(
				303,
				support.discarded ? "/chat?ok=support_discarded" : "/chat/soporte?closed=1",
			);
		}
		return res.status(201).json({
			ok: true,
			resolved: !!support.resolved,
			discarded: !!support.discarded,
			reply: support.reply || "",
			channelId: support.channelId || "",
			deletedChannelId: support.deletedChannelId || "",
		});
	}
	if (!json) return res.redirect(303, "/chat?ok=sent");
	res.status(201).json({
		message: enrichChatMessage(result.message, req.user, chatUserMeta()),
		supportMessages: supportMessages.map((message) =>
			enrichChatMessage(message, req.user, chatUserMeta()),
		),
		deletedChannelId: support.deletedChannelId || "",
	});
});

app.get("/api/chat/tickets/:id", sameOrigin, (req, res) => {
	const ticket = getSupportTicket(req.params.id);
	if (!ticket) return res.status(404).json({ error: "notfound" });
	const allowed =
		hasCapability(req.user, "chat.tickets.all") ||
		(hasCapability(req.user, "chat.tickets.view") && ticket.area === "mod");
	if (!allowed) return res.status(403).json({ error: "forbidden" });
	res.set("Cache-Control", "no-store");
	res.json({ ticket });
});

app.get("/api/chat/support/:channelId/ai-context", sameOrigin, (req, res) => {
	const channel = getChatChannel(req.params.channelId);
	if (!channel || channel.type !== "support") {
		return res.status(404).json({ error: "notfound" });
	}
	if (!hasCapability(req.user, "chat.support.ai") || !isChannelMember(req.user.username, channel.id)) {
		return res.status(403).json({ error: "forbidden" });
	}
	if (!channel.support?.escalatedTo) {
		return res.status(403).json({ error: "not-escalated" });
	}
	const target = getUser(channel.owner);
	if (!target) return res.status(404).json({ error: "notfound" });
	if (target.role === "creator" && req.user.role !== "creator") {
		return res.status(403).json({ error: "forbidden" });
	}
	const context = buildUserContext(target.username, {
		tickets: listSupportTickets(target.username, 10),
		support: {
			path: (channel.support.history || []).map((item) => item.label),
			detail: channel.support.answers?.detail || "",
			ai: channel.support.ai?.messages || [],
		},
	});
	const prompt = buildSupportAiPrompt({
		userContext: context || {},
		presetHistory: channel.support.history || [],
		summary: channel.support.ai?.summary || "",
		classification: channel.support.ai?.lastClassification || null,
		settings: getSettings(),
	});
	res.set("Cache-Control", "no-store");
	res.json({ context, prompt });
});

app.get("/api/chat/support/:channelId/context", sameOrigin, (req, res) => {
	const channel = getChatChannel(req.params.channelId);
	if (!channel || channel.type !== "support") {
		return res.status(404).json({ error: "notfound" });
	}
	if (!hasCapability(req.user, "chat.support.context") || !isChannelMember(req.user.username, channel.id)) {
		return res.status(403).json({ error: "forbidden" });
	}
	if (!channel.support?.escalatedTo) {
		return res.status(403).json({ error: "not-escalated" });
	}
	const target = getUser(channel.owner);
	if (!target) return res.status(404).json({ error: "notfound" });
	if (target.role === "creator" && req.user.role !== "creator") {
		return res.status(403).json({ error: "forbidden" });
	}
	const creators = creatorNameSet();
	const creatorViewer = req.user.role === "creator";
	const group = target.group ? getGroup(target.group) : null;
	const online = chatOnlineUsers().some(
		(name) => String(name).toLowerCase() === target.username.toLowerCase(),
	);
	const activity = getActivity({ username: target.username, limit: 12 });
	const relevantAudit = listAudit({ limit: 600 }).filter((event) => {
		if (
			!creatorViewer &&
			(creators.has(String(event.actor || "").toLowerCase()) ||
				creators.has(String(event.target || "").toLowerCase()))
		) {
			return false;
		}
		const actor = String(event.actor || "").toLowerCase();
		const eventTarget = String(event.target || "").toLowerCase();
		const wanted = target.username.toLowerCase();
		return actor === wanted || eventTarget === wanted;
	});
	const securityPrefixes = ["security.", "panic.", "login.failed", "mfa.", "user.block"];
	const isSecurityEvent = (event) =>
		securityPrefixes.some((prefix) =>
			String(event.action || "").toLowerCase().startsWith(prefix),
		);
	const security = relevantAudit.filter(isSecurityEvent).slice(0, 8);
	const auditEvents = relevantAudit
		.filter(
			(event) =>
				!isSecurityEvent(event) &&
				String(event.action || "").toLowerCase() !== "login.success",
		)
		.slice(0, 12);
	const sessions = sessionsForUser(target.username)
		.slice(0, 5)
		.map((session) => ({
			id: session.id,
			createdAt: session.createdAt,
			lastSeenAt: session.lastSeenAt,
			lastActiveAt: session.lastActiveAt || session.lastSeenAt,
			ip: session.ip,
			userAgent: session.userAgent,
		}));
	const tickets = listSupportTickets(target.username, 8);
	const ticket = channel.support?.ticketId
		? getSupportTicket(channel.support.ticketId)
		: null;
	const ai = channel.support?.ai
		? {
				calls: channel.support.ai.usage?.requests || 0,
				input: channel.support.ai.usage?.input || 0,
				output: channel.support.ai.usage?.output || 0,
				cost: channel.support.ai.usage?.cost || 0,
				lastError: channel.support.ai.lastError || null,
				lastAt: channel.support.ai.lastAt || null,
				lastClassification: channel.support.ai.lastClassification || null,
				classifications: Array.isArray(channel.support.ai.classifications)
					? channel.support.ai.classifications.slice(-10).map((item) => ({
							at: item.at || "",
							text: String(item.text || "").slice(0, 180),
							status: item.status || "",
							type: item.type || "",
							label: item.label || "",
							probability: Number(item.probability) || 0,
							confidence: Number(item.confidence) || 0,
							disrespectProbability: Number(item.disrespectProbability) || 0,
							error: item.error || "",
						}))
					: [],
			}
		: null;
	const canManage = canManageUser(req, target);
	const canAdmin = isAdminRole(req.user.role);
	res.set("Cache-Control", "no-store");
	res.json({
		user: {
			username: target.username,
			role: target.role,
			roles: target.roles,
			group: group ? group.name : "",
			online,
			createdAt: target.createdAt || "",
			lastSeenAt: target.lastSeenAt || "",
			blocked: !!target.effectivelyBlocked,
			blockedUntil: target.blockedUntil || null,
			icon: target.icon || null,
		},
		activity,
		audit: auditEvents,
		security,
		sessions,
		tickets,
		ticket,
		ai,
		links: {
			profile: `/u/${encodeURIComponent(target.username)}`,
			activity: `/admin/activity?user=${encodeURIComponent(target.username)}`,
			audit: `/admin/audit?actor=${encodeURIComponent(target.username)}`,
			sessions: `/admin/sessions?user=${encodeURIComponent(target.username)}`,
			admin: canAdmin ? "/admin" : "",
			logs: canAdmin ? "/admin/logs" : "",
		},
		can: {
			manage: canManage,
			admin: canAdmin,
			logs: canAdmin,
			aiContext: canAdmin,
		},
	});
});

app.post("/api/chat/tickets/:id/reply", sameOrigin, requireCapability("chat.tickets.reply"), (req, res) => {
	const result = staffReplyToSupport(
		req.params.id,
		req.user.username,
		String(req.body.text || ""),
	);
	if (result.error) {
		return res
			.status(result.error === "forbidden" ? 403 : result.error === "closed" ? 409 : 404)
			.json({
				error: result.error,
				message:
					result.error === "forbidden"
						? "No tienes permisos para responder a este ticket."
						: result.error === "closed"
							? "El ticket ya está cerrado."
							: "El ticket no existe.",
			});
	}
	broadcastChatUpdate(result.message);
	notifyChatMessage(result.message, result.message.username).catch(() => {});
	res.json({
		ok: true,
		ticket: result.ticket,
		message: enrichChatMessage(result.message, req.user, chatUserMeta()),
	});
});

app.post("/api/chat/tickets/:id/claim", sameOrigin, requireCapability("chat.tickets.claim"), (req, res) => {
	const result = claimSupportTicket(req.params.id, req.user.username);
	if (result.error) {
		return res
			.status(result.error === "forbidden" ? 403 : result.error === "closed" ? 409 : 404)
			.json({ error: result.error });
	}
	res.json({ ok: true, ticket: result.ticket });
});

function closeTicketRoute(req, res, discard) {
	const result = closeSupportTicket(req.params.id, req.user.username, { discard });
	if (result.error) {
		return res.status(result.error === "forbidden" ? 403 : 404).json({ error: result.error });
	}
	for (const message of result.cardMessages || []) {
		broadcastChatUpdate(message);
	}
	broadcastSupportRemoved(result.owner, result.deletedChannelId, result.ticket.status);
	res.json({ ok: true, ticket: result.ticket });
}

app.post("/api/chat/tickets/:id/close", sameOrigin, requireCapability("chat.tickets.close"), (req, res) => {
	closeTicketRoute(req, res, false);
});

app.post("/api/chat/tickets/:id/discard", sameOrigin, requireCapability("chat.tickets.discard"), (req, res) => {
	closeTicketRoute(req, res, true);
});

app.post("/api/chat/support/clear", sameOrigin, requireCapability("chat.support.clear"), (req, res) => {
	const result = clearSupportChat(req.user.username);
	for (const message of result.cardMessages || []) {
		broadcastChatUpdate(message);
	}
	broadcastSupportRemoved(result.owner, result.deletedChannelId, "discarded", {
		skipOwner: true,
	});
	res.json({ ok: true, channelId: result.channelId, ticketIds: result.ticketIds || [] });
});

app.post("/api/chat/messages/:id/edit", sameOrigin, requireCapability("chat.edit.own"), (req, res) => {
	const channelId = chatChannelOf(req);
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		return res.status(404).json({ error: "notfound", message: CHAT_ERRORS.notfound });
	}
	const result = editChatMessage(req.user.username, req.params.id, req.body.text, {
		channelId: message.channelId,
	});
	if (result.error) {
		const status = result.error === "forbidden" ? 403 : result.error === "notfound" ? 404 : 400;
		return res.status(status).json({
			error: result.error,
			message:
				result.error === "forbidden"
					? CHAT_ERRORS.edit_forbidden
					: CHAT_ERRORS[result.error] || "No se pudo editar el mensaje.",
		});
	}
	audit(req, "chat.edit", result.message.id);
	res.json({ message: enrichChatMessage(result.message, req.user, chatUserMeta()) });
});

app.post("/api/chat/messages/:id/pin", sameOrigin, requireCapability("chat.pin"), (req, res) => {
	const channelId = chatChannelOf(req);
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		return res.status(404).json({ error: "notfound", message: CHAT_ERRORS.notfound });
	}
	const pinned = req.path.endsWith("/pin") ? true : false;
	const result = pinChatMessage(req.user.username, req.params.id, channelId, pinned);
	if (result.error) return res.status(400).json({ error: result.error });
	audit(req, pinned ? "chat.pin" : "chat.unpin", result.message.id);
	res.json({
		message: enrichChatMessage(result.message, req.user, chatUserMeta()),
		pinned: chatEnriched(
			listChatPinned(req.user.username, message.channelId).messages || [],
			req.user,
			chatUserMeta(),
		),
	});
});

app.post("/api/chat/messages/:id/unpin", sameOrigin, requireCapability("chat.unpin"), (req, res) => {
	const channelId = chatChannelOf(req);
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		return res.status(404).json({ error: "notfound", message: CHAT_ERRORS.notfound });
	}
	const result = pinChatMessage(req.user.username, req.params.id, message.channelId, false);
	if (result.error) return res.status(400).json({ error: result.error });
	audit(req, "chat.unpin", result.message.id);
	res.json({
		message: enrichChatMessage(result.message, req.user, chatUserMeta()),
		pinned: chatEnriched(
			listChatPinned(req.user.username, message.channelId).messages || [],
			req.user,
			chatUserMeta(),
		),
	});
});

app.get("/api/chat/search", requireCapability("chat.search"), (req, res) => {
	const query = String(req.query.q || "").slice(0, 100);
	const channelId = String(req.query.channel || "").slice(0, 80);
	const result = searchChat(req.user.username, { query, channelId });
	if (result.error) return res.status(403).json({ error: result.error });
	res.set("Cache-Control", "no-store");
	res.json({
		messages: chatEnriched(result.messages, req.user, chatUserMeta()),
		channels: listChatChannels(req.user.username),
	});
});

app.post("/api/chat/alias", sameOrigin, requireCapability("chat.alias"), (req, res) => {
	if (!getSettings().chatEnabled) {
		return res.status(403).json({ error: "disabled", message: "El chat está desactivado." });
	}
	const target = getUser(String(req.body.username || ""));
	if (!target || target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.status(400).json({ error: "invalid-user", message: "Usuario no válido." });
	}
	const hasDm = listChatChannels(req.user.username).some(
		(channel) =>
			channel.type === "dm" &&
			String(channel.aliasTarget || "").toLowerCase() === target.username.toLowerCase(),
	);
	if (!hasDm) {
		return res
			.status(400)
			.json({ error: "not-contact", message: "Solo puedes poner apodo en un chat privado." });
	}
	const result = setChatAlias(req.user.username, target.username, req.body.alias);
	if (result.error) {
		return res.status(400).json({ error: result.error, message: "No se pudo guardar el apodo." });
	}
	res.set("Cache-Control", "no-store");
	res.json({
		ok: true,
		username: target.username,
		alias: result.alias,
		channels: listChatChannels(req.user.username),
	});
});

app.post("/api/chat/typing", sameOrigin, requireCapability("chat.typing"), (req, res) => {
	if (!getSettings().chatEnabled) return res.status(403).json({ error: "disabled" });
	const channelId = chatChannelOf(req);
	if (!isChannelMember(req.user.username, channelId)) {
		return res.status(403).json({ error: "channel" });
	}
	noteChatTyping(channelId, req.user.username);
	res.status(204).end();
});

app.post("/api/chat/polls", sameOrigin, requireCapability("chat.polls"), (req, res) => {
	const result = postChatPoll(req.user.username, {
		channelId: chatChannelOf(req),
		question: req.body.question,
		options: Array.isArray(req.body.options) ? req.body.options : String(req.body.options || "").split("\n"),
	});
	if (result.error) {
		const messages = {
			disabled: "El chat está desactivado.",
			channel: "No tienes acceso a este canal.",
			slow: `Espera ${result.retryAfter || 1} s antes de crear otra encuesta.`,
			rate: "Has creado demasiadas encuestas. Espera un minuto.",
			"invalid-poll": "Pon una pregunta y entre 2 y 6 opciones.",
		};
		const status =
			result.error === "disabled"
				? 403
				: result.error === "slow" || result.error === "rate"
					? 429
					: 400;
		return res.status(status).json({
			error: result.error,
			message: messages[result.error] || "No se pudo crear la encuesta.",
			retryAfter: result.retryAfter || 0,
		});
	}
	res.status(201).json({ message: enrichChatMessage(result.message, req.user, chatUserMeta()) });
});

app.post("/api/chat/polls/:id/vote", sameOrigin, requireCapability("chat.vote"), (req, res) => {
	const result = votePoll(req.user.username, req.params.id, req.body.option, chatChannelOf(req));
	if (result.error) return res.status(400).json({ error: result.error });
	res.json({ message: enrichChatMessage(result.message, req.user, chatUserMeta()) });
});

app.post("/api/chat/messages/:id/reaction", sameOrigin, requireCapability("chat.react"), (req, res) => {
	const result = toggleReaction(req.user.username, req.params.id, req.body.emoji, chatChannelOf(req));
	if (result.error) return res.status(400).json({ error: result.error });
	res.json({ message: enrichChatMessage(result.message, req.user, chatUserMeta()) });
});

app.post(
	"/api/chat/upload",
	sameOrigin,
	requireCapability("chat.upload"),
	(req, res, next) => {
		if (!getSettings().chatEnabled) return res.status(403).json({ error: "disabled" });
		if (!allowChatUpload(req.user.username, clientIp(req))) {
			res.set("Retry-After", "60");
			return res.status(429).json({ error: "rate" });
		}
		next();
	},
	express.raw({ type: "application/octet-stream", limit: "6mb" }),
	async (req, res) => {
	let fileName = String(req.headers["x-file-name"] || "archivo");
	try {
		fileName = decodeURIComponent(fileName);
	} catch {}
	const result = await saveChatUpload(req.user.username, req.body, {
		name: fileName,
		type: req.headers["x-file-type"],
		duration: req.headers["x-duration"],
		waveform: req.headers["x-waveform"],
		includeLyrics: String(req.headers["x-include-lyrics"] ?? "1") !== "0",
	});
	if (result.error) {
		const status =
			result.error === "too_large" || result.error === "quota" || result.error === "user_quota"
				? 413
				: result.error === "disk"
					? 507
					: 400;
		return res.status(status).json({ error: result.error });
	}
	res.status(201).json({ upload: result.upload });
	},
);

const lyricsSearchTimes = new Map();

function allowLyricsSearch(username) {
	const key = String(username || "").toLowerCase();
	const now = Date.now();
	const list = (lyricsSearchTimes.get(key) || []).filter((at) => now - at < 60_000);
	if (list.length >= 10) return false;
	if (list.length && now - list[list.length - 1] < 3_000) return false;
	list.push(now);
	lyricsSearchTimes.set(key, list);
	return true;
}

app.get("/api/chat/messages/:id/lyrics", requireCapability("chat.lyrics"), (req, res) => {
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		return res.status(404).json({ error: "notfound" });
	}
	const song = message.attachment?.song || message.song || null;
	if (!song?.lyricsKey) return res.json({ song: song || null, lyrics: null });
	const lyrics = getCachedLyrics(song.lyricsKey);
	res.set("Cache-Control", "no-store");
	res.json({ song, lyrics: lyrics && !lyrics.none ? lyrics : null });
});

app.post("/api/chat/messages/:id/lyrics/search", sameOrigin, requireCapability("chat.lyrics"), async (req, res) => {
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		return res.status(404).json({ error: "notfound" });
	}
	if (!allowLyricsSearch(req.user.username)) {
		return res.status(429).json({ error: "rate" });
	}
	const song = message.attachment?.song || message.song || {};
	const title = String(req.body?.title || song.title || "").trim().slice(0, 200);
	const artist = String(req.body?.artist || song.artist || "").trim().slice(0, 200);
	if (!title) return res.status(400).json({ error: "title" });
	const lyrics = await lookupLyrics(
		{
			title,
			artist,
			album: String(song.album || "").slice(0, 200),
			duration: Math.max(0, Math.round(Number(song.duration) || 0)),
		},
		{ force: true },
	);
	const updated = {
		...song,
		title,
		artist,
		lyricsKey: lyrics?.key || "",
		hasLyrics: Boolean(lyrics && !lyrics.none && ((lyrics.synced?.length || 0) > 0 || lyrics.plain)),
		source: lyrics?.source || "",
		url: lyrics?.url || "",
	};
	if (message.attachment?.song) message.attachment.song = updated;
	else message.song = updated;
	touchChat();
	res.set("Cache-Control", "no-store");
	res.json({
		song: updated,
		lyrics: lyrics && !lyrics.none ? lyrics : null,
	});
});

app.get("/api/chat/files/:id", requireCapability("chat.files"), (req, res) => {
	const message = getChatAttachmentMessage(req.params.id);
	if (!message) return res.status(404).end();
	const allowed = listChatChannels(req.user.username).some((channel) => channel.id === message.channelId);
	if (!allowed) return res.status(403).end();
	const file = getChatAttachment(req.params.id);
	if (!file) return res.status(404).end();
	const attachment = message.attachment;
	res.set("Cache-Control", "private, max-age=3600");
	res.set("X-Content-Type-Options", "nosniff");
	res.type(attachment.type || "application/octet-stream");
	const inline =
		/^(?:image|audio|video|text)\//.test(String(attachment.type || "")) ||
		attachment.type === "application/pdf" ||
		attachment.type === "application/json" ||
		attachment.type === "application/xml";
	res.set(
		"Content-Disposition",
		`${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(attachment.name || "archivo")}`,
	);
	res.sendFile(file.path);
});

app.post("/api/chat/messages/:id/delete", sameOrigin, requireCapability("chat.delete.own", "No tienes permiso para borrar mensajes."), (req, res) => {
	const json = wantsChatJson(req);
	const settings = getSettings();
	if (!settings.chatEnabled) {
		if (!json) return res.redirect(303, "/chat?error=disabled");
		return res.status(403).json({ error: "disabled", message: CHAT_ERRORS.disabled });
	}
	const message = getChatMessage(req.params.id);
	if (!message || !isChannelMember(req.user.username, message.channelId)) {
		if (!json) return res.redirect(303, "/chat?error=notfound");
		return res.status(404).json({ error: "notfound", message: CHAT_ERRORS.notfound });
	}
	const own = String(message.username).toLowerCase() === String(req.user.username).toLowerCase();
	const allowed =
		hasCapability(req.user, "chat.delete.any") ||
		(own && !!settings.chatAllowUserDelete && hasCapability(req.user, "chat.delete.own"));
	if (!allowed) {
		if (!json) return res.redirect(303, "/chat?error=forbidden");
		return res.status(403).json({ error: "forbidden", message: CHAT_ERRORS.forbidden });
	}
	deleteChatMessage(message.id);
	audit(req, "chat.delete", message.username, own ? "mensaje propio" : "moderación");
	if (!json) return res.redirect(303, "/chat?ok=deleted");
	res.status(204).end();
});

/* -------------------------------- favoritos -------------------------------- */

app.get("/api/bookmarks", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ bookmarks: listBookmarks(req.user.username) });
});

function bookmarkWantsJson(req) {
	return (
		req.is("application/json") ||
		String(req.get("accept") || "").includes("application/json")
	);
}

app.post("/api/bookmarks", sameOrigin, (req, res) => {
	const wantsJson = bookmarkWantsJson(req);
	const result = addBookmark(req.user.username, {
		label: String(req.body.label || ""),
		url: String(req.body.url || ""),
	});
	if (result.error) {
		if (!wantsJson) return res.redirect(303, `/bookmarks?error=${result.error}`);
		const status = result.error === "invalid-url" ? 400 : 409;
		return res.status(status).json({ error: result.error });
	}
	audit(req, "bookmark.create", result.bookmark.url);
	if (!wantsJson) return res.redirect(303, "/bookmarks?ok=created");
	res.status(201).json({ bookmark: result.bookmark });
});

app.post("/api/bookmarks/:id/update", sameOrigin, (req, res) => {
	const wantsJson = bookmarkWantsJson(req);
	const result = updateBookmark(req.user.username, req.params.id, {
		label: req.body.label === undefined ? undefined : String(req.body.label),
		url: req.body.url === undefined ? undefined : String(req.body.url),
	});
	if (result.error) {
		if (!wantsJson) return res.redirect(303, `/bookmarks?error=${result.error}`);
		return res.status(404).json({ error: result.error });
	}
	audit(req, "bookmark.update", result.bookmark.url);
	if (!wantsJson) return res.redirect(303, "/bookmarks?ok=updated");
	res.json({ bookmark: result.bookmark });
});

app.post("/api/bookmarks/:id/delete", sameOrigin, (req, res) => {
	const wantsJson = bookmarkWantsJson(req);
	const result = deleteBookmark(req.user.username, req.params.id);
	if (result.error) {
		if (!wantsJson) return res.redirect(303, `/bookmarks?error=${result.error}`);
		return res.status(404).json({ error: result.error });
	}
	audit(req, "bookmark.delete", req.params.id);
	if (!wantsJson) return res.redirect(303, "/bookmarks?ok=deleted");
	res.status(204).end();
});

const AGENDA_ERRORS = {
	group: "Ese grupo no existe.",
	subject: "Escribe una asignatura.",
	title: "Escribe un título.",
	date: "La fecha no es válida.",
	"date-future": "La fecha está demasiado lejos.",
	link: "El enlace debe empezar por http:// o https://.",
	rate: "Has creado demasiadas entradas hoy. Inténtalo mañana.",
	duplicate: "Ya existe una entrada igual ese día.",
	limit: "La agenda está llena. Avisa al administrador.",
	forbidden: "No puedes modificar esa entrada.",
	notfound: "La entrada ya no existe.",
	reason: "Explica brevemente el error (mínimo 4 caracteres).",
	empty: "Pega al menos una línea CSV.",
	slug: "La URL personalizada no es válida.",
	"slug-taken": "Esa URL ya está en uso por otra entrada.",
	"not-doneable": "Los exámenes y avisos no se marcan como hechos.",
};

const AGENDA_OK = {
	created: "Entrada añadida a la agenda.",
	updated: "Entrada actualizada.",
	deleted: "Entrada eliminada.",
	done: "Tarea marcada como hecha.",
	undone: "Tarea marcada como pendiente.",
	reported: "Aviso enviado al staff.",
	verified: "Entrada marcada como fiable.",
	imported: "Importación terminada.",
	restored: "Entrada restaurada en la agenda.",
};

const agendaImportReports = new Map();

function agendaBack(req, fallback = "/agenda", params = {}) {
	const base = safeNext(req.body?.next || fallback);
	const url = new URL(base, "http://local.invalid");
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== "") url.searchParams.set(key, value);
	}
	return `${url.pathname}${url.search}`;
}

function agendaCanPickGroup(user) {
	return Boolean(user) && (user.role === "admin" || user.role === "creator");
}

function agendaCanTouch(req, entry) {
	if (!entry) return false;
	if (entry.scope === "personal") {
		const owner = String(entry.createdBy || "").toLowerCase();
		return Boolean(owner) && owner === String(req.user.username || "").toLowerCase();
	}
	if (agendaCanPickGroup(req.user)) return true;
	return Boolean(req.user.group) && entry.groupId === req.user.group;
}

app.get("/agenda", requireFeature("agenda"), (req, res) => {
	const canPickGroup = agendaCanPickGroup(req.user);
	const staff = isStaffRole(req.user.role);
	const scope = canPickGroup ? "" : String(req.user.group || "");
	const groups = canPickGroup
		? listGroups()
		: scope
			? [getGroup(scope)].filter(Boolean)
			: [];
	let groupId = canPickGroup
		? String(req.query.group || req.user.group || groups[0]?.id || "")
		: scope;
	if (canPickGroup && !groupId) groupId = groups[0]?.id || "";
	const group = getGroup(groupId);
	const bounds = agendaMonthBounds(req.query.month);
	const month = bounds.month;
	const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || ""))
		? String(req.query.day)
		: "";
	const subject = String(req.query.subject || "");
	const type = String(req.query.type || "");
	const entries = listAgenda({
		groupId: group?.id || "",
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
		subject,
		type,
		rangeStart: bounds.gridStart,
		rangeEnd: bounds.gridEnd,
		includePersonal: true,
	}).filter((entry) => concursoIsPublic(req.user) || !entry.locked);
	const subjects = agendaSubjects(group?.id || "", req.user.username);
	const types = agendaTypes(group?.id || "", req.user.username);
	const memberCount = group
		? listUsers().filter((user) => user.group === group.id).length
		: 0;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		agendaPage({
			user: req.user,
			group,
			groups,
			entries,
			subjects,
			types,
			filters: { month, day, subject, type },
			memberCount,
			concursoEntries: concursoIsPublic(req.user) ? listConcursoAgenda() : [],
			notice: AGENDA_OK[req.query.ok] || "",
			error: AGENDA_ERRORS[req.query.error] || "",
		}),
	);
});

app.get("/agenda/historial", requireFeature("agenda"), (req, res) => {
	const canPickGroup = agendaCanPickGroup(req.user);
	const scope = canPickGroup ? "" : String(req.user.group || "");
	const groups = canPickGroup
		? listGroups()
		: scope
			? [getGroup(scope)].filter(Boolean)
			: [];
	const groupId = canPickGroup ? String(req.query.group || "") : scope;
	const q = String(req.query.q || "").slice(0, 100);
	const entries = listAgendaDeleted({
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
		groupId,
		search: q,
	});
	const next = new URLSearchParams();
	if (groupId) next.set("group", groupId);
	if (q) next.set("q", q);
	const returnTo = `/agenda/historial${next.size ? `?${next.toString()}` : ""}`;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		agendaHistoryPage({
			user: req.user,
			group: getGroup(groupId),
			groups,
			canPickGroup,
			entries,
			filters: { group: groupId, q, returnTo },
			notice: req.query.ok === "restored" ? AGENDA_OK.restored : "",
			error: AGENDA_ERRORS[req.query.error] || "",
		}),
	);
});

app.post("/api/agenda/historial/:id/restore", sameOrigin, (req, res) => {
	const result = restoreAgendaEntry({
		id: req.params.id,
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
	});
	const fallback = "/agenda/historial";
	const next = safeNext(req.body?.next || fallback);
	const target = result.error
		? `${fallback}?error=${encodeURIComponent(result.error)}`
		: `${next}${next.includes("?") ? "&" : "?"}ok=restored`;
	if (!result.error) {
		audit(req, "agenda.restore", result.entry?.title || "", result.entry?.dueDate || "");
	}
	res.redirect(303, target);
});

app.get("/agenda/e/:slug", requireFeature("agenda"), (req, res) => {
	const entry = agendaEntryBySlug(
		req.params.slug,
		req.user.username,
		req.user.role,
		req.user.group,
	);
	if (!entry || !agendaCanTouch(req, entry)) {
		return sendHttpError(
			req,
			res,
			404,
			"Entrada no encontrada",
			"Esa entrada no existe o no pertenece a tu grupo.",
		);
	}
	const group = getGroup(entry.groupId);
	const memberCount = group
		? listUsers().filter((user) => user.group === group.id).length
		: 0;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		agendaEntryPage({
			user: req.user,
			entry,
			group,
			memberCount,
			returnTo: `/agenda/e/${entry.slug}`,
		}),
	);
});

app.get("/api/agenda", (req, res) => {
	const canPickGroup = agendaCanPickGroup(req.user);
	const groupId = canPickGroup
		? String(req.query.group || req.user.group || "")
		: String(req.user.group || "");
	const group = getGroup(groupId);
	res.set("Cache-Control", "no-store");
	res.json({
		group: group?.name || "",
		entries: agendaUpcoming(
			group?.id || "",
			Number(req.query.limit) || 5,
			Date.now(),
			14,
			req.user.username,
		).filter((entry) => concursoIsPublic(req.user) || !entry.locked),
	});
});

app.post("/api/agenda", sameOrigin, (req, res) => {
	const personal = String(req.body.scope || "") === "personal";
	const canPickGroup = agendaCanPickGroup(req.user);
	const staff = isStaffRole(req.user.role);
	const groupId = personal
		? ""
		: canPickGroup
			? String(req.body.group || req.user.group || "")
			: String(req.user.group || "");
	const next = agendaBack(req, staff ? "/admin/agenda" : "/agenda");
	const result = createAgendaEntry({
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
		groupId,
		scope: personal ? "personal" : "group",
		subject: req.body.subject,
		title: req.body.title,
		notes: req.body.notes,
		type: req.body.type,
		dueDate: req.body.dueDate || req.body.date,
		dueTime: req.body.dueTime || req.body.time,
		link: req.body.link,
		requestedSlug: req.body.slug,
	});
	if (result.error) return res.redirect(303, agendaBack(req, next, { error: result.error }));
	if (personal) {
		audit(req, "agenda.personal.create", "", result.entry.dueDate);
	} else {
		audit(req, "agenda.create", result.entry.title, `${getGroup(groupId)?.name || groupId} · ${result.entry.dueDate}`);
	}
	res.redirect(303, agendaBack(req, next, { ok: "created" }));
});

app.post("/api/agenda/:id/update", sameOrigin, (req, res) => {
	const raw = getAgendaEntry(req.params.id);
	if (!raw) return res.redirect(303, agendaBack(req, "/agenda", { error: "notfound" }));
	if (!agendaCanTouch(req, raw)) {
		return res.redirect(303, agendaBack(req, "/agenda", { error: "forbidden" }));
	}
	const result = updateAgendaEntry({
		id: raw.id,
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
		data: {
			subject: req.body.subject,
			title: req.body.title,
			notes: req.body.notes,
			type: req.body.type,
			dueDate: req.body.dueDate || req.body.date,
			dueTime: req.body.dueTime || req.body.time,
			link: req.body.link,
			slug: req.body.slug,
		},
	});
	if (result.error) return res.redirect(303, agendaBack(req, "/agenda", { error: result.error }));
	if (raw.scope === "personal") {
		audit(req, "agenda.personal.update", "", result.entry.dueDate);
	} else {
		audit(req, "agenda.update", result.entry.title, `${result.entry.dueDate}`);
	}
	let target = safeNext(req.body?.next || "/agenda");
	if (raw.slug && result.entry.slug !== raw.slug) {
		const oldPath = `/agenda/e/${raw.slug}`;
		if (target.startsWith(oldPath)) {
			target = `/agenda/e/${result.entry.slug}${target.slice(oldPath.length)}`;
		}
	}
	const url = new URL(target, "http://local.invalid");
	url.searchParams.set("ok", "updated");
	res.redirect(303, `${url.pathname}${url.search}`);
});

app.post("/api/agenda/:id/delete", sameOrigin, (req, res) => {
	const raw = getAgendaEntry(req.params.id);
	if (!raw) return res.redirect(303, agendaBack(req, "/agenda", { error: "notfound" }));
	if (!agendaCanTouch(req, raw)) {
		return res.redirect(303, agendaBack(req, "/agenda", { error: "forbidden" }));
	}
	const result = deleteAgendaEntry({
		id: raw.id,
		viewer: req.user.username,
		role: req.user.role,
		viewerGroup: req.user.group,
	});
	if (result.error) return res.redirect(303, agendaBack(req, "/agenda", { error: result.error }));
	if (raw.scope === "personal") {
		audit(req, "agenda.personal.delete", "", result.entry.dueDate);
	} else {
		audit(req, "agenda.delete", result.entry.title, `${result.entry.dueDate}`);
	}
	res.redirect(303, agendaBack(req, "/agenda", { ok: "deleted" }));
});

app.post("/api/agenda/:id/done", sameOrigin, (req, res) => {
	const raw = getAgendaEntry(req.params.id);
	if (!raw) return res.redirect(303, agendaBack(req, "/agenda", { error: "notfound" }));
	if (!agendaCanTouch(req, raw)) {
		return res.redirect(303, agendaBack(req, "/agenda", { error: "forbidden" }));
	}
	const done = req.body.done !== "0";
	const result = setAgendaDone({
		id: raw.id,
		viewer: req.user.username,
		done,
	});
	if (result.error) return res.redirect(303, agendaBack(req, "/agenda", { error: result.error }));
	res.redirect(303, agendaBack(req, "/agenda", { ok: done ? "done" : "undone" }));
});

app.post("/api/agenda/:id/report", sameOrigin, (req, res) => {
	const raw = getAgendaEntry(req.params.id);
	if (!raw) return res.redirect(303, agendaBack(req, "/agenda", { error: "notfound" }));
	if (!agendaCanTouch(req, raw)) {
		return res.redirect(303, agendaBack(req, "/agenda", { error: "forbidden" }));
	}
	const result = reportAgendaEntry({
		id: raw.id,
		viewer: req.user.username,
		reason: req.body.reason,
	});
	if (result.error) return res.redirect(303, agendaBack(req, "/agenda", { error: result.error }));
	audit(req, "agenda.report", req.params.id, String(req.body.reason || "").slice(0, 120));
	res.redirect(303, agendaBack(req, "/agenda", { ok: "reported" }));
});

app.post("/api/agenda/:id/verify", requireStaff, sameOrigin, (req, res) => {
	const result = verifyAgendaEntry({
		id: req.params.id,
		role: req.user.role,
		viewerGroup: req.user.group,
	});
	if (result.error) return res.redirect(303, agendaBack(req, "/admin/agenda", { error: result.error }));
	audit(req, "agenda.verify", result.entry.title, `${result.entry.status} · ${result.entry.dueDate}`);
	res.redirect(303, agendaBack(req, "/admin/agenda", { ok: "verified" }));
});

app.get("/admin/agenda", requireStaff, requireFeature("agenda"), (req, res) => {
	const canPickGroup = agendaCanPickGroup(req.user);
	const scope = canPickGroup ? "" : String(req.user.group || "");
	const filters = {
		groupId: canPickGroup ? String(req.query.group || "") : scope,
		status: String(req.query.status || ""),
		query: String(req.query.q || ""),
	};
	const groups = canPickGroup
		? listGroups()
		: scope
			? [getGroup(scope)].filter(Boolean)
			: [];
	const report = agendaImportReports.get(req.user.id);
	if (report && report.expires < Date.now()) agendaImportReports.delete(req.user.id);
	const current = agendaImportReports.get(req.user.id);
	if (current) agendaImportReports.delete(req.user.id);
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		agendaAdminPage({
			user: req.user,
			groups,
			canPickGroup,
			entries: listAgendaAdmin({
				...filters,
				role: req.user.role,
				viewerGroup: req.user.group,
			}),
			filters,
			subjects: listAgendaSubjects(),
			notice: AGENDA_OK[req.query.ok] || "",
			error: AGENDA_ERRORS[req.query.error] || "",
			importResult: current && current.expires > Date.now() ? current.result : null,
		}),
	);
});

app.post("/api/admin/agenda/subjects", requireAdmin, sameOrigin, (req, res) => {
	const result = addAgendaSubject(req.body?.name);
	if (result.error) return res.redirect(303, `/admin/agenda?error=${encodeURIComponent(result.error)}`);
	res.redirect(303, "/admin/agenda?ok=subject-added");
});

app.post("/api/admin/agenda/subjects/rename", requireAdmin, sameOrigin, (req, res) => {
	const result = renameAgendaSubject(req.body?.oldName, req.body?.newName);
	if (result.error) return res.redirect(303, `/admin/agenda?error=${encodeURIComponent(result.error)}`);
	res.redirect(303, "/admin/agenda?ok=subject-renamed");
});

app.post("/api/admin/agenda/subjects/delete", requireAdmin, sameOrigin, (req, res) => {
	const result = deleteAgendaSubject(req.body?.name);
	if (result.error) return res.redirect(303, `/admin/agenda?error=${encodeURIComponent(result.error)}`);
	res.redirect(303, "/admin/agenda?ok=subject-deleted");
});

app.get("/admin/agenda.csv", requireStaff, requireFeature("agenda"), (req, res) => {
	const canPickGroup = agendaCanPickGroup(req.user);
	const filters = {
		groupId: canPickGroup
			? String(req.query.group || "")
			: String(req.user.group || ""),
		status: String(req.query.status || ""),
		query: String(req.query.q || ""),
	};
	if (!canPickGroup && !filters.groupId) {
		return res.status(403).type("text/plain").send("No tienes grupo asignado.");
	}
	const groupsById = new Map(listGroups().map((group) => [group.id, group.name]));
	const cell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
	const rows = [
		["grupo", "asignatura", "titulo", "tipo", "fecha", "hora", "notas", "enlace", "estado", "autor"],
		...listAgendaAdmin({
			...filters,
			role: req.user.role,
			viewerGroup: req.user.group,
		}).map((entry) => [
			groupsById.get(entry.groupId) || entry.groupId,
			entry.subject,
			entry.title,
			entry.type,
			entry.dueDate,
			entry.dueTime,
			entry.notes,
			entry.link,
			entry.status,
			entry.author,
		]),
	];
	res.set("Cache-Control", "no-store");
	res.set("Content-Disposition", 'attachment; filename="agenda.csv"');
	res.type("text/csv; charset=utf-8").send(rows.map((row) => row.map(cell).join(";")).join("\n"));
});

app.post("/api/admin/agenda/import", requireAdmin, sameOrigin, (req, res) => {
	const result = importAgendaCsv({
		text: req.body.csv,
		viewer: req.user.username,
		role: req.user.role,
	});
	if (result.error) {
		return res.redirect(303, `/admin/agenda?error=${encodeURIComponent(result.error)}`);
	}
	agendaImportReports.set(req.user.id, {
		expires: Date.now() + 5 * 60 * 1000,
		result,
	});
	audit(req, "agenda.import", "", `creadas ${result.created} · saltadas ${result.skipped}`);
	res.redirect(303, "/admin/agenda?ok=imported");
});

app.get("/api/history", (req, res) => {
	const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
	res.set("Cache-Control", "no-store");
	res.json({
		history: getActivity({
			username: req.user.username,
			limit,
			search: String(req.query.q || ""),
		}),
	});
});

function canClearOwnHistory(req) {
	return req.user?.role === "creator" || getSettings().allowUserHistoryClear;
}

app.post("/api/account/history/clear", sameOrigin, (req, res) => {
	if (!canClearOwnHistory(req)) {
		return res.redirect(303, "/history?error=disabled");
	}
	clearActivity(req.user.username);
	audit(req, "history.clear_self");
	res.redirect(303, "/history?ok=cleared");
});

/* --------------------------------- cuenta --------------------------------- */

app.get("/u/:username", (req, res) => {
	const target = getUser(req.params.username);
	if (!target) {
		return sendHttpError(req, res, 404, "Perfil no encontrado", "Ese perfil no existe.");
	}
	const online = isUserLiveOnline(target.username);
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		profilePage({
			user: req.user,
			target,
			groupName: getGroup(target.group)?.name || "",
			online,
			isSelf: target.username.toLowerCase() === req.user.username.toLowerCase(),
		}),
	);
});

app.get("/account", (req, res) => {
	const settings = getSettings();
	const sessions = sessionsForUser(req.user.username);
	const notice =
		req.query.ok === "password"
			? "Contraseña actualizada correctamente."
			: req.query.ok === "session"
				? "Sesión cerrada."
				: req.query.ok === "icon"
					? "Icono actualizado correctamente."
					: req.query.ok === "icon-removed"
						? "Icono eliminado."
						: req.query.ok === "mfa-off"
							? "MFA desactivada."
							: req.query.mfa === "required"
								? "Debes activar la verificación en dos pasos para usar el panel de administración."
								: req.query.ok === "usage"
									? "Preferencias de uso guardadas."
									: req.query.ok === "notify"
										? "Preferencias de notificaciones guardadas."
										: req.query.ok === "push-off"
											? "Notificaciones desactivadas en tus dispositivos."
											: req.query.ok === "push-revoked"
												? "Dispositivo revocado."
												: req.query.ok === "shortcuts"
													? "Accesos actualizados."
													: "";
	const error = ACCOUNT_ERRORS[req.query.error] || "";
	const usage = {
		enabled: usageEnabled(),
		optOut: !!req.user.usageOptOut,
		top: usageEnabledFor(req.user) ? affinityFor(req.user.username, 6) : [],
	};
	const accountUser = getUser(req.user.username);
	const shortcuts = {
		items: availableShortcuts(accountUser),
		selected: resolveShortcuts({
			user: accountUser,
			pins: accountUser?.shortcuts || [],
			affinity: usageEnabledFor(req.user) ? affinityFor(req.user.username, 8) : [],
		}).map((item) => item.key),
	};
	const push = {
		enabled: settings.pushEnabled !== false,
		publicKey: pushPublicKey(),
		subscriptions: listSubscriptions(req.user.username, req._deviceId || ""),
		notify: req.user.notify || {},
	};
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		accountPage({
			user: req.user,
			usage,
			shortcuts,
			push,
			sessions,
			currentId: req.user.id,
			allowPasswordChange: settings.allowUserPasswordChange || isAdminRole(req.user.role),
			mfa: mfaStatus(req.user.username),
			group: getGroup(getUser(req.user.username)?.group)?.name || "",
			forced: req.user.mustChangePassword || req.query.force === "1",
			notice,
			error,
		}),
	);
});

app.get("/design", requireTool("designer"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		specialistWorkspacePage({
			user: req.user,
			tool: "designer",
			reports: listReports({ username: req.user.username, limit: 5 }),
			notice: req.query.ok === "created" ? "Informe enviado." : "",
			error: req.query.error === "empty" ? "El título y la descripción son obligatorios." : "",
		}),
	);
});

app.get("/pentest", requireTool("pentester"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		specialistWorkspacePage({
			user: req.user,
			tool: "pentester",
			reports: listReports({ username: req.user.username, limit: 5 }),
			security: securitySummary(),
			notice: req.query.ok === "created" ? "Informe enviado." : "",
			error: req.query.error === "empty" ? "El título y la descripción son obligatorios." : "",
		}),
	);
});

app.get("/qa", requireTool("qa"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		specialistWorkspacePage({
			user: req.user,
			tool: "qa",
			reports: listReports({ username: req.user.username, limit: 5 }),
			notice: req.query.ok === "created" ? "Informe enviado." : "",
			error: req.query.error === "empty" ? "El título y la descripción son obligatorios." : "",
		}),
	);
});

const PAGE_REPORT_CATEGORIES = {
	"no-carga": { label: "No carga o se queda cargando", severity: "high" },
	video: { label: "Vídeo o audio con error", severity: "high" },
	login: { label: "Problemas para iniciar sesión", severity: "medium" },
	botones: { label: "Botones o enlaces que no funcionan", severity: "medium" },
	contenido: { label: "Faltan imágenes o contenido", severity: "low" },
	otro: { label: "Otro problema", severity: "medium" },
};

function cleanReportUrl(value) {
	try {
		const url = new URL(String(value || ""));
		if (!/^https?:$/.test(url.protocol)) return null;
		url.username = "";
		url.password = "";
		return url.href.slice(0, 500);
	} catch {
		return null;
	}
}

app.post("/api/page-report", sameOrigin, (req, res) => {
	if (!allowReport(req.user.username)) {
		return res.status(429).json({ error: "rate" });
	}
	const url = cleanReportUrl(req.body?.url);
	if (!url) return res.status(400).json({ error: "url" });
	const description = String(req.body?.description || "").trim().slice(0, 1200);
	if (description.length < 4) {
		return res.status(400).json({ error: "description" });
	}
	const requested = String(req.body?.category || "otro");
	const categoryKey = Object.prototype.hasOwnProperty.call(PAGE_REPORT_CATEGORIES, requested)
		? requested
		: "otro";
	const category = PAGE_REPORT_CATEGORIES[categoryKey];
	const host = new URL(url).hostname.replace(/^www\./i, "").slice(0, 80);
	const result = createReport(req.user.username, {
		title: `${host || "Página"} · ${category.label}`,
		type: "bug",
		severity: category.severity,
		area: host,
		url,
		description,
		browser: String(req.get("user-agent") || "").slice(0, 200),
		source: "page",
	});
	if (result.error) {
		return res.status(400).json({ error: result.error });
	}
	audit(req, "report.page", result.report.id, `${host} · ${categoryKey}`);
	res.status(201).json({ ok: true, id: result.report.id });
});

function gameGroupRanking(gameId, groupId = "") {
	const game = getGame(gameId);
	if (!game) return [];
	const scores = allScores(gameId);
	const rows = [];
	for (const entry of listUsers()) {
		if (groupId && entry.group !== groupId) continue;
		const score = scores[String(entry.username).toLowerCase()];
		if (!score) continue;
		rows.push({
			username: entry.username,
			value: score.value,
			meta: score.meta || {},
			at: score.at,
		});
	}
	rows.sort((a, b) =>
		game.higherIsBetter ? b.value - a.value : a.value - b.value,
	);
	return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

app.get("/games", requireAuth, requireFeature("games"), (req, res) => {
	const canPickGroup = isAdminRole(req.user.role);
	const groups = canPickGroup
		? listGroups()
		: req.user.group
			? [getGroup(req.user.group)].filter(Boolean)
			: [];
	let groupId = canPickGroup
		? String(req.query.group || req.user.group || groups[0]?.id || "")
		: String(req.user.group || "");
	if (canPickGroup && !groupId) groupId = groups[0]?.id || "";
	const group = getGroup(groupId);
	const games = listGamesForUser(req.user);
	const rankings = {};
	for (const game of games) {
		rankings[game.id] = gameGroupRanking(game.id, groupId).slice(0, 3);
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		gamesPage({
			user: req.user,
			games,
			bests: listGameBests(req.user.username),
			rankings,
			group,
			groups,
			canPickGroup,
			notice: req.query.ok === "score" ? "Marca guardada." : "",
			error: req.query.error ? String(req.query.error).slice(0, 120) : "",
		}),
	);
});

app.get("/games/play/:id", requireAuth, requireFeature("games"), (req, res) => {
	const game = getGame(req.params.id);
	if (!game || !canAccessGame(game, req.user)) {
		return sendHttpError(
			req,
			res,
			404,
			"Juego no encontrado",
			"Ese juego no existe o ya no está disponible.",
		);
	}
	recordActivity(req.user.username, {
		url: `/games/play/${encodeURIComponent(game.id)}`,
		game: game.creatorOnly ? "Juego privado" : game.title,
		gameId: game.id,
	});
	const canPickGroup = isAdminRole(req.user.role);
	const groupId = canPickGroup
		? String(req.query.group || req.user.group || "")
		: String(req.user.group || "");
	const group = getGroup(groupId);
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		gamePage({
			user: req.user,
			game,
			best: bestScore(game.id, req.user.username),
			ranking: gameGroupRanking(game.id, groupId).slice(0, 10),
			group,
			privateAccess: privateUserAllowed(req.user.username),
			concursoAccess:
				hasCapability(req.user, "concurso.staff") ||
				(getConcursoPublicState(req.user).status === "live" &&
					concursoIsPublic(req.user)),
		}),
	);
});

app.get("/localify/track/:id", requireAuth, (req, res) => {
	res.redirect(303, `/localify/?track=${encodeURIComponent(req.params.id)}`);
});

app.get("/api/localify/tracks", requireAuth, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({
		tracks: listLocalifyTracks(req.user),
		quota: localifyQuota(req.user),
	});
});

app.get("/api/localify/quota", requireAuth, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json(localifyQuota(req.user));
});

app.get("/api/localify/share-options", requireAuth, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json(localifyShareOptions(req.user));
});

app.get("/api/localify/tracks/:id/stream", requireAuth, (req, res) => {
	const track = getLocalifyTrack(req.params.id, req.user);
	if (!track) return res.status(404).json({ error: "notfound" });
	if (track.status !== "ready") {
		return res.status(409).json({ error: "processing", message: "La canción todavía se está procesando." });
	}
	const root = path.resolve(LOCALIFY_AUDIO_DIR);
	const file = path.resolve(root, track.audioFile || "");
	if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Accept-Ranges", "bytes");
	// No guardar audio en la caché del navegador: las copias locales ya están
	// en el dispositivo y así no se llena el almacenamiento con GB de streaming.
	res.set("Cache-Control", "private, no-store");
	res.type("audio/mp4");
	res.sendFile(file);
});

app.get("/api/localify/tracks/:id/download", requireAuth, (req, res) => {
	const track = getLocalifyTrack(req.params.id, req.user);
	if (!track) return res.status(404).json({ error: "notfound" });
	if (track.status !== "ready") {
		return res.status(409).json({
			error: "processing",
			message: "La canción todavía se está procesando.",
		});
	}
	const root = path.resolve(LOCALIFY_AUDIO_DIR);
	const file = path.resolve(root, track.audioFile || "");
	if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
		return res.status(404).json({ error: "notfound" });
	}
	const artist =
		track.artist && track.artist !== "Artista desconocido" ? track.artist : "";
	const title = [artist, track.title || track.originalName || "cancion"]
		.filter(Boolean)
		.join(" - ");
	const safeName =
		String(title)
			.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
			.trim()
			.slice(0, 160) || "cancion";
	res.set("Cache-Control", "private, no-store");
	res.set("X-Content-Type-Options", "nosniff");
	res.type("audio/mp4");
	res.download(file, `${safeName}.m4a`);
});

app.get("/api/localify/tracks/:id/cover", requireAuth, (req, res) => {
	const track = getLocalifyTrack(req.params.id, req.user);
	if (!track || !track.coverFile) return res.status(404).json({ error: "notfound" });
	const root = path.resolve(LOCALIFY_COVERS_DIR);
	const file = path.resolve(root, track.coverFile);
	if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Cache-Control", "private, max-age=3600");
	res.sendFile(file);
});

app.get("/api/localify/tracks/:id/lyrics", requireAuth, (req, res) => {
	const result = localifyTrackLyrics(req.params.id, req.user);
	if (result.error) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "private, max-age=300");
	res.json(result);
});

app.get("/api/localify/tracks/:id", requireAuth, (req, res) => {
	const track = getLocalifyTrack(req.params.id, req.user);
	if (!track) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "no-store");
	res.json({ track: publicLocalifyTrack(track, req.user) });
});

app.patch("/api/localify/tracks/:id", requireAuth, sameOrigin, (req, res) => {
	const result = updateLocalifyTrack(req.params.id, req.user, req.body || {});
	if (result.error) {
		const status =
			result.error === "forbidden" || result.error === "public-disabled"
				? 403
				: result.error === "not-public"
					? 409
					: 404;
		const messages = {
			"public-disabled": "Los enlaces públicos están desactivados en los ajustes.",
			"not-public": "La canción no tiene un enlace público activo.",
		};
		return res.status(status).json({
			error: result.error,
			message: messages[result.error] || "",
		});
	}
	res.json({ ok: true, track: publicLocalifyTrack(result.track, req.user) });
});

app.post(
	"/api/localify/tracks/metadata",
	requireAuth,
	sameOrigin,
	express.json({ limit: "2mb" }),
	(req, res) => {
		const result = updateLocalifyMetadata(req.body?.id, req.user, req.body || {});
		if (result.error) {
			return res.status(result.error === "forbidden" ? 403 : 404).json({ error: result.error });
		}
		res.json({ ok: true, track: publicLocalifyTrack(result.track, req.user) });
	},
);

app.delete("/api/localify/tracks/:id", requireAuth, sameOrigin, (req, res) => {
	const result = deleteLocalifyTrack(req.params.id, req.user);
	if (result.error) {
		return res
			.status(result.error === "forbidden" ? 403 : 404)
			.json({ error: result.error });
	}
	res.json({ ok: true, quota: localifyQuota(req.user) });
});

app.post("/api/localify/tracks/:id/retry", requireAuth, sameOrigin, (req, res) => {
	const result = retryLocalifyTrack(req.params.id, req.user);
	if (result.error) {
		return res
			.status(result.error === "forbidden" ? 403 : result.error === "original" ? 409 : 404)
			.json({ error: result.error });
	}
	res.json({ ok: true, track: publicLocalifyTrack(result.track, req.user) });
});

app.post(
	"/api/localify/upload",
	requireAuth,
	requireCapability("localify.upload", "No tienes permiso para subir música."),
	sameOrigin,
	(req, res, next) => {
		const key = String(req.user.username || "").toLowerCase();
		const active = (localifyUploadActive.get(key) || 0) + 1;
		if (active > 2) {
			return res.status(429).json({ error: "busy", message: "Ya hay subidas en curso. Espera a que terminen." });
		}
		localifyUploadActive.set(key, active);
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			const left = (localifyUploadActive.get(key) || 1) - 1;
			if (left > 0) localifyUploadActive.set(key, left);
			else localifyUploadActive.delete(key);
		};
		const declared = Number(req.headers["content-length"]);
		if (!Number.isFinite(declared) || declared <= 0) {
			release();
			return res.status(411).json({ error: "length", message: "Falta la longitud de la subida." });
		}
		if (declared > LOCALIFY_MAX_FILE + LOCALIFY_FIELDS_MAX_BYTES + 256 * 1024) {
			release();
			return res.status(413).json({ error: "upload", message: "La subida supera el tamaño permitido." });
		}
		res.once("close", release);
		res.once("finish", release);
		localifyUpload.single("audio")(req, res, (error) => {
			if (!error) return next();
			const message =
				error.code === "LIMIT_FILE_SIZE"
					? "El archivo supera 250 MB."
					: "No se pudo recibir el audio.";
			res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
				error: "upload",
				message,
			});
		});
	},
	(req, res) => {
		if (!req.file) {
			return res.status(400).json({ error: "file", message: "Falta el audio." });
		}
		let result;
		try {
			result = createLocalifyTrack(req.user, req.body || {}, req.file);
		} catch (error) {
			console.error("Localify: no se pudo guardar la subida:", error.message);
			return res.status(503).json({
				error: "store",
				message: "No se pudo guardar la canción. Inténtalo más tarde.",
			});
		}
		if (result.duplicate) {
			return res.json({
				ok: true,
				duplicate: true,
				track: publicLocalifyTrack(result.track, req.user),
				quota: localifyQuota(req.user),
			});
		}
		if (result.error) {
			const messages = {
				quota: "Has alcanzado el límite de 5 GB.",
				size: "El archivo supera 250 MB.",
				type: "El archivo no es de audio.",
				store: "No se pudo guardar el audio.",
				file: "Falta el audio.",
				auth: "Sesión no válida.",
			};
			return res.status(result.error === "quota" ? 413 : 400).json({
				error: result.error,
				message: messages[result.error] || "No se pudo subir la canción.",
				quota: localifyQuota(req.user),
			});
		}
		res.status(201).json({
			ok: true,
			track: publicLocalifyTrack(result.track, req.user),
			quota: localifyQuota(req.user),
		});
	},
);

app.get(["/localify", "/localify/"], requireAuth, (req, res) => {
	if (req.path === "/localify") return res.redirect(301, "/localify/");
	res.set("Cache-Control", "no-store");
	res.type("html").send(localifyPage(req.user));
});

app.get("/games/credits", requireAuth, requireFeature("games"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		gamesCreditsPage({
			user: req.user,
			games: listGamesForUser(req.user),
		}),
	);
});

function parseConcursoDays(text) {
	return String(text || "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => {
			const [date, start, end] = line.split(",").map((part) => part.trim());
			return { date, start, end };
		})
		.filter((day) => day.date && day.start && day.end);
}

function parseConcursoJson(value) {
	try {
		const parsed = JSON.parse(String(value || "[]"));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function parseConcursoPatterns(text) {
	return String(text || "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => {
			const parts = line.split(",").map((part) => part.trim());
			if (parts.length < 5) return null;
			const [weekdays, start, end, from, until] = parts;
			return {
				weekdays: weekdays
					.split(/\s+/)
					.map(Number)
					.filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
				start,
				end,
				from,
				until,
			};
		})
		.filter(Boolean);
}

function concursoBack(res, result, ok) {
	if (result?.error) {
		return res.redirect(303, `/concurso?error=${encodeURIComponent(result.error)}`);
	}
	return res.redirect(303, `/concurso?ok=${encodeURIComponent(ok || "ok")}`);
}

app.get("/concurso", requireAuth, (req, res) => {
	if (!concursoIsPublic(req.user)) return res.redirect(303, "/");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		concursoPage({
			user: req.user,
			state: getConcursoPublicState(req.user),
			notice: String(req.query.ok || ""),
			error: String(req.query.error || ""),
		}),
	);
});

app.get("/api/concurso", requireAuth, (req, res) => {
	if (!concursoIsPublic(req.user)) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "no-store");
	res.json(getConcursoPublicState(req.user));
});

app.get("/api/concurso/live", requireAuth, (req, res) => {
	if (!concursoIsPublic(req.user)) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "no-store");
	res.json({ ...getConcursoLive(), viewer: req.user.username });
});

app.post("/api/concurso/join", sameOrigin, (req, res) => {
	if (!concursoIsPublic(req.user)) return concursoBack(res, { error: "notfound" });
	const result = concursoJoin(req.user.username, req.user.role);
	if (result.ok) audit(req, "concurso.join", req.user.username, "");
	return concursoBack(res, result, "joined");
});

app.post("/api/concurso/leave", sameOrigin, (req, res) => {
	if (!concursoIsPublic(req.user)) return concursoBack(res, { error: "notfound" });
	const result = concursoLeave(req.user.username);
	if (result.ok) audit(req, "concurso.leave", req.user.username, "");
	return concursoBack(res, result, "left");
});

app.get("/torneo", requireAuth, (req, res) => {
	const queryIndex = req.originalUrl.indexOf("?");
	res.redirect(
		303,
		"/concurso" + (queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : ""),
	);
});

app.get("/api/concurso/kit-request", requireAuth, (req, res) => {
	if (!concursoIsPublic(req.user)) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "no-store");
	res.json(concursoKitRequestState(req.user));
});

app.post("/api/concurso/kit-request", requireAuth, sameOrigin, (req, res) => {
	if (!concursoIsPublic(req.user)) {
		return res.redirect(303, "/concurso?error=notfound");
	}
	const action = String(req.body?.action || "");
	const payload = {
		kitId: String(req.body?.kitId || ""),
		requestId: String(req.body?.requestId || ""),
		text: String(req.body?.text || ""),
	};
	const result = action.startsWith("staff-")
		? concursoKitRequestStaffAction(req.user, action, payload)
		: concursoKitRequestPlayerAction(req.user.username, action, payload);
	if (!result.error) {
		audit(
			req,
			`concurso.kit-request.${action}`,
			payload.requestId || req.user.username,
			payload.kitId || "",
		);
	}
	return res.redirect(
		303,
		result.error
			? `/concurso?error=${encodeURIComponent(result.error)}#kit-request`
			: "/concurso?ok=kit-request#kit-request",
	);
});

app.post("/api/concurso/action", sameOrigin, (req, res) => {
	const action = String(req.body?.action || "");
	const matchId = String(req.body?.matchId || "");
	const staff = hasCapability(req.user, "concurso.staff");
	const admin = hasCapability(req.user, "concurso.admin");
	const state = getConcursoState();
	if (action === "comment") {
		if (!staff) return concursoBack(res, { error: "forbidden" });
		const result = concursoAddComment(req.user.username, req.body?.text);
		if (result.ok) audit(req, "concurso.comment", "", String(req.body?.text || "").slice(0, 120));
		return concursoBack(res, result, "comment");
	}
	if (action === "prize-create") {
		if (
			String(req.user.username || "").toLowerCase() !==
			String(state.champion || "").toLowerCase()
		) {
			return concursoBack(res, { error: "forbidden" });
		}
		const result = concursoCreatePrize(req.body?.text, req.user.username);
		if (result.ok) audit(req, "concurso.prize.create", "", "");
		return concursoBack(res, result, "prize");
	}
	if (action === "prize-message") {
		if (
			!staff &&
			String(req.user.username || "").toLowerCase() !==
				String(state.champion || "").toLowerCase()
		) {
			return concursoBack(res, { error: "forbidden" });
		}
		const result = concursoPrizeMessage(req.body?.text, req.user.username);
		if (result.ok) audit(req, "concurso.prize.message", "", "");
		return concursoBack(res, result, "prize");
	}
	if (action === "prize-decide") {
		if (!admin) return concursoBack(res, { error: "forbidden" });
		const result = concursoDecidePrize(req.body?.status, req.user.username);
		if (result.ok) audit(req, "concurso.prize.decide", "", String(req.body?.status || ""));
		return concursoBack(res, result, "prize");
	}
	if (!admin) return concursoBack(res, { error: "forbidden" });

	let result = { error: "action" };
	if (action === "open") {
		result = concursoOpen(req.user.username);
	} else if (action === "close") {
		result = concursoCloseAndDraw(req.user.username);
	} else if (action === "redraw") {
		result = concursoRedraw(req.user.username);
	} else if (action === "start") {
		result = concursoStartNow(req.user.username);
	} else if (action === "finish") {
		result = concursoFinishNow(req.user.username);
	} else if (action === "schedule-start") {
		result = concursoScheduleStart(req.body?.at, req.user.username);
	} else if (action === "cancel-start") {
		result = concursoCancelStart();
	} else if (action === "settings") {
		const modifiers = Array.isArray(req.body?.modifier)
			? req.body.modifier
			: req.body?.modifier
				? [req.body.modifier]
				: [];
		result = concursoUpdateSettings({
			name: req.body?.name,
			groups: req.body?.groups,
			qualifiersPerGroup: req.body?.qualifiersPerGroup,
			bestOf: req.body?.bestOf,
			roundMinutes: req.body?.roundMinutes,
			entryMinutes: req.body?.entryMinutes,
			breakMinutes: req.body?.breakMinutes,
			finalBreakMinutes: req.body?.finalBreakMinutes,
			autoStart: Boolean(req.body?.autoStart),
			autoResults: Boolean(req.body?.autoResults),
			autoAnnounce: Boolean(req.body?.autoAnnounce),
			days:
				req.body?.daysJson !== undefined
					? parseConcursoJson(req.body.daysJson)
					: parseConcursoDays(req.body?.days),
			patterns:
				req.body?.patternsJson !== undefined
					? parseConcursoJson(req.body.patternsJson)
					: parseConcursoPatterns(req.body?.patterns),
			cancelled:
				req.body?.cancelledJson !== undefined
					? parseConcursoJson(req.body.cancelledJson).map(String)
					: String(req.body?.cancelled || "")
							.split(/\r?\n/)
							.map((value) => value.trim())
							.filter(Boolean),
			enabledModifiers: modifiers,
			publicFrom: req.body?.publicFrom
				? new Date(req.body.publicFrom).toISOString()
				: null,
			arena: {
				minX: Number(req.body?.minX),
				maxX: Number(req.body?.maxX),
				minZ: Number(req.body?.minZ),
				maxZ: Number(req.body?.maxZ),
			},
		});
		if (!result.error && req.body?.announcementAt !== undefined) {
			const at = req.body.announcementAt
				? new Date(req.body.announcementAt).toISOString()
				: null;
			let announcementId = state.announcementId || "";
			if (at) {
				if (announcementId) {
					setAnnouncementVisibility(announcementId, { visibleFrom: at });
				} else {
					const created = createAnnouncement({
						title: state.name,
						html: `<p>Ya está abierto el <strong>${state.name}</strong>. Consulta las inscripciones, el cuadro y los horarios.</p><p><a href="/concurso">Ver el torneo</a></p>`,
						active: true,
						author: req.user.username,
						visibleFrom: at,
					});
					announcementId = created.announcement?.id || "";
				}
			}
			concursoSetAnnouncement(at, announcementId);
		}
	} else if (action === "kit") {
		const username = String(req.body?.username || "");
		const kitId = String(req.body?.kitId || "");
		if (!kitId) return concursoBack(res, { error: "kit" }, "kit");
		result = concursoSetParticipantKit(username, kitId, req.user.username);
		if (result.ok) {
			audit(
				req,
				"concurso.kit",
				username,
				result.participant?.kitId || kitId,
			);
		}
	} else if (action === "announcement") {
		const at = req.body?.announcementAt
			? new Date(req.body.announcementAt).toISOString()
			: null;
		let announcementId = state.announcementId || "";
		if (at) {
			if (announcementId) {
				setAnnouncementVisibility(announcementId, { visibleFrom: at });
			} else {
				const created = createAnnouncement({
					title: state.name,
					html: `<p>Ya está abierto el <strong>${state.name}</strong>. Consulta las inscripciones, el cuadro y los horarios.</p><p><a href="/concurso">Ver el torneo</a></p>`,
					active: true,
					author: req.user.username,
					visibleFrom: at,
				});
				announcementId = created.announcement?.id || "";
			}
		}
		result = concursoSetAnnouncement(at, announcementId);
	} else if (action === "demo-create") {
		if (String(req.body?.confirm || "") !== "demo") {
			return concursoBack(res, { error: "confirm" }, "demo-create");
		}
		result = concursoCreateDemo();
	} else if (action === "demo-exit") {
		result = concursoExitDemo();
	} else if (action === "reflow") {
		result = concursoReflow();
	} else if (action === "call") {
		result = concursoCallMatch(matchId);
	} else if (action === "round") {
		result = concursoReportRound(matchId, String(req.body?.winner || ""));
	} else if (action === "reopen") {
		result = concursoReopenRound(matchId);
	} else if (action === "forfeit") {
		result = concursoForfeit(matchId, String(req.body?.winner || ""), "incomparecencia");
	} else if (action === "reschedule") {
		result = concursoReschedule(
			matchId,
			req.body?.at ? new Date(req.body.at).toISOString() : "",
			req.body?.reason,
		);
	} else if (action === "handicap") {
		result = concursoSetHandicap(
			matchId,
			String(req.body?.player || ""),
			String(req.body?.modifier || ""),
		);
	} else if (action === "var-pause") {
		result = concursoSetVarReview(
			"pause",
			matchId,
			String(req.body?.reason || "Revisión del VAR"),
			req.user.username,
		);
	} else if (action === "var-resume") {
		result = concursoSetVarReview("resume", matchId, "", req.user.username);
	}
	if (!result.error) {
		audit(req, `concurso.${action}`, matchId || "", String(req.body?.reason || "").slice(0, 120));
	}
	return concursoBack(res, result, action);
});

// El cliente Eaglercraft es un HTML de ~36 MB; cachearlo evita descargarlo
// entero en cada visita sin impedir actualizarlo con una recarga forzada.
app.get("/games/vendor/eaglercraft/index.html", requireFeature("games"), (req, res) => {
	res.set("Cache-Control", "public, max-age=0, must-revalidate");
	const file = path.join(__dirname, "public/games/vendor/eaglercraft/index.html");
	fs.readFile(file, "utf8", (err, html) => {
		if (err) {
			console.error("[eaglercraft] no se pudo leer el cliente clásico:", err.message);
			return res.status(500).type("text/plain").send("No se pudo cargar Eaglercraft");
		}
		res.type("html").send(html.replace(
			'cloud-sync.js?v=22',
			'cloud-sync.js?v=29',
		));
	});
});

app.get("/games/vendor/eaglercraft-fly/index.html", requireFeature("games"), (req, res) => {
	res.set("Cache-Control", "public, max-age=0, must-revalidate");
	const file = path.join(__dirname, "public/games/vendor/eaglercraft-fly/index.html");
	fs.readFile(file, "utf8", (err, html) => {
		if (err) {
			console.error("[eaglercraft] no se pudo leer el cliente:", err.message);
			return res.status(500).type("text/plain").send("No se pudo cargar Eaglercraft");
		}
		res.type("html").send(html.replace(
			'cloud-sync.js?v=22',
			'cloud-sync.js?v=29',
		));
	});
});

const EAGLER_SNAPSHOT_DIR = path.join(__dirname, "data", "eaglercraft", "worlds");
const EAGLER_PRIVATE_OWNER = String(process.env.EAGLER_PRIVATE_OWNER || "eric").toLowerCase();

// Los mundos singleplayer son privados por cuenta: un snapshot por usuario.
// _shared.json queda como copia de la biblioteca antigua y como fuente para
// sembrar cada fichero por cuenta una sola vez. El mapa mundo->dueño vive en
// _owners.json y las cuentas ya sembradas en _private-seeded.json.
const EAGLER_OWNERS_FILE = path.join(EAGLER_SNAPSHOT_DIR, "_owners.json");
const EAGLER_SEEDED_FILE = path.join(EAGLER_SNAPSHOT_DIR, "_private-seeded.json");
let eaglerOwnersCache = null;
let eaglerSeededCache = null;

function eaglerRecordPath(record) {
	const key = record?.key;
	if (Array.isArray(key) && key.length) return String(key[0] || "");
	if (typeof key === "string") return key;
	return String(record?.value?.path || "");
}

function eaglerWorldNames(snapshot) {
	const names = [];
	const seen = new Set();
	const store = (snapshot?.stores || []).find((store) => store && store.name === "filesystem");
	for (const record of store?.records || []) {
		const match = /^worlds\/([^/]+)\/level\.dat$/.exec(eaglerRecordPath(record));
		if (match && !seen.has(match[1])) {
			seen.add(match[1]);
			names.push(match[1]);
		}
	}
	return names;
}

function eaglerWorldListNames(snapshot) {
	const store = (snapshot?.stores || []).find((store) => store && store.name === "filesystem");
	for (const record of store?.records || []) {
		if (eaglerRecordPath(record) !== "worlds_list.txt") continue;
		const value = record?.value?.data?.v;
		if (typeof value === "string") {
			return Buffer.from(value, "base64").toString("utf8").split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
		}
	}
	return eaglerWorldNames(snapshot);
}

function saveEaglerOwnersMap(map) {
	eaglerOwnersCache = map;
	try {
		fs.mkdirSync(EAGLER_SNAPSHOT_DIR, { recursive: true, mode: 0o700 });
		const tmp = EAGLER_OWNERS_FILE + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, EAGLER_OWNERS_FILE);
	} catch (err) {
		console.warn("[eaglercraft] no se pudo guardar el mapa de dueños:", err.message);
	}
}

function getEaglerOwnersMap() {
	if (eaglerOwnersCache) return eaglerOwnersCache;
	try {
		const raw = JSON.parse(fs.readFileSync(EAGLER_OWNERS_FILE, "utf8"));
		if (raw && typeof raw === "object" && !Array.isArray(raw)) {
			eaglerOwnersCache = raw;
			return raw;
		}
	} catch {}
	const map = {};
	try {
		const users = listUsers();
		const byLower = new Map(users.map((user) => [String(user.username).toLowerCase(), user.username]));
		const sharedFile = sharedSnapshotFile(EAGLER_SNAPSHOT_DIR);
		let sharedNames = [];
		if (fs.existsSync(sharedFile)) {
			try {
				sharedNames = eaglerWorldNames(JSON.parse(fs.readFileSync(sharedFile, "utf8")));
			} catch {}
		}
		for (const name of sharedNames) {
			const match = /^(.*) \(([^()]+)\)$/.exec(name);
			if (match && byLower.has(match[2].toLowerCase())) map[name] = match[2].toLowerCase();
		}
		const usernameByHash = new Map();
		for (const user of users) {
			usernameByHash.set(
				crypto.createHash("sha256").update(String(user.username).toLowerCase()).digest("hex"),
				String(user.username).toLowerCase(),
			);
		}
		const entries = fs
			.readdirSync(EAGLER_SNAPSHOT_DIR)
			.filter((name) => name.endsWith(".json") && !name.endsWith(".meta.json") && name !== "_shared.json" && name !== "_owners.json" && name !== "_private-seeded.json")
			.map((file) => {
				const owner = usernameByHash.get(file.slice(0, -5)) || file.slice(0, 8);
				return { file, owner, priority: owner === EAGLER_PRIVATE_OWNER ? 0 : 1 };
			})
			.sort((a, b) => a.priority - b.priority || a.owner.localeCompare(b.owner, "es", { sensitivity: "base" }) || a.file.localeCompare(b.file));
		for (const entry of entries) {
			let names = [];
			try {
				names = eaglerWorldNames(JSON.parse(fs.readFileSync(path.join(EAGLER_SNAPSHOT_DIR, entry.file), "utf8")));
			} catch {
				continue;
			}
			for (const name of names) {
				if (sharedNames.includes(name) && !map[name]) map[name] = entry.owner;
			}
		}
	} catch (err) {
		console.warn("[eaglercraft] no se pudo derivar el mapa de dueños:", err.message);
	}
	saveEaglerOwnersMap(map);
	return map;
}

function saveEaglerSeededUsers(set) {
	eaglerSeededCache = set;
	try {
		fs.mkdirSync(EAGLER_SNAPSHOT_DIR, { recursive: true, mode: 0o700 });
		const tmp = EAGLER_SEEDED_FILE + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify([...set].sort(), null, 2), { mode: 0o600 });
		fs.renameSync(tmp, EAGLER_SEEDED_FILE);
	} catch {}
}

function eaglerSeededUsers() {
	if (eaglerSeededCache) return eaglerSeededCache;
	const set = new Set();
	try {
		const raw = JSON.parse(fs.readFileSync(EAGLER_SEEDED_FILE, "utf8"));
		if (Array.isArray(raw)) for (const name of raw) set.add(String(name).toLowerCase());
	} catch {}
	eaglerSeededCache = set;
	return set;
}

// Deja solo los mundos del usuario (y los nuevos sin dueño si assignNew).
// La lista de mundos se reconstruye al normalizar, sin el registro antiguo.
function filterSnapshotWorldsForUser(snapshot, username, assignNew = true) {
	if (!snapshot || !Array.isArray(snapshot.stores)) return snapshot;
	const user = String(username || "").toLowerCase();
	const owners = getEaglerOwnersMap();
	const accepted = new Set();
	let ownersChanged = false;
	for (const name of eaglerWorldNames(snapshot)) {
		const owner = owners[name];
		if (!owner) {
			if (assignNew) {
				accepted.add(name);
				owners[name] = user;
				ownersChanged = true;
			}
		} else if (owner === user) {
			accepted.add(name);
		}
	}
	if (ownersChanged) saveEaglerOwnersMap(owners);
	const stores = snapshot.stores
		.map((store) => {
			if (!store || store.name !== "filesystem" || !Array.isArray(store.records)) return store;
			const records = store.records.filter((record) => {
				const recordPath = eaglerRecordPath(record);
				if (recordPath === "worlds_list.txt") return false;
				const match = /^worlds\/([^/]+)\//.exec(recordPath);
				return !match || accepted.has(match[1]);
			});
			return { ...store, records };
		})
		.filter((store) => !store || !Array.isArray(store.records) || store.records.length);
	return { ...snapshot, stores };
}

function eaglerUserSnapshotFile(username) {
	return legacySnapshotFile(EAGLER_SNAPSHOT_DIR, String(username || "").toLowerCase());
}

function seedEaglerUserSnapshot(username, sharedSnapshot = null) {
	const user = String(username || "").toLowerCase();
	if (!user) return null;
	const file = eaglerUserSnapshotFile(user);
	const seeded = eaglerSeededUsers();
	if (seeded.has(user)) return file;
	let shared = sharedSnapshot;
	if (!shared) {
		const sharedFile = sharedSnapshotFile(EAGLER_SNAPSHOT_DIR);
		if (!fs.existsSync(sharedFile)) return file;
		try {
			shared = JSON.parse(fs.readFileSync(sharedFile, "utf8"));
		} catch {
			return file;
		}
	}
	const filtered = filterSnapshotWorldsForUser(shared, user, false);
	if (hasWorldFiles(filtered)) {
		try {
			const normalized = normalizeSnapshot(filtered);
			const payload = JSON.stringify(normalized);
			fs.mkdirSync(EAGLER_SNAPSHOT_DIR, { recursive: true, mode: 0o700 });
			const tmp = file + ".tmp";
			fs.writeFileSync(tmp, payload, { mode: 0o600 });
			fs.renameSync(tmp, file);
			const meta = {
				version: snapshotVersion(normalized),
				updatedAt: new Date().toISOString(),
				savedBy: "seed-private",
				size: Buffer.byteLength(payload),
			};
			fs.writeFileSync(snapshotMetaFile(file), JSON.stringify(meta), { mode: 0o600 });
			console.log(`[eaglercraft] snapshot privado creado para ${user}: ${eaglerWorldNames(normalized).join(", ")}`);
		} catch (err) {
			console.error("[eaglercraft] no se pudo sembrar el snapshot de", user, ":", err.message);
		}
	}
	seeded.add(user);
	saveEaglerSeededUsers(seeded);
	return file;
}

function seedAllEaglerUserSnapshots() {
	const sharedFile = sharedSnapshotFile(EAGLER_SNAPSHOT_DIR);
	if (!fs.existsSync(sharedFile)) return;
	let shared = null;
	try {
		shared = JSON.parse(fs.readFileSync(sharedFile, "utf8"));
	} catch {
		return;
	}
	for (const user of listUsers()) seedEaglerUserSnapshot(user.username, shared);
}

function eaglerSnapshotFile(username) {
	const user = String(username || EAGLER_PRIVATE_OWNER).toLowerCase();
	seedEaglerUserSnapshot(user);
	return eaglerUserSnapshotFile(user);
}

let sharedWorldsMigratedLogged = false;
function ensureSharedSnapshotAtBoot() {
	const file = sharedSnapshotFile(EAGLER_SNAPSHOT_DIR);
	if (fs.existsSync(file)) {
		seedAllEaglerUserSnapshots();
		return;
	}
	try {
		const shared = ensureSharedSnapshot(EAGLER_SNAPSHOT_DIR, {
			priorityOwner: EAGLER_PRIVATE_OWNER,
			users: listUsers(),
		});
		if (shared.migrated && !sharedWorldsMigratedLogged) {
			sharedWorldsMigratedLogged = true;
			console.log(
				`[eaglercraft] mundos compartidos: ${shared.worlds?.length || 0} mundos desde ${shared.sources?.length || 0} cuentas`,
			);
		}
	} catch (err) {
		console.error("[eaglercraft] no se pudieron preparar los mundos compartidos:", err.message);
	}
	seedAllEaglerUserSnapshots();
}
ensureSharedSnapshotAtBoot();

// Historial de deltas entre versiones de la biblioteca compartida. Permite
// que un cliente que ya tiene una versión antigua descargue solo lo cambiado
// en vez de los 18 MB completos.
const EAGLER_DELTA_DIR = path.join(EAGLER_SNAPSHOT_DIR, "deltas");
const EAGLER_DELTA_MAX_FILES = 200;
const EAGLER_DELTA_MAX_CHAIN_BYTES = 8 * 1024 * 1024;
const EAGLER_DELTA_MAX_CHAIN_STEPS = 128;
const EAGLER_VERSION_RE = /^[a-f0-9]{64}$/;

function eaglerDeltaFile(from, to) {
	return path.join(EAGLER_DELTA_DIR, `${from}_${to}.json`);
}

// Índice y caché en memoria del historial de deltas. Antes se hacía readdir +
// stat de toda la carpeta en cada guardado, lo que saturaba la NAS.
let eaglerDeltaIndex = null;
const eaglerDeltaCache = new Map();

async function loadEaglerDeltaIndex() {
	if (eaglerDeltaIndex) return eaglerDeltaIndex;
	const map = new Map();
	try {
		const names = await fs.promises.readdir(EAGLER_DELTA_DIR);
		for (const name of names) {
			if (!name.endsWith(".json")) continue;
			const base = name.slice(0, -5);
			if (base.length !== 129 || base[64] !== "_") continue;
			const from = base.slice(0, 64);
			const to = base.slice(65);
			if (!EAGLER_VERSION_RE.test(from) || !EAGLER_VERSION_RE.test(to)) continue;
			map.set(from, { to, file: path.join(EAGLER_DELTA_DIR, name), at: 0 });
		}
	} catch {}
	eaglerDeltaIndex = map;
	return map;
}

async function pruneEaglerDeltas(index) {
	if (index.size <= EAGLER_DELTA_MAX_FILES) return;
	const entries = [...index.entries()].sort((a, b) => a[1].at - b[1].at);
	const remove = entries.slice(0, index.size - EAGLER_DELTA_MAX_FILES);
	for (const [from, info] of remove) {
		index.delete(from);
		eaglerDeltaCache.delete(`${from}_${info.to}`);
		await fs.promises.unlink(info.file).catch(() => {});
	}
}

// Guarda un delta ya calculado (el que manda el cliente o la diferencia de
// una subida completa) para que otros clientes puedan alcanzar esta versión.
async function recordEaglerDelta(fromVersion, toVersion, puts, deletes) {
	if (
		!EAGLER_VERSION_RE.test(String(fromVersion || "")) ||
		!EAGLER_VERSION_RE.test(String(toVersion || "")) ||
		fromVersion === toVersion
	) {
		return;
	}
	if (!puts?.length && !deletes?.length) return;
	try {
		const payload = JSON.stringify({
			from: fromVersion,
			to: toVersion,
			at: new Date().toISOString(),
			puts,
			deletes,
		});
		if (Buffer.byteLength(payload) > 6 * 1024 * 1024) return;
		const file = eaglerDeltaFile(fromVersion, toVersion);
		await fs.promises.mkdir(EAGLER_DELTA_DIR, { recursive: true, mode: 0o700 });
		const tmp = file + ".tmp";
		await fs.promises.writeFile(tmp, payload, { mode: 0o600 });
		await fs.promises.rename(tmp, file);
		const index = await loadEaglerDeltaIndex();
		index.set(fromVersion, { to: toVersion, file, at: Date.now() });
		eaglerDeltaCache.set(`${fromVersion}_${toVersion}`, {
			from: fromVersion,
			to: toVersion,
			puts,
			deletes,
		});
		await pruneEaglerDeltas(index);
	} catch (err) {
		console.warn("[eaglercraft] no se pudo guardar el delta:", err.message);
	}
}

function recordEaglerDiffInBackground(fromSnapshot, fromVersion, toSnapshot, toVersion) {
	if (
		!fromSnapshot ||
		!EAGLER_VERSION_RE.test(String(fromVersion || "")) ||
		!EAGLER_VERSION_RE.test(String(toVersion || "")) ||
		fromVersion === toVersion
	) {
		return;
	}
	setTimeout(() => {
		try {
			const delta = snapshotRecordDelta(fromSnapshot, toSnapshot);
			if (!delta) return;
			recordEaglerDelta(fromVersion, toVersion, delta.puts, delta.deletes).catch(() => {});
		} catch (err) {
			console.warn("[eaglercraft] no se pudo calcular el delta:", err.message);
		}
	}, 250);
}

async function eaglerDeltaChainAvailable(have, current) {
	if (
		!EAGLER_VERSION_RE.test(String(have || "")) ||
		!EAGLER_VERSION_RE.test(String(current || "")) ||
		have === current
	) {
		return false;
	}
	const byFrom = await loadEaglerDeltaIndex();
	let cursor = have;
	for (let step = 0; step < EAGLER_DELTA_MAX_CHAIN_STEPS; step++) {
		const next = byFrom.get(cursor);
		if (!next) return false;
		cursor = next.to;
		if (cursor === current) return true;
	}
	return false;
}

async function findEaglerDeltaChain(have, current) {
	if (!EAGLER_VERSION_RE.test(have) || !EAGLER_VERSION_RE.test(current)) return null;
	const byFrom = await loadEaglerDeltaIndex();
	const deltas = [];
	let cursor = have;
	let bytes = 0;
	for (let step = 0; step < EAGLER_DELTA_MAX_CHAIN_STEPS; step++) {
		const next = byFrom.get(cursor);
		if (!next) return null;
		const cacheKey = `${cursor}_${next.to}`;
		let parsed = eaglerDeltaCache.get(cacheKey);
		if (!parsed) {
			let raw;
			try {
				raw = await fs.promises.readFile(next.file, "utf8");
			} catch {
				return null;
			}
			bytes += Buffer.byteLength(raw);
			if (bytes > EAGLER_DELTA_MAX_CHAIN_BYTES) return null;
			try {
				parsed = JSON.parse(raw);
			} catch {
				return null;
			}
			eaglerDeltaCache.set(cacheKey, parsed);
		}
		deltas.push(parsed);
		cursor = next.to;
		if (cursor === current) return { deltas, version: current };
	}
	return null;
}

// Caché de la copia compartida en memoria: evita leer 18 MB de la NAS en cada
// GET y en cada guardado. Se valida con mtime y tamaño por si el watcher o
// otro proceso toca el fichero.
const eaglerCacheByFile = new Map();

function scheduleEaglerGzip(entry) {
	if (!entry || entry.gzip || entry.gzipPending || entry.raw.length < 512 * 1024) return;
	entry.gzipPending = true;
	zlib.gzip(Buffer.from(entry.raw), (err, buf) => {
		entry.gzipPending = false;
		if (!err && buf) entry.gzip = buf;
	});
}

function setEaglerCacheEntry(file, stat, snapshot, raw, meta, version) {
	const entry = {
		file,
		mtimeMs: stat.mtimeMs,
		size: stat.size,
		snapshot,
		version,
		raw,
		meta,
		gzip: null,
		gzipPending: false,
	};
	eaglerCacheByFile.set(file, entry);
	if (eaglerCacheByFile.size > 8) eaglerCacheByFile.delete(eaglerCacheByFile.keys().next().value);
	scheduleEaglerGzip(entry);
	return entry;
}

async function readEaglerSnapshotCached(file) {
	let stat;
	try {
		stat = await fs.promises.stat(file);
	} catch {
		return null;
	}
	if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return { empty: true, stat };
	const cached = eaglerCacheByFile.get(file);
	if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
		return cached;
	}
	const [raw, metaRaw] = await Promise.all([
		fs.promises.readFile(file, "utf8"),
		fs.promises.readFile(snapshotMetaFile(file), "utf8").catch(() => ""),
	]);
	let snapshot;
	try {
		snapshot = JSON.parse(raw);
	} catch {
		return { corrupt: true, stat };
	}
	let meta = {};
	try {
		meta = JSON.parse(metaRaw);
	} catch {}
	const version = meta.version || snapshotVersion(snapshot);
	const updatedAt = meta.updatedAt || stat.mtime.toISOString();
	const cleanMeta = {
		version,
		updatedAt,
		savedBy: String(meta.savedBy || ""),
		size: stat.size,
	};
	return setEaglerCacheEntry(file, stat, snapshot, raw, cleanMeta, version);
}

app.get("/api/eaglercraft/snapshot/meta", async (req, res) => {
	res.set("Cache-Control", "no-store");
	res.vary("Cookie");
	res.set("X-Eaglercraft-User", req.user.username);
	res.set("X-Eaglercraft-DB", "eaglercraft_proxy_worlds");
	const expectedUser = String(req.get("X-Eaglercraft-Expected-User") || "").trim();
	if (
		expectedUser &&
		expectedUser.toLowerCase() !== String(req.user.username || "").toLowerCase()
	) {
		return res.status(409).json({ error: "session-user-changed" });
	}
	const file = eaglerSnapshotFile(req.user.username);
	if (!fs.existsSync(file)) return res.json({ empty: true });
	try {
		const entry = await readEaglerSnapshotCached(file);
		if (!entry) return res.json({ empty: true });
		if (entry.empty) return res.json({ empty: true });
		if (entry.corrupt) return res.status(500).json({ error: "snapshot-corrupt" });
		const { version, updatedAt, savedBy } = entry.meta;
		const haveVersion = String(req.get("X-Eaglercraft-Have-Version") || "").trim();
		const delta = haveVersion
			? await eaglerDeltaChainAvailable(haveVersion, version)
			: null;
		res.json({ version, updatedAt, savedBy, size: entry.size, delta, deletedWorlds: Object.keys(readEaglerDeletedWorlds(req.user.username)) });
	} catch (err) {
		res.status(500).json({ error: "snapshot-meta", message: err.message });
	}
});

app.get("/api/eaglercraft/snapshot", async (req, res) => {
	try {
		const file = eaglerSnapshotFile(req.user.username);
		res.set("Cache-Control", "no-store");
		res.vary("Cookie");
		res.set("X-Eaglercraft-User", req.user.username);
		res.set("X-Eaglercraft-DB", "eaglercraft_proxy_worlds");
		const expectedUser = String(req.get("X-Eaglercraft-Expected-User") || "").trim();
		if (
			expectedUser &&
			expectedUser.toLowerCase() !== String(req.user.username || "").toLowerCase()
		) {
			return res.status(409).json({ error: "session-user-changed" });
		}
		const requireFull = String(req.get("X-Eaglercraft-Require-Full") || "") === "1";
		if (!fs.existsSync(file)) return res.json({ empty: true });
		const entry = await readEaglerSnapshotCached(file);
		if (!entry || entry.empty) return res.json({ empty: true });
		if (entry.corrupt) {
			return res.status(500).json({ error: "snapshot-corrupt" });
		}
		const { version, updatedAt, savedBy } = entry.meta;
		// Un snapshot heredado sin filtrar puede contener mundos de otros:
		// nunca se sirve tal cual; se sirve solo lo propio.
		if (entry.snapshot) {
			const filtered = filterSnapshotWorldsForUser(entry.snapshot, req.user.username, false);
			if (eaglerWorldNames(filtered).length !== eaglerWorldNames(entry.snapshot).length) {
				const normalized = normalizeSnapshot(filtered);
				const filteredVersion = snapshotVersion(normalized);
				res.set("ETag", `"${filteredVersion}"`);
				res.set("X-Eaglercraft-Version", filteredVersion);
				res.set("X-Eaglercraft-Updated-At", updatedAt);
				return res.json(normalized);
			}
		}
		res.set("ETag", `"${version}"`);
		res.set("X-Eaglercraft-Version", version);
		res.set("X-Eaglercraft-Updated-At", updatedAt);
		if (savedBy) res.set("X-Eaglercraft-Saved-By", savedBy);
		const ifNoneMatch = String(req.get("If-None-Match") || "").replace(/^"|"$/g, "");
		if (!requireFull && ifNoneMatch && ifNoneMatch === version) {
			return res.status(304).end();
		}
		const haveVersion = String(req.get("X-Eaglercraft-Have-Version") || "").trim();
		if (
			!requireFull &&
			EAGLER_VERSION_RE.test(haveVersion) &&
			haveVersion !== version
		) {
			const chain = await findEaglerDeltaChain(haveVersion, version);
			if (chain) {
				res.set("X-Eaglercraft-Delta-Chain", "1");
				res.set("X-Eaglercraft-Version", version);
				res.set("X-Eaglercraft-Updated-At", updatedAt);
				return res.json({
					deltaChain: true,
					baseVersion: haveVersion,
					version,
					deltas: chain.deltas,
				});
			}
		}
		res.type("application/json");
		res.set("Vary", "Accept-Encoding");
		if (/\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""))) {
			scheduleEaglerGzip(entry);
			if (entry.gzip) {
				res.set("Content-Encoding", "gzip");
				return res.send(entry.gzip);
			}
		}
		res.send(entry.raw);
	} catch (err) {
		try {
			res.status(500).json({ error: "snapshot-read", message: err.message });
		} catch {}
	}
});

// Serializa las escrituras de la biblioteca compartida: dos pestañas pueden
// mandar un delta a la vez y no queremos que una pise a la otra.
let eaglerWriteChain = Promise.resolve();
function withEaglerSnapshotLock(task) {
	const run = eaglerWriteChain.then(task, task);
	eaglerWriteChain = run.catch(() => {});
	return run;
}

const EAGLER_DELETED_DIR = path.join(EAGLER_SNAPSHOT_DIR, "deleted");
const EAGLER_BACKUP_DIR = path.join(EAGLER_SNAPSHOT_DIR, "backups");
const EAGLER_BACKUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const EAGLER_BACKUP_PERIOD_MS = 60 * 60 * 1000;

function eaglerDeletedFile(username) {
	return path.join(
		EAGLER_DELETED_DIR,
		crypto.createHash("sha256").update(String(username || "").toLowerCase()).digest("hex") + ".json",
	);
}

function readEaglerDeletedWorlds(username) {
	try {
		const raw = JSON.parse(fs.readFileSync(eaglerDeletedFile(username), "utf8"));
		return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
	} catch {
		return {};
	}
}

// Registra los mundos que desaparecen (y limpia los que vuelven a existir)
// para que ningún cliente resucite un mundo borrado al fusionar su copia.
function recordEaglerDeletions(username, beforeNames, afterNames, version) {
	if (!username) return;
	try {
		const deleted = readEaglerDeletedWorlds(username);
		const now = new Date().toISOString();
		let changed = false;
		for (const name of beforeNames || []) {
			if (!(afterNames || []).includes(name) && !deleted[name]) {
				deleted[name] = { at: now, version: String(version || "") };
				changed = true;
			}
		}
		for (const name of afterNames || []) {
			if (deleted[name]) {
				delete deleted[name];
				changed = true;
			}
		}
		if (!changed) return;
		fs.mkdirSync(EAGLER_DELETED_DIR, { recursive: true, mode: 0o700 });
		const file = eaglerDeletedFile(username);
		const tmp = file + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify(deleted, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, file);
	} catch (err) {
		console.warn("[eaglercraft] no se pudieron registrar borrados:", err.message);
	}
}

// Copia del snapshot anterior: siempre antes de borrar mundos y, si no,
// como mucho una por hora. Se conservan 7 días.
async function backupEaglerSnapshot(file, previousVersion, reason) {
	try {
		if (!fs.existsSync(file)) return false;
		const base = path.basename(file);
		const userKey = base.endsWith(".json") ? base.slice(0, -5) : base;
		const dir = path.join(EAGLER_BACKUP_DIR, userKey);
		await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
		const now = Date.now();
		const cutoff = now - EAGLER_BACKUP_RETENTION_MS;
		let entries = [];
		try {
			entries = await fs.promises.readdir(dir);
		} catch {}
		let newest = 0;
		for (const name of entries) {
			const full = path.join(dir, name);
			const stat = await fs.promises.stat(full).catch(() => null);
			if (!stat) continue;
			if (stat.mtimeMs > newest) newest = stat.mtimeMs;
			if (stat.mtimeMs < cutoff) await fs.promises.unlink(full).catch(() => {});
		}
		if (reason !== "pre-delete" && newest && now - newest < EAGLER_BACKUP_PERIOD_MS) return false;
		const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
		const dest = path.join(dir, `${stamp}-${reason}-${String(previousVersion || "noversion").slice(0, 12)}.json`);
		await fs.promises.copyFile(file, dest);
		try {
			await fs.promises.copyFile(snapshotMetaFile(file), dest + ".meta.json");
		} catch {}
		console.log("[eaglercraft] backup de snapshot creado:", dest);
		return true;
	} catch (err) {
		console.warn("[eaglercraft] no se pudo crear backup:", err.message);
		return false;
	}
}

async function writeEaglerSnapshot(file, snapshot, savedBy, username = "") {
	// Se guarda en la misma forma canónica que produce el cliente al fusionar:
	// así su hash local coincide con el del servidor y puede usar deltas.
	const normalized = normalizeSnapshot(snapshot);
	const payload = JSON.stringify(normalized);
	const size = Buffer.byteLength(payload);
	if (size > 60 * 1024 * 1024) {
		const err = new Error("snapshot-too-large");
		err.status = 413;
		throw err;
	}
	if (eaglerWorldNames(normalized).length > 100) {
		const err = new Error("too-many-worlds");
		err.status = 413;
		throw err;
	}
	let previousNames = [];
	let previousVersion = "";
	try {
		const prevEntry = await readEaglerSnapshotCached(file).catch(() => null);
		if (prevEntry && prevEntry.snapshot) {
			previousNames = eaglerWorldNames(prevEntry.snapshot);
			previousVersion = prevEntry.version || "";
		}
	} catch {}
	const deletedWorldNames = previousNames.filter((name) => !eaglerWorldNames(normalized).includes(name));
	await backupEaglerSnapshot(file, previousVersion, deletedWorldNames.length ? "pre-delete" : "periodic");
	const nextVersion = snapshotVersion(normalized);
	const tmp = file + ".tmp";
	await fs.promises.writeFile(tmp, payload, { mode: 0o600 });
	await fs.promises.rename(tmp, file);
	const now = new Date().toISOString();
	const meta = {
		version: nextVersion,
		updatedAt: now,
		savedBy: String(savedBy || "").slice(0, 80),
		size,
	};
	await fs.promises.writeFile(snapshotMetaFile(file), JSON.stringify(meta), { mode: 0o600 });
	let stat = { mtimeMs: Date.now(), size };
	try {
		stat = await fs.promises.stat(file);
	} catch {}
	setEaglerCacheEntry(file, stat, normalized, payload, { ...meta }, nextVersion);
	if (username) recordEaglerDeletions(username, previousNames, eaglerWorldNames(normalized), nextVersion);
	// La copia de seguridad completa es cara (18 MB): se hace en segundo plano
	// y como mucho cada 10 minutos.
	setTimeout(() => {
		const bak = file + ".bak";
		fs.promises
			.stat(bak)
			.then((bakStat) => {
				if (Date.now() - bakStat.mtimeMs <= 10 * 60 * 1000) return null;
				return fs.promises.copyFile(file, bak);
			})
			.catch(() => fs.promises.copyFile(file, bak).catch(() => {}));
	}, 500);
	return { version: nextVersion, updatedAt: now, size, snapshot: normalized };
}

function filterDeltaForUser(delta, username, currentSnapshot) {
	const user = String(username || "").toLowerCase();
	const owners = getEaglerOwnersMap();
	let ownersChanged = false;
	const acceptName = (name) => {
		if (!name) return true;
		const owner = owners[name];
		if (!owner) {
			owners[name] = user;
			ownersChanged = true;
			return true;
		}
		return owner === user;
	};
	const worldNameOf = (record) => {
		const match = /^worlds\/([^/]+)\//.exec(eaglerRecordPath(record));
		return match ? match[1] : "";
	};
	const puts = (delta.puts || []).filter((record) => eaglerRecordPath(record) !== "worlds_list.txt" && acceptName(worldNameOf(record)));
	const deletes = (delta.deletes || []).filter((record) => eaglerRecordPath(record) !== "worlds_list.txt" && acceptName(worldNameOf(record)));
	const deletedNames = new Set(deletes.map(worldNameOf).filter(Boolean));
	const names = eaglerWorldListNames(currentSnapshot).filter((name) => !deletedNames.has(name));
	for (const record of puts) {
		const name = worldNameOf(record);
		if (name && !names.includes(name)) names.push(name);
	}
	const ownNames = names.filter((name) => owners[name] === user);
	if (ownersChanged) saveEaglerOwnersMap(owners);
	const filteredPuts = [...puts];
	if (ownNames.length) {
		filteredPuts.push({
			store: "filesystem",
			key: ["worlds_list.txt"],
			value: {
				path: "worlds_list.txt",
				data: { $: "arraybuffer", v: Buffer.from(ownNames.join("\n"), "utf8").toString("base64") },
			},
		});
	}
	return { ...delta, puts: filteredPuts, deletes };
}

async function handleEaglerSnapshotDelta(req, res) {
	const delta = req.body;
	if (
		!delta ||
		delta.version !== 1 ||
		delta.delta !== true ||
		typeof delta.db !== "string" ||
		!Array.isArray(delta.puts) ||
		!Array.isArray(delta.deletes)
	) {
		return res.status(400).json({ error: "invalid-delta" });
	}
	const file = eaglerSnapshotFile(req.user.username);
	const base = String(delta.baseVersion || "").trim();
	return withEaglerSnapshotLock(async () => {
		try {
			if (!fs.existsSync(file)) {
				res.set("X-Eaglercraft-Version", "");
				return res.status(409).json({ error: "conflict", version: "" });
			}
			const entry = await readEaglerSnapshotCached(file);
			if (!entry || entry.empty) {
				res.set("X-Eaglercraft-Version", "");
				return res.status(409).json({ error: "conflict", version: "" });
			}
			if (entry.corrupt) {
				return res.status(500).json({ error: "snapshot-corrupt" });
			}
			const current = entry.snapshot;
			const currentVersion = entry.version;
			const meta = entry.meta;
			if (!base || base !== currentVersion) {
				res.set("X-Eaglercraft-Version", currentVersion);
				return res.status(409).json({
					error: "conflict",
					version: currentVersion,
					updatedAt: meta.updatedAt || "",
				});
			}
			if (delta.db !== current.db) {
				return res.status(400).json({ error: "delta-db" });
			}
			if (
				delta.schemaVersion !== undefined &&
				Number(delta.schemaVersion) !== Number(current.schemaVersion)
			) {
				return res.status(400).json({ error: "delta-schema" });
			}
			const filteredDelta = filterDeltaForUser(delta, req.user.username, current);
			if (!filteredDelta.puts.length && !filteredDelta.deletes.length) {
				res.set("X-Eaglercraft-Version", currentVersion);
				return res.json({ ok: true, unchanged: true, version: currentVersion, updatedAt: meta.updatedAt || "" });
			}
			const result = applySnapshotDelta(current, filteredDelta);
			if (result.error) return res.status(400).json({ error: result.error });
			if (!hasWorldFiles(result.snapshot)) {
				return res.status(400).json({ error: "invalid-snapshot" });
			}
			const written = await writeEaglerSnapshot(
				file,
				result.snapshot,
				req.get("X-Eaglercraft-Client"),
				req.user.username,
			);
			// El propio delta del cliente ES la diferencia entre versiones:
			// no hace falta recalcularla recorriendo 18 MB. Se escribe en
			// segundo plano para responder cuanto antes.
			setTimeout(() => {
				recordEaglerDelta(
					currentVersion,
					written.version,
					Array.isArray(filteredDelta.puts) ? filteredDelta.puts : [],
					Array.isArray(filteredDelta.deletes) ? filteredDelta.deletes : [],
				).catch(() => {});
			}, 0);
			res.set("X-Eaglercraft-Version", written.version);
			res.set("X-Eaglercraft-Updated-At", written.updatedAt);
			res.json({ ok: true, delta: true, version: written.version, updatedAt: written.updatedAt });
		} catch (err) {
			res.status(err.status || 500).json({ error: "snapshot-write", message: err.message });
		}
	});
}

app.post("/api/eaglercraft/snapshot", sameOrigin, async (req, res) => {
	const expectedUser = String(req.get("X-Eaglercraft-Expected-User") || "").trim();
	if (
		expectedUser &&
		expectedUser.toLowerCase() !== String(req.user.username || "").toLowerCase()
	) {
		return res.status(409).json({ error: "session-user-changed" });
	}
	if (req.body && req.body.delta === true) {
		return handleEaglerSnapshotDelta(req, res);
	}
	const snapshot = req.body;
	if (
		!snapshot ||
		typeof snapshot !== "object" ||
		snapshot.version !== 1 ||
		typeof snapshot.db !== "string" ||
		!Array.isArray(snapshot.stores)
	) {
		return res.status(400).json({ error: "invalid-snapshot" });
	}
	let version;
	let normalized = snapshot;
	try {
		if (!hasWorldFiles(snapshot)) {
			return res.status(400).json({ error: "invalid-snapshot" });
		}
		const filteredSnapshot = filterSnapshotWorldsForUser(snapshot, req.user.username, true);
		if (!hasWorldFiles(filteredSnapshot)) {
			const existingFile = eaglerSnapshotFile(req.user.username);
			if (fs.existsSync(existingFile)) {
				const existingEntry = await readEaglerSnapshotCached(existingFile);
				if (existingEntry && existingEntry.version) {
					res.set("X-Eaglercraft-Version", existingEntry.version);
					return res.json({ ok: true, unchanged: true, version: existingEntry.version, updatedAt: existingEntry.meta?.updatedAt || "" });
				}
			}
			return res.status(400).json({ error: "invalid-snapshot" });
		}
		normalized = normalizeSnapshot(filteredSnapshot);
		version = snapshotVersion(normalized);
	} catch {
		return res.status(400).json({ error: "invalid-snapshot" });
	}
	try {
		await fs.promises.mkdir(EAGLER_SNAPSHOT_DIR, { recursive: true, mode: 0o700 });
		const file = eaglerSnapshotFile(req.user.username);
		const force = String(req.get("X-Eaglercraft-Force") || "") === "1";
		const baseVersion = String(
			req.get("X-Eaglercraft-Base-Version") || req.get("If-Match") || "",
		)
			.replace(/^"|"$/g, "")
			.trim();

		await withEaglerSnapshotLock(async () => {
			let currentVersion = "";
			let currentMeta = null;
			let previousSnapshot = null;
			if (fs.existsSync(file)) {
				const entry = await readEaglerSnapshotCached(file);
				if (entry && !entry.empty && !entry.corrupt) {
					currentVersion = entry.version;
					currentMeta = entry.meta;
					previousSnapshot = entry.snapshot;
				}
			}

			if (currentVersion && currentVersion === version) {
				res.set("X-Eaglercraft-Version", version);
				return res.json({
					ok: true,
					unchanged: true,
					version,
					updatedAt: currentMeta?.updatedAt || snapshotUpdatedAt(file, currentMeta),
				});
			}

			if (
				!force &&
				currentVersion !== version &&
				baseVersion !== "*" &&
				baseVersion !== currentVersion
			) {
				res.set("X-Eaglercraft-Version", currentVersion);
				return res.status(409).json({
					error: "conflict",
					version: currentVersion,
					updatedAt: currentMeta?.updatedAt || snapshotUpdatedAt(file, currentMeta),
				});
			}

			console.log(
				"[eaglercraft] snapshot POST",
				req.user.username,
				normalized.stores.reduce((total, store) => total + (store.records?.length || 0), 0),
				"registros",
			);
			const written = await writeEaglerSnapshot(
				file,
				normalized,
				req.get("X-Eaglercraft-Client"),
				req.user.username,
			);
			if (previousSnapshot) {
				recordEaglerDiffInBackground(
					previousSnapshot,
					currentVersion,
					written.snapshot,
					written.version,
				);
			}
			res.set("ETag", `"${written.version}"`);
			res.set("X-Eaglercraft-Version", written.version);
			res.set("X-Eaglercraft-Updated-At", written.updatedAt);
			res.json({
				ok: true,
				unchanged: false,
				version: written.version,
				updatedAt: written.updatedAt,
				savedBy: String(req.get("X-Eaglercraft-Client") || "").slice(0, 80),
			});
		});
	} catch (err) {
		if (!res.headersSent) {
			res.status(err.status || 500).json({ error: "snapshot-write", message: err.message });
		}
	}
});

function isEaglerPrivateManager(session) {
	if (!session) return false;
	return (
		session.role === "creator" ||
		String(session.username || "").toLowerCase() === EAGLER_PRIVATE_OWNER
	);
}

app.get("/api/eaglercraft/private/worlds", (req, res) => {
	const session = getSession(req);
	if (!isEaglerPrivateManager(session)) {
		return res.status(403).json({ error: "forbidden" });
	}
	res.set("Cache-Control", "no-store");
	res.json(ownerSnapshotInfo());
});

app.get("/api/eaglercraft/private", (req, res) => {
	const session = getSession(req);
	if (!isEaglerPrivateManager(session)) {
		return res.status(403).json({ error: "forbidden" });
	}
	res.set("Cache-Control", "no-store");
	res.json({ owner: EAGLER_PRIVATE_OWNER, users: [...privateUsers()] });
});

app.post("/api/eaglercraft/private/share", sameOrigin, (req, res) => {
	const session = getSession(req);
	if (!isEaglerPrivateManager(session)) {
		return res.status(403).json({ error: "forbidden" });
	}
	const username = String(req.body?.username || "").trim().toLowerCase();
	if (!username) return res.status(400).json({ error: "username" });
	if (!getUser(username)) return res.status(404).json({ error: "unknown-user" });
	const world = String(req.body?.world || "").trim();
	const info = ownerSnapshotInfo();
	if (!world && info.worlds.length !== 1) {
		return res.status(400).json({ error: "world-required", worlds: info.worlds });
	}
	let syncedWorld;
	try {
		syncedWorld = syncPrivateWorld(world);
	} catch (err) {
		console.error("No se pudo sincronizar el mundo privado:", err.message);
		return res.status(500).json({ error: "sync-failed", message: err.message });
	}
	const users = writePrivateUsers([...privateUsers(), username]);
	res.json({ ok: true, owner: EAGLER_PRIVATE_OWNER, users, syncing: true, world: syncedWorld });
});

app.post("/api/eaglercraft/private/unshare", sameOrigin, (req, res) => {
	const session = getSession(req);
	if (!isEaglerPrivateManager(session)) {
		return res.status(403).json({ error: "forbidden" });
	}
	const username = String(req.body?.username || "").trim().toLowerCase();
	if (!username) return res.status(400).json({ error: "username" });
	const users = writePrivateUsers([...privateUsers()].filter((name) => name !== username));
	// Sin acceso al mundo privado, su conexión abierta se cierra ya.
	for (const [id, set] of [...eaglerConnections]) {
		for (const entry of [...set]) {
			if (
				entry.kind === "private" &&
				String(entry.username || "").toLowerCase() === username
			) {
				try {
					entry.socket.destroy();
				} catch {}
			}
		}
	}
	res.json({ ok: true, owner: EAGLER_PRIVATE_OWNER, users });
});

app.get("/api/announcements/unseen", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ items: unseenAnnouncements(req.user.username) });
});

app.post("/api/announcements/seen", sameOrigin, (req, res) => {
	const result = markAnnouncementsSeen(req.user.username, req.body?.ids);
	if (result.error) return res.status(400).json({ error: result.error });
	res.json({ ok: true });
});

app.get("/api/games/:id/save", requireFeature("games"), (req, res) => {
	const game = getGame(req.params.id);
	if (!game || !canAccessGame(game, req.user)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Cache-Control", "no-store");
	res.json(getGameSave(req.user.username, game.id));
});

app.put("/api/games/:id/save", sameOrigin, requireFeature("games"), (req, res) => {
	const game = getGame(req.params.id);
	if (!game || !canAccessGame(game, req.user)) {
		return res.status(404).json({ error: "notfound" });
	}
	res.set("Cache-Control", "no-store");
	const result = putGameSave({
		username: req.user.username,
		gameId: game.id,
		data: req.body?.data,
		baseVersion: req.body?.baseVersion,
		userAgent: req.headers["user-agent"] || "",
	});
	if (result.error === "conflict") {
		return res.status(409).json({ error: "conflict", save: result.current });
	}
	if (result.error === "too-large") {
		return res.status(413).json({ error: "too-large" });
	}
	if (result.error) {
		return res.status(400).json({ error: result.error });
	}
	res.json(result);
});

app.delete("/api/games/:id/save", sameOrigin, requireFeature("games"), (req, res) => {
	const game = getGame(req.params.id);
	if (!game || !canAccessGame(game, req.user)) {
		return res.status(404).json({ error: "notfound" });
	}
	const result = deleteGameSave(req.user.username, game.id, req.body?.baseVersion);
	if (result.error === "conflict") {
		return res.status(409).json({ error: "conflict", save: result.current });
	}
	if (result.error) return res.status(400).json({ error: result.error });
	res.json(result);
});

app.get("/api/games/2048/bot", requireFeature("games"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ enabled: req.user?.role === "creator" });
});

app.post("/api/games/:id/score", sameOrigin, requireFeature("games"), (req, res) => {
	const game = getGame(req.params.id);
	if (!game) return res.status(404).json({ error: "notfound" });
	if (!allowGameScore(req.user.username, game.id)) {
		return res.status(429).json({ error: "rate" });
	}
	const result = submitGameScore({
		gameId: game.id,
		username: req.user.username,
		value: req.body?.value,
		meta: req.body?.meta,
	});
	if (result.error) return res.status(400).json({ error: result.error });
	const groupId = isAdminRole(req.user.role)
		? String(req.query.group || req.user.group || "")
		: String(req.user.group || "");
	const ranking = gameGroupRanking(game.id, groupId);
	const mine = ranking.find(
		(row) => String(row.username).toLowerCase() === String(req.user.username).toLowerCase(),
	);
	res.json({
		...result,
		ranking: ranking.slice(0, 10),
		rank: mine?.rank || null,
		total: ranking.length,
	});
});

app.get("/reports", requireReportsAccess, requireFeature("reports"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		reportsPage({
			user: req.user,
			reports: listReports({ username: req.user.username, limit: 100 }),
			browser: String(req.headers["user-agent"] || "").slice(0, 200),
			notice: req.query.ok === "created" ? "Informe enviado. Gracias." : "",
			error:
				req.query.error === "empty"
					? "El título y la descripción son obligatorios."
					: req.query.error === "rate"
						? "Has enviado demasiados informes. Espera un poco."
						: "",
		}),
	);
});

app.post("/api/reports", requireReportsAccess, sameOrigin, (req, res) => {
	if (!allowReport(req.user.username)) {
		return res.redirect(303, "/reports?error=rate");
	}
	const result = createReport(req.user.username, {
		title: req.body.title,
		type: req.body.type,
		severity: req.body.severity,
		area: req.body.area,
		url: req.body.url,
		description: req.body.description,
		steps: req.body.steps,
		expected: req.body.expected,
		actual: req.body.actual,
		browser: req.body.browser,
	});
	if (result.error) return res.redirect(303, `/reports?error=${result.error}`);
	audit(req, "report.create", result.report.id, `${result.report.type}: ${result.report.title}`);
	res.redirect(303, "/reports?ok=created");
});

app.get("/admin/reports", requireCreator, (req, res) => {
	const status = String(req.query.status || "");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		adminReportsPage({
			user: req.user,
			reports: listReports({ status, limit: 500 }),
			status,
			notice:
				req.query.ok === "updated"
					? "Informe actualizado."
					: req.query.ok === "deleted"
						? "Informe eliminado."
						: "",
			error: req.query.error === "notfound" ? "El informe ya no existe." : "",
		}),
	);
});

app.get("/admin/reports/:id", requireCreator, (req, res) => {
	const report = getReport(req.params.id);
	if (!report) return res.redirect(303, "/admin/reports?error=notfound");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		adminReportDetailPage({
			user: req.user,
			report,
			notice: req.query.ok === "updated" ? "Informe actualizado." : "",
			error: req.query.error === "notfound" ? "El informe ya no existe." : "",
		}),
	);
});

app.post("/api/admin/reports/:id", requireCreator, sameOrigin, (req, res) => {
	const report = getReport(req.params.id);
	if (!report) return res.redirect(303, "/admin/reports?error=notfound");
	const action = String(req.body.action || "save");
	if (action === "fixed" || action === "dismissed") {
		const result = deleteReport(report.id);
		if (result.error) return res.redirect(303, `/admin/reports?error=${result.error}`);
		audit(
			req,
			action === "fixed" ? "report.fixed" : "report.dismissed",
			report.id,
			`${report.type}: ${report.title}`,
		);
		return res.redirect(303, "/admin/reports?ok=deleted");
	}
	const status =
		action === "triaged"
			? "triaged"
			: action === "in_progress"
				? "in_progress"
				: report.status;
	const result = updateReport(report.id, {
		status,
		adminNote: req.body.note,
		by: req.user.username,
	});
	if (result.error) return res.redirect(303, `/admin/reports/${report.id}?error=${result.error}`);
	audit(req, "report.update", result.report.id, `estado: ${result.report.status}`);
	res.redirect(303, `/admin/reports/${report.id}?ok=updated`);
});

app.get("/vault", requireFeature("vault"), (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(vaultPage({ user: req.user }));
});

app.use("/api/vault", (req, res, next) => {
	if (!allowVault(req.user.username)) {
		return res.status(429).json({ error: "rate" });
	}
	next();
});

app.get("/api/vault", (req, res) => {
	const vault = getVault(req.user.username);
	res.set("Cache-Control", "no-store");
	res.json(vault || { configured: false, entries: [] });
});

app.post("/api/vault/init", sameOrigin, (req, res) => {
	const result = initVault(req.user.username, {
		salt: req.body.salt,
		checkIv: req.body.checkIv,
		checkCiphertext: req.body.checkCiphertext,
	});
	if (result.error) {
		const status = result.error === "exists" ? 409 : 400;
		return res.status(status).json({ error: result.error });
	}
	audit(req, "vault.init");
	res.status(201).json({ vault: result.vault });
});

app.post("/api/vault/entries", sameOrigin, (req, res) => {
	const result = saveVaultEntry(req.user.username, {
		id: req.body.id,
		iv: req.body.iv,
		ciphertext: req.body.ciphertext,
	});
	if (result.error) {
		const status =
			result.error === "notconfigured"
				? 409
				: result.error === "limit"
					? 409
					: 400;
		return res.status(status).json({ error: result.error });
	}
	audit(req, "vault.entry", result.entry.id, "guardada");
	res.status(201).json({ entry: result.entry });
});

app.post("/api/vault/entries/:id/delete", sameOrigin, (req, res) => {
	const result = deleteVaultEntry(req.user.username, req.params.id);
	if (result.error) {
		return res.status(result.error === "notfound" ? 404 : 409).json({ error: result.error });
	}
	audit(req, "vault.entry", req.params.id, "eliminada");
	res.status(204).end();
});

app.post("/api/vault/reset", sameOrigin, async (req, res) => {
	if (!(await verifyUserPassword(req.user.username, String(req.body.password || "")))) {
		return res.status(403).json({ error: "password" });
	}
	const result = resetVault(req.user.username);
	if (result.error) return res.status(404).json({ error: result.error });
	audit(req, "vault.reset");
	res.json({ ok: true });
});

app.get("/bookmarks", requireFeature("bookmarks"), (req, res) => {
	const notices = {
		created: "Favorito guardado.",
		updated: "Favorito actualizado.",
		deleted: "Favorito eliminado.",
	};
	const errors = {
		"invalid-url": "La URL no es válida.",
		exists: "Ese favorito ya existe.",
		limit: "Has alcanzado el máximo de favoritos.",
		notfound: "Ese favorito ya no existe.",
	};
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		bookmarksPage({
			user: req.user,
			bookmarks: listBookmarks(req.user.username),
			notice: notices[String(req.query.ok || "")] || "",
			error: errors[String(req.query.error || "")] || "",
		}),
	);
});

function historyFilters(req) {
	const search = String(req.query.q || "").slice(0, 100);
	const type = ["url", "game", "search"].includes(String(req.query.type))
		? String(req.query.type)
		: "";
	const fromDate = String(req.query.from || "").slice(0, 10);
	const toDate = String(req.query.to || "").slice(0, 10);
	const from = /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
		? new Date(`${fromDate}T00:00:00`).getTime()
		: 0;
	const to = /^\d{4}-\d{2}-\d{2}$/.test(toDate)
		? new Date(`${toDate}T23:59:59.999`).getTime()
		: 0;
	return { search, type, from: Number.isFinite(from) ? from : 0, to: Number.isFinite(to) ? to : 0, fromDate, toDate };
}

app.get("/history", requireFeature("history"), (req, res) => {
	const settings = getSettings();
	const page = Math.max(1, Number(req.query.page) || 1);
	const limit = 25;
	const filters = historyFilters(req);
	const total = countActivity({ username: req.user.username, ...filters });
	const activity = getActivity({
		username: req.user.username,
		limit,
		offset: (page - 1) * limit,
		...filters,
	});
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		historyPage({
			user: req.user,
			activity,
			total,
			page,
			pages: Math.max(1, Math.ceil(total / limit)),
			...filters,
			canClear: req.user.role === "creator" || settings.allowUserHistoryClear,
			notice:
				req.query.ok === "cleared"
					? "Historial vaciado."
					: req.query.ok === "range"
						? "Rango del historial eliminado."
						: req.query.ok === "deleted"
							? "Entrada del historial eliminada."
							: "",
			error:
				req.query.error === "range"
					? "El rango de fechas no es válido."
					: req.query.error === "entry"
						? "No se pudo borrar esa entrada."
						: "",
		}),
	);
});

app.get("/history.csv", requireFeature("history"), (req, res) => {
	const filters = historyFilters(req);
	const rows = getActivity({
		username: req.user.username,
		limit: 10000,
		...filters,
	});
	const csvEscape = (value) => {
		let text = String(value ?? "");
		if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
		return `"${text.replaceAll('"', '""')}"`;
	};
	const lines = ["fecha,usuario,busqueda,url,juego"];
	for (const entry of rows) {
		lines.push(
			[entry.at, entry.username, entry.query, entry.url, entry.game || ""]
				.map(csvEscape)
				.join(","),
		);
	}
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		`attachment; filename="historial-${new Date().toISOString().slice(0, 10)}.csv"`,
	);
	res.send(lines.join("\n"));
});

app.post("/api/account/history/:id/delete", sameOrigin, (req, res) => {
	if (!canClearOwnHistory(req)) {
		return res.status(403).type("text/plain").send("No autorizado.");
	}
	const result = deleteActivity(req.user.username, String(req.params.id || ""));
	const next = safeNext(String(req.body.next || ""));
	let target = "/history?ok=deleted";
	if (next.startsWith("/history")) {
		try {
			const url = new URL(next, "http://local.invalid");
			url.searchParams.set("ok", result.error ? "entry" : "deleted");
			url.searchParams.delete("error");
			target = `${url.pathname}?${url.searchParams.toString()}`;
		} catch {}
	} else if (result.error) {
		target = "/history?error=entry";
	}
	if (!result.error) audit(req, "activity.delete-entry", String(req.params.id || "").slice(0, 64));
	res.redirect(303, target);
});

app.post("/api/account/history/delete-range", sameOrigin, (req, res) => {
	if (!canClearOwnHistory(req)) {
		return res.status(403).type("text/plain").send("No autorizado.");
	}
	const from = new Date(`${String(req.body.from || "").slice(0, 10)}T00:00:00`).getTime();
	const to = new Date(`${String(req.body.to || "").slice(0, 10)}T23:59:59.999`).getTime();
	const result = deleteActivityRange(req.user.username, from, to);
	if (result.error) return res.redirect(303, "/history?error=range");
	audit(req, "activity.delete-range", "", `${req.body.from} → ${req.body.to}`);
	res.redirect(303, "/history?ok=range");
});

app.post("/api/account/theme", sameOrigin, (req, res) => {
	const theme = req.body?.theme === "light" ? "light" : "dark";
	setUserTheme(req.user.username, theme);
	res.setHeader(
		"Set-Cookie",
		`pw_theme=${theme}; Path=/; SameSite=Lax; Max-Age=31536000${isSecureRequest(req) ? "; Secure" : ""}`,
	);
	res.set("Cache-Control", "no-store").status(204).end();
});

app.post("/api/account/usage", sameOrigin, (req, res) => {
	const value = req.body?.usageAnalytics;
	const enabled = value === "on" || value === "1" || value === true;
	setUserUsageOptOut(req.user.username, !enabled);
	if (!enabled) clearUsage(req.user.username);
	res.redirect(303, "/account?ok=usage");
});

app.get("/api/wisp-token", (req, res) => {
	const settings = getSettings();
	const user = getUser(req.user.username);
	const staff = isStaffRole(req.user.role);
	if (
		req.user.testUser ||
		user?.testUser ||
		(staff && !settings.proxyAllowStaffBrowsing) ||
		(settings.maintenanceMode && !isAdminRole(req.user.role)) ||
		(settings.quarantineMode && !isAdminRole(req.user.role)) ||
		(!isAdminRole(req.user.role) && !isUserScheduleOpen(user, settings.timezone))
	) {
		return res.status(403).json({ error: "forbidden" });
	}
	const limits = effectiveWispLimits(req.user.username);
	const token = createWispToken({
		username: req.user.username,
		sessionId: req.user.id,
		maxStreams: limits.maxStreams,
		maxConnections: limits.maxConnections,
		bandwidthKbps: limits.bandwidthKbps,
		ttlSeconds: 4 * 60 * 60,
	});
	res.set("Cache-Control", "no-store");
	res.setHeader(
		"Set-Cookie",
		`wisp_token=${token}; Path=/wisp/; HttpOnly; SameSite=Lax; Max-Age=14400${isSecureRequest(req) ? "; Secure" : ""}`,
	);
	res.json({ ok: true });
});

app.get("/api/push/config", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({
		enabled: getSettings().pushEnabled !== false,
		publicKey: pushPublicKey(),
		notify: req.user.notify || {},
	});
});

app.post("/api/push/subscribe", sameOrigin, (req, res) => {
	if (getSettings().pushEnabled === false) {
		return res.status(403).json({ error: "disabled" });
	}
	const result = subscribePush({
		username: req.user.username,
		deviceId: req._deviceId || "",
		subscription: req.body?.subscription || req.body,
		userAgent: req.get("user-agent") || "",
	});
	if (result.error) return res.status(400).json({ error: result.error });
	res.status(201).json({ ok: true });
});

app.post("/api/push/unsubscribe", sameOrigin, (req, res) => {
	const result = unsubscribePush({
		username: req.user.username,
		endpoint: String(req.body?.endpoint || ""),
	});
	res.json({ ok: true, removed: result.removed });
});

app.post("/api/push/unsubscribe-device", sameOrigin, (req, res) => {
	const result = unsubscribeDevicePush({
		deviceId: req._deviceId || "",
		username: req.user.username,
	});
	res.json({ ok: true, removed: result.removed });
});

app.post("/api/push/unsubscribe-all", sameOrigin, (req, res) => {
	unsubscribeAllPush(req.user.username);
	audit(req, "push.revoke_all");
	res.redirect(303, "/account?ok=push-off");
});

app.post("/api/push/revoke", sameOrigin, (req, res) => {
	unsubscribePush({ username: req.user.username, id: String(req.body?.id || "") });
	audit(req, "push.revoke", String(req.body?.id || ""));
	res.redirect(303, "/account?ok=push-revoked");
});

app.post("/api/push/test", sameOrigin, async (req, res) => {
	const result = await sendToUser(req.user.username, {
		title: "Notificaciones activadas",
		body: "Todo listo. Recibirás avisos del chat.",
		icon: "/icon.png",
		url: "/account",
		tag: "push-test",
	});
	if (!result.sent) {
		return res.status(409).json({ error: "no-subscriptions", removed: result.removed });
	}
	res.json({ ok: true, sent: result.sent });
});

app.post("/api/account/shortcuts", sameOrigin, (req, res) => {
	const values = Array.isArray(req.body.shortcuts)
		? req.body.shortcuts
		: req.body.shortcuts
			? [req.body.shortcuts]
			: [];
	const allowed = new Set(availableShortcuts(getUser(req.user.username)).map((item) => item.key));
	const clean = values.filter((key) => allowed.has(String(key)));
	setUserShortcuts(req.user.username, clean);
	res.redirect(303, "/account?ok=shortcuts");
});

app.post("/api/account/notify", sameOrigin, (req, res) => {
	setUserNotify(req.user.username, {
		dm: req.body.dm === "on",
		mentions: req.body.mentions === "on",
		all: req.body.all === "on",
		preview: req.body.preview === "on",
	});
	res.redirect(303, "/account?ok=notify");
});

app.post("/api/account/language", sameOrigin, (req, res) => {
	const lang = String(req.body.lang || "");
	setUserLanguage(req.user.username, lang);
	const value = ["es", "en", "ca"].includes(lang) ? lang : "es";
	res.setHeader(
		"Set-Cookie",
		`pw_lang=${value}; Path=/; SameSite=Lax; Max-Age=31536000${isSecureRequest(req) ? "; Secure" : ""}`,
	);
	res.redirect(303, safeNext(req.body.next || "/account"));
});

app.post(
	"/api/account/icon",
	sameOrigin,
	express.raw({
		type: ["image/png", "image/jpeg", "image/webp", "application/octet-stream"],
		limit: "2mb",
	}),
	(req, res) => {
		if (
			!req.is("image/png") &&
			!req.is("image/jpeg") &&
			!req.is("image/webp") &&
			!req.is("application/octet-stream")
		) {
			return res.status(415).json({
				error: "invalid_type",
				message: "Usa una imagen PNG, JPG o WebP.",
			});
		}
		const result = saveAvatar(req.user.username, req.body);
		if (result.error) {
			const messages = {
				empty: "Selecciona una imagen.",
				too_large: "La imagen supera el límite de 2 MB.",
				invalid_type: "El archivo no es una imagen válida.",
				save_failed: "No se pudo guardar el icono.",
			};
			return res.status(result.error === "too_large" ? 413 : 400).json({
				error: result.error,
				message: messages[result.error] || "No se pudo guardar el icono.",
			});
		}
		audit(req, "user.icon", "", result.info?.type || "");
		res.set("Cache-Control", "no-store").json({ ok: true, icon: result.info });
	},
);

app.post("/api/account/icon/delete", sameOrigin, (req, res) => {
	const result = deleteAvatar(req.user.username);
	if (result.error) return res.redirect(303, "/account?error=icon");
	audit(req, "user.icon_remove");
	res.redirect(303, "/account?ok=icon-removed");
});

app.post("/api/account/password", sameOrigin, async (req, res) => {
	const settings = getSettings();
	if (
		!settings.allowUserPasswordChange &&
		!isAdminRole(req.user.role) &&
		!req.user.mustChangePassword
	) {
		return res.redirect(303, "/account?error=disabled");
	}
	const current = String(req.body.current || "");
	const password = String(req.body.password || "");
	const confirm = String(req.body.confirm || "");

	if (isMfaRateLimited(req.user.username, clientIp(req))) {
		return res.redirect(303, "/account?error=current");
	}
	if (!(await verifyUserPassword(req.user.username, current))) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=current");
	}
	clearMfaFailures(req.user.username, clientIp(req));
	if (password !== confirm) return res.redirect(303, "/account?error=match");
	if (!validatePassword(password)) return res.redirect(303, "/account?error=short");
	if (password === current) return res.redirect(303, "/account?error=same");

	setPassword(req.user.username, password, req.user.role);
	setMustChangePassword(req.user.username, false);
	audit(req, "user.password_self");
	unsubscribeAllPush(req.user.username);
	const revoked = destroyOtherSessions(req.user.username, req.user.token);
	for (const id of revoked) closeSessionConnections(id);
	res.redirect(303, "/account?ok=password");
});

const mfaEnrollVerified = new Map(); // username lower -> timestamp

app.post("/api/account/mfa/start", sameOrigin, async (req, res) => {
	if (isMfaRateLimited(req.user.username, clientIp(req))) {
		return res.redirect(303, "/account?error=current");
	}
	if (!(await verifyUserPassword(req.user.username, String(req.body.current || "")))) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=current");
	}
	clearMfaFailures(req.user.username, clientIp(req));
	mfaEnrollVerified.set(String(req.user.username).toLowerCase(), Date.now());
	const result = startEnrollment(req.user.username);
	if (result.error) {
		return res.redirect(303, `/account?error=${result.error === "enabled" ? "mfa-enabled" : "mfa"}`);
	}
	audit(req, "mfa.enrollment.start");
	res.redirect(303, "/account/mfa");
});

app.get("/account/mfa", (req, res) => {
	const info = enrollmentInfo(req.user.username);
	if (!info) return res.redirect(303, "/account");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		mfaSetupPage({
			user: req.user,
			secret: info.secret,
			uri: info.uri,
			error:
				req.query.error === "invalid-code"
					? "El código no es válido. Comprueba la hora del dispositivo e inténtalo de nuevo."
					: "",
		}),
	);
});

app.post("/api/account/mfa/enable", sameOrigin, (req, res) => {
	// Solo se puede confirmar un enrolamiento iniciado con contraseña
	// reciente: una sesión robada no basta para atar un factor propio.
	const key = String(req.user.username).toLowerCase();
	const verifiedAt = mfaEnrollVerified.get(key) || 0;
	if (!verifiedAt || Date.now() - verifiedAt > 15 * 60 * 1000) {
		mfaEnrollVerified.delete(key);
		return res.redirect(303, "/account?error=mfa");
	}
	const result = confirmEnrollment(req.user.username, req.body.code);
	if (!result.error) mfaEnrollVerified.delete(key);
	if (result.error) {
		return res.redirect(303, `/account/mfa?error=${result.error}`);
	}
	audit(req, "mfa.enable");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		mfaRecoveryPage({
			user: req.user,
			codes: result.codes,
			title: "MFA activada",
			message: "Guarda estos códigos de recuperación. No se volverán a mostrar.",
		}),
	);
});

app.post("/api/account/mfa/disable", sameOrigin, async (req, res) => {
	if (isMfaRateLimited(req.user.username, clientIp(req))) {
		return res.redirect(303, "/account?error=mfa-code");
	}
	if (!(await verifyUserPassword(req.user.username, String(req.body.current || "")))) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=current");
	}
	const result = verifySecondFactor(req.user.username, req.body.code);
	if (result.error) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=mfa-code");
	}
	clearMfaFailures(req.user.username, clientIp(req));
	disableMfa(req.user.username);
	audit(req, "mfa.disable");
	res.redirect(303, "/account?ok=mfa-off");
});

app.post("/api/account/mfa/recovery", sameOrigin, async (req, res) => {
	if (isMfaRateLimited(req.user.username, clientIp(req))) {
		return res.redirect(303, "/account?error=mfa-code");
	}
	if (!(await verifyUserPassword(req.user.username, String(req.body.current || "")))) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=current");
	}
	const result = verifySecondFactor(req.user.username, req.body.code);
	if (result.error) {
		recordMfaFailure(req.user.username, clientIp(req));
		return res.redirect(303, "/account?error=mfa-code");
	}
	clearMfaFailures(req.user.username, clientIp(req));
	const regenerated = regenerateRecoveryCodes(req.user.username);
	audit(req, "mfa.recovery.regenerate");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		mfaRecoveryPage({
			user: req.user,
			codes: regenerated.codes,
			title: "Nuevos códigos de recuperación",
			message: "Los códigos anteriores ya no funcionan. Guarda estos.",
		}),
	);
});

app.post("/api/account/sessions/revoke-others", sameOrigin, (req, res) => {
	const removed = destroyOtherSessions(req.user.username, req.user.token);
	for (const id of removed) closeSessionConnections(id);
	audit(req, "session.revoke_others", "", `${removed.length} sesiones`);
	res.redirect(303, "/account?ok=session");
});

app.post("/api/account/sessions/:id/revoke", sameOrigin, (req, res) => {
	const session = revokeSessionById(req.params.id);
	if (!session || session.username.toLowerCase() !== req.user.username.toLowerCase()) {
		return res.redirect(303, "/account?error=notfound");
	}
	audit(req, "session.revoke", session.username, `sesión ${session.id}`);
	closeSessionConnections(session.id);
	if (req.params.id !== req.user.id) notifySessionLogout(session.id, "revoked");
	if (req.params.id === req.user.id) {
		res.setHeader("Set-Cookie", clearSessionCookie(req));
		return res.redirect(303, "/login");
	}
	res.redirect(303, "/account?ok=session");
});

app.get("/api/requests", (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ requests: listRequests({ username: req.user.username }) });
});

app.post("/api/requests", sameOrigin, (req, res) => {
	const host = String(req.body.host || "").trim().toLowerCase().replace(/^\*\./, "");
	const reason = String(req.body.reason || "").trim().slice(0, 500);
	if (!host) return res.status(400).json({ error: "invalid-host" });
	const policy = checkHostPolicy(getUser(req.user.username), host);
	if (!policy.blocked) return res.status(400).json({ error: "not-blocked" });
	const result = createRequest(req.user.username, host, reason);
	if (result.error) {
		return res.status(result.error === "exists" ? 409 : 400).json({ error: result.error });
	}
	audit(req, "request.create", host);
	res.status(201).json({ request: result.request });
});

/* ------------------------------ administración ------------------------------ */

function adminOverviewData(req) {
	const settings = getSettings();
	const sessions = hideCreatorData(req, listSessions(), (session) => session.username);
	const users = hideCreatorData(req, listUsers(), (entry) => entry.username);
	const traffic = trafficSnapshot();
	const security = securitySummary();
	const online = hideCreatorData(req, liveOnlineUsers(), (name) => name).length;
	const recent = hideCreatorData(
		req,
		listAudit({ limit: 10 }),
		(event) => event.actor,
	);
	return {
		online,
		stats: {
			users: users.length,
			online,
			sessions: sessions.length,
			alerts: security.open || 0,
			requests: countPendingRequests(),
			invites: countPendingInviteRequests(),
			backups: backupCount(),
			reports: req.user.role === "creator" ? countOpenReports() : undefined,
			requestsPerMinute: traffic.http.lastMinute || 0,
			streams: traffic.wisp.activeStreams || 0,
		},
		actions: [
			{ label: "Vigilancia en vivo", detail: "Ver qué están haciendo ahora", href: "/admin/monitor", icon: "👁" },
			...(req.user.role === "creator"
				? [{ label: "Vigilancia Minecraft", detail: "Logs y actividad del servidor", href: "/admin/minecraft", icon: "⛏" }]
				: []),
			{ label: "Gestionar usuarios", detail: "Roles, bloqueos y permisos", href: "/admin", icon: "👥" },
			{ label: "Revisar seguridad", detail: `${security.open || 0} alertas abiertas`, href: "/admin/security", icon: "🛡" },
			...(req.user.role === "creator"
				? [{ label: "Revisar informes", detail: `${countOpenReports()} informes abiertos`, href: "/admin/reports", icon: "📝" }]
				: []),
			{ label: "Ajustes del proxy", detail: "Chat, acceso, portada y copias", href: "/admin/settings", icon: "⚙" },
		],
		recent,
		status: {
			maintenance: !!settings.maintenanceMode,
			quarantine: !!settings.quarantineMode,
			chat: !!settings.chatEnabled,
			accessMode: settings.accessMode,
		},
	};
}

app.get("/admin/overview", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		overviewPage({ user: req.user, data: adminOverviewData(req) }),
	);
});

app.get("/admin/permissions", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(permissionsAdminPage({
		user: req.user,
		capabilities: listPermissions(),
		notice: req.query.ok === "saved" ? "Permisos guardados." : req.query.ok === "reset" ? "Permisos restaurados." : "",
		error: req.query.error ? String(req.query.error).slice(0, 120) : "",
	}));
});

app.post("/api/admin/permissions", requireAdmin, sameOrigin, (req, res) => {
	const body = req.body || {};
	let changed = 0;
	for (const cap of listPermissions()) {
		// Solo se tocan las capacidades presentes en el formulario; así una
		// capacidad nueva añadida mientras la página está abierta no se borra.
		if (!Object.prototype.hasOwnProperty.call(body, `cap|${cap.key}`)) continue;
		const roles = PERMISSION_ROLES.filter((role) => {
			if (role === "creator") return false;
			const value = body[`perm|${cap.key}|${role}`];
			return value === "1" || value === "on" || value === true;
		});
		setCapabilityRoles(cap.key, roles);
		changed += 1;
	}
	audit(req, "permissions.update", "", `Matriz de permisos actualizada (${changed} capacidades)`);
	res.redirect(303, "/admin/permissions?ok=saved");
});

app.post("/api/admin/permissions/reset", requireAdmin, sameOrigin, (req, res) => {
	resetCapability();
	audit(req, "permissions.reset", "", "Permisos restaurados por defecto");
	res.redirect(303, "/admin/permissions?ok=reset");
});

app.get("/admin", requireStaff, (req, res) => {
	const error = ADMIN_ERRORS[req.query.error] || "";
	const notice = ADMIN_OK[req.query.ok] || "";
	const users = listUsers();
	const counts = activityCounts();
	if (req.user.role !== "creator") {
		const creators = creatorNameSet();
		for (const username of Object.keys(counts)) {
			if (creators.has(username.toLowerCase())) delete counts[username];
		}
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		adminPage({
			user: req.user,
			users,
			counts,
			canManage: req.user.role === "creator",
			blockTemplates: listTemplates("block"),
			groups: listGroups(),
			error,
			notice,
		}),
	);
});

app.post(
	"/api/admin/announcements/upload",
	sameOrigin,
	requireAdmin,
	(req, res, next) => {
		announcementUpload.single("image")(req, res, (err) => {
			if (err) {
				return res.status(400).json({
					error: "upload",
					message: err.message || "No se pudo subir la imagen.",
				});
			}
			next();
		});
	},
	async (req, res) => {
		if (!req.file) return res.status(400).json({ error: "no-file" });
		const audio = String(req.file.mimetype || "").startsWith("audio/");
		const url = (audio ? "/announcement-audio/" : "/announcement-images/") + req.file.filename;
		let song = null;
		if (audio) {
			try {
				const buffer = fs.readFileSync(req.file.path);
				const meta = await readSongFromBuffer(buffer, {
					mime: req.file.mimetype,
					name: req.file.originalname,
					duration: 0,
				});
				if (meta.title || meta.artist) {
					const enriched = await enrichSongMetadata(meta);
					const cached = getCachedLyrics(enriched.lyricsKey);
					const lyrics =
						cached && !cached.none
							? {
									synced: cached.synced || [],
									plain: cached.plain || "",
									source: cached.source || "",
									url: cached.url || "",
								}
							: null;
					song = { ...enriched, lyrics };
				}
			} catch (err) {
				console.error("[announcements] no se pudo analizar el audio:", err.message);
			}
		}
		res.set("Cache-Control", "no-store");
		res.json({ ok: true, url, audio, song });
	},
);

app.get("/admin/announcements", requireAdmin, (req, res) => {
	const editing = req.query.edit ? getAnnouncement(req.query.edit) : null;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		announcementsPage({
			user: req.user,
			announcements: listAnnouncements(),
			editing,
			notice: String(req.query.ok || ""),
			error: String(req.query.error || ""),
		}),
	);
});

app.post("/api/admin/announcements", sameOrigin, requireAdmin, (req, res) => {
	const action = String(req.body?.action || "");
	const id = String(req.body?.id || "");
	const title = String(req.body?.title || "");
	const html = String(req.body?.html || "");
	let result = { error: "action" };
	if (action === "create") {
		result = createAnnouncement({
			title,
			html,
			active: req.body?.active === "1",
			author: req.user.username,
			visibleFrom: req.body?.visibleFrom || null,
			visibleUntil: req.body?.visibleUntil || null,
		});
	} else if (action === "update") {
		result = updateAnnouncement(id, {
			title,
			html,
			active: req.body?.active === "1",
			resetSeen: req.body?.resetSeen === "1",
			visibleFrom: req.body?.visibleFrom || null,
			visibleUntil: req.body?.visibleUntil || null,
		});
	} else if (action === "delete") {
		result = deleteAnnouncement(id);
	} else if (action === "toggle") {
		result = toggleAnnouncement(id, req.body?.active === "1");
	}
	if (result.error) {
		return res.redirect(303, `/admin/announcements?error=${encodeURIComponent(result.error)}`);
	}
	audit(req, `announcement.${action}`, result.announcement?.id || id, title.slice(0, 120));
	if (action === "create" && result.announcement) {
		return res.redirect(303, `/admin/announcements?ok=create&edit=${encodeURIComponent(result.announcement.id)}`);
	}
	if (action === "update" && id) {
		return res.redirect(303, `/admin/announcements?ok=update&edit=${encodeURIComponent(id)}`);
	}
	return res.redirect(303, `/admin/announcements?ok=${encodeURIComponent(action)}`);
});

const PREVIEW_ERROR_CODES = [
	400, 401, 403, 404, 405, 408, 413, 418, 421, 429, 451, 500, 501, 502, 503, 504,
];

app.get("/admin/error-preview", requireAdmin, (req, res) => {
	const requested = Number(req.query.code);
	const code = PREVIEW_ERROR_CODES.includes(requested) ? requested : 404;
	res
		.set("Cache-Control", "no-store")
		.status(code)
		.type("html")
		.send(
			errorPage({
				status: code,
				user: req.user,
				previewCodes: PREVIEW_ERROR_CODES,
			}),
		);
});

app.get("/admin/tokens", requireAdmin, (req, res) => {
	const notices = { revoked: "Token revocado y sesión cerrada." };
	const errors = { notfound: "Ese token ya no existe." };
	res.set("Cache-Control", "no-store");
	const allTokens = listAccessTokens({ limit: 300 });
	const visibleTokens =
		req.user.role === "creator"
			? allTokens
			: allTokens.filter((record) => {
					if (creatorNameSet().has(String(record.username || "").toLowerCase())) return false;
					if (String(record.username || "").toLowerCase() === req.user.username.toLowerCase()) return true;
					return canManageRole(req.user.role, getUser(record.username)?.role);
				});
	res.type("html").send(
		tokensPage({
			user: req.user,
			tokens: visibleTokens,
			users: listUsers(),
			creatorUsernames: [...creatorNameSet()],
			currentSessionId: req.user.id,
			notice: notices[req.query.ok] || "",
			error: errors[req.query.error] || "",
		}),
	);
});

app.post("/api/admin/tokens/:id/revoke", requireAdmin, sameOrigin, (req, res) => {
	const existing = listAccessTokens({ limit: 500 }).find((item) => item.id === req.params.id);
	if (existing) {
		const owner = getUser(existing.username);
		const own =
			String(existing.username || "").toLowerCase() === req.user.username.toLowerCase();
		if (!own && !(owner && canManageRole(req.user.role, owner.role))) {
			return res.redirect(303, "/admin/tokens?error=notfound");
		}
	}
	const record = revokeAccessToken(req.params.id, "admin");
	if (!record) return res.redirect(303, "/admin/tokens?error=notfound");
	let session = null;
	if (record.sessionId) {
		session = revokeSessionById(record.sessionId, "token-revoked");
		if (session) {
			closeSessionConnections(session.id);
			notifySessionLogout(session.id, "revoked");
		}
	}
	addAudit({
		actor: req.user.username,
		action: "token.revoke",
		target: record.username,
		detail: `token ${record.id}`,
		ip: clientIp(req),
		userAgent: clientUa(req),
	});
	res.redirect(303, "/admin/tokens?ok=revoked");
});

app.get("/admin/minecraft", requireCreator, async (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(minecraftPage({ user: req.user }));
});

app.get("/api/admin/minecraft/data", requireCreator, async (req, res) => {
	const user = String(req.query.user || "").trim().replace(/[^A-Za-z0-9_]/g, "").slice(0, 32);
	const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
	const status = await minecraftStatus();
	const users = await runRemoteMcLog(["users"]);
	let blocks = [];
	let chat = [];
	let commands = [];
	let sessions = [];
	let containers = [];
	if (user) {
		const [b, c, cmd, s, cont] = await Promise.all([
			runRemoteMcLog(["blocks", user, String(limit)]),
			runRemoteMcLog(["chat", user, String(limit)]),
			runRemoteMcLog(["commands", user, String(limit)]),
			runRemoteMcLog(["sessions", user, String(limit)]),
			runRemoteMcLog(["containers", user, String(limit)]),
		]);
		blocks = Array.isArray(b) ? stripLocation(b) : b;
		chat = Array.isArray(c) ? c : c;
		commands = Array.isArray(cmd) ? cmd : cmd;
		sessions = Array.isArray(s) ? stripLocation(s) : s;
		containers = Array.isArray(cont) ? stripLocation(cont) : cont;
	}
	res.json({ status, users, user, blocks, chat, commands, sessions, containers });
});

app.get("/shop", requireAuth, requireCapability("shop.buy", "No tienes permiso para usar la tienda."), (req, res) => {
	const settings = getSettings();
	if (settings.shopEnabled === false) return res.redirect(303, "/");
	const products = listProducts().filter((product) => product.category !== "peliculas");
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopPage({ user: req.user, products, purchases: listPurchases(req.user.username) }));
});

app.get("/shop/p/:token", requireAuth, requireCapability("shop.buy", "No tienes permiso para usar la tienda."), (req, res) => {
	const product = getProductByToken(req.params.token);
	if (!product || product.active === false) {
		return res.status(404).type("html").send(errorPage({ status: 404, title: "Producto no encontrado", message: "Ese producto no existe o no está disponible.", user: req.user }));
	}
	if (product.category === "peliculas") {
		return res.redirect(303, `/shop/peliculas/${encodeURIComponent(productToken(product))}`);
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopProductPage({ user: req.user, product, notice: req.query.ok === "comment" ? "Comentario publicado." : "", error: req.query.error === "empty" ? "Escribe un comentario." : "" }));
});

function subscriptionFeatureStatus(user) {
	const username = user?.username || "";
	return {
		no_ads: {
			active: hasFeature(username, "no_ads"),
			expiresAt: featureExpiresAt(username, "no_ads"),
		},
		live_tv: {
			active: hasFeature(username, "live_tv"),
			expiresAt: featureExpiresAt(username, "live_tv"),
		},
	};
}

app.get("/shop/peliculas", requireAuth, requireCapability("shop.buy", "No tienes permiso para usar la tienda."), (req, res) => {
	const settings = getSettings();
	if (settings.shopEnabled === false) return res.redirect(303, "/");
	const products = listProducts().filter((product) => product.category === "peliculas");
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		shopPlansPage({
			user: req.user,
			products,
			purchases: listPurchases(req.user.username),
			featureStatus: subscriptionFeatureStatus(req.user),
			notice: req.query.ok === "comment" ? "Comentario publicado." : "",
			error: req.query.error === "empty" ? "Escribe un comentario." : "",
		}),
	);
});

app.get("/shop/peliculas/:token", requireAuth, requireCapability("shop.buy", "No tienes permiso para usar la tienda."), (req, res) => {
	const products = listProducts().filter((product) => product.category === "peliculas");
	const product = getProductByToken(req.params.token);
	if (!product || product.active === false || product.category !== "peliculas" || Number(product.subscriptionMonths) <= 0) {
		return res.status(404).type("html").send(errorPage({ status: 404, title: "Plan no encontrado", message: "Ese plan no existe o no está disponible.", user: req.user }));
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopPlanPage({
		user: req.user,
		product,
		products,
		purchases: listPurchases(req.user.username),
		featureStatus: subscriptionFeatureStatus(req.user),
		notice: req.query.ok === "comment" ? "Comentario publicado." : "",
		error: req.query.error === "empty" ? "Escribe un comentario." : "",
	}));
});

app.post("/api/shop/movies/buy", requireAuth, requireCapability("shop.buy", "No tienes permiso para comprar en la tienda."), sameOrigin, (req, res) => {
	const body = req.body || {};
	const movieSlug = String(body.movieSlug || "").trim().slice(0, 160);
	const movieTitle = String(body.movieTitle || "").trim().slice(0, 200);
	if (!movieSlug || !movieTitle) return res.status(400).json({ error: "missing-movie" });
	const product = findMovieIndividualProduct();
	if (!product) return res.status(404).json({ error: "movie_product_missing" });
	const result = createPurchase(product.id, req.user.username, { movieSlug, movieTitle });
	if (result.error) return res.status(400).json({ error: result.error });
	const purchase = result.purchase;
	const seller = product.seller || purchase.seller;
	const dm = createPurchaseDmChannel(req.user.username, seller, `Compra · ${movieTitle}`);
	if (dm.error) return res.status(400).json({ error: dm.error });
	const channel = dm.channel;
	setPurchaseChannel(purchase.id, channel.id);
	purchase.channelId = channel.id;
	const initialText = `Hola, me gustaría comprar «${movieTitle}» (${Number(purchase.price || 0).toFixed(2)} €). ¿Me lo puedes preparar? [[shop:${purchase.id}]]`;
	postChatMessage(req.user.username, initialText, { channelId: channel.id });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true, purchase, channelId: channel.id, redirect: `/chat?channel=${encodeURIComponent(channel.id)}` });
});

app.get("/shop/manage", requireAuth, requireCapability("shop.sell", "No tienes permiso para vender en la tienda."), (req, res) => {
	const mine = listProducts({ includeInactive: true }).filter((product) => product.createdBy === req.user.username || product.seller === req.user.username);
	const errors = { "invalid-seller": "El responsable de ventas no existe." };
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopManagePage({
		user: req.user,
		products: mine,
		purchases: listPurchases(req.user.username),
		users: listUsers(),
		notice: req.query.ok === "created" ? "Producto creado." : "",
		error: errors[req.query.error] || "",
	}));
});

app.post("/api/shop/manage/products", requireAuth, requireCapability("shop.sell", "No tienes permiso para vender en la tienda."), sameOrigin, shopUpload.fields([{ name: "file", maxCount: 1 }, { name: "image", maxCount: 1 }]), (req, res) => {
	const seller = String(req.body?.seller || req.user.username).trim();
	if (req.body?.type === "service" && req.files?.file?.[0]?.path) {
		try { fs.rmSync(req.files.file[0].path, { force: true }); } catch {}
	}
	const result = createProduct(
		{
			title: req.body?.title,
			description: req.body?.description,
			price: req.body?.price,
			category: req.body?.category,
			type: req.body?.type,
			featureKey: req.body?.featureKey,
			subscriptionMonths: req.body?.subscriptionMonths,
			seller,
			createdBy: req.user.username,
			active: req.body?.active,
		},
		req.files?.file?.[0] || null,
		req.files?.image?.[0] || null,
	);
	if (result.error) return res.redirect(303, `/shop/manage?error=${encodeURIComponent(result.error)}`);
	res.redirect(303, "/shop/manage?ok=created");
});

app.post("/api/shop/manage/products/:id/toggle", requireAuth, requireCapability("shop.sell", "No tienes permiso para vender en la tienda."), sameOrigin, (req, res) => {
	const product = getProduct(req.params.id);
	if (!product) return res.redirect(303, "/shop/manage?error=notfound");
	if (product.createdBy !== req.user.username && !hasCapability(req.user, "admin.shop.products.toggle")) {
		return res.redirect(303, "/shop/manage?error=forbidden");
	}
	updateProduct(req.params.id, { active: product.active ? "0" : "1" });
	res.redirect(303, "/shop/manage?ok=toggled");
});

app.post("/api/shop/manage/products/:id/delete", requireAuth, requireCapability("shop.sell", "No tienes permiso para vender en la tienda."), sameOrigin, (req, res) => {
	const product = getProduct(req.params.id);
	if (!product) return res.redirect(303, "/shop/manage?error=notfound");
	if (product.createdBy !== req.user.username && !hasCapability(req.user, "admin.shop.products.delete")) {
		return res.redirect(303, "/shop/manage?error=forbidden");
	}
	deleteProduct(req.params.id);
	res.redirect(303, "/shop/manage?ok=deleted");
});

app.get("/admin/shop", requireAdmin, (req, res) => {
	const errors = { "invalid-seller": "El responsable de ventas no existe." };
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopAdminPage({
		user: req.user,
		products: listProducts({ includeInactive: true }),
		purchases: listPurchases(req.user.username),
		users: listUsers(),
		features: listFeatureUsers("terbium"),
		trials: listTrialUsers("terbium"),
		notice: req.query.ok === "created" ? "Producto creado." : "",
		error: errors[req.query.error] || "",
	}));
});

app.get("/api/shop/products", requireAuth, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ products: listProducts(), purchases: listPurchases(req.user.username) });
});

app.get("/api/shop/products/:id", requireAuth, (req, res) => {
	const product = getProduct(req.params.id);
	if (!product || product.active === false) return res.status(404).json({ error: "notfound" });
	res.set("Cache-Control", "no-store");
	res.json({ product });
});

app.get("/api/shop/products/:id/image", requireAuth, (req, res) => {
	const product = getProduct(req.params.id);
	if (!product || product.active === false) return res.status(404).end();
	const file = productImagePath(product);
	if (!file || !fs.existsSync(file)) return res.status(404).end();
	res.set("Cache-Control", "private, max-age=300");
	res.sendFile(file);
});

app.get("/api/shop/purchases", requireAuth, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({ purchases: listPurchases(req.user.username) });
});

app.get("/api/shop/purchases/:id", requireAuth, (req, res) => {
	const purchase = getPurchase(req.params.id);
	if (!purchase) return res.status(404).json({ error: "notfound" });
	if (String(purchase.buyer).toLowerCase() !== String(req.user.username).toLowerCase() && String(purchase.seller).toLowerCase() !== String(req.user.username).toLowerCase() && !hasCapability(req.user, "admin.shop.purchases")) {
		return res.status(403).json({ error: "forbidden" });
	}
	const product = getProduct(purchase.productId);
	res.set("Cache-Control", "no-store");
	res.json({ purchase: { ...purchase, product } });
});

app.post("/api/shop/buy", requireAuth, requireCapability("shop.buy", "No tienes permiso para comprar en la tienda."), sameOrigin, (req, res) => {
	const productId = String(req.body?.productId || "").trim();
	const product = getProduct(productId);
	if (!product) return res.status(404).json({ error: "notfound" });
	const metadata = {};
	if (product.movieIndividual) {
		metadata.movieSlug = String(req.body?.movieSlug || "").trim().slice(0, 160);
		metadata.movieTitle = String(req.body?.movieTitle || "").trim().slice(0, 200);
		if (!metadata.movieSlug || !metadata.movieTitle) return res.status(400).json({ error: "missing-movie" });
	}
	const result = createPurchase(productId, req.user.username, metadata);
	if (result.error) return res.status(400).json({ error: result.error });
	const purchase = result.purchase;
	const seller = product.seller || purchase.seller;
	const label = metadata.movieTitle
		? `${metadata.movieTitle} (${product.title})`
		: product.title || purchase.productTitle;
	const dm = createPurchaseDmChannel(req.user.username, seller, `Compra · ${metadata.movieTitle || product.title || purchase.productTitle}`);
	if (dm.error) return res.status(400).json({ error: dm.error });
	const channel = dm.channel;
	setPurchaseChannel(purchase.id, channel.id);
	purchase.channelId = channel.id;
	const initialText = `Hola, me gustaría comprar «${label}» por ${Number(purchase.price || 0).toFixed(2)} €. ¿Me lo puedes preparar? [[shop:${purchase.id}]]`;
	postChatMessage(req.user.username, initialText, { channelId: channel.id });
	res.set("Cache-Control", "no-store");
	const wantsJson =
		req.is("application/json") ||
		String(req.get("accept") || "").includes("application/json");
	if (wantsJson) {
		return res.json({ ok: true, purchase, channelId: channel.id });
	}
	res.redirect(303, `/chat?channel=${encodeURIComponent(channel.id)}`);
});

app.post("/api/shop/purchases/:id/pay", requireAuth, sameOrigin, (req, res) => {
	const purchase = getPurchase(req.params.id);
	if (!purchase) return res.status(404).json({ error: "notfound" });
	if (String(purchase.seller).toLowerCase() !== String(req.user.username).toLowerCase() && !hasCapability(req.user, "admin.shop.purchases")) {
		return res.status(403).json({ error: "forbidden" });
	}
	const result = markPaid(req.params.id, req.user.username);
	if (result.error) return res.status(400).json({ error: result.error });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true, purchase: result.purchase });
});

app.post("/api/shop/purchases/:id/cancel", requireAuth, sameOrigin, (req, res) => {
	const purchase = getPurchase(req.params.id);
	if (!purchase) return res.status(404).json({ error: "notfound" });
	const actor = String(req.user.username).toLowerCase();
	const isBuyer = String(purchase.buyer).toLowerCase() === actor;
	const isSeller = String(purchase.seller).toLowerCase() === actor;
	if (!isBuyer && !isSeller && !hasCapability(req.user, "admin.shop.purchases")) {
		return res.status(403).json({ error: "forbidden" });
	}
	const result = cancelPurchase(req.params.id, req.user.username);
	if (result.error) return res.status(400).json({ error: result.error });
	if (purchase.channelId) deleteDmChannel(purchase.channelId);
	res.set("Cache-Control", "no-store");
	res.json({ ok: true });
});

app.post("/api/shop/purchases/:id/deliver", requireAuth, sameOrigin, (req, res) => {
	const purchase = getPurchase(req.params.id);
	if (!purchase) return res.status(404).json({ error: "notfound" });
	if (String(purchase.seller).toLowerCase() !== String(req.user.username).toLowerCase() && !hasCapability(req.user, "admin.shop.purchases")) {
		return res.status(403).json({ error: "forbidden" });
	}
	const result = deliverPurchase(req.params.id, req.user.username, String(req.body?.message || ""));
	if (result.error) return res.status(400).json({ error: result.error });
	const channel = purchase.channelId
		? { id: purchase.channelId }
		: getOrCreateDmChannel(purchase.buyer, purchase.seller).channel;
	const deliveryText = result.downloadToken
		? `Entrega: [[shop-download:${result.downloadToken}]] (${result.deliveryMessage})`
		: `Entrega: ${result.deliveryMessage}`;
	postChatMessage(req.user.username, deliveryText, { channelId: channel.id });
	res.set("Cache-Control", "no-store");
	res.json({ ok: true, purchase: result.purchase, downloadToken: result.downloadToken, deliveryMessage: result.deliveryMessage });
});

app.get("/api/shop/download/:token", requireAuth, requireCapability("shop.download", "No tienes permiso para descargar compras."), (req, res) => {
	const entry = getDownload(req.params.token);
	if (entry.error) {
		const messages = {
			used: "Este enlace ya se ha utilizado.",
			expired: "Este enlace ha caducado.",
			notfound: "Este enlace no es válido.",
			missing: "El archivo ya no está disponible.",
		};
		return res.status(404).type("html").send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Descarga no disponible</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#f4f7fb;font-family:system-ui,sans-serif"><div style="max-width:420px;padding:24px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:#181b22;text-align:center"><h1 style="margin:0 0 8px;font-size:20px">Descarga no disponible</h1><p style="margin:0 0 16px;color:#b8c0cc">${messages[entry.error] || "No se pudo descargar el archivo."}</p><a href="/chat" style="color:#1ed760;font-weight:700;text-decoration:none">Volver al chat</a></div></body></html>`);
	}
	res.set("Cache-Control", "no-store");
	res.download(entry.filePath, entry.fileName, (error) => {
		if (error) return;
		markDownloadUsed(req.params.token);
		const purchase = getPurchase(entry.purchaseId);
		if (purchase) {
			cancelPurchase(purchase.id, purchase.buyer);
			if (purchase.channelId) deleteDmChannel(purchase.channelId);
		}
	});
});

app.post("/api/admin/shop/products", requireAdmin, sameOrigin, shopUpload.fields([{ name: "file", maxCount: 1 }, { name: "image", maxCount: 1 }]), (req, res) => {
	if (req.body?.type === "service" && req.files?.file?.[0]?.path) {
		try { fs.rmSync(req.files.file[0].path, { force: true }); } catch {}
	}
	const result = createProduct(
		{
			title: req.body?.title,
			description: req.body?.description,
			price: req.body?.price,
			category: req.body?.category,
			type: req.body?.type,
			featureKey: req.body?.featureKey,
			subscriptionMonths: req.body?.subscriptionMonths,
			seller: req.body?.seller,
			createdBy: req.user.username,
			active: req.body?.active,
		},
		req.files?.file?.[0] || null,
		req.files?.image?.[0] || null,
	);
	if (result.error) return res.redirect(303, `/admin/shop?error=${encodeURIComponent(result.error)}`);
	res.redirect(303, "/admin/shop?ok=created");
});

app.post("/api/admin/shop/products/:id/toggle", requireAdmin, sameOrigin, (req, res) => {
	const product = getProduct(req.params.id);
	if (!product) return res.redirect(303, "/admin/shop?error=notfound");
	updateProduct(req.params.id, { active: product.active ? "0" : "1" });
	res.redirect(303, "/admin/shop?ok=toggled");
});

app.post("/api/admin/shop/products/:id/delete", requireAdmin, sameOrigin, (req, res) => {
	deleteProduct(req.params.id);
	res.redirect(303, "/admin/shop?ok=deleted");
});

app.post("/api/shop/products/:id/comments", requireAuth, requireCapability("shop.comment", "No tienes permiso para comentar productos."), sameOrigin, (req, res) => {
	const product = getProduct(req.params.id);
	if (product?.category === "peliculas") {
		return res.redirect(303, "/shop/peliculas");
	}
	const result = addComment(req.params.id, req.user.username, req.body?.text);
	const productBase = product?.category === "peliculas" ? "/shop/peliculas" : "/shop/p";
	if (result.error) return res.redirect(303, product ? `${productBase}/${encodeURIComponent(productToken(product))}?error=empty` : "/shop");
	res.redirect(303, product ? `${productBase}/${encodeURIComponent(productToken(product))}?ok=comment` : "/shop");
});

app.get("/admin/shop", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(shopAdminPage({ user: req.user, products: listProducts({ includeInactive: true }), purchases: listPurchases(req.user.username) }));
});

app.get("/admin/appeals", requireStaff, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(appealsAdminPage({ user: req.user, appeals: listAppeals() }));
});

app.post("/api/admin/appeals/:id/reply", requireStaff, sameOrigin, (req, res) => {
	const result = addAppealReply(req.params.id, req.user.username, req.body?.text);
	if (result.error) return res.redirect(303, "/admin/appeals?error=1");
	res.redirect(303, "/admin/appeals?ok=replied");
});

app.post("/api/admin/appeals/:id/status", requireStaff, sameOrigin, (req, res) => {
	const result = setAppealStatus(req.params.id, String(req.body?.status || ""));
	if (result.error) return res.redirect(303, "/admin/appeals?error=1");
	res.redirect(303, "/admin/appeals?ok=status");
});

app.get("/admin/security", requireAdmin, async (req, res) => {
	const includeDismissed = req.query.all === "1";
	const notices = {
		banned: "Bloqueo aplicado.",
		unbanned: "Bloqueo retirado.",
		dismissed: "Alerta descartada.",
		jev: "Evaluación de Jev actualizada.",
	};
	const errors = {
		"invalid-ip": "La IP no es válida.",
		notfound: "Esa IP o alerta ya no existe.",
		forbidden: "No puedes bloquear esa cuenta.",
		"self-ban": "No puedes banear tu propio dispositivo, usuario o IP actual.",
		jev: "No se pudo actualizar la evaluación de Jev.",
	};
	touchQuarantineView();
	const rawAlerts = listSecurityAlerts({ includeDismissed });
	const evaluated = await evaluateSecurityAlerts(rawAlerts);
	// El creator queda fuera de detecciones, alertas y clasificaciones Jev.
	const creatorHidden = creatorNameSet();
	const hiddenReviewUsers = [...creatorHidden];
	const visibleAlerts = creatorHidden
		? evaluated.alerts
				.filter((alert) => !creatorHidden.has(String(alert.username || "").toLowerCase()))
				.map((alert) => ({
					...alert,
					events: Array.isArray(alert.events)
						? alert.events.filter(
								(event) => !creatorHidden.has(String(event.username || "").toLowerCase()),
							)
						: alert.events,
				}))
		: evaluated.alerts;
	const visibleBans = creatorHidden
		? listBans().filter(
				(ban) =>
					!(ban.type === "user" && creatorHidden.has(String(ban.value || "").toLowerCase())) &&
					!creatorHidden.has(String(ban.by || "").toLowerCase()) &&
					!creatorHidden.has(String(ban.username || "").toLowerCase()),
			)
		: listBans();
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		securityPage({
			user: req.user,
			alerts: visibleAlerts,
			jevStatus: evaluated.status,
			jevFailures: evaluated.failures,
			userReview: getUserReviewSummary({ hideUsernames: hiddenReviewUsers }),
			bans: visibleBans,
			summary: securitySummary(),
			currentIp: clientIp(req),
			currentDevice: req._deviceId || "",
			quarantineAttempts: hideCreatorData(
				req,
				listAudit({ action: "quarantine.attempt", limit: 20 }),
				(e) => e.actor,
			),
			includeDismissed,
			creatorUsernames: hiddenReviewUsers,
			notice: notices[req.query.ok] || "",
			error: errors[req.query.error] || "",
		}),
	);
});

app.get("/admin/security/review", requireAdmin, (req, res) => {
	const { date, availableDates, day } = getUserReviewDay(
		String(req.query.date || ""),
	);
	// El creator no se revisa ni aparece en la revisión con Jev.
	const hidden = creatorNameSet();
	if (day?.users) {
		for (const name of Object.keys(day.users)) {
			if (hidden.has(String(name).toLowerCase())) delete day.users[name];
		}
		const visibleEntries = Object.values(day.users);
		day.total = visibleEntries.length;
		day.completed = visibleEntries.filter((entry) => entry?.status === "ok").length;
		day.failed = visibleEntries.filter((entry) => entry?.status !== "ok").length;
	}
	const notices = {
		reviewed: "Revisión con Jev completada.",
	};
	const errors = {
		"missing-key": "Falta OPENCODE_API_KEY; no se pudo ejecutar la revisión.",
		notfound: "Ese usuario no existe.",
		"test-user": "Las cuentas de prueba no se revisan con Jev.",
		"creator-excluded": "El creador no se revisa ni se clasifica con Jev.",
		busy: "Ya se está revisando ese usuario.",
		run: "No se pudo completar la revisión con Jev.",
	};
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		userReviewPage({
			user: req.user,
			date,
			availableDates,
			day,
			status: getUserReviewStatus(),
			users: listUsers().filter(
				(entry) => !entry.testUser && entry.role !== "creator",
			),
			notice: notices[req.query.ok] || "",
			error: errors[req.query.error] || "",
		}),
	);
});

app.post("/api/admin/security/review/run", requireAdmin, sameOrigin, async (req, res) => {
	const username = String(req.body.username || "").trim();
	if (!username) return res.redirect(303, "/admin/security/review?error=notfound");
	try {
		const result = await runUserReview(username, { requesterRole: req.user.role });
		if (result.ok) {
			audit(
				req,
				"security.user-review.run",
				result.username,
				`Jev 1.14 · ${result.entry?.verdict || "ok"}`,
			);
			return res.redirect(303, "/admin/security/review?ok=reviewed");
		}
		const code =
			result.error === "missing-key" ||
			result.error === "notfound" ||
			result.error === "test-user" ||
			result.error === "busy" ||
			result.error === "forbidden" ||
			result.error === "creator-excluded"
				? result.error
				: "run";
		if (result.error !== "missing-key") {
			audit(
				req,
				"security.user-review.run",
				result.username || username,
				`Error: ${String(result.message || result.error || "desconocido").slice(0, 120)}`,
			);
		}
		return res.redirect(303, `/admin/security/review?error=${code}`);
	} catch (error) {
		console.error("Revisión de usuario con Jev:", error?.message || error);
		return res.redirect(303, "/admin/security/review?error=run");
	}
});

app.get("/admin/security/alerts/:id", requireAdmin, async (req, res) => {
	const alert = listSecurityAlerts({ includeDismissed: true, limit: 1000 }).find(
		(item) => item.id === req.params.id,
	);
	if (!alert) return res.redirect(303, "/admin/security?error=notfound");
	if (
		req.user.role !== "creator" &&
		creatorNameSet().has(String(alert.username || "").toLowerCase())
	) {
		return res.redirect(303, "/admin/security?error=notfound");
	}
	const evaluated = await evaluateSecurityAlerts([alert], {
		evaluateDismissed: true,
	});
	const notices = { jev: "Evaluación de Jev actualizada." };
	const errors = { jev: "No se pudo actualizar la evaluación de Jev." };
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		securityAlertPage({
			user: req.user,
			alert: evaluated.alerts[0],
			jevStatus: evaluated.status,
			notice: notices[req.query.ok] || "",
			error: errors[req.query.error] || "",
		}),
	);
});

app.post("/api/admin/security/ban", requireAdmin, sameOrigin, (req, res) => {
	const type = ["ip", "device", "user"].includes(String(req.body.type))
		? String(req.body.type)
		: "device";
	const target = String(req.body.target || req.body.ip || "").trim();
	if (type === "ip" && target === clientIp(req)) {
		return res.redirect(303, "/admin/security?error=self-ban");
	}
	if (type === "device" && target === req._deviceId) {
		return res.redirect(303, "/admin/security?error=self-ban");
	}
	if (type === "user" && target.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/admin/security?error=self-ban");
	}
	if (type === "user" && !getUser(target)) {
		return res.redirect(303, "/admin/security?error=notfound");
	}
	if (type === "user") {
		const targetUser = getUser(target);
		// Un admin no-creator no puede banear al creator ni a otro admin.
		if (!canManageRole(req.user.role, targetUser.role)) {
			return res.redirect(303, "/admin/security?error=forbidden");
		}
	}
	const alert =
		type === "device" && req.body.alert
			? listSecurityAlerts({ includeDismissed: true, limit: 1000 }).find(
					(item) => item.id === String(req.body.alert),
				)
			: null;
	const result = banTarget(type, target, {
		by: req.user.username,
		reason: String(req.body.reason || "").slice(0, 200),
		alertId: String(req.body.alert || ""),
		kind: String(req.body.kind || (type === "user" ? "user" : "")),
		ip: type === "device" ? alert?.ip || "" : "",
		username: type === "device" ? alert?.username || "" : "",
	});
	if (result.error) return res.redirect(303, `/admin/security?error=${result.error}`);
	if (type === "user") {
		unsubscribeAllPush(target);
		destroySessionsOf(target);
		closeUserConnections(target);
		notifyUserLogout(target, "banned");
	}
	if (type === "device") {
		closeConnectionsForDevice(target.toLowerCase());
		stopScreenWatchesForUser(alert?.username || "", "banned");
		if (alert?.username) {
			unsubscribeDevicePush({ deviceId: target.toLowerCase(), username: alert.username });
		}
	}
	if (type === "ip") {
		closeConnectionsForIp(target);
	}
	audit(req, "security.ban", `${type}:${target}`, String(req.body.reason || "").slice(0, 200));
	res.redirect(303, "/admin/security?ok=banned");
});

app.post("/api/admin/security/unban", requireAdmin, sameOrigin, (req, res) => {
	const key = String(req.body.key || req.body.ip || "").trim();
	const result = key.includes(":") ? unbanTarget(key) : unbanTarget(`ip:${key}`);
	if (result.error) return res.redirect(303, `/admin/security?error=${result.error}`);
	audit(req, "security.unban", key);
	res.redirect(303, "/admin/security?ok=unbanned");
});

app.post("/api/admin/security/dismiss", requireAdmin, sameOrigin, (req, res) => {
	const result = dismissAlert(String(req.body.id || ""));
	if (result.error) return res.redirect(303, `/admin/security?error=${result.error}`);
	audit(req, "security.dismiss", String(req.body.id || ""));
	res.redirect(303, "/admin/security?ok=dismissed");
});

app.post("/api/admin/security/jev/refresh", requireAdmin, sameOrigin, async (req, res) => {
	const alertId = String(req.body.id || "").trim();
	if (alertId) {
		const alert = listSecurityAlerts({ includeDismissed: true, limit: 1000 }).find(
			(item) => item.id === alertId,
		);
		if (!alert) return res.redirect(303, "/admin/security?error=notfound");
		const result = await evaluateSecurityAlerts([alert], {
			force: true,
			evaluateDismissed: true,
		});
		audit(req, "security.jev.refresh", alertId);
		const outcome = result.failures.length ? "error" : "ok";
		return res.redirect(
			303,
			`/admin/security/alerts/${encodeURIComponent(alertId)}?${outcome}=jev`,
		);
	}
	const alerts = listSecurityAlerts({ includeDismissed: false });
	const result = await evaluateSecurityAlerts(alerts, { force: true });
	audit(req, "security.jev.refresh", "", `${alerts.length} alertas`);
	const outcome = result.failures.length ? "error" : "ok";
	return res.redirect(303, `/admin/security?${outcome}=jev`);
});

function monitorSnapshot(req) {
	const now = Date.now();
	const onlineSet = new Set(liveOnlineUsers(now).map((name) => name.toLowerCase()));
	const sessions = hideCreatorData(req, listSessions(), (session) => session.username);
	const users = hideCreatorData(req, listUsers(), (entry) => entry.username);
	const userMap = new Map(users.map((entry) => [entry.username.toLowerCase(), entry]));
	const activity = hideCreatorData(req, getActivity({ limit: 1000 }), (entry) => entry.username);
	const latest = new Map();
	for (const entry of activity) {
		const key = String(entry.username || "").toLowerCase();
		if (!latest.has(key)) latest.set(key, entry);
	}
	const wisp = hideCreatorData(
		req,
		trafficSnapshot().wisp.streams,
		(stream) => stream.username,
	);
	const entries = new Map();
	for (const session of sessions) {
		const key = String(session.username || "").toLowerCase();
		let entry = entries.get(key);
		if (!entry) {
			const details = userMap.get(key) || {};
			entry = {
				username: details.username || session.username,
				role: details.role || session.role || "user",
				icon: details.icon || null,
				ips: new Set(),
				sessions: 0,
				lastSeenAt: session.lastSeenAt,
				lastActiveAt: session.lastActiveAt || session.lastSeenAt,
				createdAt: session.createdAt,
				userAgent: session.userAgent,
				streams: [],
			};
			entries.set(key, entry);
		}
		entry.sessions += 1;
		if (session.ip) entry.ips.add(session.ip);
		if (new Date(session.lastSeenAt) > new Date(entry.lastSeenAt)) {
			entry.lastSeenAt = session.lastSeenAt;
			entry.userAgent = session.userAgent;
		}
		if (new Date(session.lastActiveAt || session.lastSeenAt) > new Date(entry.lastActiveAt)) {
			entry.lastActiveAt = session.lastActiveAt || session.lastSeenAt;
		}
	}
	for (const stream of wisp) {
		const entry = entries.get(String(stream.username || "").toLowerCase());
		if (!entry) continue;
		entry.streams.push({
			host: stream.host,
			port: stream.port,
			bytes: (stream.bytesIn || 0) + (stream.bytesOut || 0),
		});
	}
	const resultUsers = [...entries.values()].map((entry) => {
		const current = latest.get(String(entry.username).toLowerCase()) || null;
		return {
			username: entry.username,
			role: entry.role,
			icon: entry.icon,
			canKick:
				String(entry.username).toLowerCase() !== String(req.user.username).toLowerCase() &&
				canManageRole(req.user.role, entry.role),
			online: onlineSet.has(String(entry.username).toLowerCase()),
			ips: [...entry.ips].filter(Boolean).slice(0, 4),
			sessions: entry.sessions,
			lastSeenAt: entry.lastSeenAt,
			lastActiveAt: entry.lastActiveAt,
			createdAt: entry.createdAt,
			userAgent: entry.userAgent,
			streams: entry.streams
				.sort((a, b) => b.bytes - a.bytes)
				.slice(0, 8),
			current: current
				? {
						url: current.url || "",
						query: current.query || "",
						game: current.game || "",
						gameId: current.gameId || "",
						at: current.at,
					}
				: null,
		};
	}).sort((a, b) => Number(b.online) - Number(a.online) || new Date(b.lastActiveAt) - new Date(a.lastActiveAt));
	const recent = activity
		.filter((entry) => now - new Date(entry.at).getTime() <= 24 * 60 * 60 * 1000)
		.slice(0, 80)
		.map((entry) => ({
			username: entry.username,
			url: entry.url || "",
			query: entry.query || "",
			game: entry.game || "",
			gameId: entry.gameId || "",
			at: entry.at,
		}));
	const liveSessionIds = new Set();
	for (const set of sessionStreams.values()) {
		for (const entry of set) {
			if (entry.sessionId) liveSessionIds.add(entry.sessionId);
		}
	}
	let activeSessions = liveSessionIds.size;
	for (const entry of resultUsers) {
		if (entry.online && !sessionStreams.has(String(entry.username).toLowerCase())) {
			activeSessions += 1;
		}
	}
	return {
		generatedAt: new Date(now).toISOString(),
		stats: {
			online: resultUsers.filter((entry) => entry.online).length,
			sessions: activeSessions,
			streams: wisp.length,
			recent: recent.length,
		},
		users: resultUsers,
		recent,
	};
}

app.get("/admin/monitor", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		monitorPage({
			user: req.user,
			snapshot: monitorSnapshot(req),
			creatorUsernames: [...creatorNameSet()],
		}),
	);
});

app.get("/api/admin/monitor", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json(monitorSnapshot(req));
});

// Vigilancia en directo: el servidor empuja la instantánea cada segundo por
// SSE a las pestañas de administración que la tienen abierta.
const monitorStreams = new Set();

function writeMonitorStream(entry, data) {
	try {
		if (entry.res.writableEnded || entry.res.destroyed) throw new Error("closed");
		entry.res.write(`event: monitor\ndata: ${JSON.stringify(data)}\n\n`);
	} catch {
		monitorStreams.delete(entry);
		try {
			entry.res.end();
		} catch {}
	}
}

app.get("/api/admin/monitor/stream", requireAdmin, (req, res) => {
	res.status(200).set({
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache, no-store, must-revalidate",
		Connection: "keep-alive",
		"X-Accel-Buffering": "no",
	});
	if (typeof res.flushHeaders === "function") res.flushHeaders();
	res.write("retry: 2000\n\n");
	const entry = { req, res };
	monitorStreams.add(entry);
	writeMonitorStream(entry, monitorSnapshot(req));
	const cleanup = () => monitorStreams.delete(entry);
	req.on("close", cleanup);
	res.on("close", cleanup);
});

setInterval(() => {
	if (!monitorStreams.size) return;
	for (const entry of [...monitorStreams]) {
		try {
			writeMonitorStream(entry, monitorSnapshot(entry.req));
		} catch {
			monitorStreams.delete(entry);
		}
	}
}, 1000).unref();

function visibleTrafficSnapshot(req) {
	const snapshot = trafficSnapshot();
	if (req.user.role === "creator") return snapshot;
	const creators = creatorNameSet();
	const hidden = (name) => creators.has(String(name || "").toLowerCase());
	const out = { ...snapshot };
	if (snapshot.http && Array.isArray(snapshot.http.recent)) {
		out.http = {
			...snapshot.http,
			recent: snapshot.http.recent.filter(
				(event) => !hidden(event.user || event.username),
			),
		};
	}
	if (snapshot.wisp) {
		out.wisp = {
			...snapshot.wisp,
			streams: (snapshot.wisp.streams || []).filter((stream) => !hidden(stream.username)),
			hosts: (snapshot.wisp.hosts || []).map((host) => ({
				...host,
				users: (host.users || []).filter((name) => !hidden(name)),
			})),
			users: (snapshot.wisp.users || []).filter((entry) => !hidden(entry.username)),
		};
	}
	return out;
}

app.get("/admin/traffic", requireAdmin, (req, res) => {
	const snapshot = visibleTrafficSnapshot(req);
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		trafficPage({
			user: req.user,
			snapshot,
			sessions: sessionCount(),
			security: securitySummary(),
			creatorUsernames: [...creatorNameSet()],
		}),
	);
});

app.get("/api/admin/traffic", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.json({
		...visibleTrafficSnapshot(req),
		sessions: sessionCount(),
		security: securitySummary(),
	});
});

app.get("/admin/requests", requireStaff, (req, res) => {
	const status = ["pending", "approved", "denied"].includes(String(req.query.status))
		? String(req.query.status)
		: "pending";
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		requestsPage({
			user: req.user,
			requests: hideCreatorData(req, listRequests({ status }), (r) => r.username),
			status,
			canManage:
				hasCapability(req.user, "admin.requests.approve") ||
				hasCapability(req.user, "admin.requests.deny"),
		}),
	);
});

app.post("/api/admin/requests/:id/approve", requireStaff, sameOrigin, (req, res) => {
	const request = listRequests().find((r) => r.id === req.params.id);
	if (!request) return res.redirect(303, "/admin/requests?error=notfound");
	if (getUser(request.username)?.role === "creator" && req.user.role !== "creator") {
		return res.redirect(303, "/admin/requests?error=forbidden");
	}
	const result = resolveRequest(request.id, "approved", req.user.username);
	if (result.error) return res.redirect(303, "/admin/requests?error=notfound");
	addUnblockOverride(request.username, request.host);
	closeUserConnections(request.username);
	audit(req, "request.approve", request.username, request.host);
	res.redirect(303, "/admin/requests?status=pending");
});

app.post("/api/admin/requests/:id/deny", requireStaff, sameOrigin, (req, res) => {
	const request = listRequests().find((r) => r.id === req.params.id);
	if (!request) return res.redirect(303, "/admin/requests?error=notfound");
	if (getUser(request.username)?.role === "creator" && req.user.role !== "creator") {
		return res.redirect(303, "/admin/requests?error=forbidden");
	}
	resolveRequest(request.id, "denied", req.user.username);
	audit(req, "request.deny", request.username, request.host);
	res.redirect(303, "/admin/requests?status=pending");
});

app.get("/admin/sessions", requireStaff, (req, res) => {
	const users = listUsers().filter(
		(u) => req.user.role === "creator" || u.role !== "creator",
	);
	const wanted = String(req.query.user || "");
	const filter = users.some(
		(u) => u.username.toLowerCase() === wanted.toLowerCase(),
	)
		? wanted
		: "";
	const sessions = hideCreatorData(req, listSessions(), (s) => s.username)
		.filter((s) => !filter || s.username.toLowerCase() === filter.toLowerCase())
		.map((session) => ({
			...session,
			canRevoke:
				session.id !== req.user.id &&
				canManageUser(req, getUser(session.username), { allowSelf: true }),
		}));
	const notice =
		req.query.ok === "revoked"
			? "Sesión cerrada."
			: req.query.ok === "logout"
				? "Usuario expulsado: sesiones y pestañas cerradas al instante."
				: "";
	const error = ADMIN_ERRORS[req.query.error] || "";
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		sessionsPage({ user: req.user, users, sessions, filter, currentId: req.user.id, notice, error }),
	);
});

app.post("/api/admin/sessions/:id/revoke", requireStaff, sameOrigin, (req, res) => {
	const info = listSessions().find((s) => s.id === req.params.id);
	if (!info) return res.redirect(303, "/admin/sessions?error=notfound");
	const targetUser = getUser(info.username);
	if (!canManageUser(req, targetUser, { allowSelf: true })) {
		return res.redirect(303, "/admin/sessions?error=forbidden");
	}
	const session = revokeSessionById(req.params.id);
	if (!session) return res.redirect(303, "/admin/sessions?error=notfound");
	audit(req, "session.revoke", session.username, `sesión ${session.id}`);
	closeSessionConnections(session.id);
	notifySessionLogout(session.id, "revoked");
	if (sessionsForUser(session.username).length === 0) {
		stopScreenWatchesForUser(session.username, "revoked");
	}
	if (req.params.id === req.user.id) {
		res.setHeader("Set-Cookie", clearSessionCookie(req));
		return res.redirect(303, "/login");
	}
	res.redirect(303, "/admin/sessions?ok=revoked");
});

app.get("/admin/activity", requireStaff, (req, res) => {
	const users = listUsers().filter(
		(u) => req.user.role === "creator" || u.role !== "creator",
	);
	const wanted = String(req.query.user || "");
	const filter = users.some(
		(u) => u.username.toLowerCase() === wanted.toLowerCase(),
	)
		? wanted
		: "";
	const notice =
		req.query.ok === "cleared"
			? "Historial vaciado."
			: req.query.ok === "deleted"
				? "Entrada eliminada."
				: "";
	const error =
		req.query.error === "forbidden"
			? "No puedes borrar el historial de administradores, del creador ni el tuyo propio."
			: req.query.error === "notfound"
				? "Esa entrada ya no existe."
				: "";
	const search = String(req.query.q || "").trim().slice(0, 200);
	const settings = getSettings();
	const counts = activityCounts();
	if (req.user.role !== "creator") {
		const creators = creatorNameSet();
		for (const username of Object.keys(counts)) {
			if (creators.has(username.toLowerCase())) delete counts[username];
		}
	}
	let matchedUsers = search ? activityUsersForSearch({ search }) : [];
	if (req.user.role !== "creator") {
		const creators = creatorNameSet();
		matchedUsers = matchedUsers.filter(
			(entry) => !creators.has(String(entry.username || "").toLowerCase()),
		);
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		activityPage({
			user: req.user,
			users,
			counts,
			activity: hideCreatorData(
				req,
				getActivity({ username: filter, search, limit: 500 }),
				(e) => e.username,
			),
			filter,
			search,
			matchedUsers,
			notice,
			retention: settings.activityPerUser,
			activityEnabled: settings.activityEnabled,
			canManage:
				hasCapability(req.user, "admin.activity.delete") ||
				hasCapability(req.user, "admin.activity.clear"),
			protectedHistory:
				req.user.role === "creator"
					? []
					: listUsers()
							.filter(
								(u) =>
									isAdminRole(u) ||
									String(u.username).toLowerCase() === String(req.user.username).toLowerCase(),
							)
							.map((u) => u.username),
			notice,
			error,
		}),
	);
});

app.post("/api/admin/activity/:id/delete", requireAdmin, sameOrigin, (req, res) => {
	const entry = getActivityById(String(req.params.id || ""));
	const wanted = String(req.body.user || "").trim();
	const suffix = wanted ? `&user=${encodeURIComponent(wanted)}` : "";
	if (!entry) return res.redirect(303, `/admin/activity?error=notfound${suffix}`);
	const entryUser = getUser(entry.username);
	const protectedFromAdmin =
		req.user.role !== "creator" &&
		(entryUser
			? isAdminRole(entryUser) ||
				String(entryUser.username).toLowerCase() === String(req.user.username).toLowerCase()
			: false);
	if (protectedFromAdmin) {
		return res.redirect(303, `/admin/activity?error=forbidden${suffix}`);
	}
	const result = deleteActivity(entry.username, entry.id);
	if (result.error) return res.redirect(303, `/admin/activity?error=notfound${suffix}`);
	audit(req, "activity.delete", entry.username, entry.url || entry.query || entry.id);
	res.redirect(303, `/admin/activity?ok=deleted${suffix}`);
});

app.post("/api/admin/activity/clear", requireAdmin, sameOrigin, (req, res) => {
	const wanted = String(req.body.user || "").trim();
	const target = wanted ? getUser(wanted) : null;
	if (target && req.user.role !== "creator") {
		const isSelf =
			String(target.username).toLowerCase() === String(req.user.username).toLowerCase();
		if (isSelf || isAdminRole(target)) {
			return res.redirect(
				303,
				`/admin/activity?error=forbidden&user=${encodeURIComponent(target.username)}`,
			);
		}
	}
	if (target) {
		clearActivity(target.username);
	} else if (req.user.role === "creator") {
		clearActivity();
	} else {
		const keep = new Set(creatorNameSet());
		keep.add(String(req.user.username).toLowerCase());
		for (const entry of listUsers()) {
			if (isAdminRole(entry)) keep.add(String(entry.username).toLowerCase());
		}
		clearActivityExcept([...keep]);
	}
	audit(
		req,
		"activity.clear",
		target ? target.username : "",
		target
			? "historial del usuario"
			: req.user.role === "creator"
				? "todo el historial"
				: "historial de usuarios (sin administradores)",
	);
	const suffix = target ? `&user=${encodeURIComponent(target.username)}` : "";
	res.redirect(303, `/admin/activity?ok=cleared${suffix}`);
});

app.get("/admin/users.csv", requireAdmin, (req, res) => {
	const csvEscape = (value) => {
		let text = String(value ?? "");
		if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
		return `"${text.replaceAll('"', '""')}"`;
	};
	const users = hideCreatorData(req, listUsers(), (entry) => entry.username);
	const lines = [
		"usuario,roles,rol_principal,grupo,reglas_grupo,bloqueado,bloqueado_hasta,cambio_obligatorio,creado,ultimo_login,idioma",
	];
	for (const entry of users) {
		lines.push(
			[
				entry.username,
				(entry.roles || [entry.role]).join(" "),
				entry.role,
				getGroup(entry.group)?.name || "",
				entry.groupRules === false ? "no" : "si",
				entry.blocked ? "si" : "no",
				entry.blockedUntil || "",
				entry.mustChangePassword ? "si" : "no",
				entry.createdAt || "",
				entry.lastLoginAt || "",
				entry.lang || "",
			]
				.map(csvEscape)
				.join(","),
		);
	}
	audit(req, "users.export", "", "CSV");
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		`attachment; filename="usuarios-${new Date().toISOString().slice(0, 10)}.csv"`,
	);
	res.send(lines.join("\n"));
});

app.get("/admin/activity.csv", requireAdmin, sameSiteRequest, (req, res) => {
	const wanted = String(req.query.user || "").trim();
	const search = String(req.query.q || "").trim().slice(0, 200);
	const target = wanted ? getUser(wanted) : null;
	if (target?.role === "creator" && req.user.role !== "creator") {
		return res.status(403).type("text/plain").send("No autorizado.");
	}
	const rows = hideCreatorData(
		req,
		getActivity({
			username: target ? target.username : "",
			search,
			limit: 10000,
		}),
		(e) => e.username,
	);
	const csvEscape = (value) => {
		let text = String(value ?? "");
		if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
		return `"${text.replaceAll('"', '""')}"`;
	};
	const lines = ["fecha,usuario,busqueda,url,juego"];
	for (const entry of rows) {
		lines.push(
			[entry.at, entry.username, entry.query, entry.url, entry.game || ""]
				.map(csvEscape)
				.join(","),
		);
	}
	audit(req, "activity.export", target ? target.username : "", "CSV");
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		`attachment; filename="actividad-${new Date().toISOString().slice(0, 10)}.csv"`,
	);
	res.send(lines.join("\n"));
});

app.post("/api/admin/maintenance", requireAdmin, sameOrigin, (req, res) => {
	const enabled = String(req.body.enabled) === "1";
	const result = saveSettings({ maintenanceMode: enabled });
	if (result.error) return res.status(400).type("text/plain").send(result.error);
	if (enabled) closeNonAdminConnections();
	audit(req, enabled ? "maintenance.enable" : "maintenance.disable");
	res.redirect(303, safeNext(req.body.next || "/admin/overview"));
});

app.post("/api/admin/quarantine", requireAdmin, sameOrigin, (req, res) => {
	const enabled = String(req.body.enabled) === "1";
	const result = saveSettings({
		quarantineMode: enabled,
		quarantineMessage: req.body.message,
	});
	if (result.error) return res.status(400).type("text/plain").send(result.error);
	if (enabled) closeNonAdminConnections();
	audit(req, enabled ? "quarantine.enable" : "quarantine.disable");
	const next = safeNext(req.body.next || "/admin");
	res.redirect(303, next);
});

app.get("/admin/stats", requireStaff, (req, res) => {
	const activity = hideCreatorData(req, exportActivity(), (e) => e.username);
	const hostCounts = new Map();
	const userCounts = new Map();
	for (const entry of activity) {
		if (entry.username) userCounts.set(entry.username, (userCounts.get(entry.username) || 0) + 1);
		if (!entry.url) continue;
		try {
			const host = new URL(entry.url).hostname;
			hostCounts.set(host, (hostCounts.get(host) || 0) + 1);
		} catch {}
	}
	const topHosts = [...hostCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 10);
	const byUser = [...userCounts.entries()].sort((a, b) => b[1] - a[1]);
	const failCounts = new Map();
	for (const event of hideCreatorData(req, exportAudit(), (e) => e.actor)) {
		if (!["login.fail", "login.rate", "login.blocked", "login.quarantine"].includes(event.action)) continue;
		failCounts.set(event.actor, (failCounts.get(event.actor) || 0) + 1);
	}
	const failed = [...failCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		statsPage({
			user: req.user,
			topHosts,
			byUser,
			failed,
			categories: categoryStats(),
		}),
	);
});

app.get("/admin/schedules", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		schedulesPage({
			user: req.user,
			jobs: listSchedules(),
			notice:
				req.query.ok === "created"
					? "Programación creada."
					: req.query.ok === "deleted"
						? "Programación eliminada."
						: "",
			error:
				req.query.error === "invalid-range"
					? "La fecha de fin debe ser posterior a la de inicio."
					: req.query.error === "limit"
						? "Hay demasiadas programaciones."
						: "",
		}),
	);
});

app.post("/api/admin/schedules", requireAdmin, sameOrigin, (req, res) => {
	const result = addSchedule({
		type: req.body.type,
		start: req.body.start,
		end: req.body.end,
		message: req.body.message,
		by: req.user.username,
	});
	if (result.error) return res.redirect(303, `/admin/schedules?error=${result.error}`);
	audit(
		req,
		`${result.job.type}.schedule.create`,
		result.job.id,
		`${result.job.start} → ${result.job.end}`,
	);
	res.redirect(303, "/admin/schedules?ok=created");
});

app.post("/api/admin/schedules/:id/delete", requireAdmin, sameOrigin, (req, res) => {
	const result = deleteSchedule(req.params.id);
	if (result.error) return res.redirect(303, `/admin/schedules?error=${result.error}`);
	audit(req, "schedule.delete", req.params.id);
	res.redirect(303, "/admin/schedules?ok=deleted");
});

app.get("/admin/templates", requireAdmin, (req, res) => {
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		templatesPage({
			user: req.user,
			blockTemplates: listTemplates("block"),
			notesTemplates: listTemplates("notes"),
			notice: req.query.ok === "created" ? "Plantilla creada." : req.query.ok === "deleted" ? "Plantilla eliminada." : "",
			error: req.query.error === "empty" ? "La etiqueta y el texto son obligatorios." : "",
		}),
	);
});

app.post("/api/admin/templates", requireAdmin, sameOrigin, (req, res) => {
	const kind = req.body.kind === "notes" ? "notes" : "block";
	const result = addTemplate(kind, { label: req.body.label, text: req.body.text });
	if (result.error) return res.redirect(303, `/admin/templates?error=${result.error}`);
	audit(req, "template.create", result.template.label, kind);
	res.redirect(303, "/admin/templates?ok=created");
});

app.post("/api/admin/templates/:id/delete", requireAdmin, sameOrigin, (req, res) => {
	const kind = req.body.kind === "notes" ? "notes" : "block";
	const result = deleteTemplate(kind, req.params.id);
	if (result.error) return res.redirect(303, `/admin/templates?error=${result.error}`);
	audit(req, "template.delete", req.params.id, kind);
	res.redirect(303, "/admin/templates?ok=deleted");
});

app.post("/api/admin/adblock/update", requireAdmin, sameOrigin, async (req, res) => {
	const result = await updateBlocklist({ force: true });
	audit(
		req,
		"adblock.update",
		"",
		result.ok ? `${result.count} dominios` : result.error || "error",
	);
	if (result.error) {
		return res.redirect(
			303,
			`/admin/settings?error=${encodeURIComponent("No se pudo actualizar la lista de anuncios.")}`,
		);
	}
	res.redirect(303, "/admin/settings?ok=adblock");
});

app.get("/admin/usage", requireAdmin, (req, res) => {
	const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
	const snapshot = usageSnapshot({ days });
	if (req.user.role !== "creator") {
		const creators = creatorNameSet();
		snapshot.users = snapshot.users.filter((u) => !creators.has(String(u.username).toLowerCase()));
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		usagePage({
			user: req.user,
			snapshot,
			days,
			notice: req.query.ok === "cleared" ? "Datos de uso borrados." : "",
			error: req.query.error || "",
		}),
	);
});

app.get("/admin/settings", requireAdmin, (req, res) => {
	const notice = ADMIN_OK[req.query.ok] || "";
	const error = req.query.error ? String(req.query.error) : "";
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		settingsPage({
			user: req.user,
			settings: getSettings(),
			supportAi: supportAiStatus(),
			notice,
			error,
		}),
	);
});

app.post("/api/admin/settings", requireAdmin, sameOrigin, async (req, res) => {
	const arr = (value) => (Array.isArray(value) ? value : value ? [value] : []);
	const has = (name) => Object.prototype.hasOwnProperty.call(req.body, name);
	const flag = (name) => req.body[name] === "on" || req.body[name] === "1";
	const labels = arr(req.body.linkLabel);
	const urls = arr(req.body.linkUrl);
	const icons = arr(req.body.linkIcon);
	const quickLinks =
		has("linkLabel") || has("linkUrl") || has("linkIcon")
			? labels
					.map((label, i) => ({
						label,
						url: urls[i] || "",
						icon: icons[i] || "",
					}))
					.filter((link) => String(link.label).trim() || String(link.url).trim())
			: undefined;
	const categories = has("categories")
		? Array.isArray(req.body.categories)
			? req.body.categories
			: req.body.categories
				? [req.body.categories]
				: []
		: undefined;
	const categoryMessages =
		has("categoryMessageAdult") ||
		has("categoryMessageGambling") ||
		has("categoryMessageSocial")
			? {
					adult: req.body.categoryMessageAdult,
					gambling: req.body.categoryMessageGambling,
					social: req.body.categoryMessageSocial,
				}
			: undefined;

	const wasMaintenance = getSettings().maintenanceMode;
	const wasQuarantine = getSettings().quarantineMode;
	const wasSessionHours = Number(getSettings().sessionHours) || 0;
	const wasProxyAllowStaffBrowsing = !!getSettings().proxyAllowStaffBrowsing;
	const wasRequireMfaForStaff = !!getSettings().requireMfaForStaff;
	const oldCategories = JSON.stringify(getSettings().categories || []);
	const oldBlocked = JSON.stringify({
		mode: getSettings().accessMode,
		blocked: getSettings().blockedSites || [],
		allowed: getSettings().allowedSites || [],
	});
	const payload = {
		sessionHours: req.body.sessionHours,
		maxSessionsPerUser: req.body.maxSessionsPerUser,
		sessionIdleHours: req.body.sessionIdleHours,
		maxLoginAttempts: req.body.maxLoginAttempts,
		loginAttemptsPerMinute: req.body.loginAttemptsPerMinute,
		lockoutMinutes: req.body.lockoutMinutes,
		activityEnabled: flag("activityEnabled"),
		activityPerUser: req.body.activityPerUser,
		activityTotal: req.body.activityTotal,
		usageAnalytics: flag("usageAnalytics"),
		chatEnabled: flag("chatEnabled"),
		pushEnabled: flag("pushEnabled"),
		chatShowOnline: flag("chatShowOnline"),
		chatAllowUserDelete: flag("chatAllowUserDelete"),
		chatTitle: req.body.chatTitle,
		chatWelcome: req.body.chatWelcome,
		chatMaxLength: req.body.chatMaxLength,
		chatMaxMessages: req.body.chatMaxMessages,
		chatRetentionDays: req.body.chatRetentionDays,
		chatSlowModeSeconds: req.body.chatSlowModeSeconds,
		chatMaxPerMinute: req.body.chatMaxPerMinute,
		chatUploadMaxPerMinute: req.body.chatUploadMaxPerMinute,
		chatUploadMaxTotalMB: req.body.chatUploadMaxTotalMB,
		chatUploadMaxPerUserMB: req.body.chatUploadMaxPerUserMB,
		supportAiEnabled: flag("supportAiEnabled"),
		supportAiModel: has("supportAiModel") ? req.body.supportAiModel : undefined,
		supportAiCodeAccess: has("supportAiCodeAccess")
			? req.body.supportAiCodeAccess
			: undefined,
		supportAiMaxMessages: has("supportAiMaxMessages")
			? req.body.supportAiMaxMessages
			: undefined,
		supportAiMaxPerHour: has("supportAiMaxPerHour")
			? req.body.supportAiMaxPerHour
			: undefined,
		supportAiTimeoutMs: has("supportAiTimeoutMs")
			? req.body.supportAiTimeoutMs
			: undefined,
		maintenanceMode: flag("maintenanceMode"),
		maintenanceMessage: req.body.maintenanceMessage,
		quarantineMode: flag("quarantineMode"),
		quarantineMessage: req.body.quarantineMessage,
		defaultSearchEngine: req.body.defaultSearchEngine,
		landingTitle: req.body.landingTitle,
		landingSubtitle: req.body.landingSubtitle,
		quickLinks,
		allowUserPasswordChange: flag("allowUserPasswordChange"),
		blockedSites: req.body.blockedSites,
		allowedSites: req.body.allowedSites,
		accessMode: req.body.accessMode,
		categories,
		defaultBlockMessage: req.body.defaultBlockMessage,
		allowlistMessage: req.body.allowlistMessage,
		categoryMessages,
		language: req.body.language,
		timezone: req.body.timezone,
		backupEnabled: flag("backupEnabled"),
		localifyPublicLinks: flag("localifyPublicLinks"),
		backupRetentionDays: req.body.backupRetentionDays,
		metricsToken: req.body.metricsToken,
		allowUserHistoryClear: flag("allowUserHistoryClear"),
		proxyBandwidthPerUserKbps: req.body.proxyBandwidthPerUserKbps,
		proxyMaxStreamsPerUser: req.body.proxyMaxStreamsPerUser,
		proxyMaxConnectionsPerUser: req.body.proxyMaxConnectionsPerUser,
		proxyWispBufferMB: req.body.proxyWispBufferMB,
		adsEnabled: flag("adsEnabled"),
		blockAds: flag("blockAds"),
		shopEnabled: flag("shopEnabled"),
		adsEveryNPages: req.body.adsEveryNPages,
		adsenseClient: req.body.adsenseClient,
		adsenseSlot: req.body.adsenseSlot,
		proxyAllowStaffBrowsing: flag("proxyAllowStaffBrowsing"),
		requireMfaForStaff: flag("requireMfaForStaff"),
		revision: req.body.revision,
	};
	const result = saveSettings(payload);
	if (result.error) {
		return res.status(result.stale ? 409 : 400).type("html").send(
			settingsPage({
				user: req.user,
				settings: getSettings(),
				supportAi: supportAiStatus(),
				error: result.stale
					? "Los ajustes han cambiado en otra pestaña. Se muestran los valores actuales; revisa y vuelve a guardar."
					: result.error,
			}),
		);
	}
	if (result.settings?.maintenanceMode && !wasMaintenance) {
		closeNonAdminConnections();
	}
	if (result.settings?.quarantineMode && !wasQuarantine) {
		closeNonAdminConnections();
	}
	if (
		Number(result.settings?.sessionHours) > 0 &&
		Number(result.settings.sessionHours) < wasSessionHours
	) {
		clampSessionsToHours(result.settings.sessionHours);
	}
	if (wasProxyAllowStaffBrowsing && !result.settings?.proxyAllowStaffBrowsing) {
		closeStaffConnections();
	}
	if (!wasRequireMfaForStaff && result.settings?.requireMfaForStaff) {
		closeStaffConnections({ onlyWithoutMfa: true });
	}
	applyWispBlocklist();
	const newBlocked = JSON.stringify({
		mode: result.settings?.accessMode,
		blocked: result.settings?.blockedSites || [],
		allowed: result.settings?.allowedSites || [],
	});
	if (newBlocked !== oldBlocked) {
		closeNonAdminConnections();
	}
	if ((result.settings?.categories || []).length) {
		await refreshCategories(false);
	}
	if (JSON.stringify(result.settings?.categories || []) !== oldCategories) {
		closeNonAdminConnections();
	}
	trimActivity();
	audit(req, "settings.save");
	const changed = String(req.body._changed || "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 500);
	res.redirect(
		303,
		changed
			? `/admin/settings?ok=saved&detail=${encodeURIComponent(changed)}`
			: "/admin/settings?ok=saved",
	);
});

app.post("/api/admin/support-ai/test", requireAdmin, sameOrigin, async (req, res) => {
	const settings = getSettings();
	try {
		const result = await askSupportAi({
			channelId: `admin-test-${req.user.username}`,
			username: req.user.username,
			text: "Responde solo con una frase: prueba correcta.",
			history: [],
			presetHistory: [],
			summary: "Prueba manual desde Ajustes",
			model: settings.supportAiModel,
			timeoutMs: settings.supportAiTimeoutMs,
			maxPerHour: 10,
		});
		audit(
			req,
			"support.ai.test",
			"",
			`${result.model || settings.supportAiModel}${result.classification?.status === "ok" ? ` · Jev: ${result.classification.type}` : ""}`,
		);
		res.json({
			ok: true,
			reply: result.reply,
			action: result.action,
			usage: result.usage,
			model: result.model,
			classification: result.classification,
		});
	} catch (error) {
		audit(req, "support.ai.test", "", String(error.message || error).slice(0, 200));
		res.status(502).json({ ok: false, error: String(error.message || error) });
	}
});

app.post("/api/admin/settings/reset", requireAdmin, sameOrigin, (req, res) => {
	const oldBlocked = JSON.stringify({
		mode: getSettings().accessMode,
		blocked: getSettings().blockedSites || [],
		allowed: getSettings().allowedSites || [],
	});
	resetSettings();
	clampSessionsToHours(getSettings().sessionHours);
	applyWispBlocklist();
	const newBlocked = JSON.stringify({
		mode: getSettings().accessMode,
		blocked: getSettings().blockedSites || [],
		allowed: getSettings().allowedSites || [],
	});
	if (newBlocked !== oldBlocked) {
		closeNonAdminConnections();
	}
	trimActivity();
	audit(req, "settings.reset");
	res.redirect(303, "/admin/settings?ok=reset_settings");
});

app.post("/api/admin/categories/refresh", requireAdmin, sameOrigin, async (req, res) => {
	await refreshCategories(true);
	closeNonAdminConnections();
	audit(req, "categories.refresh");
	res.redirect(303, "/admin/settings?ok=categories");
});

app.post("/api/admin/chat/clear", requireAdmin, sameOrigin, (req, res) => {
	clearChat();
	audit(req, "chat.clear");
	res.redirect(303, "/admin/settings?ok=chat_cleared");
});

app.get("/admin/audit", requireStaff, (req, res) => {
	const hidden = req.user.role === "creator" ? [] : [...creatorNameSet()];
	const admin = isAdminRole(req.user.role);
	const filters = {
		actor: String(req.query.actor || ""),
		action: String(req.query.action || ""),
		limit: 300,
		excludeActors: hidden,
		excludeTargets: hidden,
		excludeActions: admin ? [] : ["agenda."],
	};
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		auditPage({
			user: req.user,
			events: listAudit(filters),
			users: listUsers().filter(
				(u) => req.user.role === "creator" || u.role !== "creator",
			),
			actions: auditActions().filter((action) => admin || !action.startsWith("agenda.")),
			filters,
			canManage: isAdminRole(req.user.role),
			canClear: req.user.role === "creator",
			integrity: verifyAudit(),
			notice: req.query.ok === "cleared" ? "Auditoría vaciada." : "",
		}),
	);
});

app.get("/admin/audit.csv", requireAdmin, (req, res) => {
	const hidden = req.user.role === "creator" ? [] : [...creatorNameSet()];
	const filters = {
		actor: String(req.query.actor || ""),
		action: String(req.query.action || ""),
		excludeActors: hidden,
		excludeTargets: hidden,
	};
	audit(req, "audit.export", "", JSON.stringify(filters));
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		`attachment; filename="auditoria-${new Date().toISOString().slice(0, 10)}.csv"`,
	);
	res.send(auditToCsv(filters));
});

app.post("/api/admin/audit/clear", requireCreator, sameOrigin, (req, res) => {
	clearAudit();
	audit(req, "audit.clear");
	res.redirect(303, "/admin/audit?ok=cleared");
});

async function serviceState(name) {
	try {
		const { stdout } = await execFileAsync("systemctl", ["is-active", name], {
			timeout: 4000,
		});
		return stdout.trim() || "desconocido";
	} catch (err) {
		return String(err.stdout || "").trim() || "desconocido";
	}
}

app.get("/admin/logs", requireAdmin, async (req, res) => {
	const unit = ["webproxy", "apache2"].includes(String(req.query.unit))
		? String(req.query.unit)
		: "webproxy";
	const lines = Math.min(1000, Math.max(20, Number(req.query.lines) || 200));
	let output = "";
	let error = "";
	try {
		const result = await execFileAsync(
			"journalctl",
			["-u", unit, "-n", String(lines), "--no-pager", "-o", "short-iso"],
			{ timeout: 15000, maxBuffer: 2 * 1024 * 1024 },
		);
		output = result.stdout || "";
	} catch (err) {
		error = "No se pudieron leer los logs: " + (err.message || "error desconocido");
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(adminLogsPage({ user: req.user, unit, lines, output, error }));
});

function diskStats(target) {
	try {
		const stat = fs.statfsSync(target);
		const total = stat.blocks * stat.bsize;
		const free = stat.bfree * stat.bsize;
		return { total, used: total - free, free };
	} catch {
		return { total: 0, used: 0, free: 0 };
	}
}

function mountInfo(target) {
	try {
		const wanted = path.resolve(target);
		for (const line of fs.readFileSync("/proc/mounts", "utf8").split("\n")) {
			const parts = line.split(" ");
			if (parts.length < 3) continue;
			const mountpoint = parts[1].replace(/\\040/g, " ");
			if (path.resolve(mountpoint) !== wanted) continue;
			return { source: parts[0], fstype: parts[2] };
		}
	} catch {}
	return { source: "", fstype: "" };
}

function firstAddress() {
	try {
		const output = execFileSync("hostname", ["-I"], {
			encoding: "utf8",
			timeout: 1000,
		}).trim();
		const first = output.split(/\s+/).find((value) => value && !value.includes(":"));
		if (first) return first;
	} catch {}
	try {
		for (const list of Object.values(os.networkInterfaces())) {
			for (const item of list || []) {
				if ((item.family === "IPv4" || item.family === 4) && !item.internal) {
					return item.address;
				}
			}
		}
	} catch {}
	return "";
}

async function workerStatus() {
	const url = process.env.WISP_WORKER_STATUS_URL || "http://192.168.1.250:3031/status";
	try {
		const headers = {};
		if (process.env.WISP_STATUS_TOKEN) {
			headers["x-wisp-status-token"] = process.env.WISP_STATUS_TOKEN;
		}
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(1200) });
		if (!response.ok) return null;
		const data = await response.json();
		return { ...data, address: new URL(url).hostname };
	} catch {
		return null;
	}
}

const SYSTEM_FILE_ROOTS = {
	pi: {
		label: "Pi · aplicación",
		path: path.join(__dirname),
		description: "Código, configuración y enlaces del proxy",
	},
	pc: {
		label: "PC · datos",
		path: "/srv/webproxy-data",
		description: "Datos, copias y claves del proxy",
	},
};

const SYSTEM_FILE_HIDDEN = new Set([".git", "node_modules"]);

function resolveSystemPath(rootKey, relative) {
	const root = SYSTEM_FILE_ROOTS[rootKey];
	if (!root) return null;
	const base = fs.realpathSync(root.path);
	const clean = String(relative || "")
		.replace(/\\/g, "/")
		.replace(/^\/+/, "");
	if (clean.includes("\0")) return null;
	if (clean.split("/").some((part) => part === "..")) return null;
	const target = path.resolve(base, clean);
	let stat;
	try {
		stat = fs.lstatSync(target);
	} catch {
		return null;
	}
	if (stat.isSymbolicLink()) return null;
	let real;
	try {
		real = fs.realpathSync(target);
	} catch {
		return null;
	}
	if (real !== base && !real.startsWith(`${base}${path.sep}`)) return null;
	return {
		base,
		real,
		relative: path.relative(base, real).split(path.sep).join("/"),
	};
}

function listSystemDirectory(rootKey, relative) {
	const resolved = resolveSystemPath(rootKey, relative);
	if (!resolved) return null;
	let stat;
	try {
		stat = fs.statSync(resolved.real);
	} catch {
		return null;
	}
	if (!stat.isDirectory()) return null;
	let names = [];
	try {
		names = fs.readdirSync(resolved.real);
	} catch {
		return null;
	}
	const entries = [];
	for (const name of names) {
		if (SYSTEM_FILE_HIDDEN.has(name)) continue;
		const full = path.join(resolved.real, name);
		let info;
		try {
			info = fs.lstatSync(full);
		} catch {
			continue;
		}
		const type = info.isDirectory()
			? "directory"
			: info.isSymbolicLink()
				? "link"
				: info.isFile()
					? "file"
					: "other";
		let link = "";
		if (type === "link") {
			try {
				link = fs.readlinkSync(full);
			} catch {}
		}
		entries.push({
			name,
			path: resolved.relative ? `${resolved.relative}/${name}` : name,
			type,
			size: type === "file" ? info.size : 0,
			mtime: info.mtime.toISOString(),
			link,
		});
	}
	entries.sort(
		(a, b) =>
			(a.type === "directory" ? 0 : 1) - (b.type === "directory" ? 0 : 1) ||
			a.name.localeCompare(b.name, "es"),
	);
	return {
		entries: entries.slice(0, 500),
		truncated: entries.length > 500,
	};
}

function readSystemFile(rootKey, relative) {
	const resolved = resolveSystemPath(rootKey, relative);
	if (!resolved) return null;
	let stat;
	try {
		stat = fs.statSync(resolved.real);
	} catch {
		return null;
	}
	if (!stat.isFile()) return null;
	const max = 128 * 1024;
	let buffer;
	try {
		const fd = fs.openSync(resolved.real, "r");
		const length = Math.min(stat.size, max);
		buffer = Buffer.alloc(length);
		const read = fs.readSync(fd, buffer, 0, length, 0);
		fs.closeSync(fd);
		buffer = buffer.subarray(0, read);
	} catch {
		return null;
	}
	const binary = buffer.subarray(0, 4096).includes(0);
	return {
		name: path.basename(resolved.real),
		path: resolved.relative,
		size: stat.size,
		mtime: stat.mtime.toISOString(),
		binary,
		truncated: stat.size > max,
		text: binary ? "" : buffer.toString("utf8"),
	};
}

app.get("/admin/system/files", requireCreator, (req, res) => {
	const rootKey = req.query.root === "pc" ? "pc" : "pi";
	const requested = String(req.query.path || "");
	const roots = Object.entries(SYSTEM_FILE_ROOTS).map(([key, item]) => ({
		key,
		label: item.label,
		description: item.description,
	}));
	const resolved = resolveSystemPath(rootKey, requested);
	if (!resolved) {
		return sendHttpError(
			req,
			res,
			403,
			"Ruta no permitida",
			"Solo se pueden ver carpetas dentro del contexto del proxy.",
		);
	}
	let stat;
	try {
		stat = fs.statSync(resolved.real);
	} catch {
		return sendHttpError(req, res, 404, "No encontrado", "Esa carpeta o archivo no existe.");
	}
	if (stat.isFile() && req.query.download === "1") {
		audit(req, "system.download", `${rootKey}:${resolved.relative}`, `${stat.size} bytes`);
		res.set("Cache-Control", "no-store");
		return res.download(resolved.real, path.basename(resolved.real));
	}
	audit(req, "system.files", `${rootKey}:${resolved.relative || "/"}`, stat.isDirectory() ? "directorio" : "archivo");
	if (stat.isDirectory()) {
		const listing = listSystemDirectory(rootKey, resolved.relative);
		if (!listing) {
			return sendHttpError(req, res, 403, "No permitido", "No se puede leer esa carpeta.");
		}
		res.set("Cache-Control", "no-store");
		return res.type("html").send(
			systemFilesPage({
				user: req.user,
				roots,
				root: rootKey,
				currentPath: resolved.relative,
				entries: listing.entries,
				truncated: listing.truncated,
			}),
		);
	}
	if (stat.isFile()) {
		const file = readSystemFile(rootKey, resolved.relative);
		if (!file) {
			return sendHttpError(req, res, 403, "No permitido", "No se puede leer ese archivo.");
		}
		res.set("Cache-Control", "no-store");
		return res.type("html").send(
			systemFilesPage({
				user: req.user,
				roots,
				root: rootKey,
				currentPath: resolved.relative,
				file,
			}),
		);
	}
	return sendHttpError(req, res, 403, "No permitido", "Ese tipo de archivo no se puede abrir.");
});

app.get("/admin/system", requireCreator, async (req, res) => {
	const disk = diskStats("/");
	const dataPath = (() => {
		try {
			return fs.realpathSync(path.join(__dirname, "data"));
		} catch {
			return path.join(__dirname, "data");
		}
	})();
	const dataMount = path.dirname(dataPath);
	const mount = mountInfo(dataMount);
	const dataDisk = diskStats(dataMount);
	const worker = await workerStatus();
	let funnel = { ok: false, output: "" };
	try {
		const { stdout } = await execFileAsync(
			"/usr/bin/tailscale",
			["funnel", "status"],
			{ timeout: 5000 },
		);
		funnel = { ok: true, output: stdout.trim() };
	} catch (err) {
		funnel = { ok: false, output: String(err.stdout || err.message || "").trim() };
	}
	const appNode = {
		hostname: os.hostname(),
		address: firstAddress(),
		platform: `${os.type()} ${os.release()}`,
		arch: os.arch(),
		uptime: process.uptime(),
		load: os.loadavg(),
		memTotal: os.totalmem(),
		memFree: os.freemem(),
		disk,
		node: process.version,
	};
	const dataNode = {
		hostname: worker?.hostname || mount.source.split(":")[0] || "Este equipo",
		address: mount.source.split(":")[0] || "",
		platform: worker?.platform || "",
		arch: worker?.arch || "",
		node: worker?.node || "",
		source: mount.source || dataMount,
		mountpoint: dataMount,
		fstype: mount.fstype || "",
		disk: dataDisk,
		online: Boolean(mount.source),
	};
	const workerNode = worker
		? { ...worker, online: true }
		: { online: false, hostname: "PC", address: "" };
	const nodes = { app: appNode, data: dataNode, worker: workerNode };
	const stats = {
		uptime: process.uptime(),
		load: os.loadavg(),
		memTotal: os.totalmem(),
		memFree: os.freemem(),
		procRss: process.memoryUsage().rss,
		disk,
		node: process.version,
		version: VERSION,
	};
	const services = {
		webproxy: await serviceState("webproxy"),
		apache2: await serviceState("apache2"),
	};
	const counts = {
		users: listUsers().length,
		sessions: sessionCount(),
		activity: exportActivity().length,
		audit: auditCount(),
	};
	const url = `${req.protocol}://${req.headers.host}/`;
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		systemPage({
			user: req.user,
			stats,
			nodes,
			services,
			funnel,
			counts,
			url,
			backups: listBackups(),
			notice: ADMIN_OK[String(req.query.ok || "")] || "",
			error:
				{
					"download-password": "Contraseña incorrecta. No se pudo descargar la copia.",
					"download-notfound": "La copia seleccionada ya no existe.",
					"restore-confirm": "Confirmación incorrecta. Escribe RESTAURAR.",
					"restore-password": "Contraseña incorrecta. No se pudo restaurar la copia.",
					"restore-invalid": "Copia no válida o inexistente.",
				}[String(req.query.error || "")] || "",
		}),
	);
});

app.post("/api/admin/backup/download", requireAdmin, sameOrigin, async (req, res) => {
	const name = String(req.body.name || "");
	const password = String(req.body.password || "");
	if (!(await verifyUserPassword(req.user.username, password))) {
		return res.redirect(303, "/admin/system?error=download-password");
	}
	const full = backupPath(name);
	if (!full) return res.redirect(303, "/admin/system?error=download-notfound");
	audit(req, "backup.download", path.basename(full));
	res.download(full, path.basename(full));
});

app.post("/api/admin/backup/create", requireAdmin, sameOrigin, (req, res) => {
	const info = createBackup("manual");
	audit(req, "backup.create", info.name);
	res.redirect(303, "/admin/system?ok=backup");
});

app.post("/api/admin/backup/restore", requireAdmin, sameOrigin, async (req, res) => {
	const name = String(req.body.name || "");
	const password = String(req.body.password || "");
	const confirm = String(req.body.confirm || "");
	if (confirm !== "RESTAURAR") {
		return res.redirect(303, "/admin/system?error=restore-confirm");
	}
	if (!(await verifyUserPassword(req.user.username, password))) {
		return res.redirect(303, "/admin/system?error=restore-password");
	}
	restoringData = true;
	const result = restoreBackup(name, {
		actorRole: req.user.role,
		actorUsername: req.user.username,
	});
	if (result.error) {
		restoringData = false;
		return res.redirect(303, "/admin/system?error=restore-invalid");
	}
	audit(req, "backup.restore", name);
	// El estado en memoria se sustituye por el restaurado y se vuelcan las
	// revocaciones de sesiones/tokens antes de salir: así ninguna escritura
	// posterior pisa la copia ni se pierden revocaciones pendientes.
	reloadUsersFromDisk();
	flushSessions();
	flushAccessTokens();
	res
		.status(200)
		.type("html")
		.send("Copia restaurada. Reiniciando el servicio para aplicar los datos…");
	setTimeout(() => process.exit(0), 300);
});

app.post("/api/admin/users", requireAdmin, sameOrigin, (req, res) => {
	const roles = normalizeRoleList(req.body.roles ?? req.body.role);
	if (!roles.length) return res.redirect(303, "/admin?error=invalid-role");
	for (const role of roles) {
		if (!canAssignRole(req.user.role, role)) {
			return res.redirect(303, "/admin?error=forbidden");
		}
	}
	const testUser =
		req.body.testUser === "1" ||
		req.body.testUser === "on" ||
		req.body.testUser === true;
	const result = createUser(
		req.body.username,
		String(req.body.password || ""),
		roles,
		{ testUser },
	);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	audit(
		req,
		"user.create",
		result.user.username,
		`roles: ${roles.join(", ")}${testUser ? " · cuenta de prueba (sandbox)" : ""}`,
	);
	res.redirect(303, "/admin?ok=created");
});

app.post("/api/admin/users/import", requireAdmin, sameOrigin, (req, res) => {
	const rows = Array.isArray(req.body.users) ? req.body.users : [];
	if (!rows.length) return res.status(400).json({ error: "empty" });
	if (rows.length > 200) return res.status(400).json({ error: "limit" });
	const created = [];
	const errors = [];
	for (const row of rows) {
		const username = String(row?.username || "").trim();
		const roles = normalizeRoleList(row?.roles ?? row?.role ?? "user");
		const allowed = roles.every((role) => canAssignRole(req.user.role, role));
		if (!allowed) {
			errors.push(`${username || "(sin nombre)"}: no puedes asignar esos roles`);
			continue;
		}
		const provided = String(row?.password || "").trim();
		const password = provided || crypto.randomBytes(9).toString("base64url");
		const result = createUser(username, password, roles);
		if (result.error) {
			errors.push(`${username || "(sin nombre)"}: ${result.error}`);
			continue;
		}
		audit(req, "user.create", result.user.username, `roles: ${roles.join(", ")} (importación)`);
		created.push({
			username: result.user.username,
			role: result.user.role,
			roles,
			password: provided ? "" : password,
		});
	}
	res.json({ created, errors });
});

function canManageUser(req, target, { allowSelf = false } = {}) {
	if (!target) return false;
	if (allowSelf && target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return true;
	}
	return canManageRole(req.user.role, target.role);
}

app.post("/api/admin/users/:username/mfa-reset", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	// Sobre sí mismo no se salta la reautenticación: el flujo legítimo es
	// /api/account/mfa/disable, que exige contraseña y segundo factor.
	if (target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/account?error=mfa");
	}
	if (target.role === "creator" && req.user.role !== "creator") {
		return res.redirect(303, "/admin?error=creator-protected");
	}
	if (!canManageRole(req.user.role, target.role)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	clearMfa(target.username);
	audit(req, "mfa.reset", target.username);
	res.redirect(303, "/admin?ok=mfa-reset");
});

app.post("/api/admin/users/:username/password", requireAdmin, sameOrigin, (req, res) => {
	const target = req.params.username;
	const targetUser = getUser(target);
	if (!targetUser) return res.redirect(303, "/admin?error=notfound");
	// Cambiar la propia contraseña desde el panel saltaría la contraseña
	// actual: se deriva a /api/account/password, que sí la exige.
	if (targetUser.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/account?error=current");
	}
	if (!canManageUser(req, targetUser)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const result = setPassword(target, String(req.body.password || ""), req.user.role);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	audit(req, "user.password", targetUser.username);
	if (targetUser.username.toLowerCase() === req.user.username.toLowerCase()) {
		const revoked = destroyOtherSessions(req.user.username, req.user.token);
		for (const id of revoked) {
			closeSessionConnections(id);
			notifySessionLogout(id, "password");
		}
	} else {
		unsubscribeAllPush(targetUser.username);
		destroySessionsOf(targetUser.username);
		closeUserConnections(targetUser.username);
		notifyUserLogout(targetUser.username, "password");
	}
	res.redirect(303, "/admin?ok=reset");
});

app.post("/api/admin/groups", requireAdmin, sameOrigin, (req, res) => {
	const result = createGroup(req.body.name, req.user.username);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	audit(req, "group.create", result.group.name, result.group.id);
	syncClassChats();
	res.redirect(303, "/admin?ok=group-created");
});

app.post("/api/admin/groups/:id/delete", requireAdmin, sameOrigin, (req, res) => {
	const group = getGroup(req.params.id);
	if (!group) return res.redirect(303, "/admin?error=group-notfound");
	const result = deleteGroup(group.id);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	closeGroupConnections(group.id);
	const cleared = clearGroupAssignments(group.id);
	syncClassChats();
	audit(req, "group.delete", group.name, `${cleared} usuarios sin grupo`);
	res.redirect(303, "/admin?ok=group-deleted");
});

function closeGroupConnections(groupId) {
	let count = 0;
	for (const member of listUsers()) {
		if (member.group !== groupId) continue;
		closeUserConnections(member.username);
		count++;
	}
	return count;
}

function syncClassChats() {
	const users = listUsers();
	syncClassChannels(
		listGroups().map((group) => ({
			id: group.id,
			name: group.name,
			members: users
				.filter((member) => member.group === group.id)
				.map((member) => member.username),
		})),
	);
}

app.get("/admin/groups/:id", requireStaff, (req, res) => {
	const group = getGroup(req.params.id);
	if (!group) return res.redirect(303, "/admin?error=group-notfound");
	let members = listUsers().filter((member) => member.group === group.id);
	if (req.user.role !== "creator") {
		members = members.filter((member) => member.role !== "creator");
	}
	const names = new Set(members.map((member) => member.username.toLowerCase()));
	const sessions = listSessions().filter((session) =>
		names.has(String(session.username || "").toLowerCase()),
	);
	const activity = getActivity({ limit: 1000 })
		.filter((entry) => names.has(String(entry.username || "").toLowerCase()))
		.slice(0, 50);
	const notice =
		req.query.ok === "rules"
			? ADMIN_OK.rules
			: req.query.ok === "bulk"
				? `Acción masiva aplicada a ${Math.max(0, Number(req.query.count) || 0)} usuario(s).`
				: "";
	res.set("Cache-Control", "no-store");
	res.type("html").send(
		groupPanelPage({
			user: req.user,
			group,
			members,
			sessions,
			onlineUsers: liveOnlineUsers(),
			activity,
			groups: listGroups(),
			canEditRules: isAdminRole(req.user.role),
			notice,
			error: ADMIN_ERRORS[req.query.error] || "",
		}),
	);
});

app.post("/api/admin/groups/:id/rules", requireAdmin, sameOrigin, (req, res) => {
	const group = getGroup(req.params.id);
	if (!group) return res.redirect(303, "/admin?error=group-notfound");
	const result = updateGroupRules(group.id, req.body, req.user.username);
	if (result.error) {
		return res.redirect(303, `/admin/groups/${group.id}?error=${result.error}`);
	}
	const closed = closeGroupConnections(group.id);
	audit(req, "group.rules", group.name, `${closed} conexiones reiniciadas`);
	res.redirect(303, `/admin/groups/${group.id}?ok=rules`);
});

app.post("/api/admin/groups/:id/bulk", requireStaff, sameOrigin, (req, res) => {
	const group = getGroup(req.params.id);
	if (!group) return res.redirect(303, "/admin?error=group-notfound");
	const action = String(req.body.action || "");
	if (!["assign", "remove", "rules-on", "rules-off", "block", "unblock", "kick"].includes(action)) {
		return res.redirect(303, `/admin/groups/${group.id}?error=bulk-invalid`);
	}
	const names = [
		...new Set(
			(Array.isArray(req.body.usernames)
				? req.body.usernames
				: req.body.usernames
					? [req.body.usernames]
					: []
			)
				.map((name) => String(name || "").trim())
				.filter(Boolean),
		),
	].slice(0, 200);
	if (!names.length) {
		return res.redirect(303, `/admin/groups/${group.id}?error=bulk-empty`);
	}
	const targetGroup =
		action === "assign" ? getGroup(String(req.body.group || "")) : null;
	if (action === "assign" && !targetGroup) {
		return res.redirect(303, `/admin/groups/${group.id}?error=group-notfound`);
	}
	let applied = 0;
	let skipped = 0;
	for (const name of names) {
		const target = getUser(name);
		if (
			!target ||
			target.role === "creator" ||
			target.username.toLowerCase() === req.user.username.toLowerCase() ||
			!canManageRole(req.user.role, target.role)
		) {
			skipped++;
			continue;
		}
		if (action === "assign") {
			const result = setUserGroup(target.username, targetGroup.id);
			if (result.error) {
				skipped++;
				continue;
			}
			closeUserConnections(target.username);
		} else if (action === "remove") {
			const result = setUserGroup(target.username, "");
			if (result.error) {
				skipped++;
				continue;
			}
			closeUserConnections(target.username);
		} else if (action === "rules-on" || action === "rules-off") {
			const result = setUserGroupRules(target.username, action === "rules-on");
			if (result.error) {
				skipped++;
				continue;
			}
			closeUserConnections(target.username);
		} else if (action === "block") {
			const result = setBlocked(target.username, true, target.blockMessage || "");
			if (result.error) {
				skipped++;
				continue;
			}
			closeUserConnections(target.username);
			notifyUserLogout(target.username, "blocked");
		} else if (action === "unblock") {
			const result = setBlocked(target.username, false, "");
			if (result.error) {
				skipped++;
				continue;
			}
		} else if (action === "kick") {
			revokeUserSessions(target.username);
			closeUserConnections(target.username);
			notifyUserLogout(target.username, "forced");
		}
		applied++;
	}
	if (action === "assign" || action === "remove") syncClassChats();
	audit(
		req,
		"group.bulk",
		group.name,
		`${action}: ${applied} aplicados, ${skipped} omitidos`,
	);
	res.redirect(303, `/admin/groups/${group.id}?ok=bulk&count=${applied}`);
});

app.post("/api/admin/users/:username/group", requireStaff, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	const self = target.username.toLowerCase() === req.user.username.toLowerCase();
	const canSelfAssign = self && req.user.role === "creator";
	if (!canSelfAssign && !canManageRole(req.user.role, target.role)) {
		return res.redirect(303, "/admin?error=group-forbidden");
	}
	const groupId = String(req.body.group || "").trim();
	const group = groupId ? getGroup(groupId) : null;
	if (groupId && !group) return res.redirect(303, "/admin?error=group-notfound");
	const result = setUserGroup(target.username, group?.id || "");
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	const applyGroupRules =
		req.body.groupRules === undefined && req.body.groupRulesPresent !== "1"
			? target.groupRules !== false
			: ["on", "1", "true"].includes(String(req.body.groupRules));
	setUserGroupRules(target.username, applyGroupRules);
	closeUserConnections(target.username);
	syncClassChats();
	audit(
		req,
		"user.group",
		target.username,
		`${group ? group.name : "sin grupo"} · reglas ${applyGroupRules ? "activadas" : "desactivadas"}`,
	);
	res.redirect(303, "/admin?ok=group");
});

app.post("/api/admin/users/:username/role", requireAdmin, sameOrigin, (req, res) => {
	const target = req.params.username;
	const targetUser = getUser(target);
	if (!targetUser) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, targetUser, { allowSelf: true })) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const roles = normalizeRoleList(req.body.roles ?? req.body.role);
	if (!roles.length) return res.redirect(303, "/admin?error=invalid-role");
	for (const role of roles) {
		if (!canAssignRole(req.user.role, role)) {
			return res.redirect(303, "/admin?error=forbidden");
		}
	}
	if (
		target.toLowerCase() === req.user.username.toLowerCase() &&
		!isAdminRole(highestRole(roles))
	) {
		return res.redirect(303, "/admin?error=self");
	}
	const result = setRoles(target, roles);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	// Sin esto, el rol antiguo (cabeceras X-Proxy-Role) seguiría vivo en
	// los sockets de Minecraft/Wisp ya abiertos.
	if (targetUser.username.toLowerCase() !== req.user.username.toLowerCase()) {
		closeUserConnections(targetUser.username);
	} else {
		closeUserConnections(targetUser.username, req.user.id);
	}
	// Quien pierde el permiso de invitar conserva enlaces viejos solo si
	// nadie los revoca: se anulan los suyos activos.
	if (!canCreateInvites(getUser(targetUser.username))) {
		for (const invite of listInvites(targetUser.username)) {
			if (invite.status === "active") {
				revokeInvite(invite.id, req.user.username, { admin: true });
			}
		}
	}
	audit(req, "user.role", target, `roles: ${roles.join(", ")}`);
	res.redirect(303, "/admin?ok=role");
});

app.post("/api/admin/users/:username/block", requireStaff, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	if (target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/admin?error=self-block");
	}
	const blocked = String(req.body.blocked) === "1";
	const result = setBlocked(
		target.username,
		blocked,
		String(req.body.message || ""),
	);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	if (blocked) {
		closeUserConnections(target.username);
		notifyUserLogout(target.username, "blocked");
	}
	audit(
		req,
		"user.block",
		target.username,
		blocked ? `permanente${req.body.message ? " + mensaje" : ""}` : "desbloqueado",
	);
	res.redirect(303, `/admin?ok=${blocked ? "blocked" : "unblocked"}`);
});

app.post("/api/admin/users/:username/block-until", requireStaff, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	if (target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/admin?error=self-block");
	}
	const until = String(req.body.until || "").trim();
	const result = setBlockUntil(
		target.username,
		until || null,
		String(req.body.message || ""),
	);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	if (until) {
		closeUserConnections(target.username);
		notifyUserLogout(target.username, "blocked");
	}
	audit(req, "user.block_until", target.username, until || "retirado");
	res.redirect(303, `/admin?ok=${until ? "tempblocked" : "tempcleared"}`);
});

app.post("/api/admin/users/:username/notes", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target, { allowSelf: true })) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const result = setNotes(target.username, String(req.body.notes || ""));
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	audit(req, "user.notes", target.username);
	res.redirect(303, "/admin?ok=notes");
});

app.post("/api/admin/users/:username/block-message", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const result = setBlockMessage(target.username, String(req.body.message || ""));
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	audit(req, "user.block_message", target.username);
	res.redirect(303, "/admin?ok=blockmessage");
});

app.post("/api/admin/users/:username/sites", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target, { allowSelf: true })) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const result = setUserBlockedSites(target.username, String(req.body.sites || ""));
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	closeUserConnections(target.username);
	audit(req, "user.sites", target.username, `${result.blockedSites.length} sitios`);
	res.redirect(303, "/admin?ok=sites");
});

app.post("/api/admin/users/:username/schedule", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target, { allowSelf: true })) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const enabled = String(req.body.enabled) === "1";
	const days = req.body.days === undefined
		? []
		: Array.isArray(req.body.days)
			? req.body.days
			: [req.body.days];
	const result = setUserSchedule(target.username, {
		enabled,
		days,
		start: String(req.body.start || ""),
		end: String(req.body.end || ""),
	});
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	closeUserConnections(target.username);
	audit(req, "user.schedule", target.username, enabled ? `${result.schedule.start}-${result.schedule.end}` : "desactivado");
	res.redirect(303, "/admin?ok=schedule");
});

app.post("/api/admin/users/:username/must-change", requireAdmin, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const value = String(req.body.value) === "1";
	const result = setMustChangePassword(target.username, value);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	if (value) closeUserConnections(target.username);
	audit(req, "user.must_change", target.username, value ? "activado" : "desactivado");
	res.redirect(303, `/admin?ok=${value ? "mustchange" : "mustchange_off"}`);
});

app.post("/api/admin/users/:username/logout", requireStaff, sameOrigin, (req, res) => {
	const target = getUser(req.params.username);
	if (!target) return res.redirect(303, "/admin?error=notfound");
	if (!canManageUser(req, target)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	if (target.username.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/admin?error=self-logout");
	}
	const count = revokeUserSessions(target.username);
	unsubscribeAllPush(target.username);
	closeUserConnections(target.username);
	const notified = notifyUserLogout(target.username, "forced");
	audit(req, "user.logout", target.username, `${count} sesiones, ${notified} pestañas`);
	if (String(req.get("accept") || "").includes("application/json")) {
		return res.json({ ok: true, count, notified });
	}
	res.redirect(303, "/admin?ok=logout");
});

function deleteEaglerUserData(username) {
	const user = String(username || "").toLowerCase();
	if (!user) return;
	try {
		const file = eaglerUserSnapshotFile(user);
		for (const target of [
			file,
			snapshotMetaFile(file),
			file + ".bak",
			eaglerDeletedFile(user),
		]) {
			try {
				fs.rmSync(target, { force: true });
			} catch {}
		}
		const hash = crypto.createHash("sha256").update(user).digest("hex");
		try {
			fs.rmSync(path.join(EAGLER_SNAPSHOT_DIR, "backups", hash), {
				recursive: true,
				force: true,
			});
		} catch {}
		try {
			const owners = getEaglerOwnersMap();
			let changed = false;
			for (const [world, owner] of Object.entries(owners)) {
				if (String(owner).toLowerCase() === user) {
					delete owners[world];
					changed = true;
				}
			}
			if (changed) saveEaglerOwnersMap(owners);
		} catch {}
		try {
			const seeded = eaglerSeededUsers();
			if (seeded.delete(user)) saveEaglerSeededUsers(seeded);
		} catch {}
		writePrivateUsers([...privateUsers()].filter((name) => name !== user));
	} catch (err) {
		console.error("[eaglercraft] no se pudo limpiar el usuario borrado:", err.message);
	}
}

app.post("/api/admin/users/:username/delete", requireAdmin, sameOrigin, (req, res) => {
	const target = req.params.username;
	const targetUser = getUser(target);
	if (!targetUser) return res.redirect(303, "/admin?error=notfound");
	if (target.toLowerCase() === req.user.username.toLowerCase()) {
		return res.redirect(303, "/admin?error=self");
	}
	if (!canManageUser(req, targetUser)) {
		return res.redirect(303, "/admin?error=forbidden");
	}
	const result = deleteUser(target);
	if (result.error) return res.redirect(303, `/admin?error=${result.error}`);
	deleteUserBookmarks(target);
	deleteChatMessagesByUser(target);
	deleteVault(target);
	// Nada ligado solo al nombre debe sobrevivir a la cuenta: quien
	// recreate el nombre empezaría limpio, sin mundos, pistas ni accesos.
	deleteLocalifyTracksByOwner(target);
	deleteEaglerUserData(targetUser.username);
	for (const invite of listInvites(targetUser.username)) {
		if (invite.status === "active") revokeInvite(invite.id, req.user.username, { admin: true });
	}
	unsubscribeAllPush(target);
	closeUserConnections(target);
	notifyUserLogout(target, "deleted");
	syncClassChats();
	audit(req, "user.delete", target);
	res.redirect(303, "/admin?ok=deleted");
});

/* -------------------------- Scramjet y estáticos -------------------------- */

app.use(
	"/scramjet",
	express.static(nm("scramjet", "dist"), { maxAge: "1h", immutable: true }),
);
app.use(
	"/controller",
	express.static(nm("scramjet-controller", "dist"), { maxAge: "1h", immutable: true }),
);
app.use(
	"/libcurl",
	express.static(nm("libcurl-transport", "dist"), { maxAge: "1h", immutable: true }),
);
app.get("/scramjet-utils.js", (req, res) => {
	res.type("application/javascript").sendFile(nm("scramjet-utils", "dist/scramjet-utils.js"));
});

app.get("/sw.js", (req, res) => {
	res.set("Cache-Control", "no-store, no-cache, must-revalidate");
	res.set("Service-Worker-Allowed", "/");
	res.type("application/javascript").sendFile(path.join(__dirname, "sw.js"));
});

let landingHtmlCache = { mtimeMs: 0, at: 0, html: "" };

function landingHtml() {
	const file = path.join(__dirname, "public/index.html");
	const stat = fs.statSync(file);
	const now = Date.now();
	if (
		landingHtmlCache.html &&
		landingHtmlCache.mtimeMs === stat.mtimeMs &&
		now - landingHtmlCache.at < 5000
	) {
		return landingHtmlCache.html;
	}
	const html = fs.readFileSync(file, "utf8").replace(
		/(href|src)="(\/[^"?]+\.(?:css|js))(?:\?v=[^"]*)?"/g,
		(match, attr, url) => {
			try {
				const assetPath = path.join(__dirname, "public", url.replace(/^\//, ""));
				const version = Math.floor(fs.statSync(assetPath).mtimeMs).toString(36);
				return `${attr}="${url}?v=${version}"`;
			} catch {
				return match;
			}
		},
	);
	landingHtmlCache = { mtimeMs: stat.mtimeMs, at: now, html };
	return html;
}

app.get(["/", "/index.html"], (req, res) => {
	if (isStaffRole(req.user.role) && !getSettings().proxyAllowStaffBrowsing) {
		return res.status(403).set("Cache-Control", "no-store").type("html").send(
			blockedPage({
				title: "Navegación restringida",
				message:
					"Por seguridad, las cuentas de administración y moderación no pueden navegar por webs de terceros. Cierra sesión y entra con una cuenta de alumno para usar el proxy.",
				user: req.user,
			}),
		);
	}
	res.set("Cache-Control", "no-store");
	res.type("html").send(landingHtml());
});

app.use((req, res, next) => {
	if (
		req.method === "GET" &&
		req.query.v &&
		/\.(?:js|css|png|jpe?g|gif|webp|svg|ico|woff2?)$/i.test(req.path)
	) {
		res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
	}
	next();
});
app.use(express.static(path.join(__dirname, "public")));

app.use((req, res) => {
	sendHttpError(req, res, 404, "Página no encontrada", "La dirección no existe o se ha movido.");
});

app.use((err, req, res, next) => {
	const code = String(err?.code || "");
	const storageError =
		code === "ENOENT" ||
		code === "EIO" ||
		code === "ENOTCONN" ||
		code === "ESTALE" ||
		code === "EROFS" ||
		code === "ENOSPC" ||
		code === "EDQUOT" ||
		code === "EACCES" ||
		code === "EPERM";
	if (storageError || !sharedDataReady()) {
		console.error("HTTP storage error:", err?.message || err);
		return sendMaintenancePage(req, res);
	}
	console.error("HTTP error:", err?.message || err);
	const status =
		err?.type === "entity.too.large"
			? 413
			: Number(err?.status || err?.statusCode) || 500;
	sendHttpError(
		req,
		res,
		status,
		status === 413 ? "Contenido demasiado grande" : "",
		status === 413 ? "El contenido enviado supera el límite permitido." : "",
	);
});

/* --------------------------------- servidor --------------------------------- */

const server = http.createServer(app);
// Apache reutiliza conexiones hacia Node; mantenerlas más tiempo reduce el
// coste de abrir una conexión por cada petición.
server.keepAliveTimeout = 70_000;
server.headersTimeout = 71_000;

let lastBackupDay = "";
function scheduledBackup() {
	if (sharedDataReadOnly()) return;
	const settings = getSettings();
	if (!settings.backupEnabled) return;
	const now = new Date();
	if (now.getHours() !== 3) return;
	const day = now.toISOString().slice(0, 10);
	if (lastBackupDay === day) return;
	lastBackupDay = day;
	try {
		createBackup("scheduled");
	} catch (err) {
		console.error("No se pudo crear la copia automática:", err.message);
	}
}
if (!sharedDataReadOnly()) {
	pruneBackups();
	applySchedules();
}
setInterval(() => {
	if (!sharedDataReadOnly()) applySchedules();
}, 30_000).unref();
setInterval(scheduledBackup, 60 * 60 * 1000).unref();

setInterval(() => {
	const active = new Set(listSessions().map((s) => s.id));
	const settings = getSettings();
	const tz = settings.timezone;
	const sweepEntryDenied = (entry) => {
		const user = getUser(entry.username);
		if (!user || user.effectivelyBlocked || isUserBanned(entry.username)) return true;
		if (
			entry.device &&
			(isDeviceBannedFor(entry.device, entry.username, "") || panicUntil(entry.device))
		) {
			return true;
		}
		if (isStaffRole(user.role)) {
			if (!settings.proxyAllowStaffBrowsing) return true;
			if (settings.requireMfaForStaff && !isMfaEnabled(entry.username)) return true;
		}
		if (entry.kind === "private" && !privateUserAllowed(entry.username)) return true;
		if ((settings.quarantineMode || settings.maintenanceMode) && !isAdminRole(user.role)) return true;
		if (!isAdminRole(user.role) && !isUserScheduleOpen(user, tz)) return true;
		return false;
	};
	for (const map of [wispConnections, eaglerConnections]) {
		for (const [id, set] of [...map]) {
			if (!active.has(id)) {
				closeSessionConnections(id);
				continue;
			}
			let close = false;
			for (const entry of set) {
				if (sweepEntryDenied(entry)) close = true;
			}
			if (close) closeSessionConnections(id);
		}
	}
}, 60_000).unref();

function shutdown() {
	flushActivity();
	flushAudit();
	flushSessions();
	flushUsers();
	flushAttempts();
	flushInvites();
	flushChat();
	flushLyrics();
	flushFriends();
	flushPanic();
	flushSecurity();
	flushUsage();
	flushAgenda();
	flushAnnouncements();
	flushConcurso();
	flushPush();
	flushAccessTokens();
	process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

async function handleConcursoEvent(raw) {
	const event = raw?.event || raw;
	if (!event?.type) return;
	const state = getConcursoState();
	const match =
		state.matches.find((item) => item.id === event.matchId) ||
		state.matches.find((item) => item.id === state.currentMatchId) ||
		null;
	if (event.type === "match-called" && match) {
		const deadline = state.format.entryMinutes || 5;
		const body = `Tienes ${deadline} minutos para entrar en Multijugador → Torneo Pvp.`;
		for (const player of [match.playerA, match.playerB].filter(Boolean)) {
			sendToUser(player, {
				title: "Torneo Pvp · te toca",
				body,
				icon: "/icon.png",
				url: "/concurso",
				tag: `concurso-${match.id}`,
			}).catch(() => {});
		}
		await rconBroadcast(
			`[Torneo Pvp] Combate: ${match.playerA} vs ${match.playerB}. Entra en Multijugador → Torneo Pvp.`,
		).catch(() => {});
		for (const player of [match.playerA, match.playerB].filter(Boolean)) {
			rconTitle(player, "Te toca", `${match.playerA} vs ${match.playerB}`).catch(() => {});
		}
	}
	if (event.type === "round-started" && match) {
		const label = MODIFIERS[event.modifier]?.label || event.modifier || "";
		await rconBroadcast(
			`[Torneo Pvp] ${match.playerA} vs ${match.playerB} · Asalto ${event.round}${label ? ` · ${label}` : ""}`,
		).catch(() => {});
		for (const player of [match.playerA, match.playerB].filter(Boolean)) {
			rconTitle(player, `Asalto ${event.round}`, label).catch(() => {});
		}
	}
	if (event.type === "tournament-started" && state.automation?.autoAnnounce !== false) {
		await rconBroadcast(
			"[Torneo Pvp] El torneo ha comenzado. Entra en Multijugador → Torneo Pvp.",
		).catch(() => {});
	}
	if (event.type === "tournament-finished" && state.automation?.autoAnnounce !== false) {
		await rconBroadcast(`[Torneo Pvp] Campeón: ${event.champion || "por decidir"}.`).catch(() => {});
		createAnnouncement({
			title: `${state.name} · campeón`,
			html: `<p>El campeón del <strong>${state.name}</strong> es <strong>${event.champion || "por decidir"}</strong>.</p><p><a href="/concurso">Ver el torneo</a></p>`,
			active: true,
			author: "sistema",
		});
	}
	if (event.type === "round-timeout") {
		await rconBroadcast(
			`[Torneo Pvp] Tiempo agotado en el asalto ${event.round}. El staff decide.`,
		).catch(() => {});
	}
	if (event.type === "entry-timeout") {
		await rconBroadcast(
			"[Torneo Pvp] Nadie se presentó al combate. El staff decide.",
		).catch(() => {});
	}
	if (event.type === "schedule-reflowed") {
		await rconBroadcast(
			"[Torneo Pvp] El horario se ha reajustado. Consulta tu agenda.",
		).catch(() => {});
	}
	if (event.type === "start-blocked") {
		console.warn("[concurso] inicio bloqueado:", event.reason);
	}
}

let concursoTicking = false;
async function tickConcurso() {
	if (concursoTicking) return;
	concursoTicking = true;
	try {
		const live = getConcursoLive().live;
		const events = concursoTick(Date.now(), live?.available ? live : null);
		for (const event of events) await handleConcursoEvent(event);
	} catch (err) {
		console.error("[concurso] tick:", err.message);
	} finally {
		concursoTicking = false;
	}
}
setInterval(tickConcurso, 15_000).unref();
setTimeout(tickConcurso, 5_000).unref();

const EAGLER_HOST = process.env.EAGLER_HOST || "127.0.0.1";
const EAGLER_PORT = Number(process.env.EAGLER_PORT) || 25565;
const EAGLER_PRIVATE_HOST = process.env.EAGLER_PRIVATE_HOST || "192.168.1.250";
const EAGLER_PRIVATE_PORT = Number(process.env.EAGLER_PRIVATE_PORT) || 25566;
const EAGLER_CONCURSO_HOST =
	process.env.EAGLER_CONCURSO_HOST || "192.168.1.250";
const EAGLER_CONCURSO_PORT = Number(process.env.EAGLER_CONCURSO_PORT) || 25567;
const EAGLER_PRIVATE_USERS_FILE = path.join(
	__dirname,
	"data",
	"eaglercraft",
	"private-users.json",
);
const EAGLER_PRIVATE_STAGING =
	process.env.EAGLER_PRIVATE_STAGING || "/srv/webproxy-data/eaglercraft-private-staging";
const EAGLER_CONVERT_SCRIPT = path.join(
	__dirname,
	"scripts",
	"convert-eaglercraft-world.py",
);
let privateUsersCache = { at: 0, value: null };

function privateUsers() {
	const now = Date.now();
	if (privateUsersCache.value && now - privateUsersCache.at < 5000) {
		return privateUsersCache.value;
	}
	const users = new Set([EAGLER_PRIVATE_OWNER]);
	try {
		const list = JSON.parse(fs.readFileSync(EAGLER_PRIVATE_USERS_FILE, "utf8"));
		if (Array.isArray(list)) {
			for (const entry of list) {
				const name = String(entry || "").trim().toLowerCase();
				if (name) users.add(name);
			}
		}
	} catch {}
	privateUsersCache = { at: now, value: users };
	return users;
}

function privateUserAllowed(username) {
	return privateUsers().has(String(username || "").trim().toLowerCase());
}

function ownerSnapshotInfo() {
	const snapshot = eaglerSnapshotFile(EAGLER_PRIVATE_OWNER);
	if (!fs.existsSync(snapshot)) return { worlds: [], savedAt: "" };
	try {
		const data = JSON.parse(fs.readFileSync(snapshot, "utf8"));
		const counts = new Map();
		for (const store of data.stores || []) {
			for (const record of store.records || []) {
				const key = record?.key;
				if (!Array.isArray(key) || !key.length) continue;
				const path = String(key[0] || "");
				if (!path.startsWith("worlds/")) continue;
				const parts = path.split("/");
				if (parts.length < 3) continue;
				const name = parts[1];
				counts.set(name, (counts.get(name) || 0) + 1);
			}
		}
		const worlds = Array.from(counts, ([name, files]) => ({ name, files })).sort(
			(a, b) => b.files - a.files || a.name.localeCompare(b.name),
		);
		return { worlds, savedAt: String(data.savedAt || "") };
	} catch {
		return { worlds: [], savedAt: "" };
	}
}

function writePrivateUsers(names) {
	const users = Array.from(
		new Set(
			[EAGLER_PRIVATE_OWNER, ...names]
				.map((name) => String(name || "").trim().toLowerCase())
				.filter(Boolean),
		),
	).sort();
	fs.mkdirSync(path.dirname(EAGLER_PRIVATE_USERS_FILE), { recursive: true, mode: 0o700 });
	fs.writeFileSync(EAGLER_PRIVATE_USERS_FILE, JSON.stringify(users, null, 2), {
		mode: 0o600,
	});
	privateUsersCache = { at: 0, value: null };
	return users;
}

function syncPrivateWorld(worldName = "") {
	const snapshot = eaglerSnapshotFile(EAGLER_PRIVATE_OWNER);
	if (!fs.existsSync(snapshot)) {
		throw new Error("No hay ningún mundo guardado para el propietario.");
	}
	const info = ownerSnapshotInfo();
	const chosen =
		String(worldName || "").trim() ||
		(info.worlds.length === 1 ? info.worlds[0].name : "");
	if (!chosen) throw new Error("Selecciona un mundo para compartir.");
	if (!info.worlds.some((world) => world.name === chosen)) {
		throw new Error("El mundo seleccionado no existe en el snapshot guardado.");
	}
	const worldDir = path.join(EAGLER_PRIVATE_STAGING, "world");
	fs.rmSync(worldDir, { recursive: true, force: true });
	fs.mkdirSync(worldDir, { recursive: true });
	execFileSync("python3", [EAGLER_CONVERT_SCRIPT, snapshot, worldDir, chosen], {
		timeout: 30000,
		stdio: ["ignore", "pipe", "pipe"],
	});
	fs.writeFileSync(path.join(EAGLER_PRIVATE_STAGING, "ready"), new Date().toISOString(), {
		mode: 0o644,
	});
	return chosen;
}

function eaglerRole(user) {
	const roles = Array.isArray(user?.roles) && user.roles.length
		? user.roles.map(String)
		: [String(user?.role || "user")];
	if (roles.includes("creator")) return "creator";
	if (roles.includes("admin")) return "admin";
	if (roles.includes("moderator")) return "mod";
	return "user";
}

let deviceKeyCache = null;
function deviceIdFromUpgrade(req) {
	const raw =
		cookieValue(req, "__Host-pw_device") || cookieValue(req, "pw_device");
	const [id, signature] = String(raw || "").split(".");
	if (!/^[a-f0-9]{32}$/i.test(id || "") || !/^[a-f0-9]{16}$/i.test(signature || "")) return "";
	try {
		if (!deviceKeyCache) {
			deviceKeyCache = fs.readFileSync(path.join(__dirname, "data", "device.key"), "utf8").trim();
		}
		const expected = crypto
			.createHmac("sha256", deviceKeyCache)
			.update(id)
			.digest("hex")
			.slice(0, 16);
		return crypto.timingSafeEqual(
			Buffer.from(signature.toLowerCase()),
			Buffer.from(expected),
		)
			? id
			: "";
	} catch {
		return "";
	}
}

// Usuario actual del socket (sin emitir cookie nueva en el upgrade).
function upgradeDevice(req) {
	if (req._deviceId) return req._deviceId;
	const id = deviceIdFromUpgrade(req);
	if (id) req._deviceId = id;
	return id;
}

/* Controles que el middleware HTTP aplica pero que el upgrade WebSocket
 * saltaba: bans de IP/usuario/dispositivo, bloqueo efectivo, pánico y
 * MFA obligatoria de personal. Devuelve true si el upgrade debe denegarse. */
function upgradeAccessDenied(req, session, currentUser, settings, { checkSchedule = true } = {}) {
	if (!session) return true;
	if (currentUser?.effectivelyBlocked) return true;
	if (isUserBanned(session.username)) return true;
	const ip = clientIp(req);
	if (isBanned(ip)) return true;
	const device = upgradeDevice(req);
	if (device && (isDeviceBannedFor(device, session.username, ip) || panicUntil(device))) {
		return true;
	}
	if (
		settings.requireMfaForStaff &&
		isStaffRole(currentUser?.role || session.role) &&
		!isMfaEnabled(session.username)
	) {
		return true;
	}
	if (checkSchedule && !isAdminRole(session.role) && !isUserScheduleOpen(currentUser, settings.timezone)) {
		// Lo gestiona el llamante para registrar cuarentena; aquí solo señalamos.
		return true;
	}
	return (
		(isStaffRole(session.role) && !settings.proxyAllowStaffBrowsing) ||
		(settings.quarantineMode && !isAdminRole(session.role)) ||
		(settings.maintenanceMode && !isAdminRole(session.role)) ||
		!!session.mustChangePassword
	);
}

function loadEaglerGatewaySecret() {
	const fromEnv = String(process.env.EAGLER_GATEWAY_SECRET || "").trim();
	if (fromEnv) return fromEnv;
	const file = path.join(__dirname, "data", "eagler-gateway-secret");
	try {
		const value = fs.readFileSync(file, "utf8").trim();
		if (value.length >= 32) return value;
	} catch {}
	const secret = crypto.randomBytes(32).toString("base64url");
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
		fs.writeFileSync(file, secret, { mode: 0o600 });
	} catch {}
	return secret;
}
const EAGLER_GATEWAY_SECRET = loadEaglerGatewaySecret();

function rejectUpgrade(socket, status, message) {
	try {
		const body = message || "";
		socket.write(
			`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
		);
	} catch {}
	socket.destroy();
}

function accessTokenFromUpgrade(req) {
	const cookie =
		cookieValue(req, ACCESS_COOKIE) || cookieValue(req, LEGACY_ACCESS_COOKIE);
	if (cookie) return cookie;
	try {
		return new URL(String(req.url || "/"), "http://internal").searchParams.get("t") || "";
	} catch {
		return "";
	}
}

function verifyUpgradeAccessToken(req, session) {
	const raw = accessTokenFromUpgrade(req);
	if (!raw) return null;
	const record = lookupAccessToken(raw);
	if (!accessTokenMatches(record, session)) return null;
	touchAccessToken(record, {
		path: req.url || "/",
		method: "WS",
		ip: req.ip || "",
		userAgent: String(req.headers?.["user-agent"] || ""),
		expiresAt: session.expires,
	});
	return record;
}

function handleEaglerUpgrade(req, socket, head, options = {}) {
	const origin = req.headers.origin;
	if (!origin) {
		rejectUpgrade(socket, "403 Forbidden", "Origen no permitido");
		return;
	}
	try {
		if (new URL(origin).host !== req.headers.host) {
			rejectUpgrade(socket, "403 Forbidden", "Origen no permitido");
			return;
		}
	} catch {
		rejectUpgrade(socket, "403 Forbidden", "Origen no valido");
		return;
	}

	const session = getSession(req);
	const settings = getSettings();
	const currentUser = session ? getUser(session.username) : null;
	if (session?.testUser || currentUser?.testUser) {
		rejectUpgrade(
			socket,
			"403 Forbidden",
			"Las cuentas de prueba no tienen acceso a servidores reales",
		);
		return;
	}
	if (upgradeAccessDenied(req, session, currentUser, settings)) {
		if (settings.quarantineMode) {
			if (session) {
				recordQuarantineAttempt(
					req,
					session,
					"eagler",
					"Conexion WebSocket Eaglercraft rechazada",
				);
			} else {
				metric("quarantine_rejected_total");
			}
		}
		rejectUpgrade(
			socket,
			session ? "403 Forbidden" : "401 Unauthorized",
			session ? "Acceso no permitido" : "Inicia sesion para jugar",
		);
		return;
	}

	if (!verifyUpgradeAccessToken(req, session)) {
		rejectUpgrade(socket, "403 Forbidden", "Token de acceso no valido");
		return;
	}

	if (options.private && !privateUserAllowed(session.username)) {
		rejectUpgrade(socket, "403 Forbidden", "No tienes acceso a este mundo privado");
		return;
	}

	let concursoKind = "";
	if (options.concurso) {
		concursoKind = concursoAccessKind(
			session.username,
			currentUser?.role || session.role,
		);
		if (concursoKind === "blocked") {
			rejectUpgrade(socket, "403 Forbidden", "El torneo aún no ha empezado");
			return;
		}
	}

	const targetHost = options.host || EAGLER_HOST;
	const targetPort = options.port || EAGLER_PORT;
	const upstream = net.connect(targetPort, targetHost, () => {
		const headers = [];
		for (let i = 0; i < req.rawHeaders.length; i += 2) {
			const name = String(req.rawHeaders[i] || "");
			const value = String(req.rawHeaders[i + 1] || "");
			const lower = name.toLowerCase();
			if (
				lower === "host" ||
				lower === "x-real-ip" ||
				lower === "x-forwarded-for" ||
				lower === "cookie" ||
				lower === "authorization" ||
				lower === "proxy-connection" ||
				lower === "x-proxy-user" ||
				lower === "x-proxy-role" ||
				lower === "x-proxy-concurso" ||
				lower === "x-proxy-gateway-secret"
			) {
				continue;
			}
			headers.push(`${name}: ${value}`);
		}
		headers.push(`Host: ${targetHost}:${targetPort}`);
		headers.push(`X-Real-IP: ${req.ip || ""}`);
		const proxyUser = String(session.username || "")
			.replace(/[^\x20-\x7e]/g, "")
			.slice(0, 64);
		headers.push(`X-Proxy-User: ${proxyUser}`);
		headers.push(`X-Proxy-Role: ${eaglerRole(currentUser)}`);
		headers.push(`X-Proxy-Gateway-Secret: ${EAGLER_GATEWAY_SECRET}`);
		if (concursoKind) headers.push(`X-Proxy-Concurso: ${concursoKind}`);
		upstream.write(`GET / HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`);
		if (head && head.length) upstream.write(head);
		upstream.pipe(socket);
		socket.pipe(upstream);
	});

	trackEagler(
		session.id,
		session.username,
		socket,
		options.private ? "private" : options.concurso ? "concurso" : "public",
		upgradeDevice(req),
	);
	upstream.on("error", () => {
		try {
			socket.destroy();
		} catch {}
	});
	socket.on("error", () => {
		try {
			upstream.destroy();
		} catch {}
	});
	socket.on("close", () => {
		try {
			upstream.destroy();
		} catch {}
	});
}

server.on("upgrade", (req, socket, head) => {
	req.ip = clientIp(req);
	if (req.url && req.url.startsWith("/terbium/")) {
		terbiumUpgrade(req, socket, head);
		return;
	}
	if (req.url && req.url.startsWith("/eagler-private/")) {
		handleEaglerUpgrade(req, socket, head, {
			private: true,
			host: EAGLER_PRIVATE_HOST,
			port: EAGLER_PRIVATE_PORT,
		});
		return;
	}
	if (req.url && req.url.startsWith("/eagler-concurso/")) {
		handleEaglerUpgrade(req, socket, head, {
			concurso: true,
			host: EAGLER_CONCURSO_HOST,
			port: EAGLER_CONCURSO_PORT,
		});
		return;
	}
	if (req.url && req.url.startsWith("/eagler/")) {
		handleEaglerUpgrade(req, socket, head);
		return;
	}
	if (!req.url || !req.url.startsWith("/wisp/")) {
		socket.destroy();
		return;
	}
	const origin = req.headers.origin;
	if (!origin) {
		socket.destroy();
		return;
	}
	try {
		if (new URL(origin).host !== req.headers.host) {
			socket.destroy();
			return;
		}
	} catch {
		socket.destroy();
		return;
	}
	const session = getSession(req);
	const settings = getSettings();
	const currentUser = session ? getUser(session.username) : null;
	if (session?.testUser || currentUser?.testUser) {
		socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
		socket.destroy();
		return;
	}
	if (upgradeAccessDenied(req, session, currentUser, settings)) {
		if (settings.quarantineMode) {
			if (session) {
				recordQuarantineAttempt(
					req,
					session,
					"wisp",
					"Conexión WebSocket Wisp rechazada",
				);
			} else {
				metric("quarantine_rejected_total");
			}
		}
		socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
		socket.destroy();
		return;
	}
	if (!verifyUpgradeAccessToken(req, session)) {
		rejectUpgrade(socket, "403 Forbidden", "Token de acceso no valido");
		return;
	}
	const connectionLimit = wispConnectionLimit(session.username);
	if (!connectionLimit.allowed) {
		metric("wisp_connections_throttled_total");
		socket.write("HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\n\r\n");
		socket.destroy();
		return;
	}
	trackWisp(session.id, session.username, socket, upgradeDevice(req));
	metric("wisp_connections_total");
	wisp.routeRequest(req, socket, head, {
		username: session.username,
		isAdmin: () => isAdminRole(getUser(session.username)?.role),
		isHostBlocked: (hostname) => {
			const user = getUser(session.username);
			return checkHostPolicy(user, hostname).blocked;
		},
	});
});

if (!sharedDataReadOnly()) syncClassChats();

const ADBLOCK_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

async function ensureAdblockFresh() {
	if (sharedDataReadOnly()) return;
	const stats = adblockStats();
	if (
		stats.count &&
		stats.updatedAt &&
		Date.now() - new Date(stats.updatedAt).getTime() < ADBLOCK_REFRESH_MS
	) {
		return;
	}
	try {
		const result = await updateBlocklist();
		if (result.ok && !result.skipped) {
			console.log(`[adblock] Lista actualizada: ${result.count} dominios`);
		} else if (result.error) {
			console.error(`[adblock] No se pudo actualizar: ${result.detail || result.error}`);
		}
	} catch (err) {
		console.error("[adblock] Error actualizando la lista:", err.message);
	}
}

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT) || 3030;
server.listen(PORT, HOST, () => {
	console.log(`Proxy web escuchando en http://${HOST}:${PORT}`);
	const stats = adblockStats();
	console.log(`[adblock] ${stats.count} dominios en la lista real`);
	ensureAdblockFresh().catch(() => {});
	setInterval(() => ensureAdblockFresh().catch(() => {}), 12 * 60 * 60 * 1000).unref();
	cleanupInviteAvatars();
	setInterval(cleanupInviteAvatars, 30 * 60 * 1000).unref();
});
