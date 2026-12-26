{
const $ = id => document.getElementById(id);
const P = new Player(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let score = null, cuts = null, drawings = new Map(), current = 0, playing = 0, boxes = [], zoomed = 0, token = 0, lastSystem = -1, fileInfo = null;
const mmss = s => { s = Math.round(s); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };
const say = (t = '', busy) => { $('msg').textContent = t; $('note').hidden = !t; $('cancel').hidden = $('prog').hidden = busy === undefined; $('close').hidden = busy !== undefined; $('peek').hidden = true; if (busy !== undefined) { if (busy === null) $('prog').removeAttribute('value'); else $('prog').value = busy; } };
const paint = () => new Promise(r => setTimeout(r, 40));

// The last score and its settings are kept in this browser, so a reload carries on.
const store = {
  db: new Promise(ok => { try { const r = indexedDB.open('score-player', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } }),
  async get(k) { const d = await this.db; return d && new Promise(ok => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(); }); },
  async set(k, v) { const d = await this.db; try { d?.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch { } },
  async drop(prefix) { const d = await this.db; try { d?.transaction('kv', 'readwrite').objectStore('kv').delete(IDBKeyRange.bound(prefix, prefix + '\uffff')); } catch { } }
};
let saveTimer;
const settings = () => ({ bpm: P.bpm, steady: P.steady, repeats: $('repeats').checked, click: P.metronome, count: P.countIn, zoom: +$('zoom').value,
  loop: $('loop').checked, from: $('from').value, to: $('to').value, mix: P.mix, q: P.position() });
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => score && store.set('settings', settings()), 400); };

// ---------- tempo ----------
const written = () => P.base / score.beat;
function setBpm(beats, from) {
  if (!(beats > 0)) return showTempo();
  const v = clamp(beats, 5, 500); P.bpm = v * score.beat; showTempo(from); save();
}
function showTempo(from) {
  const v = P.bpm / score.beat, shown = Math.round(v * 10) / 10;
  if (from !== 'bpm') $('bpm').value = shown;
  $('slide').value = v;
  if (from !== 'length') $('length').value = mmss(P.secondsAt(P.tl.total));
  for (const b of $('pct').children) b.setAttribute('aria-pressed', Math.abs(v / written() - b.dataset.p / 100) < .004);
  const w = Math.round(written() * 10) / 10;
  $('written').textContent = score.guessed ? `Marked “${score.guessed}”, taken as ${w}` : score.tempos.length ? `Written tempo ${w}` : `No tempo is written, so 100% is ${w}`;
}
$('pct').innerHTML = [50, 75, 100, 125, 150].map(p => `<button data-p="${p}">${p}%</button>`).join('');
$('pct').onclick = e => e.target.dataset.p && setBpm(written() * e.target.dataset.p / 100);
$('bpm').oninput = e => +e.target.value >= 5 && setBpm(+e.target.value, 'bpm');
$('bpm').onchange = e => setBpm(+e.target.value);
$('slide').oninput = e => setBpm(+e.target.value);
const nudge = d => setBpm(Math.round(P.bpm / score.beat) + d);
$('slower').onclick = () => nudge(-1); $('faster').onclick = () => nudge(1);
$('length').onchange = e => {
  const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(e.target.value), s = m ? (+m[1] || 0) * 60 + +m[2] : 0;
  if (s > 0) setBpm(P.bpm / score.beat * P.secondsAt(P.tl.total) / s); else showTempo();
};
let taps = [];
const tap = () => {
  const t = performance.now(); if (t - taps.at(-1) > 2500) taps = []; taps.push(t); taps = taps.slice(-8);
  if (taps.length > 1) setBpm(Math.round(60000 * (taps.length - 1) / (t - taps[0])));
};
$('tap').onpointerdown = e => { e.preventDefault(); tap(); };
$('tap').onclick = e => { if (!e.detail) tap(); }; // keyboard presses

// ---------- transport ----------
function icon() { $('playicon').setAttribute('d', P.playing ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 4v16l13-8z'); $('play').setAttribute('aria-label', P.playing ? 'Pause' : 'Play'); }
async function toggle() {
  if (!score) return;
  if (P.playing) { P.pause(); icon(); save(); return; }
  const mine = token; P.open().resume();
  if (P.pending) { const was = $('msg').textContent; say('Loading the instruments'); await P.pending; if (mine !== token) return; if ($('msg').textContent === 'Loading the instruments') say(was); }
  if (P.playing) return;
  lastSystem = -1; P.play(); icon();
}
$('play').onclick = toggle;
P.onend = () => { icon(); draw(true); };
const seek = q => { P.seek(q); draw(true); save(); };
$('start').onclick = () => { lastSystem = -1; seek(P.loop?.[0] ?? 0); };
$('seek').oninput = e => seek(P.tl.total * e.target.value / 1000);
$('click').onchange = e => { P.metronome = e.target.checked; P.beatQ = P.q; save(); };
$('count').onchange = e => { P.countIn = e.target.checked; save(); };
$('steady').onchange = e => { P.steady = e.target.checked; showTempo(); save(); };
$('repeats').onchange = () => {
  const m = P.tl.bars[P.barAt(P.position())].m, was = P.setTimeline(buildTimeline(score, $('repeats').checked));
  P.q = P.tl.bars.find(b => b.m >= m)?.q ?? 0; setLoop(); showTempo(); if (was) P.play(true); icon(); draw(true); save();
};
function setLoop() {
  P.loop = null; if (!$('loop').checked) return say();
  const find = t => score.measures.findIndex(m => m.num === t.trim());
  let a = find($('from').value), b = find($('to').value);
  if (a < 0 || b < 0) return say(`Bar ${a < 0 ? $('from').value : $('to').value} is not in this score. Its bars run from ${score.measures[0].num} to ${score.measures.at(-1).num}.`);
  if (a > b) [a, b] = [b, a];
  const B = P.tl.bars, i = B.findIndex(x => x.m === a), j = B.findIndex((x, k) => k >= i && x.m === b);
  if (i < 0 || j < 0) return say('Those bars are not played with the repeats switched off.');
  say(); P.loop = [B[i].q, B[j].q + B[j].len];
}
for (const id of ['loop', 'from', 'to']) $(id).onchange = () => {
  if (id !== 'loop') $('loop').checked = true;
  setLoop(); const q = P.position(); if (P.loop && (q < P.loop[0] || q >= P.loop[1])) seek(P.loop[0]); save();
};
addEventListener('keydown', e => {
  if (!score || e.ctrlKey || e.metaKey || e.altKey) return;
  const el = e.target, typing = /INPUT|SELECT/.test(el.tagName) && el.type !== 'checkbox';
  if (typing || (e.key === ' ' && /BUTTON|INPUT/.test(el.tagName))) return;
  const bar = P.barAt(P.position()), k = { ' ': toggle, Home: $('start').onclick, ArrowUp: () => nudge(1), ArrowDown: () => nudge(-1), t: tap,
    ArrowLeft: () => seek(P.tl.bars[Math.max(0, bar - (P.position() - P.tl.bars[bar].q < .5 ? 1 : 0))].q), ArrowRight: () => P.tl.bars[bar + 1] && seek(P.tl.bars[bar + 1].q) }[e.key];
  if (k) { e.preventDefault(); if (!(e.repeat && e.key === ' ')) k(); }
});

// ---------- instruments ----------
// Horns, trumpets and clarinets are printed in one key and sound in another. For a printed score this is a guess, so it can be changed.
const KEYS = [[0, 'In C'], [-2, 'In B♭'], [-3, 'In A'], [-1, 'In B'], [-4, 'In A♭'], [-5, 'In G, sounds lower'], [-7, 'In F, sounds lower'], [-8, 'In E, sounds lower'], [-9, 'In E♭, sounds lower'], [-10, 'In D, sounds lower'], [-12, 'In C, an octave lower'], [-14, 'In B♭, an octave lower'], [2, 'In D, sounds higher'], [3, 'In E♭, sounds higher'], [4, 'In E, sounds higher'], [5, 'In F, sounds higher'], [12, 'In C, an octave higher']];
const hasKey = p => score.scanned && !p.drums && /horn|trumpet|clarinet|cornet|saxophone|^part \d/i.test(p.name);
function partList() {
  const opts = '<option value="">As written</option>' + INSTRUMENTS.map(n => `<option value="${n}">${niceName(n)}</option>`).join('') + '<option value="drums">Drum kit</option>';
  $('parts').innerHTML = score.parts.map((p, i) => `<div class="part" data-i="${i}"><b></b><div class="btns"><button class="mute" aria-pressed="false">Mute</button><button class="solo" aria-pressed="false">Solo</button>${score.xml && score.parts.length > 1 ? '<button class="show" aria-pressed="true">Show</button>' : ''}</div><select id="inst${i}" class="inst" aria-label="Sound">${opts}</select><input id="vol${i}" type="range" min="0" max="100" aria-label="Volume">${hasKey(p) ? `<select id="key${i}" class="key" aria-label="Key it is written in">${KEYS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>` : ''}</div>`).join('');
  [...$('parts').children].forEach((el, i) => {
    const p = score.parts[i], m = P.mix[i];
    el.querySelector('b').textContent = p.name;
    el.querySelector('option').textContent = `${p.drums ? 'Drum kit' : niceName(instrumentFor(p.prog))} (as written)`;
    el.querySelector('.inst').value = m.inst; if (hasKey(p)) el.querySelector('.key').value = m.key ?? p.trans ?? 0; el.querySelector('input').value = m.vol * 100;
  });
  showMix();
}
function showMix() {
  const solo = P.mix.some(m => m.solo);
  [...$('parts').children].forEach((el, i) => { const m = P.mix[i];
    el.classList.toggle('off', m.mute || (solo && !m.solo));
    for (const k of ['mute', 'solo', 'show']) el.querySelector('.' + k)?.setAttribute('aria-pressed', !!m[k]); });
  P.applyMix(); save();
}
$('parts').onclick = async e => {
  const k = ['mute', 'solo', 'show'].find(k => e.target.classList.contains(k)); if (!k) return;
  const m = P.mix[e.target.closest('.part').dataset.i];
  if (k === 'show' && m.show && P.mix.filter(x => x.show).length === 1) return say('At least one part has to stay on the page.');
  m[k] = !m[k]; showMix(); if (k === 'show') { say(); await engrave(); }
};
$('parts').oninput = e => { if (e.target.type === 'range') { P.mix[e.target.closest('.part').dataset.i].vol = e.target.value / 100; P.applyMix(); save(); } };
$('parts').onchange = e => { if (e.target.tagName === 'SELECT') { const m = P.mix[e.target.closest('.part').dataset.i]; if (e.target.className === 'key') m.key = +e.target.value; else m.inst = e.target.value; save(); loadSounds(); } };

function loadSounds() {
  const need = new Map(), ctx = P.open();
  score.parts.forEach((p, i) => { for (const n of p.notes) {
    if (P.mix[i].inst === 'drums' || (!P.mix[i].inst && (n.drum || p.drums))) continue;
    const k = P.instrument(i, n); if (!need.has(k)) need.set(k, new Set()); need.get(k).add(n.midi + P.shift(i));
  } });
  const missing = [], job = P.pending = Promise.all([...need].map(async ([k, midis]) => { if (!await loadInstrument(ctx, k, midis)) missing.push(niceName(k)); }))
    .then(() => { if (P.pending === job) { P.pending = null; if (missing.length) say(`Could not load the sound of: ${missing.join(', ')}. A plain tone is used instead.`); } });
  return job;
}

// ---------- notation ----------
async function engrave() {
  if (!score?.xml) return;
  const mine = token; $('by').textContent = 'Drawing the score'; await paint(); if (mine !== token) return;
  for (const d of drawings.values()) d.el.remove(); drawings.clear(); $('sheet').replaceChildren(); zoomed = $('sheet').clientWidth;
  await turnTo(cuts ? current : 0); if (mine !== token) return;
  byline(); lastSystem = -1; draw(true);
}
// Draws section i of the score (the whole score if it is short) out of sight. `boxes` says where its bars are.
function drawing(i) {
  if (drawings.has(i)) return drawings.get(i);
  const el = document.createElement('div'), d = { el, boxes: [] }; el.className = 'sec'; $('sheet').append(el); drawings.set(i, d);
  d.ready = (async () => {
    const from = cuts ? cuts.list[i].from : 0, xml = cuts ? cuts.cut(i) : score.xml;
    try {
      const osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(el, { backend: 'svg', autoResize: false, drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false, drawPartNames: true, autoBeam: !/<beam[ >]/.test(score.xml), followCursor: false });
      osmd.EngravingRules.AutoGenerateMultipleRestMeasuresFromRestMeasures = false;
      osmd.EngravingRules.RenderMultipleRestMeasures = false;
      for (const k of ['RenderTitle', 'RenderSubtitle', 'RenderComposer', 'RenderLyricist']) osmd.EngravingRules[k] = false;
      if (P.playing) P.tick(2.5); await osmd.load(xml);
      if (cuts) await paint(); if (drawings.get(i) !== d) return d;
      osmd.Sheet.Instruments.forEach((x, k) => { if (P.mix[k]) x.Visible = P.mix[k].show; });
      osmd.zoom = $('zoom').value / 100 * (zoomed < 600 ? .75 : 1); if (P.playing) P.tick(2.5); osmd.render(); measure(osmd, d.boxes, from);
    } catch (err) { console.error(err); el.textContent = cuts ? 'The notation of these bars could not be drawn, but they can still be played.' : 'The notation of this file could not be drawn, but it can still be played.'; }
    return d;
  })();
  return d;
}
async function turnTo(i) {
  current = i; const mine = token, d = drawing(i); if (cuts) sectionName(); await d.ready; if (mine !== token || current !== i || drawings.get(i) !== d) return;
  for (const [k, x] of drawings) x.el.classList.toggle('on', k === i);
  boxes = d.boxes; lastSystem = -1;
  if (!cuts) return;
  if (playing !== i) { $('view').scrollTop = 0; $('hl').style.display = $('line').style.display = 'none'; }
  // Get the section that comes next ready, and let go of the others.
  clearTimeout(turnTo.soon); turnTo.soon = setTimeout(() => { if (mine !== token) return; const n = upcoming(); for (const [k, x] of drawings) if (k !== current && k !== playing && k !== n) { x.el.remove(); drawings.delete(k); } if (n !== null) drawing(n); }, 600);
}
const upcoming = () => { const B = P.tl.bars; for (let k = P.barAt(P.position()); k < B.length; k++) { const c = cuts.of(B[k].m); if (c !== playing) return c; } return null; };
function sectionName() {
  const { from, to } = cuts.list[current], M = score.measures, page = i => { while (i > 0 && !M[i].page) i--; return M[i].page; }, a = page(from), b = page(to - 1);
  $('partname').textContent = `Bars ${M[from].num} to ${M[to - 1].num} of ${M.at(-1).num}${a ? `, page${a === b ? ` ${a}` : `s ${a} to ${b}`} of the file` : ''}`;
  $('prevpart').disabled = !current; $('nextpart').disabled = current === cuts.list.length - 1;
}
$('prevpart').onclick = () => turnTo(current - 1).then(() => draw(true, true)); $('nextpart').onclick = () => turnTo(current + 1).then(() => draw(true, true));
$('goto').onchange = e => { const m = score.measures.findIndex(x => x.num === e.target.value.trim()), b = P.tl.bars.find(x => x.m === m); if (b) { say(); seek(b.q); } else if (e.target.value) say(`Bar ${e.target.value} is not in this score. Its bars run from ${score.measures[0].num} to ${score.measures.at(-1).num}.`); e.target.value = ''; };
// Where every bar, and every beat inside it, sits on the page.
function measure(osmd, boxes, from) {
  const u = 10 * osmd.zoom, off = { x: $('sheet').offsetLeft, y: $('sheet').offsetTop }, sys = new Map();
  osmd.GraphicSheet.MeasureList.forEach((list, i) => {
    const gs = list.filter(g => g?.ParentStaffLine && g.ParentMusicSystem); if (!gs.length) return;
    const s = gs[0].ParentMusicSystem, lines = gs.map(g => g.ParentStaffLine.PositionAndShape.AbsolutePosition.y);
    if (!sys.has(s)) sys.set(s, sys.size);
    const x = gs[0].PositionAndShape.AbsolutePosition.x, pts = new Map();
    for (const g of gs) for (const e of g.staffEntries) { const t = Math.round(e.relInMeasureTimestamp.RealValue * 4000) / 1000, px = e.PositionAndShape.AbsolutePosition.x; if (!pts.has(t) || px < pts.get(t)) pts.set(t, px); }
    boxes[from + i] = { x: x * u + off.x, w: gs[0].PositionAndShape.Size.width * u, y: (Math.min(...lines) - 1.5) * u + off.y, h: (Math.max(...lines) - Math.min(...lines) + 7) * u, sys: sys.get(s),
      pts: [...pts].map(([t, px]) => [t, px * u + off.x]).sort((a, b) => a[0] - b[0]) };
  });
}
function xIn(box, at, len) {
  const p = box.pts, end = [len, box.x + box.w]; if (!p.length) return box.x + box.w * at / len;
  let i = p.length - 1; while (i > 0 && p[i][0] > at) i--;
  const a = p[i], b = p[i + 1] ?? end; return b[0] > a[0] ? a[1] + (b[1] - a[1]) * clamp((at - a[0]) / (b[0] - a[0]), 0, 1) : a[1];
}
$('paper').onclick = e => {
  if (!score || !boxes.length) return;
  const r = $('paper').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = -1, d = 1e9;
  boxes.forEach((b, i) => { if (!b) return; const dy = Math.max(b.y - y, 0, y - b.y - b.h), dx = Math.max(b.x - x, 0, x - b.x - b.w); if (dy * 3 + dx < d) { d = dy * 3 + dx; best = i; } });
  if (best < 0) return;
  const now = P.position(), all = P.tl.bars.filter(b => b.m === best); if (!all.length) return;
  const bar = all.reduce((a, b) => Math.abs(b.q - now) < Math.abs(a.q - now) ? b : a), pts = boxes[best].pts;
  const at = pts.length ? pts.reduce((a, p) => Math.abs(p[1] - x) < Math.abs(a[1] - x) ? p : a)[0] : 0;
  seek(bar.q + Math.min(at, bar.len));
};

// ---------- drawing the position ----------
let drawn = -1;
function draw(force, browsing) {
  if (!score || !P.tl) return;
  const q = P.position(); if (!force && q === drawn) return; drawn = q;
  const i = P.barAt(q), bar = P.tl.bars[i], total = P.tl.total;
  $('bar').textContent = `Bar ${score.measures[bar.m].num}`;
  $('clock').textContent = `${mmss(P.secondsAt(q))} of ${mmss(P.secondsAt(total))}`;
  if (document.activeElement !== $('seek') || P.playing) $('seek').value = q / total * 1000;
  if (!score.xml) return roll(q);
  if (cuts && !browsing) { // turn to the section being played, unless someone is looking elsewhere
    const c = cuts.of(bar.m); if (c !== playing || (force && c !== current)) { playing = c; if (c !== current) { turnTo(c).then(() => draw(true, true)); return; } turnTo(c); }
  }
  const b = boxes[bar.m], on = b ? 'block' : 'none'; $('hl').style.display = $('line').style.display = on; if (!b) return;
  $('hl').style.cssText += `;transform:translate(${b.x}px,${b.y}px);width:${b.w}px;height:${b.h}px`;
  $('line').style.cssText += `;transform:translate(${xIn(b, q - bar.q, bar.len)}px,${b.y}px);height:${b.h}px`;
  if (b.sys !== lastSystem) {
    const v = $('view'), top = b.y + $('paper').offsetTop - 24;
    if (lastSystem >= 0 || P.playing || q > 0) { if (top < v.scrollTop || top + b.h + 60 > v.scrollTop + v.clientHeight || P.playing) v.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches || !P.playing ? 'auto' : 'smooth' }); }
    else v.scrollTop = 0;
    lastSystem = b.sys;
  }
}
const SPAN = 16; // quarter notes across the MIDI view
const hue = i => `hsl(${(345 + i * 137.5) % 360} 62% 38%)`;
function roll(q) {
  const c = $('roll'), r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (!w) return;
  if (c.width !== (w * r | 0) || c.height !== (h * r | 0)) { c.width = w * r; c.height = h * r; }
  const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  let lo = 127, hi = 0; for (const p of score.parts) for (const n of p.notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); } lo -= 2; hi += 2;
  const left = q - SPAN * .2, X = x => (x - left) / SPAN * w, H = (h - 26) / (hi - lo + 1), solo = P.mix.some(m => m.solo);
  g.font = '14px Figtree,sans-serif'; g.fillStyle = '#6f4a51'; g.strokeStyle = '#e3cdcb';
  for (const b of P.tl.bars) if (b.q > left - 4 && b.q < left + SPAN) { const x = X(b.q); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(score.measures[b.m].num, x + 5, h - 8); }
  for (const { part, n, on, off } of P.tl.notes) {
    if (on > left + SPAN) break; if (off < left) continue; const m = P.mix[part];
    g.fillStyle = hue(part); g.globalAlpha = m.mute || (solo && !m.solo) ? .15 : on <= q && off > q ? 1 : .55; g.fillRect(X(on), (hi - n.midi) * H, Math.max(3, (off - on) / SPAN * w - 1), Math.max(2, H - 1));
  }
  g.globalAlpha = 1; g.fillStyle = '#0b6e78'; g.fillRect(X(q) - 1, 0, 3, h);
}
$('roll').onclick = e => seek(P.position() + (e.offsetX / $('roll').clientWidth - .2) * SPAN);
const frame = () => { if (P.playing) draw(); requestAnimationFrame(frame); }; requestAnimationFrame(frame);
$('zoom').onchange = () => { engrave(); save(); };
let sizing; const ro = new ResizeObserver(() => { clearTimeout(sizing); sizing = setTimeout(() => { if (score?.xml ? drawings.size && Math.abs($('sheet').clientWidth - zoomed) > 8 : score) score.xml ? engrave() : draw(true); }, 250); }); ro.observe($('view'));

// ---------- opening a score ----------
const byline = () => { const n = score.parts.length; $('by').textContent = [score.composer, `${n} ${n === 1 ? 'instrument' : 'instruments'}`, `${score.measures.length} bars`].filter(Boolean).join(', '); };
const NOTE = { 1: 'M12 27V3', 2: 'M12 27V3', 1.5: 'M12 27V3', .5: 'M12 27V3c1 5 7 6 6 12', .25: 'M12 27V3c1 5 7 6 6 12M12 9c1 5 7 6 6 12' };
async function show(s, name, set = {}) {
  const mine = ++token; P.stop(); boxes = []; drawings.clear(); clearTimeout(turnTo.soon);
  const tl = buildTimeline(s, set.repeats ?? true); score = s; P.setScore(s, tl); P.bpm = set.bpm ?? P.base;
  P.steady = !!set.steady; P.metronome = !!set.click; P.countIn = !!set.count;
  P.mix = s.parts.map((p, i) => ({ vol: p.vol, mute: false, solo: false, show: true, inst: '', ...(set.mix?.length === s.parts.length ? set.mix[i] : {}) }));
  $('title').textContent = s.title || name.replace(/\.\w+$/, ''); document.title = `${$('title').textContent} · Score player`;
  $('steady').checked = P.steady; $('click').checked = P.metronome; $('count').checked = P.countIn; $('repeats').checked = set.repeats ?? true; $('zoom').value = set.zoom ?? $('zoom').value;
  $('stlabel').hidden = new Set(s.tempos.map(t => t.bpm.toFixed(1))).size < 2; $('replabel').hidden = !s.measures.some(m => m.repB || m.dacapo || m.dalsegno);
  $('loop').checked = !!set.loop; $('from').value = set.from ?? s.measures[0].num; $('to').value = set.to ?? s.measures[Math.min(3, s.measures.length - 1)].num;
  const half = s.beat >= 2, dot = [1.5, 3, .75].includes(s.beat), stem = s.beat >= 4 ? '' : NOTE[s.beat] ?? (s.beat < 1 ? NOTE[.5] : NOTE[1]);
  $('beat').innerHTML = `<ellipse cx="7" cy="28" rx="5.4" ry="3.8" transform="rotate(-20 7 28)" stroke-width="1.6"${half ? ' fill="none"' : ''}/><path d="${stem}" fill="none" stroke-width="1.6"/>${dot ? '<circle cx="18" cy="28" r="1.8" stroke="none"/>' : ''}`;
  setLoop(); partList(); showTempo(); icon(); byline();
  $('savexml').hidden = $('paper').hidden = !s.xml; $('roll').hidden = !!s.xml; $('zoom').parentNode.hidden = !s.xml; $('sheet').replaceChildren(); $('hl').style.display = $('line').style.display = 'none';
  P.q = clamp(set.q || 0, 0, tl.total); if (P.q >= tl.total - .01) P.q = 0;
  cuts = s.xml ? cutSections(s) : null; $('part').hidden = !cuts; current = playing = cuts ? cuts.of(tl.bars[P.barAt(P.q)].m) : 0;
  loadSounds(); if (s.xml) await engrave(); else draw(true);
}
async function read(buf, name) {
  if (typeof buf === 'string') return parseMusicXML(buf);
  const b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength)), sig = String.fromCharCode(...b), ext = name.split('.').pop().toLowerCase();
  if (/^(mscz|mscx|sib|musx|mus|dorico|gp\w?|ove|enc|cap\w?)$/.test(ext)) throw Error(`A .${ext} file can only be read by the program that made it. Open it there, export it as MusicXML, then open that file here.`);
  if (sig.startsWith('MThd') || sig.startsWith('RIFF')) { try { return readMIDI(buf); } catch (e) { throw e instanceof RangeError ? Error('This MIDI file is cut short or damaged.') : e; } }
  if (sig.startsWith('PK') || new TextDecoder(b[0] === 0xFF ? 'utf-16le' : b[0] === 0xFE ? 'utf-16be' : 'utf-8').decode(buf.slice(0, 200)).includes('<')) return readMusicXML(buf);
  throw Error('This is not a score the player can read. It opens MusicXML (.musicxml, .xml, .mxl), MIDI, PDF and picture files.');
}
const SCANNED = 'These notes were read from a picture, so check them against the page, and set the tempo yourself. To correct a note, save as MusicXML and edit it in MuseScore.';
let job = null, moves = []; // moves: { xml, from, to } for each movement of a score read from pages
function movements(at = 0) {
  $('mvlabel').hidden = moves.length < 2;
  $('movement').innerHTML = moves.map((m, i) => `<option value="${i}">${i + 1} of ${moves.length}${m.from ? `, ${m.from === m.to ? `page ${m.from}` : `pages ${m.from} to ${m.to}`}` : ''}</option>`).join(''); $('movement').value = at;
}
$('movement').onchange = async e => { const i = +e.target.value; try { await present(moves[i].xml, fileInfo, { zoom: +$('zoom').value }, i); say(SCANNED); } catch (err) { say(err.message); } };
// Shows a score file and remembers it for the next visit.
async function present(buf, name, set, at = 0) {
  const s = await read(buf, name); fileInfo = name; movements(at);
  store.set('file', { name, buf, at }); await show(s, name, set); save();
}

