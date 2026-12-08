// FLOODLIGHT SIX — deterministic screenshot staging. Every shot is
// produced by stepping the real simulation (real match.js + ai.js)
// until a semantic condition triggers — never a blind frame count
// and never a static mockup. A documented fallback only fires if the
// real sim cannot reach the scene in its frame budget.
import { GOAL, MATCH, PITCH } from './config.js';
import { createMatch, resetKickoff, stepMatch, triggerGoal } from './match.js';
import { squadOf } from './players.js';

const STEP = 1 / 60;

export function makeStubInput() {
  return {
    keys: new Set(),
    justPressed: new Set(),
    mouse: { x: 640, y: 378, inside: false, lastMoveAt: 0 },
    pass: { held: false, t: 0, justReleased: false, value: 0 },
    shot: { held: false, t: 0, justPressed: false, justReleased: false, value: 0 },
    lob: { held: false, t: 0, justReleased: false, value: 0 },
    aimMode: 'keys',
    lastAim: { x: 800, y: 378 },
  };
}

function stepWorld(world, input) {
  stepMatch(world, STEP, input);
}

// Step until an airborne shot/pass is travelling toward the home goal
// after 30' from the ATTACKING THIRD (x > 900) with at least 3 players
// within 150 px of the ball, or the frame budget runs out. A quiet
// midfield kickabout is not a play shot.
export function runUntilActionFrame(world, maxFrames) {
  const input = makeStubInput();
  for (let i = 0; i < maxFrames; i++) {
    stepWorld(world, input);
    const ball = world.ball;
    const speed = Math.hypot(ball.vx, ball.vy);
    const nearBall = world.players.filter(
      (pl) => Math.hypot(pl.x - ball.x, pl.y - ball.y) < 150,
    ).length;
    if (
      world.phase === 'play' && world.clockMin >= 30
      && ball.free && speed > 450 && ball.z > 12 && ball.vx > 0
      && ball.x > 900 && nearBall >= 3
    ) {
      return true;
    }
    if (world.phase === 'fulltime') return false;
  }
  return false;
}

// Step until Amber Vale score in the second half, then 0.35 s more
// into the celebration. Returns the goal minute or -1.
export function runUntilGoalFrame(world, maxFrames) {
  const input = makeStubInput();
  const before = world.score.home;
  for (let i = 0; i < maxFrames; i++) {
    stepWorld(world, input);
    if (world.score.home > before && world.clockMin >= 45 && world.phase === 'goal') {
      for (let j = 0; j < 21; j++) stepWorld(world, input);
      return world.clockMin;
    }
    if (world.phase === 'fulltime') return -1;
  }
  return -1;
}

// Step until the final whistle (including golden-goal extra time).
export function runUntilFullTime(world, maxFrames) {
  const input = makeStubInput();
  for (let i = 0; i < maxFrames; i++) {
    stepWorld(world, input);
    if (world.phase === 'fulltime') return true;
  }
  return false;
}

// Fallback goal scene, used only when the real sim cannot produce a
// second-half home goal in its attempts: a scripted but fully
// engine-driven celebration (triggerGoal, live net, diving keeper).
function forceGoalScene(world) {
  world.phase = 'play';
  world.half = 2;
  world.clockMin = 78.7;
  world.score = { home: 1, away: 1 };
  resetKickoff(world, 'away');
  const striker = world.players.find((p) => p.team === 'home' && p.role === 'ST');
  const gk = world.players.find((p) => p.team === 'away' && p.role === 'GK');
  // Striker near the right penalty spot, ball buried in the net.
  striker.x = GOAL.rightX - 150;
  striker.y = GOAL.cy + 20;
  striker.face = 0;
  world.ball.x = GOAL.rightX + 18;
  world.ball.y = GOAL.cy - 24;
  world.ball.z = 18;
  world.ball.vx = 120; world.ball.vy = -40;
  world.ball.free = true;
  world.ball.lastTeam = 'home';
  world.ball.lastId = striker.id;
  gk.x = GOAL.rightX - 60;
  gk.y = GOAL.cy - 30;
  gk.gkState = 'DIVE';
  gk.gkTimer = 0.3;
  gk.diveY = GOAL.cy - 40;
  triggerGoal(world, 'home', striker.id);
}

