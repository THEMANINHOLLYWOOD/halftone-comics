# The promo film

`comics-made-live.mp4` is a 27-second loop at 1920 x 1080 and 60 fps, made to
look like a screen recording. It shows a browser window on comics.inchipala.com
over a soft, out-of-focus backdrop. Three people's cursors share the page:

| From (s) | What happens |
|---|---|
| 0 | Wide shot. The empty field cycles through ideas: a dog who runs a night bakery, my grandmother's first flight, the group chat as a heist, anything. |
| 2.4 | The camera moves in. You click the field and type *a potter going blind teaches his son to see*, then press **Make**. |
| 8.4 | The camera pulls back. The idea becomes the caption, and the cover draws itself out of blocks. |
| 10.9 | The cover moves into a row of empty sheets. The camera follows pages 1 to 4 and the back cover as they appear, with Volt and Gale watching. |
| 15.9 | Close on page 2. Gale circles the last panel, presses **Redraw**, and the panel breaks into blocks and draws again. |
| 19.2 | You press **+ Page**. The back cover moves aside and page 5 draws in. |
| 22.8 | Wide shot of the whole book. |
| 24.6 | The book melts back into blocks, the idea returns to the field, and the loop starts again. |

The comic is *Sense of Sight* (No. 5), made on the site.

A 720p copy, `public/comics-made-live.mp4`, is served at
`/comics-made-live.mp4`. It was the video link previews play for the site (the
`og:video` in `app/layout.tsx`) for a day; since 8 December 2026 that is the
Pianissimo film again, `public/pianissimo-made.mp4` (`tools/share-video`).

## Make it

```bash
node tools/promo-video/capture.mjs
```

One render writes both files from the same frames: the 1080p film here and the
720p copy in `public/`. Pass `--web none` to leave the site's copy alone. Two
renders are not byte-for-byte identical, so commit a new 1080p file only when
the film has actually changed.

The script needs `playwright-core` and `ffmpeg-static`. `ffmpeg-static` is
already a dependency. For `playwright-core`, the script uses the copy npx keeps
for the Playwright MCP server; if there isn't one, run
`npm i -D playwright-core`. It films the scene at twice its size and shrinks
each frame down, which keeps edges and slow moves smooth. A full render takes a
few minutes.

To check single moments:

```bash
node tools/promo-video/capture.mjs --stills 3,9.5,17 --out /tmp/stills
```

## How it works

- `scene.html` and `scene.js` make up a page where every element is a function
  of the clock. `window.renderAt(t)` sets the whole frame for time `t` and
  nothing else animates, so the film comes out the same every time. To preview
  it, serve the folder and call `renderAt` from the console.
- The camera is a list of keyframes (`CAMERA`): where it looks and how close.
  Each cursor follows its own list of points (`PEOPLE`) and glides between them
  at a hand's pace, on a slight arc.
- The pictures come in as a mosaic. Coarse blocks pop onto the blank sheet,
  then split into finer and finer blocks until the picture is sharp. Lines of
  text decode the same way, through random letters.
- `capture.mjs` serves the folder on localhost, opens six tabs in headless
  Chrome that film different frames at the same time, then joins the frames
  into H.264 with the project's ffmpeg.

To use another comic, replace the seven sheets in `assets/` (1024 x 1536). Then
adjust `PANEL` (the panel Gale redraws, in image pixels) and the typed idea
(`TYPED`).