// ---------- reading pages ----------
const duration = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const listed = n => n.length > 12 ? `${n.length} pages` : n.length === 1 ? `Page ${n[0]}` : `Pages ${n.slice(0, -1).join(', ')} and ${n.at(-1)}`;
const upTo = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// A name for the contents of a file, so that its pages are found again.
const fingerprint = buf => { const b = new Uint8Array(buf); let x = 0x811c9dc5, y = b.length; for (let i = 0; i < b.length; i++) { x = Math.imul(x ^ b[i], 0x01000193); y = Math.imul(y ^ b[i], 0x5bd1e995) ^ (y >>> 15); } return (x >>> 0).toString(36) + (y >>> 0).toString(36) + b.length.toString(36); };
// Seconds a page takes, as measured here before, or a first guess.
const pace = async reader => (await store.get('pace'))?.[reader.server ? 'server' : 'browser'] ?? (reader.server ? 20 : 100) / reader.readers;

async function askPages(total, have, reader) {
  const each = await pace(reader), box = $('ask'), from = $('pfrom'), to = $('pto'); from.max = to.max = to.value = total; from.value = 1;
  $('askhead').textContent = `This file has ${total} pages`;
  const count = () => {
    const ok = from.checkValidity() && to.checkValidity() && +from.value <= +to.value, left = ok ? upTo(+from.value, +to.value).filter(n => !have.has(n)).length : 0, done = ok ? +to.value - from.value + 1 - left : 0; $('askread').disabled = !ok;
    $('asktime').textContent = !ok ? `Pages run from 1 to ${total}.` : (done ? `${left ? `${done} of these ${done === 1 ? 'is' : 'are'}` : done === 1 ? 'This page is' : 'These pages are'} already read. ` : '') + (left ? `Reading ${left === 1 ? 'one page' : `${left} pages`} takes about ${duration(left * each)}${reader.server ? '' : ' in this browser'}. You can listen to the first pages while the rest are read, or stop and carry on another day.` : 'Nothing needs to be read again.');
  };
  from.oninput = to.oninput = count; count(); box.returnValue = ''; box.showModal();
  await new Promise(ok => box.addEventListener('close', ok, { once: true }));
  return box.returnValue === 'read' ? upTo(+from.value, +to.value) : null;
}

