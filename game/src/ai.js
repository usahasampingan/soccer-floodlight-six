// FLOODLIGHT SIX — team AI: zonal 1-2-2-1 shape, one active presser,
// passing triangles with a 115 px off-ball gap, and the opponent's
// on-ball decision tree (shoot / progressive pass / dribble / clear).
// Decisions tick every 0.15 s; movement itself is just a target the
// players module steers toward, so shape never snaps or oscillates.
import { AI, DIFFICULTY, FORMATION, GOAL, KICK, PITCH, STAMINA, angleTo, clamp, dist, lerp } from './config.js';
import { attemptTackle, executeLob, executePass, executeShot, squadOf } from './players.js';

const SUPPORT_OFFSETS = [
  [0, 0], [110, -70], [110, 70], [-80, -90], [-80, 90],
];

// One AI decision pass per team per tick. Called every frame; the
// tick gate inside keeps decisions at 0.15 s.
export function stepTeamAI(world, dt) {
  world.aiTimer -= dt;
  if (world.aiTimer > 0) return;
  world.aiTimer = AI.tick;
  for (const team of ['home', 'away']) {
    stepOneTeam(world, team);
  }
}

function stepOneTeam(world, team) {
  const ball = world.ball;
  const mates = squadOf(world.players, team).filter((p) => p.role !== 'GK');
  const foes = squadOf(world.players, team === 'home' ? 'away' : 'home');
  const carrier = ball.possessor && ball.possessor.team === team ? ball.possessor : null;
  const bx = team === 'home'
    ? clamp((ball.x - PITCH.x0) / PITCH.w, 0, 1)
    : clamp((PITCH.x1 - ball.x) / PITCH.w, 0, 1);
  const goalX = team === 'home' ? GOAL.rightX : GOAL.leftX;
  const ownX = team === 'home' ? GOAL.leftX : GOAL.rightX;

  if (carrier) {
    // Carrier decision (AI side, or home side in auto-play staging).
    if (team === 'away' || world.autoPlay) decideCarrierAction(world, carrier, goalX);
    // Off-ball teammates shape into triangles.
    for (const m of mates) {
      if (m === carrier || m.controlled) continue;
      findSupportRun(world, m, carrier, bx, goalX, foes);
    }
  } else {
    // Defending: exactly one active presser; the rest shadow lanes.
    // A loose ball's intended receiver is the chaser for their team;
    // everyone else holds shape instead of swarming the ball.
    const rec = world.receiverId ? world.players.find((p) => p.id === world.receiverId) : null;
    let presser;
    if (ball.free && rec && rec.team === team && rec.role !== 'GK') {
      presser = rec;
      world.chaser[team] = rec.id;
      world.secondPresser = null;
    } else {
      presser = choosePresser(world, mates, team);
    }
    const shadowTargets = [];
    for (const m of mates) {
      if (m.controlled && team === 'home' && !world.autoPlay) continue;
      if (m === presser) {
        const target = ball.possessor || ball;
        m.tx = target.x; m.ty = target.y;
        m.aiSprint = m.stamina > 40 && dist(m.x, m.y, target.x, target.y) > 120;
      } else if (m === world.secondPresser) {
        const target = ball.possessor || ball;
        m.tx = target.x; m.ty = target.y;
        m.aiSprint = false;
      } else {
        shadowLane(m, foes, ownX, ball, presser, shadowTargets);
        shadowTargets.push({ x: m.tx, y: m.ty });
      }
    }
    // The presser can win the ball: a timed lunge when tight on the
    // carrier (gated per tick so steals stay earned, not automatic).
    if (presser && ball.possessor && ball.possessor.team !== team
      && presser.lungeCd <= 0 && presser.stamina >= STAMINA.lungeCost
      && dist(presser.x, presser.y, ball.possessor.x, ball.possessor.y) < 30
      && world.rng() < 0.5) {
      attemptTackle(world, presser);
    }
  }
  // The intended receiver chases the loose ball's intercept point.
  if (ball.free && world.receiverId) {
    const rec = world.players.find((p) => p.id === world.receiverId);
    if (rec) {
      rec.tx = ball.x + ball.vx * 0.25;
      rec.ty = ball.y + ball.vy * 0.25;
      rec.aiSprint = true;
    }
  }
}

