// Reads MusicXML (.musicxml, .xml, .mxl) into the score model that timeline.js plays.
// Score model: { title, composer, xml, parts:[{name, prog, drums, vol, pan, notes}], measures, tempos, beat }
// Times are in quarter notes. A note's `on` counts from the start of its measure `m`.
{
const kids = (el, name) => [...el.children].filter(c => c.tagName === name);
const kid = (el, name) => kids(el, name)[0];
const txt = (el, name) => kid(el, name)?.textContent.trim() ?? '';
const num = (el, name, d) => { const v = parseFloat(txt(el, name)); return Number.isFinite(v) ? v : d; };
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const UNIT = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: .5, '16th': .25, '32nd': .125 };
const DYN = { pppp: 16, ppp: 24, pp: 36, p: 50, mp: 64, mf: 78, f: 94, ff: 110, fff: 120, ffff: 127, sf: 104, sfz: 106, sffz: 116, fz: 104, fp: 94, rf: 98, rfz: 100 };
const TEMPO_WORDS = [[/larghissimo|grave/i, 40], [/larghetto/i, 62], [/largo/i, 50], [/lento/i, 52], [/adagietto/i, 72], [/adagio/i, 60], [/andantino/i, 84], [/andante/i, 76], [/allegretto/i, 108], [/allegro (ma )?non|moderato/i, 112], [/allegro|vivo/i, 132], [/vivace/i, 150], [/prestissimo/i, 190], [/presto/i, 172], [/menuett?o|minuet/i, 116]];

// General MIDI program (0-based) guessed from a part's name, for files that leave it out.
const NAMES = [[/pizz/, 45], [/viola da gamba|violoncell|cello|gamba|\bvc/, 42], [/contrabass(?!oon)|double ?bass|kontrabass|string bass|contrabbass|\bcb\b/, 43], [/viola|bratsche|\bvla/, 41], [/violin|violon|geige|fiddle|\bvln|\bvl\b/, 40], [/piccolo|ottavino/, 72], [/recorder|blockfl/, 74], [/flute|flöte|flauto|flauti|flûte|\bfl\b/, 73], [/english horn|cor anglais|corno inglese|englischhorn/, 69], [/oboe|hautbois|\bob\b/, 68], [/contrabassoon|bassoon|fagott|basson\b|\bfg\b|\bbsn/, 70], [/clarinet|klarinette|clarinette|\bcl\b/, 71], [/soprano sax/, 64], [/tenor sax/, 66], [/bari\w* sax/, 67], [/sax/, 65], [/french horn|\bhorn|\bcorn[oi]\b|\bcor\b|\bhn/, 60], [/trumpet|trompet|tromba|cornet|flugel|\btpt/, 56], [/trombon|posaune|\btbn/, 57], [/tuba|euphonium/, 58], [/timpani|pauken|timbales/, 47], [/glockenspiel/, 9], [/xylophon/, 13], [/marimba/, 12], [/vibraphon/, 11], [/tubular|chime/, 14], [/celesta/, 8], [/harpsichord|cembalo|clavecin|continuo/, 6], [/organ|orgel/, 19], [/accordion/, 21], [/harp\b|harfe|arpa|harpe/, 46], [/bass guitar|electric bass/, 33], [/guitar|gitarre|guitare|lute/, 24], [/banjo/, 105], [/soprano|alto|tenor|baritone|bass\b|voice|vocal|choir|chorus|chant|gesang|singstimme|canto/, 52], [/strings/, 48], [/brass/, 61]];
const DRUM_NAMES = /drum|percussion|cymbal|snare|triangle|tambour|schlagzeug|batterie/i;
window.programFromName = name => NAMES.find(([re]) => re.test(name.toLowerCase()))?.[1];

async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = {};
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('This .mxl file is damaged: its contents list is missing.');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u8.slice(start, start + size);
    out[name] = async () => method ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : raw.buffer;
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

