// Arcade car physics on an endless road, plus the driver layer: manual, cruise control and autodrive.
// Steering convention: positive steer turns right. Car forward is (-sin yaw, -cos yaw) in xz.
import { roadX, roadXd, roadY, curvature, heading, LANE, ROAD_HALF, EDGE } from './road.js';

const G = 9.81;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Vehicle {
  constructor(spec) {
    this.x = 0; this.z = 0; this.y = 0; this.yaw = 0; this.v = 0;
    this.steer = 0; this.yawRate = 0; this.pitch = 0; this.roll = 0;
    this.gear = 0; this.rpm = 800; this.shiftTimer = 0;
    this.throttle = 0; this.brake = 0;
    this.onShoulder = false; this.impact = 0; this.stuck = 0;
    this.setSpec(spec);
  }

  setSpec(spec) {
    this.spec = spec;
    this.vmax = spec.stats.topSpeed / 3.6;
    this.normalVmax = (spec.stats.normalTopSpeed ?? spec.stats.topSpeed) / 3.6;
    this.speedLimit = this.normalVmax;
    this.hyperGrip = 0;
    this.hyper = false;
    const n = spec.engine.character === 'electric' ? 1 : Math.max(1, spec.engine.gears);
    this.gearTops = Array.from({ length: n }, (_, i) => this.vmax * ((i + 1) / n) ** 0.8);
    this.gear = Math.min(this.gear, n - 1);
  }

  place(z, lane, dir) {
    this.z = z;
    this.x = roadX(z) + lane;
    this.yaw = heading(z, dir);
    this.y = roadY(z);
    this.v = 0;
    this.steer = 0;
  }

  // How far the car points away from the road direction it is closest to (0 = aligned).
  get misalignment() {
    return Math.abs(wrap(this.yaw - heading(this.z, this.dir)));
  }

  // Put the car back in the right-hand lane, facing along the road the way it was mostly heading.
  recover() {
    const dir = this.dir;
    this.place(this.z, (dir < 0 ? 1 : -1) * LANE, dir);
    this.stuck = 0;
  }

  get fx() { return -Math.sin(this.yaw); }
  get fz() { return -Math.cos(this.yaw); }
  // Travel direction along z based on where the car faces (-1 = toward -z, the default).
  get dir() { return this.fz < 0 ? -1 : 1; }
  get offset() { return this.x - roadX(this.z); }

  // Full lock at walking pace; at speed, only as much angle as the tyres can hold
  // (lateral grip of roughly 0.8-1g, so full steer at 80 km/h is a ~60 m turn).
  maxSteerNow() {
    const S = this.spec.stats, v = Math.abs(this.v);
    const aLat = 5 + 5 * (S.grip + this.hyperGrip);
    return Math.min(S.steer, Math.atan((aLat * this.spec.dims.wheelbase) / Math.max(v * v, 1)));
  }

  update(dt, c) {
    const S = this.spec.stats, v = this.v;
    this.throttle = c.throttle;
    this.brake = c.brake;

    const target = clamp(c.steer, -1, 1) * this.maxSteerNow();
    // The wheels swing to full lock in about a quarter second whatever the lock is, so they feel the same at any speed.
    const slew = Math.max(this.maxSteerNow(), 0.05) * 4 * dt;
    this.steer += clamp(target - this.steer, -slew, slew);

    let a = 0;
    if (c.throttle > 0) {
      const power = this.hyper ? 1 : Math.max(0, 1 - (v / this.vmax) ** 2.5);
      a += v >= -0.3 ? S.accel * c.throttle * power : S.brake * c.throttle;
    }
    if (c.brake > 0) a -= v > 0.3 ? S.brake * c.brake : (v > -6 ? S.accel * 0.6 * c.brake : 0);
    const drag = this.hyper ? 0.00001 : 0.00045;
    const resist = 0.12 + (this.onShoulder ? 1.1 : 0) + drag * v * v + (c.throttle < 0.05 && v > 0 ? 0.3 + 0.5 * v / this.vmax : 0);
    a -= G * Math.sin(this.pitch) * 0.6;
    let nv = v + a * dt;
    // Un freno muy brusco puede pasar de cero en un solo frame; el coche debe
    // detenerse, no salir marcha atras.
    if (c.brake > 0 && v > 0.3) nv = Math.max(0, nv);
    // Resistance can only slow the car down, never push it back through zero.
    nv = nv > 0 ? Math.max(0, nv - resist * dt) : Math.min(0, nv + resist * dt);
    if (nv > this.speedLimit) {
      // Above the current mode's limit (for example after leaving Furioso),
      // coast down instead of snapping the speed instantly.
      nv = v > this.speedLimit ? Math.min(nv, v) : this.speedLimit;
    }
    if (Math.abs(nv) < 0.04 && c.throttle === 0 && c.brake === 0) nv = 0;
    this.v = nv;

    this.yawRate = -(this.v / this.spec.dims.wheelbase) * Math.tan(this.steer) * (0.85 + 0.15 * S.grip);
    this.yaw = wrap(this.yaw + this.yawRate * dt);
    this.x += this.fx * this.v * dt;
    this.z += this.fz * this.v * dt;

    // At hyper speed the normal tyre model cannot follow a 279 m corner.
    // Furioso's Hypersonic X rails itself to the road so the run stays
    // readable instead of instantly hitting a barrier.
    if (this.hyper && this.speedLimit > this.normalVmax && this.v > this.normalVmax) {
      const travelDir = this.fz < 0 ? -1 : 1;
      this.yaw = heading(this.z, travelDir);
      this.x = roadX(this.z) + (travelDir < 0 ? 1 : -1) * LANE;
      this.onShoulder = false;
      this.stuck = 0;
      this.impact = 0;
    }

    // Soft road edges: slide along them instead of leaving the road.
    const rx = roadX(this.z), off = this.x - rx, lim = EDGE + 0.2;
    this.onShoulder = Math.abs(off) > ROAD_HALF - 0.3;
    this.impact = 0;
    if (Math.abs(off) <= lim) this.stuck = 0;
    else {
      this.x = rx + Math.sign(off) * lim;
      const roadYaw = heading(this.z, this.dir), delta = wrap(this.yaw - roadYaw);
      this.impact = Math.abs(this.v * Math.sin(delta));
      if (Math.abs(delta) > 1.2) {
        // Nose into the barrier: stop. Reversing gets out; keep pushing forward and the car rights itself.
        this.v = 0;
        this.stuck += c.throttle > 0.3 ? dt : 0;
        if (this.stuck > 1.2) this.recover();
      } else {
        // Keep only the speed along the barrier, scrape a little, and point slightly back inward.
        this.v *= Math.cos(delta);
        this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 1.5 * dt);
        // Of the two headings either side of the road direction, take the one that moves the car
        // back toward the centre line (measured relative to the curving road, not world x).
        const e = 0.03, s = Math.sign(this.v || 1), slope = roadXd(this.z);
        const offRate = (y) => (-Math.sin(y) + slope * Math.cos(y)) * s;
        this.yaw = Math.sign(offRate(roadYaw + e)) === -Math.sign(off) ? roadYaw + e : roadYaw - e;
      }
    }

    const yf = roadY(this.z + this.fz * 1.4), yb = roadY(this.z - this.fz * 1.4);
    this.pitch = Math.atan2(yf - yb, 2.8);
    this.y = roadY(this.z);
    this.roll += (clamp(this.yawRate * this.v * 0.012, -0.06, 0.06) - this.roll) * Math.min(1, dt * 5);

    this.updateEngine(dt);
  }

  updateEngine(dt) {
    const e = this.spec.engine, n = this.gearTops.length, speed = Math.abs(this.v);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.shiftTimer === 0) {
      if (this.gear < n - 1 && speed > this.gearTops[this.gear] * 0.92) { this.gear++; this.shiftTimer = 0.35; }
      else if (this.gear > 0 && speed < this.gearTops[this.gear - 1] * 0.6) { this.gear--; this.shiftTimer = 0.25; }
    }
    const frac = clamp(speed / this.gearTops[this.gear], 0, 1);
    let target = e.idle + (e.redline - e.idle) * 0.95 * frac ** 0.9;
    if (speed < 0.5) target = e.idle + this.throttle * 1400;
    if (this.shiftTimer > 0.2) target *= 0.85;
    this.rpm += (target - this.rpm) * Math.min(1, dt * 8);
  }

  get gearLabel() {
    if (this.v < -0.3) return 'R';
    if (Math.abs(this.v) < 0.3 && this.throttle === 0) return 'N';
    return this.gearTops.length === 1 ? 'D' : `D${this.gear + 1}`;
  }
}

