// FLOODLIGHT SIX — broadcast HUD: scoreboard pill, active-player pill,
// goal ribbon, and the title / half-time / full-time / pause cards.
// Numerals are bold and large so they survive the 256 px contact sheet.
import { GOAL, PITCH, TEAMS } from './config.js';
import { formatClock } from './match.js';

const PILL_X = 456, PILL_W = 368;

export function drawScoreboard(ctx, world) {
  const clock = formatClock(world);
  // Main pill.
  ctx.fillStyle = 'rgba(15,23,42,0.92)';
  roundRect(ctx, PILL_X, 8, PILL_W, 42, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, PILL_X, 8, PILL_W, 42, 10);
  ctx.stroke();
  // Amber block: shield + AMV + score.
  drawShield(ctx, PILL_X + 22, 29, '#f59e0b');
  ctx.fillStyle = '#fffbeb';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('AMV', PILL_X + 40, 29);
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(world.score.home), PILL_X + 108, 30);
  // Clock box.
  ctx.fillStyle = '#1e293b';
  roundRect(ctx, PILL_X + 132, 14, 104, 30, 6);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(`${clock.period} ${clock.text}`, PILL_X + 184, 30);
  // Cobalt block: score + CBH + shield.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(String(world.score.away), PILL_X + 260, 30);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CBH', PILL_X + 282, 29);
  drawShield(ctx, PILL_X + 346, 29, '#2563eb');
  // Possession split along the pill's bottom edge.
  const total = world.possessionSec.home + world.possessionSec.away;
  const homeFrac = total > 0 ? world.possessionSec.home / total : 0.5;
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(PILL_X + 4, 47, (PILL_W - 8) * homeFrac, 3);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(PILL_X + 4 + (PILL_W - 8) * homeFrac, 47, (PILL_W - 8) * (1 - homeFrac), 3);
}

function drawShield(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x + 8, y - 6);
  ctx.lineTo(x + 8, y + 3);
  ctx.quadraticCurveTo(x + 8, y + 9, x, y + 12);
  ctx.quadraticCurveTo(x - 8, y + 9, x - 8, y + 3);
  ctx.lineTo(x - 8, y - 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function drawPlayerHud(ctx, world) {
  const controlled = world.players.find((p) => p.id === world.controlledId);
  // Bottom-left: active player pill + segmented stamina bar.
  ctx.fillStyle = 'rgba(15,23,42,0.85)';
  roundRect(ctx, 12, 674, 250, 36, 8);
  ctx.fill();
  if (controlled) {
    const team = TEAMS[controlled.team];
    ctx.fillStyle = team.shirt;
    ctx.beginPath(); ctx.arc(32, 692, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = team.number;
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(controlled.num), 32, 692);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`#${controlled.num} ${controlled.name.toUpperCase()}`, 48, 688);
    // Segmented stamina bar, 10 segments.
    const segs = 10;
    const filled = Math.round((controlled.stamina / 100) * segs);
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i < filled
        ? (controlled.stamina > 50 ? '#22c55e' : controlled.stamina > 25 ? '#f59e0b' : '#ef4444')
        : 'rgba(255,255,255,0.18)';
      ctx.fillRect(48 + i * 15, 700, 13, 5);
    }
  }
  // Bottom-right: compact keycap legend.
  ctx.fillStyle = 'rgba(15,23,42,0.85)';
  roundRect(ctx, 1006, 674, 262, 36, 8);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WASD Move  •  LMB Pass  •  RMB/Space Shoot', 1137, 686);
  ctx.fillText('E Lob  •  Shift Sprint  •  F Team Press  •  P Pause', 1137, 702);
}

export function drawGoalBanner(ctx, world) {
  if (world.phase !== 'goal' || !world.goalInfo) return;
  const info = world.goalInfo;
  const team = TEAMS[info.team];
  const minute = Math.floor(info.minute);
  const label = `GOAL!  ${team.short.toUpperCase()}  •  #${info.scorer ? info.scorer.num : ''} ${info.scorer ? info.scorer.name.toUpperCase() : ''} (${minute}')`;
  ctx.fillStyle = 'rgba(15,23,42,0.92)';
  roundRect(ctx, 340, 74, 600, 50, 10);
  ctx.fill();
  ctx.strokeStyle = team.shirt;
  ctx.lineWidth = 3;
  roundRect(ctx, 340, 74, 600, 50, 10);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 640, 100);
}

