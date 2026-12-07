# The share video

`public/pianissimo-loop.mp4` shows one cursor making the PIANISSIMO cover the
way a person would, and loops. It was the video link previews play for the
site until 7 December 2026, when the promo film (`tools/promo-video`) took its
place as the `og:video` in `app/layout.tsx`. The file is still served at
`/pianissimo-loop.mp4`, so previews that saved the old address keep playing.

## Make it

```bash
python3 tools/share-video/make.py
```

That needs Python 3 with `numpy` and `Pillow`, and the project's own ffmpeg
(`ffmpeg-static`, already a dependency). It takes a few minutes and uses
several processor cores (`--jobs 8`). To look at single moments first:

```bash
python3 tools/share-video/make.py --stills 3,10,22,30 --out /tmp/stills
```

## What happens in it

| From (s) | What the cursor does |
|---|---|
| 0.0 | Waits beside a blank page. |
| 0.8 | **Pencils**: five big shapes first (the head, the arms, the hands on the keys, the light, the title), then the main lines roughed in, in blue. |
| 7.2 | **Inks**: the pianist first (head, shirt, hands, keys), then the woman in the doorway, the lamp, the lettering, the background. The pen follows the long contours; the short strokes around it are put down in its wake, each along its own length. The pencil under an area is rubbed out once it is inked. |
| 19.2 | **Washes**: seven broad brush strokes down the page lay the flat colours in. |
| 26.4 | **Glazes**: one long S back up the page brings the rendering and the print up. |
| 28.8 | Rests beside the finished page. |
| 31.6 | The page is lifted away; a fresh sheet is underneath, and the loop comes round. |

The camera stays wide for the pencils, moves in close and follows the pen for
the inks, and eases back out for the colour. It never cuts.

## How it works

- `prep.py` takes the printed cover apart: the ink (dark line work), the
  colour under it, and flat colours. It thins the ink to centre lines, traces
  them into strokes, and joins strokes that run on through a crossing.
- `plan.py` decides where the cursor goes and when every mark appears. A pass
  is given as many strokes as fit at a hand's pace (`DRAW_SPEED`, `AIR_SPEED`,
  in pixels a second as seen on the finished frame), which is what keeps the
  cursor calm. The result is a set of time maps: for every pixel, the moment it
  appears.
- `make.py` renders each frame by comparing those maps with the clock, moves
  the camera, draws the cursor, and encodes the film.
- `sound.py` synthesises the sound from the cursor's own movement (pencil,
  pen and brush textures, a few soft piano notes). There are no samples.

To use another page, replace `pianissimo-cover.png` (1024 x 1536) and adjust
the areas in `plan.py` (`ZONES`, `INK_ORDER`, `CONSTRUCTION`), which describe
this cover's composition.
