// Telling pictures apart: the same page stored at another size is the same
// picture (swap it in without going back to bare paper); another page, or a
// redraw of it (a new revision in its file name), is a different one.

export function samePicture(a: string, b: string): boolean {
  const subject = (source: string) => source.split("?")[0].replace(/\.w\d+(\.[a-z0-9]+)$/i, "$1");
  return subject(a) === subject(b);
}
