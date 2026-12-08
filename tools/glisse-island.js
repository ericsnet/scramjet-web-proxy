import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Glass } from "glisse";
import "glisse/styles.css";

let cssPromise = null;

function ensureCss() {
	if (document.getElementById("inici-glisse-css")) return Promise.resolve(true);
	if (cssPromise) return cssPromise;
	cssPromise = new Promise((resolve) => {
		const link = document.createElement("link");
		link.id = "inici-glisse-css";
		link.rel = "stylesheet";
		link.href = "/island/glisse-glass.css?v=20261208c";
		link.onload = () => resolve(true);
		link.onerror = () => resolve(false);
		document.head.appendChild(link);
	});
	return cssPromise;
}

export async function attach(island) {
	if (!island || island.__iniciGlisseGlass) return;
	island.__iniciGlisseGlass = true;
	const cssReady = await ensureCss();
	if (!cssReady || !island.isConnected) {
		island.__iniciGlisseGlass = false;
		return;
	}
	const liquid = document.createElement("div");
	liquid.className = "inici-glisse-backdrop";
	liquid.setAttribute("data-glisse-backdrop", "");
	liquid.setAttribute("aria-hidden", "true");
	island.prepend(liquid);
	const host = document.createElement("div");
	host.className = "inici-glisse-glass-host";
	host.setAttribute("aria-hidden", "true");
	island.prepend(host);
	const root = createRoot(host);
	root.render(
		createElement(Glass, {
			variant: "clear",
			className: "inici-glisse-glass",
		}),
	);
	island.classList.add("inici-glass-ready");
}

export async function attachTopbar(topbar) {
	if (!topbar || topbar.__iniciGlisseTopbar) return;
	topbar.__iniciGlisseTopbar = true;
	const cssReady = await ensureCss();
	if (!cssReady || !topbar.isConnected) {
		topbar.__iniciGlisseTopbar = false;
		return;
	}
	const liquid = document.createElement("div");
	liquid.className = "inici-glisse-topbar-liquid";
	liquid.setAttribute("data-glisse-backdrop", "");
	liquid.setAttribute("aria-hidden", "true");
	const host = document.createElement("div");
	host.className = "inici-glisse-topbar-host";
	host.setAttribute("aria-hidden", "true");
	topbar.prepend(liquid, host);
	const root = createRoot(host);
	root.render(
		createElement(Glass, {
			variant: "regular",
			className: "inici-glisse-topbar-glass",
		}),
	);
	topbar.classList.add("inici-glass-topbar-ready");
}
