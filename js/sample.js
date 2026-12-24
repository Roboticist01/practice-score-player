// The piece that is open on a first visit: the opening of Pachelbel's Canon in D (public domain),
// with a simple keyboard filling-in of the bass written for this page. Token: step+octave:sixteenths*2
window.sampleScore = () => {
  const KEY = new Set(['F', 'C']), TYPES = { 32: 'whole', 16: 'half', 8: 'quarter', 4: 'eighth', 2: '16th', 1: '32nd' };
  const seq = (d, s) => s.split(' ').map(n => [n, d]);
  const v = [
    seq(8, 'F5 E5 D5 C5 B4 A4 B4 C5'), seq(8, 'D5 C5 B4 A4 G4 F4 G4 E4'),
    seq(4, 'D4 F4 A4 G4 F4 D4 F4 E4 D4 B3 D4 A4 G4 B4 A4 G4'), [...seq(4, 'F4 D4 E4 C5 D5 F5 A5 A4 B4 G4 A4 F4 D4 D5'), ['C5', 8]],
    seq(2, 'D5 C5 D5 D4 C4 A4 E4 F4 D4 D5 C5 B4 C5 F5 A5 B5 G5 F5 E5 G5 F5 E5 D5 C5 B4 A4 G4 F4 E4 G4 F4 E4'),
    seq(2, 'D4 E4 F4 G4 A4 E4 A4 G4 F4 B4 A4 G4 A4 G4 F4 E4 D4 B3 B4 C5 D5 C5 B4 A4 G4 F4 E4 B4 A4 B4 A4 G4'),
    ['A5 F5 G5 A5 F5 G5 A5 A4 B4 C5 D5 E5 F5 G5', 'F5 D5 E5 F5 F4 G4 A4 B4 A4 G4 A4 F4 G4 A4', 'G4 B4 A4 G4 F4 E4 F4 E4 D4 E4 F4 G4 A4 B4', 'G4 B4 A4 B4 C5 D5 A4 B4 C5 D5 E5 F5 G5 A5']
      .flatMap(s => s.split(' ').map((n, i) => [n, i === 0 || i === 3 ? 2 : 1]))
  ];
  const TOTAL = 16, rest = n => Array(n).fill([['R', 32], ['R', 32]]).flat();
  const cut = notes => { const out = [[]]; let left = 32; for (const x of notes) { if (!left) { out.push([]); left = 32; } out.at(-1).push(x); left -= x[1]; } return out.slice(0, TOTAL); };
  const line = delay => cut([...rest(delay), ...v.flat()]);
  const bass = cut(Array(8).fill(seq(8, 'D3 A2 B2 F2 G2 D2 G2 A2')).flat());
  const chords = ['D4 F4 A4', 'C4 E4 A4', 'D4 F4 B4', 'C4 F4 A4', 'B3 D4 G4', 'A3 D4 F4', 'B3 D4 G4', 'C4 E4 A4'];
  const keys = cut(Array(8).fill(chords.map(c => [c, 8])).flat());
  const pitch = n => `<pitch><step>${n[0]}</step>${KEY.has(n[0]) ? '<alter>1</alter>' : ''}<octave>${n[1]}</octave></pitch>`;
  const note = ([n, d]) => n === 'R' ? `<note><rest measure="yes"/><duration>${d}</duration><type>whole</type></note>`
    : n.split(' ').map((p, i) => `<note>${i ? '<chord/>' : ''}${pitch(p)}<duration>${d}</duration><voice>1</voice><type>${TYPES[d]}</type></note>`).join('');
  const dyn = x => `<direction placement="below"><direction-type><dynamics><${x}/></dynamics></direction-type></direction>`;
  const parts = [['Violin I', 41, line(1), 'F5', 1], ['Violin II', 41, line(2), 'D5', 2], ['Violin III', 41, line(3), 'A4', 3], ['Harpsichord', 7, keys, 'D4 F4 A4', 0], ['Cello', 43, bass, 'D3', 0]];
  const body = parts.map(([, , bars, last, enter], i) => `<part id="P${i + 1}">` + [...bars, [[last, 32]]].map((b, m) => {
    const clef = i === 4 ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>';
    return `<measure number="${m + 1}">${m ? '' : `<attributes><divisions>8</divisions><key><fifths>2</fifths></key><time symbol="common"><beats>4</beats><beat-type>4</beat-type></time><clef>${clef}</clef></attributes>`}`
      + (!m && !i ? '<direction placement="above"><direction-type><words font-weight="bold">Andante</words></direction-type><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>54</per-minute></metronome></direction-type><sound tempo="54"/></direction>' : '')
      + (m === enter * 2 ? dyn(i < 3 ? 'mf' : 'mp') : '') + (m === 12 ? dyn('f') : '') + b.map(note).join('')
      + (m === TOTAL ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : '') + '</measure>';
  }).join('') + '</part>').join('');
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>Canon in D (opening)</work-title></work><identification><creator type="composer">Johann Pachelbel</creator></identification><part-list>`
    + parts.map(([n, p, , , ], i) => `<score-part id="P${i + 1}"><part-name>${n}</part-name><score-instrument id="I${i + 1}"><instrument-name>${n}</instrument-name></score-instrument><midi-instrument id="I${i + 1}"><midi-channel>${i + 1}</midi-channel><midi-program>${p}</midi-program><volume>${i === 3 ? 45 : 80}</volume></midi-instrument></score-part>`).join('')
    + `</part-list>${body}</score-partwise>`;
};
