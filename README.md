# Score player

A static website that plays a music score at the tempo you choose. Open a MusicXML (`.musicxml`, `.xml`, `.mxl`) or MIDI file and hear every instrument while a line follows the notation.

Set the tempo in beats per minute, by tapping, as a share of the written speed, or by how long the piece should last. Instruments can be muted, soloed, hidden or given another sound. There are bar loops, a metronome and a count-in.

## Run it

Open `index.html` in a browser, or upload the folder to any web host. There is no build step and no server code.

## Files

- `js/musicxml.js`, `js/midi.js`: read a file into the score model
- `js/timeline.js`: repeats, endings, D.C., D.S. and coda
- `js/player.js`, `js/sampler.js`: scheduling and sound
- `js/app.js`: the page
- `js/sample.js`: the piece shown on a first visit

## Limits

PDFs, scans and photos must first be converted to MusicXML with a music scanner such as Audiveris. Fermatas are not held, and ornaments other than trills and tremolos play as plain notes.

## Credits

- Notation: [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org), BSD-3-Clause (`lib/`)
- Sounds: FluidR3 GM, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/), via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), thinned to every third semitone (`sounds/`)
