# Threat model: Scramjet Web Proxy
<!-- threat-model-format: 1 -->

## System
Self-hosted Node.js 22 / Express web proxy (Scramjet + Wisp) with accounts, roles and groups, chat, supervision, Localify media and games (`README.md`, `package.json`). The app binds loopback by default (Node 3030 in `server.js`/`deploy/*`) and is intended to be published only over HTTPS, which Scramjet service workers require; repo examples show Apache/HAProxy/Caddy and Tailscale Funnel on `:8443` in front of it (assumed for the live instance beyond the templates in `deploy/`). Primary documented use is a single school/classroom (assumed): students and staff, with the creator as owner-operator (`PRODUCT.md`). Roles are `user`/`moderator`/`admin`/`creator`, plus combinable specialists `designer`/`pentester`/`qa` (`roles.js`). Runtime state lives in `data/` and `backups/` and is excluded from git (`README.md`); deployment templates in `deploy/`, Docker (`Dockerfile`, `docker-compose.yml`, `Caddyfile`) and the Java plugins under `eaglercraft-*-plugin/` ship as code/templates, while Minecraft servers, NFS and the reverse proxy run outside this repo (assumed).

## Principals
- P1 Anonymous remote visitor (incl. invite-link and public Localify-link holder): controls login/invite/public-link requests, URLs, headers and cookies. Trusted for: nothing.
- P2 Remote website reached through the proxy (malicious or compromised proxied origin): controls rewritten HTML/JS/media executed in the user's browser on the app origin (separate-origin isolation is documented as pending in `README.md`). Trusted for: nothing.
- P3 External providers (support/security AI, adblock/category lists, lyrics/metadata, Minecraft upstreams): control returned text, lists, metadata and game traffic consumed by the server. Trusted for: nothing; responses are data.
- P4 Test/sandbox account (any underlying role, incl. admin): controls requests sent to the sandbox/demo environment. Trusted for: nothing outside the sandbox.
- P5 Authenticated user (`user`): controls own profile, bookmarks/history/agenda, vault blobs, chat/media/game input and proxied target URLs. Trusted for: own data only.
- P6 Specialist user (`designer`/`pentester`/`qa`, combinable with P5): also controls design/pentest/QA tool and report input. Trusted for: the matching specialist tool.
- P7 Moderator: controls supervision, blocking and session closing for lower-rank users, within `roles.js`. Trusted for: staff tasks below admin.
- P8 Administrator (`admin`): controls settings, groups and user/moderator management, backups and announcements. Trusted for: admin tasks except managing admins/creator.
- P9 Creator (owner account): controls all app data incl. admins, reports triage and system settings. Trusted for: full application control.
- P10 Operator/host: controls host OS, environment/secrets, `data/`+`backups/`, NFS and the HTTPS reverse proxy. Trusted for: host and deployment.

## Assets
- A1 Credentials and sessions: password hashes, MFA secrets/recovery codes, session/access/device tokens; loss enables account takeover.
- A2 Private user data: activity/history, audit, chat messages/attachments, screen frames, vault ciphertexts, avatars, bookmarks, agenda; loss exposes classroom users.
- A3 Role/group/policy integrity: roles, groups, schedules, site lists, quarantine and settings; tampering grants access or removes supervision.
- A4 Host and network position: server filesystem/code, outbound IP used for proxied traffic, backup/Wisp/sandbox secrets; loss enables proxy abuse or host compromise.
- A5 Availability and quotas: Wisp streams/bandwidth, uploads, media and server CPU/disk; loss denies the classroom service.
- A6 Shared content integrity: Localify library/shares, Eaglercraft snapshots, chat channels, concurso state; tampering destroys shared work or misattributes actions.
- A7 Backup confidentiality/integrity: encrypted backups and their key; loss exposes or destroys recoverable state.

