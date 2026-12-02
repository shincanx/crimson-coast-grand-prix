// Game: the race state machine and the main loop.
// title -> countdown (3-2-1-GO) -> racing -> finished.
// Owns the cars, the AI drivers, particles, tire marks, the camera,
// the sound engine and the screenshot-staging hook.
import { Track } from './track.js';
import { Car } from './car.js';
import { AiDriver } from './ai.js';
import { Input } from './input.js';
import { Renderer } from './render.js';
import { SoundEngine } from './audio.js';
import { applyShot } from './shots.js';
import { DRIVERS, RACE, TRACK } from './config.js';
import { makeRng, clamp } from './rng.js';

const DT = 1 / 60;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas);
    this.sound = new SoundEngine();
    this.track = new Track();
    this.rng = makeRng(20261202);
    this.phase = 'title';
    this.time = 0;
    this.simTime = 0; // simulation clock: advances every tick, also in fast-forward
    this.paused = false;
    this.frozen = false; // shot mode: render one staged frame, never tick
    this.overview = true;
    this.autopilot = false;
    this.banner = null;
    this.bannerTimer = 0;
    this.countdownStep = 3;
    this.countdownTimer = 0;
    this.tireMarks = [];
    this.particles = [];
    this.startButton = null;
    this.playerDriftOverride = 0;
    this.finishOrder = [];
    this.shotMode = false;
    this.buildRace();
    this.input.onKey = (code) => this.onKey(code);
  }

  buildRace() {
    this.cars = DRIVERS.map((d, i) => new Car(d, this.track, i));
    this.player = this.cars[5];
    this.drivers = this.cars.map((car) => new AiDriver(car, this.rng));
    this.tireMarks = [];
    this.particles = [];
    this.finishOrder = [];
    this.banner = null;
    this.bannerTimer = 0;
    this.raceStartTime = 0;
  }

  positionOf(car) {
    const sorted = [...this.cars].sort((a, b) => b.totalProgress - a.totalProgress);
    return sorted.indexOf(car) + 1;
  }

  results() {
    const rows = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const winnerTime = rows[0].finishTime;
    return rows.map((car) => ({
      name: car.driver.name,
      number: car.driver.number,
      isPlayer: car.isPlayer,
      timeText: car.finished ? formatTime(car.finishTime) : `+${formatGap(car, winnerTime)}`,
    }));
  }

  startRace() {
    this.buildRace();
    this.phase = 'countdown';
    this.countdownStep = 3;
    this.countdownTimer = 0;
    this.overview = false;
    this.sound.ensure();
    this.sound.countdownBeep(false);
  }

  onKey(code) {
    if (code === 'KeyM') {
      this.sound.setMuted(!this.sound.muted);
      return;
    }
    if (code === 'KeyP' && (this.phase === 'racing' || this.phase === 'countdown')) {
      this.paused = !this.paused;
      return;
    }
    if (code === 'KeyR' && this.phase !== 'title') {
      this.startRace();
      return;
    }
    if (this.phase === 'title' && (code === 'Enter' || code === 'Space')) {
      this.startRace();
    }
  }

  onClick(click) {
    if (this.phase === 'title' && this.startButton) {
      const b = this.startButton;
      if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
        this.startRace();
      }
    }
  }

  // One fixed simulation step. `playerInput` null = autopilot drives YOU.
  tick(dt, playerInput) {
    this.simTime += dt;
    if (this.phase === 'countdown') {
      this.countdownTimer += dt;
      const step = 3 - Math.floor(this.countdownTimer / (RACE.countdownStepMs / 1000));
      if (step !== this.countdownStep && step >= 0) {
        this.countdownStep = step;
        this.sound.countdownBeep(step === 0);
      }
      if (this.countdownTimer >= (RACE.countdownStepMs / 1000) * 3) {
        this.phase = 'racing';
        this.raceStartTime = this.simTime;
        this.banner = 'GO!';
        this.bannerTimer = 1.2;
      }
      return;
    }
    if (this.phase !== 'racing') {
      if (this.phase === 'finished') this.updateParticles(dt);
      return;
    }
    const events = {
      tireMark: (x, y, angle) => {
        this.tireMarks.push({ x, y, angle, alpha: 1 });
        if (this.tireMarks.length > 500) this.tireMarks.splice(0, this.tireMarks.length - 500);
      },
      smoke: (x, y) => this.spawnParticle('smoke', x, y),
      dust: (x, y) => this.spawnParticle('dust', x, y),
    };
    // Player.
    let input = playerInput;
    if (!input) {
      if (this.autopilot || this.playerDriftOverride) {
        input = this.drivers[5].drive(dt, this.player.totalProgress, this.time);
      } else {
        input = this.input.driveInput();
      }
    }
    if (this.playerDriftOverride) input = { ...input, steer: 1, throttle: 1 };
    this.player.update(dt, input, events);
    // Rivals.
    for (let i = 0; i < 5; i++) {
      const car = this.cars[i];
      const aiInput = this.drivers[i].drive(dt, this.player.totalProgress, this.time);
      car.update(dt, aiInput, events);
    }
    // Car-vs-car bumps.
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        this.cars[i].collideWith(this.cars[j]);
      }
    }
    // Finish bookkeeping.
    for (const car of this.cars) {
      if (car.finished && car.finishTime === null) {
        car.finishTime = this.simTime - this.raceStartTime;
        this.finishOrder.push(car);
        if (car.isPlayer) {
          this.sound.fanfare();
          this.spawnConfetti();
        }
      }
    }
    // Final-lap banner when the player starts lap 3.
    if (this.player.lap === RACE.laps && !this.finalLapShown) {
      this.finalLapShown = true;
      this.banner = 'FINAL LAP';
      this.bannerTimer = 2.5;
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner = null;
    }
    if (this.player.finished) {
      // Let the rest of the field finish, then show the table.
      if (this.cars.every((c) => c.finished) || this.finishOrder.length >= 6) {
        this.phase = 'finished';
      }
    }
    // Fade old tire marks, age particles.
    for (const m of this.tireMarks) m.alpha -= dt * 0.08;
    this.tireMarks = this.tireMarks.filter((m) => m.alpha > 0.05);
    this.updateParticles(dt);
    // Sound follows the player.
    this.sound.update(this.player.speed, 560, this.player.drifting, true);
  }

  spawnParticle(kind, x, y) {
    this.particles.push({
      kind,
      x: x + (this.rng() - 0.5) * 8,
      y: y + (this.rng() - 0.5) * 8,
      vx: (this.rng() - 0.5) * 30,
      vy: -20 - this.rng() * 30,
      size: 5 + this.rng() * 7,
      life: 0.7 + this.rng() * 0.4,
      maxLife: 1.1,
      color: '#ffffff',
      rot: 0,
    });
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
  }

  spawnConfetti() {
    const colors = ['#ffb703', '#e63946', '#2a9d8f', '#2b7fff', '#f4a261', '#7b2cbf'];
    for (let i = 0; i < 180; i++) {
      this.particles.push({
        kind: 'confetti',
        // Wide spread so pieces fall visible around the results panel.
        x: this.player.x + (this.rng() - 0.5) * 900,
        y: this.player.y - 120 - this.rng() * 260,
        vx: (this.rng() - 0.5) * 60,
        vy: 40 + this.rng() * 80,
        size: 5,
        life: 2.5 + this.rng(),
        maxLife: 3.5,
        color: colors[i % colors.length],
        rot: this.rng() * Math.PI,
      });
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += dt * 3;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  frame(now) {
    const dt = Math.min(0.05, now - this.time);
    this.time = now;
    const click = this.input.consumeClick();
    if (click) this.onClick(click);
    if (!this.paused && !this.frozen) {
      this.tick(DT, null);
    }
    this.renderer.updateCamera(this.player, this.phase, dt, this.overview || this.phase === 'title');
    this.renderer.draw(this);
  }

  start() {
    const params = new URLSearchParams(window.location.search);
    this.shotMode = applyShot(this, params);
    if (this.shotMode) {
      // Frozen frame: snap the camera onto the staged state, render once.
      // (frozen, not paused: the PAUSED overlay must not appear.)
      this.frozen = true;
      this.renderer.updateCamera(this.player, this.phase, 5, this.overview);
      this.renderer.draw(this);
      return;
    }
    const loop = () => {
      const now = performance.now() / 1000;
      this.frame(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function formatGap(car, winnerTime) {
  if (winnerTime === null || winnerTime === undefined) return '—';
  if (car.finished) return `${(car.finishTime - winnerTime).toFixed(3)}s`;
  return 'DNF';
}

// Boot.
const canvas = document.getElementById('game');
const game = new Game(canvas);
game.start();
