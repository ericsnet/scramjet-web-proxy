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