// ---------------------------------------------------------------- driver

export const MODES = { manual: 'Manual', cruise: 'Cruise', auto: 'Autodrive', furious: 'Furioso' };

export class Driver {
  constructor(vehicle) {
    this.car = vehicle;
    this.mode = 'manual';
    this.setSpeed = 22;
    this.laneOff = LANE;
    this.overtaking = null;
    this.furiousOverdrive = false;
    this.plannedOff = null;
    this.integral = 0;
    this.boosting = false;
    this.onEvent = () => {};
  }

  setMode(mode, furiousOverdrive = false) {
    if (mode === this.mode && !(mode === 'furious' && this.furiousOverdrive !== furiousOverdrive)) return;
    if (mode !== 'manual' && this.mode === 'manual') this.setSpeed = Math.max(this.car.v, 8);
    if (mode === 'auto') {
      this.setSpeed = this.car.normalVmax;
      this.laneOff = this.car.offset;
    } else if (mode === 'furious') {
      this.furiousOverdrive = furiousOverdrive && this.car.spec.id === 'hypersonic3000';
      this.setSpeed = this.furiousOverdrive ? this.car.vmax : (this.car.normalVmax || this.car.vmax);
      this.laneOff = this.car.offset;
    }
    if (mode !== 'furious') this.furiousOverdrive = false;
    this.mode = mode;
    this.overtaking = null;
    this.plannedOff = null;
    this.integral = 0;
  }