## Wanted
- W1 Account takeover via login/MFA/session/access-token bypass or rate-limit evasion. Where: S1. Why: credentials gate every other surface. (assumed)
- W2 Privilege escalation to moderator/admin/creator, admin managing an admin, or any non-creator modifying the creator account or its data. Where: S1, S5. Why: the role hierarchy is a stated structural limit. (assumed)
- W3 Cross-user or cross-group read/write of private data (chat, vault, history, Localify shares, snapshots, screen views). Where: S3, S4, S5, S6, S7. Why: shared classroom accounts on shared devices. (assumed)
- W4 SSRF/private-destination reach or block/quarantine/schedule bypass via navigate-check or Wisp. Where: S2. Why: the server's network position is the product. (assumed)
- W5 Stored XSS/HTML injection or proxied same-origin content acting with a victim (esp. staff) session. Where: S2, S3, S4, S6. Why: proxied content shares the app origin today. (assumed)
- W6 Malicious upload (chat files, avatars, Localify audio/covers, announcement media): spoofed content, path escape, quota/disk exhaustion. Where: S3, S4, S6. Why: uploads are parsed and later served to others. (assumed)
- W7 Sandbox escape: a test account reading/writing real data, opening Wisp/Minecraft connections, or touching files/backups/logs. Where: S8, S2, S7. Why: test accounts may carry powerful underlying roles. (assumed)
- W8 Backup/settings/config exposure or tampering, incl. unauthenticated download/restore and screen-supervision abuse beyond rank. Where: S5, S10. Why: backups and settings override the live policy. (assumed)

## Not wanted

## Validation
- V1 A finding names the principal, the exact request/route, the handler path to the sink, and the invariant ID it breaks. (assumed)
- V2 An authorisation finding uses two distinct accounts/roles and shows the object/request each side may and may not reach. (assumed)
- V3 Syntax is checked by repo CI: `node --check` on the listed files plus `bash -n` (`.github/workflows/ci.yml`); no security test command is defined in `package.json`.

## Surfaces
### S1 Authentication, sessions, MFA and invites
- paths: `app.js`, `auth.js`, `mfa.js`, `invites.js`, `access-tokens.js`
- reached by: P1, P5, P7, P9
- input: username/password, CSRF token, MFA/recovery code, invite token with chosen username/password/group/avatar, session/access/device cookies, `next` URL.
- invariants:
  - I1 Passwords are scrypt hashes verified in constant time, with a dummy hash for unknown users. Enforced: `auth.js` `checkPassword`, `DUMMY_HASH`.
  - I2 Session and access tokens are stored/looked up hashed and bound to session, user and expiry. Enforced: `auth.js` `hashToken`, `createSession`; `app.js` `accessTokenMatches`.
  - I3 `POST /api/login` requires same-origin and a valid CSRF token before any credential check. Enforced: `app.js` `sameOrigin`, `validCsrf`.
  - I4 Login is throttled per IP, per account+IP and by account lockout, cleared only on success. Enforced: `app.js` `isIpRateLimited`, `isAccountIpRateLimited`, `isRateLimited`.
  - I5 TOTP codes are compared in constant time (±1 window) and recovery codes are stored SHA-256-hashed. Enforced: `mfa.js` `verifyTotp`, `hashRecovery`.
- sinks: session creation/revocation, `data/users.json` credential/MFA state, account creation from invites, audit log.

### S2 Wisp/Scramjet proxied browsing and navigation policy
- paths: `app.js`, `host-policy.js`, `net-guard.js`, `wisp-token.js`, `wisp-worker.js`, `scripts/patch-wisp.mjs`, `categories.js`, `adblock.js`, `sw.js`, `public/index.js`
- reached by: P5, P6, P8, P9 (staff browsing only when the setting allows it); P2 supplies proxied content
- input: target URLs/hosts/ports in the Wisp protocol, `Origin`, Scramjet-rewritten pages/media, `Range` requests.
- invariants:
  - I1 `/api/navigate-check` accepts only http(s) URLs without embedded credentials and rejects private/loopback/RFC1918/CGNAT/link-local/ULA and mapped private IPv6 destinations after DNS resolution. Enforced: `app.js` `isPrivateDestination` call; `net-guard.js` `isPrivateDestination`, `isPrivateIp`.
  - I2 Every `/wisp/` upgrade requires same-origin `Origin`, a valid session+access token, and passes quarantine/maintenance/schedule/staff-browsing/test-user checks. Enforced: `app.js` `verifyUpgradeAccessToken` in the `server.on("upgrade")` handler.
  - I3 Global/group/user site blocks, allowlists, categories, quarantine and schedules are applied to proxied hosts (admin-role exempt). Enforced: `host-policy.js` `checkHostPolicy`, `checkUrlPolicy`; `wisp-worker.js` `checkHostPolicy` call.
  - I4 Wisp tokens are HMAC-SHA256-signed, expiring, and carry per-user stream/connection/bandwidth limits. Enforced: `wisp-token.js` `createWispToken`, `verifyWispToken`; `wisp-worker.js` `readLimits`.
  - I5 Direct-IP destinations and UDP streams are denied, sensitive ports are blacklisted, and per-user stream/connection limits are enforced. Enforced: `wisp-worker.js` `wisp.options`; `app.js` `wispConnectionLimit`, `wispStreamLimit`.
