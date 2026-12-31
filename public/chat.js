(() => {
	const box = document.getElementById("chat-messages");
	if (!box) return;
	if ("scrollRestoration" in history) history.scrollRestoration = "manual";

	const chatApp = document.querySelector(".chat-app");
	const showOnline = chatApp?.dataset.showOnline !== "0";
	const channelList = document.getElementById("chat-channel-list");
	const channelHidden = document.getElementById("chat-channel-hidden");
	const form = document.getElementById("chat-form");
	const input = document.getElementById("chat-input");
	const send = document.getElementById("chat-send");
	const counter = document.getElementById("chat-counter");
	const errorEl = document.getElementById("chat-error");
	const fileInput = document.getElementById("chat-file");
	const fileName = document.getElementById("chat-file-name");
	const lyricsChoice = document.getElementById("chat-lyrics-toggle");
	const includeLyrics = document.getElementById("chat-include-lyrics");
	const micButton = document.getElementById("chat-mic");
	const recorderBar = document.getElementById("chat-recorder");
	const recTimeEl = document.getElementById("chat-rec-time");
	const recWave = document.getElementById("chat-rec-wave");
	const recPreview = document.getElementById("chat-rec-preview");
	const recStop = document.getElementById("chat-rec-stop");
	const recSend = document.getElementById("chat-rec-send");
	const recCancel = document.getElementById("chat-rec-cancel");
	const aliasOpen = document.getElementById("chat-alias-open");
	const aliasDialog = document.getElementById("chat-alias-dialog");
	const aliasInput = document.getElementById("chat-alias-input");
	const aliasTargetInput = document.getElementById("chat-alias-target");
	const aliasSave = document.getElementById("chat-alias-save");
	const aliasClear = document.getElementById("chat-alias-clear");
	const typingEl = document.getElementById("chat-typing");
	const pinnedBar = document.getElementById("chat-pinned-bar");
	const pinnedList = document.getElementById("chat-pinned-list");
	const contextBar = document.getElementById("chat-context");
	const contextLabel = document.getElementById("chat-context-label");
	const contextText = document.getElementById("chat-context-text");
	const contextCancel = document.getElementById("chat-context-cancel");
	const uploadProgress = document.getElementById("chat-upload-progress");
	const uploadBar = document.getElementById("chat-upload-bar");
	const searchOpen = document.getElementById("chat-search-open");
	const supportClear = document.getElementById("chat-support-clear");
	const staffContextOpen = document.getElementById("chat-staff-context");
	const staffContextDialog = document.getElementById("chat-staff-context-dialog");
	const staffContextTitle = document.getElementById("chat-staff-context-title");
	const staffContextBody = document.getElementById("chat-staff-context-body");
	let staffContextChannelId = "";
	const searchDialog = document.getElementById("chat-search-dialog");
	const searchInput = document.getElementById("chat-search-input");
	const searchCurrent = document.getElementById("chat-search-current");
	const searchResults = document.getElementById("chat-search-results");
	const loadOlderButton = document.getElementById("chat-load-older");

	let channelId = String(box.dataset.channel || "general");
	let lastSeq = Number(box.dataset.lastSeq) || 0;
	let revision = String(box.dataset.revision || "0");
	let maxLength = Number(box.dataset.maxLength) || 500;
	const currentUser = String(box.dataset.currentUser || "");
	const seen = new Set(
		[...box.querySelectorAll("[data-chat-id]")].map((el) => el.dataset.chatId),
	);
	let inFlight = false;
	let stopped = false;
	let selectedFile = null;
	const SONG_LINK_RE =
		/https?:\/\/(?:open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/|(?:www\.|music\.)?youtube\.com\/watch\?|youtu\.be\/)/i;
	const isSongLink = (value) => SONG_LINK_RE.test(String(value || ""));
	function updateLyricsChoice() {
		const audio = Boolean(
			selectedFile && String(selectedFile.type || "").startsWith("audio/"),
		);
		const link = !selectedFile && isSongLink(input?.value || "");
		const show = audio || link;
		if (lyricsChoice) lyricsChoice.hidden = !show;
		if (!show && includeLyrics) includeLyrics.checked = true;
	}
	let activeAudio = null;
	const lyricsClientCache = new Map();
	let cooldownUntil = 0;
	let channelsCache = [];
	let channelsRequest = 0;
	let onlineUsers = [];
	let readSeqs = (() => {
		try {
			return JSON.parse(box.dataset.readSeqs || "{}");
		} catch {
			return {};
		}
	})();
	let forceScroll = false;
	let stickToBottom = true;
	let pinFrame = 0;
	let replyTarget = null;
	let editTarget = null;
	let readSeq = Number(box.dataset.readSeq) || 0;
	let hasMore = box.dataset.hasMore === "1";
	let lastTypingAt = 0;
	let lastPresenceAt = 0;
	let lastRenderedAt = "";
	let lastRenderedUser = "";
	let loadingOlder = false;
	const messageStore = new Map();
	const channelName = document.getElementById("chat-channel-name");
	const channelMeta = document.getElementById("chat-channel-meta");

	const allowedReactions = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
	const ICON = {
		chat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.9 8.9 0 0 1-3.6-.8L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5Z"/></svg>`,
		pin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z"/><path d="M12 14v7"/></svg>`,
		smile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9h.01M15 9h.01"/></svg>`,
		reply: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17 4 12l5-5"/><path d="M4 12h9a7 7 0 0 1 7 7"/></svg>`,
		edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
		trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m6 6 1 14h10l1-14"/></svg>`,
		bot: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/><path d="M2 13h2M20 13h2"/></svg>`,
	};
	const avatarColor = (name) => {
		let hash = 0;
		for (const char of String(name || "?")) hash = (hash * 31 + char.charCodeAt(0)) % 360;
		return `hsl(${hash} 42% 32%)`;
	};
	const channelIcon = (channel) =>
		channel.type === "public"
			? "#"
			: channel.type === "class"
				? "C"
				: channel.type === "group"
					? "G"
					: channel.type === "support"
						? "S"
						: channel.type === "staff"
							? String(channel.name || "?").slice(0, 1).toUpperCase()
							: String(channel.name || "?").slice(0, 1).toUpperCase();

	function renderChannelAvatar(channel, element) {
		if (!element) return;
		const special = ["support", "staff", "class", "group"].includes(channel.type);
		element.dataset.channelType = channel.type || "";
		element.dataset.channelId = channel.id || "";
		element.classList.toggle("special", special);
		element.replaceChildren();
		if (channel.type === "dm" && channel.icon?.url) {
			const image = document.createElement("img");
			image.src = channel.icon.url;
			image.alt = "";
			image.loading = "lazy";
			element.appendChild(image);
			return;
		}
		element.textContent = channelIcon(channel);
	}

	function finishSupportAction(data) {
		if (!data || (!data.resolved && !data.discarded)) return false;
		const island = window.ProxyIsland;
		const reply = String(data.reply || "").trim();
		if (data.discarded) {
			if (island?.warning) {
				island.warning(reply || "Caso descartado por uso indebido.", {
					duration: 3200,
				});
			}
			setTimeout(() => {
				location.href = "/chat?ok=support_discarded";
			}, reply ? 2200 : 0);
			return true;
		}
		if (island?.success) {
			island.success(reply || "Caso cerrado.", { duration: 3200 });
		}
		setTimeout(() => {
			location.href = "/chat/soporte?closed=1";
		}, reply ? 2200 : 0);
		return true;
	}
	function showError(text, { islandShown = false } = {}) {
		if (islandShown) return;
		if (window.ProxyIsland?.error) {
			window.ProxyIsland.error(text);
			return;
		}
		if (!errorEl) return;
		errorEl.textContent = text;
		errorEl.hidden = false;
	}
	function clearError() {
		if (!errorEl) return;
		errorEl.hidden = true;
		errorEl.textContent = "";
	}
	function removeEmpty() {
		for (const empty of box.querySelectorAll(".chat-empty")) empty.remove();
	}
	function ensureEmpty() {
		removeEmpty();
		if (box.querySelector("[data-chat-message]")) return;
		const empty = document.createElement("p");
		empty.className = "chat-empty";
		empty.id = "chat-empty";
		empty.textContent = "Todavía no hay mensajes. Escribe el primero.";
		box.appendChild(empty);
	}
	function nearBottom() {
		return box.scrollHeight - box.scrollTop - box.clientHeight < 60;
	}
	function scrollBottom(force = false) {
		if (force) stickToBottom = true;
		if (!stickToBottom) return;
		const pin = () => {
			box.scrollTop = box.scrollHeight;
		};
		pin();
		if (pinFrame) cancelAnimationFrame(pinFrame);
		pinFrame = requestAnimationFrame(() => {
			pinFrame = 0;
			pin();
		});
	}
	box.addEventListener(
		"scroll",
		() => {
			stickToBottom = nearBottom();
		},
		{ passive: true },
	);
	const messageResizeObserver =
		typeof ResizeObserver === "function"
			? new ResizeObserver(() => {
					if (stickToBottom) scrollBottom();
				})
			: null;
	if (messageResizeObserver) {
		for (const child of box.children) messageResizeObserver.observe(child);
	}
	const containerResizeObserver =
		typeof ResizeObserver === "function"
			? new ResizeObserver(() => {
					if (stickToBottom) scrollBottom();
				})
			: null;
	containerResizeObserver?.observe(box);
	const messageListObserver =
		typeof MutationObserver === "function"
			? new MutationObserver((mutations) => {
					for (const mutation of mutations) {
						for (const node of mutation.addedNodes) {
							if (node.nodeType === 1) messageResizeObserver?.observe(node);
						}
						for (const node of mutation.removedNodes) {
							if (node.nodeType === 1) messageResizeObserver?.unobserve(node);
						}
					}
					if (stickToBottom) scrollBottom();
				})
			: null;
	messageListObserver?.observe(box, { childList: true });
	function timeText(value) {
		try {
			return new Date(value).toLocaleString("es-ES", {
				dateStyle: "short",
				timeStyle: "short",
			});
		} catch {
			return String(value || "");
		}
	}
	function roleBadge(role, roles = []) {
		const labels = {
			creator: "creador",
			admin: "admin",
			moderator: "moderador",
			designer: "diseño",
			pentester: "pentester",
			qa: "QA",
		};
		const list = (Array.isArray(roles) && roles.length ? roles : [role]).filter(
			(value) => value && value !== "user" && labels[value],
		);
		if (!list.length) return null;
		const wrap = document.createElement("span");
		wrap.className = "chat-role-badges";
		for (const value of list) {
			const badge = document.createElement("span");
			badge.className = `badge role-${value}`;
			badge.textContent = labels[value];
			wrap.appendChild(badge);
		}
		return wrap;
	}
	function dayLabel(value) {
		const date = new Date(value);
		const today = new Date();
		const yesterday = new Date();
		yesterday.setDate(today.getDate() - 1);
		if (date.toDateString() === today.toDateString()) return "Hoy";
		if (date.toDateString() === yesterday.toDateString()) return "Ayer";
		try {
			return date.toLocaleDateString("es-ES", {
				weekday: "long",
				day: "numeric",
				month: "long",
			});
		} catch {
			return date.toDateString();
		}
	}
	function makeDaySeparator(value) {
		const separator = document.createElement("div");
		separator.className = "chat-day";
		separator.dataset.chatDay = dayLabel(value);
		separator.textContent = dayLabel(value);
		return separator;
	}
	function makeReplyQuote(message) {
		if (!message.replyTo) return null;
		const quote = document.createElement("div");
		quote.className = "chat-reply-quote";
		const author = document.createElement("strong");
		author.textContent = `@${message.replyTo.displayName || message.replyTo.username}`;
		const text = document.createElement("span");
		text.textContent =
			String(message.replyTo.text || "").slice(0, 140) ||
			attachmentLabel(message.replyTo.attachment);
		quote.append(author, text);
		quote.addEventListener("click", () => jumpToMessage(message.replyTo.id));
		return quote;
	}
	function makeTools(message) {
		const tools = document.createElement("div");
		tools.className = "chat-msg-tools";
		const add = (icon, title, action, dataset) => {
			const button = document.createElement("button");
			button.type = "button";
			button.className = `chat-tool${action === "delete" ? " danger" : ""}`;
			button.title = title;
			button.setAttribute("aria-label", title);
			button.innerHTML = icon;
			button.dataset[dataset] = String(message.id);
			tools.appendChild(button);
		};
		add(ICON.reply, "Responder", "reply", "chatReply");
		if (message.canEdit) add(ICON.edit, "Editar", "edit", "chatEdit");
		if (message.canPin) {
			const pin = document.createElement("button");
			pin.type = "button";
			pin.className = "chat-tool";
			pin.title = message.pinned ? "Desfijar" : "Fijar";
			pin.setAttribute("aria-label", pin.title);
			pin.innerHTML = ICON.pin;
			pin.dataset.chatPin = String(message.id);
			pin.dataset.pinned = message.pinned ? "1" : "0";
			tools.appendChild(pin);
		}
		if (message.canDelete) add(ICON.trash, "Eliminar", "delete", "chatDelete");
		return tools;
	}
	function renderPinned(list) {
		if (!pinnedBar || !pinnedList) return;
		pinnedList.textContent = "";
		const items = Array.isArray(list) ? list : [];
		pinnedBar.hidden = !items.length;
		for (const message of items.slice(0, 3)) {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "chat-pin-chip";
			button.dataset.chatJump = String(message.id);
			const icon = document.createElement("span");
			icon.innerHTML = ICON.pin;
			const author = document.createElement("strong");
			author.textContent = message.displayName || message.username;
			const text = document.createElement("small");
			text.textContent = String(
				message.text || attachmentLabel(message.attachment),
			).slice(0, 80);
			button.append(icon, author, text);
			pinnedList.appendChild(button);
		}
	}
	function renderTyping(names) {
		if (!typingEl) return;
		const list = Array.isArray(names) ? names : [];
		typingEl.hidden = !list.length;
		if (!list.length) {
			typingEl.textContent = "";
			return;
		}
		const text =
			list.length === 1
				? `${list[0]} está escribiendo…`
				: list.length === 2
					? `${list[0]} y ${list[1]} están escribiendo…`
					: `${list[0]} y ${list.length - 1} más están escribiendo…`;
		typingEl.textContent = text;
	}
	function setContext(mode, message) {
		if (mode === "reply") {
			replyTarget = {
				id: message.id,
				username: message.username,
				displayName: message.displayName || message.username,
				text: message.text || "",
				attachment: message.attachment || null,
			};
			editTarget = null;
			contextLabel.textContent = `Respondiendo a ${replyTarget.displayName}`;
			contextText.textContent = String(
				message.text || attachmentLabel(message.attachment),
			).slice(0, 120);
		} else if (mode === "edit") {
			editTarget = { id: message.id, text: message.text || "" };
			replyTarget = null;
			contextLabel.textContent = "Editando mensaje";
			contextText.textContent = String(message.text || "").slice(0, 120);
			if (input) {
				input.value = message.text || "";
				input.focus();
				if (counter) counter.textContent = String(input.value.length);
			}
		}
		if (contextBar) contextBar.hidden = false;
	}
	function clearContext() {
		replyTarget = null;
		editTarget = null;
		if (contextBar) contextBar.hidden = true;
		if (contextLabel) contextLabel.textContent = "";
		if (contextText) contextText.textContent = "";
	}
	function jumpToMessage(id) {
		const target = box.querySelector(`[data-chat-id="${CSS.escape(String(id))}"]`);
		if (!target) {
			showError("Ese mensaje no está en la ventana actual. Usa “Cargar anteriores”.");
			return;
		}
		target.scrollIntoView({ behavior: "smooth", block: "center" });
		target.classList.add("flash");
		setTimeout(() => target.classList.remove("flash"), 1200);
	}
	function audioTime(seconds) {
		const total = Math.max(0, Math.round(Number(seconds) || 0));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	}
	function attachmentLabel(attachment) {
		const type = String(attachment?.type || "");
		if (type.startsWith("audio/")) return "Audio";
		if (type.startsWith("image/")) return "Imagen";
		if (attachment) return "Archivo";
		return "Adjunto";
	}
	function markChatFile(link, attachment) {
		link.href = `/api/chat/files/${encodeURIComponent(attachment.id)}`;
		link.dataset.chatFile = "";
		link.dataset.fileId = attachment.id;
		link.dataset.fileName = attachment.name || "archivo";
		link.dataset.fileType = attachment.type || "";
		link.dataset.fileSize = String(attachment.size || 0);
		link.title = "Abrir en el chat";
		link.removeAttribute("target");
		link.removeAttribute("rel");
	}

	function makeAttachment(attachment, message = null) {
		if (!attachment) return null;
		const url = `/api/chat/files/${encodeURIComponent(attachment.id)}`;
		if (String(attachment.type || "").startsWith("image/")) {
			const link = document.createElement("a");
			link.className = "chat-attachment";
			markChatFile(link, attachment);
			const image = document.createElement("img");
			image.src = url;
			image.alt = attachment.name || "imagen";
			image.loading = "lazy";
			link.appendChild(image);
			return link;
		}
		if (String(attachment.type || "").startsWith("audio/")) {
			const wrap = document.createElement("div");
			wrap.className = "chat-song-attachment";
			const player = buildAudioPlayer(attachment, "", message);
			wrap.appendChild(player);
			const song = attachment.song;
			if (song) wrap.appendChild(makeSongPanel(song, message, player));
			return wrap;
		}
		const link = document.createElement("a");
		link.className = "chat-attachment file";
		markChatFile(link, attachment);
		link.textContent = `${attachment.name || "archivo"} · ${Math.ceil((attachment.size || 0) / 1024)} KB`;
		return link;
	}

	const linkPreviewCache = new Map();
	function makeLinkPreview(url) {
		const card = document.createElement("div");
		card.className = "chat-link-preview chat-link-preview--whatsapp";
		card.innerHTML = `<p class="chat-link-preview-title">Cargando vista previa…</p>`;
		fetch(`/api/chat/link-preview?url=${encodeURIComponent(url)}`)
			.then((response) => response.json())
			.then((data) => {
				if (!data || data.error) {
					card.innerHTML = `<a class="chat-link-preview-url" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a><p class="chat-link-preview-desc">No se pudo cargar la vista previa.</p>`;
					return;
				}
				const openUrl = `/?go=${encodeURIComponent(data.url)}`;
				card.innerHTML = `
					${data.image ? `<img class="chat-link-preview-image" src="${escapeHtml(data.image)}" alt="" loading="lazy">` : ""}
					<div class="chat-link-preview-body">
						<div class="chat-link-preview-site">${data.favicon ? `<img src="${escapeHtml(data.favicon)}" alt="" loading="lazy">` : ""}<span>${escapeHtml(data.siteName || data.url)}</span></div>
						<a class="chat-link-preview-title" href="${escapeHtml(openUrl)}">${escapeHtml(data.title || data.url)}</a>
						${data.description ? `<p class="chat-link-preview-desc">${escapeHtml(data.description)}</p>` : ""}
						<a class="chat-link-preview-open" href="${escapeHtml(openUrl)}">Abrir en el proxy</a>
					</div>`;
			})
			.catch(() => {
				card.innerHTML = `<a class="chat-link-preview-url" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a><p class="chat-link-preview-desc">No se pudo cargar la vista previa.</p>`;
			});
		return card;
	}

	function makeLocalifyCard(trackId) {
		const card = document.createElement("div");
		card.className = "chat-localify-card";
		card.innerHTML = `<p class="chat-link-preview-title">Cargando pista…</p>`;
		request(`/api/localify/tracks/${encodeURIComponent(trackId)}`)
			.then((data) => {
				const track = data?.track;
				if (!track || track.error) {
					card.textContent = "Pista no disponible.";
					return;
				}
				const cover = track.cover ? track.cover : "";
				card.innerHTML = `
					${cover ? `<img class="chat-localify-cover" src="${escapeHtml(cover)}" alt="" loading="lazy">` : ""}
					<div class="chat-link-preview-body">
						<strong>${escapeHtml(track.title || "Pista")}</strong>
						<p class="chat-link-preview-desc">${escapeHtml(track.artist || "")}</p>
						<audio controls preload="none" src="/api/localify/tracks/${encodeURIComponent(track.id)}/stream"></audio>
					</div>`;
			})
			.catch(() => {
				card.textContent = "No se pudo cargar la pista.";
			});
		return card;
	}

	function makeShopPurchaseCard(purchaseId) {
		const card = document.createElement("div");
		card.className = "chat-shop-card";
		card.innerHTML = `<p class="chat-link-preview-title">Cargando compra…</p>`;
		request(`/api/shop/purchases/${encodeURIComponent(purchaseId)}`)
			.then((data) => {
				const purchase = data?.purchase;
				if (!purchase) {
					card.textContent = "Compra no disponible.";
					return;
				}
				const isSeller = String(purchase.seller || "").toLowerCase() === String(currentUser || "").toLowerCase();
				const isBuyer = String(purchase.buyer || "").toLowerCase() === String(currentUser || "").toLowerCase();
				card.innerHTML = `
					<div class="chat-link-preview-body">
						<strong>${escapeHtml(purchase.productTitle || "Producto")}</strong>
						<p class="chat-link-preview-desc">Precio: ${escapeHtml(Number(purchase.price || 0).toFixed(2))} € · Estado: ${escapeHtml(purchase.status || "pending")}</p>
						<p class="chat-link-preview-desc">Comprador: ${escapeHtml(purchase.buyer)} · Responsable: ${escapeHtml(purchase.seller)}</p>
						${isSeller && purchase.status === "pending" ? '<button type="button" class="small" data-shop-pay>Marcar pagado</button>' : ""}
						${isSeller && (purchase.status === "paid" || purchase.status === "pending") ? '<button type="button" class="small primary" data-shop-deliver>Dar</button>' : ""}
						${(isSeller || isBuyer) && purchase.status !== "delivered" ? `<button type="button" class="small danger" data-shop-cancel>${isSeller ? "Cerrar sin comprar" : "Cerrar chat"}</button>` : ""}
					</div>`;
				const payButton = card.querySelector("[data-shop-pay]");
				if (payButton) {
					payButton.addEventListener("click", async () => {
						try {
							await request(`/api/shop/purchases/${encodeURIComponent(purchaseId)}/pay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
							alert("Marcado como pagado.");
						} catch (error) {
							alert(error.message || "No se pudo marcar como pagado.");
						}
					});
				}
				const cancelButton = card.querySelector("[data-shop-cancel]");
				if (cancelButton) {
					cancelButton.addEventListener("click", async () => {
						if (!confirm("¿Cerrar este chat sin completar la compra? Se eliminará la conversación.")) return;
						try {
							await request(`/api/shop/purchases/${encodeURIComponent(purchaseId)}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
							location.href = "/chat";
						} catch (error) {
							alert(error.message || "No se pudo cerrar la compra.");
						}
					});
				}
				const deliverButton = card.querySelector("[data-shop-deliver]");
				if (deliverButton) {
					deliverButton.addEventListener("click", async () => {
						const message = window.prompt("Mensaje de entrega (opcional):") || "";
						try {
							const result = await request(`/api/shop/purchases/${encodeURIComponent(purchaseId)}/deliver`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }) });
							if (result.downloadToken) {
								alert("Entrega enviada con enlace de descarga.");
							} else {
								alert("Entrega enviada.");
							}
						} catch (error) {
							alert(error.message || "No se pudo entregar.");
						}
					});
				}
			})
			.catch(() => {
				card.textContent = "No se pudo cargar la compra.";
			});
		return card;
	}

	function makeShopDownloadCard(token) {
		const card = document.createElement("div");
		card.className = "chat-download-card";
		card.innerHTML = `
			<div class="chat-download-icon" aria-hidden="true">↓</div>
			<div class="chat-download-info">
				<strong>Archivo listo</strong>
				<span>Tu compra está preparada para descargar</span>
			</div>
			<a class="chat-download-button" href="/api/shop/download/${encodeURIComponent(token)}">Descargar</a>`;
		return card;
	}

	function escapeHtml(value) {
		return String(value || "")
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;")
			.replaceAll('"', "&quot;");
	}

	function enhanceMessageContent(bubble, text) {
		const urls = [...new Set((String(text || "").match(/https?:\/\/[^\s<]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<]*)?/gi) || []))].map((url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`));
		for (const url of urls.slice(0, 3)) {
			bubble.appendChild(makeLinkPreview(url));
		}
		const localifyRegex = new RegExp("\\[\\[localify:([a-f0-9]+)\\]\\]", "g");
		const localifyIds = [];
		let localifyMatch;
		while ((localifyMatch = localifyRegex.exec(String(text || ""))) !== null) localifyIds.push(localifyMatch[1]);
		const uniqueLocalify = [...new Set(localifyIds)];
		for (const trackId of uniqueLocalify.slice(0, 3)) {
			bubble.appendChild(makeLocalifyCard(trackId));
		}

		const shopPurchaseRegex = new RegExp("\\[\\[shop:([a-f0-9]+)\\]\\]", "g");
		const shopPurchaseIds = [];
		let shopPurchaseMatch;
		while ((shopPurchaseMatch = shopPurchaseRegex.exec(String(text || ""))) !== null) shopPurchaseIds.push(shopPurchaseMatch[1]);
		const uniqueShopPurchases = [...new Set(shopPurchaseIds)];
		for (const purchaseId of uniqueShopPurchases.slice(0, 3)) {
			bubble.appendChild(makeShopPurchaseCard(purchaseId));
		}

		const shopDownloadRegex = new RegExp("\\[\\[shop-download:([A-Za-z0-9_-]+)\\]\\]", "g");
		const shopDownloadTokens = [];
		let shopDownloadMatch;
		while ((shopDownloadMatch = shopDownloadRegex.exec(String(text || ""))) !== null) shopDownloadTokens.push(shopDownloadMatch[1]);
		const uniqueShopDownloads = [...new Set(shopDownloadTokens)];
		for (const token of uniqueShopDownloads.slice(0, 3)) {
			bubble.appendChild(makeShopDownloadCard(token));
		}
	}

	let fileViewer = null;
	let fileViewerBlob = "";
	let fileViewerReturn = null;
	let fileViewerToken = 0;

	function fileSizeLabel(bytes) {
		const size = Math.max(0, Number(bytes) || 0);
		if (size < 1024) return `${size} B`;
		if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
		return `${(size / (1024 * 1024)).toFixed(1)} MB`;
	}

	function ensureFileViewer() {
		if (fileViewer) return fileViewer;
		const viewer = document.createElement("div");
		viewer.className = "chat-file-viewer";
		viewer.hidden = true;
		viewer.innerHTML = `
      <div class="chat-file-viewer-backdrop" data-file-close></div>
      <section class="chat-file-viewer-panel" role="dialog" aria-modal="true" aria-labelledby="chat-file-title">
        <header class="chat-file-viewer-head">
          <div class="chat-file-viewer-title">
            <strong id="chat-file-title"></strong>
            <span data-file-meta></span>
          </div>
          <button type="button" class="chat-file-viewer-close" data-file-close aria-label="Cerrar">×</button>
        </header>
        <div class="chat-file-viewer-body" data-file-body></div>
        <footer class="chat-file-viewer-foot">
          <a class="small" data-file-download href="#" download>Descargar</a>
        </footer>
      </section>`;
		viewer.addEventListener("click", (event) => {
			if (event.target.closest("[data-file-close]")) closeFileViewer();
		});
		document.body.appendChild(viewer);
		fileViewer = viewer;
		return viewer;
	}

	function closeFileViewer() {
		if (!fileViewer || fileViewer.hidden) return;
		fileViewerToken += 1;
		fileViewer.hidden = true;
		document.body.classList.remove("chat-file-viewer-open");
		fileViewer.querySelector("[data-file-body]")?.replaceChildren();
		if (fileViewerBlob) {
			URL.revokeObjectURL(fileViewerBlob);
			fileViewerBlob = "";
		}
		const back = fileViewerReturn;
		fileViewerReturn = null;
		if (back?.focus) back.focus();
	}

	function showFileFallback(body, name) {
		const wrap = document.createElement("div");
		wrap.className = "chat-file-fallback";
		const icon = document.createElement("span");
		icon.className = "chat-file-fallback-icon";
		icon.textContent = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase() || "FILE";
		const text = document.createElement("p");
		text.textContent = "No se puede previsualizar este archivo. Puedes descargarlo.";
		wrap.append(icon, text);
		body.replaceChildren(wrap);
	}

	async function openFileViewer(trigger) {
		const data = trigger.dataset || {};
		const id = String(data.fileId || "");
		if (!id) return;
		const url = `/api/chat/files/${encodeURIComponent(id)}`;
		const name = String(data.fileName || "archivo");
		const type = String(data.fileType || "");
		const size = Number(data.fileSize) || 0;
		const viewer = ensureFileViewer();
		const token = (fileViewerToken += 1);
		fileViewerReturn = trigger;
		if (fileViewerBlob) {
			URL.revokeObjectURL(fileViewerBlob);
			fileViewerBlob = "";
		}
		viewer.querySelector("#chat-file-title").textContent = name;
		viewer.querySelector("[data-file-meta]").textContent = [type || "Archivo", fileSizeLabel(size)]
			.filter(Boolean)
			.join(" · ");
		const download = viewer.querySelector("[data-file-download]");
		download.href = url;
		download.setAttribute("download", name);
		const body = viewer.querySelector("[data-file-body]");
		body.replaceChildren();
		viewer.hidden = false;
		document.body.classList.add("chat-file-viewer-open");
		viewer.querySelector(".chat-file-viewer-close")?.focus();

		if (type.startsWith("image/")) {
			const image = document.createElement("img");
			image.className = "chat-file-image";
			image.src = url;
			image.alt = name;
			body.appendChild(image);
			return;
		}
		if (type.startsWith("video/")) {
			const video = document.createElement("video");
			video.className = "chat-file-video";
			video.controls = true;
			video.playsInline = true;
			video.src = url;
			body.appendChild(video);
			return;
		}
		if (type.startsWith("audio/")) {
			const audio = document.createElement("audio");
			audio.className = "chat-file-audio";
			audio.controls = true;
			audio.src = url;
			body.appendChild(audio);
			return;
		}
		if (type === "application/pdf") {
			const frame = document.createElement("iframe");
			frame.className = "chat-file-pdf";
			frame.title = name;
			body.appendChild(frame);
			try {
				const response = await fetch(url, { cache: "no-store" });
				if (!response.ok) throw new Error("pdf");
				const blob = await response.blob();
				if (viewer.hidden || token !== fileViewerToken) return;
				fileViewerBlob = URL.createObjectURL(blob);
				frame.src = fileViewerBlob;
			} catch {
				if (!viewer.hidden && token === fileViewerToken) showFileFallback(body, name);
			}
			return;
		}
		if (
			type.startsWith("text/") ||
			type === "application/json" ||
			type === "application/xml"
		) {
			const pre = document.createElement("pre");
			pre.className = "chat-file-text";
			pre.textContent = "Cargando…";
			body.appendChild(pre);
			try {
				const response = await fetch(url, { cache: "no-store" });
				if (!response.ok) throw new Error("text");
				let text = await response.text();
				if (text.length > 500000) text = `${text.slice(0, 500000)}\n…`;
				if (!viewer.hidden && token === fileViewerToken) pre.textContent = text;
			} catch {
				if (!viewer.hidden && token === fileViewerToken) showFileFallback(body, name);
			}
			return;
		}
		showFileFallback(body, name);
	}

	document.addEventListener("click", (event) => {
		const trigger = event.target.closest?.("[data-chat-file]");
		if (!trigger) return;
		event.preventDefault();
		openFileViewer(trigger).catch(() => {});
	});
	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && fileViewer && !fileViewer.hidden) {
			event.preventDefault();
			event.stopPropagation();
			closeFileViewer();
		}
	});
	function parsePeaks(value) {
		return String(value || "")
			.split(",")
			.map((entry) => Number(entry))
			.filter((entry) => Number.isFinite(entry) && entry > 0)
			.slice(0, 64)
			.map((entry) => Math.min(100, Math.max(4, Math.round(entry))));
	}
	function fallbackWaveform(seed) {
		let hash = 2166136261;
		for (const char of String(seed || "audio")) {
			hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
		}
		const bars = 44;
		const peaks = [];
		for (let index = 0; index < bars; index += 1) {
			hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
			const base = 0.32 + (hash % 1000) / 1000 * 0.68;
			const envelope = 0.55 + 0.45 * Math.sin((index / (bars - 1)) * Math.PI);
			peaks.push(Math.max(8, Math.round(base * envelope * 100)));
		}
		return peaks;
	}
	function pauseActiveAudio(except = null) {
		if (activeAudio && activeAudio !== except) activeAudio.pause();
		activeAudio = except;
	}
	function setupAudioPlayer(player) {
		if (!player || player.dataset.audioReady === "1") return;
		const audio = player.querySelector("[data-audio-el]");
		const wave = player.querySelector("[data-audio-wave]");
		const playButton = player.querySelector("[data-audio-play]");
		if (!audio || !wave || !playButton) return;
		player.dataset.audioReady = "1";
		let duration = Number(player.dataset.duration) || 0;
		const timeEl = player.querySelector("[data-audio-time]");
		const totalEl = player.querySelector("[data-audio-total]");
		const peakValues = parsePeaks(player.dataset.waveform);
		const peaks =
			peakValues.length >= 8
				? peakValues
				: fallbackWaveform(player.dataset.waveform || audio.getAttribute("src") || "audio");
		wave.textContent = "";
		const bars = peaks.map((peak) => {
			const bar = document.createElement("span");
			bar.className = "chat-audio-bar";
			bar.style.height = `${Math.max(4, Math.round((peak / 100) * 24))}px`;
			wave.appendChild(bar);
			return bar;
		});
		const setTotal = () => {
			if (totalEl) totalEl.textContent = audioTime(duration);
		};
		setTotal();
		const paint = () => {
			const current = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
			const total = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
			const ratio = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
			const played = Math.round(ratio * bars.length);
			bars.forEach((bar, index) => bar.classList.toggle("played", index < played));
			if (timeEl) timeEl.textContent = audioTime(current);
			wave.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
			wave.setAttribute(
				"aria-valuetext",
				`${audioTime(current)} de ${audioTime(total || duration)}`,
			);
		};
		const seekFromClientX = (clientX) => {
			const rect = wave.getBoundingClientRect();
			const total = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
			if (!rect.width || !(total > 0)) return;
			const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
			try {
				audio.currentTime = ratio * total;
			} catch {}
			paint();
		};
		playButton.addEventListener("click", () => {
			if (audio.paused) {
				pauseActiveAudio(audio);
				audio.play().catch(() => {
					pauseActiveAudio();
					showError("No se pudo reproducir el audio.");
				});
			} else {
				audio.pause();
			}
		});
		wave.addEventListener("pointerdown", (event) => {
			if (event.pointerType === "mouse" && event.button !== 0) return;
			event.preventDefault();
			seekFromClientX(event.clientX);
			wave.setPointerCapture?.(event.pointerId);
			const move = (moveEvent) => seekFromClientX(moveEvent.clientX);
			const finish = (finishEvent) => {
				wave.removeEventListener("pointermove", move);
				wave.removeEventListener("pointerup", finish);
				wave.removeEventListener("pointercancel", finish);
				wave.releasePointerCapture?.(finishEvent.pointerId);
			};
			wave.addEventListener("pointermove", move);
			wave.addEventListener("pointerup", finish);
			wave.addEventListener("pointercancel", finish);
		});
		wave.addEventListener("keydown", (event) => {
			if (event.key === " " || event.key === "Enter") {
				event.preventDefault();
				playButton.click();
				return;
			}
			if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
			const total = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
			if (!(total > 0)) return;
			event.preventDefault();
			const delta = event.key === "ArrowRight" ? 5 : -5;
			audio.currentTime = Math.min(total, Math.max(0, audio.currentTime + delta));
			paint();
		});
		audio.addEventListener("loadedmetadata", () => {
			if (!duration && Number.isFinite(audio.duration) && audio.duration > 0) {
				duration = Math.round(audio.duration);
				setTotal();
			}
			paint();
		});
		audio.addEventListener("timeupdate", paint);
		audio.addEventListener("play", () => {
			pauseActiveAudio(audio);
			player.classList.add("playing");
			playButton.setAttribute("aria-label", "Pausar audio");
		});
		audio.addEventListener("pause", () => {
			player.classList.remove("playing");
			playButton.setAttribute("aria-label", "Reproducir audio");
		});
		audio.addEventListener("ended", () => {
			player.classList.remove("playing");
			try {
				audio.currentTime = 0;
			} catch {}
			paint();
		});
		paint();
	}
	function buildAudioPlayer(attachment, src = "", message = null) {
		const wrap = document.createElement("div");
		wrap.className = "chat-audio";
		wrap.dataset.audio = "";
		wrap.dataset.duration = String(Math.max(0, Math.round(Number(attachment.duration) || 0)));
		wrap.dataset.waveform = Array.isArray(attachment.waveform)
			? attachment.waveform.join(",")
			: "";
		const play = document.createElement("button");
		play.type = "button";
		play.className = "chat-audio-play";
		play.dataset.audioPlay = "";
		play.setAttribute("aria-label", "Reproducir audio");
		play.innerHTML =
			'<svg class="icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><svg class="icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
		const body = document.createElement("div");
		body.className = "chat-audio-body";
		const wave = document.createElement("div");
		wave.className = "chat-audio-wave";
		wave.dataset.audioWave = "";
		wave.setAttribute("role", "slider");
		wave.tabIndex = 0;
		wave.setAttribute("aria-label", "Posición del audio");
		wave.setAttribute("aria-valuemin", "0");
		wave.setAttribute("aria-valuemax", "100");
		wave.setAttribute("aria-valuenow", "0");
		const meta = document.createElement("div");
		meta.className = "chat-audio-meta";
		const time = document.createElement("span");
		time.className = "chat-audio-time";
		const current = document.createElement("span");
		current.dataset.audioTime = "";
		current.textContent = "0:00";
		const total = document.createElement("span");
		total.dataset.audioTotal = "";
		total.textContent = audioTime(attachment.duration);
		time.append(current, document.createTextNode(" / "), total);
		const name = document.createElement("span");
		name.className = "chat-audio-name";
		name.title = attachment.name || "audio";
		name.textContent = attachment.name || "audio";
		meta.append(time, name);
		body.append(wave, meta);
		const audio = document.createElement("audio");
		audio.dataset.audioEl = "";
		audio.preload = "metadata";
		audio.src = src || `/api/chat/files/${encodeURIComponent(attachment.id)}`;
		const song = message?.song || attachment.song;
		if (song) {
			audio.dataset.songTitle = song.title || "";
			audio.dataset.songArtist = song.artist || "";
			audio.dataset.songMessage = message?.id || "";
			audio.dataset.songChannel = message?.channelId || "";
			audio.dataset.songLyrics = song.hasLyrics ? "1" : "0";
		}
		wrap.append(play, body, audio);
		setupAudioPlayer(wrap);
		if (song) {
			window.NowPlaying?.register(audio, {
				title: song.title || attachment.name || "Audio",
				artist: song.artist || "",
				messageId: message?.id || "",
				channelId: message?.channelId || "",
				hasLyrics: Boolean(song.hasLyrics),
			});
		}
		return wrap;
	}

	function songLabel(song) {
		const title = String(song?.title || "").trim();
		const artist = String(song?.artist || "").trim();
		if (title && artist) return `${artist} · ${title}`;
		return title || artist || "Canción";
	}

	function makeSongPanel(song, message, player) {
		if (!song) return document.createComment("song");
		const details = document.createElement("details");
		details.className = "chat-song";
		details.dataset.hydrated = "1";
		details.open = Boolean(song.hasLyrics);
		const summary = document.createElement("summary");
		summary.className = "chat-song-summary";
		const label = document.createElement("span");
		label.className = "chat-song-label";
		label.textContent = song.hasLyrics ? "Letras" : "Buscar letras";
		const name = document.createElement("span");
		name.className = "chat-song-name";
		name.textContent = songLabel(song);
		const source = document.createElement("span");
		source.className = "chat-song-source";
		source.textContent = song.source || "";
		summary.append(label, name);
		if (source.textContent) summary.append(source);
		if (song.provider && song.url) {
			const external = document.createElement("a");
			external.className = "chat-song-link";
			external.href = song.url;
			external.target = "_blank";
			external.rel = "noreferrer";
			external.textContent = song.provider;
			summary.append(external);
		}
		details.appendChild(summary);
		const body = document.createElement("div");
		body.className = "chat-song-body";
		const lyricsBox = document.createElement("div");
		lyricsBox.className = "chat-song-lyrics";
		body.appendChild(lyricsBox);
		details.appendChild(body);
		if (song.hasLyrics || song.lyricsKey) {
			lyricsBox.textContent = "Cargando letras…";
			loadSongLyrics(song, message, lyricsBox, player).catch(() => {
				renderLyricsSearch(lyricsBox, song, message, player);
			});
		} else {
			renderLyricsSearch(lyricsBox, song, message, player);
		}
		return details;
	}

	async function loadSongLyrics(song, message, container, player) {
		if (!message?.id) {
			renderLyricsSearch(container, song, message, player);
			return;
		}
		const cacheKey = `${message.id}:${song.lyricsKey || ""}`;
		const cached = lyricsClientCache.get(cacheKey);
		if (cached) {
			renderSongLyrics(container, cached, player);
			return;
		}
		const response = await fetch(
			`/api/chat/messages/${encodeURIComponent(message.id)}/lyrics`,
			{ cache: "no-store", headers: { Accept: "application/json" } },
		);
		if (!response.ok) {
			renderLyricsSearch(container, song, message, player);
			return;
		}
		const data = await response.json().catch(() => ({}));
		if (!data.lyrics) {
			renderLyricsSearch(container, song, message, player);
			return;
		}
		lyricsClientCache.set(cacheKey, data.lyrics);
		if (data.lyrics.key) lyricsClientCache.set(`${message.id}:${data.lyrics.key}`, data.lyrics);
		renderSongLyrics(container, data.lyrics, player);
		if (player) {
			const audio = player.querySelector("[data-audio-el]");
			if (audio) window.NowPlaying?.updateLyrics(audio, data.lyrics);
		}
	}

	function renderSongLyrics(container, lyrics, player) {
		container.replaceChildren();
		const audio = player?.querySelector?.("[data-audio-el]") || null;
		if (Array.isArray(lyrics.synced) && lyrics.synced.length) {
			const list = document.createElement("div");
			list.className = "chat-lyric-list";
			lyrics.synced.forEach((line, index) => {
				const text = String(line.text || "").trim();
				if (!text) return;
				const lineEl = audio ? document.createElement("button") : document.createElement("p");
				if (audio) lineEl.type = "button";
				lineEl.className = "chat-lyric-line";
				lineEl.dataset.lyric = String(index);
				lineEl.dataset.lyricT = String(Number(line.t) || 0);
				lineEl.textContent = text;
				if (audio) {
					lineEl.dataset.clickable = "1";
					lineEl.addEventListener("click", () => {
						const t = Math.max(0, Number(line.t) || 0);
						try {
							audio.currentTime = t;
						} catch {}
						if (audio.paused) audio.play?.().catch(() => {});
					});
				}
				list.appendChild(lineEl);
			});
			container.appendChild(list);
			if (audio) bindLyricHighlight(audio, list);
		} else if (lyrics.plain) {
			const plain = document.createElement("pre");
			plain.className = "chat-lyric-plain";
			plain.textContent = lyrics.plain;
			container.appendChild(plain);
		} else {
			renderLyricsSearch(container, { title: lyrics.title, artist: lyrics.artist }, null, player);
			return;
		}
		const source = document.createElement("p");
		source.className = "chat-song-source";
		if (lyrics.url) {
			const link = document.createElement("a");
			link.href = lyrics.url;
			link.target = "_blank";
			link.rel = "noreferrer";
			link.textContent = lyrics.source || "fuente";
			source.append(document.createTextNode("Fuente: "), link);
		} else {
			source.textContent = `Fuente: ${lyrics.source || "desconocida"}`;
		}
		container.appendChild(source);
	}

	function bindLyricHighlight(audio, list) {
		if (!audio || !list || list.dataset.bound === "1") return;
		list.dataset.bound = "1";
		const lines = [...list.querySelectorAll("[data-lyric-t]")];
		let lastIndex = -1;
		const update = () => {
			const now = Math.max(0, Number(audio.currentTime) || 0);
			let index = -1;
			for (let i = 0; i < lines.length; i += 1) {
				if (Number(lines[i].dataset.lyricT) <= now) index = i;
				else break;
			}
			if (index === lastIndex) return;
			lastIndex = index;
			lines.forEach((line, i) => {
				line.classList.toggle("active", i === index);
				if (i === index) line.setAttribute("aria-current", "true");
				else line.removeAttribute("aria-current");
			});
			if (index >= 0 && list.dataset.userScrolled !== "1") {
				const active = lines[index];
				const top =
					active.offsetTop -
					list.offsetTop -
					list.clientHeight / 2 +
					active.clientHeight / 2;
				list.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
			}
		};
		list.addEventListener(
			"scroll",
			() => {
				list.dataset.userScrolled = "1";
				clearTimeout(list._scrollTimer);
				list._scrollTimer = setTimeout(() => {
					delete list.dataset.userScrolled;
				}, 4000);
			},
			{ passive: true },
		);
		audio.addEventListener("timeupdate", update);
		audio.addEventListener("seeked", update);
		update();
	}

	function renderLyricsSearch(container, song, message, player) {
		container.replaceChildren();
		const intro = document.createElement("p");
		intro.className = "chat-song-empty";
		intro.textContent = message?.id
			? "No se encontraron letras. Puedes buscarlas manualmente:"
			: "No se encontraron letras para esta canción.";
		container.appendChild(intro);
		if (!message?.id) return;
		const form = document.createElement("form");
		form.className = "chat-song-search";
		const titleLabel = document.createElement("label");
		titleLabel.textContent = "Título";
		const titleInput = document.createElement("input");
		titleInput.name = "title";
		titleInput.maxLength = 200;
		titleInput.value = song?.title || "";
		titleInput.placeholder = "Canción";
		titleLabel.appendChild(titleInput);
		const artistLabel = document.createElement("label");
		artistLabel.textContent = "Artista";
		const artistInput = document.createElement("input");
		artistInput.name = "artist";
		artistInput.maxLength = 200;
		artistInput.value = song?.artist || "";
		artistInput.placeholder = "Artista";
		artistLabel.appendChild(artistInput);
		const submit = document.createElement("button");
		submit.type = "submit";
		submit.className = "small";
		submit.textContent = "Buscar letras";
		const status = document.createElement("p");
		status.className = "chat-song-empty";
		form.append(titleLabel, artistLabel, submit, status);
		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			const title = titleInput.value.trim();
			const artist = artistInput.value.trim();
			if (!title) {
				status.textContent = "Escribe un título.";
				titleInput.focus();
				return;
			}
			submit.disabled = true;
			status.textContent = "Buscando letras…";
			try {
				const response = await fetch(
					`/api/chat/messages/${encodeURIComponent(message.id)}/lyrics/search`,
					{
						method: "POST",
						headers: { "Content-Type": "application/json", Accept: "application/json" },
						body: JSON.stringify({ title, artist }),
					},
				);
				const data = await response.json().catch(() => ({}));
				if (!response.ok) {
					status.textContent =
						response.status === 429
							? "Espera un momento antes de volver a buscar."
							: "No se pudo buscar. Inténtalo de nuevo.";
					return;
				}
				if (!data.lyrics) {
					status.textContent = "No se encontraron letras.";
					return;
				}
				if (data.song) {
					if (message.attachment?.song) message.attachment.song = data.song;
					else message.song = data.song;
					const panel = container.closest("details.chat-song");
					panel?.querySelector(".chat-song-label") &&
						(panel.querySelector(".chat-song-label").textContent = "Letras");
					panel?.querySelector(".chat-song-name") &&
						(panel.querySelector(".chat-song-name").textContent = songLabel(data.song));
					if (panel) panel.open = true;
				}
				lyricsClientCache.set(`${message.id}:${data.lyrics.key || ""}`, data.lyrics);
				renderSongLyrics(container, data.lyrics, player);
				if (player) {
					const audio = player.querySelector("[data-audio-el]");
					if (audio) window.NowPlaying?.updateLyrics(audio, data.lyrics);
				}
			} catch {
				status.textContent = "No se pudo buscar. Revisa la conexión.";
			} finally {
				submit.disabled = false;
			}
		});
		container.appendChild(form);
	}

	function hydrateSongPanels(root = box) {
		const panels = root.querySelectorAll(
			'details.chat-song[data-song-message]:not([data-hydrated="1"])',
		);
		for (const panel of panels) {
			const id = String(panel.dataset.songMessage || "").trim();
			if (!id) continue;
			panel.dataset.hydrated = "1";
			const message = messageStore.get(id) || {
				id,
				channelId: panel.dataset.songChannel || channelId,
			};
			const song = {
				title: panel.dataset.songTitle || "",
				artist: panel.dataset.songArtist || "",
				lyricsKey: panel.dataset.songKey || "",
				hasLyrics: panel.dataset.songHasLyrics === "1",
			};
			const lyricsBox = panel.querySelector(".chat-song-lyrics");
			if (!lyricsBox) continue;
			const player =
				panel.closest("[data-chat-message]")?.querySelector("[data-audio]") || null;
			if (song.hasLyrics || song.lyricsKey) {
				lyricsBox.textContent = "Cargando letras…";
				loadSongLyrics(song, message, lyricsBox, player).catch(() => {
					renderLyricsSearch(lyricsBox, song, message, player);
				});
			} else {
				renderLyricsSearch(lyricsBox, song, message, player);
			}
		}
	}

	function openChatLyrics(messageId, { navigate = true } = {}) {
		const id = String(messageId || "");
		if (!id) return;
		const article = box.querySelector(`[data-chat-id="${CSS.escape(id)}"]`);
		if (!article) {
			if (navigate) {
				location.href = `/chat?channel=${encodeURIComponent(channelId)}&message=${encodeURIComponent(id)}&lyrics=1`;
			}
			return;
		}
		const panel = article.querySelector("details.chat-song");
		if (!panel) {
			article.scrollIntoView({ behavior: "smooth", block: "center" });
			return;
		}
		panel.open = true;
		panel.scrollIntoView({ behavior: "smooth", block: "center" });
		const active =
			panel.querySelector(".chat-lyric-line.active") ||
			panel.querySelector(".chat-lyric-line");
		active?.scrollIntoView({ block: "nearest" });
	}

	window.openChatLyrics = openChatLyrics;

	function initAudioPlayers(root = box) {
		for (const player of root.querySelectorAll("[data-audio]:not([data-audio-ready='1'])")) {
			setupAudioPlayer(player);
		}
	}
	async function analyzeAudio(blob) {
		const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
		if (!Ctx || !blob) return { waveform: [], duration: 0 };
		try {
			const bytes = await blob.arrayBuffer();
			const context = new Ctx(1, 1, 44100);
			const decoded = await context.decodeAudioData(bytes.slice(0));
			const channel = decoded.getChannelData(0);
			const bars = 44;
			const step = Math.max(1, Math.floor(channel.length / bars));
			const stride = Math.max(1, Math.floor(step / 160));
			const waveform = [];
			for (let index = 0; index < bars; index += 1) {
				let peak = 0;
				const start = index * step;
				const end = Math.min(channel.length, start + step);
				for (let sample = start; sample < end; sample += stride) {
					peak = Math.max(peak, Math.abs(channel[sample]));
				}
				waveform.push(Math.max(6, Math.round(peak * 100)));
			}
			return { waveform, duration: Math.round(decoded.duration) };
		} catch {
			return { waveform: [], duration: 0 };
		}
	}
	function makePoll(message) {
		if (!message.poll) return null;
		const poll = document.createElement("div");
		poll.className = "chat-poll";
		(message.poll.options || []).forEach((option, index) => {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "chat-poll-option";
			if (
				option.votes?.some(
					(vote) => String(vote).toLowerCase() === currentUser.toLowerCase(),
				)
			) {
				button.classList.add("mine");
			}
			button.dataset.chatVote = String(index);
			const label = document.createElement("span");
			label.textContent = option.text;
			const count = document.createElement("b");
			count.textContent = String(option.votes?.length || 0);
			button.append(label, count);
			poll.appendChild(button);
		});
		return poll;
	}
	function makeReactions(message) {
		const wrap = document.createElement("div");
		wrap.className = "chat-reactions";
		for (const [emoji, votes] of Object.entries(message.reactions || {})) {
			if (!votes?.length) continue;
			const button = document.createElement("button");
			button.type = "button";
			button.className = "chat-reaction";
			if (votes.some((v) => String(v).toLowerCase() === currentUser.toLowerCase())) {
				button.classList.add("mine");
			}
			button.dataset.chatReaction = emoji;
			button.textContent = `${emoji} ${votes.length}`;
			wrap.appendChild(button);
		}
		const menu = document.createElement("details");
		menu.className = "chat-reaction-menu";
		const summary = document.createElement("summary");
		summary.title = "Reaccionar";
		summary.innerHTML = ICON.smile;
		const picker = document.createElement("div");
		picker.className = "chat-reaction-picker";
		for (const emoji of allowedReactions) {
			const button = document.createElement("button");
			button.type = "button";
			button.dataset.chatReact = emoji;
			button.textContent = emoji;
			picker.appendChild(button);
		}
		menu.append(summary, picker);
		wrap.appendChild(menu);
		return wrap;
	}
	function makeUserAvatar(name, icon, className, role = "user") {
		const avatar = document.createElement("span");
		avatar.className = className;
		const roleKey = ["user", "designer", "pentester", "qa", "moderator", "admin", "creator"].includes(
			String(role || ""),
		)
			? String(role)
			: "user";
		avatar.dataset.role = roleKey;
		avatar.style.background = `var(--role-${roleKey})`;
		if (icon?.url) {
			const image = document.createElement("img");
			image.src = icon.url;
			image.alt = "";
			image.loading = "lazy";
			avatar.appendChild(image);
		} else {
			avatar.textContent = String(name || "?").slice(0, 1).toUpperCase();
		}
		return avatar;
	}
	function makeBotAvatar() {
		const avatar = document.createElement("span");
		avatar.className = "chat-msg-avatar chat-bot-avatar";
		avatar.dataset.role = "bot";
		avatar.innerHTML = ICON.bot;
		return avatar;
	}

	function makeSupportOptions(message) {
		const options = Array.isArray(message.support?.options) ? message.support.options : [];
		if (!options.length) return null;
		const wrap = document.createElement("div");
		wrap.className = "chat-support-options";
		wrap.dataset.supportNode = String(message.support?.node || "");
		for (const option of options) {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "chat-support-option";
			button.dataset.supportChoice = String(option.value || "");
			button.dataset.supportLabel = String(option.label || "");
			button.textContent = String(option.label || "");
			wrap.appendChild(button);
		}
		return wrap;
	}

	function makeTicketCard(message) {
		if (!message.ticket) return null;
		const ticket = message.ticket;
		const status = String(ticket.status || "open");
		const statusLabel =
			status === "in_progress"
				? "en curso"
				: status === "closed"
					? "cerrado"
					: status === "discarded"
						? "descartado"
						: "abierto";
		const finished = status === "closed" || status === "discarded";
		const card = document.createElement("div");
		card.className = "chat-ticket";
		card.dataset.ticketId = String(ticket.id || "");
		const head = document.createElement("div");
		head.className = "chat-ticket-head";
		const title = document.createElement("strong");
		title.textContent = `Ticket ${ticket.id || ""}`;
		const badge = document.createElement("span");
		badge.className = `badge ticket-status-${status}`;
		badge.textContent = statusLabel;
		head.append(title, badge);
		const summary = document.createElement("p");
		summary.className = "chat-ticket-summary";
		summary.textContent = String(ticket.summary || "");
		card.append(head, summary);
		if (finished) return card;
		const actions = document.createElement("div");
		actions.className = "chat-ticket-actions";
		if (ticket.supportChannelId) {
			const open = document.createElement("a");
			open.className = "small";
			open.href = `/chat?channel=${encodeURIComponent(ticket.supportChannelId)}`;
			open.textContent = "Abrir hilo";
			actions.appendChild(open);
			const context = document.createElement("button");
			context.type = "button";
			context.className = "small";
			context.dataset.ticketContext = "";
			context.dataset.channelId = ticket.supportChannelId;
			context.textContent = "Ficha";
			actions.appendChild(context);
		}
		const claim = document.createElement("button");
		claim.type = "button";
		claim.className = "small";
		claim.dataset.ticketAction = "claim";
		claim.dataset.ticketId = String(ticket.id || "");
		claim.textContent = "En curso";
		const close = document.createElement("button");
		close.type = "button";
		close.className = "small danger";
		close.dataset.ticketAction = "close";
		close.dataset.ticketId = String(ticket.id || "");
		close.textContent = "Cerrar y borrar";
		const discard = document.createElement("button");
		discard.type = "button";
		discard.className = "small danger";
		discard.dataset.ticketAction = "discard";
		discard.dataset.ticketId = String(ticket.id || "");
		discard.textContent = "Descartar";
		actions.append(claim, close, discard);
		card.appendChild(actions);
		return card;
	}

	function makeStaffReply(message) {
		if (!message.staffReply) return null;
		const line = document.createElement("div");
		line.className = "chat-staff-by";
		line.append(document.createTextNode("Respondido por "));
		const strong = document.createElement("strong");
		strong.textContent = String(message.staffReply.by || "");
		line.appendChild(strong);
		if (message.staffReply.area) {
			line.append(document.createTextNode(` · ${message.staffReply.area}`));
		}
		return line;
	}

	function staffContextSection(title) {
		const section = document.createElement("section");
		section.className = "chat-staff-context-section";
		const heading = document.createElement("h3");
		heading.textContent = title;
		section.appendChild(heading);
		return section;
	}

	function staffContextEmpty(text) {
		const note = document.createElement("p");
		note.className = "muted";
		note.textContent = text;
		return note;
	}

	function staffContextTime(value) {
		const date = new Date(value);
		if (!Number.isFinite(date.getTime())) return "—";
		return date.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
	}

	function staffContextUrl(entry) {
		if (entry?.game) {
			return `Juego: ${entry.game}${entry.url ? ` · ${entry.url}` : ""}`;
		}
		const raw = String(entry?.url || entry?.query || "");
		if (!raw) return "—";
		try {
			const url = new URL(raw);
			return `${url.pathname}${url.search}`;
		} catch {
			return raw;
		}
	}

	function staffContextRole(role) {
		return (
			{
				creator: "Creador",
				admin: "Administrador",
				moderator: "Moderador",
				user: "Usuario",
			}[role] || role || "Usuario"
		);
	}

	function staffContextAuditLabel(action) {
		const raw = String(action || "");
		const prefix = raw.split(".")[0];
		const labels = {
			login: "Inicio de sesión",
			logout: "Cierre de sesión",
			user: "Usuario",
			chat: "Chat",
			security: "Seguridad",
			session: "Sesión",
			report: "Informe",
			panic: "Pánico",
			mfa: "MFA",
			group: "Grupo",
			activity: "Historial",
			audit: "Auditoría",
			settings: "Ajustes",
			system: "Sistema",
			invite: "Invitación",
			request: "Solicitud",
			friend: "Amistad",
			bookmark: "Favorito",
			agenda: "Agenda",
			push: "Notificaciones",
			backup: "Copia",
			template: "Plantilla",
			schedule: "Programación",
		};
		return labels[prefix] ? `${labels[prefix]} · ${raw}` : raw || "Acción";
	}

	function staffContextBrowser(userAgent) {
		const value = String(userAgent || "");
		if (/Edg\//.test(value)) return "Edge";
		if (/Firefox\//.test(value)) return "Firefox";
		if (/Chrome\//.test(value)) return "Chrome";
		if (/Safari\//.test(value)) return "Safari";
		return value ? value.slice(0, 48) : "Dispositivo";
	}

	function renderStaffContext(data) {
		const user = data.user || {};
		staffContextTitle.textContent = `Ficha de ${user.username || "usuario"}`;
		staffContextBody.replaceChildren();

		const summary = document.createElement("div");
		summary.className = "chat-staff-context-summary";
		const avatar = document.createElement("span");
		avatar.className = "chat-staff-context-avatar";
		if (user.icon?.url) {
			const image = document.createElement("img");
			image.src = user.icon.url;
			image.alt = "";
			image.loading = "lazy";
			avatar.appendChild(image);
		} else {
			avatar.textContent = String(user.username || "?").slice(0, 1).toUpperCase();
		}
		const info = document.createElement("div");
		info.className = "chat-staff-context-info";
		const name = document.createElement("strong");
		name.textContent = user.username || "";
		const meta = document.createElement("p");
		meta.className = "muted";
		meta.textContent = [
			staffContextRole(user.role),
			user.group ? `Grupo: ${user.group}` : "",
			user.online ? "En línea" : "Desconectado",
		]
			.filter(Boolean)
			.join(" · ");
		const dates = document.createElement("p");
		dates.className = "muted";
		dates.textContent = `Cuenta: ${staffContextTime(user.createdAt)} · Última vez: ${staffContextTime(user.lastSeenAt)}`;
		info.append(name, meta, dates);
		if (user.blocked) {
			const blocked = document.createElement("span");
			blocked.className = "badge blocked";
			blocked.textContent = "Bloqueado";
			info.appendChild(blocked);
		}
		summary.append(avatar, info);
		staffContextBody.appendChild(summary);

		const links = document.createElement("div");
		links.className = "chat-staff-context-links";
		const addLink = (label, href) => {
			if (!href) return;
			const anchor = document.createElement("a");
			anchor.className = "small";
			anchor.href = href;
			anchor.textContent = label;
			links.appendChild(anchor);
		};
		addLink("Perfil", data.links?.profile);
		addLink("Historial", data.links?.activity);
		addLink("Auditoría", data.links?.audit);
		addLink("Sesiones", data.links?.sessions);
		addLink("Panel de admin", data.links?.admin);
		addLink("Logs", data.links?.logs);
		if (links.childElementCount) staffContextBody.appendChild(links);

		const activitySection = staffContextSection("Última actividad");
		if (!Array.isArray(data.activity) || !data.activity.length) {
			activitySection.appendChild(staffContextEmpty("Sin actividad registrada."));
		} else {
			const list = document.createElement("div");
			list.className = "chat-staff-context-list";
			for (const entry of data.activity) {
				const row = document.createElement("div");
				row.className = "chat-staff-context-row";
				const time = document.createElement("span");
				time.className = "chat-staff-context-time";
				time.textContent = staffContextTime(entry.at);
				const text = document.createElement("span");
				text.textContent = staffContextUrl(entry);
				row.append(time, text);
				list.appendChild(row);
			}
			activitySection.appendChild(list);
		}
		staffContextBody.appendChild(activitySection);

		const auditSection = staffContextSection("Acciones recientes");
		if (!Array.isArray(data.audit) || !data.audit.length) {
			auditSection.appendChild(staffContextEmpty("Sin acciones registradas."));
		} else {
			const list = document.createElement("div");
			list.className = "chat-staff-context-list";
			for (const event of data.audit) {
				const row = document.createElement("div");
				row.className = "chat-staff-context-row";
				const time = document.createElement("span");
				time.className = "chat-staff-context-time";
				time.textContent = staffContextTime(event.at);
				const body = document.createElement("div");
				const title = document.createElement("strong");
				title.textContent = staffContextAuditLabel(event.action);
				const detail = document.createElement("small");
				detail.textContent = [
					event.actor ? `Actor: ${event.actor}` : "",
					event.target ? `Objetivo: ${event.target}` : "",
					event.detail || "",
				]
					.filter(Boolean)
					.join(" · ");
				body.append(title, detail);
				row.append(time, body);
				list.appendChild(row);
			}
			auditSection.appendChild(list);
		}
		staffContextBody.appendChild(auditSection);

		const securitySection = staffContextSection("Seguridad y errores");
		if (!Array.isArray(data.security) || !data.security.length) {
			securitySection.appendChild(staffContextEmpty("Sin alertas de seguridad."));
		} else {
			const list = document.createElement("div");
			list.className = "chat-staff-context-list";
			for (const event of data.security) {
				const row = document.createElement("div");
				row.className = "chat-staff-context-row";
				const time = document.createElement("span");
				time.className = "chat-staff-context-time";
				time.textContent = staffContextTime(event.at);
				const body = document.createElement("div");
				const title = document.createElement("strong");
				title.textContent = staffContextAuditLabel(event.action);
				const detail = document.createElement("small");
				detail.textContent = [
					event.actor ? `Actor: ${event.actor}` : "",
					event.target ? `Objetivo: ${event.target}` : "",
					event.detail || "",
				]
					.filter(Boolean)
					.join(" · ");
				body.append(title, detail);
				row.append(time, body);
				list.appendChild(row);
			}
			securitySection.appendChild(list);
		}
		staffContextBody.appendChild(securitySection);

		const sessionsSection = staffContextSection("Sesiones activas");
		if (!Array.isArray(data.sessions) || !data.sessions.length) {
			sessionsSection.appendChild(staffContextEmpty("Sin sesiones activas."));
		} else {
			const list = document.createElement("div");
			list.className = "chat-staff-context-list";
			for (const session of data.sessions) {
				const row = document.createElement("div");
				row.className = "chat-staff-context-row";
				const body = document.createElement("div");
				const title = document.createElement("strong");
				title.textContent = staffContextBrowser(session.userAgent);
				const detail = document.createElement("small");
				detail.textContent = [
					session.ip || "",
					`Última actividad: ${staffContextTime(session.lastActiveAt || session.lastSeenAt)}`,
				]
					.filter(Boolean)
					.join(" · ");
				body.append(title, detail);
				row.appendChild(body);
				list.appendChild(row);
			}
			sessionsSection.appendChild(list);
		}
		if (data.can?.manage) {
			const logout = document.createElement("button");
			logout.type = "button";
			logout.className = "small danger";
			logout.dataset.staffLogout = "";
			logout.dataset.username = user.username || "";
			logout.textContent = "Cerrar todas las sesiones";
			sessionsSection.appendChild(logout);
		}
		staffContextBody.appendChild(sessionsSection);

		const ticketsSection = staffContextSection("Tickets de soporte");
		if (!Array.isArray(data.tickets) || !data.tickets.length) {
			ticketsSection.appendChild(staffContextEmpty("Sin tickets de soporte."));
		} else {
			const list = document.createElement("div");
			list.className = "chat-staff-context-list";
			for (const ticket of data.tickets) {
				const row = document.createElement("div");
				row.className = "chat-staff-context-row";
				const body = document.createElement("div");
				const title = document.createElement("strong");
				const status =
					ticket.status === "in_progress"
						? "en curso"
						: ticket.status === "closed"
							? "cerrado"
							: ticket.status === "discarded"
								? "descartado"
								: "abierto";
				title.textContent = `Ticket ${ticket.id || ""} · ${status}`;
				const detail = document.createElement("small");
				detail.textContent = [
					ticket.area === "mod" ? "Moderación" : "Administración",
					staffContextTime(ticket.createdAt),
					ticket.summary || "",
				]
					.filter(Boolean)
					.join(" · ");
				body.append(title, detail);
				if (
					ticket.supportChannelId &&
					ticket.status !== "closed" &&
					ticket.status !== "discarded"
				) {
					const open = document.createElement("a");
					open.className = "small";
					open.href = `/chat?channel=${encodeURIComponent(ticket.supportChannelId)}`;
					open.textContent = "Abrir";
					body.appendChild(open);
				}
				row.appendChild(body);
				list.appendChild(row);
			}
			ticketsSection.appendChild(list);
		}
		staffContextBody.appendChild(ticketsSection);

		if (data.ai) {
			const aiSection = staffContextSection("IA de soporte");
			const aiText = document.createElement("p");
			aiText.className = "muted";
			aiText.textContent = [
				`Consultas: ${data.ai.calls || 0}`,
				`Entrada: ${data.ai.input || 0} tokens`,
				`Salida: ${data.ai.output || 0} tokens`,
				`Coste: $${Number(data.ai.cost || 0).toFixed(4)}`,
			].join(" · ");
			aiSection.appendChild(aiText);
			if (data.ai.lastClassification) {
				const cls = data.ai.lastClassification;
				const note = document.createElement("p");
				if (cls.status === "ok") {
					note.className = "muted";
					note.textContent = `Jev 1.14 · último mensaje: ${cls.label || cls.type || "otro"} (probabilidad ${Math.round((Number(cls.probability ?? cls.confidence) || 0) * 100)}%) · falta de respeto ${Math.round((Number(cls.disrespectProbability) || 0) * 100)}%`;
				} else {
					note.className = "warn";
					note.textContent = `Jev 1.14 no pudo clasificar el último mensaje: ${cls.error || "error"}`;
				}
				aiSection.appendChild(note);
			}
			if (Array.isArray(data.ai.classifications) && data.ai.classifications.length) {
				const list = document.createElement("div");
				list.className = "chat-staff-context-list";
				for (const item of data.ai.classifications.slice(-6).reverse()) {
					const row = document.createElement("div");
					row.className = "chat-staff-context-row";
					const time = document.createElement("span");
					time.className = "chat-staff-context-time";
					time.textContent = staffContextTime(item.at);
					const body = document.createElement("div");
					const title = document.createElement("strong");
					title.textContent =
						item.status === "ok"
							? `${item.label || item.type || "Otro"} · ${Math.round((Number(item.probability ?? item.confidence) || 0) * 100)}%`
							: "Sin clasificar";
					const detail = document.createElement("small");
					detail.textContent =
						item.status === "ok"
							? item.text || ""
							: item.error || item.text || "";
					body.append(title, detail);
					row.append(time, body);
					list.appendChild(row);
				}
				aiSection.appendChild(list);
			}
			if (data.ai.lastError) {
				const error = document.createElement("p");
				error.className = "warn";
				error.textContent = `Último error: ${data.ai.lastError.message} · ${staffContextTime(data.ai.lastError.at)}`;
				aiSection.appendChild(error);
			}
			if (data.can?.aiContext) {
				const button = document.createElement("button");
				button.type = "button";
				button.className = "small";
				button.dataset.staffAiContext = "";
				button.textContent = "Ver contexto IA";
				const pre = document.createElement("pre");
				pre.className = "chat-staff-context-pre";
				pre.hidden = true;
				aiSection.append(button, pre);
			}
			staffContextBody.appendChild(aiSection);
		}

		if (data.ticket && !["closed", "discarded"].includes(data.ticket.status)) {
			const actions = document.createElement("div");
			actions.className = "chat-staff-context-actions";
			const makeAction = (action, label, danger = false) => {
				const button = document.createElement("button");
				button.type = "button";
				button.className = `small${danger ? " danger" : ""}`;
				button.dataset.staffTicketAction = action;
				button.dataset.ticketId = data.ticket.id || "";
				button.dataset.ticketArea = data.ticket.area || "admin";
				button.textContent = label;
				return button;
			};
			actions.append(
				makeAction("claim", "Marcar en curso"),
				makeAction("close", "Cerrar ticket", true),
				makeAction("discard", "Descartar", true),
			);
			staffContextBody.appendChild(actions);
		}
	}

	async function openStaffContext(id) {
		if (!staffContextDialog || !staffContextBody) return;
		staffContextChannelId = String(id || "");
		staffContextTitle.textContent = "Ficha del usuario";
		staffContextBody.replaceChildren(staffContextEmpty("Cargando…"));
		if (!staffContextDialog.open) staffContextDialog.showModal();
		try {
			const data = await request(`/api/chat/support/${encodeURIComponent(id)}/context`);
			renderStaffContext(data);
		} catch (error) {
			staffContextBody.replaceChildren(
				staffContextEmpty(error.message || "No se pudo cargar la ficha."),
			);
		}
	}

	function seenLabel(count, total) {
		if (!total) return "";
		if (total === 1) return count ? "Visto" : "No visto";
		return count ? `Visto por ${count}` : "No visto";
	}

	function updateSeenLabels() {
		const channel = channelsCache.find((item) => item.id === channelId);
		const articles = box.querySelectorAll(".chat-message.own[data-chat-id]");
		if (!channel || channel.type === "public") {
			for (const article of articles) article.querySelector(".chat-seen")?.remove();
			return;
		}
		const others = (channel.members || []).filter(
			(member) => String(member).toLowerCase() !== currentUser.toLowerCase(),
		);
		if (!others.length) {
			for (const article of articles) article.querySelector(".chat-seen")?.remove();
			return;
		}
		for (const article of articles) {
			const seq = Number(article.dataset.chatSeq) || 0;
			const count = others.filter(
				(name) => (Number(readSeqs[String(name).toLowerCase()]) || 0) >= seq,
			).length;
			let label = article.querySelector(".chat-seen");
			if (!label) {
				label = document.createElement("span");
				label.className = "chat-seen";
				article.querySelector(".chat-meta")?.appendChild(label);
			}
			label.textContent = seenLabel(count, others.length);
			label.classList.toggle("unseen", count === 0);
		}
	}

	function makeMessage(message, grouped = false) {
		const article = document.createElement("article");
		const own = String(message.username).toLowerCase() === currentUser.toLowerCase();
		const bot =
			!!message.bot || String(message.username || "").toLowerCase() === "soporte";
		article.className = `chat-message${own ? " own" : ""}${grouped ? " grouped" : ""}${message.pinned ? " pinned" : ""}${bot ? " bot" : ""}${message.ticket ? " ticket-message" : ""}`;
		article.dataset.chatMessage = "";
		article.dataset.chatId = String(message.id);
		article.dataset.chatSeq = String(message.seq);
		messageStore.set(String(message.id), message);

		if (!own && !grouped) {
			article.appendChild(
				bot
					? makeBotAvatar()
					: makeUserAvatar(
							message.displayName || message.username,
							message.icon,
							"chat-msg-avatar",
							message.role,
						),
			);
		} else if (!own) {
			const spacer = document.createElement("span");
			spacer.className = "chat-msg-avatar-spacer";
			article.appendChild(spacer);
		}

		const bubble = document.createElement("div");
		bubble.className = "chat-bubble";
		const reply = makeReplyQuote(message);
		if (reply) bubble.appendChild(reply);
		const meta = document.createElement("div");
		meta.className = "chat-meta";
		if (!own && !grouped) {
			if (bot) {
				const author = document.createElement("span");
				author.className = "chat-author chat-bot-author";
				author.textContent = String(message.displayName || "Soporte");
				const botBadge = document.createElement("span");
				botBadge.className = "badge bot";
				botBadge.textContent = "BOT";
				meta.append(author, botBadge);
			} else {
				const author = document.createElement("a");
				author.className = "chat-author profile-link";
				author.href = `/u/${encodeURIComponent(message.username)}`;
				author.textContent = String(message.displayName || message.username);
				meta.appendChild(author);
			}
		}
		const badge = bot ? null : roleBadge(message.role, message.roles);
		if (badge && !grouped) meta.appendChild(badge);
		if (message.pinned) {
			const pin = document.createElement("span");
			pin.className = "chat-pin-badge";
			pin.title = "Mensaje fijado";
			pin.innerHTML = ICON.pin;
			meta.appendChild(pin);
		}
		const time = document.createElement("time");
		time.dateTime = String(message.at);
		time.textContent = timeText(message.at);
		meta.appendChild(time);
		if (message.editedAt) {
			const edited = document.createElement("span");
			edited.className = "chat-edited";
			edited.title = `Editado ${timeText(message.editedAt)}`;
			edited.textContent = "editado";
			meta.appendChild(edited);
		}
		if (own) {
			const seen = document.createElement("span");
			seen.className = "chat-seen";
			seen.textContent = message.seen
				? seenLabel(message.seen.count, message.seen.total)
				: "";
			if (!message.seen || !message.seen.all) seen.classList.add("unseen");
			meta.appendChild(seen);
		}
		bubble.appendChild(meta);
		if (message.text && !message.ticket) {
			const displayText = String(message.text)
				.replace(/\[\[(?:shop|shop-download|localify):[^\]]+\]\]/g, "")
				.replace(/\s+/g, " ")
				.trim();
			if (displayText) {
				const text = document.createElement("p");
				text.className = "chat-text";
				for (const part of displayText.split(/(@[A-Za-z0-9._-]{3,32})/g)) {
					if (!part) continue;
					if (/^@[A-Za-z0-9._-]{3,32}$/.test(part)) {
						const mention = document.createElement("span");
						mention.className = "chat-mention";
						mention.textContent = part;
						text.appendChild(mention);
					} else {
						text.appendChild(document.createTextNode(part));
					}
				}
				bubble.appendChild(text);
			}
			enhanceMessageContent(bubble, message.text);
		}
		const staffReply = makeStaffReply(message);
		if (staffReply) bubble.appendChild(staffReply);
		const ticketCard = makeTicketCard(message);
		if (ticketCard) bubble.appendChild(ticketCard);
		const supportOptions = makeSupportOptions(message);
		if (supportOptions) bubble.appendChild(supportOptions);
		const attachment = makeAttachment(message.attachment, message);
		if (attachment) bubble.appendChild(attachment);
		if (message.song && !message.attachment?.song) {
			bubble.appendChild(makeSongPanel(message.song, message, null));
		}
		const poll = makePoll(message);
		if (poll) bubble.appendChild(poll);
		bubble.appendChild(makeReactions(message));
		if (!bot) bubble.appendChild(makeTools(message));
		article.appendChild(bubble);
		return article;
	}
	function clearMessages() {
		pauseActiveAudio();
		for (const el of box.querySelectorAll("[data-chat-message]")) el.remove();
		seen.clear();
		messageStore.clear();
		lastSeq = 0;
		ensureEmpty();
	}
	function appendMessages(messages) {
		let added = false;
		const existing = [...box.querySelectorAll("[data-chat-message]")];
		let previous = existing[existing.length - 1] || null;
		let previousAt = previous?.querySelector("time")?.dateTime || "";
		let previousUser =
			previous?.querySelector(".chat-author")?.textContent ||
			(previous?.classList.contains("own") ? currentUser : "");
		for (const message of messages || []) {
			if (!message || !message.id || seen.has(String(message.id))) continue;
			if (Number(message.seq) <= lastSeq) continue;
			if (previousAt && dayLabel(previousAt) !== dayLabel(message.at)) {
				box.appendChild(makeDaySeparator(message.at));
				previousAt = "";
				previousUser = "";
			}
			const grouped =
				!!previousAt &&
				String(previousUser).toLowerCase() === String(message.username).toLowerCase() &&
				new Date(message.at).getTime() - new Date(previousAt).getTime() < 5 * 60_000 &&
				!message.replyTo;
			seen.add(String(message.id));
			const article = makeMessage(message, grouped);
			box.appendChild(article);
			previous = article;
			previousAt = message.at;
			previousUser = message.username;
			lastSeq = Math.max(lastSeq, Number(message.seq) || 0);
			added = true;
		}
		if (added) removeEmpty();
		return added;
	}
	function insertUnreadDivider() {
		if (!readSeq) return;
		const firstUnread = [...box.querySelectorAll("[data-chat-message]")].find(
			(element) => Number(element.dataset.chatSeq) > readSeq,
		);
		if (!firstUnread || box.querySelector(".chat-unread-divider")) return;
		const divider = document.createElement("div");
		divider.className = "chat-unread-divider";
		divider.innerHTML = "<span>Mensajes nuevos</span>";
		firstUnread.before(divider);
	}
	async function loadOlder() {
		if (loadingOlder) return;
		const first = box.querySelector("[data-chat-message]");
		const oldest = Number(first?.dataset.chatSeq) || 0;
		if (!oldest) return;
		stickToBottom = false;
		loadingOlder = true;
		if (loadOlderButton) loadOlderButton.disabled = true;
		const previousHeight = box.scrollHeight;
		const previousTop = box.scrollTop;
		try {
			const data = await request(
				`/api/chat/messages?channel=${encodeURIComponent(channelId)}&before=${oldest}`,
			);
			const fragment = document.createDocumentFragment();
			const existingFirst = box.querySelector("[data-chat-message]");
			let previousAt = "";
			let previousUser = "";
			const messages = data.messages || [];
			for (let i = 0; i < messages.length; i++) {
				const message = messages[i];
				if (seen.has(String(message.id))) continue;
				if (previousAt && dayLabel(previousAt) !== dayLabel(message.at)) {
					fragment.appendChild(makeDaySeparator(message.at));
					previousAt = "";
					previousUser = "";
				}
				const grouped =
					!!previousAt &&
					String(previousUser).toLowerCase() === String(message.username).toLowerCase() &&
					new Date(message.at).getTime() - new Date(previousAt).getTime() < 5 * 60_000 &&
					!message.replyTo;
				fragment.appendChild(makeMessage(message, grouped));
				seen.add(String(message.id));
				previousAt = message.at;
				previousUser = message.username;
			}
			if (existingFirst) existingFirst.before(fragment);
			else box.appendChild(fragment);
			hasMore = !!data.hasMore;
			if (loadOlderButton) loadOlderButton.hidden = !hasMore;
			box.scrollTop = previousTop + (box.scrollHeight - previousHeight);
			removeEmpty();
		} catch (error) {
			showError(error.message);
		} finally {
			loadingOlder = false;
			if (loadOlderButton) loadOlderButton.disabled = false;
		}
	}
	function replaceMessage(message) {
		const old = box.querySelector(`[data-chat-id="${CSS.escape(String(message.id))}"]`);
		if (!old) return;
		if (activeAudio && old.contains(activeAudio)) pauseActiveAudio();
		const top = box.scrollTop;
		old.replaceWith(makeMessage(message));
		box.scrollTop = top;
	}
	function channelPresence(channel, onlineSet = null) {
		if (!showOnline) return "";
		const set = onlineSet || new Set(onlineUsers.map((name) => String(name).toLowerCase()));
		if (channel.type === "public") return `${set.size} en línea`;
		if (channel.type === "group" || channel.type === "class") {
			const count = (channel.members || []).filter((member) =>
				set.has(String(member).toLowerCase()),
			).length;
			return `${count} en línea`;
		}
		if (channel.type === "support") return "bot";
		if (channel.type === "staff") return "staff";
		return set.has(String(channel.presenceName || channel.name).toLowerCase())
			? "en línea"
			: "desconectado";
	}

	function updateChannelPresence() {
		if (!channelList) return;
		const onlineSet = new Set(onlineUsers.map((name) => String(name).toLowerCase()));
		for (const button of channelList.querySelectorAll("[data-channel-id]")) {
			const channel = channelsCache.find((item) => item.id === button.dataset.channelId);
			const presence = button.querySelector(".chat-channel-presence");
			if (channel && presence) presence.textContent = channelPresence(channel, onlineSet);
		}
	}

	function updateOnline(value) {
		if (value === null || value === undefined) return;
		onlineUsers = Array.isArray(value) ? value : [];
		updateChannelPresence();
	}
	async function request(url, options = {}) {
		const response = await fetch(url, {
			cache: "no-store",
			...options,
			headers: { Accept: "application/json", ...(options.headers || {}) },
		});
		if (response.status === 401) {
			stopped = true;
			location.href = "/login?next=%2Fchat";
			throw new Error("Sesión caducada.");
		}
		if (response.status === 204) return {};
		let data = {};
		try {
			data = await response.json();
		} catch {}
		if (!response.ok) {
			const error = new Error(data.message || "No se pudo completar la acción.");
			error.status = response.status;
			error.data = data;
			throw error;
		}
		return data;
	}
	function markRead() {
		if (document.hidden || lastSeq <= 0) return;
		fetch("/api/chat/read", {
			method: "POST",
			headers: { "Content-Type": "application/json", Accept: "application/json" },
			body: JSON.stringify({ channel: channelId, seq: lastSeq }),
			keepalive: true,
		}).catch(() => {});
	}
	function markChatPresence(force = false) {
		if (document.hidden) return;
		const now = Date.now();
		if (!force && now - lastPresenceAt < 60_000) return;
		lastPresenceAt = now;
		fetch("/api/chat/presence", {
			cache: "no-store",
			headers: { Accept: "application/json" },
		}).catch(() => {});
	}
	async function refresh() {
		if (inFlight || stopped || document.hidden) return;
		inFlight = true;
		const previousTop = box.scrollTop;
		let rebuilt = false;
		try {
			let data = await request(
				`/api/chat/messages?channel=${encodeURIComponent(channelId)}&after=${lastSeq}`,
			);
			if (String(data.revision) !== revision || data.reset) {
				data = await request(
					`/api/chat/messages?channel=${encodeURIComponent(channelId)}&after=0`,
				);
				revision = String(data.revision || "0");
				clearMessages();
				appendMessages(data.messages);
				rebuilt = true;
			} else {
				appendMessages(data.messages);
			}
			const lastReturned =
				Array.isArray(data.messages) && data.messages.length
					? Number(data.messages[data.messages.length - 1].seq) || 0
					: 0;
			lastSeq = Math.max(lastSeq, lastReturned || Number(data.latestSeq) || 0);
			if (data.readSeq !== undefined && !readSeq) readSeq = Number(data.readSeq) || 0;
			renderPinned(data.pinned);
			renderTyping(data.typing);
			if (rebuilt) hasMore = !!data.hasMore;
			else if (data.hasMore) hasMore = true;
			if (loadOlderButton) loadOlderButton.hidden = !hasMore;
			updateOnline(data.online, data.onlineIcons);
			if (data.readSeqs) {
				readSeqs = data.readSeqs;
				updateSeenLabels();
			}
			if (Number(data.maxLength) > 0) maxLength = Number(data.maxLength);
			if (input && Number(input.maxLength) !== maxLength) input.maxLength = maxLength;
			if (counter) counter.textContent = String((input?.value || "").length);
			syncCurrentSupportOptions();
			if (rebuilt) insertUnreadDivider();
			const shouldStick = forceScroll || stickToBottom;
			forceScroll = false;
			if (shouldStick) scrollBottom(true);
			else if (rebuilt) box.scrollTop = previousTop;
			markRead();
			readSeq = Math.max(readSeq, lastSeq);
			clearError();
		} catch (error) {
			if (error.status === 403) {
				stopped = true;
				location.reload();
				return;
			}
			if (error.status !== 401) showError(error.message);
		} finally {
			inFlight = false;
		}
	}
	function currentAliasTarget(channel) {
		if (!channel || channel.type !== "dm") return "";
		return (
			channel.aliasTarget ||
			(channel.members || []).find(
				(member) => String(member).toLowerCase() !== currentUser.toLowerCase(),
			) ||
			""
		);
	}
	function syncAliasUi() {
		const channel = channelsCache.find((item) => item.id === channelId);
		if (!channel) return;
		const isDm = channel.type === "dm";
		if (aliasOpen) aliasOpen.hidden = !isDm;
		if (aliasTargetInput) aliasTargetInput.value = isDm ? currentAliasTarget(channel) : "";
		if (aliasInput) aliasInput.value = isDm ? channel.alias || "" : "";
		const label = aliasDialog?.querySelector('label[for="chat-alias-input"]');
		if (label && isDm) {
			label.textContent = `Apodo para ${currentAliasTarget(channel)}`;
		}
	}
	function syncSupportOptions(channel) {
		if (!channel || channel.type !== "support") return;
		const currentNode = String(channel.support?.node || "");
		const escalated = channel.support?.status === "escalated";
		for (const group of box.querySelectorAll(".chat-support-options")) {
			group.hidden = escalated || (!!currentNode && group.dataset.supportNode !== currentNode);
		}
	}
	function syncCurrentSupportOptions() {
		const channel = channelsCache.find((item) => item.id === channelId);
		if (channel) syncSupportOptions(channel);
	}
	function updateHeader() {
		const channel = channelsCache.find((item) => item.id === channelId);
		if (!channel) return;
		renderChannelAvatar(
			channel,
			document.querySelector(".chat-header .chat-channel-avatar"),
		);
		const headerInfo = document.querySelector(".chat-header-info");
		if (headerInfo) {
			const special = ["support", "staff", "class", "group"].includes(channel.type);
			headerInfo.dataset.channelType = channel.type || "";
			headerInfo.dataset.channelId = channel.id || "";
			headerInfo.classList.toggle("special", special);
		}
		if (supportClear) {
			supportClear.hidden = !(
				channel.type === "support" &&
				String(channel.owner || "").toLowerCase() === currentUser.toLowerCase()
			);
		}
		if (staffContextOpen) {
			staffContextOpen.hidden = !(
				box.dataset.canModerate === "1" &&
				channel.type === "support" &&
				channel.support?.escalatedTo
			);
		}
		box.dataset.supportStatus =
			channel.type === "support" ? channel.support?.status || "" : "";
		box.dataset.supportNode =
			channel.type === "support" ? channel.support?.node || "" : "";
		syncSupportOptions(channel);
		if (channelName) channelName.textContent = channel.name;
		if (channelMeta) {
			channelMeta.textContent =
				channel.type === "public"
					? "Canal público"
					: channel.type === "class"
						? `Grupo de clase · ${channel.members?.length || 0} miembros`
						: channel.type === "group"
							? `Grupo · ${channel.members?.length || 0} miembros`
							: channel.type === "support"
								? "Soporte privado · bot"
								: channel.type === "staff"
									? "Canal de staff"
									: "Chat privado";
		}
		if (input) {
			const staffReply =
				channel.type === "support" &&
				String(channel.owner || "").toLowerCase() !== currentUser.toLowerCase() &&
				channel.support?.ticketId;
			input.placeholder = staffReply
				? "Responder al usuario como Soporte…"
				: channel.type === "support"
					? "Escribe tu mensaje…"
					: channel.type === "staff"
						? "Mensaje para el staff…"
						: "Mensaje";
		}
		syncAliasUi();
	}
	function orderedChannels() {
		const rank = (channel) =>
			channel.type === "class" ? 0 : channel.id === "general" ? 1 : 2;
		return [...channelsCache].sort((a, b) => {
			const difference = rank(a) - rank(b);
			if (difference) return difference;
			if (a.type === "class" && b.type === "class") {
				return String(a.name).localeCompare(String(b.name), "es");
			}
			return 0;
		});
	}
	function syncMobileChannels() {
		const select = document.getElementById("chat-mobile-channel");
		if (!select) return;
		select.textContent = "";
		for (const channel of orderedChannels()) {
			const option = document.createElement("option");
			option.value = channel.id;
			option.textContent = `${channel.name}${channel.unread ? ` (${channel.unread})` : ""}`;
			select.appendChild(option);
		}
		select.value = channelId;
	}
	function renderChannelList() {
		if (!channelList) return;
		channelList.textContent = "";
		for (const channel of orderedChannels()) {
			if (
				channel.type === "support" &&
				String(channel.owner || "").toLowerCase() === currentUser.toLowerCase()
			) {
				continue;
			}
			const button = document.createElement("button");
			button.type = "button";
			const special = ["support", "staff", "class", "group"].includes(channel.type);
			button.className = `chat-channel-item${special ? " special" : ""}${channel.id === channelId ? " active" : ""}`;
			button.dataset.channelId = channel.id;
			button.dataset.channelType = channel.type || "";
			const avatar = document.createElement("span");
			avatar.className = "chat-channel-avatar";
			renderChannelAvatar(channel, avatar);
			const text = document.createElement("span");
			text.className = "chat-channel-text";
			const title = document.createElement("strong");
			title.textContent = channel.name;
			const kind = document.createElement("small");
			const baseKind =
				channel.type === "public"
					? "Canal público"
					: channel.type === "class"
						? "Grupo de clase"
						: channel.type === "group"
							? "Grupo"
							: channel.type === "support"
								? "Soporte privado"
								: channel.type === "staff"
									? "Canal de staff"
									: "Privado";
			const presenceText = channelPresence(channel);
			kind.textContent = `${baseKind}${presenceText ? ` · ${presenceText}` : ""}`;
			if (presenceText) {
				const presence = document.createElement("span");
				presence.className = "chat-channel-presence";
				presence.textContent = presenceText;
				kind.textContent = `${baseKind} · `;
				kind.appendChild(presence);
			}
			text.append(title, kind);
			button.append(avatar, text);
			if (channel.unread) {
				const badge = document.createElement("span");
				badge.className = "chat-unread";
				badge.textContent = channel.unread > 99 ? "99+" : String(channel.unread);
				button.appendChild(badge);
			}
			channelList.appendChild(button);
		}
	}
	async function refreshChannels() {
		if (document.hidden) return;
		const requestId = ++channelsRequest;
		const data = await request("/api/chat/channels").catch(() => null);
		if (!data || requestId !== channelsRequest) return;
		channelsCache = data.channels || [];
		updateOnline(data.online, data.onlineIcons);
		renderChannelList();
		syncMobileChannels();
		updateHeader();
		updateSeenLabels();
	}
	function switchChannel(value) {
		cancelRecording();
		pauseActiveAudio();
		aliasDialog?.close();
		channelId = value || "general";
		clearContext();
		messageStore.clear();
		box.dataset.channel = channelId;
		if (channelHidden) channelHidden.value = channelId;
		const url = new URL(location.href);
		if (channelId === "general") url.searchParams.delete("channel");
		else url.searchParams.set("channel", channelId);
		url.searchParams.delete("message");
		history.replaceState(null, "", url);
		for (const item of channelList?.querySelectorAll("[data-channel-id]") || []) {
			item.classList.toggle("active", item.dataset.channelId === channelId);
		}
		updateHeader();
		syncMobileChannels();
		seen.clear();
		lastSeq = 0;
		revision = "0";
		for (const el of box.querySelectorAll("[data-chat-message]")) el.remove();
		ensureEmpty();
		clearError();
		stickToBottom = true;
		forceScroll = true;
		refresh();
	}
	function uploadFile(file, onProgress, duration = 0, waveform = "", includeLyrics = true) {
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			xhr.open("POST", "/api/chat/upload");
			xhr.setRequestHeader("Content-Type", "application/octet-stream");
			xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
			xhr.setRequestHeader("X-File-Type", file.type || "application/octet-stream");
			if (duration) xhr.setRequestHeader("X-Duration", String(Math.round(duration)));
			if (waveform) xhr.setRequestHeader("X-Waveform", waveform);
			xhr.setRequestHeader("X-Include-Lyrics", includeLyrics ? "1" : "0");
			xhr.setRequestHeader("Accept", "application/json");
			xhr.upload.onprogress = (event) => {
				if (event.lengthComputable && onProgress) {
					onProgress(Math.round((event.loaded / event.total) * 100));
				}
			};
			xhr.onload = () => {
				let data = {};
				try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
				if (xhr.status >= 200 && xhr.status < 300) resolve(data);
				else {
					const error = new Error(
						data.error === "invalid-type"
							? "Tipo de archivo no permitido."
							: data.error === "quota" || data.error === "user_quota"
								? "Has alcanzado la cuota de adjuntos."
								: data.error === "disk"
									? "No hay espacio suficiente en el servidor."
									: "No se pudo subir el archivo.",
					);
					error.data = data;
					reject(error);
				}
			};
			xhr.onerror = () => reject(new Error("No se pudo subir el archivo."));
			xhr.send(file);
		});
	}
	async function uploadAndSend(text) {
		const currentChannel = channelsCache.find((item) => item.id === channelId);
		if (
			currentChannel?.type === "support" &&
			String(currentChannel.owner || "").toLowerCase() !== currentUser.toLowerCase() &&
			currentChannel.support?.ticketId
		) {
			if (selectedFile) {
				throw new Error("En una respuesta de soporte, envía solo texto.");
			}
			const data = await request(
				`/api/chat/tickets/${encodeURIComponent(currentChannel.support.ticketId)}/reply`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ text }),
				},
			);
			return data;
		}
		if (editTarget) {
			const data = await request(
				`/api/chat/messages/${encodeURIComponent(editTarget.id)}/edit`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ text, channel: channelId }),
				},
			);
			clearContext();
			return data;
		}
		let attachment = "";
		const island = window.ProxyIsland;
		const uploadId = `chat-upload:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
		let islandUpload = false;
		let lookupShown = false;
		const wantLyrics = !includeLyrics || includeLyrics.checked;
		const songLink = !selectedFile && isSongLink(text);
		const linkIslandId = `chat-link:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
		if (songLink && island?.loading) {
			island.loading({
				id: linkIslandId,
				title: wantLyrics ? "Buscando letras…" : "Buscando canción…",
			});
		}
		if (selectedFile) {
			if (selectedFile.size > 5 * 1024 * 1024) throw new Error("El archivo supera 5 MB.");
			let analysis = null;
			if (String(selectedFile.type || "").startsWith("audio/")) {
				analysis = await analyzeAudio(selectedFile);
			}
			if (island?.progress) {
				island.progress({
					id: uploadId,
					title: "Subiendo archivo",
					description: selectedFile.name,
					value: 0,
				});
				islandUpload = true;
			} else {
				if (uploadProgress) uploadProgress.hidden = false;
				if (uploadBar) uploadBar.style.width = "0%";
			}
			try {
				const data = await uploadFile(
					selectedFile,
					(percent) => {
						if (islandUpload) {
							island.update(uploadId, {
								progress: percent / 100,
								trailing: `${percent}%`,
							});
							if (
								percent >= 100 &&
								!lookupShown &&
								String(selectedFile.type || "").startsWith("audio/")
							) {
								lookupShown = true;
								island.update(uploadId, {
									title: wantLyrics ? "Buscando letras…" : "Analizando audio…",
									trailing: "100%",
								});
							}
						} else if (uploadBar) {
							uploadBar.style.width = `${percent}%`;
						}
					},
					analysis?.duration || 0,
					analysis?.waveform?.length ? analysis.waveform.join(",") : "",
					wantLyrics,
				);
				attachment = data.upload.id;
				const song = data.upload?.song;
				if (islandUpload) {
					island.update(uploadId, {
						title: song?.hasLyrics ? "Letras encontradas" : "Archivo subido",
						description: song?.title
							? song.artist
								? `${song.artist} - ${song.title}`
								: song.title
							: selectedFile.name,
						progress: undefined,
						trailing: undefined,
					});
				}
			} catch (error) {
				if (islandUpload) {
					island.update(uploadId, {
						type: "error",
						title: "No se pudo subir",
						description: error.message,
						progress: undefined,
						trailing: undefined,
						duration: 6500,
					});
					error.islandShown = true;
				}
				throw error;
			} finally {
				if (!islandUpload) {
					if (uploadProgress) uploadProgress.hidden = true;
					if (uploadBar) uploadBar.style.width = "0%";
				}
			}
		}
		const supportAiPending =
			currentChannel?.type === "support" &&
			String(currentChannel.owner || "").toLowerCase() === currentUser.toLowerCase() &&
			box.dataset.supportAi === "1" &&
			currentChannel.support?.status !== "escalated" &&
			currentChannel.support?.status !== "waiting" &&
			currentChannel.support?.node !== "free_text" &&
			!selectedFile &&
			!songLink &&
			String(text || "").trim().length > 0;
		const supportAiId = `support-ai:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
		if (supportAiPending && island?.loading) {
			island.loading({ id: supportAiId, title: "Soporte está pensando…" });
		}
		let data;
		try {
			data = await request("/api/chat/messages", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					text,
					channel: channelId,
					attachment,
					reply: replyTarget?.id || "",
					includeLyrics: wantLyrics ? "1" : "0",
				}),
			});
		} catch (error) {
			if (islandUpload) {
				island.update(uploadId, {
					type: "error",
					title: "No se pudo enviar",
					description: error.message,
					progress: undefined,
					trailing: undefined,
					duration: 6500,
				});
				error.islandShown = true;
			}
			if (songLink) {
				island.update(linkIslandId, {
					type: "error",
					title: "No se pudo buscar la letra",
					description: error.message,
					duration: 6500,
				});
			}
			if (supportAiPending) {
				island?.update?.(supportAiId, {
					type: "error",
					title: "No se pudo consultar el soporte",
					description: error.message,
					duration: 6500,
				});
			}
			throw error;
		}
		if (islandUpload) {
			const song = data.message?.attachment?.song;
			island.update(uploadId, {
				type: "success",
				title: "Mensaje enviado",
				description: song?.hasLyrics
					? song.artist
						? `${song.artist} - ${song.title}`
						: song.title
					: selectedFile.name,
				progress: undefined,
				trailing: undefined,
				duration: 3000,
			});
		}
		if (songLink) {
			const song = data.message?.song;
			island.update(linkIslandId, {
				type: "success",
				title: song?.hasLyrics ? "Letras encontradas" : "Mensaje enviado",
				description: song?.title
					? song.artist
						? `${song.artist} - ${song.title}`
						: song.title
					: String(text || "").slice(0, 180) || "Enlace compartido",
				duration: 4000,
			});
		}
		if (supportAiPending) island?.dismiss?.(supportAiId, "done");
		clearContext();
		return data;
	}

	const mobileChannel = document.getElementById("chat-mobile-channel");
	mobileChannel?.addEventListener("change", () => switchChannel(mobileChannel.value));

	if (channelList) {
		channelList.addEventListener("click", (event) => {
			const item = event.target.closest("[data-channel-id]");
			if (item) switchChannel(item.dataset.channelId);
		});
	}
	if (input) {
		input.addEventListener("input", () => {
			if (counter) counter.textContent = String(input.value.length);
			if (input.value.trim() && Date.now() - lastTypingAt > 2500) {
				lastTypingAt = Date.now();
				request("/api/chat/typing", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ channel: channelId }),
				}).catch(() => {});
			}
		});
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && !event.shiftKey) {
				event.preventDefault();
				form?.requestSubmit();
			}
		});
	}
	function selectFile(file) {
		if (!file) return;
		cancelRecording();
		if (file.size > 5 * 1024 * 1024) {
			showError("El archivo supera 5 MB.");
			return;
		}
		selectedFile = file;
		if (fileName) fileName.textContent = `${file.name} · ${Math.ceil(file.size / 1024)} KB`;
		updateLyricsChoice();
	}
	const MAX_AUDIO_SECONDS = 120;
	let recorder = null;
	let recChunks = [];
	let recStream = null;
	let recTimer = null;
	let recStartedAt = 0;
	let recBlob = null;
	let recDuration = 0;
	let recUrl = "";
	let recCancelled = false;
	let recBusy = false;
	let recStarting = false;
	let recLevels = [];
	let recWaveform = [];
	let recAudioCtx = null;
	let recAnalyser = null;
	let recSource = null;
	let recFrame = null;
	let recFreq = null;
	let recTimeData = null;
	let recLiveBars = [];
	let recBarLevels = [];

	function pickAudioType() {
		if (!window.MediaRecorder) return "";
		const types = [
			"audio/webm;codecs=opus",
			"audio/webm",
			"audio/ogg;codecs=opus",
			"audio/ogg",
			"audio/mp4",
		];
		return types.find((type) => MediaRecorder.isTypeSupported?.(type)) || "";
	}
	function stopRecStream() {
		if (!recStream) return;
		for (const track of recStream.getTracks()) track.stop();
		recStream = null;
	}
	function stopLiveWave() {
		if (recFrame) cancelAnimationFrame(recFrame);
		recFrame = null;
		if (recSource) {
			try {
				recSource.disconnect();
			} catch {}
			recSource = null;
		}
		if (recAudioCtx) {
			const context = recAudioCtx;
			recAudioCtx = null;
			try {
				context.close?.().catch?.(() => {});
			} catch {}
		}
		recAnalyser = null;
		recFreq = null;
		recTimeData = null;
		recLiveBars = [];
		recBarLevels = [];
	}
	function startLiveWave(stream) {
		stopLiveWave();
		const AudioCtx = window.AudioContext || window.webkitAudioContext;
		if (!AudioCtx || !recWave) return;
		try {
			recAudioCtx = new AudioCtx();
			if (recAudioCtx.state === "suspended") recAudioCtx.resume().catch(() => {});
			recAnalyser = recAudioCtx.createAnalyser();
			recAnalyser.fftSize = 256;
			recAnalyser.smoothingTimeConstant = 0.78;
			recSource = recAudioCtx.createMediaStreamSource(stream);
			recSource.connect(recAnalyser);
			recFreq = new Uint8Array(recAnalyser.frequencyBinCount);
			recTimeData = new Uint8Array(recAnalyser.fftSize);
		} catch {
			stopLiveWave();
			return;
		}
		recWave.textContent = "";
		recWave.hidden = false;
		recLiveBars = [];
		recBarLevels = new Array(32).fill(0);
		for (let index = 0; index < 32; index += 1) {
			const bar = document.createElement("span");
			bar.className = "chat-rec-bar";
			bar.style.height = "4px";
			recWave.appendChild(bar);
			recLiveBars.push(bar);
		}
		recLevels = [];
		const draw = () => {
			if (!recAnalyser || !recFreq || !recTimeData) return;
			recAnalyser.getByteFrequencyData(recFreq);
			recAnalyser.getByteTimeDomainData(recTimeData);
			let sum = 0;
			for (let index = 0; index < recTimeData.length; index += 1) {
				const value = (recTimeData[index] - 128) / 128;
				sum += value * value;
			}
			recLevels.push(Math.sqrt(sum / recTimeData.length));
			for (let index = 0; index < recLiveBars.length; index += 1) {
				const bin = Math.floor((index / recLiveBars.length) * recFreq.length * 0.72);
				const level = recFreq[bin] / 255;
				recBarLevels[index] = Math.max(level, recBarLevels[index] * 0.82);
				recLiveBars[index].style.height = `${Math.max(4, Math.round(4 + recBarLevels[index] * 22))}px`;
			}
			recFrame = requestAnimationFrame(draw);
		};
		recFrame = requestAnimationFrame(draw);
	}
	function recordingWaveform(levels) {
		if (!levels.length) return [];
		const bars = 44;
		const peaks = [];
		for (let index = 0; index < bars; index += 1) {
			const start = Math.floor((index / bars) * levels.length);
			const end = Math.max(start + 1, Math.floor(((index + 1) / bars) * levels.length));
			let peak = 0;
			for (let sample = start; sample < end; sample += 1) {
				peak = Math.max(peak, levels[sample] || 0);
			}
			peaks.push(peak);
		}
		const max = Math.max(...peaks, 0.0001);
		return peaks.map((peak) => Math.max(8, Math.round((peak / max) * 100)));
	}
	function resetRecorder() {
		pauseActiveAudio();
		stopLiveWave();
		clearInterval(recTimer);
		recTimer = null;
		stopRecStream();
		recorder = null;
		recChunks = [];
		recBlob = null;
		recDuration = 0;
		recStartedAt = 0;
		recCancelled = false;
		recStarting = false;
		recLevels = [];
		recWaveform = [];
		if (recUrl) URL.revokeObjectURL(recUrl);
		recUrl = "";
		if (recWave) {
			recWave.textContent = "";
			recWave.hidden = false;
		}
		if (recPreview) {
			recPreview.textContent = "";
			recPreview.hidden = true;
		}
		if (recorderBar) {
			recorderBar.hidden = true;
			recorderBar.classList.remove("preview");
		}
		if (recStop) recStop.hidden = false;
		if (recSend) {
			recSend.hidden = true;
			recSend.disabled = false;
			recSend.textContent = "Enviar audio";
		}
		if (recTimeEl) recTimeEl.textContent = "0:00";
		micButton?.classList.remove("recording");
	}
	async function startRecording() {
		if (recorder || recStarting) return;
		if (selectedFile) {
			selectedFile = null;
			if (fileInput) fileInput.value = "";
			if (fileName) fileName.textContent = "";
		}
		if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
			showError("Tu navegador no permite grabar audio. Adjunta un archivo de audio.");
			return;
		}
		clearError();
		recStarting = true;
		try {
			recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (error) {
			recStarting = false;
			showError(
				error?.name === "NotAllowedError" || error?.name === "SecurityError"
					? "Permiso de micrófono denegado. Actívalo en el navegador o adjunta un audio."
					: "No se pudo acceder al micrófono.",
			);
			return;
		}
		if (!recStarting) {
			stopRecStream();
			return;
		}
		recCancelled = false;
		recChunks = [];
		recBlob = null;
		recDuration = 0;
		recStartedAt = Date.now();
		const mimeType = pickAudioType();
		try {
			recorder = new MediaRecorder(recStream, mimeType ? { mimeType } : undefined);
		} catch {
			resetRecorder();
			showError("No se pudo iniciar la grabación.");
			return;
		}
		recorder.addEventListener("dataavailable", (event) => {
			if (event.data?.size) recChunks.push(event.data);
		});
		recorder.addEventListener("stop", finishRecording);
		recorder.start();
		if (recorderBar) {
			recorderBar.hidden = false;
			recorderBar.classList.remove("preview");
		}
		if (recStop) recStop.hidden = false;
		if (recSend) recSend.hidden = true;
		if (recPreview) {
			recPreview.textContent = "";
			recPreview.hidden = true;
		}
		if (recWave) recWave.hidden = false;
		if (recTimeEl) recTimeEl.textContent = "0:00";
		startLiveWave(recStream);
		micButton?.classList.add("recording");
		recStarting = false;
		recTimer = setInterval(() => {
			const elapsed = Math.min(
				MAX_AUDIO_SECONDS,
				Math.floor((Date.now() - recStartedAt) / 1000),
			);
			if (recTimeEl) recTimeEl.textContent = audioTime(elapsed);
			if (elapsed >= MAX_AUDIO_SECONDS) stopRecording();
		}, 250);
	}
	function stopRecording() {
		if (recorder && recorder.state !== "inactive") recorder.stop();
	}
	function finishRecording() {
		const elapsed = Math.min(
			MAX_AUDIO_SECONDS,
			Math.max(1, Math.round((Date.now() - recStartedAt) / 1000)),
		);
		recDuration = elapsed;
		clearInterval(recTimer);
		recTimer = null;
		const levels = recLevels.slice();
		stopLiveWave();
		stopRecStream();
		const type = recorder?.mimeType || pickAudioType() || "audio/webm";
		recorder = null;
		micButton?.classList.remove("recording");
		if (recCancelled) {
			resetRecorder();
			return;
		}
		const blob = new Blob(recChunks, { type });
		recChunks = [];
		if (!blob.size) {
			resetRecorder();
			showError("La grabación quedó vacía. Inténtalo de nuevo.");
			return;
		}
		recBlob = blob;
		recWaveform = recordingWaveform(levels);
		if (recUrl) URL.revokeObjectURL(recUrl);
		recUrl = URL.createObjectURL(blob);
		if (recWave) recWave.hidden = true;
		if (recPreview) {
			recPreview.textContent = "";
			recPreview.appendChild(
				buildAudioPlayer(
					{
						name: "Tu audio",
						type,
						size: blob.size,
						duration: recDuration,
						waveform: recWaveform,
					},
					recUrl,
				),
			);
			recPreview.hidden = false;
		}
		if (recorderBar) {
			recorderBar.hidden = false;
			recorderBar.classList.add("preview");
		}
		if (recTimeEl) recTimeEl.textContent = audioTime(recDuration);
		if (recStop) recStop.hidden = true;
		if (recSend) recSend.hidden = false;
	}
	function cancelRecording() {
		if (recorder && recorder.state !== "inactive") {
			recCancelled = true;
			recorder.stop();
			return;
		}
		resetRecorder();
	}
	async function sendRecording() {
		if (!recBlob || recBusy) return;
		recBusy = true;
		if (recSend) {
			recSend.disabled = true;
			recSend.textContent = "Enviando…";
		}
		clearError();
		const island = window.ProxyIsland;
		const uploadId = `chat-recording:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
		let islandUpload = false;
		if (island?.progress) {
			island.progress({
				id: uploadId,
				title: "Subiendo audio",
				description: "Preparando el mensaje…",
				value: 0,
			});
			islandUpload = true;
		} else {
			if (uploadProgress) uploadProgress.hidden = false;
			if (uploadBar) uploadBar.style.width = "0%";
		}
		try {
			const type = recBlob.type || "audio/webm";
			const ext = type.includes("ogg")
				? "ogg"
				: type.includes("mp4")
					? "m4a"
					: type.includes("mpeg")
						? "mp3"
						: type.includes("wav")
							? "wav"
							: "webm";
			const name = `audio-${Date.now()}.${ext}`;
			let file;
			try {
				file = new File([recBlob], name, { type });
			} catch {
				file = recBlob;
				file.name = name;
			}
			const uploaded = await uploadFile(
				file,
				(percent) => {
					if (islandUpload) {
						island.update(uploadId, {
							progress: percent / 100,
							trailing: `${percent}%`,
						});
					} else if (uploadBar) {
						uploadBar.style.width = `${percent}%`;
					}
				},
				recDuration,
				recWaveform.length ? recWaveform.join(",") : "",
			);
			if (islandUpload) {
				island.update(uploadId, {
					title: "Audio subido",
					description: "Enviando mensaje…",
					progress: undefined,
					trailing: undefined,
				});
			}
			const caption = (input?.value || "").trim();
			const data = await request("/api/chat/messages", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					text: caption,
					channel: channelId,
					attachment: uploaded.upload.id,
					reply: replyTarget?.id || "",
				}),
			});
			if (islandUpload) {
				island.update(uploadId, {
					type: "success",
					title: "Audio enviado",
					progress: undefined,
					trailing: undefined,
					duration: 3000,
				});
			}
			resetRecorder();
			clearContext();
			if (input) input.value = "";
			if (counter) counter.textContent = "0";
			if (data.message) appendMessages([data.message]);
			await refresh();
			await refreshChannels();
			scrollBottom(true);
		} catch (error) {
			if (islandUpload) {
				island.update(uploadId, {
					type: "error",
					title: "No se pudo enviar el audio",
					description: error.message,
					progress: undefined,
					trailing: undefined,
					duration: 6500,
				});
				error.islandShown = true;
			}
			showError(error.message, { islandShown: error.islandShown });
			if (recSend) {
				recSend.disabled = false;
				recSend.textContent = "Reintentar";
			}
		} finally {
			recBusy = false;
			if (!islandUpload) {
				if (uploadProgress) uploadProgress.hidden = true;
				if (uploadBar) uploadBar.style.width = "0%";
			}
		}
	}
	micButton?.addEventListener("click", () => {
		if (recBlob) {
			recPreview?.querySelector("[data-audio-play]")?.click();
			return;
		}
		if (recorder) {
			stopRecording();
			return;
		}
		startRecording();
	});
	recStop?.addEventListener("click", stopRecording);
	recSend?.addEventListener("click", sendRecording);
	recCancel?.addEventListener("click", cancelRecording);
	initAudioPlayers();
	input?.addEventListener("input", updateLyricsChoice);
	if (fileInput) {
		fileInput.addEventListener("change", () => {
			selectFile(fileInput.files?.[0] || null);
		});
	}
	input?.addEventListener("paste", (event) => {
		const items = [...(event.clipboardData?.items || [])];
		const image = items.find((item) => item.kind === "file" && item.type.startsWith("image/"));
		if (!image) return;
		const file = image.getAsFile();
		if (file) {
			event.preventDefault();
			selectFile(file);
			input.focus();
		}
	});
	const main = document.querySelector(".chat-main");
	if (main) {
		let dragDepth = 0;
		main.addEventListener("dragenter", (event) => {
			if (!event.dataTransfer?.types?.includes("Files")) return;
			event.preventDefault();
			dragDepth += 1;
			main.classList.add("dragover");
		});
		main.addEventListener("dragover", (event) => {
			if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
		});
		main.addEventListener("dragleave", () => {
			dragDepth = Math.max(0, dragDepth - 1);
			if (!dragDepth) main.classList.remove("dragover");
		});
		main.addEventListener("drop", (event) => {
			if (!event.dataTransfer?.files?.length) return;
			event.preventDefault();
			dragDepth = 0;
			main.classList.remove("dragover");
			selectFile(event.dataTransfer.files[0]);
			input?.focus();
		});
	}
	if (form && input) {
		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			if (recorder) {
				showError("Detén la grabación antes de enviar el mensaje.");
				return;
			}
			if (recBlob) {
				await sendRecording();
				return;
			}
			const text = input.value.trim();
			if (!text && !selectedFile) return;
			stickToBottom = true;
			clearError();
			if (send) send.disabled = true;
			try {
				const data = await uploadAndSend(text);
				if (finishSupportAction(data)) return;
				input.value = "";
				selectedFile = null;
				if (fileInput) fileInput.value = "";
				if (fileName) fileName.textContent = "";
				updateLyricsChoice();
				if (counter) counter.textContent = "0";
				if (data.message) appendMessages([data.message]);
				await refresh();
				await refreshChannels();
				syncCurrentSupportOptions();
				scrollBottom(true);
			} catch (error) {
				showError(error.message, { islandShown: error.islandShown });
				if (error.data?.retryAfter) {
					const wait = Math.max(1, Number(error.data.retryAfter) || 1);
					cooldownUntil = Date.now() + wait * 1000;
					if (send) send.disabled = true;
					setTimeout(() => {
						if (send && Date.now() >= cooldownUntil) send.disabled = false;
					}, wait * 1000);
				}
			} finally {
				if (send && Date.now() >= cooldownUntil) send.disabled = false;
				input.focus();
			}
		});
	}
	box.addEventListener("click", async (event) => {
		const contextButton = event.target.closest("[data-ticket-context]");
		if (contextButton) {
			event.preventDefault();
			openStaffContext(String(contextButton.dataset.channelId || ""));
			return;
		}
		const choiceButton = event.target.closest("[data-support-choice]");
		if (choiceButton) {
			event.preventDefault();
			const group = choiceButton.closest(".chat-support-options");
			const choice = String(choiceButton.dataset.supportChoice || "");
			const island = window.ProxyIsland;
			const aiChoice = choice.startsWith("ai:") && choice !== "ai:human" && choice !== "ai:resolved";
			const aiIslandId = `support-ai-choice:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
			if (aiChoice && island?.loading) {
				island.loading({ id: aiIslandId, title: "Soporte está pensando…" });
			}
			group?.querySelectorAll("button").forEach((button) => {
				button.disabled = true;
			});
			try {
				const data = await request("/api/chat/messages", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						channel: channelId,
						text: choiceButton.dataset.supportLabel || choiceButton.textContent || "",
						supportChoice: choice,
					}),
				});
				if (finishSupportAction(data)) return;
				if (data.deletedChannelId) {
					location.href = "/chat/soporte?closed=1";
					return;
				}
				if (data.message) appendMessages([data.message]);
				if (Array.isArray(data.supportMessages)) appendMessages(data.supportMessages);
				await refreshChannels();
				syncCurrentSupportOptions();
				scrollBottom(true);
			} catch (error) {
				showError(error.message);
				group?.querySelectorAll("button").forEach((button) => {
					button.disabled = false;
				});
			} finally {
				if (aiChoice) island?.dismiss?.(aiIslandId, "done");
			}
			return;
		}
		const ticketButton = event.target.closest("[data-ticket-action]");
		if (ticketButton) {
			event.preventDefault();
			const ticketId = String(ticketButton.dataset.ticketId || "");
			const action = String(ticketButton.dataset.ticketAction || "");
			if (!ticketId || !["claim", "close", "discard"].includes(action)) return;
			ticketButton.disabled = true;
			try {
				await request(
					`/api/chat/tickets/${encodeURIComponent(ticketId)}/${action}`,
					{ method: "POST" },
				);
				const card = ticketButton.closest(".chat-ticket");
				const badge = card?.querySelector(".chat-ticket-head .badge");
				const nextStatus =
					action === "claim" ? "in_progress" : action === "discard" ? "discarded" : "closed";
				if (badge) {
					badge.className = `badge ticket-status-${nextStatus}`;
					badge.textContent =
						nextStatus === "in_progress"
							? "en curso"
							: nextStatus === "discarded"
								? "descartado"
								: "cerrado";
				}
				card?.querySelector(".chat-ticket-actions")?.remove();
			} catch (error) {
				showError(error.message);
				ticketButton.disabled = false;
			}
			return;
		}
		const replyButton = event.target.closest("[data-chat-reply]");
		if (replyButton) {
			const article = replyButton.closest("[data-chat-message]");
			const id = replyButton.dataset.chatReply;
			const stored = messageStore.get(String(id));
			const username =
				stored?.username ||
				article?.querySelector(".chat-author")?.textContent ||
				(article?.classList.contains("own") ? currentUser : "");
			const text =
				stored?.text || article?.querySelector(".chat-text")?.textContent || "";
			setContext("reply", {
				id,
				username,
				displayName: stored?.displayName || username,
				text,
				attachment: stored?.attachment || null,
			});
			input?.focus();
			return;
		}
		const editButton = event.target.closest("[data-chat-edit]");
		if (editButton) {
			const article = editButton.closest("[data-chat-message]");
			const id = editButton.dataset.chatEdit;
			const stored = messageStore.get(String(id));
			const text =
				stored?.text || article?.querySelector(".chat-text")?.textContent || "";
			setContext("edit", { id, text });
			return;
		}
		const pinButton = event.target.closest("[data-chat-pin]");
		if (pinButton) {
			const id = pinButton.dataset.chatPin;
			const unpin = pinButton.dataset.pinned === "1";
			pinButton.disabled = true;
			try {
				const data = await request(
					`/api/chat/messages/${encodeURIComponent(id)}/${unpin ? "unpin" : "pin"}`,
					{
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ channel: channelId }),
					},
				);
				if (data.message) replaceMessage(data.message);
				renderPinned(data.pinned);
			} catch (error) {
				showError(error.message);
				pinButton.disabled = false;
			}
			return;
		}
		const deleteButton = event.target.closest("[data-chat-delete]");
		if (deleteButton) {
			if (!confirm("¿Eliminar este mensaje?")) return;
			deleteButton.disabled = true;
			try {
				await request(`/api/chat/messages/${encodeURIComponent(deleteButton.dataset.chatDelete)}/delete`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ channel: channelId }),
				});
				const article = deleteButton.closest("[data-chat-message]");
				if (activeAudio && article?.contains(activeAudio)) pauseActiveAudio();
				const top = box.scrollTop;
				seen.delete(String(deleteButton.dataset.chatDelete));
				article?.remove();
				box.scrollTop = top;
				ensureEmpty();
				await refreshChannels();
				await refresh();
			} catch (error) {
				showError(error.message);
				deleteButton.disabled = false;
			}
			return;
		}
		const reaction = event.target.closest("[data-chat-react],[data-chat-reaction]");
		if (reaction) {
			event.preventDefault();
			const article = reaction.closest("[data-chat-message]");
			const messageId = article?.dataset.chatId;
			const emoji = reaction.dataset.chatReact || reaction.dataset.chatReaction;
			if (!messageId || !emoji) return;
			try {
				const data = await request(
					`/api/chat/messages/${encodeURIComponent(messageId)}/reaction`,
					{
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ emoji, channel: channelId }),
					},
				);
				if (data.message) replaceMessage(data.message);
			} catch (error) {
				showError(error.message);
			}
			return;
		}
		const vote = event.target.closest("[data-chat-vote]");
		if (vote) {
			const article = vote.closest("[data-chat-message]");
			const messageId = article?.dataset.chatId;
			if (!messageId) return;
			try {
				const data = await request(
					`/api/chat/polls/${encodeURIComponent(messageId)}/vote`,
					{
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ option: Number(vote.dataset.chatVote), channel: channelId }),
					},
				);
				if (data.message) replaceMessage(data.message);
			} catch (error) {
				showError(error.message);
			}
		}
	});

	function bindDialog(openId, dialogId) {
		const open = document.getElementById(openId);
		const dialog = document.getElementById(dialogId);
		open?.addEventListener("click", () => dialog?.showModal());
	}
	bindDialog("chat-new-dm", "chat-dm-dialog");
	bindDialog("chat-new-group", "chat-group-dialog");
	bindDialog("chat-new-poll", "chat-poll-dialog");
	bindDialog("chat-friends", "chat-friends-dialog");
	bindDialog("chat-alias-open", "chat-alias-dialog");
	staffContextOpen?.addEventListener("click", () => openStaffContext(channelId));
	supportClear?.addEventListener("click", async () => {
		if (!confirm("¿Borrar esta conversación de soporte y empezar de cero?")) return;
		supportClear.disabled = true;
		try {
			const data = await request("/api/chat/support/clear", { method: "POST" });
			const ok = data.ticketIds?.length ? "support_cleared_ticket" : "support_cleared";
			location.href = `/chat?channel=${encodeURIComponent(data.channelId || "general")}&ok=${ok}`;
		} catch (error) {
			supportClear.disabled = false;
			showError(error.message);
		}
	});
	document.querySelectorAll(".chat-new-list button").forEach((button) => {
		button.addEventListener("click", () => button.closest("details")?.removeAttribute("open"));
	});
	document.addEventListener("click", (event) => {
		if (event.target.closest?.(".chat-new-menu")) return;
		document.querySelector(".chat-new-menu[open]")?.removeAttribute("open");
	});
	aliasOpen?.addEventListener("click", () => {
		syncAliasUi();
		setTimeout(() => aliasInput?.focus(), 30);
	});
	async function saveAlias(value) {
		const target = String(aliasTargetInput?.value || "").trim();
		if (!target) return;
		if (aliasSave) aliasSave.disabled = true;
		if (aliasClear) aliasClear.disabled = true;
		try {
			const data = await request("/api/chat/alias", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: target, alias: value }),
			});
			channelsRequest += 1;
			channelsCache = data.channels || channelsCache;
			renderChannelList();
			syncMobileChannels();
			updateHeader();
			aliasDialog?.close();
			revision = "0";
			lastSeq = 0;
			stickToBottom = true;
			await refresh();
		} catch (error) {
			showError(error.message);
		} finally {
			if (aliasSave) aliasSave.disabled = false;
			if (aliasClear) aliasClear.disabled = false;
		}
	}
	aliasSave?.addEventListener("click", () => saveAlias(aliasInput?.value || ""));
	aliasClear?.addEventListener("click", () => {
		if (aliasInput) aliasInput.value = "";
		saveAlias("");
	});
	const friendSearch = document.getElementById("friend-search");
	const friendResults = document.getElementById("friend-results");
	const friendSearchHint = document.getElementById("friend-search-hint");
	const friendSearchEmpty = document.getElementById("friend-search-empty");
	if (friendSearch && friendResults) {
		const applyFriendSearch = () => {
			const query = friendSearch.value.trim().toLowerCase();
			let visible = 0;
			for (const row of friendResults.querySelectorAll(".friend-result")) {
				const matches = !!query && row.dataset.friendName.includes(query);
				row.hidden = !matches;
				if (matches) visible += 1;
			}
			friendResults.hidden = !query;
			if (friendSearchHint) friendSearchHint.hidden = !!query;
			if (friendSearchEmpty) friendSearchEmpty.hidden = !query || visible > 0;
		};
		friendSearch.addEventListener("input", applyFriendSearch);
		applyFriendSearch();
		document.getElementById("chat-friends")?.addEventListener("click", () => {
			setTimeout(() => friendSearch.focus(), 30);
		});
	}
	document.querySelectorAll("[data-close-dialog]").forEach((button) => {
		button.addEventListener("click", () => button.closest("dialog")?.close());
	});
	staffContextBody?.addEventListener("click", async (event) => {
		const aiContextButton = event.target.closest("[data-staff-ai-context]");
		if (aiContextButton) {
			const pre = aiContextButton.parentElement?.querySelector(".chat-staff-context-pre");
			if (!pre) return;
			pre.hidden = false;
			pre.textContent = "Cargando…";
			aiContextButton.disabled = true;
			try {
				const data = await request(
					`/api/chat/support/${encodeURIComponent(staffContextChannelId)}/ai-context`,
				);
				pre.textContent = data.prompt || JSON.stringify(data.context || {}, null, 2);
			} catch (error) {
				pre.textContent = error.message;
			} finally {
				aiContextButton.disabled = false;
			}
			return;
		}
		const logout = event.target.closest("[data-staff-logout]");
		if (logout) {
			const username = String(logout.dataset.username || "");
			if (!username || !confirm(`¿Cerrar todas las sesiones de ${username}?`)) return;
			logout.disabled = true;
			try {
				const result = await request(
					`/api/admin/users/${encodeURIComponent(username)}/logout`,
					{ method: "POST" },
				);
				const note = document.createElement("p");
				note.className = "muted";
				note.textContent = `Sesiones cerradas: ${result.count || 0}.`;
				logout.replaceWith(note);
			} catch (error) {
				showError(error.message);
				logout.disabled = false;
			}
			return;
		}
		const actionButton = event.target.closest("[data-staff-ticket-action]");
		if (!actionButton) return;
		const action = String(actionButton.dataset.staffTicketAction || "");
		const ticketId = String(actionButton.dataset.ticketId || "");
		const area = String(actionButton.dataset.ticketArea || "admin");
		if (!ticketId || !["claim", "close", "discard"].includes(action)) return;
		const labels = {
			claim: "¿Marcar este ticket como en curso?",
			close: "¿Cerrar el ticket y borrar el chat de soporte?",
			discard: "¿Descartar el ticket y borrar el chat de soporte?",
		};
		if (!confirm(labels[action])) return;
		actionButton.disabled = true;
		try {
			await request(`/api/chat/tickets/${encodeURIComponent(ticketId)}/${action}`, {
				method: "POST",
			});
			staffContextDialog?.close();
			if (action === "claim") {
				refresh();
				refreshChannels();
			} else {
				location.href = `/chat?channel=${area === "mod" ? "staff-mod" : "staff-admin"}`;
			}
		} catch (error) {
			showError(error.message);
			actionButton.disabled = false;
		}
	});
	contextCancel?.addEventListener("click", () => {
		const wasEditing = !!editTarget;
		clearContext();
		if (wasEditing && input) {
			input.value = "";
			if (counter) counter.textContent = "0";
		}
	});
	loadOlderButton?.addEventListener("click", loadOlder);
	pinnedBar?.addEventListener("click", (event) => {
		const chip = event.target.closest("[data-chat-jump]");
		if (chip) jumpToMessage(chip.dataset.chatJump);
	});
	let searchTimer = null;
	async function runSearch() {
		if (!searchInput || !searchResults) return;
		const query = searchInput.value.trim();
		searchResults.textContent = "";
		if (query.length < 2) {
			const hint = document.createElement("p");
			hint.className = "muted";
			hint.textContent = "Escribe al menos 2 caracteres.";
			searchResults.appendChild(hint);
			return;
		}
		const currentOnly = searchCurrent?.checked ? channelId : "";
		try {
			const data = await request(
				`/api/chat/search?q=${encodeURIComponent(query)}&channel=${encodeURIComponent(currentOnly)}`,
			);
			const channels = new Map(
				(data.channels || []).map((channel) => [channel.id, channel]),
			);
			for (const message of data.messages || []) {
				const button = document.createElement("button");
				button.type = "button";
				button.className = "chat-search-result";
				button.dataset.chatResult = String(message.id);
				button.dataset.chatChannel = String(message.channelId);
				const head = document.createElement("div");
				head.className = "chat-search-result-head";
				const author = document.createElement("strong");
				author.textContent = message.displayName || message.username;
				const channel = document.createElement("span");
				channel.className = "badge";
				channel.textContent =
					channels.get(message.channelId)?.name || message.channelId;
				const time = document.createElement("time");
				time.textContent = timeText(message.at);
				head.append(author, channel, time);
				const text = document.createElement("p");
				text.textContent = String(
					message.text || attachmentLabel(message.attachment),
				).slice(0, 180);
				button.append(head, text);
				searchResults.appendChild(button);
			}
			if (!data.messages?.length) {
				const empty = document.createElement("p");
				empty.className = "muted";
				empty.textContent = "Sin resultados.";
				searchResults.appendChild(empty);
			}
		} catch (error) {
			const empty = document.createElement("p");
			empty.className = "msg error";
			empty.textContent = error.message;
			searchResults.appendChild(empty);
		}
	}
	searchOpen?.addEventListener("click", () => {
		searchDialog?.showModal();
		setTimeout(() => searchInput?.focus(), 30);
		if (searchInput && !searchInput.value) runSearch();
	});
	searchInput?.addEventListener("input", () => {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(runSearch, 180);
	});
	searchCurrent?.addEventListener("change", runSearch);
	searchResults?.addEventListener("click", (event) => {
		const item = event.target.closest("[data-chat-result]");
		if (!item) return;
		const targetChannel = item.dataset.chatChannel;
		const messageId = item.dataset.chatResult;
		searchDialog?.close();
		if (targetChannel && targetChannel !== channelId) {
			switchChannel(targetChannel);
			setTimeout(() => jumpToMessage(messageId), 500);
		} else {
			jumpToMessage(messageId);
		}
	});

	async function createDm(username) {
		if (!username) return;
		try {
			await request("/api/chat/channels/dm", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username }),
			});
			document.getElementById("chat-dm-dialog")?.close();
			await refreshChannels();
			const dm = channelsCache.find(
				(channel) =>
					channel.type === "dm" &&
					channel.name.toLowerCase() === String(username).toLowerCase(),
			);
			if (dm) switchChannel(dm.id);
		} catch (error) {
			showError(error.message);
		}
	}
	const dmSearch = document.getElementById("chat-dm-search");
	const dmResults = document.getElementById("chat-dm-results");
	const dmHint = document.getElementById("chat-dm-hint");
	const dmEmpty = document.getElementById("chat-dm-empty");
	if (dmSearch && dmResults) {
		const applyDmSearch = () => {
			const query = dmSearch.value.trim().toLowerCase();
			let visible = 0;
			for (const row of dmResults.querySelectorAll(".dm-result")) {
				const matches = !!query && row.dataset.dmName.includes(query);
				row.hidden = !matches;
				if (matches) visible += 1;
			}
			dmResults.hidden = !query;
			if (dmHint) dmHint.hidden = !!query;
			if (dmEmpty) dmEmpty.hidden = !query || visible > 0;
		};
		dmSearch.addEventListener("input", applyDmSearch);
		applyDmSearch();
		dmResults.addEventListener("click", (event) => {
			const row = event.target.closest("[data-dm-user]");
			if (row) createDm(row.dataset.dmUser);
		});
		document.getElementById("chat-new-dm")?.addEventListener("click", () => {
			setTimeout(() => dmSearch.focus(), 30);
		});
	}
	document.getElementById("chat-group-search")?.addEventListener("input", (event) => {
		const query = String(event.target.value || "").toLowerCase().trim();
		for (const option of document.querySelectorAll("#chat-group-members .chat-member-option")) {
			const matches = !query || option.dataset.memberName.includes(query);
			option.hidden = !matches;
			option.style.display = matches ? "" : "none";
		}
		const empty = document.getElementById("chat-group-empty");
		if (empty) {
			const anyVisible = [...document.querySelectorAll("#chat-group-members .chat-member-option")].some(
				(option) => option.style.display !== "none",
			);
			empty.hidden = anyVisible;
		}
	});
	document.getElementById("chat-group-create")?.addEventListener("click", async () => {
		const name = document.getElementById("chat-group-name");
		const members = document.getElementById("chat-group-members");
		const selected = [...(members?.querySelectorAll('input[type="checkbox"]:checked') || [])].map(
			(input) => input.value,
		);
		if (!name?.value.trim() || !selected.length) {
			showError("Pon un nombre y elige al menos un miembro.");
			return;
		}
		try {
			const data = await request("/api/chat/channels/group", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ name: name.value, members: selected }),
			});
			document.getElementById("chat-group-dialog")?.close();
			await refreshChannels();
			if (data.channel) switchChannel(data.channel.id);
		} catch (error) {
			showError(error.message);
		}
	});
	document.getElementById("chat-poll-create")?.addEventListener("click", async () => {
		const question = document.getElementById("chat-poll-question");
		const options = document.getElementById("chat-poll-options");
		const values = String(options?.value || "").split("\n").map((v) => v.trim()).filter(Boolean);
		try {
			const data = await request("/api/chat/polls", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ channel: channelId, question: question?.value || "", options: values }),
			});
			document.getElementById("chat-poll-dialog")?.close();
			if (data.message) appendMessages([data.message]);
			scrollBottom(true);
			await refresh();
		} catch (error) {
			showError(error.message);
		}
	});

	document.addEventListener("pointerdown", () => markChatPresence(), { passive: true });
	document.addEventListener("wheel", () => markChatPresence(), { passive: true });
	document.addEventListener("keydown", () => markChatPresence());
	const navToggle = document.getElementById("nav-toggle");
	const setChatPanel = (panel = "") => {
		if (!chatApp) return;
		chatApp.classList.toggle("sidebar-open", panel === "sidebar");
		if (navToggle) {
			const open = panel === "sidebar";
			navToggle.setAttribute("aria-label", open ? "Cerrar canales" : "Abrir canales");
			navToggle.title = open ? "Cerrar canales" : "Abrir canales";
		}
		chatApp.classList.toggle("details-open", panel === "details");
	};
	document.getElementById("chat-sidebar-open")?.addEventListener("click", () => {
		setChatPanel(chatApp?.classList.contains("sidebar-open") ? "" : "sidebar");
	});
	document.getElementById("chat-sidebar-close")?.addEventListener("click", () => setChatPanel(""));
	const setDetailsHidden = (hidden) => {
		if (!chatApp) return;
		chatApp.classList.toggle("details-hidden", hidden);
		chatApp.classList.remove("details-open");
		if (!hidden) chatApp.classList.add("details-open");
	};
	document.getElementById("chat-details-open")?.addEventListener("click", () => {
		if (!chatApp) return;
		const narrow = window.matchMedia("(max-width: 1120px)").matches;
		const open = chatApp.classList.contains("details-open");
		const hidden = chatApp.classList.contains("details-hidden");
		if (narrow) setDetailsHidden(open);
		else setDetailsHidden(!hidden);
	});
	document.getElementById("chat-details-close")?.addEventListener("click", () => setDetailsHidden(true));
	document.getElementById("chat-backdrop")?.addEventListener("click", () => {
		if (chatApp?.classList.contains("details-open")) setDetailsHidden(true);
		else setChatPanel("");
	});
	document.getElementById("chat-channel-list")?.addEventListener("click", () => setChatPanel(""));
	document.querySelectorAll("[data-details-tab]").forEach((tab) => {
		tab.addEventListener("click", () => {
			const name = tab.dataset.detailsTab;
			document.querySelectorAll("[data-details-tab]").forEach((item) => {
				const active = item === tab;
				item.classList.toggle("active", active);
				item.setAttribute("aria-selected", active ? "true" : "false");
			});
			document.querySelectorAll("[data-details-panel]").forEach((panel) => {
				panel.classList.toggle("active", panel.dataset.detailsPanel === name);
			});
		});
	});
	document.addEventListener("keydown", (event) => {
		if (event.key !== "Escape") return;
		if (chatApp?.classList.contains("details-open")) setDetailsHidden(true);
		setChatPanel("");
	});
	const closeMessageTools = () => {
		for (const message of box.querySelectorAll(".chat-message.tools-open")) {
			message.classList.remove("tools-open");
		}
	};
	box.addEventListener("click", (event) => {
		if (event.target.closest("a,button,summary,details,input,textarea,label")) return;
		const message = event.target.closest("[data-chat-message]");
		const shouldOpen = message && !message.classList.contains("tools-open");
		closeMessageTools();
		if (shouldOpen) message.classList.add("tools-open");
	});
	document.addEventListener("click", (event) => {
		if (!event.target.closest?.("[data-chat-message]")) closeMessageTools();
	});
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) {
			markChatPresence(true);
			refresh();
			refreshChannels();
			markRead();
		}
	});
	const syncViewportHeight = () => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		document.documentElement.style.setProperty("--chat-vh", `${Math.round(viewport.height)}px`);
	};
	window.visualViewport?.addEventListener("resize", syncViewportHeight);
	window.visualViewport?.addEventListener("scroll", syncViewportHeight);
	syncViewportHeight();

	const initialParams = new URLSearchParams(location.search);
	const focusMessageId = initialParams.get("message");
	if (focusMessageId) {
		for (const delay of [400, 900, 1600]) {
			setTimeout(() => {
				const node = box.querySelector(
					`[data-chat-id="${CSS.escape(focusMessageId)}"]`,
				);
				if (!node) return;
				node.scrollIntoView({ block: "center", behavior: "smooth" });
				node.classList.add("chat-message-focus");
				setTimeout(() => node.classList.remove("chat-message-focus"), 3000);
			}, delay);
		}
		if (initialParams.get("lyrics") === "1") {
			setTimeout(() => openChatLyrics(focusMessageId, { navigate: false }), 1000);
		}
	}

	let realtimeRefreshTimer = 0;
	let realtimeChannelsTimer = 0;
	window.addEventListener("inici:chat-update", (event) => {
		const detail = event.detail || {};
		if (!detail.channelId || detail.channelId === channelId) {
			clearTimeout(realtimeRefreshTimer);
			realtimeRefreshTimer = setTimeout(() => {
				refresh();
			}, 80);
		}
		clearTimeout(realtimeChannelsTimer);
		realtimeChannelsTimer = setTimeout(() => {
			refreshChannels();
		}, 160);
	});
	window.addEventListener("inici:presence-update", () => {
		clearTimeout(realtimeRefreshTimer);
		realtimeRefreshTimer = setTimeout(() => {
			refresh();
			refreshChannels();
		}, 60);
	});
	window.addEventListener("inici:chat-channel-removed", (event) => {
		const detail = event.detail || {};
		if (!detail.channelId) return;
		channelsCache = channelsCache.filter((item) => item.id !== detail.channelId);
		if (detail.channelId === channelId) {
			const isOwner =
				String(detail.owner || "").toLowerCase() === currentUser.toLowerCase();
			if (!isOwner) {
				location.href = "/chat";
				return;
			}
			location.href =
				detail.reason === "discarded"
					? "/chat/soporte?closed=1&discarded=1"
					: "/chat/soporte?closed=1";
			return;
		}
		refreshChannels();
	});
	hydrateSongPanels(box);
	markChatPresence(true);
	setInterval(refresh, 5000);
	setInterval(refreshChannels, 15000);
	insertUnreadDivider();
	markRead();
	refresh();
	refreshChannels();
	scrollBottom(true);
	const pinOnLoad = () => {
		if (stickToBottom) scrollBottom(true);
	};
	window.addEventListener("load", pinOnLoad, { once: true });
	function openChatModal(title, content) {
		const backdrop = document.createElement("div");
		backdrop.className = "chat-share-modal-backdrop";
		const modal = document.createElement("div");
		modal.className = "chat-share-modal";
		modal.innerHTML = `<div class="chat-share-modal-head"><strong>${escapeHtml(title)}</strong><button type="button" class="chat-share-modal-close" aria-label="Cerrar">×</button></div><div class="chat-share-modal-body"></div>`;
		const body = modal.querySelector(".chat-share-modal-body");
		body.appendChild(content);
		backdrop.appendChild(modal);
		document.body.appendChild(backdrop);
		const close = () => backdrop.remove();
		backdrop.addEventListener("click", (event) => {
			if (event.target === backdrop) close();
		});
		modal.querySelector(".chat-share-modal-close")?.addEventListener("click", close);
		const onKey = (event) => {
			if (event.key === "Escape") {
				close();
				document.removeEventListener("keydown", onKey);
			}
		};
		document.addEventListener("keydown", onKey);
		return { close, body };
	}

	const shareTrackButton = document.getElementById("chat-share-track");
	if (shareTrackButton) {
		shareTrackButton.addEventListener("click", async () => {
			try {
				const data = await request("/api/localify/tracks");
				const tracks = Array.isArray(data.tracks) ? data.tracks : [];
				if (!tracks.length) {
					alert("No tienes pistas en Localify.");
					return;
				}
				const search = document.createElement("input");
				search.type = "search";
				search.placeholder = "Buscar pista…";
				search.className = "chat-share-search";
				const list = document.createElement("div");
				list.className = "chat-share-list";
				const renderList = (query = "") => {
					const q = String(query || "").toLowerCase();
					list.innerHTML = "";
					for (const track of tracks) {
						if (q && !`${track.title || ""} ${track.artist || ""}`.toLowerCase().includes(q)) continue;
						const item = document.createElement("button");
						item.type = "button";
						item.className = "chat-share-item";
						item.innerHTML = `<strong>${escapeHtml(track.title || "Pista")}</strong><span>${escapeHtml(track.artist || "")}</span>`;
						item.addEventListener("click", () => {
							const input = document.getElementById("chat-input");
							if (input) {
								const token = `[[localify:${track.id}]]`;
								input.value = `${input.value ? `${input.value} ` : ""}${token} `;
								input.focus();
							}
							closeModal();
						});
						list.appendChild(item);
					}
					if (!list.children.length) list.innerHTML = '<p class="muted">Sin resultados.</p>';
				};
				const wrap = document.createElement("div");
				wrap.className = "chat-share-wrap";
				wrap.appendChild(search);
				wrap.appendChild(list);
				const { close: closeModal } = openChatModal("Compartir pista de Localify", wrap);
				search.addEventListener("input", () => renderList(search.value));
				renderList("");
				setTimeout(() => search.focus(), 50);
			} catch (error) {
				alert(error.message || "No se pudo cargar Localify.");
			}
		});
	}

	const shareLinkButton = document.getElementById("chat-share-link");
	if (shareLinkButton) {
		shareLinkButton.addEventListener("click", () => {
			const input = document.createElement("input");
			input.type = "url";
			input.placeholder = "https://…";
			input.className = "chat-share-url";
			const button = document.createElement("button");
			button.type = "button";
			button.className = "primary small";
			button.textContent = "Compartir";
			const wrap = document.createElement("div");
			wrap.className = "chat-share-wrap";
			wrap.appendChild(input);
			wrap.appendChild(button);
			const { close } = openChatModal("Compartir enlace", wrap);
			button.addEventListener("click", () => {
				const url = input.value.trim();
				if (!url) return;
				const chatInput = document.getElementById("chat-input");
				if (chatInput) {
					chatInput.value = `${chatInput.value ? `${chatInput.value} ` : ""}${url} `;
					chatInput.focus();
				}
				close();
			});
			setTimeout(() => input.focus(), 50);
		});
	}
	window.addEventListener("pageshow", pinOnLoad);
	window.visualViewport?.addEventListener("resize", pinOnLoad);
	for (const delay of [0, 120, 400, 1000]) setTimeout(pinOnLoad, delay);
	document.fonts?.ready?.then(pinOnLoad).catch?.(() => {});
})();
