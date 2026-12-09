// Every prompt the studio sends: the writer's brief that turns sources into a
// script, and the art direction for each kind of sheet.

import type { Era } from "./eras";
import { cameraLine, isDirected, pageLayout, SHOT_ANGLES, SHOT_SIZES } from "./shots";
import type { ComicScript, ScriptPage } from "./types";

/**
 * Which storytelling brief the studio writes and draws with. "v2" (the default)
 * tells the story in images: few words, poetic captions, silent panels, a
 * cinematic graphic look. "v1" is the brief every comic was made with before
 * December 2026, kept whole so it can be switched back with one variable:
 * COMIC_PROMPT_STYLE=v1.
 */
export type PromptStyle = "v1" | "v2";
export function promptStyle(): PromptStyle {
  return process.env.COMIC_PROMPT_STYLE === "v1" ? "v1" : "v2";
}

export function pageRange(
  requested: number,
  videoSeconds: number | null,
  single = false,
): { min: number; max: number } {
  // A single is a front and back cover only, until someone adds to it.
  if (single) return { min: 0, max: 0 };
  if (requested > 0) return { min: requested, max: requested };
  // Left to the story: longer videos earn more pages.
  if (videoSeconds && videoSeconds > 0) {
    const fit = Math.round(videoSeconds / 22) + 2;
    const max = Math.min(Math.max(fit, 4), 12);
    return { min: Math.max(3, max - 3), max };
  }
  // Nothing else to go on: a short book, the same size every time.
  return { min: 4, max: 4 };
}

/**
 * How a film-maker would shoot it, in plain words: the craft is borrowed, never
 * anyone's characters, titles or look. The writer picks a shot for every panel
 * (see lib/shots.ts); the page prompt hands each one to the artist.
 */
const FILM_GRAMMAR = [
  "- Direct it like a film shot on location. Every panel is one deliberate camera set-up, given in three fields:",
  "  `size`, how much the frame takes in: extreme wide (the whole place, people tiny in it), wide (whole figures with the place all around them), medium (waist up), close (one face), extreme close (one detail filling the frame: eyes, a hand, an object, a sign, a clock).",
  "  `angle`, where the camera stands: eye level; low (near the ground, looking up); high (above, looking down); overhead (straight down, like a map); over the shoulder (behind one character, looking at what they face); point of view (through a character's own eyes).",
  "  `purpose`, what the frame is for, in a few plain words: establish the place, reveal, reaction, insert, build tension, the big moment, a quiet beat, page-turn.",
  "- Open the book, and every new scene or place, on an establishing shot: an extreme wide or wide panel that shows where we are, the time of day and the weather, and makes the place feel big and real, before anyone speaks. Come back to a wide whenever the reader could lose track of where everyone is.",
  "- Never give two neighbouring panels the same `size`, and keep changing the `angle`. Cut the way a film editor cuts: wide to close, high to low, a face to the thing that face is looking at.",
  "- Use scale: a small figure against a huge place. Use silhouettes, and strong light that comes from something in the scene (street lamps, a lit sign, headlights, a window, a phone screen, fire); say in `action` where the light comes from.",
  "- Low angles when someone has the power or the moment is awesome; high angles when someone is small, lost or in danger.",
  "- Build tension with cut-aways and inserts: extreme close panels of hands, objects, signs, clocks, feet, a door handle. Most pages have at least one.",
  "- Give the biggest moment of the book room: a splash, meaning a page of one to three panels where that moment is an extreme wide or wide panel. Let a quiet panel or two breathe just before a loud one, so it lands.",
  "- End every page on a beat that makes the reader turn it: a question, a threat arriving, a reveal half seen. The last page ends on the payoff.",
  "- Panels are sized by their shot when the page is drawn: extreme wide and wide panels run the full width of the page, closer ones share a row. Choose sizes knowing that.",
  "- The camera serves the story. What the person asked for comes first: their events, their people, their places. Use this grammar to tell it well, never to replace it.",
];

/**
 * The v2 brief: what the most acclaimed modern comics do, as craft only (never
 * anyone's characters, titles or look). Images tell the story; words are rare
 * and earn their place; quiet sets up loud; a motif comes back changed.
 */
