// FLOODLIGHT SIX — goalkeeper: angle-bisector positioning, a human
// 0.11 s reaction delay, a finite dive that cannot reach the top
// corner (z <= 34 vs the 44 px crossbar), catches, parries, and
// distribution after a protected hold.
import { DIFFICULTY, GK, GOAL, PITCH, SPEEDS, clamp, dist, lerp } from './config.js';
import { kickBall } from './ball.js';
import { squadOf } from './players.js';

export function predictGoalCrossing(ball, goalX) {
  const vx = ball.vx;
  if (vx === 0) return null;
  const toward = goalX > ball.x ? vx > 0 : vx < 0;
  if (!toward) return null;
  const t = (goalX - ball.x) / vx;
  if (t <= 0 || t > 1.5) return null;
  return { t, y: ball.y + ball.vy * t };
}

export function launchDive(gk, targetY) {
  gk.gkState = 'DIVE';
  gk.gkTimer = GK.diveTime;
  gk.diveY = clamp(targetY, GK.zoneY[0], GK.zoneY[1]);
  gk.gkReactT = 0;
}

export function stepGoalkeeper(world, gk, dt) {
  const diff = DIFFICULTY[world.difficulty] || DIFFICULTY.CLUB;
  const ball = world.ball;
  const ownX = gk.team === 'home' ? GOAL.leftX : GOAL.rightX;
  const inward = gk.team === 'home' ? 1 : -1;

  // Held ball: protected bubble, then distribute.
  if (ball.possessor === gk) {
    gk.gkState = 'HOLD';
    gk.holdT += dt;
    ball.x = gk.x + inward * 10;
    ball.y = gk.y;
    ball.z = 0;
    if (gk.holdT >= GK.holdTime) distributeBall(world, gk);
    return;
  }
  gk.holdT = 0;

  if (gk.gkState === 'DIVE') {
    gk.gkTimer -= dt;
    // Reach ramps from the 18 px core to the 34 px full extension over
    // the first 0.08 s of the dive; the top corner stays beatable.
    const elapsed = GK.diveTime - gk.gkTimer;
    const reach = elapsed < GK.reachRamp
      ? lerp(GK.catchRadius, GK.diveReachY, elapsed / GK.reachRamp)
      : GK.diveReachY;
    const dy = gk.diveY - gk.y;
    const step = GK.dive * dt;
    gk.y += clamp(dy, -step, step);
    gk.x += inward * -30 * dt; // dive carries the keeper onto the line
    // Save attempt: the dive reaches z <= 31 at full extension.
    const d = dist(gk.x, gk.y, ball.x, ball.y);
    if (ball.free && d < reach && ball.z <= GK.diveReachZ) {
      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed < GK.catchSpeed && d < GK.catchRadius) {
        catchBall(world, gk);
      } else {
        parryBall(world, gk);
      }
    }
    if (gk.gkTimer <= 0) gk.gkState = 'POSITION';
    return;
  }

  // POSITION: stand off the line along the ray from goal center to ball.
  const ballDist = dist(ownX, GOAL.cy, ball.x, ball.y);
  const off = lerp(GK.standOff[1], GK.standOff[0], clamp(ballDist / 600, 0, 1));
  const rayLen = Math.max(ballDist, 1);
  let tx = ownX + ((ball.x - ownX) / rayLen) * off;
  let ty = GOAL.cy + ((ball.y - GOAL.cy) / rayLen) * off;
  if (gk.team === 'home') tx = clamp(tx, ownX + GK.zoneX[0], ownX + GK.zoneX[1]);
  else tx = clamp(tx, ownX - GK.zoneX[1], ownX - GK.zoneX[0]);
  ty = clamp(ty, GK.clampY[0], GK.clampY[1]);
  const dx = tx - gk.x, dy = ty - gk.y;
  const dd = Math.hypot(dx, dy);
  if (dd > 1) {
    const step = Math.min(SPEEDS.gkPosition * dt, dd);
    gk.x += (dx / dd) * step;
    gk.y += (dy / dd) * step;
    gk.face = Math.atan2(dy, dx);
  }

  // Slow loose ball in the box: pick it up.
  if (ball.free && ball.z < 10) {
    const d = dist(gk.x, gk.y, ball.x, ball.y);
    const speed = Math.hypot(ball.vx, ball.vy);
    if (d < 16 && speed < 200) { catchBall(world, gk); return; }
  }

  // Shot tracking: a fast ball heading for our line starts the
  // reaction clock; the dive itself only fires after the delay.
  if (ball.free && Math.abs(ball.vx) > 260) {
    const cross = predictGoalCrossing(ball, ownX);
    if (cross && cross.y > 292 && cross.y < 464) {
      if (gk.gkReactT <= 0 && gk.gkTimer <= 0) gk.gkReactT = diff.gkReact;
      gk.gkReactT -= dt;
      if (gk.gkReactT <= 0) launchDive(gk, cross.y);
      return;
    }
  }
  gk.gkReactT = 0;
}

function catchBall(world, gk) {
  const ball = world.ball;
  ball.possessor = gk;
  ball.free = false;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.z = 0;
  ball.trail.length = 0;
  gk.gkState = 'HOLD';
  gk.holdT = 0;
  world.events.push({ type: 'catch', x: ball.x, y: ball.y });
}

function parryBall(world, gk) {
  const ball = world.ball;
  const away = gk.team === 'home' ? 1 : -1;
  ball.vx = -ball.vx * 0.45 + away * 60;
  ball.vy = (ball.y < GOAL.cy ? -1 : 1) * 210;
  ball.vz = 110;
  ball.lastTeam = gk.team;
  ball.lastId = gk.id;
  gk.gkState = 'POSITION';
  world.events.push({ type: 'parry', x: ball.x, y: ball.y });
}

// Roll to the most open defender/midfielder, or punt long if pressed.
export function distributeBall(world, gk) {
  const ball = world.ball;
  const mates = squadOf(world.players, gk.team).filter((m) => m.role !== 'GK');
  const foes = squadOf(world.players, gk.team === 'home' ? 'away' : 'home');
  const pressed = foes.some((f) => dist(f.x, f.y, gk.x, gk.y) < 60);
  ball.possessor = null;
  ball.free = true;
  if (pressed) {
    const dir = gk.team === 'home' ? 0 : Math.PI;
    kickBall(ball, GK.puntSpeed, dir + (world.rng() - 0.5) * 0.4, GK.puntVz, 0, gk.team, gk.id);
  } else {
    let best = null, bestGap = -Infinity;
    for (const m of mates) {
      let gap = Infinity;
      for (const f of foes) gap = Math.min(gap, dist(m.x, m.y, f.x, f.y));
      if (gap > bestGap) { bestGap = gap; best = m; }
    }
    if (best) {
      const ang = Math.atan2(best.y - gk.y, best.x - gk.x);
      kickBall(ball, GK.distributePass, ang, 40, 0, gk.team, gk.id);
      world.receiverId = best.id;
      world.receiverLockT = 0.65;
    }
  }
  gk.gkState = 'POSITION';
  gk.holdT = 0;
  world.events.push({ type: 'pass', power: 0.4, x: ball.x, y: ball.y });
}
