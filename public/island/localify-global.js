(() => {
	if (location.pathname.startsWith("/localify")) return;
	if (window.__localifyRemoteLoaded) return;
	window.__localifyRemoteLoaded = true;
	if (!("BroadcastChannel" in window)) return;

	if (window.top !== window.self) {
		document.addEventListener("click", (event) => {
			const link = event.target.closest('a[href="/localify/"], a[href="/localify"]');
			if (!link) return;
			event.preventDefault();
			window.parent.postMessage({ type: "lfic:open-localify" }, location.origin);
		});
	}

	const channel = new BroadcastChannel("localify-player");
	const clock = (value) => {
		const total = Math.max(0, Math.floor(Number(value) || 0));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	};
	const send = (action, value) => channel.postMessage({ type: "lfic:cmd", action, value });

	let state = null;
	let islandShown = false;
	let hiding = 0;
	let asking = 0;

	const hide = () => {
		if (!islandShown) return;
		islandShown = false;
		try {
			window.ProxyIsland?.dynaura?.dismiss?.("localify-remote");
		} catch {}
	};

	const paint = () => {
		if (!state?.active) return hide();
		const app = window.ProxyIsland;
		if (!app?.dynaura?.live) {
			if (!asking) {
				asking = setTimeout(() => {
					asking = 0;
					paint();
				}, 250);
			}
			return;
		}
		const title = state.artist ? `${state.artist} - ${state.title}` : state.title || "Localify";
		const description = state.lyric || state.artist || state.title || "Reproduciendo";
		const button = {
			title: state.playing ? "Pausar" : "Reproducir",
			onClick: () => send("toggle"),
		};
		const secondaryButton = { title: "Siguiente", onClick: () => send("next") };
		if (!islandShown) {
			islandShown = true;
			app.dynaura.live({
				id: "localify-remote",
				type: "live",
				duration: null,
				title,
				description,
				trailing: clock(state.currentTime),
				button,
				secondaryButton,
			});
			return;
		}
		app.dynaura.update("localify-remote", {
			title,
			description,
			trailing: clock(state.currentTime),
			button,
			secondaryButton,
		});
	};

	channel.addEventListener("message", (event) => {
		const data = event.data;
		if (!data || data.type !== "lfic:state") return;
		state = data;
		clearTimeout(hiding);
		hiding = setTimeout(() => {
			state = null;
			hide();
		}, 9000);
		paint();
	});

	window.addEventListener("pagehide", hide);
})();
