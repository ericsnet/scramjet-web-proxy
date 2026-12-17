(function () {
	"use strict";
	const initialEl = document.getElementById("concurso-initial");
	if (!initialEl) return;
	let state;
	try {
		state = JSON.parse(initialEl.textContent || "{}");
	} catch {
		return;
	}
	let serverOffset = 0;

	const esc = (value) =>
		String(value ?? "").replace(/[&<>"']/g, (char) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]),
		);

	const eventLabels = {
		hit: "Golpe",
		death: "Muerte",
		round: "Asalto",
		join: "Entrada",
		quit: "Salida",
	};

	function feedItem(event) {
		if (!event) return "";
		return `<p class="tv-feed-item"><time>${esc(fmt(event.at))}</time><strong>${esc(eventLabels[event.type] || event.type || "Evento")}</strong> ${esc(event.player || "")} ${esc(event.detail || "")}</p>`;
	}

	const statusLabels = {
		pending: "Pendiente",
		called: "Llamado",
		live: "En curso",
		review: "VAR",
		done: "Finalizado",
		forfeit: "Incomparecencia",
		bye: "Pase directo",
		"needs-staff": "Revisar",
	};

	function fmt(iso) {
		if (!iso) return "Sin hora";
		try {
			return new Intl.DateTimeFormat("es-ES", {
				timeZone: "Europe/Madrid",
				weekday: "short",
				day: "2-digit",
				month: "short",
				hour: "2-digit",
				minute: "2-digit",
				hour12: false,
			}).format(new Date(iso));
		} catch {
			return String(iso).slice(0, 16).replace("T", " ");
		}
	}

	function matchCard(match, compact = false) {
		if (!match) return "";
		const score = `${match.scoreA ?? 0}–${match.scoreB ?? 0}`;
		const label = match.roundLabel || (match.phase === "group" ? `Grupo ${match.group}` : "");
		return `<article class="concurso-match${compact ? " is-compact" : ""} status-${esc(match.status)}">
  <div class="concurso-match-top">
    <span class="concurso-match-round">${esc(label)}</span>
    <span class="badge status-${esc(match.status)}">${esc(statusLabels[match.status] || match.status)}</span>
  </div>
  <div class="concurso-duel">
    <span class="concurso-player">${match.playerA ? esc(match.playerA) : `<span class="muted">${esc(match.sourceLabelA || "Por determinar")}</span>`}</span>
    <strong class="concurso-score">${esc(score)}</strong>
    <span class="concurso-player">${match.playerB ? esc(match.playerB) : `<span class="muted">${esc(match.sourceLabelB || "Por determinar")}</span>`}</span>
  </div>
  <div class="concurso-match-meta">
    <span>${esc(fmt(match.scheduledAt))}</span>
    ${match.modifierLabel ? `<span class="badge">${esc(match.modifierLabel)}</span>` : ""}
    ${match.handicap ? `<span class="badge">Hándicap: ${esc(match.handicap.player)}</span>` : ""}
  </div>
</article>`;
	}

	function drawMap(canvas, live, arena, currentMatch) {
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		const width = canvas.width;
		const height = canvas.height;
		ctx.clearRect(0, 0, width, height);
		ctx.fillStyle = "#111318";
		ctx.fillRect(0, 0, width, height);
		const minX = Number(arena?.minX ?? -25);
		const maxX = Number(arena?.maxX ?? 25);
		const minZ = Number(arena?.minZ ?? -25);
		const maxZ = Number(arena?.maxZ ?? 25);
		const pad = 48;
		const spanX = Math.max(1, maxX - minX);
		const spanZ = Math.max(1, maxZ - minZ);
		const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
		const offsetX = (width - spanX * scale) / 2;
		const offsetY = (height - spanZ * scale) / 2;
		const px = (x) => offsetX + (Number(x) - minX) * scale;
		const py = (z) => offsetY + (Number(z) - minZ) * scale;

		ctx.strokeStyle = "rgba(255,255,255,0.08)";
		ctx.lineWidth = 1;
		for (let i = 0; i <= 10; i += 1) {
			const x = offsetX + (spanX * scale * i) / 10;
			const y = offsetY + (spanZ * scale * i) / 10;
			ctx.beginPath();
			ctx.moveTo(x, offsetY);
			ctx.lineTo(x, offsetY + spanZ * scale);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(offsetX, y);
			ctx.lineTo(offsetX + spanX * scale, y);
			ctx.stroke();
		}
		ctx.strokeStyle = "rgba(255,255,255,0.35)";
		ctx.lineWidth = 2;
		ctx.strokeRect(offsetX, offsetY, spanX * scale, spanZ * scale);

		for (const obstacle of Array.isArray(arena?.obstacles) ? arena.obstacles : []) {
			const x1 = px(obstacle.minX ?? obstacle.x ?? 0);
			const z1 = py(obstacle.minZ ?? obstacle.z ?? 0);
			const x2 = px(obstacle.maxX ?? (obstacle.x ?? 0) + (obstacle.w ?? 1));
			const z2 = py(obstacle.maxZ ?? (obstacle.z ?? 0) + (obstacle.h ?? 1));
			ctx.fillStyle = "rgba(220,220,220,0.16)";
			ctx.fillRect(Math.min(x1, x2), Math.min(z1, z2), Math.abs(x2 - x1), Math.abs(z2 - z1));
		}

		const players = live?.players || {};
		const entries = [];
		const names = [currentMatch?.playerA, currentMatch?.playerB].filter(Boolean);
		for (const name of names) {
			const key = Object.keys(players).find(
				(candidate) => String(candidate).toLowerCase() === String(name).toLowerCase(),
			);
			const info = key ? players[key] : null;
			if (!info || info.x == null || info.z == null) continue;
			entries.push({ name, info });
		}
		if (!entries.length) {
			ctx.fillStyle = "rgba(255,255,255,0.65)";
			ctx.font = "600 18px system-ui, sans-serif";
			ctx.textAlign = "center";
			ctx.fillText(
				live?.available ? "Esperando posiciones del combate…" : "Sin datos del servidor",
				width / 2,
				height / 2,
			);
			return;
		}
		for (const [index, entry] of entries.entries()) {
			const { name, info } = entry;
			const x = px(info.x);
			const y = py(info.z);
			const color = index === 0 ? "#5ea0ff" : "#ff7a59";
			ctx.beginPath();
			ctx.arc(x, y, 13, 0, Math.PI * 2);
			ctx.fillStyle = color;
			ctx.fill();
			ctx.strokeStyle = "#fff";
			ctx.lineWidth = 2;
			ctx.stroke();
			ctx.fillStyle = "#fff";
			ctx.font = "600 14px system-ui, sans-serif";
			ctx.textAlign = "center";
			ctx.fillText(name, x, y - 22);
			const hp = Math.max(0, Math.min(20, Number(info.hp ?? info.health ?? 20)));
			ctx.fillStyle = "rgba(0,0,0,0.55)";
			ctx.fillRect(x - 24, y + 18, 48, 6);
			ctx.fillStyle = hp > 8 ? "#52c41a" : hp > 4 ? "#faad14" : "#ff4d4f";
			ctx.fillRect(x - 24, y + 18, 48 * (hp / 20), 6);
			if (info.alive === false) {
				ctx.strokeStyle = "#ff4d4f";
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.moveTo(x - 10, y - 10);
				ctx.lineTo(x + 10, y + 10);
				ctx.moveTo(x + 10, y - 10);
				ctx.lineTo(x - 10, y + 10);
				ctx.stroke();
			}
		}
	}

	function livePlayer(live, name) {
		if (!live?.players || !name) return null;
		const key = Object.keys(live.players).find(
			(candidate) => String(candidate).toLowerCase() === String(name).toLowerCase(),
		);
		return key ? live.players[key] : null;
	}

	function renderHints(data) {
		const box = document.getElementById("concurso-admin-hints");
		if (!box || !state.canVar) return;
		const hints = [];
		if (data.status === "live") hints.push({ text: "El torneo está en directo.", tone: "ok" });
		if (data.status === "finished") hints.push({ text: "El torneo ha terminado.", tone: "warn" });
		const match = data.currentMatch;
		if (!match) {
			hints.push({ text: "No hay combate activo.", tone: "" });
		} else {
			hints.push({
				text: `${match.roundLabel || (match.phase === "group" ? `Grupo ${match.group}` : "Combate")} · ${match.playerA || "?"} vs ${match.playerB || "?"} · ${statusLabels[match.status] || match.status}`,
				tone: match.status === "live" ? "ok" : "",
			});
			const a = livePlayer(data.live, match.playerA);
			const b = livePlayer(data.live, match.playerB);
			const presence = (name, info) =>
				info?.inTournament
					? `${name}: dentro${info.inArena ? " de la arena" : ""} (${Math.max(0, Math.round(info.health ?? 20))} HP)`
					: `${name}: no ha entrado`;
			if (match.playerA) hints.push({ text: presence(match.playerA, a), tone: a?.inTournament ? "" : "danger" });
			if (match.playerB) hints.push({ text: presence(match.playerB, b), tone: b?.inTournament ? "" : "danger" });
			if (match.status === "called" && match.entryDeadlineAt) {
				const left = Math.max(0, new Date(match.entryDeadlineAt).getTime() - (Date.now() - serverOffset));
				hints.push({
					text: `Tiempo para entrar: ${Math.ceil(left / 1000)} s. Si no entra uno, gana el otro.`,
					tone: left < 60000 ? "danger" : "warn",
				});
			}
			if (match.roundEndsAt) {
				const left = new Date(match.roundEndsAt).getTime() - (Date.now() - serverOffset);
				if (left <= 0) hints.push({ text: "Tiempo de asalto agotado: posible empate. El staff decide.", tone: "danger" });
			}
			if (data.live?.possibleDraw) {
				hints.push({ text: "Posible empate: los dos han muerto en el mismo asalto.", tone: "danger" });
			}
			const deaths = (data.live?.events || []).filter((event) => event.type === "death");
			for (const death of deaths.slice(-3)) {
				hints.push({
					text: `${death.player || "Jugador"} ha muerto. ${death.detail || ""}`.trim(),
					tone: "warn",
				});
			}
		}
		box.innerHTML = hints.length
			? hints
					.map(
						(hint) =>
							`<p class="concurso-hint ${hint.tone || ""}">${esc(hint.text)}</p>`,
					)
					.join("")
			: '<p class="muted">Sin avisos.</p>';
	}

	function renderVarEvents(data) {
		const box = document.getElementById("concurso-var-events");
		if (!box) return;
		const events = (data.live?.events || []).slice(-40).reverse();
		if (!events.length) {
			box.innerHTML = '<p class="empty">Sin eventos del servidor todavía.</p>';
			return;
		}
		box.innerHTML = events
			.map(
				(event) =>
					`<p>${esc(fmt(event.at))} · ${esc(event.type || "evento")} · ${esc(event.player || "")} ${esc(event.detail || "")}</p>`,
			)
			.join("");
	}

	function updateLive(data) {
		if (data.serverNow) {
			serverOffset = Date.now() - new Date(data.serverNow).getTime();
		}
		state.matches = data.matches || state.matches;
		state.currentMatch = data.currentMatch || null;
		state.comments = data.comments || state.comments;
		state.live = data.live || state.live;
		state.arena = data.arena || state.arena;
		const current = document.getElementById("concurso-current");
		if (current) current.innerHTML = matchCard(state.currentMatch);
		const results = (state.matches || [])
			.filter((match) => ["done", "forfeit"].includes(match.status))
			.slice(-4)
			.reverse();
		const table = document.getElementById("concurso-live-table");
		if (table) {
			table.innerHTML = results.length
				? results.map((match) => matchCard(match, true)).join("")
				: '<p class="empty">Todavía no hay resultados.</p>';
		}
		const upcoming = (state.matches || [])
			.filter(
				(match) =>
					match.status === "pending" &&
					match.playerA &&
					match.playerB &&
					match.scheduledAt &&
					match.id !== state.currentMatch?.id &&
					(!state.currentMatch?.scheduledAt ||
						String(match.scheduledAt) >= String(state.currentMatch.scheduledAt)),
			)
			.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)))[0];
		const next = document.getElementById("concurso-next");
		if (next) {
			next.innerHTML = upcoming
				? matchCard(upcoming, true)
				: '<p class="empty">No hay más combates pendientes.</p>';
		}
		const feed = document.getElementById("concurso-live-feed");
		if (feed) {
			const events = (data.live?.events || []).slice(-6).reverse();
			feed.innerHTML = events.length
				? events.map(feedItem).join("")
				: '<p class="tv-empty">Esperando movimientos del servidor.</p>';
		}
		const comments = document.getElementById("concurso-comments");
		if (comments) {
			comments.innerHTML = (state.comments || []).length
				? state.comments
						.map(
							(comment) =>
								`<p class="concurso-comment"><strong>${esc(comment.by)}</strong> <span class="muted">${esc(fmt(comment.at))}</span><br>${esc(comment.text)}</p>`,
						)
						.join("")
				: '<p class="empty">Sin comentarios todavía.</p>';
		}
		const presence = document.getElementById("concurso-live-presence");
		if (presence) {
			presence.textContent = data.live?.available
				? "Servidor conectado"
				: data.live?.stale
					? "Latido antiguo"
					: "Sin datos del servidor";
		}
		drawMap(
			document.getElementById("concurso-map"),
			data.live,
			data.arena || state.arena,
			data.currentMatch,
		);
		drawMap(
			document.getElementById("concurso-var-map"),
			data.live,
			data.arena || state.arena,
			data.currentMatch,
		);
		renderHints(data);
		renderVarEvents(data);
	}

	function tickClock() {
		const label = document.getElementById("concurso-live-status");
		if (!label) return;
		const match = state.currentMatch;
		if (!match) {
			label.textContent = "Sin combate activo.";
			return;
		}
		const now = Date.now() - serverOffset;
		if (match.status === "called" && match.entryDeadlineAt) {
			const left = Math.max(0, new Date(match.entryDeadlineAt).getTime() - now);
			const seconds = Math.ceil(left / 1000);
			label.textContent = `Tiempo para entrar: ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
			return;
		}
		if (match.status === "live" && match.roundEndsAt) {
			const left = Math.max(0, new Date(match.roundEndsAt).getTime() - now);
			const seconds = Math.ceil(left / 1000);
			label.textContent = `Asalto ${match.currentRound || 1} · ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
			return;
		}
		if (match.status === "review") {
			label.textContent = "VAR en pausa. Esperando decisión del staff.";
			return;
		}
		if (match.status === "needs-staff") {
			label.textContent = "El staff está revisando el combate.";
			return;
		}
		label.textContent = `${match.roundLabel || ""} · ${statusLabels[match.status] || match.status}`;
	}


	function initScheduleEditor() {
		const editor = document.querySelector("[data-schedule-editor]");
		const form = document.getElementById("concurso-settings-form");
		if (!editor || !form) return;
		const daysInput = form.querySelector('input[name="daysJson"]');
		const patternsInput = form.querySelector('input[name="patternsJson"]');
		const cancelledInput = form.querySelector('input[name="cancelledJson"]');
		const rowHtml = (kind) => {
			if (kind === "day") {
				return `<div class="tv-schedule-row" data-row="day">
  <label><span>Fecha</span><input type="date" data-day-date></label>
  <label><span>Inicio</span><input type="time" data-day-start></label>
  <label><span>Fin</span><input type="time" data-day-end></label>
  <button type="button" class="small" data-schedule-remove aria-label="Quitar jornada">Quitar</button>
</div>`;
			}
			if (kind === "pattern") {
				return `<div class="tv-schedule-row tv-schedule-row-pattern" data-row="pattern">
  <div class="tv-weekdays" role="group" aria-label="Días de la semana">
    ${[["L",1],["M",2],["X",3],["J",4],["V",5],["S",6],["D",0]].map(([label,value]) => `<label class="tv-weekday"><input type="checkbox" data-weekday value="${value}"><span>${label}</span></label>`).join("")}
  </div>
  <label><span>Inicio</span><input type="time" data-pattern-start></label>
  <label><span>Fin</span><input type="time" data-pattern-end></label>
  <label><span>Desde</span><input type="date" data-pattern-from></label>
  <label><span>Hasta</span><input type="date" data-pattern-until></label>
  <button type="button" class="small" data-schedule-remove aria-label="Quitar patrón">Quitar</button>
</div>`;
			}
			return `<div class="tv-schedule-row" data-row="cancelled">
  <label><span>Fecha cancelada</span><input type="date" data-cancelled-date></label>
  <button type="button" class="small" data-schedule-remove aria-label="Quitar fecha cancelada">Quitar</button>
</div>`;
		};
		const serialize = () => {
			const days = [...editor.querySelectorAll('[data-row="day"]')]
				.map((row) => ({
					date: row.querySelector("[data-day-date]")?.value || "",
					start: row.querySelector("[data-day-start]")?.value || "",
					end: row.querySelector("[data-day-end]")?.value || "",
				}))
				.filter((day) => day.date && day.start && day.end);
			const patterns = [...editor.querySelectorAll('[data-row="pattern"]')]
				.map((row) => ({
					weekdays: [...row.querySelectorAll("[data-weekday]:checked")].map((input) => Number(input.value)),
					start: row.querySelector("[data-pattern-start]")?.value || "",
					end: row.querySelector("[data-pattern-end]")?.value || "",
					from: row.querySelector("[data-pattern-from]")?.value || "",
					until: row.querySelector("[data-pattern-until]")?.value || "",
				}))
				.filter((pattern) => pattern.weekdays.length && pattern.start && pattern.end && pattern.from && pattern.until);
			const cancelled = [...editor.querySelectorAll('[data-row="cancelled"]')]
				.map((row) => row.querySelector("[data-cancelled-date]")?.value || "")
				.filter(Boolean);
			if (daysInput) daysInput.value = JSON.stringify(days);
			if (patternsInput) patternsInput.value = JSON.stringify(patterns);
			if (cancelledInput) cancelledInput.value = JSON.stringify(cancelled);
		};
		editor.addEventListener("click", (event) => {
			const add = event.target.closest("[data-schedule-add]");
			if (add) {
				const kind = add.dataset.scheduleAdd;
				const list = editor.querySelector(`[data-schedule-list="${kind}"]`);
				if (list) list.insertAdjacentHTML("beforeend", rowHtml(kind));
				return;
			}
			const remove = event.target.closest("[data-schedule-remove]");
			if (remove) remove.closest("[data-row]")?.remove();
		});
		form.addEventListener("submit", serialize);
		serialize();
	}

	document.querySelectorAll("[data-concurso-tab]").forEach((button) => {
		button.addEventListener("click", () => {
			const target = button.dataset.concursoTab;
			document.querySelectorAll("[data-concurso-tab]").forEach((item) => {
				const active = item === button;
				item.classList.toggle("active", active);
				item.setAttribute("aria-selected", active ? "true" : "false");
			});
			document.querySelectorAll("[data-concurso-panel]").forEach((panel) => {
				panel.classList.toggle("active", panel.dataset.concursoPanel === target);
			});
		});
	});

	async function poll() {
		try {
			const response = await fetch("/api/concurso/live", {
				credentials: "same-origin",
				cache: "no-store",
			});
			if (!response.ok) return;
			updateLive(await response.json());
			tickClock();
		} catch {}
	}

	function kitMessagesHtml(messages) {
		const labels = { player: "Jugador", staff: "Staff", system: "Sistema" };
		return (
			(messages || [])
				.map(
					(message) => `<div class="kit-msg is-${esc(message.from || "system")}">
  <span class="kit-msg-who">${esc(labels[message.from] || "Sistema")}</span>
  <p>${esc(message.text)}</p>
  <time>${esc(fmt(message.at))}</time>
</div>`,
				)
				.join("") || '<p class="empty">Todavía no hay mensajes.</p>'
		);
	}

	function initKitChatPolling() {
		const participantPanel = document.querySelector("[data-kit-request-panel]");
		const staffList = document.querySelector("[data-kit-staff-list]");
		if (!participantPanel && !staffList) return;
		let staffStamp = staffList
			? [...staffList.querySelectorAll("[data-kit-staff-panel]")]
					.map(
						(element) =>
							`${element.dataset.kitStaffId || ""}:${element.dataset.kitStaffStamp || ""}`,
					)
					.join("|")
			: "";
		let inFlight = false;
		async function poll() {
			if (inFlight || document.hidden) return;
			inFlight = true;
			try {
				const response = await fetch("/api/concurso/kit-request", {
					cache: "no-store",
					headers: { Accept: "application/json" },
				});
				if (!response.ok) return;
				const data = await response.json();
				if (participantPanel) {
					const request = data.request;
					if (
						!request ||
						request.id !== participantPanel.dataset.kitRequestId ||
						request.status !== participantPanel.dataset.kitRequestStatus ||
						(request.offeredKitId || "") !==
							(participantPanel.dataset.kitRequestOffer || "")
					) {
						location.reload();
						return;
					}
					const box = participantPanel.querySelector("[data-kit-chat-messages]");
					if (box) box.innerHTML = kitMessagesHtml(request.messages);
				}
				if (staffList) {
					const stamp = (data.requests || [])
						.map((request) => `${request.id}:${request.updatedAt}`)
						.join("|");
					if (stamp !== staffStamp) {
						const tag = document.activeElement?.tagName || "";
						if (!/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) {
							location.reload();
							return;
						}
					}
				}
			} catch {
			} finally {
				inFlight = false;
			}
		}
		setInterval(poll, 4000);
	}

	initScheduleEditor();
	initKitChatPolling();
	updateLive(state);
	tickClock();
	poll();
	setInterval(poll, 5000);
	setInterval(tickClock, 1000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) poll();
	});
})();
