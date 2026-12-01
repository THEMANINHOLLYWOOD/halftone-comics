# halftone — make a comic book

Turn photos, videos, links and notes into comic books drawn in the style of any
era. Every comic is kept as a set of sheets you can pick up, bend and flip.

## Run it

```bash
npm install
cp .env.example .env.local   # then put your Gemini key in it
npm run dev
```

Open http://localhost:3000. Without a key the shelf still works; drawing does not.
Locally, comics are kept as files in `library/`.

## Live site

Deployed on Vercel as the project `andres-comics-studio`, served at
https://comics.inchipala.com. Comics live in the private Vercel Blob store
`andres-comics-private`. Deploy changes with:

```bash
vercel deploy --prod
```

Production settings are the project's environment variables: `GEMINI_API_KEY`,
`OPENAI_API_KEY`, `STUDIO_PASSCODE` (asked for only when removing a comic;
anyone can make and redraw), `COMIC_SECRET`, and the Blob store's connection.

## Artists (image models)

Every comic is drawn by one artist. The admin can pick it in the creator, and
redraw any sheet with a different one from the editor, to compare. The curated
list lives in `lib/artists.ts`; any other AI Gateway image model can be typed in
by id. Each sheet records which model drew it.

| Route | Used for | Billing |
| --- | --- | --- |
| `OPENAI_API_KEY` | OpenAI GPT Image models | your OpenAI account |
| `GEMINI_API_KEY` | Google Nano Banana models, when the key's project has billing | Google |
| Vercel AI Gateway | everything else (FLUX, Seedream, MiniMax, Grok, Recraft…), and a fallback | AI Gateway credits (most image models need paid credits) |

## Making one

**+** opens the creator. Nothing starts until **Make comic** is pressed.

- A title and the story, at whatever length. Either one is enough, and so is a
  single photo: with nothing else said, the book is a cover, four pages and a
  back cover. (A video left to itself gets pages to fit its length.)
- Photos, video, files and links. Drop them anywhere on the page.
- **The book**: a board with one card per sheet. Drag a photo onto a card (or
  tap the photo, then the card) to have that sheet drawn from it, and write
  under a card what happens there. Add, remove and reorder pages. Sheets left
  empty are the writer's to fill so the story flows.

The board's rules are in `lib/compose.ts`; how a layout reaches the writer and
the artist is in `lib/plan.ts`.

## Changing one

**Edit** on any comic made here opens the editor on the page in view. Anyone
with the comic's link can use it, and everyone looking at the comic sees the
change as it happens.

- **Redraw**: a new take on the same page.
- **Change the drawing**: say what should change; circle or tap the spot on the
  page to point at it.
- **Words**: every panel's balloons, caption, sound effect and what is drawn,
  and on the cover the title and cover line. Changing words revises the page as
  drawn (the art stays); adding or removing a panel draws the page afresh.
- **Draw it from a photo**: build the page around up to three photos.
- **Keep the story going**: add one to four pages at the end, from a note,
  photos, or nothing at all.
- **Remove this page**. Removing a whole comic still asks for the passcode.

Edits are put into words for the artist in `lib/edits.ts`. Pages are numbered by
their place in the book, never by their id (`lib/pages.ts`), so ids are never
reused and a removed page's files cannot resurface under another page.

## The shelf

Clearing the shelf hides comics without deleting anything: `SHELF_STARTS` in
`lib/shelf.ts` is the moment it was last cleared, and comics made before it are
left off the shelf. Their records and drawings stay in storage and their own
links (`/c/<id>`) still open them. Set it to `""` to put everything back.

## How a comic gets made

Generation runs as a chain of short background steps (each one well inside
Vercel's 5-minute function limit), handing off to a fresh run when time is short.

1. **Read** — everything dropped into the composer is handed to Gemini: photos,
   video and audio (through the Files API), PDFs and office documents, text
   files, web pages, YouTube links. On Vercel, files upload straight from the
   browser to Blob, so videos of any length up to 2 GB work.
2. **Script** — one structured script for the whole book: cast, cover, pages,
   panels, dialogue. For a video, every panel carries the timestamp it is drawn
   from, and the script must cover the video start to finish.
3. **Stills** — ffmpeg pulls a frame for each cast member and for the key
   moments of each page.
4. **Draw** — the cover first, then every page and the back cover a few at a
   time, each given the cover (to match its style), the cast stills and that
   page's scene stills, with the chosen artist (see `lib/draw.ts`).

Era presets live in `lib/eras.ts`. Each describes the drawing, colouring,
lettering, printing and cover furniture of a period, so pages come back looking
like scans of a real book from that time.

## Where things are

| Path | What |
| --- | --- |
| `lib/storage.ts` | Blob on Vercel, `library/` locally; same paths in both |
| `comics/<id>/` (in storage) | One folder per comic: `comic.json` plus each sheet at 4 sizes |
| `trash/` (in storage) | Records of comics you removed |
| `lib/pipeline.ts` | Sources → script → stills → sheets; edits, added and removed pages |
| `components/Composer.tsx` | The creator: title, story, photos, the board |
| `components/EditPanel.tsx` | The editor for one page of a finished comic |
| `lib/gemini.ts` | The only file that talks to the model |
| `lib/prompts.ts` | The writer's brief and the art direction |
| `lib/stage/` | The WebGL stage: paper, bending, flipping |

## Keys on the stage

`←` `→` turn · `space` flip · `enter` read · `v` view full size · `esc` back · `g` index · `n` new comic

On a phone: drag the sheet to bend and flip it, use the arrows to move along,
and **View** to read a page full size (double-tap to zoom).
