// FLOODLIGHT SIX — squads, locomotion, stamina, and every kick.
// Players steer toward a velocity target; the controlled player takes
// the keyboard vector, everyone else takes an AI target. The ball
// couples softly into a pocket ahead of its carrier, and a tackle
// lunge can pop it free — timing beats button mashing.
import { AI, FORMATION, GOAL, KICK, MATCH, PITCH, SPEEDS, STAMINA, TEAMS, angleTo, clamp, lerp } from './config.js';
import { kickBall } from './ball.js';
import { pollMove } from './input.js';

let nextId = 1;

export function createSquads() {
  const players = [];
  for (const teamKey of ['home', 'away']) {
    const team = TEAMS[teamKey];
    for (const slot of team.roster) {
      const p = {
        id: nextId++, team: teamKey, role: slot.role, num: slot.num, name: slot.name,
        x: 0, y: 0, vx: 0, vy: 0, face: team.direction === 1 ? 0 : Math.PI,
        stamina: 100, stun: 0, kickCd: 0, lungeT: 0, lungeCd: 0, missT: 0,
        recoverT: 99, stride: 0, tx: 0, ty: 0, aiSprint: false,
        controlled: false,
        gkState: 'POSITION', gkTimer: 0, gkReactT: 0, diveY: 0, holdT: 0,
      };
      const f = FORMATION[slot.role];
      if (slot.role === 'GK') {
        p.x = teamKey === 'home' ? PITCH.x0 + 34 : PITCH.x1 - 34;
        p.y = PITCH.cy;
      } else {
        const hx = f.hx0 + f.hx1 * 0.5;
        p.x = teamKey === 'home' ? PITCH.x0 + hx * PITCH.w : PITCH.x1 - hx * PITCH.w;
        p.y = PITCH.y0 + f.hy * PITCH.h;
      }
      p.tx = p.x; p.ty = p.y;
      players.push(p);
    }
  }
  return players;
}

export function squadOf(players, team) { return players.filter((p) => p.team === team); }
export function gkOf(players, team) { return players.find((p) => p.team === team && p.role === 'GK'); }
export function carrierOf(world) { return world.ball.possessor; }

// Stamina: sprint drains, lunges cost, rest recovers after a delay.
export function updateStamina(p, dt, sprinting, moving) {
  if (sprinting) {
    p.stamina = Math.max(0, p.stamina - STAMINA.sprintDrain * dt);
    p.recoverT = 0;
  } else {
    p.recoverT += dt;
    if (p.recoverT > STAMINA.recoverDelay) {
      const rate = moving ? STAMINA.jogRecover : STAMINA.idleRecover;
      p.stamina = Math.min(100, p.stamina + rate * dt);
    }
  }
}

function targetSpeed(p, sprinting) {
  let base = sprinting ? SPEEDS.sprint : SPEEDS.jog;
  if (p.stamina < STAMINA.fatigueAt) base = Math.min(base, SPEEDS.fatigueJog);
  return base;
}