async function openPages(buf, name, mine) {
  const signal = mine.signal, key = fingerprint(buf), pdf = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength))) === '%PDF-';
  const reader = await findReader(signal), docs = (await store.get('docs') ?? []).filter(d => d.key !== key), doc = { key, have: [], ...(await store.get('docs') ?? []).find(d => d.key === key) }, have = new Set(doc.have);
  if (job !== mine) return;
  doc.total ??= pdf ? await countPages(buf) : 1; let want = doc.total && upTo(1, doc.total);
  if (doc.total > 10) { say(); want = await askPages(doc.total, have, reader); if (!want || job !== mine) return; }
  for (const old of docs.splice(2)) store.drop(`page:${old.key}:`); docs.unshift(doc); store.set('docs', docs);

  const kept = new Map(), page = async n => kept.get(n) ?? await store.get(`page:${key}:${n}`) ?? [];
  let peeked = false, state = {};
  const start = () => { const out = []; for (const n of want ?? [...have].sort((a, b) => a - b)) { if (!have.has(n)) break; out.push(n); } return out; }; // what is read without a gap
  const show = async (list, set) => {
    const pages = []; for (const n of list) pages.push({ n, files: await page(n) });
    const found = await joinPages(pages.filter(p => p.files.length)); if (signal.aborted && job !== mine) return;
    if (!found.length) throw Error('No music could be read from this file. It works best with printed notation, sharp and straight, at 300 dpi or more.');
    const before = moves, at = peeked ? Math.min(+$('movement').value || 0, found.length - 1) : 0; moves = found; store.set('moves', found);
    try { await present(found[at].xml, name, set, at); } catch (e) { moves = before; throw e; }
  };
  const offer = (label, act) => { $('peek').textContent = label; $('peek').hidden = false; $('peek').onclick = act; };
  const tell = t => {
    if (t) state = t; if (job !== mine || signal.aborted) return;
    if (state.text) return say(state.text, null);
    const { done, total, part = 0 } = state, spent = (Date.now() - began) / 1000, each = done > 1 ? spent / (done + part) : guess, left = Math.max(0, total - done - part) * each;
    say(total < 2 ? 'Reading the page. This can take a few minutes.' : `Reading pages${reader.readers > 1 && total > 1 ? `, ${Math.min(reader.readers, total)} at a time` : ''}: ${done} of ${total} done, about ${duration(left)} left.${left > 600 ? ' Keep this page open. If you stop, the pages read so far are kept.' : ''}`, (done + part) / total);
    const ready = start().length; if (ready && ready < (want?.length ?? 1e9)) offer(`Open the first ${ready === 1 ? 'page' : `${ready} pages`}`, async () => { const again = peeked; $('peek').hidden = true; try { await show(start(), again ? { ...settings(), loop: false } : { zoom: +$('zoom').value }); peeked = true; } catch (e) { console.warn(e); } tell(); });
  };
  const todo = want ? want.filter(n => !have.has(n)) : null, began = Date.now(), guess = await pace(reader); let fresh = 0;
  if (!todo || todo.length) try {
    await readPages(buf, todo, { reader, signal, tell, got: async (n, files) => {
      kept.set(n, files); have.add(n); fresh++; doc.have = [...have]; await store.set(`page:${key}:${n}`, files); store.set('docs', docs);
    } });
    if (fresh > 3) store.set('pace', { ...await store.get('pace'), [reader.server ? 'server' : 'browser']: (Date.now() - began) / 1000 / fresh });
  } catch (e) {
    if (!signal.aborted || job !== mine) throw e;
    const ready = start(); if (fresh && (want?.length ?? 0) > 1) { say(`Stopped. ${have.size === 1 ? 'The page' : `The ${have.size} pages`} read so far ${have.size === 1 ? 'is' : 'are'} kept: open the same file again to carry on.`); if (ready.length) offer(`Open the first ${ready.length === 1 ? 'page' : `${ready.length} pages`}`, () => { say(); show(ready, { zoom: +$('zoom').value }).then(() => say(SCANNED), err => say(err.message)); }); }
    return;
  }
  const all = want ?? [...have].sort((a, b) => a - b), finish = async () => {
    say('Joining the pages', null); await paint(); await show(all, peeked ? { ...settings(), loop: false } : { zoom: +$('zoom').value });
    const empty = []; if (all.length > 1) for (const n of all) if (!(await page(n)).length) empty.push(n);
    say(SCANNED + (score.parts.some(hasKey) ? ' Check the keys of horns, trumpets and clarinets under Instruments.' : '') + (empty.length ? ` ${listed(empty)} held no music that could be read.` : ''));
  };
  if (peeked && P.playing) { say('All the pages are read.'); offer('Open the whole score', () => finish().catch(e => say(e.message))); } else await finish();
}
async function open(file) {
  if (!file) return;
  job?.abort(); const mine = job = new AbortController(); P.open();
  say(`Opening ${file.name}`); await paint();
  try {
    const buf = await file.arrayBuffer(), name = file.name, sig = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(8, buf.byteLength)));
    if (isPicture(sig, name)) return await openPages(buf, name, mine);
    if (job !== mine) return;
    const before = moves; moves = [];
    try { say(); await present(buf, name, { zoom: +$('zoom').value }); } catch (e) { moves = before; throw e; }
  } catch (e) { if (job === mine && !mine.signal.aborted) { console.warn(e); say(e instanceof TypeError ? 'This file could not be opened. If it opens in MuseScore, export it from there as MusicXML and try that.' : e.message); } }
}
$('cancel').onclick = () => { say(); job?.abort(); };
$('close').onclick = () => say();

