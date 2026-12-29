(function () {
	var SIZE = 4;
	var HISTORY_KEY = "inici2048BotHistory_v2";
	var MAX_GAMES = 5;
	var MAX_MOVES = 5000;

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

	function maxTile(m) {
		var max = 0;
		for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++) if (m[y][x] > max) max = m[y][x];
		return max;
	}

	var SNAKE_PATH = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
	var SNAKE_VARIANTS = [
		function (x, y) { return y * 4 + x; },
		function (x, y) { return y * 4 + (3 - x); },
		function (x, y) { return (3 - y) * 4 + x; },
		function (x, y) { return (3 - y) * 4 + (3 - x); }
	];

	function heuristic(m) {
		var empty = 0;
		var smooth = 0;
		var mono = 0;
		var merges = 0;
		var log = [];
		var max = 0;
		var line;
		for (var y = 0; y < SIZE; y++) {
			log[y] = [];
			for (var x = 0; x < SIZE; x++) {
				var v = m[y][x];
				if (!v) { empty++; log[y][x] = 0; continue; }
				if (v > max) max = v;
				log[y][x] = Math.log2(v);
				if (x + 1 < SIZE) {
					var right = m[y][x + 1];
					if (right) smooth -= Math.abs(log[y][x] - Math.log2(right));
					if (right === v) merges++;
				}
				if (y + 1 < SIZE) {
					var down = m[y + 1][x];
					if (down) smooth -= Math.abs(log[y][x] - Math.log2(down));
					if (down === v) merges++;
				}
			}
		}
		for (var y2 = 0; y2 < SIZE; y2++) {
			var inc = 0, dec = 0;
			for (var x2 = 1; x2 < SIZE; x2++) {
				var d = log[y2][x2] - log[y2][x2 - 1];
				if (d > 0) inc += d; else dec -= d;
			}
			mono += Math.min(inc, dec);
		}
		for (var x3 = 0; x3 < SIZE; x3++) {
			var inc2 = 0, dec2 = 0;
			for (var y3 = 1; y3 < SIZE; y3++) {
				var d2 = log[y3][x3] - log[y3 - 1][x3];
				if (d2 > 0) inc2 += d2; else dec2 -= d2;
			}
			mono += Math.min(inc2, dec2);
		}
		var snake = 0;
		for (var s = 0; s < SNAKE_VARIANTS.length; s++) {
			var total = 0;
			for (var i = 0; i < SNAKE_PATH.length; i++) {
				var idx = SNAKE_PATH[i];
				var px = idx % 4;
				var py = (idx - px) / 4;
				var tl = log[Math.floor(SNAKE_VARIANTS[s](px, py) / 4)][SNAKE_VARIANTS[s](px, py) % 4] || 0;
				total += tl * Math.pow(0.92, i);
			}
			if (total > snake) snake = total;
		}
		var corner = 0;
		var mid = Math.log2(max || 1);
		var corners = [log[0][0], log[0][SIZE - 1], log[SIZE - 1][0], log[SIZE - 1][SIZE - 1]];
		if (corners.indexOf(mid) !== -1) corner = mid * 1.8;
		else corner = -mid * 0.6;
		var danger = empty === 0 ? -6 : 0;
		return empty * 3.2 + smooth * 0.45 - mono * 1.1 + snake * 0.9 + corner + merges * 0.55 + danger;
	}

	function chance(m, depth, deadline, cache) {
		if (performance.now() > deadline) return heuristic(m);
		var k = key(m) + "|c" + depth;
		var hit = cache.get(k);
		if (hit !== undefined) return hit;
		var empties = emptyCells(m);
		if (!empties.length) return heuristic(m);
		var total = 0;
		for (var i = 0; i < empties.length; i++) {
			var cell = empties[i];
			m[cell.y][cell.x] = 2;
			total += 0.9 * player(m, depth - 1, deadline, cache);
			m[cell.y][cell.x] = 4;
			total += 0.1 * player(m, depth - 1, deadline, cache);
			m[cell.y][cell.x] = 0;
			if (performance.now() > deadline) break;
		}
		var result = total / empties.length;
		cache.set(k, result);
		return result;
	}

	var ORDER = [2, 3, 1, 0];

	function player(m, depth, deadline, cache) {
		if (performance.now() > deadline) return heuristic(m);
		var k = key(m) + "|p" + depth;
		var hit = cache.get(k);
		if (hit !== undefined) return hit;
		var best = -Infinity;
		for (var oi = 0; oi < ORDER.length; oi++) {
			var dir = ORDER[oi];
			var next = slide(m, dir);
			if (!next.moved) continue;
			var value = depth <= 0 ? heuristic(next.m) : chance(next.m, depth, deadline, cache);
			if (value > best) best = value;
			if (performance.now() > deadline) break;
		}
		if (best === -Infinity) best = heuristic(m);
		cache.set(k, best);
		return best;
	}

	function bestMove(game, timeBudget) {
		var m = matrix(game);
		var deadline = performance.now() + timeBudget;
		var cache = new Map();
		var best = -1;
		var bestDepth = 0;
		for (var depth = 2; depth <= 7; depth++) {
			if (performance.now() > deadline) break;
			var localBest = -1;
			var localValue = -Infinity;
			for (var dir = 0; dir < 4; dir++) {
				var next = slide(m, dir);
				if (!next.moved) continue;
				var value = chance(next.m, depth, deadline, cache) + next.gained * 0.1;
				if (value > localValue) {
					localValue = value;
					localBest = dir;
				}
				if (performance.now() > deadline) break;
			}
			if (localBest >= 0) {
				best = localBest;
				bestDepth = depth;
			}
			if (performance.now() > deadline) break;
		}
		if (best < 0) {
			for (var fallback = 0; fallback < 4; fallback++) {
				if (slide(m, fallback).moved) return { dir: fallback, depth: 0 };
			}
		}
		return { dir: best, depth: bestDepth };
	}

	function loadHistory() {
		try {
			var parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
			return Array.isArray(parsed) ? parsed : [];
		} catch (_) { return []; }
	}

	function saveHistory(games) {
		try { localStorage.setItem(HISTORY_KEY, JSON.stringify(games.slice(-MAX_GAMES))); } catch (_) {}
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
			{ label: "1x", delay: 90, budget: 120 },
			{ label: "2x", delay: 45, budget: 60 },
			{ label: "4x", delay: 20, budget: 28 },
			{ label: "Turbo", delay: 5, budget: 8 }
		];
		var speedKey = "inici2048Speed";
		var speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, Number(localStorage.getItem(speedKey)) || 0));
		var speedBtn = document.createElement("button");
		speedBtn.id = "inici-2048-speed";
		speedBtn.type = "button";
		speedBtn.style.cssText = "position:fixed;right:130px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:#1b1b1f;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;";
		function renderSpeed() { speedBtn.textContent = "Velocidad: " + SPEEDS[speedIndex].label; }
		renderSpeed();
		speedBtn.addEventListener("click", function () {
			speedIndex = (speedIndex + 1) % SPEEDS.length;
			localStorage.setItem(speedKey, String(speedIndex));
			renderSpeed();
		});
		document.body.appendChild(speedBtn);

		var history = loadHistory();
		var current = null;
		var lastScore = -1;
		var finalized = false;

		function finalize() {
			if (!current) return;
			current.finalScore = lastScore;
			current.maxTile = current.moves.reduce(function (mx, mv) {
				return Math.max(mx, mv.maxTile || 0);
			}, 0);
			history.push(current);
			while (history.length > MAX_GAMES) history.shift();
			saveHistory(history);
			current = null;
			finalized = true;
		}

		var lastKey = "";
		var stuck = 0;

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
					if (!current) {
						current = { startedAt: Date.now(), moves: [] };
						finalized = false;
					}

					var chosen = { dir: -1, depth: 0 };
					if (stuck <= 5) {
						try { chosen = bestMove(manager, speed.budget); } catch (_) { chosen = { dir: -1, depth: 0 }; }
					}
					if (chosen.dir >= 0) {
						try { manager.move(chosen.dir); } catch (_) {}
					}
					var afterM = matrix(manager);
					var moved = key(afterM) !== k;
					if (!moved) {
						for (var d = 0; d < 4; d++) {
							if (!slide(m, d).moved) continue;
							try { manager.move(d); } catch (_) {}
							afterM = matrix(manager);
							moved = key(afterM) !== k;
							if (moved) { chosen.dir = d; break; }
						}
					}
					if (moved) {
						current.moves.push({
							n: current.moves.length + 1,
							dir: chosen.dir,
							before: k,
							after: key(afterM),
							scoreBefore: lastScore >= 0 ? lastScore : 0,
							scoreAfter: manager.score,
							maxTile: maxTile(afterM),
							depth: chosen.depth,
							at: Date.now()
						});
						if (current.moves.length > MAX_MOVES) current.moves.shift();
						lastScore = manager.score;
						saveHistory(history.concat([current]));
					}
					if (stuck > 5) stuck = 0;
					if (manager.over && current) finalize();
				} else if (manager && manager.over && current) {
					finalize();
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
