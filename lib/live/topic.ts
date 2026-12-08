// Which channel a place lives on. Everyone on the live site shares its rooms.
// A copy of the site on someone's own machine has its own library, so it keeps
// to rooms of its own: otherwise its cursors turn up on the live site, and each
// side takes the other to comics it does not have.

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.local|.+\.test)$/;

/** `development`: the dev server is serving this page (true on any address, a phone on the network included). */
export function roomName(place: string, hostname: string, development: boolean): string {
  return development || LOCAL_HOST.test(hostname) ? `place:local:${place}` : `place:${place}`;
}