- sinks: outbound TCP from the server to attacker-chosen destinations, streamed bodies to the browser, Wisp worker processes.

### S3 Authenticated account and personal data
- paths: `app.js`, `pages.js`, `auth.js`, `avatars.js`, `vault.js`, `bookmarks.js`, `activity.js`, `agenda.js`, `groups.js`, `public/vault.js`, `public/password-manager.js`
- reached by: P5, P6, P7, P8, P9
- input: profile/group choice, password change, avatar bytes, bookmark/history/agenda entries, vault salt/IV/ciphertext blobs.
- invariants:
  - I1 Routes after the global auth mount require a session/access token and enforce banned, schedule, quarantine/maintenance and must-change-password state. Enforced: `app.js` `requireAuth`.
  - I2 State-changing self-service requests require a same-origin request. Enforced: `app.js` `sameOrigin`.
  - I3 The server stores only caller-supplied vault salt/IV/ciphertext, keyed by the session username, with size and 500-entry limits. Enforced: `vault.js` `getVault`, `saveEntry`, `validBase64`.
  - I4 Avatars are accepted only when magic bytes match PNG/JPEG/WebP and size is within limit, stored under a hashed filename with mode `0600`. Enforced: `avatars.js` `detect`, `saveAvatar`.
- sinks: `data/users.json`, `data/vaults.json`, `data/avatars/`, bookmark/activity/agenda stores.

### S4 Chat, friends, support and attachments
- paths: `app.js`, `chat.js`, `friends.js`, `support-ai.js`, `support-ai-code.js`, `public/chat.js`, `public/chat-notify.js`
- reached by: P5, P6, P7, P8, P9; P3 answers support/security AI calls
- input: messages, channel/member IDs, friend requests, polls/reactions/aliases, uploaded files/voice notes, support ticket text.
- invariants:
  - I1 Channel read/post access is decided by public/staff/support-area/membership rules before any message operation. Enforced: `chat.js` `canSeeChannel`, `channelFor`.
  - I2 Only the author within the edit window may edit; pinning is moderator-only (computed in `enrichChatMessage`). Enforced: `app.js` `enrichChatMessage`; `chat.js` `editChatMessage`, `pinChatMessage`.
  - I3 Uploads are size-checked, MIME-allowlisted and magic-byte-checked for image/audio/PDF, subject to total/user quotas and a free-space check, stored as random `.bin` files mode `0600` outside any public dir. Enforced: `chat.js` `saveChatUpload`.
  - I4 Attachment lookup accepts only a 32-hex attachment id. Enforced: `chat.js` `getChatAttachment`.
- sinks: `data/chat.json`, `data/chat-uploads/`, push notifications, outbound support-AI (`OPENCODE_API_KEY`) requests.