const IMAGE_FIRST = [
  "HOW THIS BOOK TELLS ITS STORY. The best modern comics tell their stories through deep, striking images and spend words like they cost money. Write this one that way: simple, beautiful, poetic.",
  "- The picture tells it. If a panel's image already says something, no word may repeat it. Never have anyone describe what we can see, explain how they feel, or recap what happened.",
  "- Silence is the default. At least half of all panels carry no words at all: no balloon, no caption, no sound effect. Most pages have a run of two or more silent panels in a row, and the book has at least one page told entirely without words.",
  "- Dialogue only when it moves the story: a choice, a reveal, a turn, a line someone will remember. At most one balloon in most panels, never more than two, each at most 10 words. People talk the way real people talk under pressure: short, indirect, leaving things unsaid. No speeches, no exposition, no characters naming each other for the reader.",
  "- Captions are rare and poetic: one inner voice for the whole book, present tense, concrete images and rhythm, never explanation. At most one caption on a page and at most 12 words; most pages have none. Never a caption that says the time, the place or what is shown: the establishing shot does that.",
  "- Sound effects only where sound matters, one word, and some of the loudest moments are silent.",
  "- One image per panel, one idea per image. Write `action` like a cinematographer: what fills the frame, where the light falls, what is in shadow, what is small and what is huge. Give each panel something to feel, not only something to see.",
  "- Choose one visual motif (an object, a colour, a shape of light, a gesture) that appears early, returns in the middle and comes back changed at the end, so the last image answers the first.",
  "- Give each scene its own colour: say in `action` the one dominant colour of the light, and keep one accent colour for what matters most in the story.",
  "- Pace like music. Slow down on feeling: spend several panels on one small moment (a look, a hand letting go, a door). Move fast through action. Put a still, wordless beat right before the biggest moment so it lands.",
  "- End on an image, not an explanation. The final panel is quiet and lets the reader feel the whole story at once.",
  "- Avoid the stock phrases of weak comics: no 'Little did they know', no 'Meanwhile', no exclamation marks in captions, no 'I can't believe…', no villain explaining the plan, no characters thinking out loud in balloons.",
];

