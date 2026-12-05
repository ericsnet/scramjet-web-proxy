(() => {
	const panel = document.getElementById("push-panel");
	if (!panel) return;

	const enabled = panel.dataset.enabled === "1";
	const publicKey = panel.dataset.publicKey || "";
	const status = document.getElementById("push-status");
	const enableButton = document.getElementById("push-enable");
	const disableButton = document.getElementById("push-disable");
	const testButton = document.getElementById("push-test");
	const iosHint = document.getElementById("push-ios");
	if (!enabled) return;

	const supported =
		"Notification" in window &&
		"serviceWorker" in navigator &&
		"PushManager" in window;
	const OPT_OUT_KEY = "pw-push-opt-out";
	let autoAttempted = false;

	const isIOS =
		/iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
	const standalone =
		navigator.standalone === true ||
		window.matchMedia("(display-mode: standalone)").matches;

	function setStatus(text) {
		if (status) status.textContent = text;
	}

	function optedOut() {
		try {
			return localStorage.getItem(OPT_OUT_KEY) === "1";
		} catch {
			return false;
		}
	}

	function setOptOut(value) {
		try {
			if (value) localStorage.setItem(OPT_OUT_KEY, "1");
			else localStorage.removeItem(OPT_OUT_KEY);
		} catch {}
	}

	function base64Key(value) {
		const padding = "=".repeat((4 - (value.length % 4)) % 4);
		const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
		const raw = atob(base64);
		const bytes = new Uint8Array(raw.length);
		for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
		return bytes;
	}

	function withTimeout(promise, ms) {
		return Promise.race([
			promise,
			new Promise((resolve, reject) => {
				setTimeout(() => reject(new Error("timeout")), ms);
			}),
		]);
	}

	async function registration() {
		await navigator.serviceWorker.register("/sw.js", { scope: "/" });
		return withTimeout(navigator.serviceWorker.ready, 8000);
	}

	async function migrateOldPushWorker() {
		try {
			const old = await navigator.serviceWorker.getRegistration("/push/");
			if (!old) return;
			const subscription = await old.pushManager.getSubscription();
			if (subscription) await subscription.unsubscribe().catch(() => {});
			await old.unregister().catch(() => {});
		} catch {}
	}

	async function postSubscription(subscription) {
		const response = await fetch("/api/push/subscribe", {
			method: "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ subscription: subscription.toJSON() }),
		});
		if (!response.ok) throw new Error("subscribe");
		panel.dataset.subscriptions = String(
			Math.max(1, Number(panel.dataset.subscriptions || 0)),
		);
		panel.dataset.current = "1";
	}

	async function activateSilently() {
		if (
			!supported ||
			(isIOS && !standalone) ||
			Notification.permission !== "granted"
		) {
			return false;
		}
		try {
			return await withTimeout(
				(async () => {
					await migrateOldPushWorker();
					const reg = await registration();
					let subscription = await reg.pushManager.getSubscription();
					if (!subscription) {
						subscription = await reg.pushManager.subscribe({
							userVisibleOnly: true,
							applicationServerKey: base64Key(publicKey),
						});
					}
					await postSubscription(subscription);
					return true;
				})(),
				10000,
			);
		} catch {
			return false;
		}
	}

	async function refresh() {
		if (!supported) {
			setStatus("Este navegador no permite notificaciones.");
			if (enableButton) enableButton.hidden = true;
			if (disableButton) disableButton.hidden = true;
			if (testButton) testButton.hidden = true;
			return;
		}
		if (isIOS && !standalone && iosHint) iosHint.hidden = false;
		if (Notification.permission === "denied") {
			setStatus("Las notificaciones están bloqueadas en este navegador. Actívalas en los ajustes del sitio.");
			if (enableButton) enableButton.hidden = true;
			if (disableButton) disableButton.hidden = true;
			return;
		}
		const reg = await navigator.serviceWorker.getRegistration("/");
		const subscription = reg ? await reg.pushManager.getSubscription() : null;
		const serverCount = Number(panel.dataset.subscriptions || 0);
		const currentLinked = panel.dataset.current === "1";
		if (subscription && serverCount > 0 && currentLinked) {
			setStatus("Notificaciones activadas en este dispositivo.");
			if (enableButton) enableButton.hidden = true;
			if (disableButton) disableButton.hidden = false;
			return;
		}
		if (subscription) {
			if (!autoAttempted && !optedOut()) {
				autoAttempted = true;
				setStatus("Vinculando este dispositivo…");
				try {
					await postSubscription(subscription);
					setStatus("Notificaciones activadas en este dispositivo.");
					if (enableButton) enableButton.hidden = true;
					if (disableButton) disableButton.hidden = false;
					return;
				} catch {}
			}
			setStatus(
				"Este navegador ya tiene una suscripción, pero no está vinculada a tu cuenta. Pulsa Activar.",
			);
			if (enableButton) enableButton.hidden = false;
			if (disableButton) disableButton.hidden = false;
			return;
		}
		let oldSubscription = null;
		try {
			const old = await navigator.serviceWorker.getRegistration("/push/");
			oldSubscription = old ? await old.pushManager.getSubscription() : null;
		} catch {}
		if (oldSubscription) {
			setStatus("Notificaciones antiguas detectadas. Pulsa Activar para actualizarlas.");
			if (enableButton) enableButton.hidden = false;
			if (disableButton) disableButton.hidden = false;
			return;
		}
		const canAutoActivate = Notification.permission === "granted" && !optedOut();
		if (canAutoActivate && !autoAttempted) {
			autoAttempted = true;
			setStatus("Activando este dispositivo…");
			if (enableButton) enableButton.disabled = true;
			const ok = await activateSilently();
			if (enableButton) enableButton.disabled = false;
			if (ok) {
				setStatus("Notificaciones activadas en este dispositivo.");
				if (enableButton) enableButton.hidden = true;
				if (disableButton) disableButton.hidden = false;
				return;
			}
		}
		setStatus(
			canAutoActivate
				? "Permiso concedido. Pulsa «Activar en este dispositivo» para terminar."
				: "Notificaciones desactivadas en este dispositivo.",
		);
		if (enableButton) enableButton.hidden = false;
		if (disableButton) disableButton.hidden = true;
	}

	async function enable() {
		if (!supported) return;
		if (isIOS && !standalone) {
			setStatus("En iPhone o iPad, añade esta web a la pantalla de inicio para poder activarlas.");
			if (iosHint) iosHint.hidden = false;
			return;
		}
		try {
			const permission = await Notification.requestPermission();
			if (permission !== "granted") {
				setStatus("No se ha concedido el permiso de notificaciones.");
				await refresh();
				return;
			}
			await migrateOldPushWorker();
			const reg = await registration();
			let subscription = await reg.pushManager.getSubscription();
			if (!subscription) {
				subscription = await withTimeout(
					reg.pushManager.subscribe({
						userVisibleOnly: true,
						applicationServerKey: base64Key(publicKey),
					}),
					15000,
				);
			}
			await postSubscription(subscription);
			setOptOut(false);
			setStatus("Notificaciones activadas en este dispositivo.");
			await refresh();
		} catch {
			setStatus(
				"No se pudieron activar. Comprueba la conexión y que el navegador permita notificaciones push.",
			);
		}
	}

	async function disable() {
		try {
			const reg = await navigator.serviceWorker.getRegistration("/");
			const subscription = reg ? await reg.pushManager.getSubscription() : null;
			if (subscription) await subscription.unsubscribe();
			await migrateOldPushWorker();
			await fetch("/api/push/unsubscribe-device", {
				method: "POST",
				credentials: "same-origin",
				headers: { "content-type": "application/json" },
				body: "{}",
			});
			setOptOut(true);
			panel.dataset.subscriptions = "0";
			setStatus("Notificaciones desactivadas en este dispositivo.");
		} catch {
			setStatus("No se pudieron desactivar las notificaciones.");
		}
		await refresh();
	}

	async function test() {
		try {
			const response = await fetch("/api/push/test", {
				method: "POST",
				credentials: "same-origin",
				headers: { "content-type": "application/json" },
				body: "{}",
			});
			if (!response.ok) {
				setStatus("No hay ningún dispositivo suscrito para probar.");
				return;
			}
			setStatus("Notificación de prueba enviada.");
		} catch {
			setStatus("No se pudo enviar la prueba.");
		}
	}

	enableButton?.addEventListener("click", enable);
	disableButton?.addEventListener("click", disable);
	testButton?.addEventListener("click", test);
	refresh().catch(() => setStatus("No se pudo comprobar el estado de las notificaciones."));
})();
