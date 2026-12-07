// FLOODLIGHT SIX — bootstrap: DPR canvas fitting, the fixed-timestep
// loop, event wiring, and deterministic screenshot mode (?shot=).
// Shot mode stages one scene with the real simulation, renders a
// single frame, and raises window.__shotReady for capture.
import { CANVAS_H, CANVAS_W, PHYSICS } from './config.js';
import { createInput, endFrameInput, stepInput } from './input.js';
import { createMatch, formatClock, stepMatch } from './match.js';
import { createRenderer, renderFrame } from './render.js';
import { drawFullTimeOverlay, drawGoalBanner, drawHalftimeBanner, drawPauseOverlay, drawPlayerHud, drawScoreboard, drawSetPieceHint, drawTitleOverlay } from './hud.js';
import { createAudio, drainWorldEvents, setMuted, unlockAudio, updateCrowdAmbience } from './audio.js';
import { stageShot } from './shots.js';

export function boot() {
  const canvas = document.getElementById('pitch');
  const statusEl = document.getElementById('match-status');
  const params = new URLSearchParams(window.location.search);
  const shotName = params.get('shot');
  const seed = Number(params.get('seed') || 1) || 1;

  const world = createMatch('CLUB', seed);
  const renderer = createRenderer(canvas);
  const audio = createAudio();
  const toLogical = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((clientY - rect.top) / rect.height) * CANVAS_H,
    };
  };
  const input = createInput(canvas, toLogical);

  const unlock = () => unlockAudio(audio);
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  canvas.addEventListener('mousedown', () => canvas.focus());

  resizeCanvas(canvas);
  window.addEventListener('resize', () => resizeCanvas(canvas));

  if (shotName) {
    const note = stageShot(world, shotName, seed);
    drawAll(renderer, world, input, 1.0);
    window.__shotReady = true;
    window.__shotNote = note;
    if (statusEl) statusEl.textContent = `Floodlight Six screenshot: ${shotName}. ${note}.`;
    return;
  }

  let last = performance.now();
  let acc = 0;
  function frameLoop(now) {
    requestAnimationFrame(frameLoop);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    const maxDt = 0.05;
    const muteToggle = input.justPressed.has('KeyM');
    let guard = 0;
    while (acc >= PHYSICS.step && guard < 8) {
      stepInput(input, PHYSICS.step);
      stepMatch(world, PHYSICS.step, input);
      drainWorldEvents(audio, world);
      endFrameInput(input);
      acc -= PHYSICS.step;
      guard++;
    }
    if (guard >= 8) acc = 0;
    if (muteToggle) setMuted(audio, !audio.muted);
    updateCrowdAmbience(audio, world.crowd.level);
    drawAll(renderer, world, input, now / 1000);
    if (statusEl) {
      const clock = formatClock(world);
      statusEl.textContent = `Floodlight Six. Amber Vale ${world.score.home}, Cobalt Harbor ${world.score.away}, ${clock.period} ${clock.text}.`;
    }
  }
  requestAnimationFrame(frameLoop);
}

function drawAll(renderer, world, input, nowSec) {
  renderFrame(renderer, world, input, nowSec);
  const { ctx } = renderer;
  drawScoreboard(ctx, world);
  drawPlayerHud(ctx, world);
  drawGoalBanner(ctx, world);
  drawHalftimeBanner(ctx, world);
  drawSetPieceHint(ctx, world);
  if (world.phase === 'title') drawTitleOverlay(ctx, world);
  if (world.phase === 'fulltime') drawFullTimeOverlay(ctx, world);
  drawPauseOverlay(ctx, world);
}

// Fit the 1280x720 logical canvas into the window, letterboxed, with
// a DPR-sharp backing store.
export function resizeCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(window.innerWidth / CANVAS_W, window.innerHeight / CANVAS_H);
  canvas.style.width = `${Math.floor(CANVAS_W * scale)}px`;
  canvas.style.height = `${Math.floor(CANVAS_H * scale)}px`;
  canvas.style.left = `${Math.floor((window.innerWidth - CANVAS_W * scale) / 2)}px`;
  canvas.style.top = `${Math.floor((window.innerHeight - CANVAS_H * scale) / 2)}px`;
  canvas.width = Math.floor(CANVAS_W * dpr);
  canvas.height = Math.floor(CANVAS_H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

if (typeof document !== 'undefined') {
  boot();
}