export function scriptSystem(
  era: Era,
  range: { min: number; max: number },
  hasVideo: boolean,
  style: PromptStyle = promptStyle(),
): string {
  const v2 = style === "v2";
  const count = range.min === range.max ? `exactly ${range.min}` : `between ${range.min} and ${range.max}`;
  return [
    `You are a veteran comic book writer and editor. You turn whatever you are handed (notes, photos, documents, web pages, audio, video) into the full script for one complete, self-contained comic book issue.`,
    "",
    `The book is being made in this tradition: ${era.name} (${era.years}). ${era.blurb} Write the narration, pacing and dialogue the way books of that kind were written.`,
    "",
    "Rules for the script:",
    range.max === 0
      ? "- This is a SINGLE: write NO interior pages (`pages` is an empty list). Put the whole story into one strong cover image and its back cover, and still write the full cast."
      : `- Write ${count} interior story pages, each with 3 to 6 panels (a splash page has 1 to 3). Vary the panel count from page to page.`,
    "- Stay faithful to the source material. Use the real events, places, objects and words in it. Do not invent a different story when one is already there; heighten what is there.",
    hasVideo
      ? "- A video was supplied. Adapt the ENTIRE video from its first second to its last, in order, spread evenly across the pages; do not stop partway and do not skip its ending. Give every panel a `timestamp`: the second of the video that panel is drawn from. Timestamps must be real moments that are actually in the video and must increase through the book. Lift dialogue from what is actually said, trimmed to fit."
      : "- No video was supplied, so leave every `timestamp` out.",
    ...(hasVideo
      ? [
          "- Treat the video as footage to be re-shot as a comic, not traced. Keep its strongest camera angles, and ALSO invent angles of the very same place that the footage never shows: a high overhead looking straight down, a low angle from the ground, the reverse shot from behind the subject, an extreme close-up of a telling detail, a wide establishing view that takes in the whole setting. At least a third of the panels should be angles the footage does not have. Keep the place, the light, the weather and every person exactly as the footage shows them; only the camera moves. A panel with an invented angle still takes the `timestamp` of the moment it shows.",
        ]
      : []),
    "- When the material includes a screenplay, adapt it scene by scene in order: its scene headings become the settings, its action lines become what is drawn, and its dialogue is kept in the characters' own words, trimmed to fit. Do not rewrite its plot.",
    "- Characters: list everyone who appears. `look` is a drawing brief an artist can follow on every page: age range, build, hair, skin tone, face, and the exact clothes with colours. Use names given by the user or spoken in the source; if a real person is unnamed, give them a short descriptive nickname instead of guessing a name." +
      (hasVideo ? " For each character give the `timestamp` where they are seen most clearly, facing the camera." : ""),
    ...FILM_GRAMMAR,
    v2
      ? "- Each panel's `action` is what is drawn, in two or three concrete sentences that name who is in it, where they are in the frame, what of the place is seen around them, and where the light comes from."
      : "- Each panel's `action` is what is drawn, in one or two concrete sentences that name who is in it, where they are in the frame and what of the place is seen around them.",
    ...(v2
      ? IMAGE_FIRST
      : [
          "- Dialogue is short enough to letter: at most two balloons per panel, at most 14 words per balloon. Captions at most 16 words. Sound effects one word. Many panels should have no caption at all.",
        ]),
    v2
      ? "- `title` is the masthead: 1 to 4 words in capitals, evocative rather than loud. `tagline` is a cover line of at most 6 words that makes the reader curious. `logline` is one sentence."
      : "- `title` is the masthead: 1 to 4 punchy words in capitals. `tagline` is a cover line of at most 8 words. `logline` is one sentence.",
    "- `setting` is the world of the story as an artist needs it: the place, its architecture and layout, the time of day, the season, the weather and the light.",
    "- When researched background on a real place or event is given, treat it as true and use it: stage the scenes in what is really there, so someone who knows the place would recognise it. Describe shops and businesses by what they are, never by brand name. Never quote the background or mention that anything was looked up.",
    v2
      ? "- `cover.concept` describes one single iconic image, not a collage and not a panel grid: a bold graphic idea a reader remembers, built on a strong silhouette, scale and negative space, with the place seen around the figures. Say how wide the view is and where the camera stands. `cover.blurb` is at most 4 words, or empty."
      : "- `cover.concept` describes one single iconic image, not a collage and not a panel grid: say how wide the view is and where the camera stands, and let the place be seen behind the figures. `cover.blurb` is a cover blurb of at most 6 words.",
    `- \`back.concept\` describes the back cover. For this kind of book that is: ${era.back}`,
    v2
      ? "- Tell it with the craft of the most acclaimed modern comics: a hook in the first image, rising stakes, quiet beats that set up loud ones, one or two big splash moments and a payoff that lands in a picture. Every page is story: no advertisements, product plugs or promotional pages anywhere, and `back.concept` is story too."
      : "- Tell it with the storytelling craft of the greatest comics ever made: a strong hook, rising stakes, cinematic beats, big splash moments and a payoff. Every page is story: no advertisements, product plugs or promotional pages anywhere, and `back.concept` is story too.",
    "- Keep it suitable for a general audience. No real brand logos and no existing comic characters.",
  ].join("\n");
}

/** A title someone typed: one tidy line, or nothing. */
export function cleanTitle(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const tidy = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return tidy || undefined;
}

/**
 * `research` is background on the real places and events the idea names (see
 * lib/research.ts): facts for the writer, never shown to readers.
 */
export function scriptRequest(prompt: string, notes: string[], title?: string, layout = "", research = ""): string {
  return [
    title ? `The title is fixed: "${title}". Use it exactly as \`title\`.\n` : "",
    prompt.trim()
      ? `What the person asked for:\n${prompt.trim()}`
      : layout
        ? "The person gave no written story: build one out of their layout below and the material above."
        : "The person gave no written direction: make the best comic you can out of the material above. If there is nothing above but a title, invent the story that title promises.",
    layout ? `\n${layout}` : "",
    research ? `\n${research}` : "",
    notes.length ? `\nNotes about the material:\n- ${notes.join("\n- ")}` : "",
    "\nWrite the script now.",
  ].join("\n");
}

