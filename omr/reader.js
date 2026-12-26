// A worker that reads pages with Audiveris. js/convert.js starts a few of them and hands out the pages.
// In:  { buf, ext, id } once, then { page } each time one is wanted (0 to finish)
// Out: { pages } when the file is open, { page, files } for each page read, { line } for each line logged, { error }
let give, asked = [], words;
const say = a => { for (const l of a.join(' ').split('\n')) if (l.trim()) postMessage({ line: l }); };
console.log = (...a) => say(a); console.error = (...a) => say(a);
const nextPage = () => asked.length ? Promise.resolve(asked.shift()) : new Promise(ok => { give = ok; });

// Reads the words of a page with Tesseract, in a worker of its own.
async function readWords(grey, w, h, oneBlock) {
  words ??= (async () => {
    importScripts('words/tesseract.min.js'); const at = new URL('words/', location.href).href;
    return Tesseract.createWorker('eng', 1, { workerPath: at + 'worker.min.js', corePath: at, langPath: at, workerBlobURL: false, cacheMethod: 'none' });
  })();
  const t = await words, head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), pgm = new Uint8Array(head.length + grey.length);
  pgm.set(head); pgm.set(new Uint8Array(grey.buffer, grey.byteOffset, grey.length), head.length);
  await t.setParameters({ tessedit_pageseg_mode: oneBlock ? '6' : '3', user_defined_dpi: '300' });
  const { data } = await t.recognize(pgm, {}, { blocks: true, text: false }), out = [], box = b => [b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0].join('\t');
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    out.push('L'); for (const x of l.words) {
      const g = x.baseline?.x1 > x.baseline?.x0 ? x.baseline : l.baseline;
      out.push(`W\t${x.confidence}\t${box(x.bbox)}\t${g.x0}\t${g.y0}\t${g.x1}\t${g.y1}\t${x.text}`);
      // Now and then letters come without a place, which would fail the page: each then gets its share of the word.
      const placed = x.symbols?.length && x.symbols.every(c => c.bbox.x1 > c.bbox.x0 && c.bbox.y1 > c.bbox.y0), letters = placed ? x.symbols : [...x.text].map(text => ({ text }));
      letters.forEach((c, i) => {
        const { x0, y0, x1, y1 } = x.bbox, at = k => Math.round(x0 + (x1 - x0) * k / letters.length);
        out.push(`C\t${box(placed ? c.bbox : { x0: at(i), y0, x1: Math.max(at(i) + 1, at(i + 1)), y1 })}\t${c.text}`);
      });
    }
  }
  return out.join('\n');
}

onmessage = async ({ data }) => {
  if ('page' in data) { if (give) { const g = give; give = null; g(data.page); } else asked.push(data.page); return; }
  try {
    try { importScripts('https://cjrtnc.leaningtech.com/5.0/loader.js'); }
    catch { throw Error('The Java engine (CheerpJ) could not be loaded. Check the internet connection, or a blocker that stops leaningtech.com.'); }
    importScripts('jars.js');
    const work = `/files/run${Date.now()}-${data.id}`, dir = '/app' + new URL('jars/', location.href).pathname;
    await cheerpjInit({ version: 25, status: 'none', env: ['HOME=' + work],
      // The last setting avoids a font route this Java engine does not have yet.
      javaProperties: ['java.awt.headless=true', 'sun.java2d.uiScale=1', 'file.encoding=UTF-8', 'sun.font.layout.ffm=false'],
      natives: {
        Java_BrowserMain_nextPage: () => nextPage(),
        Java_BrowserMain_pageCount: (lib, n) => { postMessage({ pages: n }); },
        Java_BrowserMain_pageDone: (lib, page, found) => { postMessage({ page, files: found ? found.split('\f') : [] }); },
        Java_BrowserMain_readWords: async (lib, grey, w, h, one) => { try { return await readWords(grey, w, h, one); } catch (e) { say(['Words were not read: ' + (e?.message || e)]); return ''; } }
      } });
    cheerpOSAddStringFile('/str/score' + data.ext, new Uint8Array(data.buf)); data.buf = null;
    const code = await cheerpjRunMain('BrowserMain', OMR_JARS.map(j => dir + j).join(':'), work, '/str/score' + data.ext);
    postMessage({ error: code ? 'The score reader stopped unexpectedly.' : '', ended: true });
  } catch (e) { postMessage({ error: e?.message || String(e), ended: true }); }
};
