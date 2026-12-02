// Rendering: everything the player sees, drawn on one canvas.
// World (sea, sand, grass, track, curbs, start line, decorations),
// cars with distinct silhouettes, particles, and the full HUD
// (lap, position, speed, boost, minimap, countdown lights, results).
import { TRACK, COLORS, RACE, WORLD } from './config.js';
import { clamp, lerp } from './rng.js';

const W = 1280;
const H = 720;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camX = WORLD.width / 2;
    this.camY = WORLD.height / 2;
    this.zoom = 0.3;
  }

  // Camera: follows the player with a speed lead; overview for title/cover.
  updateCamera(player, phase, dt, overview) {
    if (overview) {
      this.camX = lerp(this.camX, WORLD.width / 2, 1 - Math.exp(-2 * dt));
      this.camY = lerp(this.camY, WORLD.height / 2, 1 - Math.exp(-2 * dt));
      this.zoom = lerp(this.zoom, 0.29, 1 - Math.exp(-2 * dt));
      return;
    }
    const lead = 0.35;
    const tx = player.x + player.vx * lead;
    const ty = player.y + player.vy * lead;
    const k = 1 - Math.exp(-6 * dt);
    this.camX = lerp(this.camX, tx, k);
    this.camY = lerp(this.camY, ty, k);
    const speedF = clamp(Math.abs(player.speed) / 560, 0, 1);
    const targetZoom = 0.98 - speedF * 0.16;
    this.zoom = lerp(this.zoom, targetZoom, 1 - Math.exp(-3 * dt));
  }

  draw(game) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    const z = this.zoom;
    ctx.translate(W / 2, H / 2);
    ctx.scale(z, z);
    ctx.translate(-this.camX, -this.camY);
    this.drawWorld(ctx, game);
    this.drawTireMarks(ctx, game);
    this.drawParticles(ctx, game, false);
    this.drawCars(ctx, game);
    this.drawParticles(ctx, game, true);
    ctx.restore();
    if (game.phase !== 'title') this.drawSpeedLines(ctx, game);
    this.drawHud(ctx, game);
    if (game.phase === 'title') this.drawTitle(ctx, game);
    if (game.phase === 'finished') this.drawResults(ctx, game);
    if (game.paused) this.drawPaused(ctx);
  }

  drawWorld(ctx, game) {
    const track = game.track;
    // Grass base.
    ctx.fillStyle = COLORS.grassA;
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    // Mown patches.
    ctx.fillStyle = COLORS.grassB;
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(200 + i * 420, 300 + ((i * 733) % 1600), 420, 260);
    }
    // Sand strip along the coast.
    ctx.fillStyle = COLORS.sand;
    ctx.fillRect(0, WORLD.sandTop, WORLD.width, WORLD.height - WORLD.sandTop);
    // Sea.
    const sea = ctx.createLinearGradient(0, WORLD.seaTop, 0, WORLD.height);
    sea.addColorStop(0, COLORS.seaShallow);
    sea.addColorStop(1, COLORS.seaDeep);
    ctx.fillStyle = sea;
    ctx.fillRect(0, WORLD.seaTop, WORLD.width, WORLD.height - WORLD.seaTop);
    // Wave lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 3;
    const t = game.time;
    for (let i = 0; i < 10; i++) {
      const y = WORLD.seaTop + 40 + i * 32;
      ctx.beginPath();
      for (let x = 0; x <= WORLD.width; x += 90) {
        const yy = y + Math.sin(x * 0.008 + t * 1.4 + i * 1.7) * 5;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    // Buoys.
    for (const b of track.decor.buoys) {
      const bob = Math.sin(t * 1.2 + b.phase) * 3;
      ctx.fillStyle = '#ff5d8f';
      ctx.beginPath();
      ctx.arc(b.x, b.y + bob, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(b.x - 1.5, b.y + bob - 10, 3, 8);
    }
    // Trees.
    for (const tr of track.decor.trees) {
      ctx.fillStyle = '#2c5a26';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3f7a34';
      ctx.beginPath();
      ctx.arc(tr.x - tr.r * 0.25, tr.y - tr.r * 0.25, tr.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    // Grandstands north of the start straight.
    for (const s of track.decor.stands) {
      ctx.fillStyle = '#8d99ae';
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.fillStyle = '#e63946';
      ctx.fillRect(s.x, s.y, s.w, 10);
      ctx.fillStyle = '#2b2d42';
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(s.x + 14 + i * 58, s.y + 16, 40, 8);
      }
    }
    // --- The track itself ---
    const pts = track.samples;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };
    // Asphalt.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = COLORS.asphalt;
    ctx.lineWidth = TRACK.halfWidth * 2;
    ctx.stroke();
    // Edge lines.
    path();
    ctx.strokeStyle = COLORS.lineWhite;
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 22]);
    ctx.stroke();
    ctx.setLineDash([]);
    // Red/white curbs where the road bends hard.
    for (let i = 0; i < track.count; i += 2) {
      if (track.cornerSpeed[i] > 430) continue;
      const p = pts[i];
      const q = pts[(i + 1) % track.count];
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const red = Math.floor(i / 4) % 2 === 0;
      ctx.strokeStyle = red ? COLORS.curbRed : COLORS.curbWhite;
      ctx.lineWidth = TRACK.curbWidth;
      ctx.beginPath();
      ctx.moveTo(p[0] + nx * (TRACK.halfWidth + 4), p[1] + ny * (TRACK.halfWidth + 4));
      ctx.lineTo(q[0] + nx * (TRACK.halfWidth + 4), q[1] + ny * (TRACK.halfWidth + 4));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p[0] - nx * (TRACK.halfWidth + 4), p[1] - ny * (TRACK.halfWidth + 4));
      ctx.lineTo(q[0] - nx * (TRACK.halfWidth + 4), q[1] - ny * (TRACK.halfWidth + 4));
      ctx.stroke();
    }
    // Start/finish chequered line.
    this.drawStartLine(ctx, track);
  }

  drawStartLine(ctx, track) {
    const [cx, cy] = track.pointAt(0);
    const [tx, ty] = track.tangentAt(0);
    const nx = -ty;
    const ny = tx;
    const rows = 2;
    const cols = 10;
    const cellW = (TRACK.halfWidth * 2) / cols;
    const cellH = 14;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const even = (r + c) % 2 === 0;
        ctx.fillStyle = even ? '#111' : '#fff';
        const lx = cx + nx * (-TRACK.halfWidth + c * cellW) + tx * (r * cellH - 7);
        const ly = cy + ny * (-TRACK.halfWidth + c * cellW) + ty * (r * cellH - 7);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(Math.atan2(ty, tx));
        ctx.fillRect(0, 0, cellW + 1, cellH + 1);
        ctx.restore();
      }
    }
  }

  drawTireMarks(ctx, game) {
    ctx.strokeStyle = 'rgba(20, 18, 22, 0.5)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const m of game.tireMarks) {
      ctx.globalAlpha = Math.min(0.55, m.alpha);
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x + Math.cos(m.angle) * 14, m.y + Math.sin(m.angle) * 14);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawParticles(ctx, game, front) {
    for (const p of game.particles) {
      if ((p.kind === 'confetti') !== front) continue;
      if (p.kind === 'smoke') {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * 0.4;
        ctx.fillStyle = '#dddddd';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - p.life / p.maxLife), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * 0.55;
        ctx.fillStyle = '#c9a86a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.globalAlpha = Math.min(1, p.life);
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-4, -2.5, 8, 5);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawCars(ctx, game) {
    // Back markers first so the leader draws on top.
    const ordered = [...game.cars].sort((a, b) => a.totalProgress - b.totalProgress);
    for (const car of ordered) this.drawCar(ctx, car, game.time);
  }

  drawCar(ctx, car, time) {
    const d = car.driver;
    ctx.save();
    ctx.translate(car.x, car.y);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 20, 11, car.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);
    // Body: a long nose, a cabin, a rear wing — one silhouette per car.
    ctx.fillStyle = d.dark;
    ctx.beginPath();
    ctx.roundRect(-19, -9, 38, 18, 5);
    ctx.fill();
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.roundRect(-17, -8, 34, 16, 5);
    ctx.fill();
    // Nose stripe (player: white centre stripe, rivals: dark).
    ctx.fillStyle = car.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.25)';
    ctx.fillRect(6, -2.5, 11, 5);
    // Cabin / windshield.
    ctx.fillStyle = '#101418';
    ctx.beginPath();
    ctx.roundRect(-4, -6, 10, 12, 3);
    ctx.fill();
    // Rear wing.
    ctx.fillStyle = d.dark;
    ctx.fillRect(-19, -11, 4, 22);
    // Number on the roof.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(d.number), -1, 0.5);
    // Drift smoke puffs trail behind a sliding car.
    ctx.restore();
    // Player marker: a small white ring so YOU is findable at a glance.
    if (car.isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + Math.sin(time * 5) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawSpeedLines(ctx, game) {
    const player = game.player;
    if (game.phase !== 'racing' || Math.abs(player.speed) < 400) return;
    const f = (Math.abs(player.speed) - 400) / 160;
    const n = Math.floor(4 + f * 8);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    // Streaks only at the left/right screen edges, so they read as motion
    // instead of scratches across the road.
    for (let i = 0; i < n; i++) {
      const seed = (i * 7919 + Math.floor(game.time * 24) * 131) % 1000;
      const y = (seed * 37) % H;
      const leftSide = seed % 2 === 0;
      const x = leftSide ? (seed * 13) % 150 : W - ((seed * 13) % 150);
      const len = 30 + f * 50;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (leftSide ? len : -len), y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- HUD (screen space) ----------
  panel(ctx, x, y, w, h) {
    ctx.fillStyle = COLORS.hudPanel;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
  }

  drawHud(ctx, game) {
    const player = game.player;
    if (game.phase === 'title') return;
    const pos = game.positionOf(player);
    // Lap + position, top-left.
    this.panel(ctx, 18, 16, 208, 86);
    ctx.fillStyle = COLORS.hudText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(player.lap, RACE.laps)}/${RACE.laps}`, 32, 50);
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = COLORS.hudAccent;
    ctx.fillText(`P${pos} / ${game.cars.length}`, 32, 82);
    // Sector name under it.
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(game.track.sectorName(player.s), 32, 122);
    // Speed + boost, top-right.
    this.panel(ctx, W - 226, 16, 208, 86);
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${player.kmh}`, W - 66, 54);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('km/h', W - 32, 54);
    // Boost meter.
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.roundRect(W - 208, 70, 172, 12, 6);
    ctx.fill();
    ctx.fillStyle = player.boosting ? '#ff5d8f' : '#00c2a8';
    const bw = 172 * (player.boost / RACE.boostMax);
    if (bw > 2) {
      ctx.beginPath();
      ctx.roundRect(W - 208, 70, bw, 12, 6);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('BOOST — SPACE', W - 208, 66);
    // Minimap, bottom-right.
    this.drawMinimap(ctx, game);
    // Controls hint, bottom-left.
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Arrows / WASD drive · SPACE boost · R restart · P pause · M mute', 18, H - 16);
    // Countdown lights / messages, top-centre.
    this.drawMessages(ctx, game);
    // Wrong way warning.
    if (player.wrongWay && game.phase === 'racing') {
      ctx.fillStyle = '#ff3b30';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚠ WRONG WAY — TURN AROUND', W / 2, 200);
    }
  }

  drawMinimap(ctx, game) {
    const mw = 230;
    const mh = 148;
    const mx = W - mw - 18;
    const my = H - mh - 18;
    this.panel(ctx, mx, my, mw, mh);
    const sx = mw / WORLD.width;
    const sy = mh / WORLD.height;
    const s = Math.min(sx, sy) * 0.94;
    const ox = mx + (mw - WORLD.width * s) / 2;
    const oy = my + (mh - WORLD.height * s) / 2;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(s, s);
    ctx.strokeStyle = '#8d99ae';
    ctx.lineWidth = 14 / s;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const pts = game.track.samples;
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 4; i < pts.length; i += 4) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#f5f1e6';
    ctx.lineWidth = 2 / s;
    ctx.stroke();
    // Start line tick.
    const [sx0, sy0] = game.track.pointAt(0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(sx0 - 8, sy0 - 8, 16, 16);
    for (const car of game.cars) {
      ctx.fillStyle = car.driver.color;
      ctx.beginPath();
      ctx.arc(car.x, car.y, car.isPlayer ? 16 : 10, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawMessages(ctx, game) {
    const cx = W / 2;
    ctx.textAlign = 'center';
    if (game.phase === 'countdown') {
      const step = game.countdownStep; // 3, 2, 1, 0 = GO
      const lit = step === 0 ? 3 : 4 - step; // lights accumulate: 3->1, 2->2, 1->3
      const r = 26;
      const gap = 64;
      const x0 = cx - gap;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < lit ? (step === 0 ? '#35d461' : '#ff3b30') : 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.arc(x0 + i * gap, 56, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.fillStyle = COLORS.hudText;
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(step === 0 ? 'GO!' : `${step}`, cx, 116);
    }
    if (game.phase === 'racing' && game.banner) {
      ctx.fillStyle = COLORS.hudAccent;
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(game.banner, cx, 60);
    }
    if (game.phase === 'finished') {
      ctx.fillStyle = '#7CFC9A';
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText('🏁 FINISH!', cx, 64);
    }
  }

  drawTitle(ctx, game) {
    ctx.fillStyle = 'rgba(8, 12, 24, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb703';
    ctx.font = 'bold 76px system-ui, sans-serif';
    ctx.fillText('SUNSET SPRINT', W / 2, 210);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('CRIMSON COAST GRAND PRIX', W / 2, 258);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('6 cars · 3 laps · drift to charge your boost · beat the sunset', W / 2, 300);
    // START button (clickable; Enter works too).
    const bx = W / 2 - 130;
    const by = 350;
    const hover = game.input.mouseX >= bx && game.input.mouseX <= bx + 260
      && game.input.mouseY >= by && game.input.mouseY <= by + 64;
    ctx.fillStyle = hover ? '#ff8f00' : '#ffb703';
    ctx.beginPath();
    ctx.roundRect(bx, by, 260, 64, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1a2e';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText('▶  START RACE', W / 2, by + 42);
    game.startButton = { x: bx, y: by, w: 260, h: 64 };
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD — drive · SPACE — boost · R — restart · P — pause · M — mute', W / 2, 470);
    ctx.fillText('Brake early into the hairpin. The pack stays close — out-drive them.', W / 2, 500);
  }

  drawResults(ctx, game) {
    ctx.fillStyle = 'rgba(8, 12, 24, 0.6)';
    ctx.fillRect(0, 0, W, H);
    const pw = 620;
    const ph = 420;
    const px = (W - pw) / 2;
    const py = 120;
    this.panel(ctx, px, py, pw, ph);
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('RACE RESULTS — CRIMSON COAST', W / 2, py + 46);
    const rows = game.results();
    ctx.font = '19px system-ui, sans-serif';
    rows.forEach((row, i) => {
      const y = py + 92 + i * 48;
      if (i === 0) {
        ctx.fillStyle = 'rgba(255,183,3,0.25)';
        ctx.fillRect(px + 16, y - 28, pw - 32, 40);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = row.isPlayer ? '#ffb703' : '#ffffff';
      ctx.fillText(`${i + 1}.  #${row.number}  ${row.name}`, px + 36, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(row.timeText, px + pw - 36, y);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Press R to race again', W / 2, py + ph - 22);
  }

  drawPaused(ctx) {
    ctx.fillStyle = 'rgba(8, 12, 24, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('Press P to resume · R to restart', W / 2, H / 2 + 40);
  }
}
