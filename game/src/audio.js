// FLOODLIGHT SIX — 100% procedural WebAudio: every whistle, kick,
// clang, swish, and roar is synthesized from oscillators and filtered
// noise. No audio files, no network. Silent no-op until the first
// user gesture unlocks the context, and clean no-op when muted.
export function createAudio() {
  return {
    ctx: null, master: null, noiseBuf: null,
    crowdSrc: null, crowdGain: null, muted: false, unlocked: false,
  };
}

export function unlockAudio(audio) {
  if (audio.unlocked) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    audio.ctx = ctx;
    audio.master = ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.9;
    audio.master.connect(ctx.destination);
    // 1 s white-noise buffer, reused by every noise-based sound.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    audio.noiseBuf = buf;
    startCrowdBed(audio);
    audio.unlocked = true;
  } catch {
    audio.ctx = null;
  }
}

export function setMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master && audio.ctx) {
    audio.master.gain.setTargetAtTime(muted ? 0 : 0.9, audio.ctx.currentTime, 0.05);
  }
}

function startCrowdBed(audio) {
  const ctx = audio.ctx;
  const src = ctx.createBufferSource();
  src.buffer = audio.noiseBuf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  const bp1 = ctx.createBiquadFilter();
  bp1.type = 'bandpass'; bp1.frequency.value = 320; bp1.Q.value = 1.2;
  const bp2 = ctx.createBiquadFilter();
  bp2.type = 'bandpass'; bp2.frequency.value = 760; bp2.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.value = 0.035;
  src.connect(lp);
  lp.connect(bp1); lp.connect(bp2);
  bp1.connect(g); bp2.connect(g);
  g.connect(audio.master);
  src.start();
  audio.crowdSrc = src;
  audio.crowdGain = g;
}

export function updateCrowdAmbience(audio, level) {
  if (!audio.crowdGain || !audio.ctx) return;
  const target = 0.035 + level * 0.045;
  audio.crowdGain.gain.setTargetAtTime(target, audio.ctx.currentTime, 0.4);
}

function tone(audio, opts) {
  const ctx = audio.ctx;
  if (!ctx) return;
  const osc = ctx.createOscillator();
  osc.type = opts.type || 'sine';
  osc.frequency.setValueAtTime(opts.from, ctx.currentTime);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(opts.to, 1), ctx.currentTime + (opts.dur || 0.1));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(opts.gain || 0.3, ctx.currentTime + (opts.attack || 0.005));
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (opts.dur || 0.1));
  let node = osc;
  if (opts.filter) {
    const f = ctx.createBiquadFilter();
    f.type = opts.filter.type;
    f.frequency.setValueAtTime(opts.filter.from, ctx.currentTime);
    if (opts.filter.to) f.frequency.exponentialRampToValueAtTime(opts.filter.to, ctx.currentTime + (opts.dur || 0.1));
    f.Q.value = opts.filter.q || 1;
    osc.connect(f);
    node = f;
  }
  node.connect(g);
  g.connect(audio.master);
  osc.start();
  osc.stop(ctx.currentTime + (opts.dur || 0.1) + 0.05);
}

function noiseHit(audio, opts) {
  const ctx = audio.ctx;
  if (!ctx) return;
  const src = ctx.createBufferSource();
  src.buffer = audio.noiseBuf;
  src.playbackRate.value = opts.rate || 1;
  const f = ctx.createBiquadFilter();
  f.type = opts.filterType || 'bandpass';
  f.frequency.setValueAtTime(opts.from, ctx.currentTime);
  if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, ctx.currentTime + (opts.dur || 0.2));
  f.Q.value = opts.q || 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(opts.gain || 0.3, ctx.currentTime + 0.008);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (opts.dur || 0.2));
  src.connect(f);
  f.connect(g);
  g.connect(audio.master);
  src.start();
  src.stop(ctx.currentTime + (opts.dur || 0.2) + 0.05);
}

