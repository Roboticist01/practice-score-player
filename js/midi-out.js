// Writes the piece as it is played (repeats, tempo, sounds, volumes, mutes) to a standard MIDI file.
window.writeMIDI = (score, tl, player) => {
  const DIV = 480, u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], tick = q => Math.round(q * DIV);
  const vlq = n => { const b = [n & 127]; while (n >>= 7) b.unshift(n & 127 | 128); return b; };
  const text = (type, s) => { const b = [...new TextEncoder().encode(s)]; return [255, type, ...vlq(b.length), ...b]; };
  const track = evs => {
    evs.sort((a, b) => a.t - b.t || a.o - b.o); let last = 0; const d = [];
    for (const e of evs) { d.push(...vlq(e.t - last)); for (const x of e.b) d.push(x); last = e.t; }
    d.push(0, 255, 47, 0); return [77, 84, 114, 107, ...u32(d.length), ...d];
  };
  const head = [{ t: 0, o: 0, b: text(3, score.title || 'Score') }]; let sig = '';
  for (const b of tl.bars) { const M = score.measures[b.m], s = M.beats + '/' + M.beatType; if (s !== sig) { sig = s; head.push({ t: tick(b.q), o: 1, b: [255, 88, 4, M.beats, Math.round(Math.log2(M.beatType)), 24, 8] }); } }
  for (const t of player.steady ? [{ q: 0 }] : tl.tempos) { const us = Math.min(0xFFFFFF, Math.round(6e7 / player.tempoAt(t.q))); head.push({ t: tick(t.q), o: 1, b: [255, 81, 3, us >> 16, us >> 8 & 255, us & 255] }); }
  const tracks = [track(head)], solo = player.mix.some(m => m.solo); let next = 0;
  score.parts.forEach((p, i) => {
    const m = player.mix[i]; if (m.mute || (solo && !m.solo)) return;
    const allDrums = n => m.inst === 'drums' || (!m.inst && (n.drum || p.drums)), notes = tl.notes.filter(x => x.part === i);
    const melodic = notes.some(x => !allDrums(x.n)), ch = melodic ? (next % 15 >= 9 ? next % 15 + 1 : next % 15) : 9; if (melodic) next++;
    const prog = n => m.inst && m.inst !== 'drums' ? programOf(m.inst) : n.prog ?? p.prog, evs = [{ t: 0, o: 0, b: text(3, p.name) }, { t: 0, o: 1, b: [176 | ch, 7, Math.round(m.vol * 127)] }];
    let cur = -1;
    for (const { n, on, off } of notes) {
      const c = allDrums(n) ? 9 : ch, key = Math.max(0, Math.min(127, Math.round(n.midi + (c === 9 ? 0 : player.shift(i))))), t = tick(on);
      if (c !== 9 && prog(n) !== cur) { cur = prog(n); evs.push({ t, o: 3, b: [192 | c, cur] }); }
      evs.push({ t, o: 4, b: [144 | c, key, Math.max(1, Math.min(127, Math.round(n.vel)))] }, { t: Math.max(t + 1, tick(off)), o: 2, b: [128 | c, key, 0] });
    }
    tracks.push(track(evs));
  });
  return new Blob([Uint8Array.from([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, tracks.length >> 8, tracks.length & 255, DIV >> 8, DIV & 255]), ...tracks.map(t => Uint8Array.from(t))], { type: 'audio/midi' });
};
