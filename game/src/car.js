// Car physics: one arcade car — position, heading, velocity, drift, boost,
// off-track slowdown, lap progress along the track, and car-vs-car bumps.
import { CAR_PHYSICS as P, TRACK, RACE, WORLD } from './config.js';
import { clamp, angleDiff } from './rng.js';

export class Car {
  constructor(driver, track, gridSlot) {
    this.driver = driver;
    this.track = track;
    this.isPlayer = driver.style === 'player';
    // Grid: two columns behind the start line, player last.
    const row = Math.floor(gridSlot / 2);
    const col = gridSlot % 2;
    this.s = -46 - row * 52;
    const lat = col === 0 ? -26 : 26;
    const [x, y] = track.pointAt(this.s);
    const [tx, ty] = track.tangentAt(this.s);
    this.x = x - ty * lat;
    this.y = y + tx * lat;
    this.angle = track.angleAt(this.s);
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.steer = 0;
    this.throttle = 0;
    this.braking = false;
    this.drifting = false;
    this.boosting = false;
    this.boost = 40;
    this.offTrack = false;
    this.lap = 1;
    this.finished = false;
    this.finishTime = null;
    this.raceTime = 0;
    this.sampleIndex = 0;
    this.wrongWay = false;
    this.wrongWayTime = 0;
    this.tireTimer = 0;
    this.smokeTimer = 0;
    this.lastS = this.s;
    this.totalProgress = this.s;
  }

  get kmh() {
    return Math.round(Math.abs(this.speed) * RACE.kmhFactor);
  }

  // Drive inputs: steer in [-1, 1], throttle 0..1, brake bool, boost bool.
  update(dt, input, events) {
    const track = this.track;
    const fwdX = Math.cos(this.angle);
    const fwdY = Math.sin(this.angle);
    const rgtX = -fwdY;
    const rgtY = fwdX;

    // Split velocity into forward / lateral parts.
    let vFwd = this.vx * fwdX + this.vy * fwdY;
    let vLat = this.vx * rgtX + this.vy * rgtY;

    // Steering: weaker at very high speed, none when stationary.
    const speedFactor = clamp(Math.abs(vFwd) / P.maxSpeed, 0, 1);
    const steerAuthority = clamp(Math.abs(vFwd) / 60, 0, 1) * (1 - 0.45 * speedFactor);
    this.steer = input.steer;
    this.angle += input.steer * P.steerRate * steerAuthority * dt * (vFwd >= 0 ? 1 : -1);

    // Recompute axes after the turn.
    const nfx = Math.cos(this.angle);
    const nfy = Math.sin(this.angle);
    const nrx = -nfy;
    const nry = nfx;
    vFwd = this.vx * nfx + this.vy * nfy;
    vLat = this.vx * nrx + this.vy * nry;

    // Drift: hard steering at speed breaks the rear loose.
    this.drifting =
      Math.abs(input.steer) > 0.72 && Math.abs(vFwd) > P.driftSpeedMin && input.throttle > 0.3;
    const grip = this.offTrack ? P.offTrackGrip : this.drifting ? P.gripDrift : P.gripNormal;
    vLat *= Math.exp(-grip * dt);
    // Drift scrubs a little speed but fills the boost meter.
    if (this.drifting) {
      vFwd -= vFwd * 0.12 * dt;
      this.boost = clamp(this.boost + RACE.boostGainPerDriftSec * dt, 0, RACE.boostMax);
      this.tireTimer -= dt;
      if (this.tireTimer <= 0 && events) {
        this.tireTimer = 0.03;
        events.tireMark(this.x - nfx * 12, this.y - nfy * 12, this.angle);
      }
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0 && events) {
        this.smokeTimer = 0.06;
        events.smoke(this.x - nfx * 14, this.y - nfy * 14);
      }
    }

