// Real photographs of the real places a story names, handed to the artist as
// references so a wide shot of the place looks like the place.
//
// Photos come from Wikimedia Commons only (freely licensed). The place is
// geocoded once with OpenStreetMap's Nominatim, then Commons is asked for
// photos near that point and for photos that name the place. Being nearby is
// not enough: around most places that turns up roads, clouds and strangers'
// snapshots, so a photo is kept only if its title, description or categories
// name the place. Naming it is not enough either: a photo found by name alone
// must also say it is from the same town, county or region, or a namesake on
// the other side of the world would be handed over as "the real place". A
// plain noun ("lighthouse") is no place at all and is never looked up.
// Nothing here can hold a comic up or fail it: one time budget, no retries,
// and an empty answer whenever anything goes wrong. Homes are never looked
// up, and photos of people are never used.

import { isPlainNoun, LOOKUP_AGENT } from "./research";
import { hasWide } from "./shots";
import type { ComicRef, PageKind, ScriptPanel } from "./types";

/** Most place photos one sheet is handed. */
export const PLACE_PHOTOS_PER_SHEET = 3;
/** Most place photos one comic keeps, across at most two places. */
const PHOTOS_PER_COMIC = 3;
const PLACES_PER_COMIC = 2;
/** Nominatim asks for no more than one request a second. */
const GEOCODE_GAP_MS = 1100;
const MIN_STEP_MS = 2000;

// ---- choosing (pure) ---------------------------------------------------------

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export interface Geocode {
  lat: number;
  lon: number;
  name: string;
  /** The town, county and region the map files it under. */
  area: string[];
}

interface NominatimResult {
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  name?: string;
  display_name?: string;
}

const HOME_TYPES = /^(house|houses|residential|apartments|detached|semidetached_house|terrace|bungalow|cabin|static_caravan|dormitory|houseboat)$/;

/** Somebody's home, as the map files it: never looked up. */
function isHome(result: NominatimResult): boolean {
  if (result.category === "place" && (result.type === "house" || result.type === "house_number")) return true;
  if (result.addresstype === "house" || result.addresstype === "house_number") return true;
  return result.category === "building" && HOME_TYPES.test(result.type ?? "");
}

/**
 * Where a place is, from Nominatim's answer: the result that carries the
 * place's name, else the service's own first choice. Null when it was not
 * found or is a home.
 */
export function pickGeocode(results: unknown, name: string): Geocode | null {
  if (!Array.isArray(results)) return null;
  const usable = (results as NominatimResult[]).filter((r) => r && typeof r === "object" && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)));
  const wanted = plain(name);
  const named = usable.filter((r) => plain(`${r.name ?? ""} ${r.display_name ?? ""}`).includes(wanted));
  // What the place itself is decides it: a home is refused even when public places share the list.
  const best = named[0] ?? usable[0];
  if (!best || isHome(best)) return null;
  // "Name, Town, County, Region, 20147, Country": the middle is where it is. The country says too little.
  const parts = (best.display_name ?? "").split(",").map((part) => part.trim());
  const area = parts.slice(1, parts.length > 2 ? -1 : undefined).filter((part) => part && !/^[\d\s-]+$/.test(part));
  return { lat: Number(best.lat), lon: Number(best.lon), name: best.name || name, area };
}

/** One file on Commons, as far as choosing needs to know it. */
export interface PhotoCandidate {
  title: string;
  mime: string;
  /** Of the original. */
  width: number;
  height: number;
  /** A copy about 1024 wide, to download. */
  url: string;
  /** Its page on Commons, which carries its licence and author. */
  page: string;
  description: string;
  categories: string;
  license: string;
  artist: string;
  /** Commons files it within walking distance of the place. */
  near?: boolean;
}

const strip = (html: unknown) =>
  typeof html === "string"
    ? html
        .replace(/<[^>]*>/g, " ")
        .replace(/&[a-z#0-9]+;/gi, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";

/** A file's address, only when it is on Wikimedia's own file host: nothing else an answer points at is ever fetched. */
function fileAddress(url: unknown): string {
  if (typeof url !== "string") return "";
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && hostname === "upload.wikimedia.org" ? url : "";
  } catch {
    return "";
  }
}

/** The files in a Commons API answer (`prop=imageinfo` with `extmetadata`), in the order Commons ranked them. */
export function readCandidates(answer: unknown): PhotoCandidate[] {
  type Info = { mime?: string; width?: number; height?: number; url?: string; thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: unknown }> };
  type Page = { title?: string; index?: number; imageinfo?: Info[] };
  const pages = (answer as { query?: { pages?: Record<string, Page> } })?.query?.pages;
  if (!pages || typeof pages !== "object") return [];
  return Object.values(pages)
    .filter((page) => page?.title && page.imageinfo?.[0])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((page) => {
      const info = page.imageinfo![0];
      const meta = info.extmetadata ?? {};
      return {
        title: page.title!,
        mime: info.mime ?? "",
        width: Number(info.width) || 0,
        height: Number(info.height) || 0,
        url: fileAddress(info.thumburl) || fileAddress(info.url),
        page: info.descriptionurl ?? "",
        description: strip(meta.ImageDescription?.value).slice(0, 400),
        categories: strip(meta.Categories?.value).slice(0, 600),
        license: strip(meta.LicenseShortName?.value).slice(0, 60),
        artist: strip(meta.Artist?.value).slice(0, 80),
      };
    });
}