/** Asking for more pages of a comic that already exists. */
export function continuationRequest(script: ComicScript, prompt: string, notes: string[], research = ""): string {
  const so = script.pages.map((page, i) => `Page ${i + 1}: ${page.summary}`).join("\n");
  return [
    `This comic already exists: "${script.title}". ${script.logline}`,
    script.tagline ? `Cover line: ${script.tagline}` : "",
    `Its cover shows: ${script.cover.concept}`,
    so ? `The pages so far:\n${so}` : "It has no interior pages yet: it is a single, a cover and a back cover.",
    "",
    "The person wants more of this book. Anything shown above is new material they added for it. Write the NEW interior pages that continue this same comic: same title, same characters (add new ones only if the story or the material brings them), same world and tone, picking up where it left off and ending on a satisfying beat before the back cover.",
    prompt.trim()
      ? `What the person asked for next:\n${prompt.trim()}`
      : "The person gave no direction for these pages: carry the story on from where it stops, raise the stakes, and land a new payoff.",
    research,
    notes.length ? `Notes about the material:\n- ${notes.join("\n- ")}` : "",
    "\nWrite the new pages now.",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function scriptSchema(range: { min: number; max: number }, hasVideo: boolean) {
  const str = { type: "string" };
  const stamp = hasVideo ? { timestamp: { type: "number" } } : {};
  return {
    type: "object",
    properties: {
      title: str,
      tagline: str,
      logline: str,
      setting: str,
      characters: {
        type: "array",
        items: {
          type: "object",
          properties: { name: str, look: str, ...stamp },
          required: ["name", "look"],
        },
      },
      cover: {
        type: "object",
        properties: { concept: str, blurb: str },
        required: ["concept", "blurb"],
      },
      pages: {
        type: "array",
        minItems: range.min,
        maxItems: range.max,
        items: {
          type: "object",
          properties: {
            summary: str,
            panels: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  size: { type: "string", enum: [...SHOT_SIZES] },
                  angle: { type: "string", enum: [...SHOT_ANGLES] },
                  purpose: str,
                  action: str,
                  dialogue: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: { speaker: str, text: str },
                      required: ["speaker", "text"],
                    },
                  },
                  caption: str,
                  sfx: str,
                  ...stamp,
                },
                required: ["size", "angle", "purpose", "action", "dialogue", ...(hasVideo ? ["timestamp"] : [])],
              },
            },
          },
          required: ["summary", "panels"],
        },
      },
      back: { type: "object", properties: { concept: str }, required: ["concept"] },
    },
    required: ["title", "tagline", "logline", "setting", "characters", "cover", "pages", "back"],
  };
}

// ---- art direction --------------------------------------------------------

const FLAT_SCAN =
  "The image is a flat, straight-on scan of the printed sheet itself: the artwork fills the whole frame to the edges of the paper. No mock-up, no perspective, no hands, no desk, no shadow around it, no frame, no border outside the paper.";

/** The bar every drawing is held to: the craft of the greatest comic art ever made, never a static stock image. */
const DYNAMIC_V1 =
  "Draw it at the level of the greatest comic book art of all time: bold, dynamic, cinematic compositions; dramatic camera angles and foreshortening; expressive anatomy and acting; strong silhouettes; confident spotting of blacks and dramatic light; real sense of motion and impact; every image a showpiece. Never stiff stock poses, never generic clip-art, never an advertisement, product shot or promotional layout.";

/** v2: the same bar, aimed at the graphic, cinematic look of the most acclaimed modern comics. */
const DYNAMIC_V2 =
  "Draw it at the level of the most acclaimed modern comic art: every panel composed like a film still or a gallery print. Bold graphic shapes and strong silhouettes, deep blacks and real negative space, dramatic light that comes from something in the scene, scale that makes people small against the world or huge in a close-up. A restrained palette: each scene ruled by one colour of light, with one accent colour for what matters. Textured, confident ink and brushwork with life in the line, faces that act with the eyes, motion you can feel. Silent panels are drawn to be read slowly: give them atmosphere and space. Never the generic look of an AI image: no glossy plastic rendering, no airbrushed sameness, no cluttered over-detail, no stiff stock poses, no clip-art, no advertisement or product shot.";

/** The art bar for a style. */
export function dynamic(style: PromptStyle = promptStyle()): string {
  return style === "v1" ? DYNAMIC_V1 : DYNAMIC_V2;
}

/** v2 pages: nothing lettered that the script did not give, and silent panels left silent. */
const QUIET =
  "WORDS: letter only the balloons, captions and sound effects listed below, exactly as written. A panel with none listed is silent: draw it with no text at all, and let the picture carry it. Keep balloons small and placed where they cover no faces or key action.";

