// FLOODLIGHT SIX — 2.5D ball: z-height physics, spin curl, post and
// crossbar collisions, goal-line verdicts, and a live spring-mesh net.
// The ball is stepped in 4 sub-steps per tick so an 880 px/s rocket
// can never tunnel through a 5 px post.
import { GOAL, NET, PHYSICS, clamp } from './config.js';

export function createBall() {
  return {
    x: 640, y: 378, z: 0,
    vx: 0, vy: 0, vz: 0, spin: 0,
    px: 640, py: 378, pz: 0,
    trail: [], lastTeam: 'home', lastId: null,
    possessor: null, free: true,
  };
}

// Launch the ball from a kick. Angle is the ground-plane direction,
// vz the vertical launch, spin the Magnus curl in [-1, 1].
export function kickBall(ball, speed, angle, vz, spin, team, playerId) {
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  ball.vz = vz;
  ball.spin = clamp(spin, -1, 1);
  ball.lastTeam = team;
  ball.lastId = playerId;
  ball.possessor = null;
  ball.free = true;
  ball.trail.length = 0;
}

// One fixed step. Returns per-step events the match turns into sound.
// Previous position is kept so the goal-line check can interpolate
// the exact crossing height (no crossbar tunnelling).
export function stepBall(ball, dt) {
  const events = { post: false, bar: false, bounce: false, net: false };
  ball.px = ball.x; ball.py = ball.y; ball.pz = ball.z;
  const sub = PHYSICS.subSteps;
  const sdt = dt / sub;
  for (let i = 0; i < sub; i++) {
    stepBallSub(ball, sdt, events);
  }
  ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > PHYSICS.trailLen) ball.trail.shift();
  return events;
}

function stepBallSub(ball, dt, events) {
  const px = ball.x, py = ball.y;
  // Vertical: gravity pulls z down; turf bounce keeps the ball honest.
  if (ball.z > 0 || ball.vz !== 0) ball.vz -= PHYSICS.gravityZ * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  if (ball.z <= 0) {
    if (ball.vz < 0) {
      const impact = Math.abs(ball.vz);
      if (impact < PHYSICS.bounceCut) {
        ball.vz = 0;
      } else {
        ball.vz = -ball.vz * PHYSICS.bounceKeep;
        // A low skim pass (impact < 45) keeps its pace: no sudden 14%
        // micro-bounce drag notch, no overshoot past 400 px.
        if (impact >= PHYSICS.bounceGate) {
          ball.vx *= PHYSICS.bounceHorizontal;
          ball.vy *= PHYSICS.bounceHorizontal;
        }
        events.bounce = true;
      }
    }
    ball.z = 0;
  }
  // Drag: heavy rolling drag on turf, light drag in the air.
  const drag = ball.z > 0.5 ? PHYSICS.airDrag : PHYSICS.rollDrag;
  const keep = Math.exp(-drag * dt);
  ball.vx *= keep;
  ball.vy *= keep;
  // Magnus curl while airborne.
  if (ball.z > 2 && ball.spin !== 0) {
    const speed = Math.hypot(ball.vx, ball.vy);
    const a = ball.spin * speed * PHYSICS.magnus;
    const len = Math.max(speed, 1);
    ball.vx += (-ball.vy / len) * a * dt;
    ball.vy += (ball.vx / len) * a * dt;
    ball.spin *= Math.exp(-PHYSICS.spinDecay * dt);
  }
  // Swept segment-circle post check: the travelled segment is tested
  // against each post, so even a 900 px/s rocket cannot tunnel past
  // a 5 px post between sub-steps. Discrete overlap stays as backstop.
  sweptPost(ball, px, py, events);
  for (const post of [...GOAL.leftPosts, ...GOAL.rightPosts]) {
    const dx = ball.x - post.x, dy = ball.y - post.y;
    const d = Math.hypot(dx, dy);
    const minD = PHYSICS.ballR + GOAL.postR;
    if (d < minD && d > 0.001 && ball.z <= GOAL.barZ + 6) {
      const nx = dx / d, ny = dy / d;
      const dot = ball.vx * nx + ball.vy * ny;
      if (dot < 0) {
        ball.vx = (ball.vx - 2 * dot * nx) * PHYSICS.postRestitution;
        ball.vy = (ball.vy - 2 * dot * ny) * PHYSICS.postRestitution;
        ball.x = post.x + nx * minD;
        ball.y = post.y + ny * minD;
        events.post = true;
      }
    }
  }
}

