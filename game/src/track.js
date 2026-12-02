// Track geometry: a closed Catmull-Rom spline through the control points,
// sampled into a dense polyline with arc-length lookup. Also owns the
// decorations (trees, stands, buoys) placed beside the road.
import { TRACK, WORLD } from './config.js';
import { makeRng, clamp } from './rng.js';

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    const pts = TRACK.controlPoints;
    const n = pts.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      for (let k = 0; k < TRACK.samplesPerSegment; k++) {
        raw.push(catmullRom(p0, p1, p2, p3, k / TRACK.samplesPerSegment));
      }
    }
    // Cumulative arc length per sample.
    this.samples = raw;
    this.cum = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1];
      const b = raw[i % raw.length];
      this.cum.push(this.cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = this.cum[raw.length];
    this.count = raw.length;

    // Corner speed per sample: from local curvature, so AI and the racing
    // line know where to brake. v = sqrt(lateralAccel / curvature).
    this.cornerSpeed = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const a = raw[(i - 6 + this.count) % this.count];
      const b = raw[(i + 6) % this.count];
      const chord = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const mid = raw[i];
      const d = Math.abs((b[0] - a[0]) * (a[1] - mid[1]) - (a[0] - mid[0]) * (b[1] - a[1])) / chord;
      const sagitta = Math.max(d, 0.001);
      const radius = (chord * chord) / (8 * sagitta);
      const v = Math.sqrt(520 * Math.max(radius, 60));
      this.cornerSpeed[i] = clamp(v, 210, 620);
    }

    this.decor = this.buildDecor();
  }

  // Distance -> sample index (with fractional part for interpolation).
  indexAt(s) {
    const L = this.length;
    let d = ((s % L) + L) % L;
    // Binary search on cum[].
    let lo = 0;
    let hi = this.count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const i0 = Math.max(lo - 1, 0);
    const seg = this.cum[i0 + 1] - this.cum[i0] || 1;
    const frac = (d - this.cum[i0]) / seg;
    return { i0, frac };
  }

  pointAt(s) {
    const { i0, frac } = this.indexAt(s);
    const a = this.samples[i0];
    const b = this.samples[(i0 + 1) % this.count];
    return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
  }

  tangentAt(s) {
    const { i0 } = this.indexAt(s);
    const a = this.samples[i0];
    const b = this.samples[(i0 + 1) % this.count];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  }

  angleAt(s) {
    const t = this.tangentAt(s);
    return Math.atan2(t[1], t[0]);
  }

  cornerSpeedAt(s) {
    const { i0 } = this.indexAt(s);
    return this.cornerSpeed[i0];
  }

  // Nearest sample index to (x, y), searching a window around a hint index.
  // Returns { index, dist } with dist = distance to the centreline.
  nearest(x, y, hintIndex) {
    const n = this.count;
    let best = -1;
    let bestD = Infinity;
    const span = 90;
    for (let k = -span; k <= span; k++) {
      const i = (((hintIndex + k) % n) + n) % n;
      const p = this.samples[i];
      const dx = p[0] - x;
      const dy = p[1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { index: best, dist: Math.sqrt(bestD) };
  }

  // Signed lateral offset of (x, y) from the centreline: + = left of travel.
  lateral(x, y, s) {
    const [cx, cy] = this.pointAt(s);
    const [tx, ty] = this.tangentAt(s);
    return (x - cx) * -ty + (y - cy) * tx;
  }

  // Which named sector is distance s in? Used for the HUD sector label.
  sectorName(s) {
    const f = (((s % this.length) + this.length) % this.length) / this.length;
    if (f < 0.2) return 'COAST STRAIGHT';
    if (f < 0.34) return 'SUNSET SWEEPER';
    if (f < 0.5) return 'S-CURVE';
    if (f < 0.68) return 'CAROUSEL';
    if (f < 0.86) return 'CLIFF HAIRPIN';
    return 'COAST STRAIGHT';
  }

  buildDecor() {
    const rng = makeRng(20261202);
    const trees = [];
    const stands = [];
    const buoys = [];
    // Scatter trees on grass, away from the road and off the sea/sand.
    let tries = 0;
    while (trees.length < 90 && tries < 3000) {
      tries++;
      const x = 120 + rng() * (WORLD.width - 240);
      const y = 120 + rng() * (WORLD.height - 240);
      if (y > WORLD.sandTop - 40) continue;
      const near = this.nearest(x, y, 0);
      if (near.dist < TRACK.halfWidth + 70) continue;
      trees.push({ x, y, r: 9 + rng() * 9, hue: rng() });
    }
    // Grandstands on the outside of the start straight (north side).
    for (let i = 0; i < 4; i++) {
      stands.push({ x: 700 + i * 420, y: 1690, w: 300, h: 46 });
    }
    // Buoys bobbing in the sea.
    for (let i = 0; i < 14; i++) {
      buoys.push({ x: 200 + i * 240 + rng() * 60, y: 2160 + rng() * 150, phase: rng() * 6.28 });
    }
    return { trees, stands, buoys };
  }
}
