// FLOODLIGHT SIX — match state machine: title / play / goal /
// halftime / extra time / full time, the accelerated broadcast clock,
// restarts, set pieces, crowd state, and all match telemetry.
// The match owns one `world` object; every other module reads it.
import { DIFFICULTY, GOAL, MATCH, PITCH, clamp, createRng, dist, lerp } from './config.js';
import { bounceOffBar, checkGoalLine, createBall, createNet, netImpulse, stepBall, stepNetMesh } from './ball.js';
import { attemptTackle, coupleBall, createSquads, executeLob, executePass, executeShot, gkOf, squadOf, stepPlayers, switchPlayer } from './players.js';
import { predictGoalCrossing, stepGoalkeeper } from './goalkeeper.js';
import { stepTeamAI } from './ai.js';
import { pollAim } from './input.js';

export function createMatch(difficulty, seed) {
  const world = {
    difficulty: difficulty || 'CLUB',
    rng: createRng(seed || 1),
    phase: 'title',
    paused: false,
    half: 1,
    clockMin: 0,
    et: false,
    score: { home: 0, away: 0 },
    scorers: [],
    ball: createBall(),
    players: createSquads(),
    nets: { left: createNet('left'), right: createNet('right') },
    controlledId: null,
    receiverId: null,
    receiverLockT: 0,
    chaser: { home: null, away: null },
    inNet: null,
    secondPresser: null,
    secondManPress: false,
    possessionSec: { home: 0, away: 0 },
    stats: {
      shots: { home: 0, away: 0 },
      onTarget: { home: 0, away: 0 },
      passes: { home: 0, away: 0 },
      passesDone: { home: 0, away: 0 },
      tackles: { home: 0, away: 0 },
    },
    crowd: { level: 0.3, confetti: [], flashes: [], flashT: 0 },
    setPiece: null,
    goalTimer: 0,
    goalInfo: null,
    halftimeTimer: 0,
    aiTimer: 0,
    pinT: 0,
    events: [],
    autoPlay: false,
    lastShot: null,
    winner: null,
    kickoffTeam: 'home',
  };
  resetKickoff(world, 'home');
  const st = world.players.find((p) => p.team === 'home' && p.role === 'ST');
  if (st) { st.controlled = true; world.controlledId = st.id; }
  return world;
}

export function startMatch(world) {
  if (world.phase !== 'title') return;
  world.phase = 'play';
  world.events.push({ type: 'whistle', len: 0.22 });
}

export function resetMatch(world) {
  const fresh = createMatch(world.difficulty, 1);
  fresh.autoPlay = world.autoPlay;
  Object.keys(fresh).forEach((k) => { world[k] = fresh[k]; });
}

// Kick-off reset: formation positions, ball on the spot with the
// kicking striker, control back to the home striker.
export function resetKickoff(world, team) {
  world.kickoffTeam = team;
  const ball = world.ball;
  ball.x = PITCH.cx; ball.y = PITCH.cy; ball.z = 0;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.spin = 0;
  ball.trail.length = 0;
  ball.lastTeam = team;
  world.receiverId = null;
  world.receiverLockT = 0;
  world.setPiece = null;
  world.lastShot = null;
  for (const p of world.players) {
    p.vx = 0; p.vy = 0; p.stun = 0; p.lungeT = 0; p.lungeCd = 0;
    p.kickCd = 0; p.gkState = 'POSITION'; p.gkTimer = 0; p.holdT = 0;
    p.controlled = false;
    const dir = p.team === 'home' ? 1 : -1;
    if (p.role === 'GK') {
      p.x = p.team === 'home' ? PITCH.x0 + 34 : PITCH.x1 - 34;
      p.y = PITCH.cy;
    } else if (p.role === 'ST') {
      const kicking = p.team === team;
      p.x = PITCH.cx + (kicking ? -dir * 24 : dir * 64);
      p.y = PITCH.cy + (kicking ? 0 : (p.team === 'home' ? -30 : 30));
    } else {
      const f = { LD: [0.16, 0.31], RD: [0.16, 0.69], LM: [0.32, 0.21], RM: [0.32, 0.79] }[p.role];
      const hx = f[0] + 0.34 * 0.5;
      p.x = p.team === 'home' ? PITCH.x0 + hx * PITCH.w : PITCH.x1 - hx * PITCH.w;
      p.y = PITCH.y0 + f[1] * PITCH.h;
    }
    p.tx = p.x; p.ty = p.y;
    p.face = dir === 1 ? 0 : Math.PI;
  }
  const striker = world.players.find((p) => p.team === team && p.role === 'ST');
  if (striker) {
    ball.possessor = striker;
    ball.free = false;
    ball.x = striker.x + Math.cos(striker.face) * 17;
    ball.y = striker.y + Math.sin(striker.face) * 17;
  }
  const homeSt = world.players.find((p) => p.team === 'home' && p.role === 'ST');
  if (homeSt) { homeSt.controlled = true; world.controlledId = homeSt.id; }
}

