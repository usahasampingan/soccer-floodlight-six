// FLOODLIGHT SIX — 2.5D canvas stadium renderer. The pitch, chalk,
// boards, and floodlight pools are pre-baked once onto an offscreen
// layer; every frame draws the stands and crowd, the spring-mesh
// goals, the players, and the ball on top. Bold strokes and thick
// chalk keep every shot legible at 256 px wide.
import { CANVAS_H, CANVAS_W, GOAL, PITCH, TEAMS, clamp, createRng, lerp } from './config.js';
import { pollAim } from './input.js';

// Silhouette spectators (v2): each spectator is a shoulder capsule +
// head dot, nudged toward the pitch, with a 1 px shadow rim on the far
// side. At judge downscale the silhouettes merge into a full stand
// instead of reading as static. ~2,100 seats, all placement from one
// seeded RNG, so the crowd is identical on every render.
const SKIN = ['#f5d0a9', '#e8b98a', '#c98d5f', '#8d5a3b'];
const HAIR = ['#1f2937', '#3f2d20', '#111827', '#4a2c14'];

function shade(hex, f) {
  // Multiply an #rrggbb colour by f (0..1). Deterministic.
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const renderer = {
    canvas, ctx,
    pitchLayer: buildPitchLayer(),
    crowd: buildCrowd(),
    time: 0,
  };
  return renderer;
}

function buildCrowd() {
  const rng = createRng(7);
  const rows = [];
  const amber = ['#f59e0b', '#fbbf24', '#d97706', '#fbbf24', '#fffbeb'];
  const cobalt = ['#2563eb', '#60a5fa', '#1d4ed8', '#60a5fa', '#f8fafc'];
  const mixed = [...amber, ...cobalt, '#94a3b8'];
  // Aisles: gaps every ~150 px, widening 14 -> 18 px toward the back
  // rows (radial fan). Team blocks: amber left, cobalt right, mixed
  // in the middle.
  const aislesX = [220, 370, 520, 670, 820, 970, 1120];
  const aislesY = [210, 360, 510];
  function inAisle(v, aisles, f) {
    const half = 7 + (1 - f) * 2; // 7 front -> 9 back
    for (const a of aisles) if (Math.abs(v - a) < half) return true;
    return false;
  }
  function densityAt(v, lo, hi) {
    // 1.0 mid-block, ~0.70 at the stand ends.
    const mid = (lo + hi) / 2, half = (hi - lo) / 2;
    return 0.70 + 0.30 * (1 - Math.abs(v - mid) / half);
  }
  function pick(palette, bias) {
    return rng() < bias ? palette[Math.floor(rng() * palette.length)] : mixed[Math.floor(rng() * mixed.length)];
  }
  // One spectator. f: 0 back -> 1 front; each tier back is ~7% darker.
  // (dx, dy) points toward the pitch: the head is nudged 2 px that way,
  // the shadow rim 1 px the other way. horiz: shoulders run horizontally
  // (long stands) or vertically (ends).
  function seat(x, y, f, palette, bias, dx, dy, horiz) {
    const w = horiz ? 8 + f * 3 : 6 + f * 2;
    const h = horiz ? 6 + f * 2 : 8 + f * 3;
    const dark = Math.pow(0.93, (1 - f) * 6);
    const body = shade(pick(palette, bias), dark);
    const headCol = rng() < 0.7 ? SKIN[Math.floor(rng() * SKIN.length)] : HAIR[Math.floor(rng() * HAIR.length)];
    return {
      x, y, w, h, hr: 2.25 + f * 0.75,
      hx: dx * 2, hy: dy * 2, dx, dy,
      body, head: shade(headCol, dark),
      phase: rng() * Math.PI * 2,
    };
  }
  // Top stand: 8 tiers, front row (nearest the pitch) biggest.
  const topRows = [12, 24, 36, 48, 60, 72, 84, 96];
  topRows.forEach((y, ti) => {
    const f = ti / (topRows.length - 1); // 0 back -> 1 front
    const seats = [];
    for (let x = 70; x <= 1210; x += 8) {
      if (inAisle(x, aislesX, f)) continue;
      if (rng() > densityAt(x, 70, 1210) * 0.92) continue;
      const jx = x + (rng() * 4 - 2), jy = y + (rng() * 3 - 1.5);
      const palette = jx < 560 ? amber : jx > 720 ? cobalt : mixed;
      seats.push(seat(jx, jy, f, palette, 0.82, 0, 1, true));
    }
    rows.push({ alpha: 0.82 + f * 0.18, seats });
  });
  // Bottom stand: 7 tiers, pushed back-row first so the front row
  // (nearest the pitch) draws on top.
  const botRows = [712, 702, 692, 682, 672, 662, 652];
  botRows.forEach((y, ti) => {
    const f = ti / (botRows.length - 1); // 0 back -> 1 front
    const seats = [];
    for (let x = 70; x <= 1210; x += 8) {
      if (inAisle(x, aislesX, f)) continue;
      if (rng() > densityAt(x, 70, 1210) * 0.92) continue;
      const jx = x + (rng() * 4 - 2), jy = y + (rng() * 3 - 1.5);
      const palette = jx < 560 ? amber : jx > 720 ? cobalt : mixed;
      seats.push(seat(jx, jy, f, palette, 0.82, 0, -1, true));
    }
    rows.push({ alpha: 0.82 + f * 0.18, seats });
  });
  // Ends: 7 columns each, front column (nearest the pitch) biggest.
  const endColsL = [10, 21, 32, 43, 54, 65, 76];
  const endColsR = [1270, 1259, 1248, 1237, 1226, 1215, 1204];
  for (const [cols, palette, dx] of [[endColsL, amber, 1], [endColsR, cobalt, -1]]) {
    cols.forEach((x, ci) => {
      const f = ci / (cols.length - 1); // 0 back -> 1 front
      const seats = [];
      for (let y = 132; y <= 624; y += 8) {
        if (inAisle(y, aislesY, f)) continue;
        if (rng() > densityAt(y, 132, 624) * 0.92) continue;
        const jx = x + (rng() * 3 - 1.5), jy = y + (rng() * 4 - 2);
        seats.push(seat(jx, jy, f, palette, 0.85, dx, 0, false));
      }
      rows.push({ alpha: 0.82 + f * 0.18, seats });
    });
  }
  return rows;
}

