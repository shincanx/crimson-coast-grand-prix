// Sunset Sprint — configuration: every tunable number of the game lives here.
// One job: constants. No logic, no rendering.

export const WORLD = {
  width: 3600,
  height: 2400,
  // Sea occupies the south edge of the world (below the coastal straight).
  seaTop: 2050,
  sandTop: 1980,
};

export const TRACK = {
  // Closed Catmull-Rom control points (world coords). The loop runs
  // clockwise: coastal straight -> fast right sweeper -> S-curve ->
  // top carousel -> cliff hairpin -> back to the start straight.
  // The list starts mid-straight so the start line (sample 0) and the
  // grid behind it both sit on the straight, pointing east.
  controlPoints: [
    [1300, 1920],
    [2100, 1880],
    [2650, 1720],
    [3050, 1400],
    [2900, 1000],
    [3150, 620],
    [2700, 380],
    [2000, 300],
    [1300, 380],
    [800, 600],
    [550, 950],
    [620, 1350],
    [420, 1650],
    [500, 1850],
  ],
  samplesPerSegment: 48,
  halfWidth: 58,
  curbWidth: 12,
};

export const RACE = {
  laps: 3,
  cars: 6,
  // km/h shown = speed (px/s) * this factor.
  kmhFactor: 0.55,
  countdownStepMs: 750,
  boostMax: 100,
  boostDrainPerSec: 55,
  boostGainPerDriftSec: 34,
};

export const CAR_PHYSICS = {
  accel: 430,
  brake: 760,
  reverseAccel: 260,
  maxSpeed: 560,
  maxReverse: 170,
  // Steering: radians per second at full lock, scaled by speed.
  steerRate: 2.9,
  // Lateral grip: how fast sideways velocity is killed (per second).
  gripNormal: 8.5,
  gripDrift: 2.1,
  driftSpeedMin: 250,
  // Off-track (runoff) penalty.
  offTrackGrip: 4.0,
  offTrackMaxSpeed: 250,
  radius: 17,
};

export const DRIVERS = [
  // The player always starts last (index 5) for overtake drama.
  { name: 'VEX', number: 3, color: '#e63946', dark: '#8f1d26', style: 'late-braker' },
  { name: 'MIRA', number: 12, color: '#2a9d8f', dark: '#14524b', style: 'smooth' },
  { name: 'JUNO', number: 27, color: '#f4a261', dark: '#9c5a1e', style: 'straight-fast' },
  { name: 'KIP', number: 44, color: '#e9c46a', dark: '#8a6d1f', style: 'erratic' },
  { name: 'SABLE', number: 88, color: '#7b2cbf', dark: '#43136e', style: 'balanced' },
  { name: 'YOU', number: 7, color: '#2b7fff', dark: '#123f8f', style: 'player' },
];

// AI driving styles: top-speed factor, cornering factor, braking
// eagerness (1 = brakes late), and how often the driver makes a mistake.
export const AI_STYLES = {
  'late-braker': { speed: 0.985, corner: 0.97, brake: 0.55, mistake: 0.012 },
  smooth: { speed: 0.965, corner: 1.0, brake: 0.8, mistake: 0.004 },
  'straight-fast': { speed: 1.0, corner: 0.9, brake: 0.85, mistake: 0.008 },
  erratic: { speed: 0.96, corner: 0.94, brake: 0.7, mistake: 0.05 },
  balanced: { speed: 0.975, corner: 0.98, brake: 0.75, mistake: 0.006 },
  player: { speed: 1.0, corner: 1.0, brake: 0.7, mistake: 0.0 },
};

export const COLORS = {
  grassA: '#3f7a3a',
  grassB: '#356b31',
  sand: '#e8c97a',
  seaDeep: '#123f6e',
  seaShallow: '#1d6f9e',
  asphalt: '#3d3d46',
  asphaltEdge: '#2c2c33',
  curbRed: '#d7263d',
  curbWhite: '#f5f1e6',
  lineWhite: '#f5f1e6',
  hudPanel: 'rgba(12, 16, 28, 0.72)',
  hudText: '#ffffff',
  hudAccent: '#ffb703',
};
