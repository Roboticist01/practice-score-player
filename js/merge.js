// Joins pages read one at a time (omr/pages/PageReader.java) into one MusicXML score for each movement.
// A page holds "strips": one for each line of music, listing only the staves printed there. In a conductor's score
// staves come and go, names are shortened and misread, and only the first page has the time signature, so this
//  - matches the staves of every strip to one list of instruments, by name, clef, key signature and order;
//  - lets the strips outvote a misread name, clef or key signature, and corrects the notes that depended on it;
//  - makes every bar as long as the time signature says, so that no page can push the instruments apart.
{
const kids = (el, name) => [...el.children].filter(c => c.tagName === name);
const kid = (el, name) => { for (const c of el.children) if (c.tagName === name) return c; };
const txt = (el, name) => kid(el, name)?.textContent.trim() ?? '';
const esc = s => s.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
const top = map => [...map].sort((a, b) => b[1] - a[1])[0]?.[0];
const count = list => { const m = new Map(); for (const x of list) if (x !== undefined && x !== null) m.set(x, (m.get(x) || 0) + 1); return m; };
const mode = list => top(count(list));

// ---------- instruments ----------
// [id, name, how it is written in scores (lower case, misreadings such as f1 for fl included), clefs, semitones from written to sounding]
const KINDS = [
  ['piccolo', 'Piccolo', /picc|^pic|ottav|kl\.? ?fl/, 'G', 12],
  ['altoflute', 'Alto flute', /alto f/, 'G', -7],
  ['flute', 'Flute', /^(gr\w*\.? ?|gd\w*\.? ?)?f[l1i|\]](?!ug)|flaut|fl[uöoû]t/, 'G'],
  ['englishhorn', 'English horn', /engl|c(or\w*)?\.? ?ing|anglais|^e\.? ?h\b/, 'G', -7],
  ['oboe', 'Oboe', /^[o0][bh]|^[o0]1[o0)]|obo|hautb|hob/, 'G'],
  ['bassclarinet', 'Bass clarinet', /b\w*\.? ?-?(clar|kl|c[l1]\b)|(clar\w*|c[l1])\.? ?-?b(as|\b)/, 'GF', -14],
  ['contrabassoon', 'Contrabassoon', /(contra|kontra|double|^c\.? ?-?|^k\.? ?-?|^d\.? ?-?)(bsn|bassoon|fag|fg|bn)/, 'F', -12],
  ['clarinet', 'Clarinet', /clar|klar|^c[l1i|](?![\p{L}\d])|^c\]|^kl\b/u, 'G'],
  ['bassoon', 'Bassoon', /bassoon|basson\b|fagot|^fa?g\b|^[be][s5]\b|^bsn|^bn\b/, 'FC'],
  ['saxophone', 'Saxophone', /sax/, 'G'],
  ['cornet', 'Cornet', /cornet|pist|^crt|^cnt/, 'G'],
  ['horn', 'Horn', /horn|corn[oi]|^cors?\b|^h[nr]\b|^hrn|^cr\b/, 'GF'],
  ['trombone', 'Trombone', /tromb?on|posaun|^pos\b|^tbn|^trbn|^trb\b/, 'FC'],
  ['trumpet', 'Trumpet', /trump|tromp|tromb|^tr\b|^t[rp][pt]?t?\b|^trb?[ae]\b/, 'G'],
  ['tuba', 'Tuba', /tuba|^tb\b|^tba\b/, 'F'],
  ['timpani', 'Timpani', /timp|pauk|^t[il]\b|^pk\b|timb/, 'F'],
  ['glockenspiel', 'Glockenspiel', /glock|campan|^glsp/, 'G', 24],
  ['xylophone', 'Xylophone', /xyl/, 'G', 12],
  ['celesta', 'Celesta', /celest|^cel\b/, 'GF', 12],
  ['harpsichord', 'Harpsichord', /harpsi|cembalo|^cemb|clavec|^hpsd/, 'GF'],
  ['harp', 'Harp', /harp|arp[ae]|harfe|^hp\b|^hrf/, 'GF'],
  ['percussion', 'Percussion', /perc|schlag|triang|trgl|trg\b|piatt|beck|cymb|cassa|drum|tamb|tam-|snare|castan|^g\.? ?c\b/, ''],
  ['piano', 'Piano', /piano|klavier|clavier|^pno|^pf/, 'GF'],
  ['cello', 'Cello', /cello|violonc|^vl?[c0e]\b|^vcl|^c[ce]l+o/, 'FCG'],
  ['bass', 'Double bass', /contrab|kontrab|double b|string bass|^c\.? ?[bh]\b|^c10\b|^k\.? ?b\b|^d\.? ?b\b|^bass[io]?$|^basso|^b$/, 'F', -12],
  ['viola', 'Viola', /viola|viole\b|bratsch|^br\b|^vl?a\b|^alto?s?$/, 'CG'],
  ['violin', 'Violin', /violin|violon|^viol\b|geige|^v[li1!|]+n?\b|^v[l1i|!.]/, 'G'],
];
const BY_ID = Object.fromEntries(KINDS.map(k => [k[0], k]));
const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, h: 11, b: 10 }, KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const LOW = /horn|saxophone|flute|bassclarinet|contrabassoon/;
// Which instrument a printed name means, its number (Violin II), and the key in "Horn in F".
function identify(name) {
  const s = name.replace(/[,;:"“”'`]/g, ' ').replace(/\s+/g, ' ').trim(), low = s.toLowerCase(), first = low.replace(/^\d+\.? ?|^i{1,3}\.? /, '');
  const kind = /[a-z0]/i.test(s) ? KINDS.find(k => k[2].test(first)) : undefined, id = kind?.[0];
  let rest = s.replace(/\bin\b.*$/i, ''), n = '';
  if (id === 'violin') rest = rest.replace(/^v(iol\w*|[lL1i|I!])\.?n?\.?/i, '');
  else rest = rest.replace(/^[\p{L}\d]+[.\s]?/u, '');
  rest = rest.replace(/H/g, 'II').replace(/[l|!1](?=[Il|!1]|\W*$)/g, 'I');
  const m = /\b(I{1,3}|IV|[2-6])\b(?:\W+(I{1,3}|IV|[2-6]))?/.exec(rest); if (m) n = [m[1], m[2]].filter(Boolean).map(x => ['', 'I', 'II', 'III', 'IV'].indexOf(x) > 0 ? ['', 'I', 'II', 'III', 'IV'].indexOf(x) : x).join(' ');
  let key; const k = /\bin\s+([A-H])(\s*(?:♭|flat|b\b|es\b|s\b|[[({\\lh]\W*\S?|[I1|]\s*,)|es|is|s)?/i.exec(s);
  if (k) { key = PC[k[1].toLowerCase()]; if (k[2] && !/^b$/i.test(k[1])) key += /is/i.test(k[2]) ? 1 : -1; key = (key + 12) % 12; }
  return { id, n, key };
}
// Semitones from written to sounding for an instrument in this key.
const semis = (id, key) => { if (key === 0 && id !== 'horn') return 0; if (LOW.test(id)) return id === 'bassclarinet' && key > 8 ? key - 24 : key - 12; return key <= 6 ? key : key - 12; };
// The same worked out from how far its key signature is from everyone else's.
const fromKey = (id, fifths) => semis(id, ((-7 * fifths) % 12 + 12) % 12);

// ---------- pages into strips ----------
const FIFTHS = 'FCGDAEB', LETTERS = 'CDEFGAB';
const keyAlter = (step, f) => FIFTHS.indexOf(step) < f ? 1 : 6 - FIFTHS.indexOf(step) < -f ? -1 : 0;
const BOTTOM = { G2: 30, F4: 18, C3: 24, C4: 22, F3: 20, C1: 28, G1: 32, C2: 26, C5: 20 }; // the pitch on the lowest line, in steps
const clefOf = c => c && txt(c, 'sign') + (txt(c, 'line') || { G: 2, F: 4, C: 3 }[txt(c, 'sign')]);

function strips(page, xml) {
  const doc = new DOMParser().parseFromString(xml.replace(/ (default|relative|bezier)-[xy]="[^"]*"| width="[^"]*"/g, ''), 'text/xml'), root = doc.documentElement;
  if (root.tagName !== 'score-partwise') return [];
  const defs = kids(kid(root, 'part-list'), 'score-part'), els = Object.fromEntries(kids(root, 'part').map(p => [p.id, kids(p, 'measure')]));
  // A staff now and then lacks a bar that the others have. Bars are matched by number, and an empty one fills the gap.
  const nums = m => m.getAttribute('number'), longest = Object.values(els).reduce((a, b) => b.length > a.length ? b : a, []), order = longest.map(nums);
  for (const d of defs) { const mine = els[d.id] ?? []; if (mine.length === order.length) continue;
    const by = new Map(mine.map(m => [nums(m), m])); els[d.id] = order.map(n => { if (by.has(n)) return by.get(n); const m = doc.createElement('measure'); m.setAttribute('number', n); return m; });
  }
  const sizes = /<!--systems ([\d ]+)-->/.exec(xml)?.[1].split(' ').map(Number) ?? [defs.length], all = els[defs[0]?.id] ?? [];
  const breaks = all.map((_, i) => i).filter(i => !i || defs.some(d => kids(els[d.id][i], 'print').some(p => p.getAttribute('new-system') === 'yes')));
  const title = txt(kid(root, 'work') ?? root, 'work-title') || txt(root, 'movement-title'), composer = [...root.querySelectorAll('creator[type="composer"]')].map(c => c.textContent.trim()).filter(c => /\p{Lu}\p{L}/u.test(c)).join(', ');
  const out = []; let at = 0;
  sizes.forEach((size, s) => {
    const from = breaks[s], to = s === sizes.length - 1 ? all.length : breaks[s + 1], mine = defs.slice(at, at += size); if (from === undefined || !(to > from)) return;
    const parts = mine.map(d => {
      const bars = els[d.id].slice(from, to), name = txt(d, 'part-name').replace(/^Voice$/, '');
      const p = { name, ...identify(name), bars, staves: 1, clefs: [], fifths: undefined, div: 1 };
      // What is in force at the first bar may have been stated earlier on the page.
      for (const bar of els[d.id].slice(0, from + 1)) for (const a of kids(bar, 'attributes').slice(0, 1)) {
        p.div = +txt(a, 'divisions') || p.div; p.staves = +txt(a, 'staves') || p.staves;
        for (const c of kids(a, 'clef')) p.clefs[(+c.getAttribute('number') || 1) - 1] = clefOf(c); if (kid(a, 'key')) p.fifths = +txt(kid(a, 'key'), 'fifths') || 0;
      }
      return p;
    });
    out.push({ page, parts, length: to - from, title: s ? '' : title, composer });
  });
  return out;
}

// ---------- matching staves to instruments ----------
const plain = s => s.toLowerCase().replace(/[1|!]/g, 'l').replace(/0/g, 'o').replace(/[^\p{L}]/gu, '');
function matchParts(list) {
  for (const s of list) { s.key = mode(s.parts.map(p => p.fifths ?? 0)) ?? 0; for (const p of s.parts) { p.off = p.fifths === undefined ? undefined : p.fifths - s.key; p.plain = plain(p.name); } }
  const make = () => ({ ids: new Map(), nums: new Map(), clefs: new Map(), offs: new Map(), bare: 0, seen: 0, staves: 1, names: new Map() });
  const add = (m, p, s) => {
    const up = (map, k) => k !== undefined && k !== '' && map.set(k, (map.get(k) || 0) + 1);
    up(m.ids, p.id); up(m.nums, p.n); up(m.clefs, p.clefs[0]); up(m.names, p.plain); if (s.key) { up(m.offs, p.off); if (p.off === undefined) m.bare++; }
    m.seen++; m.staves = Math.max(m.staves, p.staves);
  };
  const like = (p, m) => {
    let v = p.staves === m.staves ? 0 : -8; const id = top(m.ids), n = top(m.nums) ?? '', clef = top(m.clefs), off = top(m.offs);
    if (p.id && id) { v += p.id === id ? 6 : -7; if (p.id === id && (p.n || n)) v += p.n === n ? 3 : p.n && n ? -5 : -1; }
    else if (p.plain && m.names.has(p.plain)) v += 5;
    if (p.clefs[0] && clef) v += p.clefs[0] === clef ? 1 : m.clefs.has(p.clefs[0]) ? 0 : -3;
    if (p.off !== undefined && off !== undefined) v += p.off === off ? 1.5 : -2; else if ((p.off === undefined) !== (off === undefined)) v -= .5;
    return v;
  };
  // Best way to lay a strip over the list without changing the order of either.
  const align = (s, M) => {
    const P = s.parts, W = M.length + 1, best = new Float64Array((P.length + 1) * W), how = new Uint8Array(best.length);
    for (let i = 0; i <= P.length; i++) for (let j = 0; j <= M.length; j++) {
      if (!i && !j) continue; let b = -Infinity, h = 0;
      if (j && best[i * W + j - 1] - .01 > b) { b = best[i * W + j - 1] - .01; h = 1; }
      if (i && best[(i - 1) * W + j] - 6 > b) { b = best[(i - 1) * W + j] - 6; h = 2; }
      if (i && j) { const v = best[(i - 1) * W + j - 1] + like(P[i - 1], M[j - 1]); if (v > b) { b = v; h = 3; } }
      best[i * W + j] = b; how[i * W + j] = h;
    }
    const to = Array(P.length); let i = P.length, j = M.length;
    while (i || j) { const h = how[i * W + j]; if (h === 1) j--; else if (h === 2) { i--; to[i] = { before: j }; } else { i--; j--; to[i] = M[j]; } }
    return to;
  };
  let M = [];
  const order = [...list].sort((a, b) => b.parts.length - a.parts.length);
  for (const s of order.slice(0, 1).concat(list.filter(s => s !== order[0]))) {
    const to = align(s, M);
    for (let i = to.length - 1; i >= 0; i--) { if ('before' in to[i]) { const m = make(); M.splice(to[i].before, 0, m); to[i] = m; } add(to[i], s.parts[i], s); }
    s.first = to;
  }
  // A name misread or missed on a page or two can look like one more instrument: drop it if those pages have room for it elsewhere.
  const most = Math.max(...M.map(m => m.seen));
  M = M.filter((m, i) => {
    const id = top(m.ids), twin = [M[i - 1], M[i + 1]].some(x => x && id && top(x.ids) === id && x.seen > m.seen * 6 && (top(x.nums) ?? '') === (top(m.nums) ?? ''));
    return !(twin || (!id && m.seen * 10 < most)) || !list.every(s => !s.first.includes(m) || s.parts.length < M.length);
  });
  for (let round = 0; round < 2; round++) { // again, now that the list is known in full
    const fresh = new Map(M.map(m => [m, make()]));
    for (const s of list) { const to = align(s, M); s.to = []; to.forEach((t, i) => { if ('before' in t) { t = M.reduce((a, m) => like(s.parts[i], m) > like(s.parts[i], a) ? m : a); if (s.to.includes(fresh.get(t))) t = null; } s.to[i] = t && fresh.get(t); if (t) add(fresh.get(t), s.parts[i], s); }); }
    M = M.map(m => fresh.get(m)).filter(m => m.seen);
  }
  // What the strips agree on.
  const flats = mode(list.map(s => s.key)) <= -2;
  const keyed = new Map();
  for (const s of list) s.parts.forEach((p, i) => { const m = s.to[i]; if (m && p.key !== undefined) (keyed.get(m) ?? keyed.set(m, []).get(m)).push(p.key); });
  for (const m of M) {
    m.id = top(m.ids); m.n = (m.nums.get(top(m.nums)) || 0) > m.seen / 4 ? top(m.nums) : ''; const kind = BY_ID[m.id];
    m.clef = top(m.clefs) ?? { F: 'F4', C: 'C3' }[kind?.[3][0]] ?? 'G2';
    m.bare = m.bare > (m.seen - m.bare) && m.bare > 1 || (m.id === 'percussion') || (/horn$|trumpet|timpani/.test(m.id) && !m.offs.size);
    m.off = m.bare ? 0 : top(m.offs) ?? 0;
    let said = mode(keyed.get(m) ?? []); if (flats && (said === 4 || said === 11)) said--; // "in E♭" whose flat was not read
    m.semis = kind?.[4] ?? (/^(clarinet|horn|trumpet|cornet|saxophone)$/.test(m.id)
      ? !m.bare && m.off && Math.abs(m.off) < 7 ? fromKey(m.id, m.off) : said !== undefined ? semis(m.id, said) : m.id === 'horn' && m.bare ? -7 : 0 : 0);
  }
  const uses = count(M.map(m => m.id && m.id + m.n)), again = new Map();
  M.forEach((m, i) => {
    const kind = BY_ID[m.id], raw = [...list.flatMap(s => s.parts.filter((_, k) => s.to[k] === m).map(p => p.name))].find(Boolean);
    if (!kind) { m.name = raw && raw.length > 3 && /^[\p{L}\d .()-]+$/u.test(raw) ? raw : `Part ${i + 1}`; return; }
    let n = m.n; if (!n && uses.get(m.id) > 1) { again.set(m.id, (again.get(m.id) || 0) + 1); n = String(again.get(m.id)); }
    const key = kind[4] === undefined && m.semis ? ` in ${KEYS[(m.semis + 24) % 12]}` : '';
    m.name = kind[1] + (n ? ' ' + n.replace(' ', ' and ') : '') + key;
  });
  return M;
}

// ---------- bars ----------
// Corrects notes read with the wrong clef or key signature.
function respell(bar, state) {
  const seen = {};
  for (const el of bar.children) {
    if (el.tagName !== 'note') continue; const p = kid(el, 'pitch'); if (!p) continue;
    const st = kid(p, 'step'), oc = kid(p, 'octave'), al = kid(p, 'alter'), staff = (+txt(el, 'staff') || 1) - 1, shift = state.shift[staff] ?? 0;
    let step = st.textContent.trim(), oct = +oc.textContent;
    if (shift) { const v = oct * 7 + LETTERS.indexOf(step) + shift; oct = Math.floor(v / 7); step = LETTERS[v % 7]; st.textContent = step; oc.textContent = oct; }
    const at = staff + step + oct, sign = txt(el, 'accidental'), told = { sharp: 1, flat: -1, natural: 0, 'double-sharp': 2, 'flat-flat': -2 }[sign];
    if (told !== undefined) seen[at] = told;
    const alter = seen[at] ?? keyAlter(step, state.fifths);
    if (alter) { if (al) al.textContent = alter; else { const a = bar.ownerDocument.createElement('alter'); a.textContent = alter; p.insertBefore(a, oc); } } else al?.remove();
  }
}
// How long the music in a bar is, in quarter notes, leaving out rests that only mean "the whole bar".
function lengthOf(bar, div) {
  let at = 0, end = 0;
  for (const el of bar.children) {
    const d = (+txt(el, 'duration') || 0) / div;
    if (el.tagName === 'backup') at -= d; else if (el.tagName === 'forward') at += d;
    else if (el.tagName === 'note' && !kid(el, 'chord') && !kid(el, 'grace')) { at += d; if (kid(el, 'rest')?.getAttribute('measure') !== 'yes') end = Math.max(end, at); }
  }
  return Math.round(end * 1000) / 1000;
}
// Cuts what runs past the end of the bar and makes whole-bar rests fit it.
function fit(bar, div, len) {
  const L = Math.round(len * div); let was = 0, at = 0, cut = false; // the position before and after cutting
  for (const el of [...bar.children]) {
    const du = kid(el, 'duration'), d = +du?.textContent || 0, set = v => { if (v !== d) du.textContent = v; };
    if (el.tagName === 'backup' || el.tagName === 'forward') {
      was = Math.max(0, was + (el.tagName === 'backup' ? -d : d)); const to = Math.min(was, L); if (to === at) { el.remove(); continue; }
      if ((to < at) !== (el.tagName === 'backup')) { const x = bar.ownerDocument.createElement(to < at ? 'backup' : 'forward'), y = bar.ownerDocument.createElement('duration'); y.textContent = Math.abs(to - at); x.append(y); el.replaceWith(x); } else set(Math.abs(to - at));
      at = to; cut = false;
    } else if (el.tagName === 'note' && !kid(el, 'grace')) {
      if (kid(el, 'chord')) { if (cut) el.remove(); continue; }
      const whole = kid(el, 'rest')?.getAttribute('measure') === 'yes', v = whole ? L - at : Math.min(d, L - at); was += whole ? Math.max(d, v) : d;
      if (v <= 0) { el.remove(); cut = true; continue; }
      cut = false; set(v); if (v !== d) for (let c = el.nextElementSibling; c?.tagName === 'note' && kid(c, 'chord'); c = c.nextElementSibling) kid(c, 'duration').textContent = v;
      at += v;
    }
  }
}

function writeMovement(list) {
  const M = matchParts(list), out = M.map(() => []), run = M.map(() => ({ clefs: [], fifths: undefined, div: 0 })), info = [];
  let time = null, len = 0, number = 0, page = 0, concert = null, sign = '';
  // Bars usually last this long; used until a time signature turns up.
  const lengths = []; for (const s of list) for (const p of s.parts) { let div = p.div; p.divs = p.bars.map(b => { const a = kid(b, 'attributes'); if (a && +txt(a, 'divisions')) div = +txt(a, 'divisions'); return div; }); p.lens = p.bars.map((b, i) => lengthOf(b, p.divs[i])); lengths.push(...p.lens.filter(Boolean)); }
  const usual = mode(lengths) ?? 4;
  // First the length of every bar. `agreed` is the length most parts have in it.
  const flat = list.flatMap(s => Array.from({ length: s.length }, (_, b) => {
    const heard = count(s.parts.map(p => p.lens[b] || undefined)), most = top(heard), all = [...heard.values()].reduce((a, c) => a + c, 0), some = s.parts.length / 2;
    const t = count(s.parts.map(p => { const a = kid(p.bars[b], 'attributes'), t = a && kid(a, 'time'); return t && /^\d+$/.test(txt(t, 'beats')) ? txt(t, 'beats') + '/' + txt(t, 'beat-type') : undefined; })), said = top(t);
    const lines = side => s.parts.filter(p => kids(p.bars[b], 'barline').some(x => (x.getAttribute('location') === 'left') === side && (kid(x, 'repeat') || /light-heavy|light-light|heavy-light/.test(txt(x, 'bar-style'))))).length >= some;
    const bar = { agreed: most && heard.get(most) >= Math.max(Math.min(2, s.parts.length), all * .7) ? most : 0, opens: lines(true), closes: lines(false) };
    if (said && t.get(said) >= Math.max(1, some * .5) && said !== time) { time = said; const [x, y] = said.split('/').map(Number); len = x * 4 / y || 4; bar.time = said; }
    bar.full = len || usual; return bar;
  }));
  const N = flat.length, odd = i => flat[i]?.agreed && flat[i].agreed < flat[i].full - .01 ? flat[i].agreed : 0, edge = i => flat[i].closes || !!flat[i + 1]?.opens;
  flat.forEach((f, i) => {
    let same = 1; if (f.agreed) { for (let k = i - 1; flat[k]?.agreed === f.agreed; k--) same++; for (let k = i + 1; flat[k]?.agreed === f.agreed; k++) same++; }
    // Another length than the time signature says is believed when it lasts (a time signature was missed), in an upbeat,
    // in the last bar, and at a repeat or double bar if the bar after it makes up the rest. Small print can turn quavers into crotchets.
    if (f.agreed && same > 4) f.len = f.agreed;
    else if (odd(i) && (!i || i === N - 1)) f.len = f.agreed;
    else if (i && edge(i - 1) && odd(i) && odd(i - 1) && flat[i - 1].len < flat[i - 1].full) f.len = f.agreed;
    else if (edge(i) && odd(i) && odd(i + 1)) f.len = f.full - flat[i + 1].agreed;
    else if (edge(i) && odd(i) && flat[0].len < flat[0].full && Math.abs(flat[0].len + f.agreed - f.full) < .01) f.len = f.agreed;
    else f.len = f.full;
  });
  // Beams above a staff are easily taken for the brackets of first and second endings. A real one leads up to a repeat sign.
  const lines = list.flatMap(s => Array.from({ length: s.length }, (_, b) => s.parts.flatMap(p => kids(p.bars[b], 'barline'))));
  const ending = (i, ...types) => { for (const x of lines[i] ?? []) for (const e of kids(x, 'ending')) if (types.includes(e.getAttribute('type'))) return e; };
  for (let i = 0; i < N; i++) {
    if (!lines[i].some(x => kid(x, 'repeat')?.getAttribute('direction') === 'backward')) continue;
    const near = i => { for (let k = i; k >= 0 && k > i - 8; k--) { if (ending(k, 'start')) return k; if (k < i && lines[k].some(x => kid(x, 'repeat'))) return -1; } return -1; };
    let a = near(i); if (a < 0) continue;
    if (a && ending(a - 1, 'discontinue')) { const b = near(a - 1); if (b >= 0 && i - b < 10) a = b; } // it went on after a page turn
    const nums = e => e.getAttribute('number')?.match(/\d+/g)?.map(Number) ?? [], first = nums(ending(a, 'start')); if (!first.includes(1)) first.splice(0, 9, 1);
    flat[a].bracket = { nums: first, start: true }; flat[i].bracket = { ...flat[a].bracket, start: a === i, stop: 'stop' };
    if (!ending(i + 1, 'start')) continue;
    let z = i + 1; while (z < Math.min(N - 1, i + 8) && !ending(z, 'stop', 'discontinue')) z++; if (!ending(z, 'stop', 'discontinue')) z = i + 1;
    const second = [Math.max(...first) + 1]; flat[i + 1].bracket = { nums: second, start: true }; flat[z].bracket = { nums: second, start: z === i + 1, stop: 'discontinue' };
  }
  // Key signatures, as they are for instruments in C: what most staves show. One that differs on a single line of music only,
  // and not on nearly all of many staves, was misread there.
  for (const s of list) {
    s.sure = []; s.keys = Array.from({ length: s.length }, (_, b) => {
      const votes = count(s.parts.map((p, i) => { const m = s.to[i], k = kid(kid(p.bars[b], 'attributes') ?? p.bars[b], 'key'), f = b ? k && (+txt(k, 'fifths') || 0) : p.fifths; return !m || m.bare || f === undefined || f === null ? undefined : f - m.off; }));
      const said = top(votes), all = s.to.filter(m => m && !m.bare).length; s.sure[b] = all > 3 && votes.get(said) >= all * .8; return votes.get(said) > all / 2 ? said : undefined;
    });
  }
  list.reduce((was, s, i) => {
    if (s.keys[0] !== undefined && was !== null && s.keys[0] !== was && !s.sure[0]) { const next = list[i + 1]?.keys[0]; if (next === was || (next === undefined && !s.keys[0])) s.keys[0] = undefined; }
    return s.keys.reduce((a, k) => k ?? a, was);
  }, null);
  time = null; let index = 0;
  for (const s of list) {
    const from = M.map(m => s.to.indexOf(m));
    for (let b = 0; b < s.length; b++) {
      const attrs = s.parts.map(p => kid(p.bars[b], 'attributes'));
      const { len: L, full, time: newTime, bracket } = flat[index++]; if (newTime) time = newTime;
      const newKey = s.keys[b] !== undefined && s.keys[b] !== concert; if (newKey || concert === null) concert = s.keys[b] ?? 0;
      const pickup = !number && !info.length && L < full - .01; if (!pickup) number++;
      const newPage = s.page !== page; page = s.page; info.push({ page });
      const bars = [...new Set(s.parts.flatMap(p => kids(p.bars[b], 'barline').map(x => x.outerHTML.replace(/<ending\b[^>]*?(\/>|>[^]*?<\/ending>)/g, ''))))].sort((x, y) => /<repeat/.test(y) - /<repeat/.test(x));
      const side = (at, type) => {
        let x = bars.find(x => /location="left"/.test(x) === (at === 'left')) ?? ''; if (/^<barline[^>]*\/>$/.test(x)) x = ''; if (!type) return x;
        x ||= `<barline location="${at}"></barline>`; return x.replace(/(?=<repeat|<\/barline>)/, `<ending number="${bracket.nums.join(', ')}" type="${type}"/>`);
      }, lefts = side('left', bracket?.start && 'start'), rights = side('right', bracket?.stop);
      M.forEach((m, mi) => {
        const r = run[mi], p = s.parts[from[mi]], bar = p?.bars[b], first = info.length === 1; let a = '';
        const whole = d => Math.abs(L * d - Math.round(L * d)) < 1e-6, div = p ? p.divs[b] : [r.div || 1, 1, 2, 4, 8, 3, 6, 12, 24].find(whole) ?? 480, fifths = m.bare ? 0 : concert + m.off;
        if (p) {
          if (!b) { p.shift = []; p.read = p.fifths ?? 0; p.mend = false; for (let i = 0; i < m.staves; i++) {
            const got = p.clefs[i], ok = BY_ID[m.id]?.[3], want = m.staves > 1 ? got ?? (i ? 'F4' : 'G2') : !got ? m.clef : ok && !ok.includes(got[0]) ? m.clef : got;
            p.shift[i] = want !== (got ?? 'G2') ? (BOTTOM[want] ?? 30) - (BOTTOM[got ?? 'G2'] ?? 30) : 0; p.clefs[i] = want;
          } }
          const at = attrs[from[mi]]; if (at && b && kid(at, 'key')) p.read = +txt(kid(at, 'key'), 'fifths') || 0;
          if (p.read !== fifths || p.shift.some(Boolean)) respell(bar, { shift: p.shift, fifths });
          fit(bar, div, L);
        }
        if (r.div !== div || first) { a += `<divisions>${div}</divisions>`; r.div = div; }
        if (fifths !== r.fifths) { a += `<key><fifths>${fifths}</fifths></key>`; r.fifths = fifths; }
        if (newTime || (first && !time)) { const [x, y] = (time ?? (Number.isInteger(usual) ? usual + '/4' : Math.round(usual * 2) + '/8')).split('/'); a += `<time><beats>${x}</beats><beat-type>${y}</beat-type></time>`; }
        if (first && m.staves > 1) a += `<staves>${m.staves}</staves>`;
        const clef = (i, c) => { if (r.clefs[i] !== c) { r.clefs[i] = c; a += `<clef${m.staves > 1 ? ` number="${i + 1}"` : ''}><sign>${c[0]}</sign><line>${c[1]}</line></clef>`; } };
        for (let i = 0; i < m.staves; i++) { if (p && !b) clef(i, p.clefs[i]); else if (first) clef(i, m.staves > 1 && i ? 'F4' : m.clef); }
        if (p && b) for (const x of attrs[from[mi]] ? kids(attrs[from[mi]], 'clef') : []) { const i = (+x.getAttribute('number') || 1) - 1; p.shift[i] = 0; clef(i, clefOf(x)); }
        if (first && m.semis) { const o = Math.trunc(m.semis / 12), c = m.semis - 12 * o; a += `<transpose><diatonic>${Math.round(c * 7 / 12)}</diatonic><chromatic>${c}</chromatic>${o ? `<octave-change>${o}</octave-change>` : ''}</transpose>`; }
        let inner;
        if (p) {
          kid(bar, 'attributes')?.remove(); for (const x of [...kids(bar, 'print'), ...kids(bar, 'barline')]) x.remove();
          // Clefs that change inside the bar stay where they are; anything else said there has been dealt with.
          for (const x of kids(bar, 'attributes')) { for (const c of [...x.children]) if (c.tagName !== 'clef') c.remove(); const c = kid(x, 'clef'); if (c) r.clefs[(+c.getAttribute('number') || 1) - 1] = clefOf(c); else x.remove(); }
          inner = bar.innerHTML.replace(/>\s+</g, '><');
        }
        if (!inner || !/<note/.test(inner)) { const d = Math.round(L * div); inner = (inner || '') + Array.from({ length: m.staves }, (_, i) => `${i ? `<backup><duration>${d}</duration></backup>` : ''}<note><rest measure="yes"/><duration>${d}</duration><voice>${i * 4 + 1}</voice>${m.staves > 1 ? `<staff>${i + 1}</staff>` : ''}</note>`).join(''); }
        out[mi].push(`<measure number="${number}"${pickup ? ' implicit="yes"' : ''}>${newPage && !mi ? `<print new-page="yes" page-number="${page}"/>` : ''}${a ? `<attributes>${a}</attributes>` : ''}${lefts}${inner}${rights}</measure>`);
      });
    }
  }
  const head = M.map((m, i) => { const prog = programFromName(m.name); return `<score-part id="P${i + 1}"><part-name>${esc(m.name)}</part-name><score-instrument id="P${i + 1}-I1"><instrument-name>${esc(m.name)}</instrument-name></score-instrument><midi-instrument id="P${i + 1}-I1"><midi-program>${(prog ?? 0) + 1}</midi-program></midi-instrument></score-part>`; }).join('');
  const title = list[0].title, composer = list.find(s => s.composer)?.composer;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0">${title ? `<work><work-title>${esc(title)}</work-title></work>` : ''}<identification>${composer ? `<creator type="composer">${esc(composer)}</creator>` : ''}<encoding><software>Audiveris</software></encoding></identification><part-list>${head}</part-list>${out.map((bars, i) => `<part id="P${i + 1}">${bars.join('\n')}</part>`).join('\n')}</score-partwise>`;
}

// pages: [{ n, files }] in order. Returns [{ xml, from, to }], one for each movement.
window.joinPages = async pages => {
  const movements = []; let last = null;
  for (const { n, files } of pages) {
    for (const xml of files) for (const s of strips(n, xml)) {
      // A movement starts after a final barline where a time signature is printed again.
      const times = s.parts.filter(p => { const a = kid(p.bars[0], 'attributes'); return a && kid(a, 'time'); }).length;
      const ended = last && last.parts.filter(p => kids(p.bars.at(-1), 'barline').some(b => txt(b, 'bar-style') === 'light-heavy' && !kid(b, 'repeat'))).length >= last.parts.length / 2;
      if (!last || (ended && times >= s.parts.length / 2)) movements.push([]);
      movements.at(-1).push(s); last = s;
    }
    await new Promise(r => setTimeout(r)); // let the page breathe
  }
  const out = [];
  for (const list of movements) { out.push({ xml: writeMovement(list), from: list[0].page, to: list.at(-1).page }); await new Promise(r => setTimeout(r)); }
  return out;
};
window.identifyPart = identify;
}
