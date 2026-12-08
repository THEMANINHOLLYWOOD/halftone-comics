# The share video

`public/pianissimo-made.mp4` shows one cursor making the PIANISSIMO cover the
way a person would: pencils, then inks, then colour. It is the video link
previews play for the site (the `og:video` in `app/layout.tsx`), and it is a
seamless loop: 32 seconds, 1280 x 720, 60 frames a second, with sound.

Two earlier films are still served, so previews that saved their addresses
keep playing: `public/pianissimo-loop.mp4` (the first version of this film,
the `og:video` until 7 December 2026) and `public/comics-made-live.mp4` (the
promo film from `tools/promo-video`, the `og:video` for the day after).

## Make it

```bash
python3 tools/share-video/make.py
```

That needs Python 3 with `numpy` and `Pillow`, and the project's own ffmpeg
(`ffmpeg-static`, already a dependency). It takes a couple of minutes and uses
several processor cores (`--jobs 12`). While it works it keeps its parts in
`public/pianissimo-made.parts/` (git-ignored, removed when it finishes unless
you pass `--keep`). To look at single moments first:

```bash
python3 tools/share-video/make.py --stills 3,10,22,30 --out /tmp/stills
```

## Check it

```bash
python3 tools/share-video/check.py                               # the plan
python3 tools/share-video/check.py public/pianissimo-made.mp4 \
  --sheet /tmp/sheet.png --stills /tmp/jumps                     # and the film
```

`check.py` measures what "smooth" means here. From the plan: the cursor's and
the camera's speed and acceleration on every frame, and both either side of the
loop's join. From the film: that every frame is there and none is repeated, how
much the picture changes from each frame to the next, the five biggest changes,
and how the last frame compares with the first. From the sound: that the last
samples run into the first. `--sheet` writes one frame a second, `--stills` the
frames around the biggest changes, `--table` the whole frame-by-frame table.

## What happens in it

| From (s) | What the cursor does |
|---|---|
| 0.0 | Drifts in beside a blank page. |
| 1.2 | **Pencils**: four big shapes first (the head, the line of the shoulders and arms, the cone of light, the title), then the main lines roughed in around it as it goes over the page, in blue. |
| 8.6 | **Inks**: the pianist first (head, shirt, hands, keys), then the woman in the doorway, the burst, the lamp, the lettering. The pen follows the long contours; the short strokes around it are put down in its wake, each along its own length. The pencil under an area is rubbed out once it is inked. |
| 19.8 | **Washes**: five broad brush strokes, to and fro down the page, lay the flat colours in. |
| 25.6 | **Glazes**: one long S back up the page brings the rendering and the print up. |
| 28.0 | Draws away from the finished page, back to where it began. |
| 29.95 | The page clears the way it was made, backwards: the rendering goes, then the colour, then the ink. |
| 31.7 | Blank paper. At 32.0 the film is where it started, and comes round. |

The camera stays wide for the pencils, moves in close and follows the pen for
the inks, and eases back out for the colour. It never cuts. Once the whole page
is back in view it comes to rest, and it is at rest over the finished page and
across the loop's join.

## Why it loops without a seam

- The cursor's whole path is one line with no corner or stop in it. It slows
  into the end of a stroke, swings through the air to the next, and lands
  already moving the way that stroke goes. The path ends where it began, at the
  same speed, and the film's first frame is at its slowest point, beside the
  sheet.
- The camera's path is laid out and then smoothed in time, round the loop, so
  its position, speed and acceleration are continuous everywhere, the join
  included.
- The page is blank either side of the join: it clears before the end rather
  than being cut away.
- The sound is exactly as long as the picture (1,536,000 samples for 1,920
  frames), its textures repeat over that length, and a note still ringing at
  the end rings on at the start.
- The film has 1,920 frames, each rendered at its own time; none is a copy of
  its neighbour.

## How it works

- `prep.py` takes the printed cover apart: the ink (dark line work), the
  colour under it, and flat colours. It thins the ink to centre lines, traces
  them into strokes, and joins strokes that run on through a crossing.
- `plan.py` decides where the cursor goes and when every mark appears. A pass
  is given as many strokes as fit at a hand's pace (`DRAW_SPEED`, `AIR_SPEED`,
  in pixels a second as seen on the finished frame; `TURN` is how hard the hand
  may be pulled round a bend), which is what keeps the cursor calm. The result
  is the cursor's path and a set of time maps: for every pixel, the moment it
  appears.
- `make.py` renders each frame by comparing those maps with the clock, moves
  the camera, draws the cursor (placed to a fraction of a pixel, so slow
  movement does not step), and encodes the film: H.264, 4:2:0, BT.709, the
  index at the front. Key frames are put only on the first frame and where the
  whole picture is moving, because over a still page each one shows as a faint
  pulse. The blank page either side of the loop's join is encoded more finely
  than the rest (`JOIN_QP`), so the last frame and the first come out alike.
  `CRF` sets the quality of everything else; the file should stay under about
  12 MB.
- `sound.py` synthesises the sound from the cursor's own movement (pencil,
  pen and brush textures, a few soft piano notes). There are no samples.
- `check.py` measures the result (see above).

To change the length, change `FRAMES` in `plan.py` (keep it a multiple of 32,
so the sound is a whole number of AAC frames) and the `T_...` times under it.

To use another page, replace `pianissimo-cover.png` (1024 x 1536) and adjust
the areas in `plan.py` (`ZONES`, `INK_ORDER`, `CONSTRUCTION`), which describe
this cover's composition.
