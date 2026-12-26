// Plays a timeline. It schedules a fraction of a second ahead, so tempo changes are heard at once.
window.Player = class {
  constructor() {
    this.bpm = 100; this.steady = false; this.metronome = false; this.countIn = false; this.loop = null;
    this.mix = []; this.q = 0; this.playing = false; this.voices = new Map(); this.clicks = []; this.anchors = [];
  }
  open() {
    if (this.ctx) return this.ctx;
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    this.master = c.createDynamicsCompressor(); this.master.threshold.value = -14; this.master.ratio.value = 5; this.master.connect(c.destination);
    const len = c.sampleRate * 1.8 | 0, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.5; }
    this.hall = c.createConvolver(); this.hall.buffer = ir; const wet = c.createGain(); wet.gain.value = .22; this.hall.connect(wet).connect(this.master);
    return c;
  }
  setScore(score, tl) {
    this.stop(); this.open(); this.score = score; this.tl = tl; this.base = tl.tempos[0].bpm; this.q = 0; this.loop = null;
    this.strips?.forEach(s => s.gain.disconnect());
    this.strips = score.parts.map((p, i) => {
      const gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner();
      pan.pan.value = p.pan || (score.parts.length > 1 ? (i / (score.parts.length - 1) - .5) * .7 : 0);
      gain.connect(pan); pan.connect(this.master); pan.connect(this.hall); return { gain };
    });
  }
  setTimeline(tl) { const was = this.playing; this.pause(); this.tl = tl; this.loop = null; this.q = Math.min(this.q, tl.total); return was; }
  applyMix() {
    const solo = this.mix.some(m => m.solo), k = 1 / Math.sqrt(Math.max(1, this.mix.length / 3));
    this.strips?.forEach((s, i) => { const m = this.mix[i]; s.gain.gain.setTargetAtTime(m.mute || (solo && !m.solo) ? 0 : m.vol * k, this.ctx.currentTime, .015); });
  }
  // Quarter notes per minute at a playing position.
  tempoAt(q) { // used for playing and for the MIDI file
    if (this.steady) return this.bpm;
    let b = this.base; for (const t of this.tl.tempos) { if (t.q > q + 1e-6) break; b = t.bpm; } return b * this.bpm / this.base;
  }
  secondsAt(q) {
    if (this.steady) return q * 60 / this.bpm;
    let s = 0; const T = this.tl.tempos;
    for (let i = 0; i < T.length && T[i].q < q; i++) s += (Math.min(q, T[i + 1]?.q ?? Infinity) - T[i].q) * 60 / T[i].bpm;
    return s * this.base / this.bpm;
  }
  barAt(q) { const B = this.tl.bars; let a = 0, b = B.length - 1; while (a < b) { const c = a + b + 1 >> 1; if (B[c].q <= q + 1e-6) a = c; else b = c - 1; } return a; }
  beatLen(bar) { const M = this.score.measures[bar.m]; return M.beatType === 8 && M.beats % 3 === 0 && M.beats > 3 ? 1.5 : 4 / M.beatType; }
  nextBeat(q) {
    const i = this.barAt(q);
    for (const bar of [this.tl.bars[i], this.tl.bars[i + 1]]) if (bar) {
      const len = this.beatLen(bar), M = this.score.measures[bar.m], full = M.beats * 4 / M.beatType;
      const lead = bar.len < full - .01 && (M.implicit || bar.m === 0) ? full - bar.len : 0; // an upbeat ends on the last beat
      for (let k = Math.ceil((Math.max(q, bar.q) - bar.q + lead - 1e-6) / len); k * len - lead < bar.len - 1e-6; k++) if (k * len >= lead - 1e-6) return { q: bar.q + k * len - lead, strong: k === 0 };
    }
    return null;
  }
  index(q) { const E = this.tl.events; let a = 0, b = E.length; while (a < b) { const c = a + b >> 1; if (E[c].q < q - 1e-6) a = c + 1; else b = c; } return a; }

  async play(skipCount) {
    if (this.playing || !this.tl) return;
    const c = this.open(); this.playing = true; await c.resume(); if (!this.playing) return;
    if (this.q >= this.tl.total - 1e-3) this.q = this.loop?.[0] ?? 0;
    if (this.loop && (this.q < this.loop[0] - 1e-6 || this.q >= this.loop[1] - 1e-6)) this.q = this.loop[0];
    this.applyMix(); this.t = c.currentTime + .1; this.done = false;
    if (this.countIn && !skipCount) {
      const bar = this.tl.bars[this.barAt(this.q)], M = this.score.measures[bar.m], len = this.beatLen(bar), full = M.beats * 4 / M.beatType;
      const n = Math.max(1, Math.round(full / len)), start = this.t; let shown = this.q;
      const lead = bar.len < full - .01 && bar.m === 0 ? full - bar.len : 0, count = n + Math.ceil(lead / len - 1e-6), spb = len * 60 / this.tempoAt(this.q);
      this.anchors = [{ t: start, q: shown }];
      for (let i = 0; i < count; i++) this.clicks.push(startClick(c, this.master, i % n === 0, start + i * spb));
      this.t += (n + lead / len) * spb;
    }
    this.i = this.index(this.q); this.beatQ = this.q; this.anchors.push({ t: this.t, q: this.q });
    this.tick(); this.timer = setInterval(() => this.tick(), 30);
  }
  // `ahead`: seconds to schedule now, for callers about to keep the browser busy.
  tick(ahead = 0) {
    const c = this.ctx, horizon = c.currentTime + Math.max(document.hidden ? 1.3 : .15, ahead), end = this.loop?.[1] ?? this.tl.total;
    if (this.done) { if (c.currentTime > this.t + .6) { this.pause(); this.q = this.loop?.[0] ?? 0; this.onend?.(); } return; }
    if (this.t < c.currentTime - .05) this.t = c.currentTime + .05; // the browser stalled: carry on from here
    for (let guard = 0; guard < 5000 && this.t < horizon; guard++) {
      const bpm = this.tempoAt(this.q), ev = this.tl.events[this.i], beat = this.metronome ? this.nextBeat(this.beatQ) : null;
      const change = this.steady ? null : this.tl.tempos.find(x => x.q > this.q + 1e-6);
      const next = Math.min(ev?.q ?? Infinity, beat?.q ?? Infinity, change?.q ?? Infinity, end), dt = Math.max(0, next - this.q) * 60 / bpm;
      if (this.t + dt > horizon) { this.q += (horizon - this.t) * bpm / 60; this.t = horizon; break; }
      this.q = Math.max(this.q, next); this.t += dt;
      if (next >= end - 1e-6) {
        this.anchors.push({ t: this.t, q: end });
        if (this.loop) { this.silence(this.t); this.q = this.beatQ = this.loop[0]; this.i = this.index(this.q); this.anchors.push({ t: this.t, q: this.q }); continue; }
        for (const v of this.voices.values()) v?.stop(this.t); this.voices.clear(); this.done = true; break;
      }
      if (beat && beat.q <= this.q + 1e-6) { this.clicks.push(startClick(c, this.master, beat.strong, this.t)); this.beatQ = beat.q + .01; }
      else if (!this.metronome) this.beatQ = this.q;
      if (ev && ev.q <= this.q + 1e-6) { this.fire(ev); this.i++; }
    }
    this.anchors.push({ t: this.t, q: this.q });
    while (this.anchors.length > 2 && this.anchors[1].t < c.currentTime - 1) this.anchors.shift();
    if (this.clicks.length > 40) this.clicks.splice(0, 20);
  }
  fire({ x, start }) {
    if (!start) { this.voices.get(x)?.stop(this.t); this.voices.delete(x); return; }
    const { n, part } = x, m = this.mix[part], out = this.strips[part].gain;
    const drum = m.inst === 'drums' || (!m.inst && (n.drum || this.score.parts[part].drums));
    this.voices.set(x, drum ? startDrum(this.ctx, out, n.midi, n.vel, this.t) : startVoice(this.ctx, out, this.instrument(part, n), n.midi + this.shift(part), n.vel, this.t));
  }
  // Semitones between the key a part was read in and the one chosen for it.
  shift(part) { const t = this.mix[part].key; return t === undefined || t === null ? 0 : t - (this.score.parts[part].trans || 0); }
  instrument(part, n) { const m = this.mix[part]; return m.inst && m.inst !== 'drums' ? m.inst : instrumentFor(n.prog ?? this.score.parts[part].prog); }
  silence(t) { for (const v of this.voices.values()) v?.stop(t, true); this.voices.clear(); }
  // The position being heard right now.
  position() {
    if (!this.playing || !this.anchors.length) return this.q;
    const t = this.ctx.currentTime - (this.ctx.outputLatency || 0), A = this.anchors; let i = A.length - 1;
    while (i > 0 && A[i].t > t) i--;
    const a = A[i], b = A[i + 1]; if (!b || t <= a.t) return a.q;
    return b.t > a.t ? a.q + (b.q - a.q) * (t - a.t) / (b.t - a.t) : b.q;
  }
  pause() {
    if (!this.playing) return; const q = this.position(); this.playing = false; clearInterval(this.timer);
    this.silence(this.ctx.currentTime); for (const o of this.clicks) try { o.stop(); } catch { } this.clicks = []; this.anchors = []; this.q = q;
  }
  stop() { this.pause(); this.q = 0; }
  seek(q) { const was = this.playing; this.pause(); this.q = Math.max(0, Math.min(q, this.tl.total)); if (was) this.play(true); }
};