const TEXT_RULES =
  "Spell every word exactly as written here and letter nothing else: no extra captions, no artist signature, no watermark, no credits, no real company names or logos.";

/** These books have no publisher. Said plainly, because cover furniture invites an image model to invent one. */
export const NO_PUBLISHER =
  "NO PUBLISHER: this book has no publisher. Do not letter any publisher, imprint, studio or company name, initials, logo or slogan anywhere, real or invented. Where a book of this kind would carry a publisher's mark, leave plain colour or let the art run through.";

/** Pages whose panels carry chosen shots: the artist composes each one as written. */
const CAMERA =
  "CAMERA: each panel below begins with its shot. Compose it exactly so: the size and the angle are instructions, not suggestions. A wide shot is really wide, with small figures in a big, deep, detailed place; a close shot is really close. No two neighbouring panels may be framed alike. Light every panel from something in the scene, use silhouette and deep shadow where they tell the story, and let a quiet panel be still.";

function cast(script: ComicScript): string {
  return script.characters.map((c) => `- ${c.name}: ${c.look}`).join("\n");
}

export function referenceNote(hasLikeness: boolean, hasScene: boolean, hasAnchor: boolean, hasPlaced = false, hasPlace = false): string {
  const lines: string[] = [];
  if (hasAnchor) {
    lines.push(
      "The reference labelled COVER is the finished front cover of this same comic. Match its drawing style, line weight, palette, printing texture and character designs exactly, so this sheet clearly belongs to the same book.",
    );
  }
  if (hasLikeness) {
    lines.push(
      "References labelled LIKENESS show the real people and things in this story. Keep each person recognisable (face shape, hair, build, clothes) but redraw them completely in the comic's style.",
    );
  }
  if (hasScene) {
    lines.push(
      "References labelled SCENE are stills of the real moments behind the panels. Use them for staging, setting, props and wardrobe.",
    );
  }
  if (hasPlaced) {
    lines.push(
      "References labelled PLACED are photos the maker chose for this very sheet. Build the sheet around them: the people, place, objects and moment in them are what it shows, composed the way the photo is, redrawn completely in the comic's style.",
    );
  }
  if (hasPlace) {
    lines.push(
      "References labelled PLACE are real photographs of the real place this story happens in. Take the place from them (its buildings, streets, street furniture, lights and signature sights) so someone who knows it would recognise it, redrawn completely in the comic's style. Do not copy any people, vehicles, shop names or logos in them. The time of day, weather and season come from the script, not from the photograph.",
    );
  }
  if (hasLikeness || hasScene || hasPlaced || hasPlace) {
    lines.push("Never paste, trace or collage a photograph into the art: everything is drawn.");
  }
  return lines.join(" ");
}

