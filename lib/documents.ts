// Text out of the files people write stories in: screenplays above all
// (Final Draft, Fountain, Highland, Celtx), and Word, PowerPoint, Excel and
// RTF files, read here rather than sent to a model that may not open them.

import { inflateRawSync } from "node:zlib";

/** The files in a zip archive (docx, pptx, xlsx, highland and celtx are all zips), by name. Null when it is not one. */
export function unzip(buffer: Buffer, wanted: (name: string) => boolean = () => true, limit = 60 * 1024 * 1024): Map<string, Buffer> | null {
  // The end-of-central-directory record sits in the last 64 KB.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count && at + 46 <= buffer.length; n += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extra + comment;
    if (!wanted(name) || name.endsWith("/")) continue;
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const packed = buffer.subarray(start, start + size);
    try {
      const data = method === 0 ? packed : method === 8 ? inflateRawSync(packed, { maxOutputLength: limit }) : null;
      if (!data) continue;
      total += data.length;
      if (total > limit) break;
      files.set(name, data);
    } catch {
      // A damaged entry is skipped; the rest may still read.
    }
  }
  return files;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Decode the few XML/HTML entities that turn up in documents. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const tidy = (text: string) =>
  text
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** A Final Draft screenplay (.fdx), laid out the way a screenplay reads. */
export function fdxText(xml: string): string {
  const lines: string[] = [];
  for (const match of xml.matchAll(/<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g)) {
    const type = /Type="([^"]*)"/.exec(match[1])?.[1] ?? "Action";
    const words = decodeEntities([...match[2].matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)].map((t) => t[1]).join("")).trim();
    if (!words) continue;
    if (type === "Scene Heading") lines.push("", words.toUpperCase());
    else if (type === "Character") lines.push("", `    ${words.toUpperCase()}`);
    else if (type === "Parenthetical") lines.push(`  ${words}`);
    else if (type === "Dialogue") lines.push(`  ${words}`);
    else if (type === "Transition") lines.push("", words.toUpperCase());
    else lines.push("", words);
  }
  return tidy(lines.join("\n"));
}

/** Word: the paragraphs of word/document.xml. */
function docxText(files: Map<string, Buffer>): string {
  const xml = files.get("word/document.xml")?.toString("utf8") ?? "";
  const paragraphs = xml.split(/<\/w:p>/).map((p) =>
    decodeEntities(
      [...p.replace(/<w:tab\/>/g, "<w:t>\t</w:t>").replace(/<w:br\/>/g, "<w:t>\n</w:t>").matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
        .map((m) => m[1])
        .join(""),
    ),
  );
  return tidy(paragraphs.join("\n"));
}

/** Text from any XML: the words between the tags, one block per closing paragraph-like tag. */
function xmlWords(xml: string): string {
  return tidy(decodeEntities(xml.replace(/<\/(a:p|p|si|row|div|h\d|li|br)>/g, "\n").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ")));
}

/** Plain words from RTF: control words and groups dropped. Rough, but enough for a story. */
export function rtfText(rtf: string): string {
  return tidy(
    rtf
      .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|\*)(?:[^{}]|\{[^{}]*\})*\}/g, "")
      .replace(/\\par[d]?\b ?/g, "\n")
      .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u(-?\d+)\??/g, (_, n: string) => String.fromCharCode((Number(n) + 65536) % 65536))
      .replace(/\{\\\*[^{}]*\}/g, "")
      .replace(/\\[a-z]+-?\d* ?/gi, "")
      .replace(/[{}]/g, ""),
  );
}

/** HTML down to its words. */
export function htmlWords(html: string): string {
  return xmlWords(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ""));
}

/** The extensions read here, with what they are. */
export const WRITTEN = new Set(["fdx", "fountain", "spmd", "highland", "celtx", "docx", "pptx", "xlsx", "rtf", "odt"]);

/**
 * The words in a written file, or null when this is not a format read here
 * (or nothing could be read from it).
 */
export function documentText(name: string, buffer: Buffer): string | null {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!WRITTEN.has(ext)) return null;
  let text = "";
  if (ext === "fdx") text = fdxText(buffer.toString("utf8"));
  else if (ext === "fountain" || ext === "spmd") text = tidy(buffer.toString("utf8"));
  else if (ext === "rtf") text = rtfText(buffer.toString("latin1"));
  else {
    const files = unzip(buffer, (n) => /\.(xml|fountain|md|txt|html?)$/i.test(n));
    if (!files) return null;
    if (ext === "docx") text = docxText(files);
    else if (ext === "odt") text = xmlWords(files.get("content.xml")?.toString("utf8") ?? "");
    else if (ext === "pptx")
      text = [...files.entries()]
        .filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort(([a], [b]) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
        .map(([, data], i) => `Slide ${i + 1}:\n${xmlWords(data.toString("utf8"))}`)
        .join("\n\n");
    else if (ext === "xlsx") text = xmlWords(files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "");
    else if (ext === "highland") {
      const entry = [...files.entries()].find(([n]) => /\.(fountain|md|txt)$/i.test(n));
      text = entry ? tidy(entry[1].toString("utf8")) : "";
    } else if (ext === "celtx") {
      const pages = [...files.entries()].filter(([n]) => /\.html?$/i.test(n));
      text = pages.map(([, data]) => htmlWords(data.toString("utf8"))).join("\n\n");
    }
  }
  return text.trim() ? text : null;
}

/** Does this read like a screenplay: scene headings (INT. / EXT.) and dialogue under character cues? */
export function looksLikeScreenplay(text: string): boolean {
  const sample = text.slice(0, 60_000);
  const headings = sample.match(/^\s*(?:\d+\s*)?(?:INT\.|EXT\.|INT\/EXT\.|I\/E\.|EST\.)\s+\S/gim)?.length ?? 0;
  return headings >= 2;
}