/** Not a photograph of a place: maps, marks, paperwork and artwork. */
const NOT_A_PHOTO =
  /\b(maps?|logos?|locator|diagrams?|plans?|charts?|seals?|flags?|coats? of arms|icons?|scans?|scanned|documents?|brochures?|posters?|screenshots?|signatures?|drawings?|paintings?|engravings?|illustrations?|sketch(es)?|postcards?|renderings?)\b/i;
/** A picture of somebody rather than somewhere. */
const OF_PEOPLE = /\b(portraits?|selfies?|headshots?|people with|mug ?shots?)\b/i;
const WIDE_VIEW = /\b(views?|panoramas?|skyline|streets?|plaza|square|aerial|exterior|facade|downtown|night)\b/i;
const SKY = /\b(thunderstorms?|storms?|clouds?|sky|skies|sunsets?|sunrises?|moon|snow|fog|rainbows?)\b/i;
const CROWD = /\b(crowds?|people|festival|parade|protest|concert)\b/i;

/**
 * The photographs worth showing an artist, best first: JPEG photographs that
 * name the place (`names`: what the story calls it and what the map calls
 * it), big enough to read, preferring wide landscape views of it. When the
 * place's `area` is known (its town, county, region), a photo must be filed
 * near the place or say it is from that area: a namesake elsewhere is not it.
 */
export function pickPhotos(candidates: PhotoCandidate[], names: string[], limit: number, area: string[] = []): PhotoCandidate[] {
  const wanted = names.map(plain).filter(Boolean);
  const regions = area.map(plain).filter((region) => region.length >= 3);
  const scored: { candidate: PhotoCandidate; score: number; order: number }[] = [];
  candidates.forEach((candidate, order) => {
    const { title, categories, description, width, height } = candidate;
    if (candidate.mime !== "image/jpeg" || !candidate.url) return;
    if (width < 800 || height < 500) return;
    if (NOT_A_PHOTO.test(`${title} ${categories}`) || OF_PEOPLE.test(`${title} ${categories}`)) return;
    const says = (text: string) => wanted.some((name) => plain(text).includes(name));
    const inTitle = says(title);
    const inCategories = says(categories);
    const inDescription = says(description);
    if (!inTitle && !inCategories && !inDescription) return;
    if (regions.length && !candidate.near) {
      const text = ` ${plain(`${title} ${categories} ${description}`)} `;
      if (!regions.some((region) => text.includes(` ${region} `))) return;
    }

    const aspect = width / height;
    // The strongest sign that the photo is of the place: its title, then its category, then a mention.
    let score = inTitle ? 6 : inCategories ? 5 : 2;
    if (aspect > 1) score += 2;
    if (aspect >= 1.3 && aspect <= 2.4) score += 1;
    if (width * height >= 3_000_000) score += 1;
    if (WIDE_VIEW.test(title)) score += 1;
    // A picture of the weather over a place shows little of the place.
    if (SKY.test(title)) score -= 4;
    if (CROWD.test(title)) score -= 1;
    scored.push({ candidate, score, order });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.candidate);
}

/** How a place photo is announced to the artist, the way the other references are. */
export function placeLabel(ref: Pick<ComicRef, "label">): string {
  return `PLACE — a real photo of ${ref.label}: match its buildings, streets and lights; do not copy any people in it`;
}

/** Does this sheet show the place: the cover does, and any page with a wide or extreme wide panel. */
export function sheetShowsPlace(kind: PageKind, panels?: ScriptPanel[]): boolean {
  if (kind === "cover") return true;
  return kind === "page" && !!panels?.length && hasWide(panels);
}

/** The place photos for one sheet: those of a place its words name, else those of every place in the story. */
export function placeRefsFor(refs: ComicRef[], sheetText: string): ComicRef[] {
  const all = refs.filter((ref) => ref.role === "place");
  const text = plain(sheetText);
  const named = all.filter((ref) => ref.place && text.includes(plain(ref.place)));
  return named.length ? named : all;
}

/**
 * The references a sheet is drawn from, within what its artist takes: the
 * cover and the maker's own photos first, place photos in the room left over.
 */
export function withPlacePhotos<T>(own: T[], places: T[], limit: number): T[] {
  const kept = own.slice(0, Math.max(0, limit));
  const room = Math.min(Math.max(0, limit - kept.length), PLACE_PHOTOS_PER_SHEET);
  return [...kept, ...places.slice(0, room)];
}

// ---- finding (network) ----------------------------------------------------------

export interface FoundPhoto {
  place: string;
  where: string;
  /** The photograph's page on Commons. */
  source: string;
  /** Author and licence, for the record. */
  credit: string;
  data: Buffer;
}

export interface PlaceDeps {
  getJson: (url: string, headers: Record<string, string>, timeoutMs: number) => Promise<unknown>;
  getBytes: (url: string, headers: Record<string, string>, timeoutMs: number) => Promise<Buffer>;
  now: () => number;
  wait: (ms: number) => Promise<void>;
}

const HEADERS = { "user-agent": LOOKUP_AGENT, "accept-language": "en" };

const DEFAULTS: PlaceDeps = {
  getJson: async (url, headers, timeoutMs) => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
  getBytes: async (url, headers, timeoutMs) => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!/^image\/jpeg/i.test(res.headers.get("content-type") ?? "")) throw new Error("Not a JPEG.");
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > 12_000_000) throw new Error("Too large.");
    return data;
  },
  now: Date.now,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function withQuery(base: string, query: Record<string, string>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.toString();
}

