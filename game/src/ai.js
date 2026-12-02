// Rival AI: each driver steers toward a point ahead on the racing line,
// brakes for corners by their style, makes occasional mistakes, and is
// rubber-banded to the player so the field stays close all race.
import { AI_STYLES, TRACK } from './config.js';
import { clamp, angleDiff } from './rng.js';

export class AiDriver {
  constructor(car, rng) {
    this.car = car;
    this.style = AI_STYLES[car.driver.style] || AI_STYLES.balanced;
    this.rng = rng;
    // Each driver holds their own line through corners.
    this.lineOffset = (rng() - 0.5) * 44;
    this.mistakeTimer = 2 + rng() * 6;
    this.mistakeSteer = 0;
    this.targetSpeed = 0;
  }

  // Returns { steer, throttle, brake, boost } for this tick.
  drive(dt, playerProgress, raceTime) {
    const car = this.car;
    const track = car.track;

    // Rubber-band: rivals behind the player get faster, rivals far ahead
    // ease off, so the pack never strings out.
    const gap = playerProgress - car.totalProgress;
    let band = 1;
    if (gap > 500) band = 1.07;
    else if (gap > 250) band = 1.035;
    else if (gap < -500) band = 0.93;
    else if (gap < -250) band = 0.965;

    // Look ahead: the further the better at speed, but never past a corner.
    const lookAhead = 130 + Math.abs(car.speed) * 0.42;
    const targetS = car.s + lookAhead;
    const [px, py] = track.pointAt(targetS);
    const [tx, ty] = track.tangentAt(targetS);
    const aimX = px - ty * this.lineOffset;
    const aimY = py + tx * this.lineOffset;

    // Occasional mistake: a wobble off the line for a moment.
    this.mistakeTimer -= dt;
    if (this.mistakeTimer <= 0) {
      this.mistakeTimer = 4 + this.rng() * 9;
      if (this.rng() < this.style.mistake * 8) {
        this.mistakeSteer = (this.rng() - 0.5) * 1.6;
      }
    }
    if (Math.abs(this.mistakeSteer) > 0.01) {
      this.mistakeSteer *= Math.exp(-1.6 * dt);
    }

    const desiredAngle = Math.atan2(aimY - car.y, aimX - car.x);
    let steer = clamp(angleDiff(car.angle, desiredAngle) * 2.4, -1, 1);
    steer = clamp(steer + this.mistakeSteer, -1, 1);

    // Corner speed: scan the road ahead for the tightest corner coming.
    let cornerLimit = 620;
    for (let d = 40; d < 420; d += 40) {
      cornerLimit = Math.min(cornerLimit, track.cornerSpeedAt(car.s + d));
    }
    const cornerTop = cornerLimit * this.style.corner;
    const straightTop = 560 * this.style.speed * band;
    this.targetSpeed = Math.min(straightTop, cornerTop);

    // Brake early when the corner ahead is slower than our speed.
    const brakePoint = this.style.brake; // 0 = very early, 1 = very late
    const speedOver = car.speed - this.targetSpeed;
    const brake = speedOver > 18 + 70 * (1 - brakePoint);
    const throttle = brake ? 0 : 1;

    // AI never boosts: the meter is the player's toy.
    return { steer, throttle, brake, boost: false };
  }
}
