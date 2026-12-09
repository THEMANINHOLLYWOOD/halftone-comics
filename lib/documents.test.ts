import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { documentText, fdxText, looksLikeScreenplay, rtfText, unzip } from "./documents";

/** A minimal zip with the given files, deflated. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(text.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(text.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

describe("reading written files", () => {
  it("reads a Final Draft screenplay the way it reads on the page", () => {
    const fdx = `<FinalDraft><Content>
      <Paragraph Type="Scene Heading"><Text>int. lighthouse - night</Text></Paragraph>
      <Paragraph Type="Action"><Text>Rain hammers the glass.</Text></Paragraph>
      <Paragraph Type="Character"><Text>Keeper</Text></Paragraph>
      <Paragraph Type="Dialogue"><Text>Not tonight. Not </Text><Text>again.</Text></Paragraph>
    </Content></FinalDraft>`;
    const text = fdxText(fdx);
    expect(text).toContain("INT. LIGHTHOUSE - NIGHT");
    expect(text).toContain("KEEPER");
    expect(text).toContain("Not tonight. Not again.");
    expect(looksLikeScreenplay(`${text}\n\nEXT. CLIFF - DAWN\nHe climbs.`)).toBe(true);
  });

  it("reads Word, PowerPoint and Highland files out of their zips", () => {
    const docx = zip({ "word/document.xml": "<w:document><w:p><w:r><w:t>INT. KITCHEN - DAY</w:t></w:r></w:p><w:p><w:r><w:t xml:space=\"preserve\">Ana &amp; Leo </w:t></w:r><w:r><w:t>argue.</w:t></w:r></w:p></w:document>" });
    expect(documentText("draft.docx", docx)).toBe("INT. KITCHEN - DAY\nAna & Leo argue.");
    const pptx = zip({ "ppt/slides/slide2.xml": "<p:sld><a:p><a:t>Second</a:t></a:p></p:sld>", "ppt/slides/slide1.xml": "<p:sld><a:p><a:t>First</a:t></a:p></p:sld>" });
    expect(documentText("deck.pptx", pptx)).toMatch(/Slide 1:\nFirst[\s\S]*Slide 2:\nSecond/);
    const highland = zip({ "text.fountain": "EXT. BEACH - DAWN\n\nShe walks." });
    expect(documentText("film.highland", highland)).toContain("EXT. BEACH - DAWN");
    expect(unzip(Buffer.from("not a zip at all"))).toBeNull();
  });

  it("reads RTF and leaves other formats alone", () => {
    expect(rtfText("{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}\\f0 Hello\\par World}")).toContain("Hello\nWorld");
    expect(documentText("photo.jpg", Buffer.from("x"))).toBeNull();
    expect(looksLikeScreenplay("Just some notes about a trip.")).toBe(false);
  });
});
