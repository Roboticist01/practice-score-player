# Score player

A website that plays a music score at the tempo you choose. Open a MusicXML (`.musicxml`, `.xml`, `.mxl`), MIDI or PDF score and hear every instrument while a line follows the notation.

Set the tempo in beats per minute, by tapping, as a share of the written speed, or by how long the piece should last. Instruments can be muted, soloed, hidden or given another sound. There are bar loops, a metronome and a count-in. Any score can be saved as MIDI, at the tempo and with the sounds you chose. Scores with notation can also be saved as MusicXML.

## Run it

### With PDF support

PDFs and pictures (PNG, JPEG, TIFF) are read by [Audiveris](https://github.com/Audiveris/audiveris), which cannot run inside a web page, so this needs the small server in `server/`. With Docker:

```bash
docker build -t score-player .
```

```bash
docker run --rm -p 127.0.0.1:8000:8000 score-player
```

Then open http://localhost:8000. Allow about 4 GB of memory. The image is x86-64, so it runs emulated, and slower, on Apple silicon.

Without Docker, install Audiveris and Python 3.9 or later, then:

```bash
python3 server/server.py
```

It looks for Audiveris in the usual places; otherwise set `AUDIVERIS` to its path.

### Without PDF support

Open `index.html` in a browser, or upload the folder to any static host such as GitHub Pages. Everything except PDFs and pictures works. To add them to a static host, run the server elsewhere, put its address in the `score-converter` meta tag in `index.html`, and set `ALLOW_ORIGIN` on the server to the static site's origin.

### Server settings

Environment variables, with their defaults: `HOST` (127.0.0.1, or 0.0.0.0 in Docker), `PORT` (8000), `MAX_MB` (40), `MAX_PAGES` (40), `MAX_QUEUE` (10), `WORKERS` (1 conversion at a time), `KEEP_MINUTES` (30), `ALLOW_ORIGIN` (none), `AUDIVERIS`.

The server has no accounts or rate limits. Put it behind a proxy with HTTPS and a login before opening it to the internet.

## Files

- `js/musicxml.js`, `js/midi.js`: read a file into the score model
- `js/timeline.js`: repeats, endings, D.C., D.S. and coda
- `js/player.js`, `js/sampler.js`: scheduling and sound
- `js/convert.js`: sends PDFs to the converter
- `js/midi-out.js`: saves MIDI
- `js/app.js`: the page
- `server/server.py`: serves the site and runs Audiveris
- `js/sample.js`: the piece shown on a first visit

## Limits

Notes read from a PDF need checking. In tests against known scores, clean piano, duet and five-part PDFs came out 97 to 100% right, and a dense voice and piano song about 80%. Metronome numbers are not read, and handwriting does not work. To correct a score, save it as MusicXML and edit it in MuseScore. Fermatas are not held, and ornaments other than trills and tremolos play as plain notes.

## Credits

- PDF reading: [Audiveris](https://github.com/Audiveris/audiveris), AGPL-3.0, downloaded unmodified when the Docker image is built and run as a separate program
- Notation: [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org), BSD-3-Clause (`lib/`)
- Sounds: FluidR3 GM, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/), via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), thinned to every third semitone (`sounds/`)