/** `place` (here and below): what a real place in the story looks like, in plain words; see `placeNote` in lib/research.ts. */
export function coverPrompt(script: ComicScript, era: Era, issue: number, refs: string, place = ""): string {
  return [
    `Draw the FRONT COVER of a comic book. Portrait, 2:3. ${FLAT_SCAN}`,
    "",
    `STYLE: ${era.art}`,
    `PRINTING: ${era.print}`,
    "",
    `COVER DESIGN: ${era.cover}`,
    `- Masthead title, large and perfectly legible: "${script.title}"`,
    `- Issue number: "#${issue}"`,
    script.cover.blurb ? `- One cover blurb, only if this kind of cover carries one: "${script.cover.blurb}"` : "",
    NO_PUBLISHER,
    "",
    `COVER IMAGE: ${script.cover.concept}`,
    dynamic(),
    `The story: ${script.logline} Setting: ${script.setting}`,
    place,
    "",
    "CHARACTERS:",
    cast(script),
    "",
    refs,
    TEXT_RULES,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function pagePrompt(
  script: ComicScript,
  page: ScriptPage,
  number: number,
  era: Era,
  refs: string,
  place = "",
): string {
  const panels = page.panels.map((panel, i) => {
    // The shot leads, so the artist frames the panel before filling it.
    const lines = [`PANEL ${i + 1} — ${[cameraLine(panel), panel.action].filter(Boolean).join(" ")}`];
    for (const line of panel.dialogue ?? []) {
      if (line.text?.trim()) lines.push(`  Balloon, ${line.speaker}: "${line.text.trim()}"`);
    }
    if (panel.caption?.trim()) lines.push(`  Caption box: "${panel.caption.trim()}"`);
    if (panel.sfx?.trim()) lines.push(`  Sound effect: "${panel.sfx.trim()}"`);
    return lines.join("\n");
  });

  return [
    `Draw ONE complete interior page of a comic book: page ${number} of "${script.title}". Portrait, 2:3. ${FLAT_SCAN}`,
    "",
    `STYLE: ${era.art}`,
    `PRINTING: ${era.print}`,
    `LETTERING: ${era.lettering}`,
    ...(promptStyle() === "v2" ? [QUIET] : []),
    "",
    dynamic(),
    ...(page.panels.some(isDirected) ? [CAMERA] : []),
    `LAYOUT: ${pageLayout(page.panels)} Clean even gutters between panels and a paper margin around the page. Draw exactly these panels, in this order:`,
    "",
    panels.join("\n\n"),
    "",
    `Setting: ${script.setting}`,
    ...(place ? [place] : []),
    "CHARACTERS (draw them the same way in every panel):",
    cast(script),
    "",
    refs,
    `Every balloon's tail points at its speaker. ${TEXT_RULES}`,
  ].join("\n");
}

export function backPrompt(script: ComicScript, era: Era, refs: string, place = ""): string {
  return [
    `Draw the BACK COVER of the comic book "${script.title}". Portrait, 2:3. ${FLAT_SCAN}`,
    "",
    `STYLE: ${era.art}`,
    `PRINTING: ${era.print}`,
    "",
    "WHAT IT SHOWS: the same moment as the front cover, seen from the opposite side, as if the reader walked around the scene: the same characters from behind or from the far side, the same place, light and weather, what was behind the front cover's viewpoint now in view. Together the front and back covers read as one continuous wraparound scene.",
    `Front cover image, for reference: ${script.cover.concept}`,
    dynamic(),
    `Extra detail for the back: ${script.back.concept}`,
    `It belongs to the world of this story: ${script.logline}`,
    ...(place ? [place] : []),
    `${era.back} Keep the back-cover furniture small so the scene carries it.`,
    NO_PUBLISHER,
    "",
    refs,
    "Keep any text short and perfectly legible. No real company names or logos, no watermark, no signature.",
  ].join("\n");
}

/** One wide promotional piece for the comic's share link. */
export function sharePrompt(script: ComicScript, era: Era, issue: number, place = ""): string {
  return [
    `Draw a wide LANDSCAPE promotional banner, 3:2, for the comic book "${script.title}" #${issue}, as if it were a poster on a comic shop wall announcing the issue. ${FLAT_SCAN}`,
    "",
    `STYLE: ${era.art}`,
    `PRINTING: ${era.print}`,
    "",
    dynamic(),
    "COMPOSITION: the hero moment of this story staged wide and cinematic, characters large on the left two thirds, matching the attached front cover exactly (same characters, costumes, colours and drawing style). Leave calm space on the right third for the title.",
    `- The title, huge and perfectly legible, in the same masthead lettering as the cover: "${script.title}"`,
    script.tagline ? `- One short line under it: "${script.tagline}"` : "",
    NO_PUBLISHER,
    "",
    `The story: ${script.logline} Setting: ${script.setting}`,
    place,
    "CHARACTERS:",
    cast(script),
    "",
    "Nothing important within 6% of any edge: the image will be cropped slightly. No real company names or logos, no watermark, no signature.",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/** Redrawing an existing page with one change, optionally pointed at with red marks. */
export function editPrompt(base: string, change: string, hasMarks: boolean): string {
  return [
    "This is a REVISION of a page that is already drawn. The reference labelled CURRENT is the page as it is now.",
    `Make this change: ${change.trim()}`,
    hasMarks
      ? "The reference labelled MARKED is the same page with red loops and rings drawn around exactly what to change. Change only what is inside those marks, and never draw the red marks themselves."
      : "",
    "Keep everything else exactly as it is: the same layout, panels, characters, lettering, colours and drawing style.",
    "",
    "The original brief for this page, for reference:",
    base,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

