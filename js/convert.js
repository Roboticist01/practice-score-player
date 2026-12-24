// Sends a PDF or picture of a score to the converter (server/server.py) and returns its movements as .mxl files.
{
const base = (document.querySelector('meta[name="score-converter"]')?.content || '').replace(/\/$/, '');
const api = (path, opts) => fetch(`${base ? base + '/' : ''}api/${path}`, opts);
const reason = async r => (await r.json().catch(() => ({}))).error || `The converter answered with error ${r.status}.`;
window.isPicture = (sig, name) => sig.startsWith('%PDF') || /^\x89PNG|^\xff\xd8\xff|^II\*\0|^MM\0\*/.test(sig) || /\.(pdf|png|jpe?g|tiff?|heic|webp|gif)$/i.test(name);

window.convertPicture = async (buf, tell, signal) => {
  let ok = false; try { const r = await api('health', { signal }); ok = r.ok && (await r.json()).pdf; } catch (e) { if (signal.aborted) throw e; }
  if (!ok) throw Error('This copy of the site has no PDF converter running. Start it as the README describes, or turn the PDF into MusicXML with Audiveris (free) and open that.');
  const sent = await api('jobs', { method: 'POST', body: buf, headers: { 'Content-Type': 'application/octet-stream' }, signal });
  if (!sent.ok) throw Error(await reason(sent));
  const { id } = await sent.json(), drop = () => api('jobs/' + id, { method: 'DELETE', keepalive: true }).catch(() => { });
  try {
    for (let misses = 0; ;) {
      signal.throwIfAborted();
      let s; try { const r = await api('jobs/' + id, { signal }); if (!r.ok) throw Object.assign(Error(await reason(r)), { final: r.status === 404 }); s = await r.json(); misses = 0; }
      catch (e) { if (signal.aborted || e.final || ++misses > 5) throw e; await new Promise(r => setTimeout(r, 1500)); continue; }
      if (s.state === 'failed') throw Error(s.error);
      if (s.state === 'done') {
        const out = []; for (let i = 0; i < s.movements; i++) { const r = await api(`jobs/${id}/${i}`, { signal }); if (!r.ok) throw Error(await reason(r)); out.push(await r.arrayBuffer()); }
        return out;
      }
      tell(s.state === 'waiting' ? `Waiting for ${s.ahead} other ${s.ahead === 1 ? 'score' : 'scores'} to be read` : s.page ? `Reading the notes, page ${s.page} of ${s.pages}` : 'Opening the pages', s.progress);
      await new Promise(r => setTimeout(r, 700));
    }
  } finally { drop(); }
};
}
