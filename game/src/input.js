// FLOODLIGHT SIX — keyboard + mouse input with charge timing.
// One frame of input is: movement vector, aim point, and the charge
// state of pass / shot / lob. Edge flags are consumed by the match and
// cleared at the end of each frame so a click fires exactly once.
// Aim stays forgiving: a small dead zone around the carrier, magnetic
// snap onto a nearby teammate, and a keyboard-only fallback aim when
// the mouse has been idle for 3 s.
import { clamp } from './config.js';

export const AIM_DEAD_ZONE = 8;
export const AIM_SNAP_DIST = 26;
export const MOUSE_IDLE_MS = 3000;

export function createInput(canvas, toLogical) {
  const input = {
    keys: new Set(),
    justPressed: new Set(),
    mouse: { x: 640, y: 378, inside: false, lastMoveAt: 0 },
    pass: { held: false, t: 0, justReleased: false, value: 0 },
    shot: { held: false, t: 0, justPressed: false, justReleased: false, value: 0 },
    lob: { held: false, t: 0, justReleased: false, value: 0 },
    aimMode: 'mouse',
    lastAim: { x: 800, y: 378 },
  };

  function beginCharge(slot) {
    slot.held = true;
    slot.t = 0;
    slot.justReleased = false;
    slot.value = 0;
  }
  function endCharge(slot, maxT) {
    if (!slot.held) return;
    slot.held = false;
    slot.justReleased = true;
    slot.value = clamp(slot.t / maxT, 0, 1);
  }

  function onKeyDown(e) {
    if (e.repeat) return;
    input.keys.add(e.code);
    input.justPressed.add(e.code);
    if (e.code === 'KeyJ') beginCharge(input.pass);
    if (e.code === 'KeyK') { beginCharge(input.shot); input.shot.justPressed = true; }
    if (e.code === 'KeyL') beginCharge(input.lob);
    if (e.code === 'Space') { beginCharge(input.shot); input.shot.justPressed = true; }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
  }
  function onKeyUp(e) {
    input.keys.delete(e.code);
    if (e.code === 'KeyJ') endCharge(input.pass, 0.45);
    if (e.code === 'KeyK' || e.code === 'Space') endCharge(input.shot, 0.65);
    if (e.code === 'KeyL') endCharge(input.lob, 0.45);
  }
  function onMouseMove(e) {
    const p = toLogical(e.clientX, e.clientY);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.inside = true;
    input.mouse.lastMoveAt = performance.now();
    input.aimMode = 'mouse';
  }
  function onMouseDown(e) {
    if (e.button === 0) beginCharge(input.pass);
    if (e.button === 2) { beginCharge(input.shot); input.shot.justPressed = true; }
    e.preventDefault();
  }
  function onMouseUp(e) {
    if (e.button === 0) endCharge(input.pass, 0.45);
    if (e.button === 2) endCharge(input.shot, 0.65);
  }
  function onContextMenu(e) { e.preventDefault(); }
  function onBlur() {
    input.keys.clear();
    input.pass.held = false; input.shot.held = false; input.lob.held = false;
  }

  canvas.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onBlur);
  canvas.setAttribute('tabindex', '0');

  return input;
}

// 8-way movement from WASD or arrow keys, normalized, with a dead zone
// so a single stray key cannot drift the player.
export function pollMove(input) {
  let x = 0, y = 0;
  if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) x -= 1;
  if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) x += 1;
  if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) y -= 1;
  if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) y += 1;
  const len = Math.hypot(x, y);
  if (len < 0.1) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

// Aim point in logical pitch coordinates. Mouse aim snaps onto the
// nearest teammate inside the snap radius (forgiving pass assist); if
// the mouse is idle, aim follows the carrier's facing direction.
export function pollAim(input, carrier, teammates) {
  const now = performance.now();
  if (now - input.mouse.lastMoveAt > MOUSE_IDLE_MS) input.aimMode = 'keys';
  if (input.aimMode === 'keys' || !input.mouse.inside) {
    if (carrier) {
      input.lastAim = {
        x: carrier.x + Math.cos(carrier.face) * 160,
        y: carrier.y + Math.sin(carrier.face) * 160,
      };
    }
    return input.lastAim;
  }
  let aim = { x: input.mouse.x, y: input.mouse.y };
  if (carrier) {
    const d = Math.hypot(aim.x - carrier.x, aim.y - carrier.y);
    if (d < AIM_DEAD_ZONE) return input.lastAim;
    // Magnetic snap: prefer the teammate nearest the cursor.
    let best = null, bestD = AIM_SNAP_DIST;
    for (const mate of teammates || []) {
      if (mate === carrier) continue;
      const md = Math.hypot(mate.x - aim.x, mate.y - aim.y);
      if (md < bestD) { bestD = md; best = mate; }
    }
    if (best) aim = { x: best.x, y: best.y };
  }
  input.lastAim = aim;
  return aim;
}

// Advance charge timers; called once per fixed step.
export function stepInput(input, dt) {
  if (input.pass.held) input.pass.t = Math.min(input.pass.t + dt, 0.45);
  if (input.shot.held) input.shot.t = Math.min(input.shot.t + dt, 0.65);
  if (input.lob.held) input.lob.t = Math.min(input.lob.t + dt, 0.45);
}

// Clear per-frame edge flags after the match has consumed them.
export function endFrameInput(input) {
  input.justPressed.clear();
  input.pass.justReleased = false;
  input.shot.justPressed = false;
  input.shot.justReleased = false;
  input.lob.justReleased = false;
}

export function resetTransientInputs(input) {
  input.pass.held = false; input.pass.t = 0;
  input.shot.held = false; input.shot.t = 0;
  input.lob.held = false; input.lob.t = 0;
  endFrameInput(input);
}