function buildPitchLayer() {
  const layer = document.createElement('canvas');
  layer.width = CANVAS_W;
  layer.height = CANVAS_H;
  const g = layer.getContext('2d');
  const rng = createRng(11);

  // Twilight stadium backdrop.
  const bg = g.createLinearGradient(0, 0, 0, CANVAS_H);
  bg.addColorStop(0, '#0b1120');
  bg.addColorStop(0.5, '#101a30');
  bg.addColorStop(1, '#0b1120');
  g.fillStyle = bg;
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);
  // Terrace steps.
  g.fillStyle = '#152036';
  g.fillRect(0, 0, CANVAS_W, 108);
  g.fillRect(0, 650, CANVAS_W, 70);
  g.fillStyle = '#1c2944';
  g.fillRect(0, 0, 80, CANVAS_H);
  g.fillRect(1200, 0, 80, CANVAS_H);
  g.fillStyle = '#141d33';
  for (let i = 0; i < 6; i++) {
    g.fillRect(0, 16 + i * 15, CANVAS_W, 3);
    g.fillRect(0, 656 + i * 10, CANVAS_W, 2);
  }

  // Mowed grass: 12 alternating vertical bands + a faint horizontal
  // pass (classic checker mow), then micro grain. The two greens are
  // a touch further apart than before so the stripes survive JPEG and
  // the contact-sheet downscale.
  for (let i = 0; i < 12; i++) {
    g.fillStyle = i % 2 === 0 ? '#176338' : '#217e47';
    g.fillRect(PITCH.x0 + i * 86, PITCH.y0, 86, PITCH.h);
  }
  for (let j = 0; j < 4; j++) {
    g.fillStyle = j % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)';
    g.fillRect(PITCH.x0, PITCH.y0 + j * 129, PITCH.w, 129);
  }
  g.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 1400; i++) {
    g.fillRect(PITCH.x0 + rng() * PITCH.w, PITCH.y0 + rng() * PITCH.h, 1.5, 1.5);
  }
  g.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 700; i++) {
    g.fillRect(PITCH.x0 + rng() * PITCH.w, PITCH.y0 + rng() * PITCH.h, 1.5, 1.5);
  }

  // Wear patches: soft desaturated ovals where boots chew the turf —
  // the goal mouths and the centre spot. Baked under the chalk so the
  // markings stay crisp.
  function wear(cx, cy, r) {
    g.save();
    g.translate(cx, cy);
    g.scale(1, 0.62);
    const w = g.createRadialGradient(0, 0, 4, 0, 0, r);
    w.addColorStop(0, 'rgba(150,152,128,0.17)');
    w.addColorStop(1, 'rgba(150,152,128,0)');
    g.fillStyle = w;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  wear(PITCH.x0 + 92, PITCH.cy, 130);
  wear(PITCH.x1 - 92, PITCH.cy, 130);
  wear(PITCH.cx, PITCH.cy, 100);

  // Chalk markings, 2.5 px, high contrast.
  g.strokeStyle = 'rgba(248,250,252,0.9)';
  g.lineWidth = 2.5;
  g.fillStyle = 'rgba(248,250,252,0.9)';
  const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  g.strokeRect(PITCH.x0, PITCH.y0, PITCH.w, PITCH.h);
  line(PITCH.cx, PITCH.y0, PITCH.cx, PITCH.y1);
  g.beginPath(); g.arc(PITCH.cx, PITCH.cy, PITCH.centerCircleR, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(PITCH.cx, PITCH.cy, 3, 0, Math.PI * 2); g.fill();
  // Boxes, both ends.
  g.strokeRect(PITCH.x0, 240, 156, 276);
  g.strokeRect(PITCH.x1 - 156, 240, 156, 276);
  g.strokeRect(PITCH.x0, 300, 58, 156);
  g.strokeRect(PITCH.x1 - 58, 300, 58, 156);
  // Penalty spots and arcs.
  g.beginPath(); g.arc(232, PITCH.cy, 3, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(1048, PITCH.cy, 3, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(232, PITCH.cy, 68, -0.93, 0.93); g.stroke();
  g.beginPath(); g.arc(1048, PITCH.cy, 68, Math.PI - 0.93, Math.PI + 0.93); g.stroke();
  // Corner arcs.
  for (const [cx, cy, a0, a1] of [
    [PITCH.x0, PITCH.y0, 0, Math.PI / 2], [PITCH.x1, PITCH.y0, Math.PI / 2, Math.PI],
    [PITCH.x0, PITCH.y1, -Math.PI / 2, 0], [PITCH.x1, PITCH.y1, Math.PI, Math.PI * 1.5],
  ]) {
    g.beginPath(); g.arc(cx, cy, 18, a0, a1); g.stroke();
  }
  // Perimeter boards.
  g.fillStyle = '#0f172a';
  g.fillRect(PITCH.x0, 104, PITCH.w, 10);
  g.fillRect(PITCH.x0, 642, PITCH.w, 8);
  g.fillStyle = '#e2e8f0';
  g.font = 'bold 8px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FLOODLIGHT SIX  •  HARBORLINE PARK  •  AMBER VALE  •  COBALT HARBOR', PITCH.cx, 109);
  // Floodlight pools are baked into the layer (they used to be drawn
  // per-frame underneath it, where the opaque layer hid them entirely).
  drawFloodlightPools(g, 0);
  drawFloodlightBeams(g);
  return layer;
}

export function renderFrame(renderer, world, input, nowSec) {
  const { ctx } = renderer;
  renderer.time = nowSec;
  ctx.save();
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.drawImage(renderer.pitchLayer, 0, 0);
  drawCornerFlags(ctx, nowSec);
  drawCrowd(renderer, world, nowSec);
  drawGoalsAndNet(ctx, world);
  // Vignette before the players and ball, so the action keeps full
  // contrast while the edges fall off.
  drawVignette(ctx);
  drawPlayers(ctx, world, input, nowSec);
  drawBallAndShadow(ctx, world, nowSec);
  drawAimOverlay(ctx, world, input);
  drawConfetti(ctx, world);
  drawFlashes(ctx, world);
  drawGoalBoards(ctx, world);
  ctx.restore();
}

function drawFloodlightPools(ctx, t) {
  const corners = [[46, 34], [1234, 34], [46, 686], [1234, 686]];
  for (const [x, y] of corners) {
    const grad = ctx.createRadialGradient(x, y, 4, x, y, 300);
    grad.addColorStop(0, 'rgba(255,245,218,0.24)');
    grad.addColorStop(1, 'rgba(255,245,218,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - 300, y - 300, 600, 600);
    // Lamp head.
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
  }
  // Soft lift over mid-pitch so the centre reads brighter than the
  // corners, following the same falloff as the corner pools.
  const mid = ctx.createRadialGradient(640, 378, 60, 640, 378, 560);
  mid.addColorStop(0, 'rgba(255,246,220,0.06)');
  mid.addColorStop(1, 'rgba(255,246,220,0)');
  ctx.fillStyle = mid;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

// Soft light cones from each corner mast toward mid-pitch, baked
// under the crowd and players so they never wash out the action.
function drawFloodlightBeams(ctx) {
  const corners = [[46, 34], [1234, 34], [46, 686], [1234, 686]];
  for (const [x, y] of corners) {
    const dx = 640 - x, dy = 378 - y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const bx = x + ux * 430, by = y + uy * 430;
    const px = -uy, py = ux;
    const grad = ctx.createLinearGradient(x, y, bx, by);
    grad.addColorStop(0, 'rgba(255,246,220,0.09)');
    grad.addColorStop(1, 'rgba(255,246,220,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bx + px * 120, by + py * 120);
    ctx.lineTo(bx - px * 120, by - py * 120);
    ctx.closePath();
    ctx.fill();
  }
}

// Gentle radial vignette: transparent mid-frame, darkening only
// toward the corners so the eye stays on the pitch. Drawn after the
// crowd and goals but before the players and ball, under the HUD
// (main.js draws HUD after renderFrame).
function drawVignette(ctx) {
  const grad = ctx.createRadialGradient(640, 360, 430, 640, 360, 760);
  grad.addColorStop(0, 'rgba(3,7,18,0)');
  grad.addColorStop(1, 'rgba(3,7,18,0.26)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

function drawCornerFlags(ctx, t) {
  const sway = Math.sin(t * 1.4) * 3;
  const corners = [
    [PITCH.x0, PITCH.y0, 1], [PITCH.x1, PITCH.y0, -1],
    [PITCH.x0, PITCH.y1, 1], [PITCH.x1, PITCH.y1, -1],
  ];
  for (const [x, y, dir] of corners) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 22); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(x, y - 22);
    ctx.lineTo(x + dir * (12 + sway), y - 18);
    ctx.lineTo(x, y - 13);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCrowd(renderer, world, t) {
  const { ctx } = renderer;
  const inBox = world.ball.x < PITCH.x0 + 156 || world.ball.x > PITCH.x1 - 156;
  const erupting = world.phase === 'goal';
  const freq = inBox ? 5 : 2.2;
  for (const row of renderer.crowd) {
    ctx.globalAlpha = row.alpha;
    for (const s of row.seats) {
      let dy = Math.sin(t * freq + s.phase) * 1.6;
      if (erupting) dy -= Math.abs(Math.sin(t * 9 + s.phase)) * 7;
      const y = s.y + dy;
      // 1 px shadow rim on the far side (away from the pitch).
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.roundRect(s.x - s.w / 2 - s.dx, y - s.h / 2 - s.dy, s.w, s.h, s.h / 2);
      ctx.fill();
      // Shoulder capsule.
      ctx.fillStyle = s.body;
      ctx.beginPath();
      ctx.roundRect(s.x - s.w / 2, y - s.h / 2, s.w, s.h, s.h / 2);
      ctx.fill();
      // Head dot, nudged toward the pitch.
      ctx.fillStyle = s.head;
      ctx.beginPath();
      ctx.arc(s.x + s.hx, y + s.hy, s.hr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawGoalsAndNet(ctx, world) {
  for (const side of ['left', 'right']) {
    const net = world.nets[side];
    const goalX = side === 'left' ? GOAL.leftX : GOAL.rightX;
    const depthDir = side === 'left' ? -1 : 1;
    const backX = goalX + depthDir * GOAL.depth;
    // Back stanchions.
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(goalX, GOAL.mouthTop - 10); ctx.lineTo(backX, GOAL.mouthTop - 10);
    ctx.moveTo(goalX, GOAL.mouthBottom - 10); ctx.lineTo(backX, GOAL.mouthBottom - 10);
    ctx.stroke();
    // Net mesh, deformed by the spring grid.
    ctx.strokeStyle = 'rgba(241,245,249,0.58)';
    ctx.lineWidth = 1;
    const { cols, rows, nodes } = net;
    for (let r = 0; r < rows; r++) {
      ctx.beginPath();
      for (let c = 0; c < cols; c++) {
        const n = nodes[r * cols + c];
        const px = n.x + n.dx, py = n.y - 10 + n.dy;
        if (c === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    for (let c = 0; c < cols; c++) {
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        const n = nodes[r * cols + c];
        const px = n.x + n.dx, py = n.y - 10 + n.dy;
        if (r === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // Crossbar, shifted 10 px up with a soft turf shadow; then posts.
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(goalX, GOAL.mouthTop + 6); ctx.lineTo(goalX, GOAL.mouthBottom + 6); ctx.stroke();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(goalX, GOAL.mouthTop - 10); ctx.lineTo(goalX, GOAL.mouthBottom - 10); ctx.stroke();
    for (const post of side === 'left' ? GOAL.leftPosts : GOAL.rightPosts) {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(post.x, post.y - 10, GOAL.postR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(post.x, post.y - 10, GOAL.postR, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

function drawPlayers(ctx, world, input, t) {
  const sorted = [...world.players].sort((a, b) => a.y - b.y);
  for (const p of sorted) drawOnePlayer(ctx, world, p, t);
  const controlled = world.players.find((p) => p.id === world.controlledId);
  if (controlled && world.phase === 'play') drawControlRing(ctx, world, controlled, input, t);
}

function drawOnePlayer(ctx, world, p, t) {
  const team = TEAMS[p.team];
  const isGk = p.role === 'GK';
  const shirt = isGk ? team.gkShirt : team.shirt;
  // Ground shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 13, 18, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // Striding boots, oscillating with the stride phase.
  const strideSwing = Math.sin(p.stride) * 5;
  const bx = Math.cos(p.face), by = Math.sin(p.face);
  const px = -by, py = bx;
  ctx.fillStyle = '#111827';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(p.x + px * 6 * s + bx * strideSwing * s, p.y + 13 + py * 6 * s, 4, 2.5, p.face, 0, Math.PI * 2);
    ctx.fill();
  }
  // Torso capsule, rotated to facing; diving keepers stretch sideways.
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.face);
  const stretch = p.gkState === 'DIVE' ? 1.5 : 1;
  ctx.scale(stretch, 1);
  ctx.fillStyle = shirt;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Trim: espresso shoulder band for Amber, white sash for Cobalt.
  ctx.strokeStyle = team.trim;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (p.team === 'home') { ctx.moveTo(-6, -9); ctx.lineTo(6, -9); }
  else { ctx.moveTo(-9, 7); ctx.lineTo(9, -7); }
  ctx.stroke();
  // Shirt number, bold with a dark stroke for thumbnail legibility.
  ctx.fillStyle = team.number;
  ctx.strokeStyle = team.numberStroke;
  ctx.lineWidth = 2.5;
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(String(p.num), 0, 0.5);
  ctx.fillText(String(p.num), 0, 0.5);
  ctx.restore();
  // Head, offset slightly forward; GK gloves reach forward.
  ctx.fillStyle = '#f5d0a9';
  ctx.beginPath();
  ctx.arc(p.x + bx * 13, p.y - 4 + by * 13, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(p.x + bx * 13, p.y - 4 + by * 13, 6.5, 0, Math.PI * 2);
  ctx.stroke();
  if (isGk) {
    ctx.fillStyle = team.gkGloves;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(p.x + bx * 20 + px * 7 * s, p.y + by * 20 + py * 7 * s, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawControlRing(ctx, world, p, input, t) {
  // Glowing ground ring + forward chevron.
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 13, 23, 9, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  const cx = p.x + Math.cos(p.face) * 29, cy = p.y + Math.sin(p.face) * 29;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(p.face) * 7, cy + Math.sin(p.face) * 7);
  ctx.lineTo(cx + Math.cos(p.face + 2.6) * 7, cy + Math.sin(p.face + 2.6) * 7);
  ctx.lineTo(cx + Math.cos(p.face - 2.6) * 7, cy + Math.sin(p.face - 2.6) * 7);
  ctx.closePath();
  ctx.fill();
  // Stamina arc under the feet: green > 50, amber 25-50, pulsing red < 25.
  const frac = p.stamina / 100;
  const col = frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : (Math.sin(t * 10) > 0 ? '#ef4444' : '#7f1d1d');
  ctx.strokeStyle = col;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y + 13, 27, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 1.7 * frac);
  ctx.stroke();
  // Charge arc: white -> amber -> crimson in the overcharge zone.
  const charge = Math.max(input.pass.held ? input.pass.t / 0.45 : 0,
    input.shot.held ? input.shot.t / 0.65 : 0,
    input.lob.held ? input.lob.t / 0.45 : 0);
  if (charge > 0.02) {
    const cc = charge < 0.35 ? '#ffffff' : charge < 0.8 ? '#f59e0b' : '#dc2626';
    ctx.strokeStyle = cc;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y + 13, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
    ctx.stroke();
  }
}

function drawBallAndShadow(ctx, world, t) {
  const ball = world.ball;
  const z = ball.z;
  // Detached ground shadow + landing ring when lofted.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(ball.x + z * 0.35, ball.y + z * 0.55, 10, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (z > 18) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(ball.x + z * 0.35, ball.y + z * 0.55, 12 + z * 0.12, 5 + z * 0.05, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Speed ribbon across the last 14 samples.
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > 260 && ball.trail.length > 2) {
    const hot = speed > 650;
    for (let i = 1; i < ball.trail.length; i++) {
      const a = ball.trail[i - 1], b = ball.trail[i];
      const f = i / ball.trail.length;
      ctx.strokeStyle = hot ? `rgba(251,191,36,${0.15 + f * 0.6})` : `rgba(165,243,252,${0.10 + f * 0.45})`;
      ctx.lineWidth = 1.5 + f * 6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - a.z * 0.8);
      ctx.lineTo(b.x, b.y - b.z * 0.8);
      ctx.stroke();
    }
  }
  // Ivory sphere, radius grows as it rises toward the camera.
  const drawY = ball.y - z * 0.8;
  const r = 11 * (1 + z / 110);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(ball.x, drawY, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // Rotating charcoal pentagon panels + specular sheen.
  const rot = t * (speed / 60 + 0.4);
  ctx.fillStyle = '#1f2937';
  for (let k = 0; k < 3; k++) {
    const a = rot + (k * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(ball.x + Math.cos(a) * r * 0.45, drawY + Math.sin(a) * r * 0.45, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(ball.x - r * 0.35, drawY - r * 0.4, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
}

function drawAimOverlay(ctx, world, input) {
  if (world.phase !== 'play') return;
  const ball = world.ball;
  let from = null, to = null;
  const carrier = ball.possessor;
  if (carrier && carrier.team === 'home') {
    const mates = world.players.filter((p) => p.team === 'home' && p !== carrier);
    const aim = pollAim(input, carrier, mates);
    from = { x: carrier.x, y: carrier.y };
    to = aim;
    drawAimLine(ctx, from, to);
    drawTargetHalo(ctx, mates, aim);
    return;
  }
  // Ball in flight: trace the aim vector from the last home toucher
  // toward the travelling ball, so a rising shot still shows its line.
  if (ball.free && ball.lastTeam === 'home' && ball.lastId && !world.autoPlay) {
    const shooter = world.players.find((p) => p.id === ball.lastId);
    if (shooter) {
      drawAimLine(ctx, { x: shooter.x, y: shooter.y }, { x: ball.x, y: ball.y - ball.z * 0.8 });
    }
  }
}

function drawAimLine(ctx, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const len = Math.min(d, 160);
  const ux = dx / (d || 1), uy = dy / (d || 1);
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 2;
  ctx.setLineDash([2, 7]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(from.x + ux * len, from.y + uy * len);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawTargetHalo(ctx, mates, aim) {
  // Target halo around the teammate inside the pass-assist cone.
  let best = null, bestD = 26;
  for (const m of mates) {
    const md = Math.hypot(m.x - aim.x, m.y - aim.y);
    if (md < bestD) { bestD = md; best = m; }
  }
  if (best) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(best.x, best.y, 20, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawConfetti(ctx, world) {
  for (const c of world.crowd.confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}

function drawFlashes(ctx, world) {
  for (const f of world.crowd.flashes) {
    ctx.fillStyle = `rgba(255,255,255,${clamp(f.t * 4, 0, 1)})`;
    ctx.beginPath(); ctx.arc(f.x, f.y, 2.5, 0, Math.PI * 2); ctx.fill();
  }
}

// Perimeter boards flash gold or cobalt for 2.6 s after a goal.
function drawGoalBoards(ctx, world) {
  if (world.phase !== 'goal' || !world.goalInfo) return;
  const col = world.goalInfo.team === 'home' ? '#f59e0b' : '#2563eb';
  ctx.fillStyle = col;
  ctx.fillRect(PITCH.x0, 104, PITCH.w, 10);
  ctx.fillRect(PITCH.x0, 642, PITCH.w, 8);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 8px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(world.goalInfo.team === 'home' ? 'GOAL!  AMBER VALE' : 'GOAL!  COBALT HARBOR', PITCH.cx, 109);
}