    // Boost: extra shove while held and meter remains.
    this.boosting = input.boost && this.boost > 0 && vFwd > 40;
    let topSpeed = P.maxSpeed;
    if (this.offTrack) topSpeed = Math.min(topSpeed, P.offTrackMaxSpeed);
    if (this.boosting) {
      vFwd += 260 * dt;
      topSpeed += 110;
      this.boost = clamp(this.boost - RACE.boostDrainPerSec * dt, 0, RACE.boostMax);
    }

    // Throttle / brake / reverse.
    if (input.throttle > 0) {
      if (vFwd < 0) vFwd += P.brake * dt; // still rolling back: brake first
      else vFwd += P.accel * input.throttle * dt;
    }
    if (input.brake) {
      if (vFwd > 30) vFwd -= P.brake * dt;
      else vFwd -= P.reverseAccel * dt;
    }
    // Drag + rolling resistance.
    vFwd -= vFwd * 0.22 * dt;
    vFwd = clamp(vFwd, -P.maxReverse, topSpeed);

    this.vx = nfx * vFwd + nrx * vLat;
    this.vy = nfy * vFwd + nry * vLat;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // Soft world edge: never drive off the map into the void.
    const margin = 40;
    if (this.x < margin) { this.x = margin; this.vx = Math.max(0, this.vx); }
    if (this.x > WORLD.width - margin) { this.x = WORLD.width - margin; this.vx = Math.min(0, this.vx); }
    if (this.y < margin) { this.y = margin; this.vy = Math.max(0, this.vy); }
    if (this.y > WORLD.height - margin) { this.y = WORLD.height - margin; this.vy = Math.min(0, this.vy); }
    this.speed = vFwd;

    // Track progress: nearest centreline sample near the last one.
    const near = track.nearest(this.x, this.y, this.sampleIndex);
    this.sampleIndex = near.index;
    const sNow = track.cum[near.index];
    let ds = sNow - this.lastS;
    const L = track.length;
    if (ds > L / 2) ds -= L;
    if (ds < -L / 2) ds += L;
    // Ignore teleport-sized jumps (should not happen, but stay safe).
    if (Math.abs(ds) < 200) {
      this.totalProgress += ds;
      this.s = this.totalProgress;
    }
    this.lastS = sNow;
    this.lap = clamp(Math.floor(this.totalProgress / L) + 1, 1, RACE.laps);
    if (this.totalProgress >= RACE.laps * L && !this.finished) {
      this.finished = true;
    }

    // Off-track? Distance from the centreline beyond the asphalt.
    const lat = track.lateral(this.x, this.y, this.s);
    this.offTrack = Math.abs(lat) > TRACK.halfWidth - 6;
    if (this.offTrack && Math.abs(vFwd) > 120 && events) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.09;
        events.dust(this.x, this.y);
      }
    }

    // Wrong way: sustained backwards progress while moving.
    if (ds < -0.5 && Math.abs(vFwd) > 60) {
      this.wrongWayTime += dt;
    } else {
      this.wrongWayTime = Math.max(0, this.wrongWayTime - dt * 2);
    }
    this.wrongWay = this.wrongWayTime > 1.2;
    this.raceTime += dt;
  }

  // Resolve overlap with another car: push both apart, damp the closing speed.
  collideWith(other) {
    const dx = other.x - this.x;
    const dy = other.y - this.y;
    const d = Math.hypot(dx, dy);
    const min = P.radius * 2 - 2;
    if (d === 0 || d >= min) return;
    const nx = dx / d;
    const ny = dy / d;
    const push = (min - d) / 2;
    this.x -= nx * push;
    this.y -= ny * push;
    other.x += nx * push;
    other.y += ny * push;
    const rel = (other.vx - this.vx) * nx + (other.vy - this.vy) * ny;
    if (rel < 0) {
      const impulse = -rel * 0.4;
      this.vx -= nx * impulse;
      this.vy -= ny * impulse;
      other.vx += nx * impulse;
      other.vy += ny * impulse;
    }
  }
}
