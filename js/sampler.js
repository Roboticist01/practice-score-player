// Instruments: loads recorded notes from sounds/*.js, and builds drums from oscillators and noise.
{
const G = 'acoustic_grand_piano', S = 'string_ensemble_1';
// Which recorded instrument stands in for each of the 128 General MIDI programs.
const MAP = [G, G, G, G, 'electric_piano_1', 'electric_piano_1', 'harpsichord', 'harpsichord', 'celesta', 'glockenspiel', 'celesta', 'vibraphone', 'marimba', 'xylophone', 'tubular_bells', 'harpsichord',
  ...Array(5).fill('church_organ'), 'accordion', 'accordion', 'accordion', 'acoustic_guitar_nylon', 'acoustic_guitar_steel', 'electric_guitar_clean', 'electric_guitar_clean', 'electric_guitar_clean', 'distortion_guitar', 'distortion_guitar', 'distortion_guitar',
  'acoustic_bass', ...Array(7).fill('electric_bass_finger'), 'violin', 'viola', 'cello', 'contrabass', 'tremolo_strings', 'pizzicato_strings', 'orchestral_harp', 'timpani',
  S, S, S, S, 'choir_aahs', 'choir_aahs', 'choir_aahs', 'brass_section', 'trumpet', 'trombone', 'tuba', 'muted_trumpet', 'french_horn', 'brass_section', 'brass_section', 'brass_section',
  'soprano_sax', 'alto_sax', 'tenor_sax', 'baritone_sax', 'oboe', 'english_horn', 'bassoon', 'clarinet', 'piccolo', 'flute', 'recorder', 'flute', 'recorder', 'recorder', 'recorder', 'recorder',
  ...Array(8).fill('clarinet'), S, S, S, 'choir_aahs', S, S, S, S, ...Array(8).fill(S), 'banjo', 'banjo', 'banjo', 'harpsichord', 'marimba', 'oboe', 'violin', 'oboe', ...Array(16).fill('marimba')];
window.INSTRUMENTS = [...new Set(MAP)].sort();
window.instrumentFor = prog => MAP[prog] ?? G;
window.programOf = name => Math.max(0, MAP.indexOf(name));
window.niceName = n => { const s = n.replace(/_1$/, '').replace(/_/g, ' ').replace('acoustic grand ', '').replace('choir aahs', 'choir').replace('electric bass finger', 'electric bass'); return s[0].toUpperCase() + s.slice(1); };
const DECAY = /piano|harpsichord|celesta|glock|vibra|marimba|xylo|bells|guitar_|bass_|acoustic_bass|pizz|harp|timpani|banjo/;
const RING = /celesta|glock|vibra|bells|harp$|timpani/;

const scripts = {}, buffers = new Map();
const loadScript = name => scripts[name] ??= new Promise(ok => {
  if (window.SOUNDS?.[name]) return ok(window.SOUNDS[name]);
  const s = document.createElement('script'); s.src = `sounds/${name}.js`;
  s.onload = () => ok(window.SOUNDS?.[name]); s.onerror = () => ok(null); document.head.append(s);
});

// Finds where the sound starts, evens out loudness, and makes held notes loop without a click.
function prepare(ctx, buf, held) {
  const d = buf.getChannelData(0), sr = buf.sampleRate; let lead = 0, peak = 0;
  while (lead < d.length && Math.abs(d[lead]) < .004) lead++;
  const w = sr * .15 | 0;
  for (let i = lead; i + w < d.length; i += w) { let s = 0; for (let k = i; k < i + w; k += 4) s += d[k] * d[k]; peak = Math.max(peak, Math.sqrt(s / (w / 4))); }
  const out = { buf, lead: Math.max(0, lead / sr - .002), norm: Math.min(8, .09 / (peak || .09)) };
  if (held && buf.duration > 2.6) {
    const a = .9 * sr | 0, b = 2.6 * sr | 0, f = .35 * sr | 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const x = buf.getChannelData(c);
      for (let i = 0; i < f; i++) { const r = i / f; x[b - f + i] = x[b - f + i] * Math.cos(r * Math.PI / 2) + x[a - f + i] * Math.sin(r * Math.PI / 2); }
    }
    out.loop = [a / sr, b / sr];
  }
  return out;
}

function fallback(ctx, held) {
  const sr = 44100, b = ctx.createBuffer(1, sr * 3, sr), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) { const t = i / sr; for (let h = 1; h < 7; h++) d[i] += Math.sin(2 * Math.PI * 261.6256 * h * t) / h ** 1.6 * .15; d[i] *= Math.min(1, t * 60) * (held ? 1 : Math.exp(-t * 2)); }
  return { key: 60, ...prepare(ctx, b, held) };
}

