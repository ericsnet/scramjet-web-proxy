(function () {
	"use strict";
	const card = document.getElementById("home-concurso");
	const status = document.getElementById("home-concurso-status");
	if (!card) return;
	const labels = {
		setup: "Preparación",
		open: "Inscripciones abiertas",
		closed: "Inscripciones cerradas",
		live: "EN DIRECTO",
		finished: "Finalizado",
	};
	fetch("/api/concurso", {
		credentials: "same-origin",
		cache: "no-store",
	})
		.then((response) => (response.ok ? response.json() : null))
		.then((data) => {
			if (!data) {
				card.hidden = true;
				return;
			}
			card.hidden = false;
			if (status) {
				const label = labels[data.status] || data.statusLabel || "";
				status.textContent =
					data.status === "live"
						? `EN DIRECTO · ${data.currentMatch ? "combate en curso" : "torneo abierto"}`
						: `${label} · ${data.participantCount || 0} apuntados`;
			}
		})
		.catch(() => {
			card.hidden = true;
		});
})();