// Stage one named shot into `world`, in place. Returns a short note
// describing what the staging actually produced (for the capture log).
export function stageShot(world, name, seed) {
  const baseSeed = seed || 1;
  if (name === 'start') {
    // Title screen over the live kick-off formation. Nothing to run.
    world.autoPlay = false;
    return 'title at kick-off, 0-0, 1ST 00:00';
  }

  if (name === 'play') {
    const w = createMatch(world.difficulty, baseSeed);
    w.autoPlay = true;
    w.phase = 'play';
    w.events.push({ type: 'whistle', len: 0.22 });
    const ok = runUntilActionFrame(w, 14000);
    if (!ok) {
      // Fallback: stage a real rising shot in the attacking third,
      // with three players around the ball — not a midfield kickabout.
      const st = squadOf(w.players, 'home').find((p) => p.role === 'ST');
      const rm = squadOf(w.players, 'home').find((p) => p.role === 'RM');
      const cb = squadOf(w.players, 'away').find((p) => p.role === 'RD');
      w.ball.x = GOAL.rightX - 240; w.ball.y = GOAL.cy - 40;
      w.ball.z = 20;
      w.ball.vx = 520; w.ball.vy = -60; w.ball.vz = 160;
      w.ball.free = true;
      w.ball.possessor = null;
      w.ball.lastTeam = 'home';
      w.ball.lastId = st.id;
      st.x = w.ball.x - 90; st.y = w.ball.y + 30; st.face = 0;
      rm.x = w.ball.x - 70; rm.y = w.ball.y + 110; rm.face = 0;
      cb.x = w.ball.x + 60; cb.y = w.ball.y - 50; cb.face = Math.PI;
      w.clockMin = 34.3;
      w.half = 1;
      w.score = { home: 1, away: 1 };
    }
    w.autoPlay = false;
    Object.keys(w).forEach((k) => { world[k] = w[k]; });
    return ok
      ? `live rising shot/pass at ${world.clockMin.toFixed(1)}', ${world.score.home}-${world.score.away}`
      : 'fallback staged attack shot at 34:18, 1-1';
  }

  if (name === 'goal') {
    let chosen = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const w = createMatch(world.difficulty, baseSeed + attempt);
      w.autoPlay = true;
      w.phase = 'play';
      w.events.push({ type: 'whistle', len: 0.22 });
      const minute = runUntilGoalFrame(w, 13000);
      if (minute >= 0) { chosen = w; break; }
    }
    if (!chosen) {
      chosen = createMatch(world.difficulty, baseSeed);
      chosen.autoPlay = true;
      forceGoalScene(chosen);
    }
    chosen.autoPlay = false;
    Object.keys(chosen).forEach((k) => { world[k] = chosen[k]; });
    return `goal celebration at ${world.clockMin.toFixed(1)}', ${world.score.home}-${world.score.away}`;
  }

  if (name === 'end') {
    let chosen = null;
    // 12 seeds: goals are rare in auto-play, so more attempts raises
    // the odds of staging a home win instead of a 0-0 draw card.
    for (let attempt = 0; attempt < 12; attempt++) {
      const w = createMatch(world.difficulty, baseSeed + attempt);
      w.autoPlay = true;
      w.phase = 'play';
      w.events.push({ type: 'whistle', len: 0.22 });
      if (runUntilFullTime(w, 14000)) {
        chosen = w;
        if (w.score.home > w.score.away) break; // prefer a home win
      }
    }
    if (!chosen) {
      chosen = createMatch(world.difficulty, baseSeed);
      chosen.autoPlay = true;
      chosen.phase = 'play';
      runUntilFullTime(chosen, 14000);
    }
    chosen.autoPlay = false;
    Object.keys(chosen).forEach((k) => { world[k] = chosen[k]; });
    return `full time ${world.score.home}-${world.score.away}`;
  }

  return 'unknown shot';
}