function download(blob, ext) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ($('title').textContent.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'score') + ext;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('savemidi').onclick = () => score && download(writeMIDI(score, P.tl, P), '.mid');
// The score with the keys chosen under Instruments.
function xmlWithKeys() {
  let i = -1; if (!P.mix.some((_, k) => P.shift(k))) return score.xml;
  return score.xml.replace(/<part\s+id=[^]*?<\/part>/g, part => {
    if (!P.shift(++i)) return part; const v = P.mix[i].key, o = Math.trunc(v / 12), c = v - 12 * o;
    return part.replace(/<transpose>[^]*?<\/transpose>/g, '').replace('</attributes>', `<transpose><diatonic>${Math.round(c * 7 / 12)}</diatonic><chromatic>${c}</chromatic>${o ? `<octave-change>${o}</octave-change>` : ''}</transpose></attributes>`);
  });
}
$('savexml').onclick = () => score?.xml && download(new Blob([xmlWithKeys()], { type: 'application/vnd.recordare.musicxml+xml' }), '.musicxml');
$('file').onchange = e => { open(e.target.files[0]); e.target.value = ''; };
let over = 0;
addEventListener('dragenter', e => { e.preventDefault(); over++; $('drop').hidden = false; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { e.preventDefault(); over = 0; $('drop').hidden = true; open(e.dataTransfer.files[0]); });
addEventListener('pagehide', () => P.pause());

(async () => {
  const [file, set, kept] = await Promise.all([store.get('file'), store.get('settings'), store.get('moves')]);
  if (file) try { moves = typeof file.buf === 'string' && kept?.[file.at]?.xml === file.buf ? kept : []; fileInfo = file.name; movements(file.at); return await show(await read(file.buf, file.name), file.name, set); } catch (e) { console.error(e); moves = []; movements(); }
  await show(parseMusicXML(sampleScore()), 'Canon', file ? {} : set);
})();
window.scorePlayer = P;
}