// Exactly one presser closes on the carrier. A second only when the
// user holds F (second-man press) or the AI trails late in the match.
// The chaser lock holds across rapid turnovers: the current presser
// keeps the job unless someone is 28 px closer, so the press never
// flip-flops between two defenders every tick.
export function choosePresser(world, mates, team) {
  const target = world.ball.possessor || world.ball;
  if (!world.chaser) world.chaser = { home: null, away: null };
  const locked = world.chaser[team] ? mates.find((m) => m.id === world.chaser[team]) : null;
  let best = null, bestD = Infinity;
  for (const m of mates) {
    if (m.controlled && team === 'home' && !world.autoPlay) continue;
    if (m.stun > 0) continue;
    const d = dist(m.x, m.y, target.x, target.y);
    if (d < bestD) { bestD = d; best = m; }
  }
  if (locked && locked !== best && locked.stun <= 0) {
    const lockedD = dist(locked.x, locked.y, target.x, target.y);
    if (lockedD <= bestD + AI.presserHysteresis) { best = locked; bestD = lockedD; }
  }
  world.chaser[team] = best ? best.id : null;
  world.secondPresser = null;
  const wantSecond = (team === 'home' && world.secondManPress)
    || (team === 'away' && world.clockMin >= 75 && world.score.away < world.score.home);
  if (wantSecond) {
    let second = null, secondD = Infinity;
    for (const m of mates) {
      if (m === best || m.stun > 0) continue;
      if (m.stamina < STAMINA.pressMin) continue;
      const d = dist(m.x, m.y, target.x, target.y);
      if (d < secondD) { secondD = d; second = m; }
    }
    world.secondPresser = second;
  }
  return best;
}

// Separation direction for two shadow targets that are too close.
// When the targets are identical (same nearest attacker gives every
// defender the same midpoint), the naive unit vector is 0/0 and the
// old `d > 0.001` guard silently skipped the push — four defenders
// then steered to one point and stacked. Separate along the vector
// from the other target toward this defender's current spot instead;
// if even that is degenerate, fall back to a deterministic vertical
// split by role so the targets can never coincide.
function separateDir(m, ox, oy, d) {
  if (d > 0.001) return [(m.tx - ox) / d, (m.ty - oy) / d];
  const cx = m.x - ox, cy = m.y - oy;
  const cl = Math.hypot(cx, cy);
  if (cl > 0.001) return [cx / cl, cy / cl];
  return [0, m.role === 'LD' || m.role === 'LM' ? -1 : 1];
}

// Defenders without the ball hold a shadow spot: midway between their
// assigned attacker and their own goal, shaded toward the ball —
// and kept clear of the presser (85 px) and of other defenders'
// targets (78 px) so the box never collapses into a clump.
function shadowLane(m, foes, ownX, ball, presser, assigned) {
  let attacker = null, bestD = Infinity;
  for (const f of foes) {
    if (f.role === 'GK') continue;
    const d = dist(m.x, m.y, f.x, f.y);
    if (d < bestD) { bestD = d; attacker = f; }
  }
  if (!attacker) { m.tx = m.x; m.ty = m.y; m.aiSprint = false; return; }
  const midX = (attacker.x + ownX) / 2;
  const midY = (attacker.y + GOAL.cy) / 2;
  m.tx = midX + (ball.x - midX) * 0.06;
  m.ty = midY + (ball.y - midY) * 0.06;
  m.aiSprint = false;
  if (presser) {
    const dp = dist(m.tx, m.ty, presser.tx, presser.ty);
    if (dp < AI.shadowPresserGap) {
      const push = AI.shadowPresserGap - dp;
      const [ux, uy] = separateDir(m, presser.tx, presser.ty, dp);
      m.tx += ux * push;
      m.ty += uy * push;
    }
  }
  for (const t of assigned || []) {
    const dm = dist(m.tx, m.ty, t.x, t.y);
    if (dm < AI.shadowMateGap) {
      const push = AI.shadowMateGap - dm;
      const [ux, uy] = separateDir(m, t.x, t.y, dm);
      m.tx += ux * push;
      m.ty += uy * push;
    }
  }
  m.tx = clamp(m.tx, PITCH.x0, PITCH.x1);
  m.ty = clamp(m.ty, PITCH.y0, PITCH.y1);
}