function decode(buf) {
  const b = new Uint8Array(buf);
  const enc = b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le'
    : /encoding=["']([\w-]+)/.exec(new TextDecoder('latin1').decode(b.subarray(0, 120)))?.[1] ?? 'utf-8';
  try { return new TextDecoder(/^utf-?16$/i.test(enc) ? 'utf-8' : enc).decode(buf); } catch { return new TextDecoder().decode(buf); }
}

window.readMusicXML = async buf => {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] === 0x50 && head[1] === 0x4B) {
    const zip = await unzip(buf);
    let root = Object.keys(zip).find(n => /\.(musicxml|xml)$/i.test(n) && !/^META-INF/i.test(n));
    if (zip['META-INF/container.xml']) {
      const c = new DOMParser().parseFromString(decode(await zip['META-INF/container.xml']()), 'text/xml');
      const named = c.querySelector('rootfile')?.getAttribute('full-path');
      if (zip[named]) root = named;
    }
    if (!root) throw Error('There is no MusicXML score inside this file.');
    buf = await zip[root]();
  }
  return parseMusicXML(decode(buf));
};

window.parseMusicXML = xml => {
  const doc = new DOMParser().parseFromString(xml, 'text/xml'), root = doc.documentElement;
  if (doc.querySelector('parsererror')) throw Error('This file is not valid XML, so the score cannot be read.');
  if (root.tagName === 'score-timewise') throw Error('This score is in the rare “timewise” form of MusicXML. Export it again as standard MusicXML.');
  if (root.tagName !== 'score-partwise') throw Error('This XML file is not a MusicXML score.');

  const work = kid(root, 'work'), ident = kid(root, 'identification');
  const score = {
    xml, title: (work && txt(work, 'work-title')) || txt(root, 'movement-title'),
    composer: ident ? kids(ident, 'creator').find(c => c.getAttribute('type') === 'composer')?.textContent.trim() ?? '' : '',
    parts: [], measures: [], tempos: [], beat: null,
    scanned: ident ? [...ident.querySelectorAll('software')].some(x => /audiveris/i.test(x.textContent)) : false
  };
  const words = [];
  const defs = Object.fromEntries(kids(kid(root, 'part-list'), 'score-part').map(p => [p.id, p]));

  // Parts called only "1" or "3 4" take the name of their section, such as Horns in F.
  const section = {}, groups = {};
  for (const x of kid(root, 'part-list').children) {
    const n = x.getAttribute('number') || '1';
    if (x.tagName === 'part-group') groups[n] = x.getAttribute('type') === 'start' ? txt(x, 'group-name') : '';
    else section[x.id] = Object.values(groups).filter(Boolean).at(-1) ?? '';
  }

  // First pass: each measure is as long as its longest part.
  const partEls = kids(root, 'part'), allMeasures = partEls.map(p => kids(p, 'measure'));
  const read = [];
  // Audiveris calls every part Voice when it finds no names.
  const unnamed = score.scanned && Object.values(defs).every(d => txt(d, 'part-name') === 'Voice');

  partEls.forEach((el, pi) => {
    const def = defs[el.id], own = ((def && !unnamed && txt(def, 'part-name')) || `Part ${pi + 1}`).replace(/\s+/g, ' '), name = /[a-z]{2}/i.test(own) || !section[el.id] ? own : `${section[el.id]} ${own}`, inst = {};
    for (const m of def ? kids(def, 'midi-instrument') : []) inst[m.id] = {
      prog: num(m, 'midi-program', NaN) - 1, drum: num(m, 'midi-unpitched', NaN) - 1,
      ch: num(m, 'midi-channel', 0), vol: num(m, 'volume', 80), pan: num(m, 'pan', 0)
    };
    const first = Object.values(inst)[0] ?? {}, guess = programFromName(name);
    let prog = first.prog;
    // Audiveris gives every named part a voice sound, so only the name can be trusted there.
    if (!(prog >= 0) || score.scanned || (prog === 0 && guess !== undefined)) prog = guess ?? 0;
    const part = { name, prog, drums: first.ch === 10, vol: (first.vol ?? 80) / 100, pan: Math.max(-1, Math.min(1, (first.pan ?? 0) / 90)), notes: [] };
    let div = 1, trans = 0, fifths = 0, beats = 4, beatType = 4, pizz = false, unpitched = 0;
    const dyn = [], wedges = [], pedals = [], open = {}; let wedge, pedal;

    allMeasures[pi].forEach((mEl, mi) => {
      const M = score.measures[mi] ??= { num: mEl.getAttribute('number') || String(mi + 1), len: 0, beats, beatType, implicit: mEl.getAttribute('implicit') === 'yes' };
      let cur = 0, last = 0, end = 0, grace = [];
      const tempo = (bpm, at) => { if (bpm > 0 && !score.tempos.some(t => t.m === mi && Math.abs(t.at - at) < .01)) score.tempos.push({ m: mi, at, bpm }); };
      const sound = (s, at) => {
        if (s.hasAttribute('tempo')) tempo(parseFloat(s.getAttribute('tempo')), at);
        if (s.hasAttribute('dynamics')) dyn.push({ m: mi, at, v: Math.min(127, parseFloat(s.getAttribute('dynamics')) * .9) });
        for (const k of ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine']) if (s.hasAttribute(k)) M[k] = true;
      };
      for (const n of mEl.children) switch (n.tagName) {
        case 'print': { const n0 = +n.getAttribute('page-number'); if (!pi && n0 && n.getAttribute('new-page') === 'yes') { M.newPage = score.paged = true; M.page = n0; } break; }
        case 'attributes': {
          div = num(n, 'divisions', div);
          const k = kid(n, 'key'), t = kid(n, 'time'), tr = kid(n, 'transpose');
          if (k) fifths = num(k, 'fifths', 0);
          if (t && kid(t, 'beats')) { beats = txt(t, 'beats').split('+').reduce((a, b) => a + (+b || 0), 0) || 4; beatType = num(t, 'beat-type', 4); }
          if (tr) { trans = num(tr, 'chromatic', 0) + 12 * num(tr, 'octave-change', 0); part.trans ??= trans; }
          M.beats = beats; M.beatType = beatType;
          break;
        }
        case 'backup': cur -= num(n, 'duration', 0) / div; break;
        case 'forward': cur += num(n, 'duration', 0) / div; end = Math.max(end, cur); break;
        case 'sound': sound(n, cur); break;
        case 'direction': {
          const s = kid(n, 'sound'), at = cur;
          if (s) sound(s, at);
          for (const dt of kids(n, 'direction-type')) for (const d of dt.children) {
            const type = d.getAttribute('type'), text = d.textContent.trim();
            if (d.tagName === 'metronome') {
              const u = UNIT[txt(d, 'beat-unit')], v = parseFloat(/[\d.]+/.exec(txt(d, 'per-minute'))?.[0]);
              const q = u * (kid(d, 'beat-unit-dot') ? 1.5 : 1);
              if (q && v) { score.beat ??= q; tempo(v * q, at); }
            } else if (d.tagName === 'dynamics') { const v = DYN[d.children[0]?.tagName]; if (v) dyn.push({ m: mi, at, v }); }
            else if (d.tagName === 'wedge') { if (type === 'stop') { if (wedge) { wedges.push({ ...wedge, m2: mi, at2: at }); wedge = null; } } else if (type !== 'continue') wedge = { m: mi, at, up: type === 'crescendo' }; }
            else if (d.tagName === 'pedal') { if (/stop|change/.test(type) && pedal) { pedals.push({ ...pedal, m2: mi, at2: at }); pedal = null; } if (/start|change|resume/.test(type)) pedal = { m: mi, at }; }
            else if (d.tagName === 'segno') M.segno = true;
            else if (d.tagName === 'coda' && !M.tocoda) M.codaSign = true;
            else if (d.tagName === 'words') {
              if (/pizz/i.test(text)) pizz = true; else if (/\barco\b/i.test(text)) pizz = false;
              if (/d\.\s*c\.|da capo/i.test(text)) M.dacapo = true;
              else if (/d\.\s*s\.|dal segno/i.test(text)) M.dalsegno = true;
              else if (/^to coda/i.test(text)) M.tocoda = true;
              else if (/^fine\.?$/i.test(text)) M.fine = true;
              else if (pi === 0) words.push({ m: mi, at, text });
            }
          }
          break;
        }
        case 'barline': {
          const r = kid(n, 'repeat'), en = kid(n, 'ending');
          if (r?.getAttribute('direction') === 'forward') M.repF = true;
          if (r?.getAttribute('direction') === 'backward') { M.repB = true; M.times = Math.max(M.times || 0, +r.getAttribute('times') || 0); }
          if (en) {
            const nums = (en.getAttribute('number') || '').match(/\d+/g)?.map(Number) ?? [];
            if (en.getAttribute('type') === 'start') { if (nums.length) M.endStart = nums; } else M.endStop = true;
          }
          if (kid(n, 'segno')) M.segno = true;
          break;
        }
        case 'note': {
          const isGrace = kid(n, 'grace'), chord = kid(n, 'chord'), dur = isGrace ? 0 : num(n, 'duration', 0) / div;
          const at = chord ? last : cur;
          if (!chord) { last = cur; if (!isGrace) { cur += dur; end = Math.max(end, cur); } }
          if (kid(n, 'rest') || kid(n, 'cue')) break;
          const p = kid(n, 'pitch'), un = kid(n, 'unpitched'), ins = inst[kid(n, 'instrument')?.id];
          if (!p && !un) break;
          if (un) unpitched++;
          const alter = p ? num(p, 'alter', 0) : 0, step = p && txt(p, 'step'), oct = p && num(p, 'octave', 4);
          const midi = p ? STEP[step] + alter + 12 * (oct + 1) + trans : (ins?.drum >= 0 ? ins.drum : 38);
          const notations = kids(n, 'notations'), art = notations.flatMap(x => kids(x, 'articulations')).flatMap(x => [...x.children].map(c => c.tagName));
          const orn = notations.flatMap(x => kids(x, 'ornaments')).flatMap(x => [...x.children]);
          const ties = kids(n, 'tie').map(t => t.getAttribute('type'));
          const note = { m: mi, on: at, dur, midi, prog: pizz && prog >= 40 && prog <= 51 ? 45 : ins && ins.prog >= 0 && ins !== first ? ins.prog : undefined, drum: !!un, vel: 78 };
          if (art.some(a => /^stacc|spicc/.test(a))) note.gate = art.includes('staccatissimo') || art.includes('spiccato') ? .35 : .5;
          else if (art.includes('detached-legato')) note.gate = .75;
          if (art.includes('strong-accent')) note.boost = 24; else if (art.includes('accent')) note.boost = 16;

          if (isGrace) { if (chord && grace.length) grace.at(-1).push(note); else grace.push([note]); part.notes.push(note); break; }
          if (grace.length) {
            const each = Math.min(.125, dur / 2 / grace.length || .125);
            grace.forEach((g, i) => g.forEach(x => { x.on = at - (grace.length - i) * each; x.dur = each; }));
            grace = [];
          }
          const held = open[midi];
          if (ties.includes('stop') && held) { held.dur += dur; if (!ties.includes('start')) delete open[midi]; break; }
          const trem = orn.find(o => o.tagName === 'tremolo' && (o.getAttribute('type') || 'single') === 'single');
          const trill = orn.some(o => o.tagName === 'trill-mark');
          if ((trem || trill) && dur > .125) {
            const marks = trem ? parseInt(trem.textContent) || 3 : 3, flags = { eighth: 1, '16th': 2, '32nd': 3 }[txt(n, 'type')] || 0;
            const len = trill ? .125 : Math.max(.0625, 1 / 2 ** Math.min(4, marks + flags)), count = Math.max(1, Math.round(dur / len));
            let upper = midi;
            if (trill) {
              const si = 'CDEFGAB'.indexOf(step), us = 'CDEFGAB'[(si + 1) % 7];
              const sharp = 'FCGDAEB'.indexOf(us) < fifths ? 1 : 'BEADGCF'.indexOf(us) < -fifths ? -1 : 0;
              upper = STEP[us] + sharp + 12 * (oct + 1 + (si === 6)) + trans;
            }
            for (let i = 0; i < count; i++) part.notes.push({ ...note, on: at + i * dur / count, dur: dur / count, midi: i % 2 ? upper : midi });
            break;
          }
          part.notes.push(note);
          if (ties.includes('start')) open[midi] = note;
        }
      }
      for (const [i, g] of grace.entries()) g.forEach(x => { x.on = end + (i - grace.length) * .125; x.dur = .125; });
      M.len = Math.max(M.len, end);
    });
    if (unpitched) part.drums = unpitched > part.notes.length / 2 || part.drums;
    else if (part.drums && !DRUM_NAMES.test(name) && guess !== undefined) part.drums = false;
    score.parts.push(part);
    read.push({ dyn, wedges, pedals });
  });

  // Absolute written positions, then dynamics, hairpins and pedal.
  let q = 0;
  for (const m of score.measures) { m.len ||= m.beats * 4 / m.beatType; m.q = q; q += m.len; }
  const abs = (m, at) => score.measures[m].q + at;
  score.parts.forEach((part, i) => {
    const { dyn, wedges, pedals } = read[i], pts = dyn.map(d => ({ q: abs(d.m, d.at), v: d.v })).sort((a, b) => a.q - b.q);
    const level = x => { let v = 72; for (const p of pts) { if (p.q > x + .001) break; v = p.v; } return v; };
    const ws = wedges.map(w => {
      const a = abs(w.m, w.at), b = abs(w.m2, w.at2), from = level(a), next = pts.find(p => p.q >= b - .01 && p.q <= b + 1);
      const to = next && (next.v > from) === w.up ? next.v : Math.max(20, Math.min(124, from + (w.up ? 18 : -18)));
      if (!next && b > a) pts.push({ q: b, v: to }), pts.sort((x, y) => x.q - y.q);
      return { a, b, from, to };
    });
    const ps = pedals.map(p => [abs(p.m, p.at), abs(p.m2, p.at2)]);
    for (const n of part.notes) {
      const x = abs(n.m, n.on), w = ws.find(w => x >= w.a && x < w.b);
      n.vel = Math.min(127, (w ? w.from + (w.to - w.from) * (x - w.a) / (w.b - w.a) : level(x)) + (n.boost || 0));
      const p = ps.find(p => x >= p[0] - .01 && x + n.dur < p[1] && x < p[1]);
      if (p) { n.dur = p[1] - x; n.gate = 1; }
    }
  });
  if (!score.tempos.length) for (const w of words) { const hit = TEMPO_WORDS.find(([re]) => re.test(w.text)); if (hit) { score.tempos.push({ m: w.m, at: w.at, bpm: hit[1] }); score.guessed = w.text; break; } }
  score.tempos.sort((a, b) => a.m - b.m || a.at - b.at);
  const m0 = score.measures.find(m => !m.implicit) ?? score.measures[0];
  if (!m0 || !score.parts.some(p => p.notes.length)) throw Error('This score has no notes to play.');
  score.beat ??= m0.beatType === 8 && m0.beats % 3 === 0 ? 1.5 : m0.beatType === 2 ? 2 : 1;
  return score;
};
}