export function formatClock(world) {
  if (world.phase === 'fulltime') {
    return { period: world.winner === 'DRAW' ? 'FT DRAW' : 'FT', text: '90:00' };
  }
  const mins = Math.floor(world.clockMin);
  const secs = Math.floor((world.clockMin - mins) * 60);
  const text = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  if (world.et) return { period: 'ET', text };
  return { period: world.half === 1 ? '1ST' : '2ND', text };
}

// One fixed step of the whole match.
export function stepMatch(world, dt, input) {
  // Global keys work in every phase.
  if (input.justPressed.has('KeyP') || input.justPressed.has('Escape')) {
    if (world.phase === 'play' || world.paused) world.paused = !world.paused;
  }
  if (input.justPressed.has('KeyR') && (world.phase === 'fulltime' || world.paused)) {
    resetMatch(world);
    world.phase = 'play';
    world.events.push({ type: 'whistle', len: 0.22 });
    return;
  }
  if (world.paused) return;

  if (world.phase === 'title') {
    if (input.justPressed.has('Digit1')) world.difficulty = 'CLUB';
    if (input.justPressed.has('Digit2')) world.difficulty = 'CUP';
    if (input.justPressed.has('Digit3')) world.difficulty = 'DERBY';
    if (input.justPressed.has('Enter') || input.justPressed.has('Space') || input.pass.justReleased) {
      startMatch(world);
    }
    stepNets(world, dt);
    updateCrowd(world, dt, 0.3);
    return;
  }
  if (world.phase === 'fulltime') {
    stepNets(world, dt);
    updateCrowd(world, dt, 0.5);
    return;
  }
  if (world.phase === 'goal') {
    world.goalTimer -= dt;
    stepNets(world, dt);
    updateCrowd(world, dt, 1.0);
    updateConfetti(world, dt);
    if (world.goalTimer <= 0) {
      if (world.et) { finishMatch(world); return; }
      const conceding = world.goalInfo.team === 'home' ? 'away' : 'home';
      resetKickoff(world, conceding);
      world.phase = 'play';
      world.events.push({ type: 'whistle', len: 0.22 });
    }
    return;
  }
  if (world.phase === 'halftime') {
    world.halftimeTimer -= dt;
    stepNets(world, dt);
    updateCrowd(world, dt, 0.4);
    if (world.halftimeTimer <= 0) {
      world.half = 2;
      world.clockMin = 45;
      resetKickoff(world, world.kickoffTeam === 'home' ? 'away' : 'home');
      world.phase = 'play';
      world.events.push({ type: 'whistle', len: 0.22 });
    }
    return;
  }

  // ---- phase 'play' ----
  world.clockMin += dt * MATCH.minPerSec;
  // Half / full-time boundaries.
  if (world.half === 1 && world.clockMin >= 45) {
    world.phase = 'halftime';
    world.halftimeTimer = MATCH.halftimeBanner;
    world.events.push({ type: 'whistle', len: 0.38 });
    return;
  }
  if (world.half === 2 && !world.et && world.clockMin >= 90) {
    if (world.score.home === world.score.away) {
      world.et = true;
      world.events.push({ type: 'whistle', len: 0.38 });
    } else {
      finishMatch(world);
      return;
    }
  }
  if (world.et && world.clockMin >= 90 + MATCH.extraTime) {
    finishMatch(world);
    return;
  }

  const ball = world.ball;
  if (ball.possessor) {
    world.possessionSec[ball.possessor.team] += dt;
  }
  world.receiverLockT = Math.max(0, world.receiverLockT - dt);
  if (world.receiverLockT <= 0) world.receiverId = null;
  world.secondManPress = !world.autoPlay && input.keys.has('KeyF');

  handlePlayerInput(world, input);
  stepTeamAI(world, dt);
  stepPlayers(world, dt, input);
  for (const team of ['home', 'away']) stepGoalkeeper(world, gkOf(world.players, team), dt);

  // Control follows the ball to its new home carrier after a pass.
  if (ball.possessor && ball.possessor.team === 'home' && !ball.possessor.controlled && !world.autoPlay) {
    const carrier = ball.possessor;
    if (carrier.role !== 'GK') {
      for (const p of world.players) p.controlled = false;
      carrier.controlled = true;
      world.controlledId = carrier.id;
    }
  }

  if (!world.setPiece) {
    coupleBall(world);
    if (ball.free) {
      const ev = stepBall(ball, dt);
      if (ev.post) world.events.push({ type: 'post', x: ball.x, y: ball.y });
      if (ev.bounce) world.events.push({ type: 'bounce', vz: Math.abs(ball.vz) });
      resolveNetEntry(world);
      resolveGoalLine(world);
      if (world.phase !== 'play') return;
      resolveOutOfBounds(world);
      if (world.setPiece) return;
      trackShotOnTarget(world);
      resolveCornerPin(world, dt);
    }
  } else {
    resolveSetPiece(world, dt, input);
  }

  stepNets(world, dt);
  const inBox = (ball.x < PITCH.x0 + 156 || ball.x > PITCH.x1 - 156)
    && ball.y > 240 && ball.y < 516;
  updateCrowd(world, dt, inBox ? 0.8 : 0.35);
  updateConfetti(world, dt);
}