### S5 Admin, moderation, supervision and security operations
- paths: `app.js`, `pages.js`, `roles.js`, `security.js`, `security-jev.js`, `user-review.js`, `traffic.js`, `audit.js`, `activity.js`, `reports.js`, `requests.js`
- reached by: P7, P8, P9
- input: target user/role/group, settings, site/schedule rules, bans/alerts, screen presence/frames/control events, CSV export filters.
- invariants:
  - I1 Admin areas are gated by staff/admin/creator route guards. Enforced: `app.js` `requireStaff`, `requireAdmin`, `requireCreator`; `roles.js` `isStaffRole`, `isAdminRole`.
  - I2 The `creator` role can never be assigned; only a creator manages admins, admins cannot manage admins/creator, moderators only plain users. Enforced: `roles.js` `canAssignRole`, `canManageRole`.
  - I3 Creator rows are hidden from non-creator staff in lists, monitoring and exports. Enforced: `app.js` `hideCreatorData`.
  - I4 Screen supervision requires a moderator-capable viewer whose rank is strictly above the target's. Enforced: `app.js` `canModerateScreens`, `canViewScreenTarget`, `canModerateScreenRequest`.
  - I5 Audit events form a SHA-256 hash chain verifiable against tampering. Enforced: `audit.js` `eventHash`, `verifyAudit`.
- sinks: user/role/group/settings stores, session revocation/kick, security bans/alerts, screen frames and control input to the target browser, CSV exports, external Jev classification.

### S6 Localify media
- paths: `app.js`, `localify.js`, `localify/**`, `public/localify-server.js`, `songs.js`, `lyrics.js`
- reached by: P5, P8, P9; P1 via public-token links (`?k=`)
- input: audio uploads and metadata, cover data-URLs, sharing targets (user/group/global/public), public-token query values.
- invariants:
  - I1 A track is accessible only to its owner, users/groups it is shared with, or global shares (creator/shared and admin/public moderation exceptions are coded explicitly). Enforced: `localify.js` `canAccessTrack`, `listTracks`.
  - I2 Public links require a `public`, `ready` track and a token compared in constant time, and are disabled by setting. Enforced: `localify.js` `getPublicTrack`.
  - I3 Track creation rejects non-audio type/extension and oversize files before processing. Enforced: `localify.js` `createTrack`.
  - I4 Public music pages/streams are rate- and concurrent-stream-limited per IP and send `no-store`/`noindex` headers. Enforced: `app.js` `publicMusicLimit`, `publicStreamLimit`.
- sinks: media filesystem and object stores, `ffprobe`/`music-metadata` parsing, outbound lyrics/metadata fetches, streaming bandwidth.

### S7 Games and Eaglercraft
- paths: `app.js`, `eaglercraft-worlds.js`, `games.js`, `concurso.js`, `beachroad-multiplayer.js`, `public/games/**`, `eaglercraft-plugin/**`, `eaglercraft-roles-plugin/**`, `eaglercraft-concurso-plugin/**`
- reached by: P5, P7, P8, P9; P3 Minecraft upstreams
- input: game client, snapshot JSON/deltas and version/expected-user headers, multiplayer WebSocket bytes, concurso state/kit requests, beachroad room/player state. Snapshots are per-account files seeded/synced with the shared library described in `README.md` (`app.js` `eaglerSnapshotFile`).
- invariants:
  - I1 Snapshot POSTs require a session before the 64 MB body parser runs, and the snapshot file is selected by session username. Enforced: `app.js` `eaglerSnapshotFile` and the `/api/eaglercraft/snapshot` session middleware.
  - I2 Eagler/concurso/private WebSocket upgrades require same-origin `Origin`, session+access token, and pass test-user, staff-browsing, quarantine/maintenance, schedule, private-world and concurso-access checks. Enforced: `app.js` `handleEaglerUpgrade`, `privateUserAllowed`, `concursoAccessKind`.
  - I3 Client-supplied `Cookie`/`Authorization`/`X-Forwarded-For`/`X-Proxy-*` headers are stripped upstream; identity/role headers are set from the server session. Enforced: `app.js` `handleEaglerUpgrade`.
  - I4 Snapshot writes are serialised through a single write chain. Enforced: `app.js` `withEaglerSnapshotLock`.
- sinks: snapshot/delta/backup files under `data/eaglercraft/worlds`, TCP proxying to Minecraft upstreams, in-repo Java plugin permission logic.

