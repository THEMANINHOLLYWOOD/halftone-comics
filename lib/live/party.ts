// Screens are your own. Two people who link screens form a party: from then
// on what one opens or turns, the others see too, until they unlink. And who
// counts as still here, given that the room's own list runs seconds behind
// what people say to each other directly.

/** How long someone we heard from, but the room does not list, is kept. */
export const KEEP_MS = 6000;

/** Is a message from someone in `theirs` meant for someone in `mine`? On your own (""), nothing is. */
export function sameParty(mine: string, theirs: unknown): boolean {
  return mine !== "" && mine === theirs;
}

export function newParty(): string {
  return crypto.randomUUID().slice(0, 13);
}

/** Still here: listed by the room, or heard from within the last few seconds. */
export function keepPeer(present: boolean, heard: number, now: number): boolean {
  return present || (heard > 0 && now - heard < KEEP_MS);
}
