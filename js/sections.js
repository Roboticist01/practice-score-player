// Cuts a long score into sections that can be drawn one at a time, as no browser can draw a whole symphony at once.
{
const LIMIT = 260; // bars times parts in a section; a page of a conductor's score is about half of that
// Finds every measure in the MusicXML text, and what is in force (key, time, clefs...) where each section starts.
window.cutSections = score => {
  const xml = score.xml, head = xml.slice(0, xml.search(/<part[\s>](?!-)/)), count = score.measures.length, parts = [];
  for (const m of xml.matchAll(/<part\s+id=(["'])(.*?)\1\s*>/g)) parts.push({ id: m[2], from: m.index + m[0].length, tag: m[0] });
  const cells = parts.length * count; if (cells < LIMIT * 2.5) return null;
  const starts = [0], size = i => (i - starts.at(-1)) * parts.length; let last = 0;
  for (let i = 1; i <= count; i++) { // break where a page of the original starts, if pages are known
    if (i < count && score.paged && !score.measures[i].newPage) continue;
    if (size(i) > LIMIT && last > starts.at(-1)) starts.push(last);
    last = i;
  }
  const at = new Map(starts.map((m, i) => [m, i]));
  for (const p of parts) {
    const end = xml.indexOf('</part>', p.from), now = { clef: {} }, re = /<measure[\s>]/g; p.at = []; p.state = [];
    re.lastIndex = p.from; for (let m; (m = re.exec(xml)) && m.index < end;) p.at.push(m.index); p.at.push(end);
    for (let i = 0; i < count; i++) {
      if (at.has(i)) p.state[at.get(i)] = ['divisions', 'key', 'time', 'staves'].map(k => now[k] ?? '').join('') + Object.values(now.clef).join('') + (now.transpose ?? '');
      const bar = xml.slice(p.at[i], p.at[i + 1]);
      if (bar.includes('<attributes')) for (const a of bar.matchAll(/<attributes[^>]*>([^]*?)<\/attributes>/g)) {
        for (const x of a[1].matchAll(/<(divisions|key|time|staves|transpose)\b[^>]*?>[^]*?<\/\1>/g)) now[x[1]] = x[0];
        for (const x of a[1].matchAll(/<clef\b([^>]*)>[^]*?<\/clef>/g)) now.clef[/number="(\d+)"/.exec(x[1])?.[1] ?? 1] = x[0];
      }
    }
  }
  const list = starts.map((from, i) => ({ from, to: starts[i + 1] ?? count }));
  const cut = i => { const { from, to } = list[i]; return head + parts.map(p => {
    const open = xml.indexOf('>', p.at[from]) + 1; let body = xml.slice(open, p.at[to]);
    // What the first bar states itself comes after this, and wins.
    if (p.state[i]) body = `<attributes>${p.state[i]}</attributes>` + body;
    return `${p.tag}${xml.slice(p.at[from], open)}${body}</part>`;
  }).join('') + '</score-partwise>'; };
  return { list, cut, of: bar => { let a = 0, b = list.length - 1; while (a < b) { const c = a + b + 1 >> 1; if (list[c].from <= bar) a = c; else b = c - 1; } return a; } };
};
}