// Attacking off-ball run: try 5 offsets around the anchor, keep the one
// with the most space and forward progress, never closer than 115 px
// to the carrier — that is what forms the triangles.
export function findSupportRun(world, m, carrier, bx, goalX, foes) {
  const f = FORMATION[m.role];
  const hx = f.hx0 + f.hx1 * bx;
  const anchorX = m.team === 'home' ? PITCH.x0 + hx * PITCH.w : PITCH.x1 - hx * PITCH.w;
  let anchorY = PITCH.y0 + f.hy * PITCH.h;
  if (m.role === 'ST') {
    // Drift away from the closest center-back to open a diagonal lane.
    let cb = null, cbD = Infinity;
    for (const fo of foes) {
      if (fo.role !== 'LD' && fo.role !== 'RD') continue;
      const d = dist(m.x, m.y, fo.x, fo.y);
      if (d < cbD) { cbD = d; cb = fo; }
    }
    if (cb) anchorY += clamp((m.y - cb.y) * 0.3, -0.14 * PITCH.h, 0.14 * PITCH.h);
  }
  const fwd = m.team === 'home' ? 1 : -1;
  let best = null, bestScore = -Infinity;
  for (const [ox, oy] of SUPPORT_OFFSETS) {
    const cx = anchorX + ox * fwd;
    const cy = anchorY + oy;
    // Hard exclusion: no support spot inside 135 px of the carrier.
    if (dist(cx, cy, carrier.x, carrier.y) < AI.supportReject) continue;
    let nearest = Infinity;
    for (const fo of foes) nearest = Math.min(nearest, dist(cx, cy, fo.x, fo.y));
    const progress = (cx - anchorX) * fwd;
    let score = nearest + 0.6 * progress;
    // Keep support targets spread: penalize crowding a mate's target.
    for (const mate of world.players) {
      if (mate.team !== m.team || mate === m || mate.role === 'GK') continue;
      const td = dist(cx, cy, mate.tx, mate.ty);
      if (td < AI.targetSpacing) score -= (AI.targetSpacing - td) * 2;
    }
    if (score > bestScore) { bestScore = score; best = { x: cx, y: cy }; }
  }
  if (best) {
    m.tx = clamp(best.x, PITCH.x0, PITCH.x1);
    m.ty = clamp(best.y, PITCH.y0, PITCH.y1);
  } else {
    // Every offset fails the exclusion (carrier dribbled into the
    // zone): project radially to 133 px from the carrier, rotating
    // toward the pitch center if a touchline blocks the way.
    const ang = angleTo(carrier.x, carrier.y, anchorX, anchorY);
    m.tx = clamp(carrier.x + Math.cos(ang) * AI.supportProject, PITCH.x0, PITCH.x1);
    m.ty = clamp(carrier.y + Math.sin(ang) * AI.supportProject, PITCH.y0, PITCH.y1);
  }
  m.aiSprint = false;
}

