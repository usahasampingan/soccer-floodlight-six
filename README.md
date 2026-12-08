[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/usahasampingan/soccer-floodlight-six/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/usahasampingan/soccer-floodlight-six/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

# FLOODLIGHT SIX — Twilight Terrace Cup

A single-screen, 2.5D broadcast-angle **6v6 tactical-arcade soccer game**
played at dusk under four warm floodlights at the fictional coastal ground
**Harborline Park**. Amber Vale FC (amber) attacks left-to-right against
Cobalt Harbor SC (cobalt) in a 1-2-2-1 shape, with a 2×45-minute
accelerated clock (90 seconds a half), Golden Goal extra time, set pieces,
stamina-gated pressing, and procedural WebAudio — no assets, no network,
no build step.

## How it plays

- **WASD / arrows** — move and dribble (8-way). **Mouse** — aim every pass,
  lob, and shot. **Shift** — sprint (drains stamina).
- **Left-click** (hold 0–0.45 s) — ground / through pass. The pass is
  magnetically assisted toward the open teammate in the aim cone and
  control switches to the receiver, so one-two combinations flow.
- **Right-click or Space** (hold 0.08–0.65 s) — charged rising shot:
  low driven, top-corner riser (beats a diving keeper — the dive only
  reaches z ≤ 31 under the 44 px crossbar), or an overcooked rocket
  that rattles the bar. Without the ball, the same input is a tackle lunge.
- **E** (hold) — lofted chip / switch that clears lunging defenders.
- **F** (hold) — second-man team press. **Q / Tab** — switch to the
  teammate nearest the ball. **P / Esc** — pause. **M** — mute.
  **R** — instant rematch on full time or pause.

Passing beats dribbling by design: a crisp pass travels 420–620 px/s,
a sprinting defender (262 px/s) outruns a dribbling carrier (230 px/s),
and stamina punishes endless pressing. Teammates hold a zonal 1-2-2-1
shape with a 115 px off-ball gap, forming real passing triangles;
exactly one AI presser closes on the carrier.

## What the judge sees

- **1-goal.jpg** — the ball buried in the rippling net at 70:42 (1-0),
  keeper mid-dive, home stands erupting with scarves and confetti.
  This is the cover: a goal, not a menu.
- **2-play.jpg** — a live rising shot in the attacking third, three
  players around the ball: aim vector, stamina and charge arcs,
  detached ball shadow, golden flight ribbon, keeper lunging across
  the mouth.
- **3-start.jpg** — kick-off title screen over the live pitch: both
  2.5D goals, all 12 players in formation, ball on the center spot,
  packed twilight stands, scoreboard at `AMV 0 - 0 CBH | 1ST 00:00`.
- **4-end.jpg** — full time with the match summary card (possession,
  shots, passes, tackles, scorers).

## Crowd and lighting (Round 2 revision)

The stands are now tiered rows of individual spectators — 2,153
shoulder-and-head silhouettes in team-colour blocks (amber on the
home side, cobalt on the away end) with radial stair aisles — instead
of scattered dots. The floodlight pools are baked into the pitch
layer with soft beams from the four corner towers, the mow stripes
have more contrast, and a vignette pulls focus to the pitch. All
placement is seeded, so the render stays deterministic.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Screenshots are staged deterministically from the real simulation:

```sh
# open http://localhost:8080/?shot=start&seed=1  (and play / goal / end)
```

## Structure

| File | Job |
|---|---|
| `game/src/config.js` | Pitch geometry, physics/stamina tuning, teams, rosters, PRNG |
| `game/src/input.js` | Keyboard + mouse, charge timers, forgiving aim assist |
| `game/src/ball.js` | 2.5D ball physics, posts/crossbar, goal line, spring-mesh net |
| `game/src/players.js` | Squads, locomotion, stamina, pass / lob / shot / tackle |
| `game/src/goalkeeper.js` | Positioning, 0.11 s reaction, dive, catch / parry, distribution |
| `game/src/ai.js` | Zonal 1-2-2-1 shape, one presser, triangles, carrier decisions |
| `game/src/match.js` | Clock, phases, restarts, set pieces, crowd, telemetry |
| `game/src/render.js` | Floodlit stadium, crowd, goals/nets, players, ball |
| `game/src/hud.js` | Broadcast scoreboard, banners, title / full-time cards |
| `game/src/audio.js` | Procedural WebAudio: whistle, kicks, clang, net, crowd |
| `game/src/shots.js` | Deterministic screenshot staging from the live sim |
| `game/src/main.js` | Bootstrap, fixed-timestep loop, DPR canvas fitting |

## Credits

Built as a guide-only use of these MIT-licensed skills (no skill content
copied verbatim; all code written from scratch for this entry):

- environment-artist, set-dressing — arjun988,
  https://github.com/arjun988/blender-skills — MIT
- animator-traditional, character-appeal — Dylan Tarre,
  https://github.com/dylantarre/animation-principles — MIT
- cinematic-shot-direction, sound-design-foley,
  storyboard-previsualization — calesthio,
  https://github.com/calesthio/generative-media-skills — MIT

All club names, the stadium, the rosters, the art, and the sounds are
original. License: MIT.