// Move every outfield player one step. Goalkeepers are driven by
// goalkeeper.js; this only ages their timers here.
export function stepPlayers(world, dt, input) {
  const ball = world.ball;
  for (const p of world.players) {
    p.kickCd = Math.max(0, p.kickCd - dt);
    p.lungeCd = Math.max(0, p.lungeCd - dt);
    p.missT = Math.max(0, p.missT - dt);
    if (p.role === 'GK') continue;
    // A set-piece taker holds the restart spot until the ball is played.
    if (world.setPiece && p.id === world.setPiece.takerId) {
      p.vx = 0; p.vy = 0;
      continue;
    }
    if (p.stun > 0) {
      p.stun -= dt;
      p.vx *= Math.exp(-6 * dt);
      p.vy *= Math.exp(-6 * dt);
    } else if (p.lungeT > 0) {
      p.lungeT -= dt;
      // Lunge burst holds its line; contact is resolved below.
    } else if (p.controlled && world.phase === 'play' && !world.autoPlay) {
      const mv = pollMove(input);
      const sprint = (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) && p.stamina > 0;
      const carrying = ball.possessor === p;
      const mul = carrying ? SPEEDS.dribbleMul : 1;
      const spd = targetSpeed(p, sprint) * mul;
      const wantVx = mv.x * spd, wantVy = mv.y * spd;
      steerToward(p, wantVx, wantVy, SPEEDS.accel * dt);
      updateStamina(p, dt, sprint && (mv.x !== 0 || mv.y !== 0), mv.x !== 0 || mv.y !== 0);
      if (mv.x !== 0 || mv.y !== 0) p.face = Math.atan2(mv.y, mv.x);
    } else {
      // AI target: arrive at (tx, ty), sprint only when flagged.
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const sprint = p.aiSprint && p.stamina > 0;
      const carrying = ball.possessor === p;
      const mul = carrying ? SPEEDS.dribbleMul : 1;
      const spd = targetSpeed(p, sprint) * mul;
      let wantVx = 0, wantVy = 0;
      if (d > 6) { wantVx = (dx / d) * spd; wantVy = (dy / d) * spd; }
      // Proactive carrier avoidance: an off-ball attacking teammate
      // inside 140 px of the carrier steers outward (sprinting if fit)
      // instead of collapsing onto the ball.
      const carrier = ball.possessor;
      if (carrier && carrier !== p && p.team === carrier.team) {
        const cd = Math.hypot(p.x - carrier.x, p.y - carrier.y);
        if (cd < AI.avoidDist && cd > 0.001) {
          const ox = (p.x - carrier.x) / cd, oy = (p.y - carrier.y) / cd;
          wantVx += ox * 220;
          wantVy += oy * 220;
          if (p.stamina > 18) {
            const boost = Math.hypot(wantVx, wantVy);
            const cap = SPEEDS.sprint * mul;
            if (boost > cap) { wantVx *= cap / boost; wantVy *= cap / boost; }
          }
        }
      }
      steerToward(p, wantVx, wantVy, SPEEDS.accel * dt);
      updateStamina(p, dt, sprint && d > 6, d > 6);
      if (d > 6) p.face = Math.atan2(dy, dx);
    }
    // Tackle contact during a lunge: pop the ball free.
    if (p.lungeT > 0) {
      const foe = ball.possessor;
      if (foe && foe.team !== p.team) {
        const d = Math.hypot(ball.x - p.x, ball.y - p.y);
        if (d < KICK.tackleReach + AI.playerR) {
          popBallFree(world, p, foe);
        }
      }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.x = clamp(p.x, PITCH.x0 - 26, PITCH.x1 + 26);
    p.y = clamp(p.y, PITCH.y0 - 18, PITCH.y1 + 18);
    const spd = Math.hypot(p.vx, p.vy);
    p.stride += spd * dt * 0.055;
  }
  // Soft separation so players never stack into one clump.
  for (let i = 0; i < world.players.length; i++) {
    for (let j = i + 1; j < world.players.length; j++) {
      const a = world.players[i], b = world.players[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = AI.playerR * 2;
      if (d > 0.001 && d < min) {
        const push = ((min - d) / min) * AI.separationK * dt * 0.5;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }
  // Post-integration positional depenetration, 2 passes: overlapping
  // pairs are pushed apart by half the overlap each, so bodies can
  // never merge even when steering outguns the soft push.
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < world.players.length; i++) {
      for (let j = i + 1; j < world.players.length; j++) {
        const a = world.players[i], b = world.players[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = AI.playerR * 2;
        if (d > 0.001 && d < min) {
          const push = (min - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          a.x = clamp(a.x - nx * push, PITCH.x0 - 26, PITCH.x1 + 26);
          a.y = clamp(a.y - ny * push, PITCH.y0 - 18, PITCH.y1 + 18);
          b.x = clamp(b.x + nx * push, PITCH.x0 - 26, PITCH.x1 + 26);
          b.y = clamp(b.y + ny * push, PITCH.y0 - 18, PITCH.y1 + 18);
        }
      }
    }
  }
  // Dribble pocket: the ball rides just ahead of its carrier.
  const carrier = ball.possessor;
  if (carrier) {
    ball.x = carrier.x + Math.cos(carrier.face) * KICK.dribbleAhead;
    ball.y = carrier.y + Math.sin(carrier.face) * KICK.dribbleAhead;
    ball.z = 0;
    ball.vx = carrier.vx; ball.vy = carrier.vy; ball.vz = 0;
  }
}

function steerToward(p, wantVx, wantVy, maxDelta) {
  const dx = wantVx - p.vx, dy = wantVy - p.vy;
  const d = Math.hypot(dx, dy);
  if (d <= maxDelta || d < 0.001) { p.vx = wantVx; p.vy = wantVy; return; }
  p.vx += (dx / d) * maxDelta;
  p.vy += (dy / d) * maxDelta;
}

function popBallFree(world, tackler, foe) {
  const ball = world.ball;
  const ang = Math.atan2(tackler.y - foe.y, tackler.x - foe.x);
  kickBall(ball, KICK.tacklePop, ang, 60, 0, tackler.team, tackler.id);
  foe.stun = KICK.tackleStun;
  foe.kickCd = KICK.tackleStun;
  tackler.lungeT = 0;
  world.stats.tackles[tackler.team] = (world.stats.tackles[tackler.team] || 0) + 1;
  world.events.push({ type: 'tackle', x: ball.x, y: ball.y });
}

// A loose low ball couples to the nearest eligible player. The intended
// receiver wins ties while their lock is alive — but only once the
// ball is actually within reach, so a pass never teleports possession
// across the pitch to a far-away receiver.
export function coupleBall(world) {
  const ball = world.ball;
  if (!ball.free || ball.z >= 18) return;
  let best = null, bestD = KICK.dribblePocket;
  for (const p of world.players) {
    if (p.stun > 0 || p.kickCd > 0 || p.role === 'GK') continue;
    const d = Math.hypot(ball.x - p.x, ball.y - p.y);
    if (world.receiverId === p.id && world.receiverLockT > 0 && d < 30) {
      best = p; bestD = 0; break;
    }
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best) {
    ball.possessor = best;
    ball.free = false;
    ball.lastTeam = best.team;
    ball.lastId = best.id;
    ball.trail.length = 0;
    if (world.receiverId === best.id) {
      world.stats.passesDone[best.team] = (world.stats.passesDone[best.team] || 0) + 1;
      world.receiverId = null;
      world.receiverLockT = 0;
    }
  }
}

// Ground / through pass toward the aim point, magnetically assisted
// toward the open teammate inside the aim cone, led ahead of their run.
export function executePass(world, player, aim, charge) {
  const ball = world.ball;
  const mates = squadOf(world.players, player.team).filter((m) => m !== player && m.role !== 'GK');
  const aimAng = angleTo(player.x, player.y, aim.x, aim.y);
  let target = null, targetScore = -Infinity;
  for (const m of mates) {
    const d = Math.hypot(m.x - player.x, m.y - player.y);
    if (d < 30) continue;
    const ang = angleTo(player.x, player.y, m.x, m.y);
    const diff = Math.abs(((ang - aimAng + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (diff < (KICK.passAssistDeg * Math.PI) / 180) {
      const score = 1000 - d + (m.x - player.x) * (player.team === 'home' ? 0.2 : -0.2);
      if (score > targetScore) { targetScore = score; target = m; }
    }
  }
  let tx = aim.x, ty = aim.y;
  if (target) {
    tx = target.x + target.vx * 0.22;
    ty = target.y + target.vy * 0.22;
    world.receiverId = target.id;
    world.receiverLockT = 0.65;
  }
  const ang = angleTo(player.x, player.y, tx, ty);
  const speed = lerp(KICK.passMin, KICK.passMax, charge);
  const vz = lerp(KICK.passVzMin, KICK.passVzMax, charge);
  kickBall(ball, speed, ang, vz, 0, player.team, player.id);
  player.kickCd = KICK.kickCooldown;
  player.face = ang;
  world.stats.passes[player.team] = (world.stats.passes[player.team] || 0) + 1;
  world.events.push({ type: 'pass', power: charge, x: ball.x, y: ball.y });
}

// Lofted chip: clears lunging defenders, floats a cross or switch.
export function executeLob(world, player, aim, charge) {
  const ball = world.ball;
  const mates = squadOf(world.players, player.team).filter((m) => m !== player);
  let target = null;
  let bestD = Infinity;
  for (const m of mates) {
    const d = Math.hypot(m.x - aim.x, m.y - aim.y);
    if (d < bestD) { bestD = d; target = m; }
  }
  let tx = aim.x, ty = aim.y;
  if (target && bestD < 140) {
    tx = target.x + target.vx * 0.3;
    ty = target.y + target.vy * 0.3;
    world.receiverId = target.id;
    world.receiverLockT = 0.9;
  }
  const ang = angleTo(player.x, player.y, tx, ty);
  const speed = lerp(KICK.lobMin, KICK.lobMax, charge);
  const vz = lerp(KICK.lobVzMin, KICK.lobVzMax, charge);
  // A lofted cross bends gently (spin capped at 0.35) instead of
  // overshooting its target.
  const cross = Math.sin(ang - player.face);
  const spin = clamp(cross * 0.35, -0.35, 0.35);
  kickBall(ball, speed, ang, vz, spin, player.team, player.id);
  player.kickCd = KICK.kickCooldown;
  player.face = ang;
  world.stats.passes[player.team] = (world.stats.passes[player.team] || 0) + 1;
  world.events.push({ type: 'lob', power: charge, x: ball.x, y: ball.y });
}

// Charged rising shot: low driven, top-corner riser, or overcooked rocket.
export function executeShot(world, player, aim, charge) {
  const ball = world.ball;
  const goalX = player.team === 'home' ? GOAL.rightX : GOAL.leftX;
  const aimY = clamp(aim.y, GOAL.mouthTop + 12, GOAL.mouthBottom - 12);
  const ang = angleTo(player.x, player.y, goalX, aimY);
  let speed, vz;
  if (charge < KICK.shotLowBand) {
    speed = lerp(KICK.shotLow[0], KICK.shotLow[1], charge / KICK.shotLowBand);
    vz = lerp(KICK.shotLowVz[0], KICK.shotLowVz[1], charge / KICK.shotLowBand);
  } else if (charge < KICK.shotRiseBand) {
    const t = (charge - KICK.shotLowBand) / (KICK.shotRiseBand - KICK.shotLowBand);
    speed = lerp(KICK.shotRise[0], KICK.shotRise[1], t);
    vz = lerp(KICK.shotRiseVz[0], KICK.shotRiseVz[1], t);
  } else {
    const t = (charge - KICK.shotRiseBand) / (1 - KICK.shotRiseBand);
    speed = lerp(KICK.shotRocket[0], KICK.shotRocket[1], t);
    vz = lerp(KICK.shotRocketVz[0], KICK.shotRocketVz[1], t);
  }
  // Cross-body curl: striking across the body bends the ball visibly
  // (spin 0.45 bends a 220 px strike ~16-19 px around a diving keeper).
  const cross = Math.sin(ang - player.face);
  const spin = clamp(cross * 0.45, -0.45, 0.45);
  kickBall(ball, speed, ang, vz, spin, player.team, player.id);
  player.kickCd = KICK.kickCooldown;
  player.face = ang;
  world.stats.shots[player.team] = (world.stats.shots[player.team] || 0) + 1;
  world.events.push({ type: 'shot', power: charge, x: ball.x, y: ball.y });
}

// Press lunge: a 0.22 s burst at the ball carrier. Costs stamina and
// leaves a 0.40 s recovery on a miss, so timing beats mashing.
export function attemptTackle(world, player) {
  if (player.lungeCd > 0 || player.stamina < STAMINA.lungeCost) return false;
  player.stamina -= STAMINA.lungeCost;
  player.recoverT = 0;
  player.lungeT = 0.22;
  player.lungeCd = 0.62;
  const ball = world.ball;
  const foe = ball.possessor;
  const ang = foe ? angleTo(player.x, player.y, foe.x, foe.y) : player.face;
  player.face = ang;
  player.vx = Math.cos(ang) * SPEEDS.tackleLunge;
  player.vy = Math.sin(ang) * SPEEDS.tackleLunge;
  world.events.push({ type: 'lunge', x: player.x, y: player.y });
  return true;
}

// Switch control to the teammate nearest a point (or nearest the ball).
export function switchPlayer(world, point) {
  const mates = squadOf(world.players, 'home').filter((m) => m.role !== 'GK');
  let best = null, bestD = Infinity;
  for (const m of mates) {
    const d = point
      ? Math.hypot(m.x - point.x, m.y - point.y)
      : Math.hypot(m.x - world.ball.x, m.y - world.ball.y);
    if (d < bestD) { bestD = d; best = m; }
  }
  if (best) {
    for (const m of mates) m.controlled = false;
    best.controlled = true;
    world.controlledId = best.id;
  }
  return best;
}
