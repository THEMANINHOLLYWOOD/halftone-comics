import { expect, test } from "vitest";
import {
  findPlacePhotos,
  pickGeocode,
  pickPhotos,
  placeLabel,
  placeRefsFor,
  PLACE_PHOTOS_PER_SHEET,
  readCandidates,
  sheetShowsPlace,
  withPlacePhotos,
  type PhotoCandidate,
} from "./places";
import type { ComicRef, ScriptPanel } from "./types";

// What Nominatim really answers for "One Loudoun, Ashburn, Virginia" (trimmed).
const NOMINATIM = [
  { lat: "39.0660336", lon: "-77.4772179", category: "amenity", type: "school", name: "Virginia Academy", display_name: "Virginia Academy, Russell Branch Parkway, Ashburn, Virginia", importance: 0.00005 },
  { lat: "39.0540780", lon: "-77.4578618", category: "leisure", type: "park", name: "One Loudoun Central Park", display_name: "One Loudoun Central Park, Ashburn, Loudoun County, Virginia, United States", importance: 0.08 },
];

test("the place is the result that carries its name, not just the first one", () => {
  expect(pickGeocode(NOMINATIM, "One Loudoun")).toEqual({
    lat: 39.054078,
    lon: -77.4578618,
    name: "One Loudoun Central Park",
    // Where the map files it: town, county and region, without the country.
    area: ["Ashburn", "Loudoun County", "Virginia"],
  });
  // With no result naming it, the service's own best guess stands.
  expect(pickGeocode(NOMINATIM, "Russell Branch")?.name).toBe("Virginia Academy");
});

test("a place that was not found, or is somebody's home, gets nothing", () => {
  expect(pickGeocode([], "Nowhere Plaza")).toBeNull();
  expect(pickGeocode("rate limited", "One Loudoun")).toBeNull();
  expect(pickGeocode([{ lat: "x", lon: "1", name: "Bad" }], "Bad")).toBeNull();
  const home = { lat: "39.1", lon: "-77.5", category: "place", type: "house", name: "", display_name: "42, Maple Street, Ashburn" };
  expect(pickGeocode([home], "42 Maple Street")).toBeNull();
  const block = { lat: "39.1", lon: "-77.5", category: "building", type: "apartments", name: "Maple Court", display_name: "Maple Court, Ashburn" };
  expect(pickGeocode([block], "Maple Court")).toBeNull();
  // A home that merely shares the list with a public place does not hide it.
  expect(pickGeocode([home, NOMINATIM[1]], "One Loudoun")?.name).toBe("One Loudoun Central Park");
});

const photo = (over: Partial<PhotoCandidate> = {}): PhotoCandidate => ({
  title: "File:One Loudoun plaza.jpg",
  mime: "image/jpeg",
  width: 3264,
  height: 2448,
  url: "https://upload.wikimedia.org/thumb/plaza.jpg",
  page: "https://commons.wikimedia.org/wiki/File:One_Loudoun_plaza.jpg",
  description: "",
  categories: "",
  license: "CC BY-SA 4.0",
  artist: "Someone",
  ...over,
});

// The real candidates Commons returns around One Loudoun (trimmed): one is of the place.
const STORM = photo({ title: "File:2014-05-13 19 17 30 Thunderstorm developing at One Loudoun in Ashburn, Loudoun County, Virginia.jpg", description: "Thunderstorm developing at One Loudoun in Ashburn, Loudoun County, Virginia", categories: "Ashburn, Virginia|May 2014 in Virginia" });
const HIGHWAY = photo({ title: "File:2019-09-20 16 54 11 View east along Virginia State Route 7 (Harry Byrd Highway).jpg", description: "View east along Virginia State Route 7", categories: "Ashburn, Virginia" });
const CLOUDS = photo({ title: "File:2021-10-05 12 47 23 The top of a stratus cloud layer over Ashburn.jpg", categories: "Ashburn, Virginia|Aerial photographs of Virginia" });
const COAT = photo({ title: "File:Nurse lab coat.jpg", width: 2000, height: 3000, categories: "Purple and white clothing, female" });
const RECORD = photo({ title: "File:Congressional Record - 2016-06-03.pdf", mime: "application/pdf", description: "mentions One Loudoun", width: 1275, height: 1650 });

