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

	const isIOS =
		/iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
	const standalone =
		navigator.standalone === true ||
		window.matchMedia("(display-mode: standalone)").matches;

	function setStatus(text) {
		if (status) status.textContent = text;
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
		return navigator.serviceWorker.register("/sw.js", { scope: "/" });
	}

	async function migrateOldPushWorker() {
		try {
			const old = await navigator.serviceWorker.getRegistration("/");
			if (!old) return;
			const subscription = await old.pushManager.getSubscription();
			if (subscription) await subscription.unsubscribe().catch(() => {});
			await old.unregister().catch(() => {});
		} catch {}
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
		if (subscription && serverCount > 0) {
			setStatus("Notificaciones activadas en este dispositivo.");
			if (enableButton) enableButton.hidden = true;
			if (disableButton) disableButton.hidden = false;
		} else if (subscription) {
			setStatus(
				"Este navegador ya tiene una suscripción, pero no está vinculada a tu cuenta. Pulsa Activar.",
			);
			if (enableButton) enableButton.hidden = false;
			if (disableButton) disableButton.hidden = false;
		} else {
			let oldSubscription = null;
			try {
				const old = await navigator.serviceWorker.getRegistration("/push/");
				oldSubscription = old ? await old.pushManager.getSubscription() : null;
			} catch {}
			setStatus(
				oldSubscription
					? "Notificaciones antiguas detectadas. Pulsa Activar para actualizarlas."
					: Notification.permission === "granted"
						? "Permiso concedido, pero este dispositivo no está suscrito."
						: "Notificaciones desactivadas en este dispositivo.",
			);
			if (enableButton) enableButton.hidden = false;
			if (disableButton) disableButton.hidden = !oldSubscription;
		}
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
			const response = await fetch("/api/push/subscribe", {
				method: "POST",
				credentials: "same-origin",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ subscription: subscription.toJSON() }),
			});
			if (!response.ok) throw new Error("subscribe");
			panel.dataset.subscriptions = "1";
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