function stepNets(world, dt) {
  stepNetMesh(world.nets.left, dt);
  stepNetMesh(world.nets.right, dt);
}

function handlePlayerInput(world, input) {
  if (world.autoPlay) return;
  const controlled = world.players.find((p) => p.id === world.controlledId);
  if (!controlled) return;
  const ball = world.ball;
  const carrier = ball.possessor === controlled;
  const mates = squadOf(world.players, 'home');
  const aim = pollAim(input, controlled, mates);

  if (world.setPiece) {
    // Throw-in / corner: the taker restarts play with a pass or lob.
    if (carrier && input.pass.justReleased) {
      executePass(world, controlled, aim, input.pass.value);
      world.lastShot = null;
    }
    if (carrier && input.lob.justReleased) {
      executeLob(world, controlled, aim, input.lob.value);
      world.lastShot = null;
    }
    return;
  }

  if (input.justPressed.has('KeyQ') || input.justPressed.has('Tab')) {
    switchPlayer(world, null);
    return;
  }
  if (input.pass.justReleased) {
    if (carrier) {
      executePass(world, controlled, aim, input.pass.value);
      world.lastShot = null;
    } else {
      switchPlayer(world, aim);
    }
  }
  if (input.lob.justReleased && carrier) {
    executeLob(world, controlled, aim, input.lob.value);
    world.lastShot = null;
  }
  if (input.shot.justPressed && !carrier) {
    attemptTackle(world, controlled);
  }
  if (input.shot.justReleased && carrier) {
    const charge = Math.max(input.shot.value, 0.12);
    executeShot(world, controlled, aim, charge);
    world.lastShot = { team: 'home', counted: false };
  }
}

