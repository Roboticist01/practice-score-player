// Reads a standard MIDI file into the same score model as musicxml.js (without notation).
window.readMIDI = buf => {
  const v = new DataView(buf); let p = 0;
  const str = n => { let s = ''; while (n--) s += String.fromCharCode(v.getUint8(p++)); return s; };
  const vlq = () => { let x = 0, b; do { b = v.getUint8(p++); x = x << 7 | b & 127; } while (b & 128); return x; };
  if (str(4) === 'RIFF') { p = 20; str(4); }
  p += 4; p += 2; const ntrk = v.getUint16(p); p += 2; const div = v.getUint16(p); p += 2;
  if (div & 0x8000) throw Error('This MIDI file counts video frames instead of beats, so its tempo cannot be changed.');
  const parts = new Map(), tempos = [], sigs = []; let end = 0, title = '';
  for (let t = 0; t < ntrk && p + 8 <= v.byteLength; t++) {
    const id = str(4), stop = v.getUint32(p) + (p += 4); let tick = 0, run = 0, name = '';
    if (id !== 'MTrk') { p = stop; continue; }
    const prog = {}, vol = {}, pan = {}, on = {}, pedal = {}, held = {};
    const part = ch => { const k = t + '/' + ch; if (!parts.has(k)) parts.set(k, { name: '', track: t, prog: prog[ch] ?? 0, drums: ch === 9, vol: vol[ch] ?? .8, pan: pan[ch] ?? 0, notes: [] }); return parts.get(k); };
    while (p < stop) {
      tick += vlq(); let s = v.getUint8(p); const q = tick / div;
      if (s & 128) p++; else s = run;
      if (s === 255) {
        const type = v.getUint8(p++), n = vlq(), at = p;
        if (type === 3) { name = str(n).trim(); if (t === 0) title = name; }
        else if (type === 81) tempos.push({ q, bpm: 6e7 / (v.getUint8(p) << 16 | v.getUint16(p + 1)) });
        else if (type === 88) sigs.push({ q, beats: v.getUint8(p), beatType: 2 ** v.getUint8(p + 1) });
        p = at + n;
      } else if (s >= 240) { p += 0; const n = vlq(); p += n; }
      else {
        run = s; const ch = s & 15, a = v.getUint8(p++), b = (s & 0xE0) === 0xC0 ? 0 : v.getUint8(p++), kind = s >> 4, key = ch + '/' + a;
        const off = () => { const n = on[key]; if (n) { delete on[key]; if (pedal[ch]) (held[ch] ??= []).push(n); else n.dur = q - n.q; } };
        if (kind === 9 && b) { off(); const n = { q, dur: 0, midi: a, vel: b, drum: ch === 9, gate: 1 }; part(ch).notes.push(n); on[key] = n; if (prog[ch] !== undefined && prog[ch] !== part(ch).prog) n.prog = prog[ch]; }
        else if (kind === 8 || kind === 9) off();
        else if (kind === 12) prog[ch] = a;
        else if (kind === 11) {
          if (a === 7) { vol[ch] = b / 127; if (parts.has(t + '/' + ch) && !q) part(ch).vol = b / 127; }
          if (a === 10) pan[ch] = (b - 64) / 64;
          if (a === 64) { pedal[ch] = b >= 64; if (b < 64) { for (const n of held[ch] ?? []) n.dur = q - n.q; held[ch] = []; } }
        }
        end = Math.max(end, q);
      }
    }
    for (const n of [...Object.values(on), ...Object.values(held).flat()]) if (!n.dur) n.dur = Math.max(.25, tick / div - n.q);
    for (const x of parts.values()) if (x.track === t) x.name = name;
    p = stop;
  }
  const list = [...parts.values()].filter(x => x.notes.length);
  if (!list.length) throw Error('This MIDI file has no notes to play.');
  list.forEach((x, i) => { x.name ||= x.drums ? 'Percussion' : `Part ${i + 1}`; });
  sigs.sort((a, b) => a.q - b.q); tempos.sort((a, b) => a.q - b.q);
  if (!sigs.length || sigs[0].q > 0) sigs.unshift({ q: 0, beats: 4, beatType: 4 });
  const measures = [];
  for (let q = 0, i = 0; q < end - .01;) {
    while (sigs[i + 1] && sigs[i + 1].q <= q + .01) i++;
    const { beats, beatType } = sigs[i]; let len = beats * 4 / beatType;
    if (sigs[i + 1] && sigs[i + 1].q < q + len) len = sigs[i + 1].q - q;
    measures.push({ num: String(measures.length + 1), q, len, beats, beatType }); q += len;
  }
  const at = q => { let a = 0, b = measures.length - 1; while (a < b) { const c = a + b + 1 >> 1; if (measures[c].q <= q + 1e-6) a = c; else b = c - 1; } return a; };
  for (const x of list) for (const n of x.notes) { n.m = at(n.q); n.on = n.q - measures[n.m].q; }
  const m = measures[0];
  return { title, composer: '', parts: list, measures, tempos: tempos.map(t => { const m = at(t.q); return { m, at: t.q - measures[m].q, bpm: t.bpm }; }), beat: m.beatType === 8 && m.beats % 3 === 0 ? 1.5 : m.beatType === 2 ? 2 : 1 };
};