// Segment (px,py)->(ball.x,ball.y) vs a post circle: reflect the ball
// at the closest point of approach, repositioned onto the circle.
function sweptPost(ball, px, py, events) {
  for (const post of [...GOAL.leftPosts, ...GOAL.rightPosts]) {
    const dx = ball.x - px, dy = ball.y - py;
    const len2 = dx * dx + dy * dy;
    let t = 0;
    if (len2 > 0) t = clamp(((post.x - px) * dx + (post.y - py) * dy) / len2, 0, 1);
    const cx = px + dx * t, cy = py + dy * t;
    let nx = cx - post.x, ny = cy - post.y;
    let d = Math.hypot(nx, ny);
    const minD = PHYSICS.ballR + GOAL.postR;
    if (d >= minD || ball.z > GOAL.barZ + 6) continue;
    if (d < 0.001) {
      // Dead-centre hit: use the incoming direction as the normal.
      const sp = Math.hypot(ball.vx, ball.vy) || 1;
      nx = -ball.vx / sp; ny = -ball.vy / sp;
      d = 1;
    } else {
      nx /= d; ny /= d;
    }
    const nDot = ball.vx * nx + ball.vy * ny;
    if (nDot >= 0) continue;
    ball.vx = (ball.vx - 2 * nDot * nx) * PHYSICS.postRestitution;
    ball.vy = (ball.vy - 2 * nDot * ny) * PHYSICS.postRestitution;
    ball.x = post.x + nx * minD;
    ball.y = post.y + ny * minD;
    events.post = true;
  }
}

// Where the ball is relative to a goal line, judged on its center.
// The height used is interpolated at the exact line crossing (from
// the previous tick position), so a fast ball cannot tunnel through
// the 44..50 crossbar band between samples.
// Returns 'home' | 'away' | 'bar' | 'over' | null.
export function checkGoalLine(ball) {
  const inMouth = ball.y > GOAL.mouthTop && ball.y < GOAL.mouthBottom;
  if (!inMouth) return null;
  let zAtLine = ball.z;
  if (ball.px !== undefined) {
    if (ball.px <= GOAL.rightX + PHYSICS.ballR && ball.x > GOAL.rightX + PHYSICS.ballR) {
      const t = (GOAL.rightX + PHYSICS.ballR - ball.px) / Math.max(ball.x - ball.px, 0.001);
      zAtLine = ball.pz + (ball.z - ball.pz) * t;
    } else if (ball.px >= GOAL.leftX - PHYSICS.ballR && ball.x < GOAL.leftX - PHYSICS.ballR) {
      const t = (GOAL.leftX - PHYSICS.ballR - ball.px) / Math.max(ball.x - ball.px, -0.001);
      zAtLine = ball.pz + (ball.z - ball.pz) * t;
    }
  }
  if (ball.x > GOAL.rightX + PHYSICS.ballR) {
    if (zAtLine <= GOAL.barZ) return 'home';
    if (zAtLine <= GOAL.barOverZ) return 'bar';
    return 'over';
  }
  if (ball.x < GOAL.leftX - PHYSICS.ballR) {
    if (zAtLine <= GOAL.barZ) return 'away';
    if (zAtLine <= GOAL.barOverZ) return 'bar';
    return 'over';
  }
  return null;
}

// True 3D crossbar: a ball in the 44..50 z band bounces off the bar.
export function bounceOffBar(ball) {
  ball.vx *= -0.55;
  ball.vz = Math.abs(ball.vz) * 0.4 + 40;
  ball.x = ball.x > GOAL.rightX ? GOAL.rightX - PHYSICS.ballR : GOAL.leftX + PHYSICS.ballR;
}