function resolveGoalLine(world) {
  const ball = world.ball;
  const verdict = checkGoalLine(ball);
  if (verdict === 'home' || verdict === 'away') {
    triggerGoal(world, verdict, ball.lastId);
  } else if (verdict === 'bar') {
    bounceOffBar(ball);
    world.events.push({ type: 'post', x: ball.x, y: ball.y });
    world.events.push({ type: 'gasp', x: ball.x, y: ball.y });
  }
  // 'over' falls through to out-of-bounds handling below.
}

export function triggerGoal(world, team, scorerId) {
  const scorer = world.players.find((p) => p.id === scorerId)
    || squadOf(world.players, team).find((p) => p.role === 'ST');
  world.score[team] += 1;
  world.scorers.push({ team, name: scorer ? scorer.name : '', num: scorer ? scorer.num : 0, minute: world.clockMin });
  world.goalInfo = { team, scorer, minute: world.clockMin };
  world.phase = 'goal';
  world.goalTimer = MATCH.goalCelebration;
  world.lastShot = null;
  // Ball stays buried in the net for the celebration shot. If the
  // entry ripple did not already fire, impulse with the pre-goal
  // speed so the mesh bulges for the 0.35 s capture.
  const ball = world.ball;
  const side = team === 'home' ? 'right' : 'left';
  const net = team === 'home' ? world.nets.right : world.nets.left;
  if (world.inNet !== side) {
    netImpulse(net, ball.x, ball.y, Math.hypot(ball.vx, ball.vy));
    world.inNet = side;
  }
  const backX = side === 'right' ? GOAL.rightX + GOAL.depth : GOAL.leftX - GOAL.depth;
  if (Math.abs(backX - ball.x) <= 22) {
    net.pocketT = 0.28; net.pocketX = ball.x; net.pocketY = ball.y;
  }
  ball.vx *= 0.35; ball.vy *= 0.35; ball.vz = 0;
  spawnConfetti(world, team);
  world.events.push({ type: 'goal', team });
}

// Net entry: the first frame the ball sits behind a goal line inside
// the mouth decelerates it (0.35x) and ripples the mesh with the
// pre-deceleration speed; while it rests in the pocket the mesh push
// is refreshed so the bulge survives the 0.35 s goal capture.
function resolveNetEntry(world) {
  const ball = world.ball;
  const side = ball.x < GOAL.leftX ? 'left' : ball.x > GOAL.rightX ? 'right' : null;
  const inRegion = side && ball.y > GOAL.mouthTop && ball.y < GOAL.mouthBottom;
  if (!inRegion) { world.inNet = null; return; }
  const net = world.nets[side];
  if (world.inNet !== side) {
    world.inNet = side;
    netImpulse(net, ball.x, ball.y, Math.hypot(ball.vx, ball.vy));
    ball.vx *= 0.35;
    ball.vy *= 0.35;
    world.events.push({ type: 'net', x: ball.x, y: ball.y });
  }
  const backX = side === 'left' ? GOAL.leftX - GOAL.depth : GOAL.rightX + GOAL.depth;
  if (Math.abs(backX - ball.x) <= 22) {
    net.pocketT = 0.28;
    net.pocketX = ball.x;
    net.pocketY = ball.y;
  }
}

