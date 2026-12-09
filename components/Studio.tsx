"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  api,
  downloadUrl,
  getPasscode,
  leafSheets,
  pageLabel,
  pageUrl,
  PasscodeError,
  setPasscode,
  shelfSheets,
  type SheetWidth,
} from "@/lib/client";
import { madeBy } from "@/lib/artists";
import { styleOf } from "@/lib/style-shape";
import { isMade, isOpened, keyFor, markOpened } from "@/lib/local";
import { STORAGE_PAUSED } from "@/lib/outage";
import { fightOutcome, heroBy, randomHero, tugRoll, type HeroId } from "@/lib/live/heroes";
import { earnHero, useIdentity, writeIdentity } from "@/lib/live/identity";
import { newParty, sameParty } from "@/lib/live/party";
import { isSuitUpTap } from "@/lib/live/suit";
import { joinPlace, usePresence } from "@/lib/live/presence";
import { Trailing } from "@/lib/live/throttle";
import { newer, sameView, type View } from "@/lib/live/view";
import { useSession } from "@/lib/session";
import { onShelf } from "@/lib/shelf";
import { filmUrl } from "@/lib/film";
import { comicPath, parseComicPath, shareComic } from "@/lib/share";
import { orderTwins, twinOf } from "@/lib/pair";
import { dropComic, refreshLibrary, upsertComic, useLibrary } from "@/lib/store";
import type { Mark } from "@/lib/marks";
import type { Stage } from "@/lib/stage/engine";
import { bookLayoutFor, normalise, stepBook, type BookLayout } from "@/lib/stage/view";
import type { Comic } from "@/lib/types";
import { AccountLine } from "./AccountLine";
import { HeroLayer } from "./live/HeroLayer";
import { PresenceStack } from "./live/PresenceStack";
import { Composer, type ComposerHandle } from "./Composer";
import { CostsPanel } from "./CostsPanel";
import { Compare } from "./Compare";
import { Feed } from "./Feed";
import { NewsSlip } from "./NewsSlip";
import { Board } from "./board/Board";
import { EditPanel } from "./EditPanel";
import { Agent, type AgentHandle } from "./agent/Agent";
import type { GoTo } from "@/lib/agent";
import { RedrawVeil } from "./RedrawVeil";
import { IconBack, IconClose, IconGrid, IconPlus } from "./icons";
import { LetterLayer } from "./LetterLayer";
import { MarkLayer } from "./MarkLayer";
import { PageViewer } from "./PageViewer";
import { SheetControls } from "./SheetControls";
import { StageCanvas } from "./StageCanvas";
import { Tour } from "./Tour";
import { markTourSeen, tourSeen } from "@/lib/tour";

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em]";
const round =
  "glass grid h-11 w-11 place-items-center rounded-full text-ink transition-[transform,background-color] hover:bg-ink/10 active:scale-95";

const noSubscribe = () => () => {};

/** The hero you arrive as until you choose one (or earn one by making a comic): dealt at random each visit. */
let arrivalHeroId: HeroId | null = null;
function arrivalHero(): HeroId {
  arrivalHeroId ||= randomHero();
  return arrivalHeroId;
}

/** This tab, as one person in a live room: made once, in the browser. */
let tabId = "";
function tabSession(): string {
  tabId ||= crypto.randomUUID();
  return tabId;
}

function subscribeResize(callback: () => void) {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
}

/** The smallest stored size that still looks sharp at the sheet's size on this screen. */
function sheetWidthNow(): SheetWidth {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const css = Math.min(w * (Math.min(w, h) < 640 ? 0.8 : 0.62), ((h - 220) * 0.94) / 1.5);
  return css * Math.min(window.devicePixelRatio || 1, 2) > 700 ? 1280 : 640;
}

/** Wide enough for the editor to sit beside the comic instead of rising over it. */
const DOCK_FROM = 900;
/** Below this width the shelf is a feed: every comic on one page (see ./Feed.tsx). */
const FEED_BELOW = 640;
const DOCK_WIDTH = 400;

/** Live height of an element, for laying the stage out around it. */
function useHeight<T extends HTMLElement>(): [(node: T | null) => void, number] {
  const [height, setHeight] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: T | null) => {
    observer.current?.disconnect();
    if (!node) {
      setHeight(0);
      return;
    }
    observer.current = new ResizeObserver(() => setHeight(node.getBoundingClientRect().height));
    observer.current.observe(node);
  }, []);
  return [ref, height];
}