test("only photographs that name the place are kept: nearby is not enough", () => {
  const picked = pickPhotos([HIGHWAY, CLOUDS, COAT, RECORD, STORM], ["One Loudoun"], 3);
  expect(picked).toEqual([STORM]);
});

test("maps, logos, scans, drawings, portraits and tiny files are never references", () => {
  const junk = [
    photo({ title: "File:One Loudoun map.jpg" }),
    photo({ title: "File:One Loudoun logo.jpg" }),
    photo({ title: "File:One Loudoun.svg", mime: "image/svg+xml" }),
    photo({ title: "File:One Loudoun.png", mime: "image/png" }),
    photo({ title: "File:One Loudoun site plan.jpg" }),
    photo({ title: "File:One Loudoun brochure scan.jpg" }),
    photo({ title: "File:One Loudoun in oils.jpg", categories: "Paintings of Virginia" }),
    photo({ title: "File:Mayor at One Loudoun.jpg", categories: "Portrait photographs of politicians" }),
    photo({ title: "File:One Loudoun thumbnail.jpg", width: 640, height: 426 }),
    photo({ title: "File:One Loudoun flagpole.jpg", width: 900, height: 400 }),
  ];
  expect(pickPhotos(junk, ["One Loudoun"], 3)).toEqual([]);
});

test("wide landscape views of the place come first, sky and weather last, and the limit holds", () => {
  const street = photo({ title: "File:One Loudoun main street view at night.jpg", width: 4000, height: 2250 });
  const tall = photo({ title: "File:One Loudoun clock tower.jpg", width: 2000, height: 3000 });
  const inCategory = photo({ title: "File:Plaza fountain.jpg", categories: "One Loudoun|Fountains in Virginia" });
  const described = photo({ title: "File:Evening crowd.jpg", description: "The plaza at One Loudoun on a summer evening" });
  const picked = pickPhotos([STORM, tall, described, inCategory, street], ["One Loudoun"], 3);
  expect(picked.map((p) => p.title)).toEqual([street.title, inCategory.title, tall.title]);
  expect(pickPhotos([STORM, tall, street], ["One Loudoun"], 1)).toEqual([street]);
  expect(pickPhotos([STORM, tall, street], ["One Loudoun"], 0)).toEqual([]);
  // The name as the map knows it counts too, and accents and case do not matter.
  expect(pickPhotos([photo({ title: "File:CLOUD GATE, Chicago.jpg" })], ["The Bean", "Cloud Gate"], 3)).toHaveLength(1);
  expect(pickPhotos([photo({ title: "File:Sacre-Coeur vue.jpg" })], ["Sacré-Cœur"], 3)).toHaveLength(1);
});

test("a photo found by name alone must also be from the same part of the world", () => {
  const norway = photo({ title: "File:Kjeungskjær Lighthouse, Sør-Trøndelag, Norway.jpg" });
  const local = photo({ title: "File:Harbor Lighthouse at dusk.jpg", description: "The lighthouse in Michigan City, Indiana" });
  const nearby = photo({ title: "File:Harbor Lighthouse and pier.jpg", near: true });
  const area = ["Michigan City", "Indiana"];
  expect(pickPhotos([norway, local, nearby], ["Harbor Lighthouse", "Lighthouse"], 3, area).map((p) => p.title)).toEqual([local.title, nearby.title]);
  // A county's name inside the place's own name is not the county.
  const road = photo({ title: "File:One Loudoun Road street view, Perth.jpg" });
  expect(pickPhotos([road, STORM], ["One Loudoun"], 3, ["Ashburn", "Loudoun County", "Virginia"])).toEqual([STORM]);
  // With no area known, the name has to do.
  expect(pickPhotos([norway], ["Lighthouse"], 3)).toEqual([norway]);
  expect(pickPhotos([norway], ["Lighthouse"], 3, [])).toEqual([norway]);
});

