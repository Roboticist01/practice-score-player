# Score player

A website that plays a music score at the tempo you choose. Open a MusicXML (`.musicxml`, `.xml`, `.mxl`), MIDI or PDF score and hear every instrument while a line follows the notation.

Set the tempo in beats per minute, by tapping, as a share of the written speed, or by how long the piece should last. Instruments can be muted, soloed, hidden or given another sound. There are bar loops, a metronome and a count-in. Any score can be saved as MIDI, at the tempo and with the sounds you chose. Scores with notation can also be saved as MusicXML.

## Run it

### As a static site

Upload the folder to any static host, such as GitHub Pages. PDFs and pictures (PNG, JPEG, TIFF) are read in the visitor's browser, so nothing is uploaded. This takes a minute or more for each page and a computer with memory to spare. It reads the music but not the words, so instrument names are missing and every part starts as a piano.

The host must be able to send parts of files (HTTP range requests). GitHub Pages does; `python3 -m http.server` does not. To try it on your own computer, run this and open http://localhost:8000:

```bash
python3 server/server.py
```

You can also open `index.html` straight from disk, but then only MusicXML and MIDI files work.

### With the converter server

The server is about four times faster and also reads titles and instrument names. The page uses it whenever it is there. With Docker:

```bash
docker build -t score-player .
```

```bash
docker run --rm -p 127.0.0.1:8000:8000 score-player
```

Then open http://localhost:8000. Allow about 4 GB of memory. The image is x86-64, so it runs emulated, and slower, on Apple silicon.

Without Docker, install [Audiveris](https://github.com/Audiveris/audiveris) and Python 3.9 or later, then run `python3 server/server.py`. It looks for Audiveris in the usual places; otherwise set `AUDIVERIS` to its path.

To use a server from a static site, put its address in the `score-converter` meta tag in `index.html`, and set `ALLOW_ORIGIN` on the server to the static site's origin.

### Server settings

Environment variables, with their defaults: `HOST` (127.0.0.1, or 0.0.0.0 in Docker), `PORT` (8000), `MAX_MB` (40), `MAX_PAGES` (40), `MAX_QUEUE` (10), `WORKERS` (1 conversion at a time), `KEEP_MINUTES` (30), `ALLOW_ORIGIN` (none), `AUDIVERIS`.

The server has no accounts or rate limits. Put it behind a proxy with HTTPS and a login before opening it to the internet.

## Files

- `js/musicxml.js`, `js/midi.js`: read a file into the score model
- `js/timeline.js`: repeats, endings, D.C., D.S. and coda
- `js/player.js`, `js/sampler.js`: scheduling and sound
- `js/convert.js`: reads PDFs, on the server or in the browser
- `omr/`: Audiveris for the browser. `reader.js` runs it in a worker, `patch/` holds the changed source, and `build.sh` rebuilds `jars/`
- `js/midi-out.js`: saves MIDI
- `js/app.js`: the page
- `server/server.py`: serves the site and runs Audiveris
- `js/sample.js`: the piece shown on a first visit

## Limits

Notes read from a PDF need checking. In tests against known scores, clean piano, duet and five-part PDFs came out 97 to 100% right, and a dense voice and piano song about 80%. Metronome numbers are not read, and handwriting does not work. To correct a score, save it as MusicXML and edit it in MuseScore. Fermatas are not held, and ornaments other than trills and tremolos play as plain notes.

## Credits

- PDF reading: [Audiveris](https://github.com/Audiveris/audiveris), AGPL-3.0 (`omr/LICENSE`). The Docker image downloads it unmodified. The browser version in `omr/jars` is release 5.11.0 with the changes in `omr/patch`, and includes the libraries it is released with
- Java in the browser: built with [CheerpJ](https://cheerpj.com), loaded from its maker's servers. It is free for personal and non-commercial open-source use; business use needs a licence
- Notation: [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org), BSD-3-Clause (`lib/`)
- Sounds: FluidR3 GM, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/), via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), thinned to every third semitone (`sounds/`)
