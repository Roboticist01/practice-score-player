// Reads the pages of a PDF or picture: on the server if there is one (server/server.py), otherwise in this browser,
// where Audiveris runs in a few workers (omr/reader.js). js/merge.js joins the pages.
{
const base = (document.querySelector('meta[name="score-converter"]')?.content || '').replace(/\/$/, '');
const api = (path, opts) => fetch(`${base ? base + '/' : ''}api/${path}`, opts).catch(e => { throw opts?.signal?.aborted ? e : Error('The converter could not be reached. Check that it is still running.'); });
const reason = async r => (await r.json().catch(() => ({}))).error || `The converter answered with error ${r.status}.`;
const wait = (ms, signal) => new Promise(r => { setTimeout(r, ms); signal?.addEventListener('abort', r, { once: true }); });
window.isPicture = (sig, name) => sig.startsWith('%PDF') || /^\x89PNG|^\xff\xd8\xff|^II\*\0|^MM\0\*/.test(sig) || /\.(pdf|png|jpe?g|tiff?|heic|webp|gif)$/i.test(name);

// Where pages will be read, and how many at a time. Each reader in the browser needs up to 2 GB of memory.
window.findReader = async signal => {
  try { const r = await api('health', { signal }), h = r.ok && await r.json(); if (h.pdf) return { server: true, readers: h.readers || 1, maxBytes: h.maxBytes }; } catch (e) { if (signal?.aborted) throw e; }
  const phone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 600;
  // Each reader keeps one core busy and takes about 1.3 GB. One core is left for the page itself.
  return { server: false, readers: phone ? 1 : Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1, (navigator.deviceMemory || 6) >> 1)) };
};