window.loadInstrument = async (ctx, name, midis) => {
  let set = buffers.get(name); if (!set) buffers.set(name, set = {});
  const src = await loadScript(name), held = !DECAY.test(name);
  if (!src) { set.fallback ??= fallback(ctx, held); return false; }
  const keys = Object.keys(src).map(Number);
  const want = new Set([...midis].map(m => keys.reduce((a, k) => Math.abs(k - m) < Math.abs(a - m) ? k : a)));
  await Promise.all([...want].filter(k => !set[k]).map(async k => {
    const bytes = Uint8Array.from(atob(src[k]), c => c.charCodeAt(0));
    try { set[k] = { key: k, ...prepare(ctx, await ctx.decodeAudioData(bytes.buffer), held) }; } catch { set.fallback ??= fallback(ctx, held); }
  }));
  return true;
};

window.startVoice = (ctx, out, name, midi, vel, t) => {
  const set = buffers.get(name); if (!set) return null;
  let s = set.fallback; for (const k in set) if (k !== 'fallback' && (!s || s === set.fallback || Math.abs(k - midi) < Math.abs(s.key - midi))) s = set[k];
  if (!s) return null;
  const src = ctx.createBufferSource(), g = ctx.createGain(), level = s.norm * (vel / 100) ** 1.8;
  src.buffer = s.buf; src.playbackRate.value = 2 ** ((midi - s.key) / 12);
  if (s.loop) { src.loop = true; [src.loopStart, src.loopEnd] = s.loop; }
  g.gain.setValueAtTime(level, t); src.connect(g).connect(out); src.start(t, s.lead);
  const rel = RING.test(name) ? .5 : DECAY.test(name) ? .12 : /organ|accord/.test(name) ? .05 : .08;
  return { src, stop(at, fast) { const r = fast ? .015 : rel; g.gain.setTargetAtTime(0, at, r); src.stop(at + r * 7); } };
};

let noise;
window.startDrum = (ctx, out, midi, vel, t) => {
  if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const v = (vel / 100) ** 1.8, nodes = [];
  const env = (node, amp, dec) => { const g = ctx.createGain(); g.gain.setValueAtTime(amp * v, t); g.gain.exponentialRampToValueAtTime(.0004, t + dec); node.connect(g).connect(out); };
  const tone = (f, f2, amp, dec, type = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + Math.min(dec, .12)); env(o, amp, dec); o.start(t); o.stop(t + dec); nodes.push(o); };
  const hiss = (type, f, amp, dec, Q = .7) => { const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(); n.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = Q; env(n.connect(b), amp, dec); n.start(t, Math.random() * .2); n.stop(t + dec); nodes.push(n); };
  if (midi <= 36) { tone(130, 45, .7, .35); hiss('lowpass', 900, .15, .03); }
  else if ([37, 75, 76, 77].includes(midi)) tone(midi === 77 ? 1100 : 1700, 1500, .3, .06, 'triangle');
  else if (midi === 38 || midi === 40 || midi === 39) { tone(210, 170, .3, .12); hiss('highpass', 1500, .35, .2); }
  else if (midi === 42 || midi === 44) hiss('highpass', 7500, .22, .06);
  else if (midi === 46) hiss('highpass', 7000, .22, .4);
  else if ([49, 52, 55, 57].includes(midi)) { hiss('highpass', 4500, .3, 1.7); hiss('bandpass', 3000, .15, .6); }
  else if ([51, 53, 59].includes(midi)) { hiss('highpass', 6500, .12, .6); tone(3100, 3000, .04, .5, 'triangle'); }
  else if ([41, 43, 45, 47, 48, 50].includes(midi)) { const f = 70 + (midi - 41) * 14; tone(f * 1.5, f, .55, .4); }
  else if (midi === 80 || midi === 81) { tone(4200, 4190, .1, midi === 81 ? 1.4 : .15); tone(6700, 6690, .05, midi === 81 ? 1 : .1); }
  else if (midi === 54 || midi === 69 || midi === 70) hiss('bandpass', 8500, .35, .13, 2);
  else if (midi === 56) tone(560, 550, .2, .2, 'square');
  else { tone(320, 200, .35, .15); hiss('bandpass', 1800, .15, .08); }
  return { stop(at, fast) { if (fast) for (const n of nodes) try { n.stop(at); } catch { } } };
};
window.startClick = (ctx, out, strong, t) => {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = strong ? 1760 : 1175; o.type = 'triangle';
  g.gain.setValueAtTime(strong ? .4 : .24, t); g.gain.exponentialRampToValueAtTime(.0004, t + .06); o.connect(g).connect(out); o.start(t); o.stop(t + .07); return o;
};
}
