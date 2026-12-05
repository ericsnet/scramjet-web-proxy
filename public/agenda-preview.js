(() => {
	const wrap = document.getElementById("agenda-wrap");
	const box = document.getElementById("agenda-preview");
	if (!wrap || !box) return;

	const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
	const STATUS = { confirmada: "Confirmada", oficial: "Oficial" };
	const TYPES = {
		tarea: "Tarea",
		examen: "Examen",
		trabajo: "Trabajo",
		aviso: "Aviso",
		cita: "Cita",
		recado: "Recado",
		compra: "Compra",
		recordatorio: "Recordatorio",
	};

	function whenLabel(dateKey) {
		const [year, month, day] = String(dateKey || "").split("-").map(Number);
		if (!year || !month || !day) return "";
		const now = new Date();
		const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const due = new Date(year, month - 1, day);
		const diff = Math.round((due - today) / 86_400_000);
		if (diff === 0) return "Hoy";
		if (diff === 1) return "Mañana";
		if (diff > 1 && diff <= 7) return `En ${diff} días`;
		return "";
	}

	fetch("/api/agenda?preview=1", { cache: "no-store" })
		.then((response) => (response.ok ? response.json() : null))
		.then((data) => {
			const entries = Array.isArray(data?.entries) ? data.entries : [];
			box.replaceChildren();
			if (!entries.length) {
				const empty = document.createElement("p");
				empty.className = "agenda-preview-empty";
				const title = document.createElement("strong");
				title.textContent = "Nada pendiente";
				const detail = document.createElement("span");
				detail.textContent = data?.group
					? "No hay tareas ni exámenes en las próximas dos semanas."
					: "No tienes un grupo asignado.";
				empty.append(title, detail);
				box.append(empty);
				wrap.hidden = false;
				return;
			}
			for (const entry of entries) {
				const parts = String(entry.dueDate || "").split("-");
				const item = document.createElement("a");
				item.className = `agenda-preview-item type-${entry.type}${entry.personal ? " is-personal" : ""}`;
				item.href = entry.slug ? `/agenda/e/${encodeURIComponent(entry.slug)}` : "/agenda";
				item.title = `${TYPES[entry.type] || "Tarea"}: ${entry.title}`;

				const date = document.createElement("span");
				date.className = "agenda-preview-date";
				const day = document.createElement("strong");
				day.textContent = String(Number(parts[2]) || "?");
				const month = document.createElement("span");
				month.textContent = MONTHS[Number(parts[1]) - 1] || "";
				date.append(day, month);

				const body = document.createElement("span");
				body.className = "agenda-preview-body";
				const meta = document.createElement("small");
				meta.textContent = entry.personal
					? [TYPES[entry.type] || "Personal", entry.subject !== "Personal" ? entry.subject : ""]
							.filter(Boolean)
							.join(" · ")
					: [TYPES[entry.type] || "Tarea", entry.subject, STATUS[entry.status]]
							.filter(Boolean)
							.join(" · ");
				const title = document.createElement("strong");
				title.textContent = entry.title || "";
				body.append(meta, title);

				const when = document.createElement("span");
				when.className = "agenda-preview-when";
				when.textContent = whenLabel(entry.dueDate);

				const go = document.createElement("span");
				go.className = "agenda-preview-go";
				go.setAttribute("aria-hidden", "true");
				go.textContent = "›";

				item.append(date, body, when, go);
				box.append(item);
			}
			wrap.hidden = false;
		})
		.catch(() => {});
})();