// The number of pages in a PDF, from its page tree. Null if it cannot be told without a full PDF reader.
window.countPages = async buf => {
  const bytes = new Uint8Array(buf), text = new TextDecoder('latin1').decode(bytes); let most = 0;
  const look = t => { for (const m of t.matchAll(/\/Type\s*\/Pages\b/g)) { // the dictionary around this entry
    let a = m.index, depth = 0; while (a > 0 && depth < 1) { a--; if (t.startsWith('<<', a)) { depth++; a--; } else if (t.startsWith('>>', a)) { depth--; a--; } }
    let b = m.index; depth = 1; while (b < t.length && depth) { if (t.startsWith('<<', b)) { depth++; b += 2; } else if (t.startsWith('>>', b)) { depth--; b += 2; } else b++; }
    const n = /\/Count\s+(\d+)/.exec(t.slice(a, b)); if (n) most = Math.max(most, +n[1]);
  } };
  look(text);
  if (!most) for (const m of text.matchAll(/\/Type\s*\/ObjStm\b[^]{0,400}?stream\r?\n/g)) {
    const from = m.index + m[0].length, to = text.indexOf('endstream', from); if (to < 0) continue;
    let out = ''; try { const r = new Blob([bytes.subarray(from, to)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), d = new TextDecoder('latin1'); for (;;) { const { value, done } = await r.read(); if (done) break; out += d.decode(value, { stream: true }); } } catch { } // the line end before "endstream" counts as an error
    look(out);
  }
  return most || null;
};

// Reads the pages listed (null for all). Calls got(page, files) for each as it is done, and tell({ done, total, text }).
window.readPages = async (buf, pages, { reader, signal, got, tell }) => {
  let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch { } // a sleeping computer reads nothing
  try { await (reader.server ? onServer : inBrowser)(buf, pages, { reader, signal, got, tell }); } finally { lock?.release().catch(() => { }); }
};

const ranges = list => { const out = []; for (const n of list) { const r = out.at(-1); if (r && r[1] === n - 1) r[1] = n; else out.push([n, n]); } return out.map(([a, b]) => a === b ? a : `${a}-${b}`).join(','); };

async function onServer(buf, pages, { reader, signal, got, tell }) {
  if (buf.byteLength > reader.maxBytes) throw Error(`This file is too large for the converter. Its limit is ${reader.maxBytes >> 20} MB.`);
  tell({ text: 'Sending the file to the converter' });
  const sent = await api('jobs' + (pages ? '?pages=' + ranges(pages) : ''), { method: 'POST', body: buf, headers: { 'Content-Type': 'application/octet-stream' }, signal });
  if (!sent.ok) throw Error(await reason(sent));
  const { id } = await sent.json(), drop = () => api('jobs/' + id, { method: 'DELETE', keepalive: true }).catch(() => { }), have = new Set();
  try {
    for (let misses = 0; ;) {
      signal.throwIfAborted();
      let s; try {
        const r = await api('jobs/' + id, { signal }); if (!r.ok) throw Object.assign(Error(await reason(r)), { final: r.status === 404 }); s = await r.json();
        for (const [n, count] of Object.entries(s.read)) if (!have.has(n)) {
          const files = []; for (let i = 0; i < count; i++) { const f = await api(`jobs/${id}/${n}/${i}`, { signal }); if (!f.ok) throw Error(await reason(f)); files.push(await f.text()); }
          have.add(n); await got(+n, files);
        }
        misses = 0;
      } catch (e) { if (signal.aborted || e.final || ++misses > 8) throw e; await wait(1500, signal); continue; }
      if (s.state === 'failed') throw Error(s.error);
      if (s.state === 'done') { if (s.error && !have.size) throw Error(s.error); return; }
      tell(s.state === 'waiting' ? { text: `Waiting for ${s.ahead} other ${s.ahead === 1 ? 'score' : 'scores'} to be read` } : s.pages ? { done: have.size, total: pages ? pages.filter(n => n <= s.pages).length : s.pages } : { text: 'Opening the pages' });
      await wait(700, signal);
    }
  } finally { drop(); }
}

// How far through a page each step begins, from timings in a browser.
const STEPS = { LOAD: 0, BINARY: .02, GRID: .07, HEADERS: .18, BEAMS: .22, LEDGERS: .3, HEADS: .34, STEMS: .55, REDUCTION: .7, TEXTS: .73, MEASURES: .79, CHORDS: .8, SYMBOLS: .92, RHYTHMS: .97, PAGE: .99 };
const KINDS = [[/^%PDF/, '.pdf'], [/^\x89PNG/, '.png'], [/^(II\*\0|MM\0\*)/, '.tif']];

// The browser opens JPEG and other pictures itself, as the Java engine takes many minutes over a JPEG.
async function toPng(buf) {
  let pic; try { pic = await createImageBitmap(new Blob([buf])); } catch { throw Error('This picture could not be opened. Save it as PDF, PNG or JPEG and try again.'); }
  const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0); pic.close();
  return (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer();
}

async function inBrowser(buf, pages, { reader, signal, got, tell }) {
  if (location.protocol === 'file:') throw Error('PDFs cannot be read while the page is opened straight from disk. Put the site on a web host, or start it with: python3 server/server.py');
  const sig = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(8, buf.byteLength))); let ext = KINDS.find(([re]) => re.test(sig))?.[1];
  if (!ext) { buf = await toPng(buf); ext = '.png'; }
  const probe = await fetch('omr/jars/patch.jar', { headers: { Range: 'bytes=0-3' }, cache: 'no-store', signal }).catch(() => null); signal.throwIfAborted();
  if (!probe?.ok) throw Error('This copy of the site has no PDF reader: its omr folder is missing.');
  if (probe.status !== 206) throw Error('This web host cannot send parts of files, which the PDF reader needs. Use another host, or start the site with: python3 server/server.py');

  let queue = pages && [...pages], total = pages?.length ?? 0, done = 0, next = 0; const busy = new Map(), workers = new Set(), tried = new Set();
  const show = () => tell(total ? { done, total, part: [...busy.values()].reduce((a, b) => a + b, 0) } : { text: 'Starting the score reader in your browser' });
  // One worker, until there are no pages left. Resolves when it has finished; a page that breaks it is tried once more.
  const run = () => new Promise((ok, no) => {
    const w = new Worker('omr/reader.js'), id = ++next; let page = 0, count = 0, at = Date.now(), timer; workers.add(w);
    const end = f => { clearInterval(timer); w.terminate(); workers.delete(w); busy.delete(id); f(); };
    // A fresh worker now and then gives back the memory that the Java engine keeps.
    const give = () => { page = count < 25 && queue.shift() || 0; if (page) { count++; busy.set(id, 0); w.postMessage({ page }); show(); } else end(() => ok(queue.length > 0)); };
    const broke = why => end(async () => {
      if (!page) return no(Error(why || 'The score reader stopped unexpectedly.'));
      console.warn(`Page ${page}: ${why || 'the reader stopped'}`);
      if (tried.has(page)) { done++; await got(page, []); } else { tried.add(page); queue.push(page); }
      ok(true);
    });
    timer = setInterval(() => { if (Date.now() - at > 15 * 60000) broke('no progress for 15 minutes'); }, 5000);
    w.onerror = e => { e.preventDefault(); broke(e.message); };
    w.onmessage = async ({ data: d }) => {
      at = Date.now();
      if (d.line) { const m = /\| ([A-Z_]+)\s*$/.exec(d.line); if (m && m[1] in STEPS && page) { busy.set(id, STEPS[m[1]]); show(); } else if (/Exception|not read|no music/.test(d.line)) console.warn('Score reader:', d.line); }
      else if (d.pages) { if (!queue) { queue = Array.from({ length: d.pages }, (_, i) => i + 1); total = d.pages; } if (!page) give(); }
      else if (d.files) { done++; busy.set(id, 0); await got(d.page, d.files); if (workers.has(w)) give(); }
      else if (d.ended) broke(d.error);
    };
    w.postMessage({ buf, ext, id });
  });
  const team = async () => { while (await run()); };
  show();
  try {
    await Promise.race([
      new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))),
      Promise.all(Array.from({ length: Math.min(reader.readers, total || 1) }, team))
    ]);
  } finally { for (const w of workers) w.terminate(); workers.clear(); }
}
}
