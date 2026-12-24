// Turns a PDF or picture of a score into MusicXML: on the server if there is one (server/server.py),
// otherwise in this browser, where Audiveris runs in a worker (omr/reader.js).
{
const base = (document.querySelector('meta[name="score-converter"]')?.content || '').replace(/\/$/, '');
const api = (path, opts) => fetch(`${base ? base + '/' : ''}api/${path}`, opts);
const reason = async r => (await r.json().catch(() => ({}))).error || `The converter answered with error ${r.status}.`;
const wait = ms => new Promise(r => setTimeout(r, ms));
window.isPicture = (sig, name) => sig.startsWith('%PDF') || /^\x89PNG|^\xff\xd8\xff|^II\*\0|^MM\0\*/.test(sig) || /\.(pdf|png|jpe?g|tiff?|heic|webp|gif)$/i.test(name);

// Returns { files, names }: one file for each movement, and whether titles and instrument names were read.
window.convertPicture = async (buf, tell, signal) => {
  let server = false; try { const r = await api('health', { signal }); server = r.ok && (await r.json()).pdf; } catch (e) { if (signal.aborted) throw e; }
  return server ? { files: await onServer(buf, tell, signal), names: true } : { files: await inBrowser(buf, tell, signal), names: false };
};

async function onServer(buf, tell, signal) {
  const sent = await api('jobs', { method: 'POST', body: buf, headers: { 'Content-Type': 'application/octet-stream' }, signal });
  if (!sent.ok) throw Error(await reason(sent));
  const { id } = await sent.json(), drop = () => api('jobs/' + id, { method: 'DELETE', keepalive: true }).catch(() => { });
  try {
    for (let misses = 0; ;) {
      signal.throwIfAborted();
      let s; try { const r = await api('jobs/' + id, { signal }); if (!r.ok) throw Object.assign(Error(await reason(r)), { final: r.status === 404 }); s = await r.json(); misses = 0; }
      catch (e) { if (signal.aborted || e.final || ++misses > 5) throw e; await wait(1500); continue; }
      if (s.state === 'failed') throw Error(s.error);
      if (s.state === 'done') {
        const out = []; for (let i = 0; i < s.movements; i++) { const r = await api(`jobs/${id}/${i}`, { signal }); if (!r.ok) throw Error(await reason(r)); out.push(await r.arrayBuffer()); }
        return out;
      }
      tell(s.state === 'waiting' ? `Waiting for ${s.ahead} other ${s.ahead === 1 ? 'score' : 'scores'} to be read` : s.page ? `Reading the notes, page ${s.page} of ${s.pages}` : 'Opening the pages', s.progress);
      await wait(700);
    }
  } finally { drop(); }
}

// How far through a page each step begins, from timings in a browser.
const STEPS = { LOAD: 0, BINARY: .06, SCALE: .07, GRID: .08, HEADERS: .13, STEM_SEEDS: .2, BEAMS: .22, LEDGERS: .4, HEADS: .43, STEMS: .86, REDUCTION: .88, TEXTS: .9, MEASURES: .91, CHORDS: .92, SYMBOLS: .94, LINKS: .96, RHYTHMS: .97, PAGE: .99 };
const KINDS = [[/^%PDF/, '.pdf'], [/^\x89PNG/, '.png'], [/^(II\*\0|MM\0\*)/, '.tif']];

// The browser opens JPEG and other pictures itself, as the Java engine takes many minutes over a JPEG.
async function toPng(buf) {
  let pic; try { pic = await createImageBitmap(new Blob([buf])); } catch { throw Error('This picture could not be opened. Save it as PDF, PNG or JPEG and try again.'); }
  const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0); pic.close();
  return (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer();
}

async function inBrowser(buf, tell, signal) {
  if (location.protocol === 'file:') throw Error('PDFs cannot be read while the page is opened straight from disk. Put the site on a web host, or start it with: python3 server/server.py');
  const sig = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(8, buf.byteLength))); let ext = KINDS.find(([re]) => re.test(sig))?.[1];
  if (!ext) { buf = await toPng(buf); ext = '.png'; }
  const probe = await fetch('omr/jars/patch.jar', { headers: { Range: 'bytes=0-3' }, cache: 'no-store', signal }).catch(() => null); signal.throwIfAborted();
  if (!probe?.ok) throw Error('This copy of the site has no PDF reader: its omr folder is missing.');
  if (probe.status !== 206) throw Error('This web host cannot send parts of files, which the PDF reader needs. Use another host, or start the site with: python3 server/server.py');
  const reader = new Worker('omr/reader.js');
  let page = 0, pages = 0, step = 0, at = Date.now(), trouble = '', timer;
  const show = () => tell(page ? `Reading the notes in your browser, page ${page} of ${pages}. This takes a minute or more for each page.` : 'Starting the score reader in your browser. The first time takes longest.', pages ? (Math.max(0, page - 1) + step) / pages : 0);
  const line = l => {
    at = Date.now(); let m;
    if (m = /\| (\d+) sheets? in /.exec(l)) pages = +m[1];
    else if ((m = /\[score(?:#(\d+))?\].*\| ([A-Z_]+)\s*$/.exec(l)) && m[2] in STEPS) { pages ||= 1; page = +(m[1] || 1); step = STEPS[m[2]]; }
    else { if (/Exception|Error/.test(l)) trouble ||= l; return; }
    show();
  };
  show();
  try {
    const found = await new Promise((ok, no) => {
      signal.addEventListener('abort', () => no(signal.reason));
      timer = setInterval(() => { if (Date.now() - at > 15 * 60000) no(Error('Reading this score stopped making progress, so it was ended. The server version described in the README handles larger scores.')); }, 5000);
      reader.onerror = e => { e.preventDefault(); no(Error('The score reader stopped unexpectedly.')); };
      reader.onmessage = ({ data: d }) => d.line ? line(d.line) : d.files ? ok(d.files) : no(Error(d.error));
      reader.postMessage({ buf, ext });
    });
    if (!found.length) { if (trouble) console.warn('Score reader:', trouble); throw Error('No music could be read from this file. It works best with printed notation, sharp and straight, at 300 dpi or more.'); }
    // Words are not read here, and Audiveris calls every unnamed staff "Voice".
    return found.map(x => { let n = 0; return new TextEncoder().encode(x.replace(/<part-name>Voice<\/part-name>\s*(<part-abbreviation>.*?<\/part-abbreviation>)?/g, () => `<part-name>Part ${++n}</part-name>`)).buffer; });
  } finally { clearInterval(timer); reader.terminate(); }
}
}