test("the Commons answer is read into candidates, in its own order", () => {
  const answer = {
    query: {
      pages: {
        "2": { title: "File:B.jpg", index: 2, imageinfo: [{ mime: "image/jpeg", width: 100, height: 80, url: "https://upload.wikimedia.org/full-b.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:B.jpg" }] },
        "1": {
          title: "File:A.jpg",
          index: 1,
          coordinates: [{ dist: 347.4 }],
          imageinfo: [
            {
              mime: "image/jpeg",
              width: 3264,
              height: 2448,
              url: "https://upload.wikimedia.org/full-a.jpg",
              thumburl: "https://upload.wikimedia.org/thumb-a.jpg",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg",
              extmetadata: {
                ImageDescription: { value: 'Thunderstorm at <a href="/wiki/x">One Loudoun</a>' },
                Categories: { value: "Ashburn, Virginia|May 2014" },
                LicenseShortName: { value: "CC BY-SA 3.0" },
                Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:F">Famartin</a>' },
              },
            },
          ],
        },
        "3": { title: "File:No info.jpg" },
      },
    },
  };
  const [a, b] = readCandidates(answer);
  expect(a).toEqual({
    title: "File:A.jpg",
    mime: "image/jpeg",
    width: 3264,
    height: 2448,
    url: "https://upload.wikimedia.org/thumb-a.jpg",
    page: "https://commons.wikimedia.org/wiki/File:A.jpg",
    description: "Thunderstorm at One Loudoun",
    categories: "Ashburn, Virginia|May 2014",
    license: "CC BY-SA 3.0",
    artist: "Famartin",
  });
  expect(b.url).toBe("https://upload.wikimedia.org/full-b.jpg");
  expect(readCandidates(answer)).toHaveLength(2);
  expect(readCandidates({})).toEqual([]);
  expect(readCandidates("nope")).toEqual([]);
});

const ref = (over: Partial<ComicRef>): ComicRef => ({ file: "private/k/refs/x.jpg", label: "x", role: "place", ...over });
const LOUDOUN = ref({ file: "private/k/refs/place-01.jpg", label: "One Loudoun, Ashburn, Virginia", place: "One Loudoun" });
const LOUDOUN_2 = ref({ file: "private/k/refs/place-02.jpg", label: "One Loudoun, Ashburn, Virginia", place: "One Loudoun" });
const DULLES = ref({ file: "private/k/refs/place-03.jpg", label: "Dulles Airport, Virginia", place: "Dulles Airport" });
const FACE = ref({ file: "private/k/refs/photo-01.jpg", label: "me.jpg", role: "likeness" });

test("a sheet gets the photos of the place it names, else whatever places the story has", () => {
  const refs = [FACE, LOUDOUN, LOUDOUN_2, DULLES];
  expect(placeRefsFor(refs, "The crew races through one loudoun at midnight.")).toEqual([LOUDOUN, LOUDOUN_2]);
  expect(placeRefsFor(refs, "A jet lifts off from Dulles Airport.")).toEqual([DULLES]);
  expect(placeRefsFor(refs, "The plaza glows.")).toEqual([LOUDOUN, LOUDOUN_2, DULLES]);
  expect(placeRefsFor([FACE], "One Loudoun")).toEqual([]);
});

test("the maker's own photos and the cover come first; place photos take what room is left", () => {
  const own = ["COVER", "PLACED 1", "LIKENESS 1", "LIKENESS 2"];
  const places = ["PLACE 1", "PLACE 2", "PLACE 3", "PLACE 4"];
  expect(PLACE_PHOTOS_PER_SHEET).toBe(3);
  expect(withPlacePhotos(own, places, 8)).toEqual([...own, "PLACE 1", "PLACE 2", "PLACE 3"]);
  expect(withPlacePhotos(own, places, 5)).toEqual([...own, "PLACE 1"]);
  expect(withPlacePhotos(own, places, 4)).toEqual(own);
  // An artist that takes fewer references than the maker gave still gets the maker's first.
  expect(withPlacePhotos(own, places, 2)).toEqual(["COVER", "PLACED 1"]);
  expect(withPlacePhotos(own, places, 0)).toEqual([]);
  expect(withPlacePhotos([], places, 8)).toEqual(["PLACE 1", "PLACE 2", "PLACE 3"]);
});

const panel = (over: Partial<ScriptPanel>): ScriptPanel => ({ shot: "", action: "x", dialogue: [], ...over });