// A goal's back/side net as an 8 x 5 spring-mass grid. The whole
// perimeter is pinned at posts, crossbar, and turf; interior nodes
// ride soft anchor + neighbour springs, so a shot bulges the mesh
// and it settles slowly instead of snapping flat.
export function createNet(side) {
  const cols = NET.cols, rows = NET.rows;
  const x0 = side === 'left' ? GOAL.leftX : GOAL.rightX;
  const x1 = side === 'left' ? GOAL.leftX - GOAL.depth : GOAL.rightX + GOAL.depth;
  const nodes = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const y = GOAL.mouthTop + ((GOAL.mouthBottom - GOAL.mouthTop) * r) / (rows - 1);
      const x = x0 + ((x1 - x0) * c) / (cols - 1);
      nodes.push({
        x, y, dx: 0, dy: 0, vx: 0, vy: 0,
        pinned: c === 0 || c === cols - 1 || r === 0 || r === rows - 1,
      });
    }
  }
  return { side, cols, rows, nodes, pocketT: 0, pocketX: 0, pocketY: 0 };
}

// Semi-implicit (symplectic) Euler, 2 sub-steps per tick: soft anchor
// springs pull nodes home, 4-connected neighbour springs spread the
// ripple, damping settles it slowly. A live ball pocket pushes the
// mesh outward for 0.28 s after impact.
export function stepNetMesh(net, dt) {
  const h = dt / NET.subSteps;
  for (let s = 0; s < NET.subSteps; s++) {
    for (let i = 0; i < net.nodes.length; i++) {
      const n = net.nodes[i];
      if (n.pinned) { n.dx = 0; n.dy = 0; n.vx = 0; n.vy = 0; continue; }
      let fx = -NET.kAnchor * n.dx - NET.damping * n.vx;
      let fy = -NET.kAnchor * n.dy - NET.damping * n.vy;
      const r = Math.floor(i / net.cols), c = i % net.cols;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= net.rows || nc < 0 || nc >= net.cols) continue;
        const nb = net.nodes[nr * net.cols + nc];
        fx += NET.kNeighbor * (nb.dx - n.dx);
        fy += NET.kNeighbor * (nb.dy - n.dy);
      }
      // Ball-pocket sustain: while the ball sits in the net, keep
      // pushing the mesh outward so the bulge survives to t = 0.35 s.
      if (net.pocketT > 0) {
        const d = Math.hypot(n.x - net.pocketX, n.y - net.pocketY);
        if (d < NET.influenceR) {
          const fall = Math.pow(1 - d / NET.influenceR, 1.5);
          const dir = net.side === 'left' ? -1 : 1;
          fx += dir * NET.pocketPush * fall;
        }
      }
      n.vx += fx * h;
      n.vy += fy * h;
      const sp = Math.hypot(n.vx, n.vy);
      if (sp > NET.maxVel) { n.vx *= NET.maxVel / sp; n.vy *= NET.maxVel / sp; }
      n.dx += n.vx * h;
      n.dy += n.vy * h;
      const bulge = Math.hypot(n.dx, n.dy);
      if (bulge > NET.maxBulge) { n.dx *= NET.maxBulge / bulge; n.dy *= NET.maxBulge / bulge; }
    }
    if (net.pocketT > 0) net.pocketT -= h;
  }
}

// A ball entering the net shoves the nearest nodes outward. The
// impulse uses the pre-deceleration ball speed, floored so even a
// soft tap-in still ripples the mesh.
export function netImpulse(net, x, y, speed) {
  const vel = Math.max(speed, NET.minImpulseVel) * NET.impulseScale;
  for (const n of net.nodes) {
    if (n.pinned) continue;
    const d = Math.hypot(n.x - x, n.y - y);
    if (d >= NET.influenceR) continue;
    const fall = Math.pow(1 - d / NET.influenceR, 1.35);
    const dir = net.side === 'left' ? -1 : 1;
    n.vx += dir * vel * fall;
    n.vy += (y - n.y) * 0.02 * vel * fall;
  }
}
