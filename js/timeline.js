// Turns a score into the order in which it is played: repeats, endings, D.C., D.S. and coda.
window.playOrder = (measures, repeats = true) => {
  const N = measures.length, all = [...Array(N).keys()];
  if (!repeats) {
    // Straight through once, taking only the last ending of each repeat.
    return all.filter(i => { const g = group(i); return !g || g.nums.includes(g.max); });
  }
  function spans() {
    const s = Array(N).fill(null); let cur = null;
    for (let i = 0; i < N; i++) { const m = measures[i]; if (m.endStart) cur = { nums: m.endStart, from: i }; s[i] = cur; if (cur) cur.to = i; if (m.endStop) cur = null; }
    for (let i = 0; i < N; i++) if (s[i] && !s[i].max) {
      const run = []; let j = i; while (j < N && s[j]) { if (run.at(-1) !== s[j]) { if (run.length && s[j].nums.includes(1)) break; run.push(s[j]); } j++; }
      const max = Math.max(...run.flatMap(r => r.nums)); run.forEach(r => r.max = max);
    }
    return s;
  }
  function group(i) { return (playOrder.s && playOrder.of === measures ? playOrder.s : (playOrder.of = measures, playOrder.s = spans()))[i]; }
  const out = []; let i = 0, start = 0, pass = 1, jumped = false;
  while (i < N && out.length < 20000) {
    const m = measures[i], g = group(i);
    if (m.repF && i !== start) { start = i; pass = 1; }
    if (g && i === g.from && !g.nums.includes(jumped ? g.max : pass)) {
      i = g.to + 1; if (!group(i)) { start = i; pass = 1; }
      continue;
    }
    out.push(i);
    if (jumped && m.fine) break;
    if (jumped && m.tocoda) { const c = measures.findIndex((x, k) => k > i && (x.coda || x.codaSign)); if (c > 0) { i = c; start = c; pass = 1; continue; } }
    if (m.repB && !jumped) {
      const times = m.times > 2 ? m.times : Math.max(2, g?.max ?? 2);
      if (pass < times) { pass++; i = start; continue; }
      start = i + 1; pass = 1;
    } else if (g && i === g.to && !group(i + 1)) { start = i + 1; pass = 1; }
    if (!jumped && (m.dacapo || m.dalsegno)) {
      jumped = true; const s = measures.findIndex(x => x.segno);
      i = m.dalsegno && s >= 0 ? s : 0; start = i; pass = 1; continue;
    }
    i++;
  }
  return out;
};

window.buildTimeline = (score, repeats) => {
  const order = playOrder(score.measures, repeats), bars = [], events = [], notes = [], tempos = []; let q = 0;
  const byBar = score.parts.map(p => { const a = score.measures.map(() => []); for (const n of p.notes) a[n.m].push(n); return a; });
  const inForce = m => { let b = score.tempos[0]?.bpm ?? 100; for (const t of score.tempos) { if (t.m > m || (t.m === m && t.at > .001)) break; b = t.bpm; } return b; };
  for (const m of order) {
    const M = score.measures[m]; bars.push({ m, q, len: M.len });
    tempos.push({ q, bpm: inForce(m) });
    for (const t of score.tempos) if (t.m === m && t.at > .001 && t.at < M.len) tempos.push({ q: q + t.at, bpm: t.bpm });
    byBar.forEach((a, part) => { for (const n of a[m]) {
      const on = Math.max(0, q + n.on), off = on + Math.max(.03, n.dur * (n.gate ?? .96));
      const x = { part, n, on, off }; notes.push(x); events.push({ q: on, x, start: true }, { q: off, x, start: false });
    } });
    q += M.len;
  }
  events.sort((a, b) => a.q - b.q || a.start - b.start);
  notes.sort((a, b) => a.on - b.on);
  return { bars, events, notes, tempos: tempos.filter((t, i) => !i || t.bpm !== tempos[i - 1].bpm), total: q };
};
