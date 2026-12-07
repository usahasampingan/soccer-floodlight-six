// FLOODLIGHT SIX — pitch geometry, physics tuning, teams, rosters.
// Single source of truth for every number the other modules use, so a
// tuning pass touches one file and the whole game stays consistent.
export const CANVAS_W = 1280;
export const CANVAS_H = 720;

// Pitch: 16 px = 1 m, a 64.5 m x 32.25 m 6v6 ground, exactly 2:1.
export const PITCH = {
  x0: 124, y0: 120, x1: 1156, y1: 636,
  w: 1032, h: 516, cx: 640, cy: 378,
  centerCircleR: 76,
  boxW: 156, boxH: 276,        // 18-yard box, both ends
  sixW: 58, sixH: 156,         // goal area, both ends
  spotDist: 108, arcR: 68,     // penalty spot distance from goal line, arc radius
  cornerR: 18,
};

// Goal mouth: 128 px wide (y 314..442), 44 px deep, 44 px crossbar height.
export const GOAL = {
  mouthTop: 314, mouthBottom: 442, cy: 378,
  depth: 44, barZ: 44, barOverZ: 50, postR: 5,
  leftX: 124, rightX: 1156,
  leftPosts: [{ x: 124, y: 314 }, { x: 124, y: 442 }],
  rightPosts: [{ x: 1156, y: 314 }, { x: 1156, y: 442 }],
};

// 2.5D ball physics: fixed 60 Hz step, gravity on z, turf/air drag, bounce.
// Tuned against the prototype (FINDINGS.md): Magnus 1.25 makes a
// cross-body shot visibly curl ~16-19 px; ground passes skim at vz<=45.
export const PHYSICS = {
  step: 1 / 60,
  gravityZ: 680,
  rollDrag: 1.55,      // turf rolling drag, z <= 0.5
  airDrag: 0.28,       // airborne drag, z > 0.5
  bounceKeep: 0.58,    // vertical restitution
  bounceCut: 28,       // |vz| below this on bounce is zeroed
  bounceHorizontal: 0.86,
  bounceGate: 45,      // horizontal loss applies only at |vz| >= 45
  magnus: 1.25,        // lateral curl acceleration factor
  spinDecay: 1.4,
  ballR: 7.5,
  subSteps: 4,         // anti-tunnelling sub-steps per tick
  postRestitution: 0.78,
  trailLen: 14,
};

// Player movement: passing beats dribbling by design.
export const SPEEDS = {
  jog: 185,
  sprint: 262,
  dribbleMul: 0.88,
  accel: 1350,
  steer: 1500,
  fatigueJog: 144,     // stamina < 15
  gkPosition: 195,
  dive: 305,
  tackleLunge: 320,
};

// Stamina 0..100: sprint drains, pressing costs, rest recovers.
export const STAMINA = {
  sprintDrain: 26,
  lungeCost: 18,
  recoverDelay: 0.45,
  jogRecover: 9,
  idleRecover: 18,
  fatigueAt: 15,
  pressMin: 25,
};

// Kicking: charge windows in seconds, speeds in px/s, loft in px/s.
// Prototype-tuned: rising shots need vz 200-252 to clear a 31 px dive
// reach (spec 155-235 scored only 28.7%); ground passes skim at vz<=45
// so a through-ball holds its 400 px range instead of overshooting.
export const KICK = {
  passMin: 380, passMax: 610, passCharge: 0.45, passVzMin: 0, passVzMax: 45,
  lobMin: 340, lobMax: 520, lobCharge: 0.45, lobVzMin: 230, lobVzMax: 340,
  shotLow: [540, 660], shotLowVz: [45, 95],
  shotRise: [680, 820], shotRiseVz: [200, 252],
  shotRocket: [840, 900], shotRocketVz: [285, 340],
  shotCharge: 0.65, shotMinHold: 0.08,
  shotLowBand: 0.35, shotRiseBand: 0.80,
  passAssistDeg: 12,
  dribblePocket: 22,     // coupling distance carrier <-> ball
  dribbleAhead: 17,      // ball sits this far ahead of facing vector
  kickCooldown: 0.14,
  tackleReach: 24, tacklePop: 220, tackleStun: 0.50, tackleMiss: 0.40,
};

// Goalkeeper: human-like reaction, finite dive, beatable top corner.
// Prototype-tuned: dive reach z 31 (was 34) and lateral reach 34
// (was 36) — rising corners then score 54.3% while weak central
// shots are still saved 97.3%. Reach ramps 18 -> 34 over the first
// 0.08 s of the dive.
export const GK = {
  reaction: 0.11,        // seconds before the dive starts
  diveTime: 0.42,
  diveReachY: 34,        // lateral reach at full extension
  diveReachZ: 31,        // top corner z 32..43 stays beatable
  reachRamp: 0.08,       // seconds to extend from core to full reach
  catchSpeed: 580,
  catchRadius: 18,
  holdTime: 0.85,
  distributePass: 430,
  puntSpeed: 540, puntVz: 250,
  zoneX: [16, 72],       // px off own goal line
  zoneY: [285, 471],
  clampY: [326, 430],
  standOff: [24, 38],    // px off the line along the ball ray
};

