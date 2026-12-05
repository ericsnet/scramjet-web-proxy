// Lightweight online cruise: the server keeps a tiny room snapshot and the
// cars are rendered as ghosts in the same procedural world.
import * as THREE from 'three';
import { roadX, roadY, heading, ROAD_HALF } from './road.js';

const SEND_MS = 150;
const POLL_MS = 150;

function storage(key, fallback = '') {
	try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function store(key, value) {
	try { localStorage.setItem(key, value); } catch {}
}

export class Multiplayer {
	constructor({ scene, buildCar, onChange = () => {} } = {}) {
		this.scene = scene;
		this.buildCar = buildCar;
		this.onChange = onChange;
		this.room = storage('beachRoad.mpRoom', 'playa');
		this.name = storage('beachRoad.mpName', '');
		this.playerId = '';
		this.active = false;
		this.busy = false;
		this.status = '';
		this.error = '';
		this.sendTimer = 0;
		this.pollTimer = 0;
		this.remote = new Map();
		this.race = null;
		this.lastSig = '';
		this.finish = this.createFinish();
	}

	createFinish() {
		const group = new THREE.Group();
		const canvas = document.createElement('canvas');
		canvas.width = 512;
		canvas.height = 64;
		const ctx = canvas.getContext('2d');
		for (let x = 0; x < 16; x++) {
			for (let y = 0; y < 2; y++) {
				ctx.fillStyle = (x + y) % 2 ? '#f5f5f5' : '#111';
				ctx.fillRect(x * 32, y * 32, 32, 32);
			}
		}
		const texture = new THREE.CanvasTexture(canvas);
		texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
		texture.repeat.set(2, 1);
		const plane = new THREE.Mesh(
			new THREE.PlaneGeometry(ROAD_HALF * 2, 1.8),
			new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
		);
		plane.rotation.x = -Math.PI / 2;
		plane.position.y = 0.06;
		group.add(plane);
		const postMat = new THREE.MeshBasicMaterial({ color: 0xff2d55 });
		for (const side of [-1, 1]) {
			const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.2, 0.18), postMat);
			post.position.set(side * (ROAD_HALF - 0.15), 2.1, 0);
			group.add(post);
		}
		const bannerCanvas = document.createElement('canvas');
		bannerCanvas.width = 256;
		bannerCanvas.height = 64;
		const bctx = bannerCanvas.getContext('2d');
		bctx.fillStyle = '#111';
		bctx.fillRect(0, 0, 256, 64);
		bctx.fillStyle = '#fff';
		bctx.font = 'bold 38px sans-serif';
		bctx.textAlign = 'center';
		bctx.textBaseline = 'middle';
		bctx.fillText('META', 128, 34);
		const banner = new THREE.Mesh(
			new THREE.PlaneGeometry(ROAD_HALF * 2, 1.2),
			new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bannerCanvas), side: THREE.DoubleSide }),
		);
		banner.position.y = 4.1;
		group.add(banner);
		group.visible = false;
		this.scene.add(group);
		return group;
	}

	updateRaceHud() {
		const el = document.getElementById('race-hud');
		if (!el) return;
		const race = this.race;
		if (!race) {
			el.hidden = true;
			return;
		}
		el.hidden = false;
		let text = '';
		if (race.status === 'countdown') {
			text = `Carrera · salida en ${Math.max(0, Math.ceil((new Date(race.startAt).getTime() - Date.now()) / 1000))}…`;
		} else if (race.status === 'finished') {
			const self = race.self;
			text = self?.place ? `Meta · puesto ${self.place} · ${self.time ? (self.time / 1000).toFixed(1) + ' s' : ''}` : 'Carrera terminada';
		} else if (race.self?.startZ != null) {
			const left = Math.max(0, race.distance - (race.self.progress || 0));
			text = `Carrera · ${(left / 1000).toFixed(1)} km para meta · P${race.self.place || '—'}/${race.standings?.length || 1}`;
		} else {
			text = 'Carrera en marcha · estás de espectador';
		}
		el.textContent = text;
		this.finish.visible = Boolean(race.finishZ);
		if (race.finishZ) {
			this.finish.position.set(roadX(race.finishZ), roadY(race.finishZ), race.finishZ);
			this.finish.rotation.y = heading(race.finishZ, -1);
		}
	}

	notify(force = false) {
		const m = this.model();
		const sig = [m.active, m.busy, m.room, m.name, m.status, m.error, m.players.join("\u0001")].join("\u0002");
		if (!force && sig === this.lastSig) return;
		this.lastSig = sig;
		this.onChange();
	}

	model() {
		return {
			active: this.active,
			busy: this.busy,
			room: this.room,
			name: this.name,
			status: this.status,
			error: this.error,
			players: [...this.remote.values()].map((p) => p.name),
			count: this.remote.size + (this.active ? 1 : 0),
			race: this.race,
		};
	}

	setRoom(value) {
		if (this.active) return;
		this.room = String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
		store('beachRoad.mpRoom', this.room);
	}

	setName(value) {
		if (this.active) return;
		this.name = String(value || '').replace(/[<>\u0000-\u001f]/g, '').slice(0, 16);
		store('beachRoad.mpName', this.name);
	}

	async request(url, options = {}) {
		const response = await fetch(url, {
			cache: 'no-store',
			...options,
			headers: { Accept: 'application/json', ...(options.headers || {}) },
		});
		if (response.status === 204) return {};
		let data = {};
		try { data = await response.json(); } catch {}
		if (!response.ok) {
			const error = new Error(data.message || 'No se pudo conectar.');
			error.data = data;
			throw error;
		}
		return data;
	}

	async join(car, paint, topSpeed = 200) {
		if (this.active || this.busy) return;
		this.busy = true;
		this.error = '';
		this.status = 'Conectando…';
		this.notify(true);
		try {
			const data = await this.request('/api/beachroad/join', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					room: this.room || 'playa',
					name: this.name || 'Piloto',
					car,
					paint,
					topSpeed,
				}),
			});
			this.room = data.room || this.room || 'playa';
			this.playerId = data.playerId || '';
			this.active = Boolean(this.playerId);
			this.status = `En línea · sala ${this.room}`;
			this.sendTimer = 0;
			this.pollTimer = 0;
		} catch (error) {
			this.error = error.message || 'No se pudo entrar en la sala.';
			this.status = '';
		} finally {
			this.busy = false;
			this.notify(true);
		}
	}

	async leave() {
		const room = this.room, playerId = this.playerId;
		this.active = false;
		this.playerId = '';
		this.status = '';
		this.error = '';
		this.clearRemote();
		this.race = null;
		this.finish.visible = false;
		this.updateRaceHud();
		this.notify(true);
		if (!playerId) return;
		try {
			await this.request('/api/beachroad/leave', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ room, playerId }),
			});
		} catch {}
	}

	async startRace() {
		if (!this.active || this.busy) return;
		try {
			const data = await this.request('/api/beachroad/race/start', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ room: this.room, playerId: this.playerId }),
			});
			this.race = data.race || null;
			this.updateRaceHud();
			this.notify(true);
		} catch (error) {
			this.error = error.message || 'No se pudo iniciar la carrera.';
			this.notify(true);
		}
	}

	async stopRace() {
		if (!this.active) return;
		try {
			await this.request('/api/beachroad/race/stop', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ room: this.room, playerId: this.playerId }),
			});
		} catch {}
		this.race = null;
		this.finish.visible = false;
		this.updateRaceHud();
		this.notify(true);
	}

	clearRemote() {
		for (const player of this.remote.values()) this.removeRemote(player);
		this.remote.clear();
	}

	removeRemote(player) {
		if (!player?.obj) return;
		this.scene.remove(player.obj.group);
		player.obj.dispose?.();
		player.obj = null;
	}

	tick(dt, vehicle, settings) {
		if (!this.active) return;
		this.sendTimer += dt;
		this.pollTimer += dt;
		if (this.sendTimer >= SEND_MS / 1000) {
			this.sendTimer = 0;
			this.send(vehicle, settings);
		}
		if (this.pollTimer >= POLL_MS / 1000) {
			this.pollTimer = 0;
			this.poll();
		}
		this.animate(dt);
		this.updateRaceHud();
	}

	async send(vehicle, settings) {
		try {
			await this.request('/api/beachroad/state', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					room: this.room,
					playerId: this.playerId,
					z: vehicle.z,
					off: vehicle.offset,
					yaw: vehicle.yaw,
					v: vehicle.v,
				}),
			});
		} catch (error) {
			if (error.data?.error === 'notfound') {
				this.active = false;
				this.playerId = '';
				this.status = '';
				this.error = 'La sala se ha cerrado o has estado desconectado demasiado tiempo.';
				this.clearRemote();
				this.notify(true);
			}
		}
	}

	async poll() {
		try {
			const data = await this.request(
				`/api/beachroad/snapshot?room=${encodeURIComponent(this.room)}&player=${encodeURIComponent(this.playerId)}`,
			);
			const seen = new Set();
			for (const player of data.players || []) {
				seen.add(player.id);
				let remote = this.remote.get(player.id);
				if (!remote) {
					const obj = this.buildCar(player.car, player.paint);
					if (!obj) continue;
					this.scene.add(obj.group);
					remote = { ...player, obj, z: player.z, off: player.off, yaw: player.yaw, v: player.v };
					this.remote.set(player.id, remote);
				} else if (remote.car !== player.car || remote.paint !== player.paint) {
					this.removeRemote(remote);
					remote.obj = this.buildCar(player.car, player.paint);
					remote.car = player.car;
					remote.paint = player.paint;
					if (remote.obj) this.scene.add(remote.obj.group);
				}
				remote.name = player.name;
				remote.z = player.z;
				remote.off = player.off;
				remote.yaw = player.yaw;
				remote.v = player.v;
				remote.seenAt = performance.now();
				this.placeRemote(remote);
			}
			for (const [id, remote] of this.remote) {
				if (seen.has(id)) continue;
				this.removeRemote(remote);
				this.remote.delete(id);
			}
			this.race = data.race || null;
			this.updateRaceHud();
			this.status = data.count ? `En línea · ${data.count} piloto${data.count === 1 ? '' : 's'}` : 'En línea · sala vacía';
			this.error = '';
			this.notify();
		} catch (error) {
			this.error = error.message || 'Sin conexión con la sala.';
			this.notify();
		}
	}

	placeRemote(player) {
		const g = player.obj?.group;
		if (!g) return;
		const dir = -Math.cos(player.yaw) < 0 ? -1 : 1;
		const yf = roadY(player.z + dir * 1.4), yb = roadY(player.z - dir * 1.4);
		g.position.set(roadX(player.z) + player.off, roadY(player.z) + 0.03, player.z);
		g.rotation.set(Math.atan2(yf - yb, 2.8), player.yaw, 0, 'YXZ');
	}

	animate(dt) {
		for (const player of this.remote.values()) {
			player.z += -Math.cos(player.yaw) * player.v * dt;
			this.placeRemote(player);
			const radius = player.obj?.dims?.wheelRadius ?? 0.38;
			for (const wheel of player.obj?.wheels || []) wheel.rotation.x -= (player.v * dt) / radius;
		}
	}

	rebuild(buildCar) {
		this.buildCar = buildCar;
		const players = [...this.remote.values()].map((p) => ({ ...p }));
		this.clearRemote();
		for (const player of players) {
			const obj = this.buildCar(player.car, player.paint);
			if (!obj) continue;
			player.obj = obj;
			this.scene.add(obj.group);
			this.remote.set(player.id, player);
		}
		this.animate(0);
	}

	destroy() {
		this.leave();
	}
}
