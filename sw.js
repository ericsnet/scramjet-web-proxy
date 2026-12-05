importScripts("/controller/controller.sw.js");

addEventListener("fetch", (event) => {
	if ($scramjetController.shouldRoute(event)) {
		event.respondWith($scramjetController.route(event));
	}
});

/* Notificaciones push del chat. */
self.addEventListener("push", (event) => {
	let data = {};
	try {
		data = event.data ? event.data.json() : {};
	} catch {
		data = { body: event.data ? event.data.text() : "" };
	}
	event.waitUntil(
		self.registration.showNotification(data.title || "Inici - Classroom", {
			body: data.body || "",
			icon: data.icon || "/icon.png",
			badge: "/icon.png",
			tag: data.tag || "chat",
			renotify: true,
			data: { url: data.url || "/chat" },
		}),
	);
});

function urlBase64ToUint8Array(value) {
	const padding = "=".repeat((4 - (value.length % 4)) % 4);
	const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
	const raw = atob(base64);
	const bytes = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
	return bytes;
}

self.addEventListener("pushsubscriptionchange", (event) => {
	event.waitUntil(
		(async () => {
			try {
				let subscription = event.newSubscription;
				if (!subscription) {
					const response = await fetch("/api/push/config", {
						cache: "no-store",
						credentials: "same-origin",
					});
					if (!response.ok) return;
					const config = await response.json();
					if (!config.publicKey) return;
					subscription = await self.registration.pushManager.subscribe({
						userVisibleOnly: true,
						applicationServerKey: urlBase64ToUint8Array(config.publicKey),
					});
				}
				await fetch("/api/push/subscribe", {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ subscription: subscription.toJSON() }),
				});
			} catch {}
		})(),
	);
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const target = new URL(
		event.notification.data?.url || "/chat",
		self.location.origin,
	).href;
	event.waitUntil(
		(async () => {
			const windows = await self.clients.matchAll({
				type: "window",
				includeUncontrolled: true,
			});
			const sameOrigin = windows.filter(
				(client) => new URL(client.url).origin === self.location.origin,
			);
			const chat = sameOrigin.find((client) =>
				new URL(client.url).pathname.startsWith("/chat"),
			);
			const client = chat || sameOrigin[0];
			if (client) {
				await client.focus();
				try {
					await client.navigate(target);
				} catch {}
				return;
			}
			await self.clients.openWindow(target);
		})(),
	);
});