  toggleAuto() { this.setMode(this.mode === 'auto' || this.mode === 'furious' ? 'manual' : 'auto'); }
  toggleCruise() { this.setMode(this.mode === 'manual' ? 'cruise' : 'manual'); }
  adjustSpeed(delta) {
    this.setSpeed = clamp(this.setSpeed + delta, 3, this.car.vmax);
    if (this.mode === 'manual') this.setMode('cruise');
  }

  holdSpeed(target, dt) {
    if (target <= 0.5) {
      return { throttle: 0, brake: this.car.v > 0.05 ? 1 : 0 };
    }
    const err = target - this.car.v;
    // Brake firmly and early when the plan asks for less speed. The old
    // controller waited for a large error and then used only part of the
    // brakes, which made fast cars overshoot every corner.
    if (err < -0.8) {
      this.integral = 0;
      return { throttle: 0, brake: clamp(-err * 0.35, 0, 1) };
    }
    this.integral = clamp(this.integral + err * dt, -6, 10);
    return {
      throttle: clamp(0.5 * err + 0.08 * this.integral + 0.04, 0, 1),
      brake: 0,
    };
  }

  update(dt, input, traffic) {
    const car = this.car;
    car.speedLimit = this.mode === 'furious' ? (this.furiousOverdrive ? car.vmax : (car.normalVmax || car.vmax)) : car.normalVmax;
    car.hyperGrip = this.mode === 'furious' && this.furiousOverdrive ? Math.max(0, Number(car.spec.stats.furiousGrip) || 0) : 0;
    car.hyper = this.mode === 'furious' && car.hyperGrip > 0;
    if (this.mode === 'manual') return input;

    if (input.brake > 0.1) {
      this.onEvent(this.mode === 'auto' || this.mode === 'furious' ? 'auto-off' : 'cruise-off');
      this.setMode('manual');
      return input;
    }
    if ((this.mode === 'auto' || this.mode === 'furious') && Math.abs(input.steer) > 0.35) {
      this.onEvent('auto-to-cruise');
      this.setMode('cruise');
    }
    // Pressing the throttle overrides; letting go keeps the faster speed.
    if (input.throttle > 0.1) this.boosting = true;
    else if (this.boosting) {
      this.boosting = false;
      if (car.v > this.setSpeed + 0.5) this.setSpeed = Math.min(car.v, car.vmax);
    }

    let target = this.setSpeed, steer = input.steer;
    if (this.mode === 'auto' || this.mode === 'furious') {
      const plan = this.autopilot(dt, traffic);
      steer = plan.steer;
      target = plan.speed;
    }
    const ctl = this.holdSpeed(target, dt);
    if (this.boosting) { ctl.throttle = Math.max(ctl.throttle, input.throttle); ctl.brake = 0; }
    return { throttle: ctl.throttle, brake: ctl.brake, steer };
  }

