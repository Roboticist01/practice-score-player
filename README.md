# Score player

A website that plays a music score at the tempo you choose. Open a MusicXML (`.musicxml`, `.xml`, `.mxl`), MIDI or PDF score and hear every instrument while a line follows the notation.

Set the tempo in beats per minute, by tapping, as a share of the written speed, or by how long the piece should last. Instruments can be muted, soloed, hidden or given another sound. There are bar loops, a metronome and a count-in. Any score can be saved as MIDI, at the tempo and with the sounds you chose. Scores with notation can also be saved as MusicXML.

## Run it

### As a static site

Upload the folder to any static host, such as GitHub Pages. PDFs and pictures (PNG, JPEG, TIFF) are read in the visitor's browser, so nothing is uploaded. The first page takes about a minute, and later ones 10 to 40 seconds each, depending on the computer. Each page read at the same time needs up to 2 GB of memory.

The host must be able to send parts of files (HTTP range requests). GitHub Pages does; `python3 -m http.server` does not. To try it on your own computer, run this and open http://localhost:8000:

```bash
python3 server/server.py
```

You can also open `index.html` straight from disk, but then only MusicXML and MIDI files work.

### With the converter server

The server is four to five times faster, which matters for long scores. The page uses it whenever it is there. With Docker:

```bash
docker build -t score-player .
```

```bash
docker run --rm -p 127.0.0.1:8000:8000 score-player
```

Then open http://localhost:8000. Allow 3 GB of memory for each page to be read at the same time. The image is x86-64, so it runs emulated, and slower, on Apple silicon.

Without Docker, install [Audiveris](https://github.com/Audiveris/audiveris) and Python 3.9 or later, then run `python3 server/server.py`. It looks for Audiveris in the usual places; otherwise set `AUDIVERIS` to its path.

To use a server from a static site, put its address in the `score-converter` meta tag in `index.html`, and set `ALLOW_ORIGIN` on the server to the static site's origin.

### Server settings

Environment variables, with their defaults: `HOST` (127.0.0.1, or 0.0.0.0 in Docker), `PORT` (8000), `MAX_MB` (300), `MAX_PAGES` (500), `READERS` (pages read at the same time; by default set from the processors and memory), `READER_MEMORY` (3g, the most each reader may use), `PAGE_MINUTES` (10, then a page is skipped), `MAX_QUEUE` (10), `KEEP_MINUTES` (30), `ALLOW_ORIGIN` (none), `AUDIVERIS`.

The server has no accounts or rate limits. Put it behind a proxy with HTTPS and a login before opening it to the internet.

## Long scores

A PDF of more than ten pages opens with a choice of pages. Several pages are read at the same time, and you can listen to the first ones while the rest are read. The pages of your last three PDFs are kept in the browser: stop at any point, open the same file again later, and it carries on where it left off. A page that cannot be read is skipped and named at the end.

On a computer with four processors, a conductor's score took about 3 seconds a page on the server and 12 seconds a page in the browser, three pages at a time. For 120 pages that is about 6 minutes or 25 minutes.

The pages are then joined into one score. Instruments are followed from page to page by name, clef, key signature and order, so staves left out where an instrument rests are filled with rests. Movements are found and can be chosen under Files. The notation is drawn a few pages at a time, and turns as the music plays.

Horns, trumpets and clarinets sound in another key than they are written in. The key is taken from their names on the first page, or worked out from the key signatures. Where that guess is wrong, set it under Instruments. Reading from the first page of a movement helps, because full instrument names are usually printed only there.

## Files

- `js/musicxml.js`, `js/midi.js`: read a file into the score model
- `js/timeline.js`: repeats, endings, D.C., D.S. and coda
- `js/player.js`, `js/sampler.js`: scheduling and sound
- `js/convert.js`: reads the pages of PDFs, on the server or in the browser
- `js/merge.js`: joins the pages into movements
- `js/sections.js`: cuts a long score into sections for drawing
- `omr/`: Audiveris for the browser. `reader.js` runs it in a worker, `pages/` reads one page at a time (the server uses it too), `words/` reads text, `patch/` holds the changed source, and `build.sh` rebuilds `jars/`
- `js/midi-out.js`: saves MIDI
- `js/app.js`: the page
- `server/server.py`: serves the site and runs Audiveris
- `js/sample.js`: the piece shown on a first visit

## Limits

Notes read from a PDF need checking. In tests against known scores, clean piano, duet and five-part PDFs came out 98 to 100% right, and a dense voice and piano song about 80%. On a 213-page conductor's score of Beethoven's Third Symphony, 97% of the notes were found in the scherzo and 85% in the first movement, but only about half in the slow movement, where fast repeated string notes are printed small. That PDF was cleanly typeset; an old scan will do worse. Repeats that are missed or misread change the order of the bars. Metronome marks are often missed, and handwriting does not work. To correct a score, save it as MusicXML and edit it in MuseScore. Fermatas are not held, and ornaments other than trills and tremolos play as plain notes.

## Credits

- PDF reading: [Audiveris](https://github.com/Audiveris/audiveris), AGPL-3.0 (`omr/LICENSE`). The Docker image downloads release 5.11.0 and uses it with the faster versions of a few classes in `omr/pages`, which give the same results. The browser version in `omr/jars` is the same release with those and the changes in `omr/patch`, and includes the libraries it is released with
- Words in the browser: [Tesseract.js](https://github.com/naptha/tesseract.js), Apache-2.0, with the English data of Tesseract (`omr/words`)
- Java in the browser: built with [CheerpJ](https://cheerpj.com), loaded from its maker's servers. It is free for personal and non-commercial open-source use; business use needs a licence
- Notation: [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org), BSD-3-Clause (`lib/`)
- Sounds: FluidR3 GM, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/), via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), thinned to every third semitone (`sounds/`)
