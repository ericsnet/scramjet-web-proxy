(() => {
	if (window.__screenShareLoaded) return;
	window.__screenShareLoaded = true;

	const $ = (selector) => document.querySelector(selector);
	const MAX_SNAPSHOT_CHARS = 2_850_000;
	let me = null;
	let canModerate = false;
	let dialog = null;
	let watchLayer = null;
	let notice = null;
	let toastTimer = 0;
	let usersTimer = 0;
	let users = [];
	let watching = null;
	let watchStream = null;
	let usersBusy = false;
	let presenceTimer = 0;
	let presenceBusy = false;
	const PRESENCE_CLIENT_ID = (() => {
		try {
			if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
				return crypto.randomUUID();
			}
		} catch {}
		return Math.random().toString(36).slice(2) + Date.now().toString(36);
	})();

	const modeLabel = (mode) => (mode === "web" ? "Solo web proxificada" : "Página del proxy");

	function notify(message, kind = "info", duration = 3600) {
		if (!message) return;
		const island = window.ProxyIsland;
		if (island) {
			const fn =
				kind === "error"
					? island.error
					: kind === "warning"
						? island.warning
						: island.success || island.info;
			if (typeof fn === "function") {
				try {
					fn(message, { duration });
					return;
				} catch {}
			}
		}
		let el = document.getElementById("screen-share-toast");
		if (!el) {
			el = document.createElement("div");
			el.id = "screen-share-toast";
			el.className = "screen-toast";
			el.setAttribute("role", "status");
			document.body.appendChild(el);
		}
		el.textContent = message;
		el.dataset.kind = kind;
		el.hidden = false;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			el.hidden = true;
		}, duration);
	}

	async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
		const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
		const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
		try {
			return await fetch(url, {
				...options,
				signal: controller ? controller.signal : options.signal,
			});
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	async function postJson(url, body, { keepalive = false, timeoutMs = 10000 } = {}) {
		const response = await fetchWithTimeout(
			url,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				keepalive,
			},
			timeoutMs,
		);
		let data = {};
		try {
			data = await response.json();
		} catch {}
		if (!response.ok) {
			const error = new Error(data.message || "No se pudo completar la acción.");
			error.status = response.status;
			throw error;
		}
		return data;
	}

	function getProxiedFrameState() {
		const wrapper = document.getElementById("sj-frame-wrapper");
		const frame = document.getElementById("sj-frame");
		if (!wrapper || !frame) return { active: false };
		const style = getComputedStyle(wrapper);
		if (style.display === "none" || style.visibility === "hidden") return { active: false };
		const rect = frame.getBoundingClientRect();
		if (rect.width < 80 || rect.height < 80) return { active: false };
		return {
			active: true,
			wrapper,
			frame,
			stage: wrapper.querySelector(".frame-stage"),
		};
	}

	function updateCreatorButtons() {
		for (const button of document.querySelectorAll("[data-screen-open]")) {
			button.hidden = !canModerate;
		}
	}

	/* --------------------------- Instantáneas HTML --------------------------- */

	const SECRET_FIELD_PATTERN = /(pass|secret|token|credential|api[_-]?key|auth|session|mfa|totp|otp|pin)/i;

	function isSecretField(field) {
		if (!field) return false;
		const tag = String(field.tagName || "").toUpperCase();
		const type = String(field.type || "").toLowerCase();
		if (type === "password") return true;
		if (tag === "INPUT" && type === "hidden") return true;
		const autocomplete = String(field.getAttribute?.("autocomplete") || field.autocomplete || "").toLowerCase();
		if (autocomplete.includes("password")) return true;
		const nameId = `${field.getAttribute?.("name") || field.name || ""} ${field.getAttribute?.("id") || field.id || ""}`;
		return SECRET_FIELD_PATTERN.test(nameId);
	}

	function scrubSecretFields(root) {
		try {
			for (const field of root.querySelectorAll("input,textarea,select")) {
				if (!isSecretField(field)) continue;
				field.removeAttribute("value");
				if (String(field.tagName || "").toUpperCase() === "TEXTAREA") field.textContent = "";
			}
		} catch {}
	}

	function syncFormValues(liveDoc, cloneRoot) {
		try {
			const liveFields = liveDoc.querySelectorAll("input,textarea,select");
			const cloneFields = cloneRoot.querySelectorAll("input,textarea,select");
			const count = Math.min(liveFields.length, cloneFields.length);
			for (let i = 0; i < count; i++) {
				const live = liveFields[i];
				const clone = cloneFields[i];
				if (!live || !clone) continue;
				if (isSecretField(live) || isSecretField(clone)) {
					clone.removeAttribute("value");
					clone.textContent = "";
					continue;
				}
				const tag = String(live.tagName || "").toUpperCase();
				if (tag === "TEXTAREA") {
					clone.textContent = live.value;
				} else if (tag === "SELECT") {
					for (const option of clone.options) {
						if (option.value === live.value) option.setAttribute("selected", "");
						else option.removeAttribute("selected");
					}
				} else if (live.type === "checkbox" || live.type === "radio") {
					if (live.checked) clone.setAttribute("checked", "");
					else clone.removeAttribute("checked");
				} else {
					clone.setAttribute("value", live.value);
				}
			}
		} catch {}
	}

	function snapshotDocument(doc, baseUrl) {
		if (!doc?.documentElement) return "";
		const clone = doc.documentElement.cloneNode(true);
		clone
			.querySelectorAll("#screen-watch-notice,#screen-share-dialog,#screen-share-toast")
			.forEach((element) => element.remove());
		clone.querySelectorAll("script").forEach((element) => element.remove());
		clone.querySelectorAll("meta[http-equiv]").forEach((element) => {
			if (String(element.getAttribute("http-equiv") || "").toLowerCase() === "refresh") {
				element.remove();
			}
		});
		let head = clone.querySelector("head");
		if (!head) {
			head = doc.createElement("head");
			clone.insertBefore(head, clone.firstChild);
		}
		const base = doc.createElement("base");
		base.setAttribute("href", baseUrl || location.origin + "/");
		head.prepend(base);
		syncFormValues(doc, clone);
		scrubSecretFields(clone);
		const liveCanvases = doc.querySelectorAll("canvas");
		const cloneCanvases = clone.querySelectorAll("canvas");
		for (let i = 0; i < liveCanvases.length; i++) {
			const source = liveCanvases[i];
			const target = cloneCanvases[i];
			if (!target) continue;
			try {
				if (!source.width || !source.height) continue;
				const image = doc.createElement("img");
				image.src = source.toDataURL("image/jpeg", 0.65);
				image.setAttribute("style", "max-width:100%;height:auto;");
				target.replaceWith(image);
			} catch {}
		}
		const liveVideos = doc.querySelectorAll("video");
		const cloneVideos = clone.querySelectorAll("video");
		for (let i = 0; i < liveVideos.length; i++) {
			const source = liveVideos[i];
			const target = cloneVideos[i];
			if (!target) continue;
			try {
				if (source.readyState < 2 || !source.videoWidth || !source.videoHeight) continue;
				const canvas = doc.createElement("canvas");
				const scale = Math.min(1, 960 / source.videoWidth);
				canvas.width = Math.max(1, Math.round(source.videoWidth * scale));
				canvas.height = Math.max(1, Math.round(source.videoHeight * scale));
				const ctx = canvas.getContext("2d");
				if (!ctx) continue;
				ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
				const image = doc.createElement("img");
				image.src = canvas.toDataURL("image/jpeg", 0.65);
				image.setAttribute("style", "max-width:100%;height:auto;");
				target.replaceWith(image);
			} catch {}
		}
		return "<!doctype html>\n" + clone.outerHTML;
	}

	function fallbackSnapshot(mode, label) {
		const safe = String(label || "").replace(/[<>&"]/g, "");
		return {
			mode,
			label: String(label || "").slice(0, 180),
			scrollX: 0,
			scrollY: 0,
			width: 1280,
			height: 720,
			html: `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;background:#111;color:#eee;font:14px/1.5 system-ui,sans-serif"><p>La página es demasiado grande para mostrarla en directo.</p><p style="color:#999">${safe}</p></body>`,
		};
	}

	function takeSnapshot() {
		const proxied = getProxiedFrameState();
		if (proxied.active) {
			try {
				const doc = proxied.frame.contentDocument;
				const win = proxied.frame.contentWindow;
				if (doc?.documentElement) {
					const baseUrl = String(win?.location?.href || location.origin + "/");
					const label =
						String(document.getElementById("sj-frame-url")?.textContent || "").trim() ||
						"Web proxificada";
					const scrollX = Number(win?.scrollX ?? doc.documentElement?.scrollLeft ?? 0) || 0;
					const scrollY = Number(win?.scrollY ?? doc.documentElement?.scrollTop ?? 0) || 0;
					const width = Number(win?.innerWidth || proxied.frame.clientWidth || 0) || 0;
					const height = Number(win?.innerHeight || proxied.frame.clientHeight || 0) || 0;
					const html = snapshotDocument(doc, baseUrl);
					if (html.length > MAX_SNAPSHOT_CHARS) return fallbackSnapshot("web", label);
					return { mode: "web", label: label.slice(0, 180), scrollX, scrollY, width, height, html };
				}
			} catch {}
		}
		const label =
			location.pathname === "/" ? "Proxy Web" : `Proxy Web · ${location.pathname || "/"}`;
		const html = snapshotDocument(document, location.href);
		if (html.length > MAX_SNAPSHOT_CHARS) return fallbackSnapshot("page", label);
		return {
			mode: "page",
			label,
			scrollX: Number(window.scrollX) || 0,
			scrollY: Number(window.scrollY) || 0,
			width: Number(window.innerWidth) || 0,
			height: Number(window.innerHeight) || 0,
			html,
		};
	}

	/* ------------------- Vista del usuario supervisado ------------------------ */

	function buildNotice() {
		if (notice) return;
		notice = document.createElement("div");
		notice.id = "screen-watch-notice";
		notice.className = "screen-share-pill";
		notice.hidden = true;
		notice.innerHTML = `<i aria-hidden="true"></i><span>Sesión supervisada · el creador puede ver y controlar esta página</span>`;
		document.body.appendChild(notice);
	}

	function controlContext(mode) {
		if (mode === "web") {
			const proxied = getProxiedFrameState();
			if (proxied.active) {
				try {
					const win = proxied.frame.contentWindow;
					const doc = proxied.frame.contentDocument;
					if (win && doc) return { win, doc };
				} catch {}
			}
		}
		return { win: window, doc: document };
	}

	function dispatchMouseSequence(win, target, kind, x, y, button, detail = 1) {
		const base = {
			bubbles: true,
			cancelable: true,
			composed: true,
			view: win,
			clientX: x,
			clientY: y,
			screenX: x,
			screenY: y,
			button,
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
		};
		const fire = (name, ctor, extra = {}) => {
			try {
				const Class = win[ctor] || win.Event;
				target.dispatchEvent(new Class(name, { ...base, ...extra }));
			} catch {}
		};
		if (kind === "move") {
			fire("pointermove", "PointerEvent", { buttons: 0 });
			fire("mousemove", "MouseEvent", { buttons: 0 });
			return;
		}
		fire("pointerdown", "PointerEvent", { buttons: 1 });
		fire("mousedown", "MouseEvent", { buttons: 1, detail });
		fire("pointerup", "PointerEvent", { buttons: 0 });
		fire("mouseup", "MouseEvent", { buttons: 0, detail });
		fire("click", "MouseEvent", { buttons: 0, detail });
	}

	function applyRemoteControl(event) {
		if (!event || typeof event !== "object") return;
		const mode = event.mode === "web" ? "web" : "page";
		const { win, doc } = controlContext(mode);
		const width = Math.max(1, Number(win.innerWidth) || 1280);
		const height = Math.max(1, Number(win.innerHeight) || 720);
		const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
		const type = String(event.type || "");
		if (type === "scroll") {
			const x = clamp(Number(event.x) || 0, 0, 1_000_000);
			const y = clamp(Number(event.y) || 0, 0, 1_000_000);
			try {
				win.scrollTo(x, y);
			} catch {}
			return;
		}
		const x = clamp(Number(event.x) || 0, 0, width - 1);
		const y = clamp(Number(event.y) || 0, 0, height - 1);
		let target = null;
		try {
			target = doc.elementFromPoint(x, y);
		} catch {}
		if (!target) target = doc.activeElement || doc.body || doc.documentElement;
		if (!target) return;
		if (type === "move") {
			dispatchMouseSequence(win, target, "move", x, y, 0);
			return;
		}
		if (type === "wheel") {
			const deltaX = clamp(Number(event.deltaX) || 0, -5000, 5000);
			const deltaY = clamp(Number(event.deltaY) || 0, -5000, 5000);
			try {
				const WheelClass = win.WheelEvent || win.MouseEvent;
				target.dispatchEvent(
					new WheelClass("wheel", {
						bubbles: true,
						cancelable: true,
						composed: true,
						view: win,
						clientX: x,
						clientY: y,
						deltaX,
						deltaY,
					}),
				);
			} catch {}
			let node = target;
			while (node && node !== doc.body && node !== doc.documentElement) {
				const canY = node.scrollHeight > node.clientHeight + 1;
				const canX = node.scrollWidth > node.clientWidth + 1;
				if (canY || canX) {
					try {
						if (canY) {
							node.scrollTop = clamp(node.scrollTop + deltaY, 0, node.scrollHeight - node.clientHeight);
						}
						if (canX) {
							node.scrollLeft = clamp(node.scrollLeft + deltaX, 0, node.scrollWidth - node.clientWidth);
						}
					} catch {}
					break;
				}
				node = node.parentElement;
			}
			return;
		}
		if (type === "drag") {
			const fromX = clamp(Number(event.fromX) || 0, 0, width - 1);
			const fromY = clamp(Number(event.fromY) || 0, 0, height - 1);
			const toX = clamp(Number(event.toX) || 0, 0, width - 1);
			const toY = clamp(Number(event.toY) || 0, 0, height - 1);
			let dragTarget = null;
			try {
				dragTarget = doc.elementFromPoint(fromX, fromY);
			} catch {}
			if (!dragTarget) dragTarget = target;
			const fire = (name, ctor, px, py, buttons) => {
				try {
					const Class = win[ctor] || win.Event;
					dragTarget.dispatchEvent(
						new Class(name, {
							bubbles: true,
							cancelable: true,
							composed: true,
							view: win,
							clientX: px,
							clientY: py,
							screenX: px,
							screenY: py,
							button: 0,
							buttons,
							pointerId: 1,
							pointerType: "mouse",
							isPrimary: true,
						}),
					);
				} catch {}
			};
			fire("pointerdown", "PointerEvent", fromX, fromY, 1);
			fire("mousedown", "MouseEvent", fromX, fromY, 1);
			for (let step = 1; step <= 6; step++) {
				const px = fromX + ((toX - fromX) * step) / 6;
				const py = fromY + ((toY - fromY) * step) / 6;
				fire("pointermove", "PointerEvent", px, py, 1);
				fire("mousemove", "MouseEvent", px, py, 1);
			}
			fire("pointerup", "PointerEvent", toX, toY, 0);
			fire("mouseup", "MouseEvent", toX, toY, 0);
			return;
		}
		if (type === "click") {
			const button = clamp(Number(event.button) || 0, 0, 2);
			const detail = clamp(Number(event.detail) || 1, 1, 3);
			try {
				target.focus?.({ preventScroll: true });
			} catch {
				try {
					target.focus?.();
				} catch {}
			}
			dispatchMouseSequence(win, target, "click", x, y, button, detail);
			if (detail >= 2 && button === 0) {
				try {
					const Double = win.MouseEvent || win.Event;
					target.dispatchEvent(
						new Double("dblclick", {
							bubbles: true,
							cancelable: true,
							composed: true,
							view: win,
							clientX: x,
							clientY: y,
							screenX: x,
							screenY: y,
							button: 0,
							detail: 2,
						}),
					);
				} catch {}
			}
			return;
		}
		if (type === "input") {
			const active = doc.activeElement;
			const activeTag = String(active?.tagName || "").toUpperCase();
			let element =
				active &&
				(activeTag === "INPUT" ||
					activeTag === "TEXTAREA" ||
					activeTag === "SELECT" ||
					active.isContentEditable)
					? active
					: target;
			if (!element) return;
			const tag = String(element.tagName || "").toUpperCase();
			const value = String(event.value ?? "").slice(0, 8_000);
			if (tag === "INPUT" || tag === "TEXTAREA") {
				const Ctor = tag === "INPUT" ? win.HTMLInputElement : win.HTMLTextAreaElement;
				try {
					const descriptor = Object.getOwnPropertyDescriptor(Ctor?.prototype || {}, "value");
					if (descriptor?.set) descriptor.set.call(element, value);
					else element.value = value;
				} catch {
					try {
						element.value = value;
					} catch {}
				}
				try {
					element.dispatchEvent(
						new win.InputEvent("input", {
							bubbles: true,
							cancelable: false,
							composed: true,
							inputType: "insertText",
							data: null,
						}),
					);
				} catch {
					try {
						element.dispatchEvent(new win.Event("input", { bubbles: true }));
					} catch {}
				}
			} else if (element.isContentEditable) {
				try {
					element.textContent = value;
					element.dispatchEvent(
						new win.InputEvent("input", {
							bubbles: true,
							composed: true,
							inputType: "insertText",
							data: null,
						}),
					);
				} catch {}
			} else if (tag === "SELECT") {
				try {
					element.value = value;
					element.dispatchEvent(new win.Event("change", { bubbles: true }));
				} catch {}
			}
			return;
		}
		if (type === "key") {
			const key = String(event.key || "");
			if (!key) return;
			const element = doc.activeElement || doc.body || doc.documentElement;
			if (!element) return;
			const options = {
				key,
				code: String(event.code || ""),
				bubbles: true,
				cancelable: true,
				composed: true,
				view: win,
				ctrlKey: !!event.ctrlKey,
				shiftKey: !!event.shiftKey,
				altKey: !!event.altKey,
				metaKey: !!event.metaKey,
			};
			try {
				element.dispatchEvent(new win.KeyboardEvent("keydown", options));
			} catch {}
			try {
				element.dispatchEvent(new win.KeyboardEvent("keyup", options));
			} catch {}
			if (key === "Tab") {
				try {
					const focusables = [...doc.querySelectorAll(
						'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
					)].filter((el) => {
						try {
							return el.getClientRects().length > 0 && win.getComputedStyle(el).visibility !== "hidden";
						} catch {
							return false;
						}
					});
					if (focusables.length) {
						const index = focusables.indexOf(doc.activeElement);
						const next =
							focusables[
								(index + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length
							];
						next?.focus?.();
					}
				} catch {}
			}
			if (key === "Enter" && element.form) {
				try {
					if (typeof element.form.requestSubmit === "function") element.form.requestSubmit();
					else element.form.submit();
				} catch {}
			}
		}
	}

	function observeTargetDocument(state, doc) {
		if (!state || !doc || state.observedDocs.has(doc)) return;
		state.observedDocs.add(doc);
		try {
			const observer = new MutationObserver(() => state.markDirty());
			observer.observe(doc.documentElement || doc, {
				subtree: true,
				childList: true,
				characterData: true,
				attributes: true,
			});
			state.observers.push(observer);
		} catch {}
		try {
			doc.addEventListener("input", () => state.markDirty(), true);
			doc.addEventListener("change", () => state.markDirty(), true);
			doc.defaultView?.addEventListener("scroll", () => state.markDirty(), { passive: true });
			doc.defaultView?.addEventListener("resize", () => state.markDirty(), { passive: true });
		} catch {}
	}

	function ensureTargetObservers(state) {
		observeTargetDocument(state, document);
		if (!state.windowWatched) {
			state.windowWatched = true;
			try {
				window.addEventListener("scroll", () => state.markDirty(), { passive: true });
				window.addEventListener("resize", () => state.markDirty(), { passive: true });
			} catch {}
		}
		const proxied = getProxiedFrameState();
		if (proxied.active) {
			try {
				observeTargetDocument(state, proxied.frame.contentDocument);
				if (!state.frameLoadWatched) {
					state.frameLoadWatched = true;
					proxied.frame.addEventListener(
						"load",
						() => {
							state.observedDocs.delete(proxied.frame.contentDocument);
							state.markDirty();
						},
						{ passive: true },
					);
				}
			} catch {}
		}
	}

	function stopWatchStream() {
		const state = watchStream;
		if (!state) return;
		watchStream = null;
		clearInterval(state.timer);
		for (const observer of state.observers || []) {
			try {
				observer.disconnect();
			} catch {}
		}
		if (notice) notice.hidden = true;
	}

	function startWatchStream(watchId, from) {
		if (!watchId) return;
		if (watchStream?.watchId === watchId) return;
		stopWatchStream();
		buildNotice();
		if (notice) {
			notice.hidden = false;
			notice.title = `Supervisado por ${from || "el creador"}`;
		}
		const state = {
			watchId,
			from: from || "",
			timer: 0,
			sending: false,
			dirty: true,
			changeSeq: 0,
			dynamic: false,
			tick: 0,
			observers: [],
			observedDocs: new Set(),
			frameLoadWatched: false,
			lastHtml: "",
			lastMode: "",
			lastLabel: "",
			lastScrollX: -1,
			lastScrollY: -1,
		};
		state.markDirty = () => {
			state.changeSeq += 1;
			state.dirty = true;
		};
		state.send = async () => {
			if (watchStream !== state || state.sending) return;
			if (!state.dirty) return;
			const sequence = state.changeSeq;
			let snapshot = null;
			try {
				snapshot = takeSnapshot();
			} catch {
				return;
			}
			if (!snapshot?.html) return;
			const scrollX = Math.round(Number(snapshot.scrollX) || 0);
			const scrollY = Math.round(Number(snapshot.scrollY) || 0);
			if (
				snapshot.html === state.lastHtml &&
				snapshot.mode === state.lastMode &&
				snapshot.label === state.lastLabel &&
				scrollX === state.lastScrollX &&
				scrollY === state.lastScrollY
			) {
				if (state.changeSeq === sequence) state.dirty = false;
				return;
			}
			state.sending = true;
			try {
				await postJson(
					"/api/screen/frame",
					{
						watchId: state.watchId,
						mode: snapshot.mode,
						label: snapshot.label,
						scrollX,
						scrollY,
						width: snapshot.width || window.innerWidth || 0,
						height: snapshot.height || window.innerHeight || 0,
						html: snapshot.html,
					},
					{ timeoutMs: 30000 },
				);
				state.lastHtml = snapshot.html;
				state.lastMode = snapshot.mode;
				state.lastLabel = snapshot.label;
				state.lastScrollX = scrollX;
				state.lastScrollY = scrollY;
				state.dynamic = /<(?:canvas|video)\b/i.test(snapshot.html);
				if (state.changeSeq === sequence) state.dirty = false;
			} catch (error) {
				if (error?.status === 404) stopWatchStream();
			} finally {
				state.sending = false;
			}
		};
		watchStream = state;
		ensureTargetObservers(state);
		state.timer = setInterval(() => {
			if (watchStream !== state) return;
			state.tick += 1;
			ensureTargetObservers(state);
			if (state.dynamic || state.tick % 6 === 0) state.markDirty();
			void state.send();
		}, 800);
		void state.send();
	}

	/* ------------------------- Herramienta del creador ------------------------ */

	function handleAssignedWatch(watch) {
		if (watch && watch.watchId) {
			if (watchStream?.watchId !== watch.watchId) {
				startWatchStream(watch.watchId, watch.from);
			}
		} else if (watchStream) {
			stopWatchStream();
		}
	}

	async function pollPresence() {
		if (!me?.username || presenceBusy) return;
		presenceBusy = true;
		try {
			const response = await fetchWithTimeout(
				"/api/screen/presence",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ id: PRESENCE_CLIENT_ID }),
					cache: "no-store",
				},
				8000,
			);
			if (!response.ok) return;
			const data = await response.json().catch(() => ({}));
			handleAssignedWatch(data.watch);
		} catch {}
		finally {
			presenceBusy = false;
		}
	}

	function leavePresence() {
		try {
			fetch("/api/screen/presence/leave", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id: PRESENCE_CLIENT_ID }),
				keepalive: true,
			}).catch(() => {});
		} catch {}
	}

		function buildDialog() {
		if (dialog) return;
		dialog = document.createElement("dialog");
		dialog.id = "screen-share-dialog";
		dialog.className = "screen-dialog";
		dialog.innerHTML = `
			<header class="screen-dialog-head">
				<div><p class="screen-eyebrow">Staff</p><h2>Moderación en directo</h2></div>
				<button type="button" class="screen-dialog-x" data-screen-close aria-label="Cerrar">×</button>
			</header>
			<section class="screen-own">
				<p class="screen-hint">Herramienta para creador, administradores y moderadores. Cada rango solo puede mirar a personas de rango inferior: el creador ve a todos, administración ve a todos menos al creador, y moderación solo ve a usuarios y roles especialistas. Pulsa <strong>Mirar</strong> en un usuario conectado para ver en directo lo que tiene abierto. Si está en una web proxificada, solo se ve esa web; si está en el proxy, se ve su página actual. Dentro de la vista puedes hacer clic, escribir y desplazarte para controlar su página.</p>
			</section>
			<section class="screen-live">
				<h3>Usuarios conectados</h3>
				<div class="screen-live-list" id="screen-user-list"></div>
			</section>`;
		document.body.appendChild(dialog);
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog) dialog.close();
		});
		dialog.querySelector("[data-screen-close]")?.addEventListener("click", () => dialog.close());
		dialog.querySelector("#screen-user-list")?.addEventListener("click", (event) => {
			const button = event.target.closest?.("[data-screen-user]");
			if (!button) return;
			const key = String(button.dataset.screenUser || "").toLowerCase();
			const user = users.find((entry) => String(entry.username).toLowerCase() === key);
			if (!user) return;
			if (watching && String(watching.target).toLowerCase() === key) {
				stopWatching({ notifyServer: true });
				return;
			}
			void startWatching(user.username);
		});
	}

	function buildWatchLayer() {
		if (watchLayer) return;
		watchLayer = document.createElement("div");
		watchLayer.id = "screen-watch-layer";
		watchLayer.className = "screen-watch-layer";
		watchLayer.hidden = true;
		watchLayer.innerHTML = `
			<header class="screen-watch-head">
				<div><strong id="screen-watch-title">Vista en directo</strong><span id="screen-watch-meta"></span></div>
				<button type="button" class="screen-watch-close" id="screen-watch-close" aria-label="Cerrar">×</button>
			</header>
			<div class="screen-watch-stage" id="screen-watch-stage">
				<div class="screen-watch-canvas" id="screen-watch-canvas">
					<iframe class="screen-watch-frame" data-screen-buffer="0" title="Vista en directo" sandbox="allow-same-origin"></iframe>
					<iframe class="screen-watch-frame is-back" data-screen-buffer="1" title="Vista en directo" sandbox="allow-same-origin"></iframe>
				</div>
				<div class="screen-watch-state" id="screen-watch-state">Conectando…</div>
			</div>`;
		document.body.appendChild(watchLayer);
		watchLayer.querySelector("#screen-watch-close")?.addEventListener("click", () => {
			stopWatching({ notifyServer: true });
		});
	}

	function renderUsers() {
		const list = $("#screen-user-list");
		if (!list) return;
		list.replaceChildren();
		if (!users.length) {
			const empty = document.createElement("p");
			empty.className = "screen-empty";
			empty.textContent = "No hay usuarios de rango inferior conectados ahora mismo.";
			list.appendChild(empty);
			return;
		}
		for (const user of users) {
			const key = String(user.username).toLowerCase();
			const viewing = watching && String(watching.target).toLowerCase() === key;
			const row = document.createElement("div");
			row.className = "screen-live-row";
			const info = document.createElement("div");
			info.className = "screen-live-info";
			const name = document.createElement("strong");
			name.textContent = user.username;
			const meta = document.createElement("span");
			meta.textContent = viewing ? "Viendo en directo" : "En línea";
			info.append(name, meta);
			const button = document.createElement("button");
			button.type = "button";
			button.className = "btn screen-watch-btn";
			button.dataset.screenUser = user.username;
			button.textContent = viewing ? "Dejar de ver" : "Mirar";
			row.append(info, button);
			list.appendChild(row);
		}
	}

	async function refreshUsers() {
		if (!canModerate || usersBusy) return;
		usersBusy = true;
		try {
			const response = await fetchWithTimeout(
				"/api/screen/users",
				{
					cache: "no-store",
					headers: { Accept: "application/json" },
				},
				8000,
			);
			if (!response.ok) return;
			const data = await response.json();
			users = Array.isArray(data.users) ? data.users : [];
			if (dialog?.open) renderUsers();
		} catch {}
		finally {
			usersBusy = false;
		}
	}

	function layoutViewerFrame(state, width, height) {
		const stage = $("#screen-watch-stage");
		const canvas = $("#screen-watch-canvas");
		if (!stage || !canvas) return;
		const w = Math.max(320, Math.round(Number(width) || 1280));
		const h = Math.max(240, Math.round(Number(height) || 720));
		state.viewportWidth = w;
		state.viewportHeight = h;
		canvas.style.width = `${w}px`;
		canvas.style.height = `${h}px`;
		const rect = stage.getBoundingClientRect();
		const scale = Math.max(
			0.1,
			Math.min(2, Math.min((rect.width - 2) / w, (rect.height - 2) / h)),
		);
		state.scale = scale || 1;
		canvas.style.transform = `translate(-50%, -50%) scale(${state.scale})`;
	}

	function sendControl(state, event) {
		if (watching !== state) return;
		state.controlQueue = state.controlQueue
			.then(() =>
				postJson("/api/screen/control", { watchId: state.watchId, event }),
			)
			.catch((error) => {
				if (error?.status === 404 && watching === state) {
					stopWatching({ notifyServer: false, message: "La vista en directo terminó." });
				}
			});
	}

	function attachViewerControls(state, frame) {
		try {
			const win = frame.contentWindow;
			const doc = frame.contentDocument;
			if (!win || !doc) return;
			const send = (event) => sendControl(state, { ...event, mode: state.mode });
			let lastMove = 0;
			let scrollTimer = 0;
			let dragStart = null;
			let suppressClick = false;
			doc.addEventListener(
				"mousedown",
				(event) => {
					if (event.button !== 0) return;
					dragStart = {
						x: Math.round(event.clientX),
						y: Math.round(event.clientY),
						moved: false,
					};
				},
				true,
			);
			doc.addEventListener(
				"mousemove",
				(event) => {
					if (dragStart && (event.buttons & 1)) {
						if (
							Math.abs(event.clientX - dragStart.x) > 4 ||
							Math.abs(event.clientY - dragStart.y) > 4
						) {
							dragStart.moved = true;
						}
					}
					const now = Date.now();
					if (now - lastMove < 110) return;
					lastMove = now;
					send({ type: "move", x: Math.round(event.clientX), y: Math.round(event.clientY) });
				},
				true,
			);
			doc.addEventListener(
				"mouseup",
				(event) => {
					if (!dragStart || event.button !== 0) return;
					const start = dragStart;
					dragStart = null;
					if (!start.moved) return;
					event.preventDefault();
					event.stopPropagation();
					suppressClick = true;
					setTimeout(() => {
						suppressClick = false;
					}, 220);
					send({
						type: "drag",
						fromX: start.x,
						fromY: start.y,
						toX: Math.round(event.clientX),
						toY: Math.round(event.clientY),
					});
				},
				true,
			);
			doc.addEventListener(
				"click",
				(event) => {
					if (String(event.target?.tagName || "").toUpperCase() === "SELECT") return;
					event.preventDefault();
					event.stopPropagation();
					if (suppressClick) {
						suppressClick = false;
						return;
					}
					send({
						type: "click",
						x: Math.round(event.clientX),
						y: Math.round(event.clientY),
						button: Number(event.button) || 0,
						detail: Number(event.detail) || 1,
					});
				},
				true,
			);
			doc.addEventListener(
				"contextmenu",
				(event) => {
					event.preventDefault();
					event.stopPropagation();
					send({
						type: "click",
						x: Math.round(event.clientX),
						y: Math.round(event.clientY),
						button: 2,
					});
				},
				true,
			);
			doc.addEventListener(
				"wheel",
				(event) => {
					let node = event.target;
					let scrollable = null;
					while (
						node &&
						node !== doc.body &&
						node !== doc.documentElement &&
						node !== doc
					) {
						try {
							const style = win.getComputedStyle(node);
							const overflow = `${style.overflowX} ${style.overflowY}`;
							if (
								/(auto|scroll)/.test(overflow) &&
								(node.scrollHeight > node.clientHeight + 1 ||
									node.scrollWidth > node.clientWidth + 1)
							) {
								scrollable = node;
								break;
							}
						} catch {}
						node = node.parentElement;
					}
					if (!scrollable) return;
					send({
						type: "wheel",
						x: Math.round(event.clientX),
						y: Math.round(event.clientY),
						deltaX: Math.round(event.deltaX),
						deltaY: Math.round(event.deltaY),
					});
				},
				{ capture: true, passive: true },
			);
			win.addEventListener(
				"scroll",
				() => {
					clearTimeout(scrollTimer);
					scrollTimer = setTimeout(() => {
						send({
							type: "scroll",
							x: Math.round(win.scrollX || 0),
							y: Math.round(win.scrollY || 0),
						});
					}, 120);
				},
				{ passive: true },
			);
			const sendInput = (event) => {
				const element = event.target;
				let value = "";
				let editable = false;
				const tag = String(element?.tagName || "").toUpperCase();
				if (tag === "INPUT" || tag === "TEXTAREA") {
					const inputType = String(element.type || "").toLowerCase();
					if (
						tag === "TEXTAREA" ||
						!["checkbox", "radio", "button", "submit", "file", "image", "range", "color"].includes(
							inputType,
						)
					) {
						editable = true;
						value = element.value;
					}
				} else if (element?.isContentEditable) {
					editable = true;
					value = element.textContent || "";
				}
				if (!editable) return;
				const rect = element.getBoundingClientRect();
				state.typingUntil = Date.now() + 1200;
				send({
					type: "input",
					x: Math.round(rect.left + rect.width / 2),
					y: Math.round(rect.top + rect.height / 2),
					value: String(value).slice(0, 8_000),
				});
			};
			doc.addEventListener("input", sendInput, true);
			doc.addEventListener(
				"change",
				(event) => {
					const element = event.target;
					if (element?.tagName === "SELECT") {
						const rect = element.getBoundingClientRect();
						send({
							type: "input",
							x: Math.round(rect.left + rect.width / 2),
							y: Math.round(rect.top + rect.height / 2),
							value: element.value,
						});
					} else if (element?.tagName === "INPUT") {
						sendInput(event);
					}
				},
				true,
			);
			doc.addEventListener(
				"keydown",
				(event) => {
					const element = doc.activeElement;
					const tag = String(element?.tagName || "").toUpperCase();
					const inputType = String(element?.type || "").toLowerCase();
					const editable =
						!!element &&
						((tag === "INPUT" &&
							!["checkbox", "radio", "button", "submit", "file", "range", "color"].includes(
								inputType,
							)) ||
							tag === "TEXTAREA" ||
							element.isContentEditable);
					const special =
						event.key === "Escape" ||
						event.key === "Tab" ||
						(event.key === "Enter" && tag !== "TEXTAREA");
					if (!editable || special || event.ctrlKey || event.metaKey) {
						if (!editable || special) event.preventDefault();
						event.stopPropagation();
						send({
							type: "key",
							key: event.key,
							code: event.code,
							ctrlKey: event.ctrlKey,
							shiftKey: event.shiftKey,
							altKey: event.altKey,
							metaKey: event.metaKey,
						});
					}
				},
				true,
			);
			doc.addEventListener(
				"submit",
				(event) => {
					event.preventDefault();
					event.stopPropagation();
				},
				true,
			);
		} catch {}
	}

	function resetWatchFrames(state) {
		if (!watchLayer) return;
		const frames = [...watchLayer.querySelectorAll(".screen-watch-frame")];
		frames.forEach((frame, index) => {
			frame.onload = null;
			frame.srcdoc = "";
			frame.classList.toggle("is-back", index !== 0);
		});
		state.frontFrame = frames[0] || null;
		state.loadedHtml = "";
	}

	function showWatchLayer(target, stateText, viewState = null) {
		buildWatchLayer();
		if (!watchLayer) return;
		const title = $("#screen-watch-title");
		const meta = $("#screen-watch-meta");
		const stateEl = $("#screen-watch-state");
		if (title) title.textContent = `Viendo a ${target}`;
		if (meta) meta.textContent = "Conectando…";
		if (stateEl) {
			stateEl.textContent = stateText || "Conectando…";
			stateEl.hidden = false;
		}
		if (viewState) resetWatchFrames(viewState);
		watchLayer.hidden = false;
		document.body.classList.add("screen-watch-open");
	}

	function stopWatching({ notifyServer = true, message = "" } = {}) {
		const state = watching;
		if (!state) return;
		watching = null;
		clearInterval(state.timer);
		if (notifyServer) {
			postJson(
				"/api/screen/watch",
				{ action: "stop", watchId: state.watchId },
				{ keepalive: true },
			).catch(() => {});
		}
		if (watchLayer) {
			for (const frame of watchLayer.querySelectorAll(".screen-watch-frame")) {
				frame.onload = null;
				frame.srcdoc = "";
				frame.classList.add("is-back");
			}
			watchLayer.hidden = true;
		}
		state.frontFrame = null;
		document.body.classList.remove("screen-watch-open");
		renderUsers();
		if (message) notify(message, "info", 3200);
	}

	function applySnapshot(state, data) {
		if (watching !== state) return false;
		if (Date.now() < (state.typingUntil || 0)) return false;
		const title = $("#screen-watch-title");
		const meta = $("#screen-watch-meta");
		const stateEl = $("#screen-watch-state");
		if (title) title.textContent = `Viendo a ${state.target}`;
		if (meta) {
			meta.textContent = `${modeLabel(data.mode)}${data.label ? ` · ${data.label}` : ""} · Control activo`;
		}
		state.mode = data.mode === "web" ? "web" : "page";
		layoutViewerFrame(state, data.width, data.height);
		if (watchLayer && data.html) {
			const frames = [...watchLayer.querySelectorAll(".screen-watch-frame")];
			if (!frames.length) return true;
			if (!state.frontFrame || !frames.includes(state.frontFrame)) state.frontFrame = frames[0];
			const oldFrame = state.frontFrame;
			const nextFrame = frames.find((frame) => frame !== oldFrame) || oldFrame;
			if (nextFrame === oldFrame) {
				oldFrame.onload = null;
				oldFrame.srcdoc = "";
			}
			const scrollX = Number(data.scrollX) || 0;
			const scrollY = Number(data.scrollY) || 0;
			if (state.frontFrame && state.loadedHtml === data.html) {
				try {
					state.frontFrame.contentWindow?.scrollTo(scrollX, scrollY);
				} catch {}
				if (stateEl) stateEl.hidden = true;
				return true;
			}
			nextFrame.onload = null;
			nextFrame.classList.add("is-back");
			nextFrame.onload = () => {
				if (watching !== state) return;
				state.loadedHtml = data.html;
				try {
					nextFrame.contentWindow?.scrollTo(scrollX, scrollY);
				} catch {}
				attachViewerControls(state, nextFrame);
				if (oldFrame !== nextFrame) {
					oldFrame.onload = null;
					oldFrame.classList.add("is-back");
					oldFrame.srcdoc = "";
				}
				nextFrame.classList.remove("is-back");
				state.frontFrame = nextFrame;
				if (stateEl) stateEl.hidden = true;
			};
			nextFrame.srcdoc = data.html;
		}
		return true;
	}

	function markWatchReconnecting(state, message = "Reconectando…") {
		if (watching !== state) return;
		if (!state.reconnecting) {
			state.reconnecting = true;
			state.reconnectStarted = Date.now();
			state.lastReconnectTry = 0;
		}
		const meta = $("#screen-watch-meta");
		if (meta) meta.textContent = message;
		if (!state.loadedHtml) {
			const stateEl = $("#screen-watch-state");
			if (stateEl) {
				stateEl.textContent = "Reconectando…";
				stateEl.hidden = false;
			}
		}
	}

	async function reconnectWatch(state) {
		if (watching !== state || state.busy) return;
		const now = Date.now();
		if (!state.reconnectStarted) state.reconnectStarted = now;
		if (now - state.reconnectStarted > 45_000) {
			stopWatching({
				notifyServer: false,
				message: state.lastReconnectMessage || "El usuario se desconectó.",
			});
			return;
		}
		if (now - (state.lastReconnectTry || 0) < 1000) return;
		state.busy = true;
		state.lastReconnectTry = now;
		try {
			const data = await postJson("/api/screen/watch", {
				action: "start",
				to: state.target,
			});
			if (watching !== state) return;
			state.watchId = data.watchId;
			state.reconnecting = false;
			state.reconnectStarted = 0;
			state.lastReconnectTry = 0;
			state.lastReconnectMessage = "";
			state.lastUpdated = 0;
			state.loadedHtml = "";
			const meta = $("#screen-watch-meta");
			if (meta) meta.textContent = "Reconectado · esperando imagen…";
		} catch (error) {
			state.lastReconnectMessage =
				error?.status === 409
					? error.message || "El usuario ya no está conectado."
					: "Reconectando…";
		} finally {
			state.busy = false;
		}
	}

	async function pollWatch(state) {
		if (watching !== state || state.busy) return;
		if (state.reconnecting) {
			await reconnectWatch(state);
			return;
		}
		state.busy = true;
		try {
			const query = new URLSearchParams({
				watchId: state.watchId,
				since: String(state.lastUpdated || 0),
			});
			const response = await fetchWithTimeout(
				`/api/screen/frame?${query}`,
				{
					cache: "no-store",
					headers: { Accept: "application/json" },
				},
				8000,
			);
			if (watching !== state) return;
			if (response.status === 404) {
				markWatchReconnecting(state);
				return;
			}
			if (!response.ok) return;
			const data = await response.json();
			if (watching !== state) return;
			if (data.active === false) {
				markWatchReconnecting(state);
				return;
			}
			if (state.reconnecting) {
				state.reconnecting = false;
				state.reconnectStarted = 0;
				state.lastReconnectTry = 0;
				state.loadedHtml = "";
			}
			if (data.waiting || data.unchanged) return;
			const applied = applySnapshot(state, data);
			if (applied && data.updatedAt) state.lastUpdated = data.updatedAt;
		} catch {}
		finally {
			state.busy = false;
		}
	}

	async function startWatching(username) {
		if (!canModerate) return;
		if (watching) stopWatching({ notifyServer: true });
		try {
			const data = await postJson("/api/screen/watch", { action: "start", to: username });
			const state = {
				watchId: data.watchId,
				target: data.to || username,
				lastUpdated: 0,
				busy: false,
				timer: 0,
				mode: "page",
				scale: 1,
				viewportWidth: 1280,
				viewportHeight: 720,
				frontFrame: null,
				loadedHtml: "",
				reconnecting: false,
				reconnectStarted: 0,
				lastReconnectTry: 0,
				lastReconnectMessage: "",
				typingUntil: 0,
				controlQueue: Promise.resolve(),
			};
			watching = state;
			showWatchLayer(state.target, "Conectando…", state);
			renderUsers();
			state.timer = setInterval(() => void pollWatch(state), 400);
			void pollWatch(state);
		} catch (error) {
			notify(error.message || "No se pudo iniciar la vista en directo.", "error", 4200);
			void refreshUsers();
		}
	}

	function openDialog() {
		if (!canModerate) return;
		buildDialog();
		renderUsers();
		if (typeof dialog.showModal === "function") {
			if (!dialog.open) dialog.showModal();
		} else {
			dialog.setAttribute("open", "");
		}
		void refreshUsers();
	}

	async function init() {
		try {
			const response = await fetchWithTimeout(
				"/api/me",
				{
					cache: "no-store",
					headers: { Accept: "application/json" },
				},
				8000,
			);
			if (!response.ok) return;
			me = await response.json();
		} catch {
			return;
		}
		if (!me?.username) return;
		const roles = Array.isArray(me.roles) && me.roles.length ? me.roles : [me.role];
		canModerate = roles.some((role) => ["creator", "admin", "moderator"].includes(String(role)));
		updateCreatorButtons();
		void pollPresence();
		presenceTimer = setInterval(() => void pollPresence(), 5000);
		if (canModerate) {
			buildDialog();
			buildWatchLayer();
			void refreshUsers();
			usersTimer = setInterval(() => {
				if (!document.hidden) void refreshUsers();
			}, 4000);
		}
		const kick = () => {
			if (!watchStream) return;
			watchStream.markDirty?.();
			void watchStream.send();
		};
		window.addEventListener("inici:presence-update", () => {
			if (canModerate) void refreshUsers();
		});
		window.addEventListener("focus", () => {
			kick();
			void pollPresence();
		});
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) return;
			kick();
			void pollPresence();
			if (canModerate) void refreshUsers();
		});
		window.addEventListener("resize", () => {
			if (watching) layoutViewerFrame(watching, watching.viewportWidth, watching.viewportHeight);
		});
		window.addEventListener("pageshow", () => {
			void pollPresence();
			if (canModerate) void refreshUsers();
		});
		window.addEventListener("pagehide", () => {
			clearInterval(usersTimer);
			clearInterval(presenceTimer);
			leavePresence();
			if (watching) stopWatching({ notifyServer: true });
			if (watchStream) stopWatchStream();
		});
	}

	document.addEventListener("click", (event) => {
		const opener = event.target.closest?.("[data-screen-open]");
		if (!opener) return;
		event.preventDefault();
		openDialog();
	});

	window.addEventListener("inici:screen-watch", (event) => {
		const detail = event.detail || {};
		if (!detail.watchId) return;
		startWatchStream(detail.watchId, detail.from);
	});

	window.addEventListener("inici:screen-watch-stop", (event) => {
		const detail = event.detail || {};
		if (watchStream?.watchId === detail.watchId) stopWatchStream();
	});

	window.addEventListener("inici:screen-control", (event) => {
		const detail = event.detail || {};
		if (!watchStream || detail.watchId !== watchStream.watchId) return;
		if (document.visibilityState !== "visible") return;
		applyRemoteControl(detail.event);
		const state = watchStream;
		if (!state) return;
		state.markDirty?.();
		const kick = () => {
			if (watchStream === state) void state.send();
		};
		if (detail.event?.type === "move") {
			clearTimeout(state.moveSnapshotTimer);
			state.moveSnapshotTimer = setTimeout(kick, 350);
		} else {
			setTimeout(kick, 120);
			setTimeout(kick, 450);
		}
	});

	window.addEventListener("inici:screen-watch-ended", (event) => {
		if (!canModerate) return;
		const detail = event.detail || {};
		if (watching?.watchId === detail.watchId) {
			markWatchReconnecting(watching, "Reconectando…");
		}
	});

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", () => void init(), { once: true });
	} else {
		void init();
	}
})();