  autopilot(dt, traffic) {
    const car = this.car, S = car.spec.stats;
    // Autodrive can't steer a car that is sideways or stopped across the road, so straighten it up first.
    if (car.misalignment > 1.0 && Math.abs(car.v) < 6) {
      car.recover();
      this.laneOff = car.offset;
    }
    const dir = car.dir, v = Math.max(car.v, 0);
    const home = (dir < 0 ? 1 : -1) * LANE; // keep right
    const laneOther = -home;
    const furious = this.mode === 'furious';

    // ---------------------------------------------------------- speed plan
    // Normal keeps a small margin. Furioso uses the whole grip budget and
    // brakes at the last possible moment, so it can carry much more speed.
    const grip = S.grip + Math.max(0, Number(S.furiousGrip) || 0);
    const aLat = Math.max(5.5, (5 + 5 * (furious ? grip : S.grip)) * (furious ? 1.0 : 0.92));
    const brakeDecel = Math.max(4, S.brake * (furious ? 1.0 : 0.9));
    const look = clamp(110 + v * 2.5, 180, 620);
    let speed = Math.min(car.vmax, this.setSpeed);
    let kNear = 0;
    for (let s = 0; s <= look; s += s < 180 ? 10 : 20) {
      const k = curvature(car.z + dir * s);
      if (s <= 120) kNear = Math.max(kNear, k);
      const curveSpeed = Math.sqrt(aLat / Math.max(k, 1e-6));
      // vAllowed is the speed from which the car can still brake down to the
      // curve speed over the remaining distance.
      speed = Math.min(speed, Math.sqrt(curveSpeed * curveSpeed + 2 * brakeDecel * s));
    }
    speed = Math.max(10, speed);

    const wasOvertaking = this.overtaking !== null;
    // ------------------------------------------------------- traffic plan
    const laneNow = this.overtaking ? laneOther : home;
    const leader = traffic.leader(car.z, dir, laneNow, this.overtaking, 360);
    const followLimit = (other) => {
      if (!other) return car.vmax;
      const closing = Math.max(0, v - other.speed);
      // Distancia física de frenada: Furioso frena tarde, pero no se come al coche de delante.
      const brakeDecel = Math.max(4, S.brake * (furious ? 1.0 : 0.9));
      const stopDist = v > other.speed ? (v * v - other.speed * other.speed) / (2 * brakeDecel) : 0;
      const reaction = furious ? 0.16 : 0.7;
      const safe = (furious ? 3 : 8) + closing * reaction + stopDist;
      if (other.gap >= safe) return car.vmax;
      return Math.max(0, other.speed - (safe - other.gap) * (furious ? 1.1 : 0.8));
    };

    const cruiseSpeed = speed;
    if (!this.overtaking && leader) speed = Math.min(speed, followLimit(leader));

    if (!this.overtaking) {
      const gap = leader?.gap ?? Infinity;
      const minOvertakeGap = furious ? 6 + Math.max(0, v - (leader?.speed ?? v)) * 0.45 : 18;
      // Antes de cambiar de carril, abre un poco de hueco frenando detrás del coche.
      if (furious && leader && gap < minOvertakeGap) {
        speed = Math.min(speed, Math.max(0, leader.speed - 10));
      }
      const need = furious ? 25 + v * 0.55 : 45 + v * 1.4;
      const overtakeGap = furious ? Math.max(70, 25 + v * 0.5) : Math.max(280, 180 + v * 2.2);
      const oncomingGap = furious ? Math.max(60, 20 + v * 0.45) : Math.max(300, 180 + v * 4);
      const targetLeader = traffic.leader(car.z, dir, laneOther, null, overtakeGap);
      const targetClear = !targetLeader;
      const behindClear = traffic.laneClear(car.z, dir, laneOther, Math.max(furious ? 25 : 50, (furious ? 8 : 18) + v * (furious ? 0.2 : 0.35)));
      const oncomingCar = typeof traffic.oncoming === 'function'
        ? traffic.oncoming(car.z, dir, laneOther, Math.max(600, oncomingGap))
        : null;
      const overtakeSeconds = (Math.min(gap, 420) + 14) / Math.max(6, v - (leader?.speed || 0));
      const requiredGap = Math.max(furious ? 35 : 200, v * (furious ? 0.25 : 1.6) + (furious ? 20 : 110) + (oncomingCar?.speed || 0) * (furious ? 0.15 : 0.9));
      const oncomingClosing = Math.max(1, v + (oncomingCar?.speed || 0));
      const oncomingTtc = oncomingCar ? oncomingCar.gap / oncomingClosing : Infinity;
      const oncomingClear = !oncomingCar || (oncomingCar.gap > Math.max(requiredGap, furious ? Math.min(oncomingGap, 35) : oncomingGap) && oncomingTtc > (furious ? 1.2 : 4.5));
      // Furioso adelanta antes y también si el coche de delante es lento.
      const slowBlocked = furious && leader && gap < 22 && leader.speed < cruiseSpeed - 1;
      const slowerAhead = leader && leader.speed < cruiseSpeed - 1;
      const sameSpeedFurious = furious && leader && leader.speed <= cruiseSpeed + 5;
      if ((v > 8 || slowBlocked) && leader && gap < need && gap >= minOvertakeGap
        && (slowerAhead || sameSpeedFurious)
        && kNear < (furious ? 1 / 250 : 1 / 300) && targetClear && behindClear && oncomingClear) {
        this.overtaking = leader.id;
        this.onEvent('overtake');
      }
    }

    if (this.overtaking) {
      const rel = traffic.relativePosition(this.overtaking, car.z, dir);
      const overtaken = traffic.cars.find((c) => c.id === this.overtaking);
      const overtakenSpeed = overtaken?.v ?? 0;
      const alongside = rel !== null && rel > -8 && rel < 8;
      const lateralClear = Math.abs(this.laneOff - home) > 2.2;
      const oncomingCar = typeof traffic.oncoming === 'function'
        ? traffic.oncoming(car.z, dir, laneOther, 700)
        : null;
      const oncomingClosing = Math.max(1, v + (oncomingCar?.speed || 0));
      const oncomingTtc = oncomingCar ? oncomingCar.gap / oncomingClosing : Infinity;
      const oncomingSafe = !oncomingCar || oncomingTtc > (furious ? 0.9 : 3.2);
      const behindHome = traffic.laneClear(car.z, dir, home, 10);
      // Solo acelera cuando ya está lateralmente despejado; si el hueco es suficiente, no frena durante el cambio de carril.
      if (furious) {
        if (lateralClear) {
          speed = Math.max(speed, Math.min(car.vmax, overtakenSpeed + 25));
        } else if (overtaken) {
          const laneRemaining = Math.max(0, 4.8 - Math.abs(this.laneOff - home));
          const safeGap = 5 + Math.max(0, v - overtakenSpeed) * Math.max(0.25, laneRemaining / 7);
          if (rel !== null && rel - 4.6 < safeGap) {
            speed = Math.min(speed, Math.max(0, overtakenSpeed - 2));
          }
        }
      } else if (overtaken && rel !== null && rel > 0 && rel < 8) {
        speed = Math.min(speed, Math.max(0, overtakenSpeed - 5));
      }
      if (rel === null || rel < -8) {
        // Doble adelantamiento: si hay otro coche cerca en nuestro carril, seguimos en el otro.
        const nextLeader = furious ? traffic.leader(car.z, dir, home, null, 180) : null;
        if (nextLeader && nextLeader.gap < 130 + v * 0.8 && oncomingSafe) {
          this.overtaking = nextLeader.id;
        } else if (behindHome || !oncomingSafe) {
          this.overtaking = null;
        }
      }
      if (!oncomingSafe) {
        if (!alongside) {
          this.overtaking = null;
          // Aborta el adelantamiento y frena solo lo justo para volver al carril.
          const targetSpeed = Math.max(0, oncomingCar.gap / (furious ? 1.1 : 3.2) - (oncomingCar.speed || 0));
          speed = Math.min(speed, furious ? targetSpeed : Math.min(22, targetSpeed));
        } else {
          // No puede volver al carril mientras está en paralelo: frena para caer detrás.
          speed = Math.min(speed, Math.max(0, overtakenSpeed - 10));
        }
      }
      const targetLeader = traffic.leader(car.z, dir, laneOther, this.overtaking, 360);
      if (targetLeader) {
        speed = Math.min(speed, followLimit(targetLeader));
        if (targetLeader.gap < (furious ? 8 : 16)) this.overtaking = null;
      }
    }
    // El Hypersonic 3000 en Furioso es un caso aparte: no frena por curvas,
    // trafico ni adelantamientos. Su unico objetivo es alcanzar los 3000 km/h.
    const overdrive3000 = furious && this.furiousOverdrive;
    // El modo 3000 sigue respetando curvas y tráfico: solo puede llegar a vmax en rectas.

    // En Furioso, justo al terminar/abortar un adelantamiento vuelve al carril derecho al instante.
    if (furious && wasOvertaking && !this.overtaking) this.laneOff = home;
    const targetOff = this.overtaking ? laneOther : home;

    // ---------------------------------------------------------- lane + steering
    const laneLimit = LANE;
    let laneRate = furious ? clamp(4.2 + v * 0.035, 4.2, 7.0) : clamp(3.0 + v * 0.03, 3.0, 5.2);
    if (furious && this.overtaking) laneRate = Math.max(laneRate, 10);
    if (furious && !this.overtaking && Math.abs(this.laneOff - home) > 0.5) laneRate = Math.max(laneRate, 10);
    this.laneOff += clamp(targetOff - this.laneOff, -laneRate * dt, laneRate * dt);
    this.laneOff = clamp(this.laneOff, -laneLimit, laneLimit);

    // Pure pursuit with a longer lookahead at speed, plus a small heading
    // correction so the car does not cut the inside of long curves.
    const ld = clamp(10 + v * 0.8, 12, 60);
    const zt = car.z + dir * ld, xt = roadX(zt) + this.laneOff;
    const dx = xt - car.x, dz = zt - car.z;
    const rightX = -car.fz, rightZ = car.fx;
    const alpha = Math.atan2(dx * rightX + dz * rightZ, dx * car.fx + dz * car.fz);
    const delta = Math.atan((2 * car.spec.dims.wheelbase * Math.sin(alpha)) / ld);
    const steer = clamp(delta / car.maxSteerNow(), -1, 1);
    return { steer, speed };
  }
}