test("place photos go on the cover and on pages with a wide; not on close-up pages or the back", () => {
  expect(sheetShowsPlace("cover")).toBe(true);
  expect(sheetShowsPlace("page", [panel({ size: "close" }), panel({ size: "extreme wide" })])).toBe(true);
  expect(sheetShowsPlace("page", [panel({ shot: "wide establishing shot" })])).toBe(true);
  expect(sheetShowsPlace("page", [panel({ size: "close" }), panel({ size: "medium" })])).toBe(false);
  expect(sheetShowsPlace("page")).toBe(false);
  expect(sheetShowsPlace("back")).toBe(false);
});

test("a place photo is labelled the way the other references are", () => {
  expect(placeLabel(LOUDOUN)).toBe("PLACE — a real photo of One Loudoun, Ashburn, Virginia: match its buildings, streets and lights; do not copy any people in it");
});

// ---- the lookup itself, against stand-in services ----------------------------------

function services(options: { geocode?: unknown; near?: PhotoCandidate[]; named?: PhotoCandidate[]; failDownload?: boolean } = {}) {
  const calls: string[] = [];
  let clock = 0;
  const page = (c: PhotoCandidate, i: number) => ({
    title: c.title,
    index: i + 1,
    imageinfo: [{ mime: c.mime, width: c.width, height: c.height, thumburl: c.url, descriptionurl: c.page, extmetadata: { ImageDescription: { value: c.description }, Categories: { value: c.categories }, LicenseShortName: { value: c.license }, Artist: { value: c.artist } } }],
  });
  const answer = (list: PhotoCandidate[]) => ({ query: { pages: Object.fromEntries(list.map((c, i) => [String(i + 1), page(c, i)])) } });
  return {
    calls,
    tick: (ms: number) => void (clock += ms),
    deps: {
      now: () => clock,
      wait: async (ms: number) => void (clock += ms),
      getJson: async (url: string, headers: Record<string, string>) => {
        calls.push(`${new URL(url).hostname}${url.includes("geosearch") ? " near" : url.includes("gsrsearch") ? " named" : ""} ua=${headers["user-agent"]}`);
        if (url.includes("nominatim")) return options.geocode ?? NOMINATIM;
        return answer(url.includes("geosearch") ? (options.near ?? []) : (options.named ?? []));
      },
      getBytes: async (url: string) => {
        calls.push(`download ${url}`);
        if (options.failDownload) throw new Error("fetch failed");
        return Buffer.from("jpeg");
      },
    },
  };
}

const PLACE = { name: "One Loudoun", where: "Ashburn, Virginia" };

test("a place's photos are found by one geocode, then Commons near the point and by name", async () => {
  const s = services({ near: [HIGHWAY, STORM, CLOUDS], named: [STORM, RECORD] });
  const found = await findPlacePhotos([PLACE], 15_000, s.deps);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ place: "One Loudoun", where: "Ashburn, Virginia", source: STORM.page, credit: "Someone, CC BY-SA 4.0 (Wikimedia Commons)" });
  expect(found[0].data.toString()).toBe("jpeg");
  // One geocoding request, with a client name that says nothing about anyone.
  expect(s.calls.filter((c) => c.startsWith("nominatim"))).toEqual(["nominatim.openstreetmap.org ua=comics-site/1.0 (reference lookup)"]);
  expect(s.calls.filter((c) => c.startsWith("commons"))).toHaveLength(2);
  expect(s.calls.filter((c) => c.startsWith("download"))).toEqual([`download ${STORM.url}`]);
});

test("no place, an unknown place or a private home means no requests for photos at all", async () => {
  const none = services();
  expect(await findPlacePhotos([], 15_000, none.deps)).toEqual([]);
  expect(none.calls).toEqual([]);

  const unknown = services({ geocode: [], named: [STORM] });
  expect(await findPlacePhotos([PLACE], 15_000, unknown.deps)).toEqual([]);
  expect(unknown.calls).toHaveLength(1);

  const home = services({ geocode: [{ lat: "39.1", lon: "-77.5", category: "place", type: "house", name: "", display_name: "42, Maple Street" }], named: [STORM] });
  expect(await findPlacePhotos([{ name: "42 Maple Street", where: "" }], 15_000, home.deps)).toEqual([]);
  expect(home.calls).toHaveLength(1);
});

