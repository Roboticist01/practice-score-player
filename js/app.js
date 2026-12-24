{
const $ = id => document.getElementById(id);
const P = new Player(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let score = null, osmd = null, boxes = [], zoomed = 0, token = 0, lastSystem = -1, fileInfo = null;
const mmss = s => { s = Math.round(s); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };
const say = (t = '', busy) => { $('msg').textContent = t; $('note').hidden = !t; $('cancel').hidden = $('prog').hidden = busy === undefined; $('close').hidden = busy !== undefined; if (busy !== undefined) $('prog').value = busy; };
const paint = () => new Promise(r => setTimeout(r, 40));

// The last score and its settings are kept in this browser, so a reload carries on.
const store = {
  db: new Promise(ok => { try { const r = indexedDB.open('score-player', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } }),
  async get(k) { const d = await this.db; return d && new Promise(ok => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(); }); },
  async set(k, v) { const d = await this.db; try { d?.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch { } }
};
let saveTimer;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => score && store.set('settings', {
  bpm: P.bpm, steady: P.steady, repeats: $('repeats').checked, click: P.metronome, count: P.countIn, zoom: +$('zoom').value,
  loop: $('loop').checked, from: $('from').value, to: $('to').value, mix: P.mix, q: P.position() }), 400); };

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
function partList() {
  const opts = '<option value="">As written</option>' + INSTRUMENTS.map(n => `<option value="${n}">${niceName(n)}</option>`).join('') + '<option value="drums">Drum kit</option>';
  $('parts').innerHTML = score.parts.map((p, i) => `<div class="part" data-i="${i}"><b></b><div class="btns"><button class="mute" aria-pressed="false">Mute</button><button class="solo" aria-pressed="false">Solo</button>${score.xml && score.parts.length > 1 ? '<button class="show" aria-pressed="true">Show</button>' : ''}</div><select id="inst${i}" aria-label="Sound">${opts}</select><input id="vol${i}" type="range" min="0" max="100" aria-label="Volume"></div>`).join('');
  [...$('parts').children].forEach((el, i) => {
    const p = score.parts[i], m = P.mix[i];
    el.querySelector('b').textContent = p.name;
    el.querySelector('option').textContent = `${p.drums ? 'Drum kit' : niceName(instrumentFor(p.prog))} (as written)`;
    el.querySelector('select').value = m.inst; el.querySelector('input').value = m.vol * 100;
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
$('parts').onchange = e => { if (e.target.tagName === 'SELECT') { P.mix[e.target.closest('.part').dataset.i].inst = e.target.value; save(); loadSounds(); } };

function loadSounds() {
  const need = new Map(), ctx = P.open();
  score.parts.forEach((p, i) => { for (const n of p.notes) {
    if (P.mix[i].inst === 'drums' || (!P.mix[i].inst && (n.drum || p.drums))) continue;
    const k = P.instrument(i, n); if (!need.has(k)) need.set(k, new Set()); need.get(k).add(n.midi);
  } });
  const missing = [], job = P.pending = Promise.all([...need].map(async ([k, midis]) => { if (!await loadInstrument(ctx, k, midis)) missing.push(niceName(k)); }))
    .then(() => { if (P.pending === job) { P.pending = null; if (missing.length) say(`Could not load the sound of: ${missing.join(', ')}. A plain tone is used instead.`); } });
  return job;
}

// ---------- notation ----------
async function engrave() {
  if (!score?.xml) return;
  const mine = token; $('by').textContent = 'Drawing the score'; await paint(); if (mine !== token) return;
  try {
    if (!osmd) {
      $('sheet').replaceChildren();
      osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay($('sheet'), { backend: 'svg', autoResize: false, drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false, drawPartNames: true, autoBeam: !/<beam[ >]/.test(score.xml), followCursor: false });
      osmd.EngravingRules.AutoGenerateMultipleRestMeasuresFromRestMeasures = false;
      osmd.EngravingRules.RenderMultipleRestMeasures = false;
      for (const k of ['RenderTitle', 'RenderSubtitle', 'RenderComposer', 'RenderLyricist']) osmd.EngravingRules[k] = false;
      await osmd.load(score.xml); if (mine !== token) return;
    }
    osmd.Sheet.Instruments.forEach((x, i) => { if (P.mix[i]) x.Visible = P.mix[i].show; });
    zoomed = $('sheet').clientWidth; osmd.zoom = $('zoom').value / 100 * (zoomed < 600 ? .75 : 1); osmd.render(); measure();
  } catch (err) { console.error(err); boxes = []; $('sheet').textContent = 'The notation of this file could not be drawn, but it can still be played.'; }
  byline(); lastSystem = -1; draw(true);
}
// Where every bar, and every beat inside it, sits on the page.
function measure() {
  const u = 10 * osmd.zoom, off = { x: $('sheet').offsetLeft, y: $('sheet').offsetTop }, sys = new Map();
  boxes = osmd.GraphicSheet.MeasureList.map(list => {
    const gs = list.filter(g => g?.ParentStaffLine && g.ParentMusicSystem); if (!gs.length) return null;
    const s = gs[0].ParentMusicSystem, lines = gs.map(g => g.ParentStaffLine.PositionAndShape.AbsolutePosition.y);
    if (!sys.has(s)) sys.set(s, sys.size);
    const x = gs[0].PositionAndShape.AbsolutePosition.x, pts = new Map();
    for (const g of gs) for (const e of g.staffEntries) { const t = Math.round(e.relInMeasureTimestamp.RealValue * 4000) / 1000, px = e.PositionAndShape.AbsolutePosition.x; if (!pts.has(t) || px < pts.get(t)) pts.set(t, px); }
    return { x: x * u + off.x, w: gs[0].PositionAndShape.Size.width * u, y: (Math.min(...lines) - 1.5) * u + off.y, h: (Math.max(...lines) - Math.min(...lines) + 7) * u, sys: sys.get(s),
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
function draw(force) {
  if (!score || !P.tl) return;
  const q = P.position(); if (!force && q === drawn) return; drawn = q;
  const i = P.barAt(q), bar = P.tl.bars[i], total = P.tl.total;
  $('bar').textContent = `Bar ${score.measures[bar.m].num}`;
  $('clock').textContent = `${mmss(P.secondsAt(q))} of ${mmss(P.secondsAt(total))}`;
  if (document.activeElement !== $('seek') || P.playing) $('seek').value = q / total * 1000;
  if (!score.xml) return roll(q);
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
let sizing; const ro = new ResizeObserver(() => { clearTimeout(sizing); sizing = setTimeout(() => { if (score?.xml ? osmd && Math.abs($('sheet').clientWidth - zoomed) > 8 : score) score.xml ? engrave() : draw(true); }, 250); }); ro.observe($('view'));

// ---------- opening a score ----------
const byline = () => { const n = score.parts.length; $('by').textContent = [score.composer, `${n} ${n === 1 ? 'instrument' : 'instruments'}`, `${score.measures.length} bars`].filter(Boolean).join(', '); };
const NOTE = { 1: 'M12 27V3', 2: 'M12 27V3', 1.5: 'M12 27V3', .5: 'M12 27V3c1 5 7 6 6 12', .25: 'M12 27V3c1 5 7 6 6 12M12 9c1 5 7 6 6 12' };
async function show(s, name, set = {}) {
  const mine = ++token; P.stop(); osmd = null; boxes = [];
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
  loadSounds(); if (s.xml) await engrave(); else draw(true);
}
async function read(buf, name) {
  const b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength)), sig = String.fromCharCode(...b), ext = name.split('.').pop().toLowerCase();
  if (/^(mscz|mscx|sib|musx|mus|dorico|gp\w?|ove|enc|cap\w?)$/.test(ext)) throw Error(`A .${ext} file can only be read by the program that made it. Open it there, export it as MusicXML, then open that file here.`);
  if (sig.startsWith('MThd') || sig.startsWith('RIFF')) { try { return readMIDI(buf); } catch (e) { throw e instanceof RangeError ? Error('This MIDI file is cut short or damaged.') : e; } }
  if (sig.startsWith('PK') || new TextDecoder(b[0] === 0xFF ? 'utf-16le' : b[0] === 0xFE ? 'utf-16be' : 'utf-8').decode(buf.slice(0, 200)).includes('<')) return readMusicXML(buf);
  throw Error('This is not a score the player can read. It opens MusicXML (.musicxml, .xml, .mxl), MIDI, PDF and picture files.');
}
const UNNAMED = ' Titles and instrument names are not read in the browser, so every part starts as a piano: choose its sound under Instruments.';
const SCANNED = 'These notes were read from a picture, so check them against the page. The metronome number is not read: set the tempo yourself. To correct a note, save as MusicXML and edit it in MuseScore.';
let job = null, moves = [];
function movements(at = 0) {
  $('mvlabel').hidden = moves.length < 2;
  $('movement').innerHTML = moves.map((_, i) => `<option value="${i}">${i + 1} of ${moves.length}</option>`).join(''); $('movement').value = at;
}
$('movement').onchange = async e => { const i = +e.target.value; try { await present(moves[i], fileInfo, { zoom: +$('zoom').value }, i); say(SCANNED); } catch (err) { say(err.message); } };
// Shows a score file and remembers it for the next visit.
async function present(buf, name, set, at = 0) {
  const s = await read(buf, name); fileInfo = name; movements(at);
  store.set('file', { name, buf, moves, at }); await show(s, name, set); save();
}
async function open(file) {
  if (!file) return;
  job?.abort(); const mine = job = new AbortController(); P.open();
  say(`Reading ${file.name}`); await paint();
  try {
    let buf = await file.arrayBuffer(), name = file.name, found = [], named = true;
    const sig = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(8, buf.byteLength)));
    const picture = isPicture(sig, name);
    if (picture) { say(`Opening ${name}`, 0); const got = await convertPicture(buf, (t, p) => { if (job === mine) say(t, p); }, mine.signal); found = got.files; named = got.names; buf = found[0]; name = name.replace(/\.\w+$/, '.mxl'); }
    if (job !== mine) return;
    const before = moves; moves = found;
    try { say(); await present(buf, name, { zoom: +$('zoom').value }); if (picture && job === mine) say(SCANNED + (named ? '' : UNNAMED)); } catch (e) { moves = before; throw e; }
  } catch (e) { if (job === mine && !mine.signal.aborted) { console.warn(e); say(e instanceof TypeError ? 'The converter could not be reached. Check that it is still running.' : e.message); } }
}
$('cancel').onclick = () => { job?.abort(); say(); };
$('close').onclick = () => say();

function download(blob, ext) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ($('title').textContent.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'score') + ext;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('savemidi').onclick = () => score && download(writeMIDI(score, P.tl, P), '.mid');
$('savexml').onclick = () => score?.xml && download(new Blob([score.xml], { type: 'application/vnd.recordare.musicxml+xml' }), '.musicxml');
$('file').onchange = e => { open(e.target.files[0]); e.target.value = ''; };
let over = 0;
addEventListener('dragenter', e => { e.preventDefault(); over++; $('drop').hidden = false; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { e.preventDefault(); over = 0; $('drop').hidden = true; open(e.dataTransfer.files[0]); });
addEventListener('pagehide', () => P.pause());

(async () => {
  const [file, set] = await Promise.all([store.get('file'), store.get('settings')]);
  if (file) try { moves = file.moves ?? []; fileInfo = file.name; movements(file.at); return await show(await read(file.buf, file.name), file.name, set); } catch (e) { console.error(e); moves = []; movements(); }
  await show(parseMusicXML(sampleScore()), 'Canon', file ? {} : set);
})();
window.scorePlayer = P;
}