export function Studio({ initialId }: { initialId?: string } = {}) {
  const { comics, info, error: loadError } = useLibrary(initialId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shelfFace, setShelfFace] = useState<0 | 1>(0);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [leaf, setLeaf] = useState(0);
  const [leafFace, setLeafFace] = useState<0 | 1>(0);
  const [composing, setComposing] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  /** Admin only: what each comic cost to make. */
  const [costsOpen, setCostsOpen] = useState(false);
  // The walkthrough: by itself on a first visit, and again on asking.
  const [touring, setTouring] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** An action waiting for the studio passcode. */
  const [pending, setPending] = useState<{ run: () => Promise<void>; error?: string } | null>(null);

  const sheetWidth = useSyncExternalStore(subscribeResize, sheetWidthNow, () => 1280 as SheetWidth);
  // Reading: two pages at once on wide screens, one at a time on phones.
  const layout = useSyncExternalStore<BookLayout>(subscribeResize, () => bookLayoutFor(window.innerWidth, window.innerHeight), () => "spread");
  const [headerRef, headerHeight] = useHeight<HTMLElement>();
  const [footerRef, footerHeight] = useHeight<HTMLElement>();
  const [panelRef, panelHeight] = useHeight<HTMLElement>();
  const wide = useSyncExternalStore(subscribeResize, () => window.innerWidth >= DOCK_FROM, () => true);
  const composer = useRef<ComposerHandle>(null);
  const stage = useRef<Stage | null>(null);
  const onStage = useCallback((made: Stage | null) => {
    stage.current = made;
  }, []);
  const sheetRect = useCallback(() => stage.current?.sheetRect() ?? null, []);
  const getStage = useCallback(() => stage.current, []);
  // Heroes are chosen on the device, so they only appear once the page is running there.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const phone = useSyncExternalStore(subscribeResize, () => window.innerWidth < FEED_BELOW, () => false);
  // Every tab is someone in the room: a session for this tab, and a hero (the one this device remembers, else one dealt on arrival).
  const session = useSyncExternalStore(noSubscribe, tabSession, () => "");
  const dealt = useSyncExternalStore(noSubscribe, arrivalHero, () => "volt" as HeroId);
  const identity = useIdentity();
  const hero = identity.hero ?? dealt;
  const { room, peers } = usePresence();
  // Screens are your own until you link them with someone's: a party shares one view.
  const [party, setParty] = useState("");
  /** Someone asking to link screens with you. */
  const [invite, setInvite] = useState<{ from: string; g: string } | null>(null);
  /** Who you asked, while they have not answered. */
  const [asked, setAsked] = useState<string | null>(null);
  const link = useRef({ party: "", asked: null as { to: string; g: string } | null });
  /** You arrive as a dormant hero; your first press anywhere suits you up. After that, taps on the comic are powers. */
  const [suited, setSuited] = useState(false);
  const suitedAt = useRef<number | null>(null);
  useEffect(() => {
    if (suited) return;
    const suitUp = () => {
      suitedAt.current = performance.now();
      setSuited(true);
      window.dispatchEvent(new Event("hero-suit"));
    };
    window.addEventListener("pointerdown", suitUp, { capture: true, once: true });
    return () => window.removeEventListener("pointerdown", suitUp, { capture: true });
  }, [suited]);
  /** The editor is open on the current page; marks drawn on the page point at what to change. */
  const [editing, setEditing] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]);
  /** The studio chat: docked open on a computer from the start, folded away on a phone until asked for. */
  const [agentOpen, setAgentOpen] = useState(false);
  /** While editing, the full editor (words, panels, layers) instead of the chat. */
  const [details, setDetails] = useState(false);
  const agent = useRef<AgentHandle>(null);
  const [agentSettled, setAgentSettled] = useState(false);
  /** The board: the whole comic as connected cards, over everything. */
  const [boardOpen, setBoardOpen] = useState(false);
  const { admin } = useSession();

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  const visible = useMemo(() => comics ?? [], [comics]);
  // Real pages for the walkthrough to show: one from each of the first comics that have them.
  const tourPictures = useMemo(() => {
    const out: string[] = [];
    for (const c of visible) {
      const page = c.pages.find((p) => p.kind === "page" && p.status === "ready" && p.urls) ?? c.pages.find((p) => p.status === "ready" && p.urls);
      if (page?.urls) out.push(page.urls.w640);
      if (out.length >= 6) break;
    }
    return out;
  }, [visible]);
  const shelfLoaded = comics !== null;
  useEffect(() => {
    if (!shelfLoaded || tourSeen()) return;
    // A beat after the shelf appears. Remembered at once, so a reload never shows it twice.
    const start = window.setTimeout(() => {
      markTourSeen();
      setTouring(true);
    }, 500);
    return () => window.clearTimeout(start);
  }, [shelfLoaded]);
  const reading = useMemo(() => comics?.find((c) => c.id === readingId) ?? null, [comics, readingId]);
  // Comics this device has never opened (and did not make) wait in their sealed bags.
  const [sealVersion, setSealVersion] = useState(0);
  const sheets = useMemo(
    () =>
      reading
        ? leafSheets(reading, sheetWidth)
        : shelfSheets(visible, sheetWidth, (c) => sealVersion >= 0 && c.status === "ready" && !isOpened(c.id) && !isMade(c.id)),
    [reading, visible, sheetWidth, sealVersion],
  );
  /** A comic to open as soon as its seal is broken. */
  const [openAfterSeal, setOpenAfterSeal] = useState<string | null>(null);

  const shelfIndex = Math.max(0, visible.findIndex((c) => c.id === selectedId));
  // A spread shows two faces as one view; rotating the phone keeps the same pages.
  const bookPos = normalise(sheets.length, { index: leaf, face: leafFace }, layout);
  const index = reading ? bookPos.index : shelfIndex;
  const face = reading ? bookPos.face : shelfFace;
  const comic = reading ?? visible[shelfIndex] ?? null;
  // Two versions of one comic (one by each model) laid over each other, page by page.
  const [compareAt, setCompareAt] = useState<{ ids: [string, string]; page?: string } | null>(null);
  const twinFor = (target: Comic) => twinOf(target, visible);
  const compareWith = (target: Comic, pageId?: string) => {
    const twin = twinFor(target);
    if (!twin) return;
    const [first, second] = orderTwins(target, twin);
    setCompareAt({ ids: [first.id, second.id], page: pageId });
  };
  const comparing = compareAt
    ? (() => {
        const first = visible.find((c) => c.id === compareAt.ids[0]);
        const second = visible.find((c) => c.id === compareAt.ids[1]);
        return first && second ? { a: first, b: second, page: compareAt.page } : null;
      })()
    : null;
  // In a spread both open pages are in view; the reader picks which one the page actions are for.
  const [spreadSide, setSpreadSide] = useState<0 | 1>(1);
  const turned = face === 0 ? index : index + 1;
  const spreadPages =
    reading && layout === "spread"
      ? { left: turned > 0 ? reading.pages[2 * (turned - 1) + 1] : undefined, right: reading.pages[2 * turned] }
      : null;
  const page = !comic
    ? undefined
    : spreadPages
      ? spreadSide === 1
        ? (spreadPages.right ?? spreadPages.left)
        : (spreadPages.left ?? spreadPages.right)
      : reading
        ? comic.pages[index * 2 + face]
        : face === 0
        ? (comic.pages.find((p) => p.kind === "cover") ?? comic.pages[0])
        : comic.pages.find((p) => p.kind === "back");
  // A single (front and back only) is flipped, not read.
  const readable = !!comic && comic.pages.some((p) => p.kind === "page");
  const pageImage = page?.status === "ready" ? pageUrl(page, 1280) : undefined;
  // Anyone can change a comic made here (it has its words saved); one still in its bag is opened first.
  const bagged = !!comic && sealVersion >= 0 && comic.status === "ready" && !isOpened(comic.id) && !isMade(comic.id);
  const canEdit = !!comic && !!page && comic.collection === "new" && !!comic.canRedraw && !bagged;
  const editOpen = editing && canEdit;
  // On a phone the shelf is the feed; the book (and the editor) open over it and close back to it.
  const feedShown = mounted && phone && !reading && !editOpen && !boardOpen && !indexOpen && visible.length > 0;
  const canEditComic = (c: Comic) => c.collection === "new" && !!c.canRedraw;
  // Whoever made a comic holds its key on their device (see lib/local.ts); the admin may always.
  const mine = mounted && !!comic && (admin || !!keyFor(comic.id));
  // Locked by its maker, and this is someone else: what they change goes into a copy of their own.
  const copying = !!comic?.locked && !mine;
  // Marks belong to the page they were drawn on.
  const pageKey = comic && page ? `${comic.id}:${page.id}` : "";
  const [markedPage, setMarkedPage] = useState(pageKey);
  if (markedPage !== pageKey) {
    setMarkedPage(pageKey);
    setMarks([]);
  }
  // Editing always talks through the chat, unless the full editor was asked for.
  const chatShown = agentOpen || (editOpen && !details);
  const dock = wide && (chatShown || editOpen) ? DOCK_WIDTH : 0;

  const onIndex = useCallback(
    (i: number, f: 0 | 1) => {
      setRemoving(false);
      // On the shelf, moving on to another comic closes the editor; in a comic it follows the page.
      if (!reading) setEditing(false);
      if (reading) {
        setLeaf(i);
        setLeafFace(f);
      } else {
        setSelectedId(visible[i]?.id ?? null);
        setShelfFace(f);
      }
    },
    [reading, visible],
  );

  const onFace = useCallback(
    (_i: number, f: 0 | 1) => {
      if (reading) setLeafFace(f);
      else setShelfFace(f);
    },
    [reading],
  );

  const goTo = (i: number) => onIndex(i, 0);

  const canStep = (direction: 1 | -1): boolean => {
    if (!reading) return !!visible[shelfIndex + direction];
    return stepBook(sheets.length, bookPos, direction, layout) !== null;
  };

  /** Next or previous face: in a comic that means turning the sheet before moving on. */
  const step = (direction: 1 | -1) => {
    if (!canStep(direction)) return;
    if (!reading) {
      onIndex(shelfIndex + direction, 0);
      return;
    }
    const next = stepBook(sheets.length, bookPos, direction, layout);
    if (next) onIndex(next.index, next.face);
  };

  // Reading, "flip" turns the page; on the shelf it shows the other side.
  const flip = () => {
    if (reading) step(1);
    else setShelfFace(shelfFace === 0 ? 1 : 0);
  };

  /**
   * `closed`: leave it shut on its cover (the editor starts there) instead of swinging it open.
   * `straight`: skip the bag (it was already seen in the phone feed, so it opens at once).
   */
  const open = (target: Comic, push = true, closed = false, straight = false) => {
    // Still in its bag: peel the seal first; the comic opens once it has slid out.
    if (!straight && stage.current?.isSealed(target.id)) {
      setOpenAfterSeal(target.id);
      setSelectedId(target.id);
      stage.current.breakSeal(target.id);
      return;
    }
    setIndexOpen(false);
    setRemoving(false);
    setEditing(closed);
    setSelectedId(target.id);
    setReadingId(target.id);
    setLeaf(0);
    setLeafFace(0);
    // The cover swings open a beat after the book arrives.
    if (!closed) window.setTimeout(() => setLeafFace((now) => (now === 0 ? 1 : now)), 650);
    // Every open comic has its own address, so it can be copied and Back closes it.
    if (push && window.location.pathname !== comicPath(target.id)) window.history.pushState(null, "", comicPath(target.id));
  };

  const close = (push = true) => {
    setEditing(false);
    if (reading) setSelectedId(reading.id);
    setShelfFace(0);
    setReadingId(null);
    setRemoving(false);
    setViewing(false);
    if (push && window.location.pathname !== "/") window.history.pushState(null, "", "/");
  };

  // The live room: everyone on the site is in it, each on their own screen, shelf and open comics alike.
  const place = "shelf" as const;
  useEffect(() => {
    if (!session) return;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    joinPlace(place, { session, hero, input: coarse ? "touch" : "mouse", suited, name: identity.name, party });
  }, [place, session, hero, suited, identity.name, party]);

  /**
   * A tap on the comic. The press that suited you up is only that. After it,
   * your hero's power goes off (for show) and the tap does the obvious thing:
   * on the shelf it opens the comic right there (tearing its bag first if it
   * is still sealed); reading, it turns the page that way.
   */
  const heroTap = (): boolean => {
    if (isSuitUpTap(suitedAt.current, performance.now())) return true;
    window.dispatchEvent(new Event("hero-power"));
    // Reading: let the stage turn the page.
    if (reading) return false;
    if (comic && stage.current?.isSealed(comic.id)) {
      // Titan hands rip it open in a blink.
      stage.current.breakSeal(comic.id, heroBy(hero).power === "rip");
      return true;
    }
    if (comic && readable && comic.status !== "failed") open(comic);
    else flip();
    return true;
  };

  /** Two of us pulled the same page at once: the scrap decides who gets it, the same on both screens. */
  const tug = (other: string, leaf: number) => {
    const theirs = peers.find((p) => p.session === other)?.hero;
    if (!theirs) return;
    const [a, b] = session < other ? [session, other] : [other, session];
    const side = fightOutcome(a === session ? hero : theirs, b === session ? hero : theirs, tugRoll(a, b, leaf));
    const winner = side === "a" ? a : b;
    if (winner === session) stage.current?.ignorePull(other);
    else stage.current?.cancelTurn();
    window.dispatchEvent(new CustomEvent("hero-scrap", { detail: { a, b, winner } }));
  };

  // The latest of everything the window listeners below need.
  const keys = useRef({ step, flip, open, close, comic, comics, readable, reading, indexOpen, pageImage, editing: editOpen, heroTap, tug, peers });
  useEffect(() => {
    keys.current = { step, flip, open, close, comic, comics, readable, reading, indexOpen, pageImage, editing: editOpen, heroTap, tug, peers };
  });
  useEffect(() => {
    stage.current?.setTapHandler(() => keys.current.heroTap());
    return () => stage.current?.setTapHandler(null);
  });

  // A shared link (or Back / Forward) names a comic: open it, or select it when it is a single.
  const [arrived, setArrived] = useState(false);
  if (!arrived && comics && initialId) {
    setArrived(true);
    const target = comics.find((c) => c.id === initialId);
    if (target) {
      setSelectedId(target.id);
      const readable = target.pages.some((p) => p.kind === "page");
      // A shared comic arrives sealed: the visitor peels it, then it opens.
      if (readable && target.status === "ready" && !isOpened(target.id) && !isMade(target.id)) setOpenAfterSeal(target.id);
      else if (readable) setReadingId(target.id);
    }
  }
  useEffect(() => {
    const onPop = () => {
      const id = parseComicPath(window.location.pathname);
      const target = id ? keys.current.comics?.find((c) => c.id === id) : undefined;
      if (target?.pages.some((p) => p.kind === "page")) keys.current.open(target, false);
      else if (target) {
        keys.current.close(false);
        setSelectedId(target.id);
      } else keys.current.close(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // ---- Your view, and a party's ------------------------------------------------
  // Which comic is in front and which way up, which comic is open and at which
  // page. It is yours alone until you link screens with someone: then everyone
  // in the party sees the same. Changes made here go out to the party; the
  // latest change from any of them (numbered, so every screen settles alike)
  // is shown. Everyone else only hears what you are looking at, by your name.
  const frontId = reading ? reading.id : (visible[shelfIndex]?.id ?? null);
  const shared = useRef<{ last: View | null; v: number; s: string }>({ last: null, v: 0, s: "" });
  useEffect(() => {
    if (!comics) return;
    const view: View = { comic: frontId, face: shelfFace, reading: readingId, leaf, leafFace };
    room?.look(view);
    const cur = shared.current;
    // Where this screen starts is not news.
    if (!cur.last) {
      cur.last = view;
      return;
    }
    if (sameView(cur.last, view)) return;
    cur.v += 1;
    cur.s = session;
    cur.last = view;
    if (party) room?.relay("view", { s: session, v: cur.v, view, g: party });
  }, [comics, frontId, shelfFace, readingId, leaf, leafFace, session, room, party]);

  /** Show this view. `mine`: you chose to go there, so a party you are in comes along. */
  const applyView = useCallback((next: View, mine = false) => {
    const before = shared.current.last;
    if (!mine) shared.current.last = next;
    // Taken to another comic: an edit belonged to the one it started on. (Another page of the same comic: the editor follows.)
    if (!before || before.reading !== next.reading || before.comic !== next.comic) setEditing(false);
    if (!before || before.reading !== next.reading || before.leaf !== next.leaf || before.comic !== next.comic) setRemoving(false);
    if (next.reading) {
      setIndexOpen(false);
      // Opened in front of you: it is out of its bag here too.
      markOpened(next.reading);
      setSealVersion((v) => v + 1);
    }
    setSelectedId(next.comic);
    setShelfFace(next.face);
    setReadingId(next.reading);
    setLeaf(next.leaf);
    setLeafFace(next.leafFace);
  }, []);

  /** What someone goes by: the name they gave, else their hero's. */
  const calledOf = (who: string) => {
    const peer = keys.current.peers.find((p) => p.session === who);
    return peer ? peer.name || heroBy(peer.hero).name : "Someone";
  };

  /** Your screen joins a party's. `lead`: they came to you, so they get your view; otherwise you ask for theirs. */
  const joinParty = (g: string, lead: boolean) => {
    link.current.party = g;
    setParty(g);
    const cur = shared.current;
    if (lead) {
      cur.v += 1;
      cur.s = session;
      if (cur.last) room?.relay("view", { s: session, v: cur.v, view: cur.last, g });
    } else {
      // Whatever the party is looking at is newer than anything of yours.
      cur.v = 0;
      cur.s = "";
      room?.relay("hello", { s: session, g });
    }
  };
  const linkWith = (who: string) => {
    if (!room) return;
    const g = party || newParty();
    link.current.asked = { to: who, g };
    setAsked(who);
    room.relay("link", { s: session, to: who, g });
  };
  const answerInvite = (ok: boolean) => {
    if (!invite) return;
    room?.relay("linked", { s: session, to: invite.from, g: invite.g, ok });
    if (ok) {
      joinParty(invite.g, false);
      setNotice(`Screens linked with ${calledOf(invite.from)}.`);
    }
    setInvite(null);
  };
  const unlink = () => {
    link.current.party = "";
    setParty("");
    setNotice("Screens unlinked. Yours is your own again.");
  };
  // The last of the others unlinked or left: a party of one is no party.
  const partyOfOne = !!party && !peers.some((p) => p.party === party);
  useEffect(() => {
    if (!partyOfOne) return;
    const timer = window.setTimeout(() => {
      link.current.party = "";
      setParty("");
      setNotice("Nobody is linked with you any more. Your screen is your own again.");
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [partyOfOne]);
  // An invitation nobody answers lapses, here and there.
  useEffect(() => {
    if (!invite && !asked) return;
    const timer = window.setTimeout(() => {
      setInvite(null);
      link.current.asked = null;
      setAsked(null);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [invite, asked]);
  const linkActions = useRef({ joinParty, calledOf });
  useEffect(() => {
    linkActions.current = { joinParty, calledOf };
  });

  /** Go and look at what someone else is looking at (a party you are in comes along). */
  const visit = (view: View) => {
    const target = view.reading ?? view.comic;
    if (target && !comics?.some((c) => c.id === target)) {
      setNotice("That comic is not on your shelf.");
      return;
    }
    applyView(view, true);
  };
  const describe = (view: View | null): string => {
    if (!view) return "";
    const title = comics?.find((c) => c.id === (view.reading ?? view.comic))?.title;
    if (view.reading) return title ? `Reading ${title}` : "Reading a comic";
    return title ? `On the shelf, at ${title}` : "On the shelf";
  };

  // What others do arrives here: a party's view, page pulls and bag tears; invitations; changed comics.
  useEffect(() => {
    if (!room) return;
    const offView = room.onRelay("view", (msg) => {
      if (!sameParty(link.current.party, msg.g)) return;
      const cur = shared.current;
      if (!newer({ v: msg.v, s: msg.s }, { v: cur.v, s: cur.s })) return;
      cur.v = msg.v;
      cur.s = msg.s;
      applyView(msg.view);
    });
    // Someone just joined the party: tell them what it is looking at.
    const offHello = room.onRelay("hello", (msg) => {
      if (!sameParty(link.current.party, msg.g)) return;
      const cur = shared.current;
      if (!cur.last) return;
      if (cur.v === 0) {
        cur.v = 1;
        cur.s = session;
      }
      room.relay("view", { s: cur.s, v: cur.v, view: cur.last, g: link.current.party });
    });
    const offPull = room.onRelay("pull", (m) => {
      if (sameParty(link.current.party, m.g)) stage.current?.pullLeaf(m.s, m.leaf, m.dir, m.tip);
    });
    const offTear = room.onRelay("tear", (m) => {
      if (sameParty(link.current.party, m.g)) stage.current?.tearTo(m.key, m.p);
    });
    // Someone asks to link screens: it is yours to answer (already in their party: yes).
    const offLink = room.onRelay("link", (m) => {
      if (m.to !== session || typeof m.g !== "string" || !m.g) return;
      if (link.current.party === m.g) room.relay("linked", { s: session, to: m.s, g: m.g, ok: true });
      else setInvite({ from: m.s, g: m.g.slice(0, 40) });
    });
    const offLinked = room.onRelay("linked", (m) => {
      const mine = link.current.asked;
      if (m.to !== session || !mine || mine.to !== m.s || mine.g !== m.g) return;
      link.current.asked = null;
      setAsked(null);
      const who = linkActions.current.calledOf(m.s);
      if (!m.ok) return setNotice(`${who} is staying on their own page.`);
      linkActions.current.joinParty(m.g, true);
      setNotice(`Screens linked with ${who}.`);
    });
    // Someone made, changed or removed a comic: look at it again, so it changes here as it does there.
    const offComic = room.onRelay("comic", (m) => {
      if (m.gone) return dropComic(m.id);
      void api<{ comic: Comic }>(`/api/comics/${m.id}`)
        .then((r) => {
          // A comic left off the shelf only changes for those already looking at it; it is not put on anyone's shelf.
          if (onShelf(r.comic.createdAt) || keys.current.comics?.some((c) => c.id === m.id)) upsertComic(r.comic);
        })
        .catch(() => undefined);
    });
    return () => {
      offView();
      offHello();
      offPull();
      offTear();
      offLink();
      offLinked();
      offComic();
    };
  }, [room, applyView, session]);

  // And what is done here, as it happens: a page being pulled, a bag being torn.
  const outbox = useMemo(() => {
    if (!room) return null;
    return {
      // Only a party watches your pages turn and your bags tear.
      pulls: new Trailing<{ leaf: number; dir: 1 | -1; tip: number | null }>((d) => {
        if (party) room.relay("pull", { s: session, ...d, g: party });
      }),
      tears: new Trailing<{ key: string; p: number }>((d) => {
        if (party) room.relay("tear", { s: session, ...d, g: party });
      }),
    };
  }, [room, session, party]);
  useEffect(() => {
    if (!outbox) return;
    stage.current?.setShareHandlers({
      // Let go and ripped-through go out at once; the moves in between, a dozen times a second.
      pull: (leaf, dir, tip) => outbox.pulls.push({ leaf, dir, tip }, tip === null ? 0 : 70),
      tear: (key, p) => outbox.tears.push({ key, p }, p >= 1 ? 0 : 80),
      tug: (other, leaf) => keys.current.tug(other, leaf),
    });
  });

  // Whoever opened it, the address names the comic open on this screen.
  useEffect(() => {
    if (!comics || openAfterSeal) return;
    const want = readingId ? comicPath(readingId) : "/";
    if (window.location.pathname !== want) window.history.replaceState(null, "", want);
  }, [comics, readingId, openAfterSeal]);

  // The comic in front is the one most likely opened next: fetch its first pages now, so they are there when it opens.
  useEffect(() => {
    if (!comic || reading) return;
    for (const p of comic.pages.filter((pg) => pg.kind === "page").slice(0, 4)) {
      const url = p.status === "ready" ? pageUrl(p, sheetWidth) : undefined;
      if (!url) continue;
      const img = new Image();
      img.decoding = "async";
      img.src = url;
    }
  }, [comic, reading, sheetWidth]);

  /** Remove a comic, asking for the passcode first if needed. Making and redrawing are open to anyone. */
  const guarded = (run: () => Promise<void>) => {
    if (info.locked && !getPasscode()) {
      setPending({ run });
      return;
    }
    run().catch((error: Error) => {
      if (error instanceof PasscodeError) setPending({ run, error: error.message });
      else setNotice(error.message);
    });
  };

  const stopEditing = () => {
    setEditing(false);
    setDetails(false);
    setBoardOpen(false);
    setMarks([]);
  };

  /** A comic changed here (a redraw, new words, pages added or removed): show it, and tell everyone else to look. */
  const changed = (fresh: Comic) => {
    upsertComic(fresh);
    room?.relay("comic", { s: session, id: fresh.id });
  };

  /** A change was made to a locked comic that is someone else's: it went into a copy, which opens in its place. */
  const copied = (fresh: Comic) => {
    changed(fresh);
    // The copy has the same pages, so it opens at the same place.
    setSelectedId(fresh.id);
    if (reading) {
      setReadingId(fresh.id);
      window.history.pushState(null, "", comicPath(fresh.id));
    }
    setNotice("This is your copy, being redrawn with your change. The original is just as it was.");
  };

  /** From the board: go to one sheet in the page editor. */
  const editPageById = (pageId: string) => {
    setBoardOpen(false);
    if (!comic) return;
    const at = comic.pages.findIndex((p) => p.id === pageId);
    if (at < 0) return;
    if (!reading) {
      if (!readable) return void (shelfFace !== (comic.pages[at].kind === "back" ? 1 : 0) && flip());
      open(comic, true, true);
    }
    const sheet = Math.floor(at / 2);
    setLeaf(sheet);
    setLeafFace((at % 2) as 0 | 1);
    if (layout === "spread") pickSide(at % 2 === 0 ? 1 : 0);
  };

  /** From the feed: the book, opened at the page that was showing, for reading or for the editor. */
  const openAt = (target: Comic, at: number, edit: boolean) => {
    markOpened(target.id);
    setSealVersion((v) => v + 1);
    if (!target.pages.some((p) => p.kind === "page")) {
      // A single is flipped, not opened: show the side that was showing.
      setSelectedId(target.id);
      setShelfFace(target.pages[at]?.kind === "back" ? 1 : 0);
      if (edit) setEditing(true);
      return;
    }
    open(target, true, edit, true);
    setLeaf(Math.floor(at / 2));
    setLeafFace((at % 2) as 0 | 1);
    if (layout === "spread") pickSide(at % 2 === 0 ? 1 : 0);
  };

  const startEditing = () => {
    if (!comic) return;
    // A book is edited open, so its pages can be stepped through; it starts shut, on its cover.
    if (!reading && readable && shelfFace === 0) open(comic, true, true);
    else setEditing(true);
  };

  const pickSide = (side: 0 | 1) => {
    setSpreadSide(side);
    stage.current?.setFocusSide(side);
  };

  /** In the editor, next and previous go a page at a time, even where two are open side by side. */
  const canStepPage = (direction: 1 | -1): boolean => {
    if (!reading) return false;
    if (spreadPages && direction === 1 && spreadSide === 0 && spreadPages.left && spreadPages.right) return true;
    if (spreadPages && direction === -1 && spreadSide === 1 && spreadPages.left && spreadPages.right) return true;
    return canStep(direction);
  };
  const stepPage = (direction: 1 | -1) => {
    if (!canStepPage(direction)) return;
    if (spreadPages?.left && spreadPages.right && ((direction === 1 && spreadSide === 0) || (direction === -1 && spreadSide === 1))) {
      pickSide(direction === 1 ? 1 : 0);
      return;
    }
    step(direction);
    pickSide(direction === 1 ? 0 : 1);
  };

  const drawMissing = async () => {
    if (!comic) return;
    try {
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${comic.id}/redraw`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      changed(fresh);
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  const remove = () =>
    guarded(async () => {
      if (!comic) return;
      await api(`/api/comics/${comic.id}`, { method: "DELETE" });
      const neighbour = visible[shelfIndex + 1] ?? visible[shelfIndex - 1];
      setSelectedId(neighbour?.id ?? null);
      setReadingId(null);
      setRemoving(false);
      setNotice(`“${comic.title}” was removed.`);
      dropComic(comic.id);
      room?.relay("comic", { s: session, id: comic.id, gone: true });
    });

  const started = (fresh: Comic, also: Comic[] = [], missed?: string) => {
    setComposing(false);
    changed(fresh);
    open(fresh);
    // Every comic made forges its maker a hero of their own: a cursor nobody else has.
    for (const other of also) earnHero(other.id);
    const forged = heroBy(earnHero(fresh.id));
    setNotice(
      missed
        ? `This comic is being made. The other one could not be started: ${missed}`
        : also.length
          ? `${also.length + 1} comics are being made side by side, one by each model. They also earned you ${also.length + 1} cursors of your own.`
          : `This comic earned you a cursor of your own: ${forged.name}, ${forged.move.toLowerCase()}.`,
    );
    window.setTimeout(() => window.dispatchEvent(new Event("hero-new")), 500);
  };

  const share = () => {
    if (!comic) return;
    void shareComic(comic).then((how) => {
      if (how === "copied") setNotice("Link copied");
    });
  };

  // Your own comic just finished: Share glows for a moment.
  const [glowId, setGlowId] = useState<string | null>(null);
  const [seen, setSeen] = useState(comics);
  if (seen !== comics) {
    setSeen(comics);
    const finished = (comics ?? []).find(
      (c) => c.status === "ready" && seen?.find((s) => s.id === c.id)?.status === "generating" && isMade(c.id),
    );
    if (finished) setGlowId(finished.id);
  }
  useEffect(() => {
    if (!glowId) return;
    const timer = setTimeout(() => setGlowId(null), 4000);
    return () => clearTimeout(timer);
  }, [glowId]);

  // Keyboard: arrows turn, space flips, enter opens, v views, escape steps back out.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role=dialog]")) return;
      const k = keys.current;
      // With the editor open, the keyboard only turns pages and closes it.
      if (k.editing && event.key === "Escape") {
        setEditing(false);
        setBoardOpen(false);
        setMarks([]);
        return;
      }
      if (k.editing && event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const onButton = target?.tagName === "BUTTON" || target?.tagName === "A";
      switch (event.key) {
        case "ArrowRight":
          event.preventDefault();
          k.step(1);
          break;
        case "ArrowLeft":
          event.preventDefault();
          k.step(-1);
          break;
        case " ":
        case "f":
          if (onButton) return;
          event.preventDefault();
          k.flip();
          break;
        case "Enter":
          if (onButton) return;
          if (!k.reading && k.comic && k.readable) k.open(k.comic);
          break;
        case "v":
          if (k.pageImage) setViewing(true);
          break;
        case "Escape":
          if (k.indexOpen) setIndexOpen(false);
          else if (k.reading) k.close();
          break;
        case "n":
          event.preventDefault();
          agent.current?.focus();
          break;
        case "g":
          setIndexOpen((value) => !value);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stageLabel = comic
    ? `${comic.title}, ${pageLabel(comic, page).toLowerCase()}. Drag to bend and flip the sheet.`
    : "Comic shelf";
  const busy = comic?.status === "generating";
  const canDrawMissing = !!comic?.canRedraw && !busy && comic.pages.some((p) => p.status === "failed");
  const saveHref = comic && page?.status === "ready" ? downloadUrl(comic, page) : undefined;
  const film = comic ? filmUrl(comic) : null;
  // The editor rises over the controls on a narrow screen, and sits beside them on a wide one.
  const sheetUp = !wide && (editOpen || agentOpen);
  const viewDetail = page?.status === "ready" ? (page.caption ?? "") : "";
  // Once, after the first paint: on a computer the chat starts open beside the page.
  if (mounted && !agentSettled) {
    setAgentSettled(true);
    if (wide) setAgentOpen(true);
  }

  /** Comics the chat started: on the shelf, the first one open, everyone told. */
  const chatStarted = (first: Comic, also: Comic[]) => {
    for (const each of [first, ...also]) earnHero(each.id);
    for (const each of also) changed(each);
    changed(first);
    setIndexOpen(false);
    stopEditing();
    open(first);
    if (!wide) setAgentOpen(false);
    setNotice(also.length ? `${also.length + 1} comics are being made at once. They are on the shelf as they draw.` : "Your comic is being made. Watch it draw, page by page.");
    window.setTimeout(() => window.dispatchEvent(new Event("hero-new")), 500);
  };

  /** Where the chat asked to go. */
  const goFromChat = (to: GoTo, id?: string) => {
    switch (to) {
      case "gallery":
        stopEditing();
        if (reading) close();
        setIndexOpen(true);
        break;
      case "shelf":
        stopEditing();
        setIndexOpen(false);
        if (reading) close();
        break;
      case "people":
        ((document.querySelector("[data-people]") ?? document.querySelector("[data-you]")) as HTMLElement | null)?.click();
        break;
      case "tour":
        setTouring(true);
        break;
      case "details":
        if (!editOpen) startEditing();
        setDetails(true);
        break;
      case "maker":
        composer.current?.open();
        break;
      case "next":
      case "prev":
        if (editOpen) stepPage(to === "next" ? 1 : -1);
        else step(to === "next" ? 1 : -1);
        break;
      case "comic": {
        const target = comics?.find((c) => c.id === id);
        if (!target) break;
        stopEditing();
        setIndexOpen(false);
        if (target.pages.some((p) => p.kind === "page")) open(target);
        else {
          if (reading) close();
          setSelectedId(target.id);
          setShelfFace(0);
        }
        if (!wide) setAgentOpen(false);
        break;
      }
      case "read":
        if (comic && readable && !reading) open(comic);
        if (!wide) setAgentOpen(false);
        break;
      case "edit":
        setIndexOpen(false);
        if (comic && canEditComic(comic)) {
          // Still sealed on the shelf: asking to change it opens it.
          if (bagged) {
            markOpened(comic.id);
            setSealVersion((v) => v + 1);
          }
          startEditing();
        }
        break;
      case "share":
        share();
        break;
    }
  };

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-stage">
      <StageCanvas
        sheets={sheets}
        turned={!!reading}
        index={index}
        face={face}
        label={stageLabel}
        editing={editOpen}
        onReady={onStage}
        insets={{ top: headerHeight, bottom: sheetUp ? panelHeight + 8 : comic && !indexOpen ? footerHeight + 8 : 24, right: dock }}
        onIndex={onIndex}
        onFace={onFace}
        onSealBroken={(key, local) => {
          markOpened(key);
          setSealVersion((v) => v + 1);
          const target = comics?.find((c) => c.id === key);
          // Torn open here: it opens right away (and for a party, on their screens too).
          if ((local || openAfterSeal === key) && target?.pages.some((p) => p.kind === "page")) window.setTimeout(() => keys.current.open(target), 250);
          if (openAfterSeal === key) setOpenAfterSeal(null);
        }}
      />

      <header
        ref={headerRef}
        style={{ right: dock }}
        className="pointer-events-none absolute top-0 left-0 z-25 flex items-center justify-between gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-6 sm:pt-5"
      >
        <div className="pointer-events-auto flex min-w-0 items-center">
          {reading && (
            <button type="button" onClick={() => close()} aria-label="Back to the shelf" title="Back to the shelf" className={round}>
              <IconBack />
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1">
          {mounted && (
            <PresenceStack
              hero={hero}
              name={identity.name}
              earned={identity.earned}
              party={party}
              asked={asked}
              invite={invite ? invite.from : null}
              describe={describe}
              onName={(name) => writeIdentity({ name })}
              onHero={(key) => {
                writeIdentity({ hero: key });
                window.setTimeout(() => window.dispatchEvent(new Event("hero-new")), 60);
              }}
              onLink={linkWith}
              onUnlink={unlink}
              onVisit={visit}
              onAnswer={answerInvite}
            />
          )}
          {!reading && !feedShown && (comics?.length ?? 0) > 0 && (
            <button
              type="button"
              aria-pressed={indexOpen}
              aria-label={indexOpen ? "Close the index" : "All comics"}
              title={indexOpen ? "Close the index" : "All comics"}
              onClick={() => setIndexOpen((value) => !value)}
              className={`${round} ${indexOpen ? "bg-ink/15" : ""}`}
            >
              {indexOpen ? <IconClose /> : <IconGrid />}
            </button>
          )}
          {!phone && !reading && (
            <button type="button" onClick={() => setTouring(true)} aria-label="Show me around" title="Show me around" className={`${round} text-[15px] font-semibold`}>
              ?
            </button>
          )}
          {admin && !reading && (
            <button type="button" onClick={() => setCostsOpen(true)} aria-label="What comics cost" title="What comics cost (only you see this)" className={`${round} font-mono text-[15px]`}>
              $
            </button>
          )}
          <button
            type="button"
            onClick={() => agent.current?.focus()}
            aria-label="Make a comic"
            title="Make a comic"
            className="glass-cta grid h-11 w-11 place-items-center rounded-full transition-transform hover:scale-105 active:scale-95"
          >
            <IconPlus />
          </button>
        </div>
      </header>

      {/* What is new, once: on the plain stage only, never over the editor, the board or the index. */}
      {mounted && !touring && !editOpen && !boardOpen && !indexOpen && <NewsSlip keys={info.keys} onTry={(news) => composer.current?.open(news.by)} />}

      {comics === null && !loadError && (
        <p className={`${quiet} absolute inset-0 grid place-items-center text-mute`}>Opening the shelf…</p>
      )}
      {loadError && comics === null && (
        <div className="absolute inset-0 grid place-items-center px-8 text-center">
          <div>
            <p className="mx-auto max-w-md text-sm">{loadError === STORAGE_PAUSED ? loadError : `The shelf could not be opened: ${loadError}`}</p>
            <button type="button" onClick={() => void refreshLibrary()} className={`${quiet} mt-3 h-11 px-3 text-mute hover:text-ink`}>
              Try again
            </button>
          </div>
        </div>
      )}
      {comics !== null && visible.length === 0 && !reading && (
        <button
          type="button"
          onClick={() => agent.current?.focus()}
          className="absolute inset-0 grid place-items-center px-8 text-center"
        >
          <span>
            <span className="block font-display text-[clamp(40px,9vw,72px)] leading-[0.95] uppercase tracking-wide">
              Anything can
              <br />
              be a comic
            </span>
            <span className="mt-3 block text-[14px] text-mute">Tap to start one: a title, a story, a photo. Any one is enough.</span>
          </span>
        </button>
      )}

      {feedShown && (
        <Feed
          comics={visible}
          startId={selectedId}
          onCurrent={(id) => {
            if (id !== selectedId) setSelectedId(id);
          }}
          onShare={(target) =>
            void shareComic(target).then((how) => {
              if (how === "copied") setNotice("Link copied");
            })
          }
          onEdit={(target, at) => openAt(target, at, true)}
          canEdit={canEditComic}
          onBook={(target, at) => openAt(target, at, false)}
          hasTwin={(target) => !!twinFor(target)}
          onCompare={(target, at) => compareWith(target, target.pages[at]?.id)}
          onTour={() => setTouring(true)}
        />
      )}
      {touring && <Tour pictures={tourPictures} onDone={() => setTouring(false)} />}
      {comparing && (
        <Compare
          a={comparing.a}
          b={comparing.b}
          startPage={comparing.page}
          onClose={() => setCompareAt(null)}
          onMixed={(fresh) => {
            setCompareAt(null);
            changed(fresh);
            open(fresh);
            setNotice("Your mix is ready, a comic of its own. Both versions are just as they were.");
          }}
        />
      )}
      {feedShown && notice && (
        // Up in the header's empty left side, so it never sits on a comic.
        <p className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[8.5rem] left-3 z-30 flex h-11 items-center text-left text-[12.5px] leading-tight text-accent" role="status">
          {notice}
        </p>
      )}

      {comic && !indexOpen && !sheetUp && !feedShown && (
        <SheetControls
          ref={footerRef}
          comic={comic}
          page={page}
          reading={!!reading}
          notice={notice}
          canPrev={canStep(-1)}
          canNext={canStep(1)}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onFlip={flip}
          onView={pageImage ? () => setViewing(true) : undefined}
          saveHref={saveHref}
          filmHref={film ? `${film}&download=1` : undefined}
          onShare={share}
          shareGlow={glowId === comic.id}
          onEdit={canEdit ? startEditing : undefined}
          onCompare={twinFor(comic) ? () => compareWith(comic, page?.id) : undefined}
          editing={editOpen}
          onRetry={canDrawMissing ? () => void drawMissing() : undefined}
          removing={removing}
          onConfirmRemove={remove}
          onCancelRemove={() => setRemoving(false)}
          right={dock}
          spread={
            spreadPages?.left && spreadPages.right
              ? {
                  left: pageLabel(comic, spreadPages.left),
                  right: pageLabel(comic, spreadPages.right),
                  side: spreadSide,
                  onSide: pickSide,
                }
              : undefined
          }
          ticks={sheets.map((_, i) => (reading ? `Sheet ${i + 1}` : (visible[i]?.title ?? `Comic ${i + 1}`)))}
          current={index}
          onTick={goTo}
        />
      )}

      {editOpen && details && comic && (
        <EditPanel
          ref={panelRef}
          comic={comic}
          page={page}
          info={info}
          admin={admin}
          docked={wide}
          marks={marks}
          onUndoMark={() => setMarks((list) => list.slice(0, -1))}
          onClearMarks={() => setMarks([])}
          canPrev={canStepPage(-1)}
          canNext={canStepPage(1)}
          onPrev={() => stepPage(-1)}
          onNext={() => stepPage(1)}
          onClose={() => setDetails(false)}
          onChanged={changed}
          onRemoveComic={() => {
            stopEditing();
            setRemoving(true);
          }}
          copying={copying}
          mine={mine}
          onCopied={copied}
          onBoard={() => setBoardOpen(true)}
        />
      )}
      {mounted && !(editOpen && details) && (
        <Agent
          ref={agent}
          panelRef={editOpen || agentOpen ? panelRef : undefined}
          info={info}
          open={chatShown}
          docked={wide}
          name={identity.name || undefined}
          where={editOpen ? "editing" : indexOpen ? "gallery" : reading ? "reading" : "shelf"}
          comic={indexOpen ? undefined : (comic ?? undefined)}
          page={page}
          pageLabel={comic && page ? pageLabel(comic, page) : undefined}
          editable={!!comic && canEditComic(comic)}
          copying={copying}
          marks={marks}
          people={peers.map((p) => p.name).filter(Boolean)}
          comics={visible}
          canPrev={canStepPage(-1)}
          canNext={canStepPage(1)}
          onPrev={() => stepPage(-1)}
          onNext={() => stepPage(1)}
          onOpen={() => setAgentOpen(true)}
          onClose={() => {
            setAgentOpen(false);
            if (editOpen) stopEditing();
          }}
          onStopEditing={stopEditing}
          onStarted={chatStarted}
          onChanged={changed}
          onCopied={copied}
          onClearMarks={() => setMarks([])}
          onGo={goFromChat}
        />
      )}
      {editOpen && boardOpen && comic && (
        <Board
          comic={comic}
          admin={admin}
          copying={copying}
          pageId={page?.id}
          onClose={() => setBoardOpen(false)}
          onChanged={changed}
          onCopied={copied}
          onPage={editPageById}
          marks={marks}
          onClearMarks={() => setMarks([])}
        />
      )}
      {sheetUp && notice && (
        <p className="pointer-events-none fixed inset-x-0 top-[max(4.5rem,env(safe-area-inset-top))] z-30 mx-auto w-max max-w-[90vw] glass rounded-full px-3 py-1.5 text-[12.5px] text-accent" role="status">
          {notice}
        </p>
      )}

      {comic && page?.status === "pending" && !!page.rev && !boardOpen && !indexOpen && (
        <RedrawVeil getRect={sheetRect} label={`Redrawing ${page.kind === "cover" ? "the cover" : page.kind === "back" ? "the back cover" : pageLabel(comic, page).split(" of ")[0].toLowerCase()}`} />
      )}
      {editOpen && !boardOpen && page?.status === "ready" && <MarkLayer getRect={sheetRect} marks={marks} onChange={setMarks} quiet={page.kind === "page"} />}
      {editOpen && !boardOpen && comic && page?.status === "ready" && page.kind === "page" && <LetterLayer getRect={sheetRect} comic={comic} page={page} />}
      {mounted && !editOpen && <HeroLayer getStage={getStage} session={session} hero={hero} suited={suited} hint={!touring} />}

      {indexOpen && !reading && (
        <div data-solo="gallery" className="absolute inset-0 z-20 overflow-y-auto overscroll-contain bg-stage px-4 pt-[calc(max(0.75rem,env(safe-area-inset-top))+4.5rem)] pb-16 sm:px-7">
          <ul className="mx-auto grid max-w-6xl grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(132px,1fr))] sm:gap-x-4 sm:gap-y-6">
            {visible.map((member) => {
              const cover = member.pages.find((p) => p.kind === "cover") ?? member.pages[0];
              const thumb = cover?.status === "ready" ? pageUrl(cover, 320) : undefined;
              return (
                <li key={member.id}>
                  <button
                    type="button"
                    onClick={() => {
                      stopEditing();
                      setSelectedId(member.id);
                      setShelfFace(0);
                      setIndexOpen(false);
                    }}
                    className="group block w-full text-left"
                  >
                    <span className="block aspect-[2/3] overflow-hidden rounded-[3px] bg-paper shadow-[0_1px_2px_rgb(0_0_0/0.15),0_12px_28px_-14px_rgb(0_0_0/0.5)] ring-1 ring-line transition-transform duration-200 group-hover:-translate-y-1 group-hover:-rotate-1">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element -- stored at thumbnail size already
                        <img src={thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      ) : (
                        <span className={`${quiet} grid h-full place-items-center text-mute`}>
                          {member.status === "generating" ? "Drawing…" : "No cover"}
                        </span>
                      )}
                    </span>
                    <span className="mt-2 block truncate text-[12.5px] font-medium">{member.title}</span>
                    <span className="block font-mono text-[10px] text-mute">
                      {styleOf(member).name}
                      {madeBy(member.artist) && ` · ${madeBy(member.artist)!.label}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mx-auto mt-12 max-w-6xl">
            <AccountLine />
          </div>
        </div>
      )}

      {viewing && comic && pageImage && (
        <PageViewer
          src={pageImage}
          alt={`${comic.title}, ${pageLabel(comic, page)}`}
          label={pageLabel(comic, page)}
          detail={viewDetail}
          onClose={() => setViewing(false)}
          onPrev={canStep(-1) ? () => step(-1) : undefined}
          onNext={canStep(1) ? () => step(1) : undefined}
        />
      )}

      {pending && (
        <PasscodePrompt
          error={pending.error}
          onCancel={() => setPending(null)}
          onUnlock={(value) => {
            setPasscode(value);
            const run = pending.run;
            setPending(null);
            guarded(run);
          }}
        />
      )}

      {costsOpen && admin && (
        <CostsPanel
          onClose={() => setCostsOpen(false)}
          onOpen={(id) => {
            const target = comics?.find((c) => c.id === id);
            setCostsOpen(false);
            setIndexOpen(false);
            if (target) open(target);
          }}
        />
      )}

      <Composer ref={composer} open={composing} info={info} onOpen={() => setComposing(true)} onClose={() => setComposing(false)} onStarted={started} />
    </main>
  );
}

function PasscodePrompt({ error, onCancel, onUnlock }: { error?: string; onCancel(): void; onUnlock(value: string): void }) {
  const [value, setValue] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/20 px-5" onClick={onCancel}>
      <form
        role="dialog"
        aria-label="Studio passcode"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) onUnlock(value.trim());
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        className="glass-panel w-full max-w-sm rounded-3xl p-5"
      >
        <p className="font-display text-2xl uppercase tracking-wide">Passcode</p>
        <p className="mt-1 text-[13px] leading-relaxed text-mute">Removing a comic needs the passcode.</p>
        {error && <p className="mt-2 text-[13px] text-accent">{error}</p>}
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          data-keep-paste
          className="mt-3 w-full rounded-lg border border-line bg-white/70 px-3 py-2.5 text-base outline-none focus:border-ink sm:text-[14px]"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={`${quiet} h-11 px-3 text-mute hover:text-ink`}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="glass-cta h-11 rounded-full px-5 font-mono text-[11px] uppercase tracking-[0.14em] disabled:opacity-40"
          >
            Unlock
          </button>
        </div>
      </form>
    </div>
  );
}
