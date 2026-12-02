// Screenshot staging: with ?shot=N in the URL the game fast-forwards a
// deterministic, seeded race (the player is autopiloted) to a chosen
// moment, then freezes — so every screenshot is a real render of the
// game's own code, never edited or borrowed.
//   ?shot=1  start grid, overview camera, start lights on
//   ?shot=2  lap 2, mid-pack through the cliff hairpin, drifting
//   ?shot=3  lap 3, coastal straight, FINAL LAP, flat out
//   ?shot=4  finish line crossed, results table + confetti
import { makeRng } from './rng.js';
import { AI_STYLES } from './config.js';

export function applyShot(game, params) {
  const shot = Number(params.get('shot') || 0);
  if (!shot) return false;
  const seed = Number(params.get('seed') || 777);
  game.rng = makeRng(seed);
  game.autopilot = true;
  game.startRace();
  // The autopiloted player uses a mid-pack style so the screenshots show
  // a real fight, not a lonely leader.
  if (shot !== 1) game.drivers[5].style = AI_STYLES.balanced;
  const dt = 1 / 60;
  if (shot === 1) {
    // Grid formed, countdown lights on (showing "2"), overview camera.
    game.phase = 'countdown';
    game.countdownStep = 2;
    game.countdownTimer = 0.4;
    game.overview = true;
    return true;
  }
  if (shot === 2) {
    // Fast-forward until the player is on lap 2 in the hairpin sector
    // (progress fraction 0.68..0.86) and mid-pack.
    fastForward(game, dt, (g) => {
      const f = g.player.totalProgress / g.track.length;
      const lap = Math.floor(f) + 1;
      const frac = f - Math.floor(f);
      return lap === 2 && frac > 0.68 && frac < 0.86;
    });
    // Force a visible drift: hard steering at speed for a few ticks.
    game.playerDriftOverride = 1;
    for (let i = 0; i < 22; i++) game.tick(dt, { steer: 1, throttle: 1, brake: false, boost: false });
    game.playerDriftOverride = 0;
    game.overview = false;
    return true;
  }
  if (shot === 3) {
    // Fast-forward until lap 3 on the coastal straight (fraction < 0.2).
    fastForward(game, dt, (g) => {
      const f = g.player.totalProgress / g.track.length;
      const lap = Math.floor(f) + 1;
      const frac = f - Math.floor(f);
      return lap === 3 && frac < 0.18;
    });
    game.banner = 'FINAL LAP';
    game.bannerTimer = 99;
    game.overview = false;
    return true;
  }
  if (shot === 4) {
    // A slightly quicker autopilot for the finish shot, so YOU lands
    // mid-pack in the table instead of last.
    game.drivers[5].style = AI_STYLES['late-braker'];
    // Fast-forward until the player crosses the line, then a beat more
    // so the results table and confetti are on screen.
    fastForward(game, dt, (g) => g.phase === 'finished');
    for (let i = 0; i < 90; i++) game.tick(dt, { steer: 0, throttle: 0, brake: false, boost: false });
    // Fresh confetti for the frozen frame (the race's own burst has faded
    // by the time the last car crosses the line).
    game.spawnConfetti();
    game.overview = false;
    return true;
  }
  return false;
}

// Run the simulation at fixed steps until `done` or the tick budget ends.
function fastForward(game, dt, done) {
  const maxTicks = 60 * 240; // at most 4 simulated minutes
  for (let i = 0; i < maxTicks; i++) {
    if (done(game)) break;
    game.tick(dt, null); // null input = autopilot drives the player
  }
}