### S8 Sandbox / test accounts
- paths: `sandbox.js`, `app.js`, `deploy/webproxy-sandbox.service`
- reached by: P4
- input: any request carrying a test-account session, except static-asset/`/logout`/`/healthz` passthrough paths.
- invariants:
  - I1 Test sessions are diverted to the sandbox handler before normal route handlers, except GET/HEAD asset passthrough. Enforced: `app.js` `requireAuth`, `isSandboxPassthroughPath`; `sandbox.js` `handleSandboxRequest`.
  - I2 When configured, test requests are proxied to the separate demo backend with sandbox-secret headers; the demo accepts that trust only in upstream mode with a matching secret. Enforced: `app.js` `proxySandboxRequest`, `sandboxSecretMatches`.
  - I3 Test sessions are explicitly rejected on Wisp upgrades and Eagler upgrades. Enforced: `app.js` `server.on("upgrade")` handler, `handleEaglerUpgrade`.
  - I4 The demo backend unit is a loopback-only service with its own working/data directory (assumed to be the enabled live configuration when `WEBPROXY_SANDBOX_URL`/`WEBPROXY_SANDBOX_SECRET` are set). Enforced: `deploy/webproxy-sandbox.service` `WEBPROXY_SANDBOX_UPSTREAM`.
- sinks: demo-backend state served from `sandbox.js` in-memory fixtures (or the separate demo instance); no real store writes on this path.

### S9 Specialist tools and reports
- paths: `app.js`, `pages.js`, `reports.js`, `public/design-tools.js`, `public/pentest-tools.js`, `public/qa-tools.js`
- reached by: P6, P9
- input: report title/type/severity/URL/steps, design/pentest/QA tool inputs (colours, URLs, JWTs, hashes).
- invariants:
  - I1 `/design`, `/pentest` and `/qa` require the matching specialist role or creator. Enforced: `app.js` `requireTool`, `hasToolAccess`.
  - I2 `/reports` requires a reports role (`designer`/`pentester`/`qa`/`creator`). Enforced: `app.js` `requireReportsAccess`; `roles.js` `isReportsRole`.
  - I3 Staff report triage under `/admin/reports` is creator-only. Enforced: `app.js` `requireCreator`.
- sinks: reports store, triage notes/status changes and report deletion.

### S10 Deployment, configuration, backups and storage guard
- paths: `server.js`, `data-guard.js`, `maintenance.js`, `settings.js`, `backup.js`, `setup.sh`, `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `deploy/**`, `scripts/**`, `.github/workflows/**`
- reached by: P10; P8, P9 via admin backup endpoints; P1 via the public HTTPS front end
- input: environment variables, settings form values, backup names, tunnel/reverse-proxy and systemd/Docker configuration.
- invariants:
  - I1 When shared data is required, `app.js` is not imported (so `data/` is neither read nor written) until the guard passes; otherwise only the maintenance server runs. Enforced: `server.js` `sharedDataReady` guard; `data-guard.js` `sharedDataReady`.
  - I2 Read-only fallback mode latches until restart once local-data fallback is detected. Enforced: `data-guard.js` `sharedDataReadOnly`.
  - I3 Backups are AES-256-GCM encrypted with a `0600` key file and contain sanitised users (no password hashes in the payload builder). Enforced: `backup.js` `encrypt`, `backupKey`, `sanitizedUsers`.
  - I4 Backup file selection is basename-only and `.enc`-only. Enforced: `backup.js` `backupPath`.
  - I5 Backup create/download/restore endpoints require admin + same-origin. Enforced: `app.js` `requireAdmin`, `sameOrigin` (backup routes).
- sinks: `data/` and `backups/` filesystems, systemd/Docker/Apache/HAProxy/Caddy configuration, outbound adblock-list updates, CI `postinstall` Wisp patching.

## Global invariants
- G1 No non-creator can assign the creator role or manage a creator target, on any surface. Enforced: `roles.js` `canAssignRole`, `canManageRole`.
- G2 Test/sandbox accounts never obtain real Wisp or Eaglercraft upstream connections. Enforced: `app.js` `handleEaglerUpgrade` and the Wisp branch of `server.on("upgrade")`.
- G3 Admin-role users are exempt from host/schedule policy in the policy layer, while staff proxy browsing is separately gated in the upgrade handlers. Enforced: `host-policy.js` `checkHostPolicy`, `checkUrlPolicy`; `app.js` `handleEaglerUpgrade`.
- G4 Administrative/security actions are recorded in the hash-chained audit log. Enforced: `audit.js` `addAudit`, `verifyAudit`.
