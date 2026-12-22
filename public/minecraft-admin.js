(() => {
	const userSelect = document.getElementById("mc-user");
	const limitInput = document.getElementById("mc-limit");
	const refreshButton = document.getElementById("mc-refresh");
	const statusEl = document.getElementById("mc-status");
	const blocksEl = document.getElementById("mc-blocks");
	const chatEl = document.getElementById("mc-chat");
	const commandsEl = document.getElementById("mc-commands");
	const sessionsEl = document.getElementById("mc-sessions");
	const containersEl = document.getElementById("mc-containers");

	function table(rows, columns) {
		if (!Array.isArray(rows) || !rows.length) return "<p class=\"muted\">Sin datos.</p>";
		const head = columns.map((col) => `<th>${col}</th>`).join("");
		const body = rows.map((row) => `<tr>${columns.map((col) => `<td>${String(row[col] ?? "—")}</td>`).join("")}</tr>`).join("");
		return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
	}

	async function load() {
		const user = userSelect.value || "";
		const limit = encodeURIComponent(limitInput.value || "50");
		const response = await fetch(`/api/admin/minecraft/data?user=${encodeURIComponent(user)}&limit=${limit}`, { cache: "no-store" });
		const data = await response.json();
		statusEl.textContent = `${data.status?.tps || "—"} · ${data.status?.players || "—"}`;
		const users = Array.isArray(data.users) ? data.users : [];
		if (!userSelect.options.length) {
			const option = document.createElement("option");
			option.value = "";
			option.textContent = "Todos (selecciona jugador)";
			userSelect.appendChild(option);
			for (const entry of users) {
				const opt = document.createElement("option");
				opt.value = entry.user || "";
				opt.textContent = entry.user || "";
				userSelect.appendChild(opt);
			}
		}
		blocksEl.innerHTML = table(data.blocks, ["time", "user", "material", "action"]);
		chatEl.innerHTML = table(data.chat, ["time", "user", "message"]);
		commandsEl.innerHTML = table(data.commands, ["time", "user", "message"]);
		sessionsEl.innerHTML = table(data.sessions, ["time", "user", "action"]);
		containersEl.innerHTML = table(data.containers, ["time", "user", "material", "amount", "action"]);
	}

	refreshButton.addEventListener("click", load);
	userSelect.addEventListener("change", load);
	limitInput.addEventListener("change", load);
	load();
	setInterval(load, 15000);
})();