const COMMONS = "https://commons.wikimedia.org/w/api.php";
const IMAGE_INFO = { action: "query", format: "json", prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: "1024" };

/**
 * Real photographs of up to two places, at most three in all. Returns within
 * `budgetMs` and never throws: an unknown place, a home, a slow or failing
 * service all mean fewer photos or none.
 */
export async function findPlacePhotos(
  places: { name: string; where: string }[],
  budgetMs: number,
  deps: Partial<PlaceDeps> = {},
): Promise<FoundPhoto[]> {
  const { getJson, getBytes, now, wait } = { ...DEFAULTS, ...deps };
  const started = now();
  const left = () => budgetMs - (now() - started);
  const wanted = places.filter((place) => !isPlainNoun(place.name)).slice(0, PLACES_PER_COMIC);
  const found: FoundPhoto[] = [];
  const used = new Set<string>();

  for (const [index, place] of wanted.entries()) {
    try {
      if (index > 0) await wait(GEOCODE_GAP_MS);
      if (left() < MIN_STEP_MS) break;
      // One request per place, never retried.
      const query = [place.name, place.where].filter(Boolean).join(", ");
      const geocoded = await getJson(
        withQuery("https://nominatim.openstreetmap.org/search", { format: "jsonv2", limit: "5", q: query }),
        HEADERS,
        Math.min(left(), 5000),
      );
      const spot = pickGeocode(geocoded, place.name);
      if (!spot || left() < MIN_STEP_MS) continue;

      const point = `${spot.lat}|${spot.lon}`;
      const time = Math.min(left(), 6000);
      const answers = await Promise.all([
        getJson(withQuery(COMMONS, { ...IMAGE_INFO, generator: "geosearch", ggscoord: point, ggsradius: "1500", ggsnamespace: "6", ggslimit: "20" }), HEADERS, time).catch(() => null),
        getJson(withQuery(COMMONS, { ...IMAGE_INFO, generator: "search", gsrnamespace: "6", gsrsearch: `"${place.name.replace(/"/g, "")}"`, gsrlimit: "20" }), HEADERS, time).catch(() => null),
      ]);
      // Photos that name the place lead; each file once, and known to be nearby when Commons says so.
      const nearby = readCandidates(answers[0]);
      const close = new Set(nearby.map((c) => c.title));
      const candidates = [...readCandidates(answers[1]), ...nearby]
        .filter((c, i, all) => !used.has(c.title) && all.findIndex((other) => other.title === c.title) === i)
        .map((c) => (close.has(c.title) ? { ...c, near: true } : c));
      // One place may have all three; two places share them, so each is seen.
      const share = wanted.length > 1 ? (index === 0 ? PHOTOS_PER_COMIC - 1 : PHOTOS_PER_COMIC - found.length) : PHOTOS_PER_COMIC;
      const area = [...place.where.split(","), ...spot.area].map((part) => part.trim()).filter(Boolean);
      const chosen = pickPhotos(candidates, [place.name, spot.name], Math.min(share, PHOTOS_PER_COMIC - found.length), area);
      if (!chosen.length || left() < MIN_STEP_MS) continue;

      const downloads = await Promise.all(
        chosen.map(async (photo): Promise<FoundPhoto | null> => {
          try {
            const data = await getBytes(photo.url, HEADERS, Math.min(left(), 8000));
            used.add(photo.title);
            return { place: place.name, where: place.where, source: photo.page, credit: `${[photo.artist, photo.license].filter(Boolean).join(", ")} (Wikimedia Commons)`, data };
          } catch {
            return null;
          }
        }),
      );
      found.push(...downloads.filter((photo): photo is FoundPhoto => photo !== null));
    } catch {
      // This place is skipped; the comic carries on.
    }
  }
  return found.slice(0, PHOTOS_PER_COMIC);
}