export function playWhistle(audio, len, triple) {
  if (!audio.ctx) return;
  const ctx = audio.ctx;
  const blasts = triple ? [0, 0.22, 0.44] : [0];
  const durs = triple ? [0.16, 0.16, 0.55] : [len || 0.22];
  blasts.forEach((delay, i) => {
    const dur = durs[i];
    const t0 = ctx.currentTime + delay;
    for (const freq of [2780, 2940]) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 34;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 90;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2850; bp.Q.value = 7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.22, t0 + 0.01);
      g.gain.setValueAtTime(0.22, t0 + dur - 0.03);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
      osc.connect(bp); bp.connect(g); g.connect(audio.master);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
      lfo.start(t0); lfo.stop(t0 + dur + 0.02);
    }
  });
}

export function playKick(audio, power) {
  if (!audio.ctx) return;
  const g = 0.25 + 0.2 * (power || 0.3);
  tone(audio, { from: 150, to: 48, dur: 0.08, gain: g });
  noiseHit(audio, { from: 900, dur: 0.035, gain: g * 0.5, q: 2 });
}

export function playShot(audio, charge) {
  if (!audio.ctx) return;
  const g = 0.55 + 0.25 * (charge || 0.5);
  tone(audio, { from: 195, to: 36, dur: 0.12, gain: g });
  tone(audio, { from: 1600, to: 1500, dur: 0.03, gain: 0.2, type: 'triangle' });
  noiseHit(audio, { from: 1200, to: 2600, dur: 0.16, gain: 0.25, filterType: 'highpass', q: 1 });
}

export function playBounce(audio, vz) {
  if (!audio.ctx) return;
  tone(audio, { from: 110, to: 52, dur: 0.05, gain: 0.3 * Math.min(1, (vz || 100) / 280) });
}

export function playPostClang(audio) {
  if (!audio.ctx) return;
  for (const [f, g] of [[420, 0.35], [785, 0.25], [1290, 0.15]]) {
    tone(audio, { from: f, dur: 0.38, gain: g, type: 'triangle' });
  }
}

export function playNetRipple(audio) {
  if (!audio.ctx) return;
  noiseHit(audio, { from: 1500, to: 500, dur: 0.26, gain: 0.3, q: 2.2 });
}

export function playTackle(audio) {
  if (!audio.ctx) return;
  noiseHit(audio, { from: 1800, dur: 0.11, gain: 0.25, filterType: 'highpass' });
  tone(audio, { from: 120, to: 60, dur: 0.09, gain: 0.25 });
}

export function playGasp(audio) {
  if (!audio.ctx) return;
  noiseHit(audio, { from: 620, to: 330, dur: 0.55, gain: 0.22, q: 4 });
}

export function playCrowdGoal(audio, home) {
  if (!audio.ctx) return;
  // Roar: pink-ish noise swell with a formant sweep.
  noiseHit(audio, { from: 450, to: 1200, dur: 2.3, gain: home ? 0.5 : 0.38, q: 1 });
  // Hand-clap bursts.
  for (let i = 0; i < 6; i++) {
    setTimeout(() => noiseHit(audio, { from: 2500, dur: 0.05, gain: 0.2, q: 3 }), 120 + i * 160);
  }
  // Stadium horn triad: 220 / 277 / 330 Hz through a lowpass.
  for (const f of [220, 277, 330]) {
    tone(audio, { from: f, dur: 0.9, gain: 0.12, type: 'sawtooth', filter: { type: 'lowpass', from: 680, q: 1 } });
  }
}

// Drain one frame of match events into sounds. Called by main.js.
export function drainWorldEvents(audio, world) {
  if (!audio.ctx) { world.events.length = 0; return; }
  for (const ev of world.events) {
    switch (ev.type) {
      case 'whistle': playWhistle(audio, ev.len, ev.triple); break;
      case 'pass': playKick(audio, ev.power); break;
      case 'lob': playKick(audio, 0.5); break;
      case 'shot': playShot(audio, ev.power); break;
      case 'bounce': playBounce(audio, ev.vz); break;
      case 'post': playPostClang(audio); break;
      case 'net': playNetRipple(audio); break;
      case 'tackle': case 'lunge': playTackle(audio); break;
      case 'gasp': playGasp(audio); break;
      case 'goal': playCrowdGoal(audio, ev.team === 'home'); break;
      default: break;
    }
  }
  world.events.length = 0;
}