// Spring-mesh net (8 x 5). Prototype-tuned soft mesh: it still bulges
// 8.8-12.5 px at t = 0.35 s (the goal-screenshot instant) instead of
// snapping flat, and a 0.28 s ball-pocket push sustains the bulge.
export const NET = {
  cols: 8, rows: 5,
  kAnchor: 16,
  kNeighbor: 24,
  damping: 4.4,
  subSteps: 2,
  impulseScale: 0.30,
  minImpulseVel: 130,
  influenceR: 56,
  maxVel: 260,
  maxBulge: 18,
  pocketTime: 0.28,
  pocketPush: 230,
};

// Zonal 1-2-2-1 shape, mirrored for the away side. hx shifts with ball
// progress bx in [0,1] from the team's own goal to the opponent goal.
export const FORMATION = {
  LD: { hx0: 0.16, hx1: 0.34, hy: 0.31 },
  RD: { hx0: 0.16, hx1: 0.34, hy: 0.69 },
  LM: { hx0: 0.32, hx1: 0.42, hy: 0.21 },
  RM: { hx0: 0.32, hx1: 0.42, hy: 0.79 },
  ST: { hx0: 0.48, hx1: 0.40, hy: 0.50 },
};
export const AI = {
  tick: 0.15,            // decision tick, seconds
  presserCap: 1,
  presserHysteresis: 28, // locked chaser keeps the job within this gap
  offBallGap: 115,       // min px between off-ball teammate and carrier
  supportReject: 135,    // support offsets closer than this are rejected
  supportProject: 133,   // radial fallback distance from the carrier
  avoidDist: 140,        // proactive carrier-avoidance steering radius
  targetSpacing: 95,     // min px between teammates' support targets
  shadowPresserGap: 85,  // shadow target stays this far from the presser
  shadowMateGap: 78,     // shadow targets stay this far apart
  shootDist: 295,
  shootAngleDeg: 42,
  blockDist: 40,
  pressDist: 74,
  clearLane: 68,
  openRunway: 110,
  cornerPinDist: 60,
  cornerPinTime: 0.8,
  separationK: 2600,     // must beat steer accel (1500) or bodies stack
  playerR: 14,
};

// Match clock: 0.5 match minutes per real second -> 90 s per half.
export const MATCH = {
  minPerSec: 0.5,
  halfLen: 45,
  halftimeBanner: 2.2,
  goalCelebration: 2.6,
  extraTime: 15,         // golden-goal minutes if tied at 90:00
  extraRealSec: 30,
  throwPause: 0.45,
  throwAuto: 2.5,
  aiThrowDelay: 0.6,
  goalKickDelay: 0.7,
};

export const DIFFICULTY = {
  CLUB: { label: 'CLUB', aiReact: 0.16, shotVarDeg: 6, gkReact: 0.13, highPress: false },
  CUP: { label: 'CUP', aiReact: 0.11, shotVarDeg: 4, gkReact: 0.10, highPress: false },
  DERBY: { label: 'DERBY', aiReact: 0.08, shotVarDeg: 2.5, gkReact: 0.08, highPress: true },
};

export const TEAMS = {
  home: {
    key: 'home', name: 'Amber Vale FC', short: 'Amber Vale', code: 'AMV',
    shirt: '#f59e0b', trim: '#27190c', shorts: '#1c1917', socks: '#d97706',
    number: '#fffbeb', numberStroke: '#27190c', direction: 1,
    gkShirt: '#e11d74', gkGloves: '#111111',
    roster: [
      { role: 'GK', num: 1, name: 'T. Marlow' },
      { role: 'LD', num: 4, name: 'R. Kestrel' },
      { role: 'RD', num: 5, name: 'D. Bramwell' },
      { role: 'LM', num: 7, name: 'S. Halcyon' },
      { role: 'RM', num: 8, name: 'K. Orwin' },
      { role: 'ST', num: 9, name: 'M. Solis' },
    ],
  },
  away: {
    key: 'away', name: 'Cobalt Harbor SC', short: 'Cobalt Harbor', code: 'CBH',
    shirt: '#2563eb', trim: '#f8fafc', shorts: '#e2e8f0', socks: '#1d4ed8',
    number: '#ffffff', numberStroke: '#172554', direction: -1,
    gkShirt: '#bef264', gkGloves: '#134e4a',
    roster: [
      { role: 'GK', num: 1, name: 'N. Verrick' },
      { role: 'LD', num: 2, name: 'J. Breakers' },
      { role: 'RD', num: 6, name: 'P. Calder' },
      { role: 'LM', num: 10, name: 'L. Tidemark' },
      { role: 'RM', num: 11, name: 'E. Gannet' },
      { role: 'ST', num: 14, name: 'C. Riptide' },
    ],
  },
};

// Deterministic PRNG (mulberry32) so screenshot staging replays exactly.
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
export function angleTo(ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); }
export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function degToRad(d) { return (d * Math.PI) / 180; }