test("a plain noun is no place to look up, and a namesake elsewhere is not the place", async () => {
  const plainNoun = services({ named: [photo({ title: "File:Lighthouse.jpg" })] });
  expect(await findPlacePhotos([{ name: "lighthouse", where: "Michigan City, Indiana" }], 15_000, plainNoun.deps)).toEqual([]);
  expect(plainNoun.calls).toEqual([]);

  // Found by name only, far from the point, and saying nothing of Ashburn, Loudoun County or Virginia.
  const namesake = services({ named: [photo({ title: "File:One Loudoun Road street view, Perth.jpg" })] });
  expect(await findPlacePhotos([PLACE], 15_000, namesake.deps)).toEqual([]);
  expect(namesake.calls.filter((c) => c.startsWith("download"))).toEqual([]);

  // The same file found near the point is the place.
  const near = services({ near: [photo({ title: "File:One Loudoun street view.jpg" })] });
  expect(await findPlacePhotos([PLACE], 15_000, near.deps)).toHaveLength(1);

  // With no "where" from the story, the map's own address says where it is.
  const mapped = services({ named: [STORM] });
  expect(await findPlacePhotos([{ name: "One Loudoun", where: "" }], 15_000, mapped.deps)).toHaveLength(1);
});

test("at most three photos a comic, two places, and a second between geocoding requests", async () => {
  const many = [1, 2, 3, 4, 5].map((n) => photo({ title: `File:One Loudoun street view ${n}.jpg`, url: `https://upload.wikimedia.org/${n}.jpg` }));
  const s = services({ near: many });
  const found = await findPlacePhotos([PLACE, { name: "One Loudoun", where: "elsewhere" }, { name: "One Loudoun", where: "a third" }], 30_000, s.deps);
  expect(found).toHaveLength(3);
  expect(s.calls.filter((c) => c.startsWith("nominatim"))).toHaveLength(2);
  // The clock only moves when the lookup waits: at least a second between the two.
  expect(s.deps.now()).toBeGreaterThanOrEqual(1000);
});

test("it never throws and never runs past its time", async () => {
  const broken = services({ named: [STORM], failDownload: true });
  expect(await findPlacePhotos([PLACE], 15_000, broken.deps)).toEqual([]);

  const down = services();
  down.deps.getJson = async () => {
    throw new Error("503");
  };
  expect(await findPlacePhotos([PLACE], 15_000, down.deps)).toEqual([]);

  // Out of time before starting: nothing is asked.
  const late = services({ named: [STORM] });
  expect(await findPlacePhotos([PLACE], 500, late.deps)).toEqual([]);
  expect(late.calls).toEqual([]);

  // Time ran out during geocoding: Commons is not asked.
  const slow = services({ named: [STORM] });
  const getJson = slow.deps.getJson;
  slow.deps.getJson = async (url, headers) => {
    if (url.includes("nominatim")) slow.tick(16_000);
    return getJson(url, headers);
  };
  expect(await findPlacePhotos([PLACE], 15_000, slow.deps)).toEqual([]);
  expect(slow.calls.filter((c) => c.startsWith("commons"))).toEqual([]);
});

test("a photo is only ever fetched from Wikimedia's own file host", () => {
  const answer = (url: string) => ({ query: { pages: { "1": { title: "File:A.jpg", index: 1, imageinfo: [{ mime: "image/jpeg", width: 2000, height: 1500, thumburl: url }] } } } });
  expect(readCandidates(answer("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/1024px-A.jpg"))[0].url).toContain("upload.wikimedia.org");
  // An answer that points anywhere else (another site, this server's own network, plain http) is not followed.
  for (const url of ["https://example.com/a.jpg", "http://upload.wikimedia.org/a.jpg", "http://169.254.169.254/latest/meta-data", "https://upload.wikimedia.org.evil.example/a.jpg", "file:///etc/passwd", "not a url"]) {
    expect(readCandidates(answer(url))[0].url, url).toBe("");
  }
});