// Opponent on-ball tree: shoot, progressive pass, dribble into space,
// or loft a clearance when cornered.
export function decideCarrierAction(world, carrier, goalX) {
  const ball = world.ball;
  const diff = DIFFICULTY[world.difficulty] || DIFFICULTY.CLUB;
  const foes = squadOf(world.players, carrier.team === 'home' ? 'away' : 'home');
  const mates = squadOf(world.players, carrier.team).filter((m) => m !== carrier && m.role !== 'GK');
  const goalDist = dist(carrier.x, carrier.y, goalX, GOAL.cy);
  const goalAng = angleTo(carrier.x, carrier.y, goalX, GOAL.cy);
  const angDiff = Math.abs(((goalAng - carrier.face + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const nearestFoe = foes.reduce((best, f) => Math.min(best, dist(carrier.x, carrier.y, f.x, f.y)), Infinity);
  const blocked = foes.some((f) => {
    const d = dist(carrier.x, carrier.y, f.x, f.y);
    if (d > 40) return false;
    const a = angleTo(carrier.x, carrier.y, f.x, f.y);
    return Math.abs(((a - goalAng + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.35;
  });

  // 1. Shoot: in range, angle open, ray clear.
  if (goalDist < AI.shootDist && angDiff < (AI.shootAngleDeg * Math.PI) / 180 && !blocked) {
    const aimY = GOAL.cy + (world.rng() - 0.5) * 110;
    const charge = 0.25 + world.rng() * 0.27;
    const aim = { x: goalX, y: aimY };
    // AI aim noise by difficulty.
    const noisy = {
      x: aim.x,
      y: aim.y + (world.rng() - 0.5) * 2 * (diff.shotVarDeg * Math.PI / 180) * goalDist,
    };
    executeShot(world, carrier, noisy, charge);
    return;
  }
  // 2. Progressive pass when pressed or a teammate is open ahead.
  let passMate = null, passScore = -Infinity;
  for (const m of mates) {
    let clearance = Infinity;
    for (const f of foes) clearance = Math.min(clearance, dist(m.x, m.y, f.x, f.y));
    const ahead = (m.x - carrier.x) * (carrier.team === 'home' ? 1 : -1);
    const rayClear = !foes.some((f) => {
      const t = ((f.x - carrier.x) * (m.x - carrier.x) + (f.y - carrier.y) * (m.y - carrier.y))
        / Math.max(dist(carrier.x, carrier.y, m.x, m.y) ** 2, 1);
      if (t < 0 || t > 1) return false;
      const px = carrier.x + (m.x - carrier.x) * t;
      const py = carrier.y + (m.y - carrier.y) * t;
      return dist(px, py, f.x, f.y) < 26;
    });
    if ((nearestFoe < AI.pressDist || (clearance > AI.clearLane && ahead > 40)) && rayClear) {
      const score = clearance + ahead * 0.5;
      if (score > passScore) { passScore = score; passMate = m; }
    }
  }
  if (passMate) {
    executePass(world, carrier, { x: passMate.x, y: passMate.y }, 0.25 + world.rng() * 0.35);
    return;
  }
  // 3. Cornered in the defensive third with low stamina: loft a switch.
  const ownThird = carrier.team === 'home'
    ? carrier.x < PITCH.x0 + PITCH.w * 0.33
    : carrier.x > PITCH.x1 - PITCH.w * 0.33;
  if (ownThird && carrier.stamina < 35 && nearestFoe < 70) {
    const wing = mates.find((m) => m.role === (carrier.y < GOAL.cy ? 'RM' : 'LM')) || mates[0];
    if (wing) { executeLob(world, carrier, { x: wing.x, y: wing.y }, 0.5); return; }
  }
  // 4. Dribble into the widest open angle toward the opponent goal.
  let bestAng = goalAng, bestScore = -Infinity;
  for (let k = -2; k <= 2; k++) {
    const a = goalAng + (k * Math.PI) / 8;
    const px = carrier.x + Math.cos(a) * 110;
    const py = carrier.y + Math.sin(a) * 110;
    let nearest = Infinity;
    for (const f of foes) nearest = Math.min(nearest, dist(px, py, f.x, f.y));
    const score = nearest + (k === 0 ? 15 : 0);
    if (score > bestScore) { bestScore = score; bestAng = a; }
  }
  carrier.tx = clamp(carrier.x + Math.cos(bestAng) * 130, PITCH.x0, PITCH.x1);
  carrier.ty = clamp(carrier.y + Math.sin(bestAng) * 130, PITCH.y0, PITCH.y1);
  const runway = foes.reduce((best, f) => Math.min(best, dist(carrier.x, carrier.y, f.x, f.y)), Infinity);
  carrier.aiSprint = carrier.stamina > 45 && runway > AI.openRunway;
}
