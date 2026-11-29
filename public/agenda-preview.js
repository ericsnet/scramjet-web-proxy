(() => {
	const wrap = document.getElementById("agenda-wrap");
	const box = document.getElementById("agenda-preview");
	if (!wrap || !box) return;

	const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
	const STATUS = { clase: "De la clase", confirmada: "Confirmada", oficial: "Oficial" };

	fetch("/api/agenda?preview=1", { cache: "no-store" })
		.then((response) => (response.ok ? response.json() : null))
		.then((data) => {
			const entries = Array.isArray(data?.entries) ? data.entries : [];
			if (!entries.length) return;
			box.replaceChildren();
			for (const entry of entries) {
				const parts = String(entry.dueDate || "").split("-");
				const item = document.createElement("a");
				item.className = "agenda-preview-item";
				item.href = "/agenda";

				const date = document.createElement("span");
				date.className = "agenda-preview-date";
				date.textContent = `${Number(parts[2]) || "?"} ${MONTHS[Number(parts[1]) - 1] || ""}`;

				const body = document.createElement("span");
				body.className = "agenda-preview-body";
				const subject = document.createElement("small");
				subject.textContent = entry.subject || "";
				const title = document.createElement("strong");
				title.textContent = entry.title || "";
				body.append(subject, title);

				const badge = document.createElement("span");
				badge.className = `badge agenda-status status-${entry.status}`;
				badge.textContent = STATUS[entry.status] || "";

				item.append(date, body, badge);
				box.append(item);
			}
			wrap.hidden = false;
		})
		.catch(() => {});
})();
