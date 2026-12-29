(function () {
	var SIZE = 4;
	var VECTORS = {
		0: { x: 0, y: -1 },
		1: { x: 1, y: 0 },
		2: { x: 0, y: 1 },
		3: { x: -1, y: 0 }
	};

	function matrix(game) {
		var m = [];
		for (var y = 0; y < SIZE; y++) {
			var row = [];
			for (var x = 0; x < SIZE; x++) {
				var tile = game.grid.cells[x][y];
				row.push(tile ? tile.value : 0);
			}
			m.push(row);
		}
		return m;
	}

	function lineCoords(dir) {
		var coords = [];
		var i, j;
		if (dir === 0 || dir === 2) {
			for (i = 0; i < SIZE; i++) {
				var col = [];
				for (j = 0; j < SIZE; j++) col.push(dir === 0 ? { x: i, y: j } : { x: i, y: SIZE - 1 - j });
				coords.push(col);
			}
		} else {
			for (i = 0; i < SIZE; i++) {
				var row = [];
				for (j = 0; j < SIZE; j++) row.push(dir === 3 ? { x: j, y: i } : { x: SIZE - 1 - j, y: i });
				coords.push(row);
			}
		}
		return coords;
	}

	function slide(m, dir) {
		var out = m.map(function (row) { return row.slice(); });
		var moved = false;
		var gained = 0;
		lineCoords(dir).forEach(function (coords) {
			var vals = coords.map(function (c) { return m[c.y][c.x]; }).filter(Boolean);
			var merged = [];
			for (var i = 0; i < vals.length; i++) {
				if (i + 1 < vals.length && vals[i] === vals[i + 1]) {
					merged.push(vals[i] * 2);
					gained += vals[i] * 2;
					i++;
				} else {
					merged.push(vals[i]);
				}
			}
			while (merged.length < SIZE) merged.push(0);
			coords.forEach(function (c, i) {
				out[c.y][c.x] = merged[i];
				if (m[c.y][c.x] !== merged[i]) moved = true;
			});
		});
		return { m: out, moved: moved, gained: gained };
	}

	function emptyCells(m) {
		var cells = [];
		for (var y = 0; y < SIZE; y++) {
			for (var x = 0; x < SIZE; x++) if (!m[y][x]) cells.push({ x: x, y: y });
		}
		return cells;
	}

	function key(m) {
		var s = "";
		for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++) s += (m[y][x] || 0).toString(36) + ",";
		return s;
	}

	function score(m) {
		var empty = 0;
		var sum = 0;
		var smooth = 0;
		var mono = 0;
		var max = 0;
		for (var y = 0; y < SIZE; y++) {
			for (var x = 0; x < SIZE; x++) {
				var v = m[y][x];
				if (!v) { empty++; continue; }
				sum += v;
				if (v > max) max = v;
				if (x + 1 < SIZE) smooth -= Math.abs(v - m[y][x + 1]);
				if (y + 1 < SIZE) smooth -= Math.abs(v - m[y + 1][x]);
			}
		}
		for (var y2 = 0; y2 < SIZE; y2++) {
			var row = m[y2];
			var inc = true, dec = true;
			for (var x2 = 1; x2 < SIZE; x2++) {
				if (row[x2] > row[x2 - 1]) inc = false;
				if (row[x2] < row[x2 - 1]) dec = false;
			}
			if (!inc && !dec) mono -= 1;
		}
		for (var x3 = 0; x3 < SIZE; x3++) {
			var inc2 = true, dec2 = true;
			for (var y3 = 1; y3 < SIZE; y3++) {
				if (m[y3][x3] > m[y3 - 1][x3]) inc2 = false;
				if (m[y3][x3] < m[y3 - 1][x3]) dec2 = false;
			}
			if (!inc2 && !dec2) mono -= 1;
		}
		var corner = 0;
		var corners = [m[0][0], m[0][SIZE - 1], m[SIZE - 1][0], m[SIZE - 1][SIZE - 1]];
		if (corners.indexOf(max) !== -1) corner = max * 0.5;
		return empty * 3.5 + smooth * 0.35 + mono * 35 + corner + Math.log(max + 1) * 12 - sum * 0.0001;
	}

	function chance(m, depth, deadline, cache, stats) {
		if (performance.now() > deadline) return score(m);
		var k = key(m) + "|c" + depth;
		if (cache.has(k)) return cache.get(k);
		var empties = emptyCells(m);
		if (!empties.length) return score(m);
		var total = 0;
		for (var i = 0; i < empties.length; i++) {
			var cell = empties[i];
			m[cell.y][cell.x] = 2;
			total += 0.9 * player(m, depth - 1, deadline, cache, stats);
			m[cell.y][cell.x] = 4;
			total += 0.1 * player(m, depth - 1, deadline, cache, stats);
			m[cell.y][cell.x] = 0;
		}
		var result = total / empties.length;
		cache.set(k, result);
		return result;
	}

	function player(m, depth, deadline, cache, stats) {
		if (performance.now() > deadline) return score(m);
		var k = key(m) + "|p" + depth;
		if (cache.has(k)) return cache.get(k);
		var best = -Infinity;
		for (var dir = 0; dir < 4; dir++) {
			var next = slide(m, dir);
			if (!next.moved) continue;
			stats.nodes++;
			var value = depth <= 0 ? score(next.m) : chance(next.m, depth, deadline, cache, stats);
			if (value > best) best = value;
		}
		if (best === -Infinity) best = score(m);
		cache.set(k, best);
		return best;
	}

	function bestMove(game, timeBudget, depth) {
		var m = matrix(game);
		var deadline = performance.now() + timeBudget;
		var cache = new Map();
		var stats = { nodes: 0 };
		var best = -1;
		var bestValue = -Infinity;
		for (var dir = 0; dir < 4; dir++) {
			var next = slide(m, dir);
			if (!next.moved) continue;
			var value = chance(next.m, depth, deadline, cache, stats) + next.gained * 0.1;
			if (value > bestValue) {
				bestValue = value;
				best = dir;
			}
		}
		return best;
	}


	var HISTORY_KEY = "inici2048BotHistory_v2";
	var MAX_GAMES = 5;
	var MAX_MOVES = 5000;
	function loadHistory() {
		try {
			var parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
			return Array.isArray(parsed) ? parsed : [];
		} catch (_) { return []; }
	}
	function saveHistory(games) {
		try { localStorage.setItem(HISTORY_KEY, JSON.stringify(games.slice(-MAX_GAMES))); } catch (_) {}
	}
	function maxTile(m) {
		var mx = 0;
		for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++) if (m[y][x] > mx) mx = m[y][x];
		return mx;
	}

	function startBot() {
		if (window.__inici2048Bot) return;
		window.__inici2048Bot = true;
		var btn = document.createElement("button");
		btn.id = "inici-2048-bot";
		btn.type = "button";
		btn.textContent = "Bot: OFF";
		btn.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:#1b1b1f;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;";
		var running = false;
		btn.addEventListener("click", function () {
			running = !running;
			btn.textContent = running ? "Bot: ON" : "Bot: OFF";
		});
		document.body.appendChild(btn);
		var SPEEDS = [
			{ label: "1x", delay: 70, budget: 70, depth: 3 },
			{ label: "2x", delay: 35, budget: 35, depth: 3 },
			{ label: "4x", delay: 18, budget: 18, depth: 2 },
			{ label: "Turbo", delay: 5, budget: 5, depth: 2 }
		];
		var speedKey = "inici2048Speed";
		var speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, Number(localStorage.getItem(speedKey)) || 0));
		var speedBtn = document.createElement("button");
		speedBtn.id = "inici-2048-speed";
		speedBtn.type = "button";
		speedBtn.style.cssText = "position:fixed;right:130px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:#1b1b1f;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;";
		function renderSpeed() {
			speedBtn.textContent = "Velocidad: " + SPEEDS[speedIndex].label;
		}
		renderSpeed();
		speedBtn.addEventListener("click", function () {
			speedIndex = (speedIndex + 1) % SPEEDS.length;
			localStorage.setItem(speedKey, String(speedIndex));
			renderSpeed();
		});
		document.body.appendChild(speedBtn);
		var lastKey = "";
		var stuck = 0;
		var history = loadHistory();
		var current = null;
		var lastScore = -1;
		function finalize() {
			if (!current) return;
			current.finalScore = lastScore;
			history.push(current);
			while (history.length > MAX_GAMES) history.shift();
			saveHistory(history);
			current = null;
		}

		function tick() {
			var speed = SPEEDS[speedIndex];
			try {
				var manager = window.gameManager;
				if (running && manager && !manager.over) {
					if (manager.won && !manager.keepPlaying) manager.keepPlaying();
					var m = matrix(manager);
					var k = key(m);
					if (k === lastKey) stuck += 1;
					else { stuck = 0; lastKey = k; }

					if (current && lastScore >= 0 && manager.score < lastScore) finalize();
					if (!current) current = { startedAt: Date.now(), moves: [] };
					var dir = -1;
					if (stuck <= 5) {
						try { dir = bestMove(manager, speed.budget, speed.depth); } catch (_) { dir = -1; }
					}
					if (dir >= 0) {
						try { manager.move(dir); } catch (_) {}
					}
					var afterM = matrix(manager);
					var moved = key(afterM) !== k;
					if (!moved) {
						for (var d = 0; d < 4; d++) {
							if (!slide(m, d).moved) continue;
							try { manager.move(d); } catch (_) {}
							afterM = matrix(manager);
							moved = key(afterM) !== k;
							if (moved) { dir = d; break; }
						}
					}
					if (moved) {
						current.moves.push({
							n: current.moves.length + 1,
							dir: dir,
							before: k,
							after: key(afterM),
							scoreBefore: lastScore >= 0 ? lastScore : 0,
							scoreAfter: manager.score,
							maxTile: maxTile(afterM),
							at: Date.now()
						});
						if (current.moves.length > MAX_MOVES) current.moves.shift();
						lastScore = manager.score;
						saveHistory(history.concat([current]));
					}
					if (stuck > 5) stuck = 0;
					if (manager.over && current) finalize();
				}
			} catch (_) {}
			setTimeout(tick, speed.delay);
		}
		tick();
	}

	function boot() {
		fetch("/api/games/2048/bot", { credentials: "same-origin", cache: "no-store" })
			.then(function (response) { return response.ok ? response.json() : { enabled: false }; })
			.then(function (data) {
				if (!data || data.enabled !== true) return;
				if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startBot);
				else startBot();
			})
			.catch(function () {});
	}
	boot();
})();