function resolveOutOfBounds(world) {
  const ball = world.ball;
  const outY = ball.y < PITCH.y0 || ball.y > PITCH.y1;
  const outX = ball.x < PITCH.x0 - 8 || ball.x > PITCH.x1 + 8;
  if (!outY && !outX) return;
  ball.vx = 0; ball.vy = 0; ball.vz = 0;
  if (outY) {
    // Throw-in for the team that did NOT touch it last.
    const team = ball.lastTeam === 'home' ? 'away' : 'home';
    const y = ball.y < PITCH.y0 ? PITCH.y0 : PITCH.y1;
    startSetPiece(world, 'throw', team, clamp(ball.x, PITCH.x0 + 30, PITCH.x1 - 30), y);
  } else if (ball.x < PITCH.x0 - 8) {
    // Left endline: attacker over it -> goal kick; defender -> corner.
    if (ball.lastTeam === 'away') startSetPiece(world, 'goalkick', 'home', PITCH.x0 + 40, PITCH.cy);
    else startSetPiece(world, 'corner', 'away', PITCH.x0 + 10, ball.y < PITCH.cy ? PITCH.y0 + 10 : PITCH.y1 - 10);
  } else {
    if (ball.lastTeam === 'home') startSetPiece(world, 'goalkick', 'away', PITCH.x1 - 40, PITCH.cy);
    else startSetPiece(world, 'corner', 'home', PITCH.x1 - 10, ball.y < PITCH.cy ? PITCH.y0 + 10 : PITCH.y1 - 10);
  }
}

export function startSetPiece(world, kind, team, x, y) {
  const ball = world.ball;
  ball.x = x; ball.y = y; ball.z = 0;
  ball.vx = 0; ball.vy = 0; ball.vz = 0;
  let taker = null;
  if (kind === 'goalkick') {
    taker = gkOf(world.players, team);
    taker.x = team === 'home' ? PITCH.x0 + 40 : PITCH.x1 - 40;
    taker.y = PITCH.cy;
    taker.holdT = 0.15; // distributes ~0.7 s after the restart
  } else if (kind === 'corner') {
    const wing = squadOf(world.players, team)
      .filter((p) => p.role === 'LM' || p.role === 'RM')
      .sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y))[0];
    taker = wing;
    taker.x = x; taker.y = y;
  } else {
    taker = squadOf(world.players, team)
      .filter((p) => p.role !== 'GK')
      .sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y))[0];
    taker.x = x; taker.y = y;
  }
  ball.possessor = taker;
  ball.free = false;
  if (team === 'home' && taker.role !== 'GK' && !world.autoPlay) {
    for (const p of world.players) p.controlled = false;
    taker.controlled = true;
    world.controlledId = taker.id;
  }
  const autoT = team === 'away' || kind === 'goalkick' ? MATCH.aiThrowDelay : MATCH.throwAuto;
  world.setPiece = { kind, team, timer: autoT, takerId: taker.id, x, y };
  world.events.push({ type: 'whistle', len: 0.22 });
}

function resolveSetPiece(world, dt, input) {
  const sp = world.setPiece;
  const taker = world.players.find((p) => p.id === sp.takerId);
  sp.timer -= dt;
  if (sp.kind === 'goalkick') {
    // The keeper's own hold logic distributes the ball; just wait.
    if (!world.ball.possessor || world.ball.possessor !== taker) world.setPiece = null;
    return;
  }
  // User team: a pass/lob clears the set piece; otherwise auto-play it.
  if (sp.team === 'home' && !world.autoPlay) {
    if (input && (input.pass.justReleased || input.lob.justReleased)) {
      world.setPiece = null;
      return;
    }
    if (sp.timer <= 0) {
      autoSetPieceKick(world, sp, taker);
      world.setPiece = null;
    }
    return;
  }
  if (sp.timer <= 0) {
    autoSetPieceKick(world, sp, taker);
    world.setPiece = null;
  }
}

