# The two-models film

`one-story-two-models.mp4` is a 15-second loop at 1920 x 1080 and 60 fps, made
for X. It shows the **Drawn by** choice in the creator: pick **Both** and the
same story is drawn by OpenAI and by Google at the same time, side by side.
Three people's cursors share the wall. The last frame runs into the first.

| From (s) | What happens |
|---|---|
| 0 | The wall: *One story. Two models.* and two empty places, OpenAI (GPT Image 2.6 Sunburst) and Google (Nano Banana 3). |
| 1.1 | You press **+**. The creator opens and the camera moves in. |
| 2.0 | You type the title, *The Last Lighthouse*, and the story. |
| 4.2 | You choose **Both**. The note under the pills and the button change: **Make 2 comics**. |
| 5.0 | You press it. The creator drops away and two blank sheets come up. |
| 6.1 | Both covers draw themselves in halftone dots, each with its screen turned its own way. Google is ready first, then OpenAI. |
| 9.9 | Volt and Gale each turn their copy to page 1. |
| 10.6 | The camera moves in. Each rings the same panel, the storm cloud in the teacup, in their own copy. |
| 12.2 | The camera pulls back, the pages go back to dots, and the headline returns. |

The pages are real: both models drew *The Last Lighthouse* from the same
one-page story on this Mac on 8 December 2026, and the cover and page 1 of each
are in `assets/`. Google did finish first in that run.

## Make it

```bash
node tools/models-video/capture.mjs
```

It needs `playwright-core` and `ffmpeg-static`. `ffmpeg-static` is already a
dependency. For `playwright-core` the script uses the copy npx keeps for the
Playwright MCP server; if there isn't one, run `npm i -D playwright-core`. A
full render takes a couple of minutes. Two renders are not byte-for-byte identical,
so commit a new film only when it has actually changed.

To check single moments:

```bash
node tools/models-video/capture.mjs --stills 0,4.4,7.3,11.5 --out /tmp/stills
```

Every run also writes `cues.json`, the moments the sound is hung on.

## Sound

Every sound is made by ElevenLabs from a line of text (`SOUNDS` in
`sound.mjs`): a quiet bed, a click, the creator sliding in, typing, a pop for
**Both**, a low press for **Make**, paper landing, the patter of dots, a desk
bell, a page turn, a marker, and grains blowing away. Twelve sounds, 30
seconds of audio, about 1,200 ElevenLabs credits.

Put the key in `.env.local` (it is not in this project's Vercel settings):

```bash
printf 'ELEVENLABS_API_KEY=%s\n' "$(pbpaste)" >> .env.local
```

Then:

```bash
node tools/models-video/sound.mjs
```

That makes the sounds into `sound/raw/`, mixes them into `sound/mix.wav`, and
puts the mix on the film without rendering it again. Sounds already in
`sound/raw/` are kept, so a second run costs nothing. Other ways to run it:

```bash
node tools/models-video/sound.mjs --list
```

```bash
node tools/models-video/sound.mjs --fresh bell,turn
```

```bash
node tools/models-video/sound.mjs --mix
```

`--list` shows each sound's text and cost and makes nothing. `--fresh` asks for
new takes of the sounds named (or `all`). `--mix` mixes what is there without
calling ElevenLabs, for when only levels or timings in `places()` changed.

How the mix is put together:

- Each sound is trimmed to where it actually starts, so it lands on its cue,
  then set to its own level whatever level ElevenLabs returned it at.
- OpenAI's sheet is on the left and Google's on the right, and so are their
  sounds. The two bells are a fifth apart; the second finishes the first.
- The bed is asked for longer than the film. What runs past 15 seconds is
  faded in over the start, so the loop has no join. Every other sound has
  ended by 14.2 seconds, so nothing is cut at the join.
- The whole mix is brought to about -16 LUFS with a limiter at -1.5 dB, and
  written as 48 kHz stereo, exactly 15 seconds.

The committed film has this sound on it, made from the takes in `sound/raw/`.
Remixing them (`--mix`) needs no key and costs nothing.

## How it works

- `scene.html` and `scene.js` make up a page where every element is a function
  of the clock. `window.renderAt(t)` sets the whole frame for time `t` and
  nothing else animates, so the film comes out the same every time.
  `capture.mjs` photographs each frame at twice its size in headless Chrome and
  shrinks it down.
- The creator is the real one's markup and measurements, shown a little larger.
- The camera is a list of keyframes (`CAMERA`). Each cursor follows its own
  list of points and glides between them on a slight arc.
- A page arrives as a screen of dots that grow until they close, swept across
  the sheet. OpenAI's screen is turned 22 degrees one way and Google's the
  other. A page turn brings the next page in the same way, and the end of the
  film runs it backwards.