export function drawTitleOverlay(ctx, world) {
  // Translucent dark-glass panel; the pitch stays visible around it.
  ctx.fillStyle = 'rgba(11,17,32,0.72)';
  roundRect(ctx, 390, 150, 500, 330, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,158,11,0.8)';
  ctx.lineWidth = 2;
  roundRect(ctx, 390, 150, 500, 330, 16);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillText('FLOODLIGHT SIX', 640, 196);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('Twilight Terrace Cup  •  Harborline Park', 640, 228);
  // Team badges + labels sit above the difficulty pills with a clear
  // gap: the labels used to sit at the pills' own y and printed on
  // top of them (COBALT HARBOR over the DERBY pill).
  drawTeamBadge(ctx, 520, 280, 'home');
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('VS', 640, 280);
  drawTeamBadge(ctx, 760, 280, 'away');
  // Difficulty pill: 1 CLUB / 2 CUP / 3 DERBY.
  const diffs = ['CLUB', 'CUP', 'DERBY'];
  diffs.forEach((d, i) => {
    const x = 520 + i * 120;
    const active = world.difficulty === d;
    ctx.fillStyle = active ? '#f59e0b' : 'rgba(255,255,255,0.12)';
    roundRect(ctx, x - 50, 340, 100, 30, 8);
    ctx.fill();
    ctx.fillStyle = active ? '#111827' : '#e2e8f0';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(`${i + 1}  ${d}`, x, 356);
  });
  // KICK OFF button.
  ctx.fillStyle = '#f59e0b';
  roundRect(ctx, 540, 388, 200, 44, 10);
  ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('KICK OFF', 640, 411);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('WASD move  •  Mouse aim  •  LMB pass  •  RMB / Space shoot  •  E lob', 640, 450);
  ctx.fillText('Shift sprint  •  F team press  •  Q switch  •  P pause  •  M mute', 640, 466);
}

function drawTeamBadge(ctx, x, y, teamKey) {
  const team = TEAMS[teamKey];
  ctx.fillStyle = team.shirt;
  ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = team.number;
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(team.code, x, y + 1);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText(team.short.toUpperCase(), x, y + 48);
}

export function drawFullTimeOverlay(ctx, world) {
  ctx.fillStyle = 'rgba(11,17,32,0.78)';
  roundRect(ctx, 380, 140, 520, 360, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,158,11,0.8)';
  ctx.lineWidth = 2;
  roundRect(ctx, 380, 140, 520, 360, 16);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('FULL TIME', 640, 178);
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText(`${world.score.home}  -  ${world.score.away}`, 640, 232);
  const winnerText = world.winner === 'DRAW'
    ? 'DRAW'
    : `${TEAMS[world.winner].short.toUpperCase()} WIN`;
  ctx.fillStyle = world.winner === 'home' ? '#f59e0b' : world.winner === 'away' ? '#60a5fa' : '#e2e8f0';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(winnerText, 640, 278);
  // Key tactical stats.
  const total = world.possessionSec.home + world.possessionSec.away;
  const possH = total > 0 ? Math.round((world.possessionSec.home / total) * 100) : 50;
  const rows = [
    `Possession   ${possH}%  /  ${100 - possH}%`,
    `Shots   ${world.stats.shots.home}  /  ${world.stats.shots.away}`,
    `Passes   ${world.stats.passesDone.home}  /  ${world.stats.passesDone.away}`,
    `Tackles   ${world.stats.tackles.home}  /  ${world.stats.tackles.away}`,
  ];
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '16px system-ui, sans-serif';
  rows.forEach((row, i) => ctx.fillText(row, 640, 318 + i * 26));
  // Scorers.
  const scorerLine = world.scorers.map((s) => `#${s.num} ${s.name} ${Math.floor(s.minute)}'`).join('   ');
  if (scorerLine) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(scorerLine, 640, 428);
  }
  ctx.fillStyle = '#f59e0b';
  roundRect(ctx, 540, 448, 200, 40, 10);
  ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText('PLAY AGAIN  (R)', 640, 469);
}

export function drawHalftimeBanner(ctx, world) {
  if (world.phase !== 'halftime') return;
  ctx.fillStyle = 'rgba(11,17,32,0.85)';
  roundRect(ctx, 490, 300, 300, 70, 12);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HALF TIME', 640, 336);
}

export function drawPauseOverlay(ctx, world) {
  if (!world.paused) return;
  ctx.fillStyle = 'rgba(11,17,32,0.70)';
  ctx.fillRect(0, 0, 1280, 720);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PAUSED', 640, 330);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('P resume  •  R rematch  •  M mute', 640, 372);
}

export function drawSetPieceHint(ctx, world) {
  const sp = world.setPiece;
  if (!sp || sp.team !== 'home' || world.autoPlay) return;
  const label = sp.kind === 'throw' ? 'THROW-IN — aim and click to pass'
    : sp.kind === 'corner' ? 'CORNER — aim and click to cross'
    : 'GOAL KICK';
  ctx.fillStyle = 'rgba(15,23,42,0.9)';
  roundRect(ctx, 440, 560, 400, 34, 8);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 640, 578);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