function autoSetPieceKick(world, sp, taker) {
  const mates = squadOf(world.players, sp.team).filter((m) => m !== taker && m.role !== 'GK');
  if (!mates.length) return;
  const goalX = sp.team === 'home' ? GOAL.rightX : GOAL.leftX;
  if (sp.kind === 'corner') {
    const aim = { x: goalX - (sp.team === 'home' ? 120 : -120), y: GOAL.cy + (world.rng() - 0.5) * 80 };
    executeLob(world, taker, aim, 0.7);
  } else {
    // Throw: find the most open teammate ahead.
    const foes = squadOf(world.players, sp.team === 'home' ? 'away' : 'home');
    let best = mates[0], bestGap = -Infinity;
    for (const m of mates) {
      let gap = Infinity;
      for (const f of foes) gap = Math.min(gap, dist(m.x, m.y, f.x, f.y));
      const ahead = (m.x - taker.x) * (sp.team === 'home' ? 1 : -1);
      if (gap + ahead * 0.3 > bestGap) { bestGap = gap + ahead * 0.3; best = m; }
    }
    executePass(world, taker, { x: best.x, y: best.y }, 0.4);
  }
}

function trackShotOnTarget(world) {
  const shot = world.lastShot;
  if (!shot || shot.counted) return;
  const ball = world.ball;
  if (!ball.free) { shot.counted = true; return; }
  const goalX = shot.team === 'home' ? GOAL.rightX : GOAL.leftX;
  const cross = predictGoalCrossing(ball, goalX);
  if (cross) {
    if (cross.y > GOAL.mouthTop && cross.y < GOAL.mouthBottom) {
      world.stats.onTarget[shot.team] = (world.stats.onTarget[shot.team] || 0) + 1;
    }
    shot.counted = true;
  }
}

function resolveCornerPin(world, dt) {
  const ball = world.ball;
  const speed = Math.hypot(ball.vx, ball.vy);
  const nearCorner = (ball.x < PITCH.x0 + 60 || ball.x > PITCH.x1 - 60)
    && (ball.y < PITCH.y0 + 60 || ball.y > PITCH.y1 - 60);
  if (nearCorner && speed < 20) {
    world.pinT += dt;
    if (world.pinT > 0.8) {
      // Nudge the ball back toward open play; nobody wedges forever.
      ball.vx += (PITCH.cx - ball.x) * 0.25;
      ball.vy += (PITCH.cy - ball.y) * 0.25;
      world.pinT = 0;
    }
  } else {
    world.pinT = 0;
  }
}

export function finishMatch(world) {
  world.phase = 'fulltime';
  world.winner = world.score.home > world.score.away ? 'home'
    : world.score.away > world.score.home ? 'away' : 'DRAW';
  world.events.push({ type: 'whistle', len: 0.55, triple: true });
}

function spawnConfetti(world, team) {
  const color = team === 'home' ? ['#f59e0b', '#fbbf24', '#fffbeb'] : ['#2563eb', '#60a5fa', '#f8fafc'];
  const n = 30 + Math.floor(world.rng() * 16);
  for (let i = 0; i < n; i++) {
    world.crowd.confetti.push({
      x: 200 + world.rng() * 880,
      y: 60 + world.rng() * 160,
      vx: (world.rng() - 0.5) * 120,
      vy: 40 + world.rng() * 120,
      color: color[i % color.length],
      life: 2.2 + world.rng(),
      size: 3 + world.rng() * 4,
      rot: world.rng() * Math.PI,
    });
  }
}

function updateConfetti(world, dt) {
  const list = world.crowd.confetti;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    c.vy += 260 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += dt * 3;
    c.life -= dt;
    if (c.life <= 0 || c.y > 720) list.splice(i, 1);
  }
}

function updateCrowd(world, dt, target) {
  const c = world.crowd;
  c.level = lerp(c.level, target, Math.min(1, dt * 2));
  c.flashT -= dt;
  if (c.flashT <= 0) {
    c.flashT = c.level > 0.9 ? 0.08 : 0.8;
    if (world.rng() < 0.7 || c.level > 0.9) {
      c.flashes.push({ x: 60 + world.rng() * 1160, y: 10 + world.rng() * 90, t: 0.25 });
    }
  }
  for (let i = c.flashes.length - 1; i >= 0; i--) {
    c.flashes[i].t -= dt;
    if (c.flashes[i].t <= 0) c.flashes.splice(i, 1);
  }
}
