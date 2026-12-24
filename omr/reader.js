// A worker that runs Audiveris on one score. js/convert.js starts one for each file and stops it when done.
// In:  { buf, ext }   Out: { line } for each line Audiveris logs, then { files } or { error }.
const line = a => { for (const l of a.join(' ').split('\n')) if (l.trim()) postMessage({ line: l }); };
console.log = (...a) => line(a); console.error = (...a) => line(a);

onmessage = async ({ data: { buf, ext } }) => {
  try {
    try { importScripts('https://cjrtnc.leaningtech.com/5.0/loader.js'); }
    catch { throw Error('The Java engine (CheerpJ) could not be loaded. Check the internet connection, or a blocker that stops leaningtech.com.'); }
    importScripts('jars.js');
    const work = `/files/run${Date.now()}`, dir = '/app' + new URL('jars/', location.href).pathname;
    await cheerpjInit({ version: 25, status: 'none', env: ['HOME=' + work],
      // The last setting avoids a font route this Java engine does not have yet.
      javaProperties: ['java.awt.headless=true', 'sun.java2d.uiScale=1', 'file.encoding=UTF-8', 'sun.font.layout.ffm=false'] });
    cheerpOSAddStringFile('/str/score' + ext, new Uint8Array(buf));
    await cheerpjRunMain('BrowserMain', OMR_JARS.map(j => dir + j).join(':'), work, '/str/score' + ext);
    const files = [];
    for (let n = 1; ; n++) { let b; try { b = await cjFileBlob(`${work}/result-${n}.musicxml`); } catch { } if (!b) break; files.push(await b.text()); }
    postMessage({ files });
  } catch (e) { postMessage({ error: e?.message || String(e) }); }
};
