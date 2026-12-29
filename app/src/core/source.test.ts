import { describe, expect, it } from "vitest";
import { blankFont } from "./blank";
import { glyphMap } from "./cmap";
import { drawLetters, type Drawings } from "./draw";
import { kitPairs, withKitPairs } from "./evenPairs";
import { outline, segments, type Glyph } from "./glyf";
import { glyphNames } from "./glyphNames";
import { isGlyphs, parseOpenStep } from "./glyphsRead";
import { KIT, kitDrawings } from "./kit";
import { readFontFile } from "./open";
import { advances, nameText, toOtf } from "./otf";
import { writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { oval } from "./shapeEdit";
import { drawnOutline, type Drawn } from "./shapes";
import { kernRows, toUfo } from "./ufo";
import { contourOf, parsePlist, parseXml, type SourcePoint } from "./ufoRead";
import { makeZip, readZip, type ZipEntry } from "./zip";

const enc = (s: string) => new TextEncoder().encode(s);
const open = async (bytes: Uint8Array) => {
  const r = await readFontFile(bytes, async (b) => b);
  if (!r.ok) throw new Error(r.problem.kind === "broken" ? r.problem.why : r.problem.kind);
  return { ...r.file, tables: readTables(r.file.bytes) };
};
const gidOf = (tables: Map<string, Uint8Array>, c: string) => glyphMap(tables.get("cmap")!).get(c.codePointAt(0)!)!;
/** A letter's points as text, and the room between two letters. */
const points = (tables: Map<string, Uint8Array>, c: string) => outline(tables, gidOf(tables, c))!.points.map((p) => `${p.x},${p.y}${p.on ? "" : "*"}`).join(" ");
const room = (tables: Map<string, Uint8Array>, pair: string) => kernRows(tables.get("GPOS"), advances(tables).length).get(gidOf(tables, pair[0]!))?.[gidOf(tables, pair[1]!)] ?? 0;

const plist = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${body}</dict></plist>`;
const glif = (name: string, hex: string, width: number, body: string) => `<?xml version="1.0"?><glyph name="${name}" format="2"><advance width="${width}"/>${hex ? `<unicode hex="${hex}"/>` : ""}<outline>${body}</outline></glyph>`;
const at = (x: number, y: number, type = "") => `<point x="${x}" y="${y}"${type ? ` type="${type}"` : ""}/>`;
/** A square running counter-clockwise, as PostScript sources draw. */
const SQUARE = `<contour>${at(100, 0, "line")}${at(300, 0, "line")}${at(300, 200, "line")}${at(100, 200, "line")}</contour>`;
type Glif = [name: string, hex: string, width: number, body: string];
const ufo = (glyphs: Glif[], more: Record<string, string> = {}, folder = "Test.ufo/"): ZipEntry[] => [
  ["metainfo.plist", plist("<key>formatVersion</key><integer>3</integer>")],
  ["glyphs/contents.plist", plist(glyphs.map(([n]) => `<key>${n}</key><string>${n}.glif</string>`).join(""))],
  ...glyphs.map(([n, hex, w, body]) => [`glyphs/${n}.glif`, glif(n, hex, w, body)]),
  ...Object.entries(more),
].map(([name, text]) => ({ name: folder + name!, bytes: enc(text!) }));

describe("a font source opened as a font", () => {
  it("brings back a font Fontbend saved as a UFO, point for point, with its pairs and names", async () => {
    const letters = kitDrawings(KIT), ttf = withKitPairs(drawLetters(blankFont(), letters), kitPairs(KIT, {})), was = readTables(ttf);
    const now = (await open(await makeZip(toUfo(ttf, "Blank-Regular.ufo")))).tables;
    expect(glyphNames(now)).toEqual(glyphNames(was));
    expect(advances(now)).toEqual(advances(was));
    // A point drawn twice in a row is kept once.
    const once = (g: Glyph) => g.points.filter((p, i) => { const q = g.points[i - 1]; return !(q && p.on && q.on && p.x === q.x && p.y === q.y); });
    for (let g = 1; g < advances(was).length; g++) expect(outline(now, g)!.points, `glyph ${g}`).toEqual(once(outline(was, g)!));
    const pairs = (t: Map<string, Uint8Array>) => [...kernRows(t.get("GPOS"), advances(t).length)].map(([g, row]) => `${g}: ${[...row].flatMap((n, b) => (n ? [`${b} ${n}`] : [])).join(", ")}`).filter((r) => !r.endsWith(": ")).sort();
    expect(pairs(now)).toEqual(pairs(was));
    for (const id of [1, 2, 4, 6]) expect(nameText(now, id)).toBe(nameText(was, id));
    for (const field of [4, 6, 8]) expect(view(now.get("hhea")!).getInt16(field)).toBe(view(was.get("hhea")!).getInt16(field));
  });

  it("leaves out a letter whose accent the source lacks, and measures only letters it has", async () => {
    const { tables } = await open(await makeZip(ufo([["A", "0041", 400, SQUARE], ["Aacute", "00C1", 400, `<component base="A"/><component base="acutecomb"/>`]])));
    expect([...glyphMap(tables.get("cmap")!).keys()]).toEqual([0x41]);
    const os2 = view(tables.get("OS/2")!);
    expect([os2.getInt16(86), os2.getInt16(88)]).toEqual([0, 0]);
  });

  it("keeps the version, width, style, permissions, one width and underline a UFO states", async () => {
    const info = plist("<key>familyName</key><string>Test</string><key>styleMapStyleName</key><string>italic</string><key>versionMajor</key><integer>2</integer><key>versionMinor</key><integer>345</integer><key>openTypeOS2WidthClass</key><integer>3</integer><key>openTypeOS2Type</key><array><integer>2</integer><integer>8</integer></array><key>postscriptIsFixedPitch</key><true/><key>postscriptUnderlinePosition</key><integer>-75</integer><key>postscriptUnderlineThickness</key><integer>40</integer>");
    const { tables, italic } = await open(await makeZip(ufo([["A", "0041", 400, SQUARE]], { "fontinfo.plist": info }))), os2 = view(tables.get("OS/2")!), post = view(tables.get("post")!);
    expect([italic, os2.getUint16(6), os2.getUint16(8), post.getInt16(8), post.getInt16(10), post.getUint32(12)]).toEqual([true, 3, 260, -75, 40, 1]);
    expect(view(tables.get("head")!).getUint32(4) / 65536).toBeCloseTo(2.345, 4);
  });

  it("says that feature code was left out wherever it stands in the file, and not for a language list alone", async () => {
    const said = async (fea: string) => (await open(await makeZip(ufo([["A", "0041", 400, SQUARE]], { "features.fea": fea })))).picked!.features;
    expect(await said("languagesystem DFLT dflt; feature liga { sub A by A; } liga;")).toBe(true);
    expect(await said("languagesystem DFLT dflt; # feature liga")).toBe(false);
  });

  it("opens the regular one of a family in a zip, not a style that starts with Roman or Book", async () => {
    const font = blankFont(), first = async (...names: string[]) => (await open(await makeZip(names.map((n) => ({ name: `${n}.ttf`, bytes: font }))))).picked!.name;
    expect(await first("Tree-Bold", "Tree-BookItalic", "Tree-Regular")).toBe("Tree-Regular.ttf");
    expect(await first("Roman-Bold", "Roman-Regular[wght]")).toBe("Roman-Regular[wght].ttf");
    expect(await first("Tree-Regular-Italic", "Tree-Regular")).toBe("Tree-Regular.ttf");
    expect(await first("Tree-RegularItalic[wght]", "Tree-Regular[wght]")).toBe("Tree-Regular[wght].ttf");
    expect(await first("Tree-Black", "Tree-BookItalic", "Tree-Book")).toBe("Tree-Book.ttf");
  });

  it("leaves out a glyph kept out of the font, unless it is part of another", async () => {
    const { tables } = await open(await makeZip(ufo([["A", "0041", 400, SQUARE], ["B", "0042", 400, SQUARE], ["C", "0043", 400, SQUARE], ["D", "0044", 400, '<component base="C"/>']], {
      "lib.plist": plist("<key>public.skipExportGlyphs</key><array><string>B</string><string>C</string></array>"),
      "kerning.plist": plist("<key>A</key><dict><key>B</key><integer>-50</integer><key>D</key><integer>-30</integer></dict>") })));
    expect([...glyphMap(tables.get("cmap")!).keys()].filter((c) => c > 64 && c < 70)).toEqual([65, 68]);
    expect(advances(tables)).toHaveLength(4);
    expect(room(tables, "AD")).toBe(-30);
  });

  it("refuses a zip whose file changed on the way", async () => {
    const zip = await makeZip([{ name: "a.txt", bytes: enc("ABC") }]), at = zip.findIndex((b, i) => b === 65 && zip[i + 1] === 66 && zip[i + 2] === 67);
    expect(at).toBeGreaterThan(0);
    zip[at] = 64;
    await expect(readZip(zip)).rejects.toThrow("damaged");
  });

  it("keeps the curves and points of a letter drawn by hand in the UFO", async () => {
    const o: Drawn = { advance: 600, shapes: [oval("add", { x: 50, y: 0 }, { x: 550, y: 500 }), oval("cut", { x: 150, y: 100 }, { x: 450, y: 400 })] };
    const hand = { o: { ...drawnOutline(o)!, shapes: o.shapes } }, ttf = drawLetters(blankFont(), hand);
    const glif = (h: Drawings) => new TextDecoder().decode(toUfo(ttf, "A.ufo", h).find((f) => f.name.endsWith("/o.glif"))!.bytes);
    expect(glif({}).match(/type="qcurve"/g)!.length).toBeGreaterThan(8);
    expect([glif(hand).match(/type="curve" smooth="yes"/g)!.length, glif(hand).match(/<point/g)!.length]).toEqual([8, 24]);
    // The letter is the same one, and a drawing the font no longer holds is left out.
    const area = async (h: Drawings) => { const { tables } = await open(await makeZip(toUfo(ttf, "A.ufo", h))), p = outline(tables, gidOf(tables, "o"))!; return segments(p).flat().reduce((n, s) => n + s.x0 * s.y1 - s.x1 * s.y0, 0); };
    expect(Math.abs((await area(hand)) / (await area({})) - 1)).toBeLessThan(0.02);
    expect(glif({ o: { ...hand.o, shapes: [oval("add", { x: 50, y: 0 }, { x: 550, y: 500 })] } })).toBe(glif({}));
  });

  it("turns PostScript contours round, makes cubic curves quadratic and leaves lone points out", async () => {
    const o = `<contour>${at(100, 0, "curve")}${at(200, 0)}${at(300, 100)}${at(300, 200, "curve")}${at(100, 200, "line")}</contour><contour>${at(50, 50, "move")}</contour>`;
    const { tables } = await open(await makeZip(ufo([["H", "0048", 400, SQUARE], ["O", "004F", 420, o]])));
    expect(points(tables, "H")).toBe("100,0 100,200 300,200 300,0");
    const area = (c: string) => { const p = outline(tables, gidOf(tables, c))!.points; return p.reduce((s, q, i) => s + q.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * q.y, 0); };
    expect(area("H")).toBe(-80000);
    expect(area("O")).toBeLessThan(0);
    expect(outline(tables, gidOf(tables, "O"))!.ends.length).toBe(1);
    expect(advances(tables).slice(-2)).toEqual([400, 420]);
  });

  it("keeps an accented letter's parts, and draws in a part that is turned or sized", async () => {
    const { tables } = await open(await makeZip(ufo([["A", "0041", 400, SQUARE], ["acute", "00B4", 200, SQUARE],
      ["Aacute", "00C1", 400, `<component base="A"/><component base="acute" xOffset="10" yOffset="300"/>`],
      ["Amirror", "2200", 400, `<component base="A" xScale="-1" yScale="0.5" xOffset="400"/>`]])));
    const data = (c: string) => { const g = gidOf(tables, c); return view(tables.get("glyf")!.subarray(view(tables.get("loca")!).getUint32(g * 4))).getInt16(0); };
    expect(data("Á")).toBe(-1);
    expect(outline(tables, gidOf(tables, "Á"))!.points.map((p) => p.y).sort((a, b) => a - b)).toEqual([0, 0, 200, 200, 300, 300, 500, 500]);
    expect(data("\u2200")).toBe(1);
    const mirrored = outline(tables, gidOf(tables, "\u2200"))!.points;
    expect(mirrored.reduce((s, q, i) => s + q.x * mirrored[(i + 1) % 4]!.y - mirrored[(i + 1) % 4]!.x * q.y, 0)).toBe(-40000);
    await expect(async () => open(await makeZip(ufo([["A", "0041", 400, `<component base="B"/>`], ["B", "0042", 400, `<component base="A"/>`]])))).rejects.toThrow("made of itself");
  });

  it("puts a part that hangs on another's point where the two meet, in the font and in its UFO", async () => {
    const { bytes } = await open(await makeZip(ufo([["A", "0041", 400, SQUARE], ["B", "0042", 600, SQUARE]]))), tables = readTables(bytes), [A, B] = [gidOf(tables, "A"), gidOf(tables, "B")];
    const plain = outline(tables, A)!.points, data = new Uint8Array(22), w = view(data), out = new Map([...tables].filter(([tag]) => tag !== "fvar" && tag !== "gvar"));
    w.setInt16(0, -1); w.setUint16(10, 0x22); w.setUint16(12, A); w.setUint16(16, 0); w.setUint16(18, A); w.setUint8(20, 2); w.setUint8(21, 0);
    writeGlyphs(tables, out, new Map([[B, { data, lsb: 0 }]]));
    const moved = plain.map((p) => ({ ...p, x: p.x + plain[2]!.x - plain[0]!.x, y: p.y + plain[2]!.y - plain[0]!.y }));
    expect(outline(out, B)!.points).toEqual([...plain, ...moved]);
    const glyph = toUfo(writeFont(bytes, out), "Test").find((f) => f.name.endsWith("glif") && new TextDecoder().decode(f.bytes).includes('hex="0042"'))!;
    expect(new TextDecoder().decode(glyph.bytes)).not.toContain("<component");
  });

  it("spaces pairs by letter before by group, as UFO orders them", async () => {
    const row = (a: string, cells: [string, number][]) => `<key>${a}</key><dict>${cells.map(([b, n]) => `<key>${b}</key><integer>${n}</integer>`).join("")}</dict>`;
    const list = (name: string, glyphs: string[]) => `<key>${name}</key><array>${glyphs.map((g) => `<string>${g}</string>`).join("")}</array>`;
    const letters: Glif[] = [..."ABVWX"].map((c) => [c, `00${c.charCodeAt(0).toString(16)}`, 400, SQUARE]);
    const { tables } = await open(await makeZip(ufo(letters, {
      "groups.plist": plist(list("public.kern1.A", ["A", "B"]) + list("public.kern2.V", ["V", "W"])),
      "kerning.plist": plist(row("public.kern1.A", [["public.kern2.V", -80], ["W", -70]]) + row("A", [["public.kern2.V", -60], ["V", 0]]) + row("X", [["gone", -10], ["X", 25]])),
    })));
    expect(Object.fromEntries(["AV", "AW", "BV", "BW", "XX", "VA", "AB"].map((p) => [p, room(tables, p)]))).toEqual({ AV: 0, AW: -60, BV: -80, BW: -70, XX: 25, VA: 0, AB: 0 });
  });

  it("opens the regular one of several fonts and says how many there were", async () => {
    const one = (style: string) => ufo([["H", "0048", 400, SQUARE]], { "fontinfo.plist": plist(`<key>familyName</key><string>Two</string><key>styleName</key><string>${style}</string>`), "features.fea": "feature liga {} liga;" }, `src/Two-${style}.ufo/`);
    const both = await open(await makeZip([...one("Bold"), ...one("Regular")]));
    expect(both.picked).toEqual({ name: "Two-Regular.ufo", of: 2, features: true });
    expect(both.family).toBe("Two");
    const ttf = drawLetters(blankFont(), kitDrawings(KIT)), packed = await open(await makeZip([{ name: "readme.txt", bytes: enc("hello") }, { name: "fonts/A-Bold.ttf", bytes: ttf }, { name: "fonts/A-Regular.otf", bytes: toOtf(ttf) }]));
    expect(packed.picked).toEqual({ name: "A-Regular.otf", of: 2, features: false });
    await expect(async () => open(await makeZip([{ name: "readme.txt", bytes: enc("hello") }]))).rejects.toThrow("without a font");
  });
});

describe("a Glyphs file opened as a font", () => {
  const masters = (named: string) => `fontMaster = ( { id = "M1"; ${named} = Bold; }, { id = "M2"; ${named} = Regular; ascender = 760; descender = "-240"; xHeight = 480; capHeight = 690; } );`;
  const two = `{ .appVersion = "1361"; familyName = "Old \\"One\\""; designer = "A B"; ${masters("weight")} unitsPerEm = 1000; versionMajor = 1; versionMinor = 5;
glyphs = (
{ glyphname = A; rightKerningGroup = A; layers = ( { layerId = "M1"; width = 1; }, { layerId = "M2"; width = 400; paths = ( { closed = 1; nodes = ( "300 0 LINE", "300 200 LINE", "100 200 LINE", "100 0 LINE" ); } ); } ); unicode = 0041; },
{ glyphname = acute; layers = ( { layerId = "M2"; width = 200; paths = ( { closed = 1; nodes = ( "10 0 OFFCURVE", "20 10 OFFCURVE", "20 20 CURVE SMOOTH", "0 20 LINE", "0 0 LINE" ); } ); } ); unicode = "00B4,02CA"; },
{ glyphname = Aacute; rightKerningGroup = A; layers = ( { layerId = "M2"; width = 400; components = ( { name = A; }, { name = acute; transform = "{1, 0, 0, 1, 90, 210}"; } ); } ); unicode = 00C1; },
{ glyphname = part; export = 0; layers = ( { layerId = "M2"; width = 5; } ); unicode = 0042; }
); kerning = { "M2" = { "@MMK_L_A" = { acute = -35; }; Aacute = { acute = 12; }; }; "M1" = { A = { A = 99; }; }; }; }`;
  const three = `{ .appVersion = "3148"; .formatVersion = 3; familyName = New; metrics = ( { type = ascender; }, { type = baseline; }, { type = "x-height"; } );
fontMaster = ( { id = m; name = "Light Italic"; metricValues = ( { over = 10; pos = 740; }, { over = "-10"; }, { pos = 470; } ); } );
glyphs = (
{ glyphname = A; kernRight = A; layers = ( { layerId = m; width = 400; shapes = ( { closed = 1; nodes = ( (300,0,l), (300,200,l), (100,200,l), (100,0,l) ); } ); } ); unicode = 65; },
{ glyphname = "A.turned"; kernLeft = T; layers = ( { layerId = m; width = 400; shapes = ( { ref = A; angle = 180; pos = (400,200); } ); } ); unicode = (11375,8704); }
); kerningLTR = { m = { "@MMK_L_A" = { "@MMK_R_T" = -20; }; }; }; features = ( { code = "sub A by A.turned;"; tag = ss01; } ); unitsPerEm = 1000; }`;

  it("reads format 2: the regular master, parts, groups and characters", async () => {
    const f = await open(enc(two)), t = f.tables;
    expect(f.picked).toEqual({ name: "Regular", of: 2, features: false });
    expect([f.family, f.version, nameText(t, 9)]).toEqual(['Old "One"', "Version 1.005", "A B"]);
    expect(outline(t, gidOf(t, "A"))!.points.length).toBe(4);
    expect(gidOf(t, "\u02CA")).toBe(gidOf(t, "\u00B4"));
    expect(gidOf(t, "B")).toBeUndefined();
    expect(outline(t, gidOf(t, "Á"))!.points.map((p) => p.y).reduce((a, b) => Math.max(a, b))).toBe(230);
    expect([room(t, "A\u00B4"), room(t, "Á\u00B4")]).toEqual([-35, 12]);
    expect([view(t.get("hhea")!).getInt16(4), view(t.get("hhea")!).getInt16(6), view(t.get("OS/2")!).getInt16(86)]).toEqual([760, -240, 480]);
  });

  it("reads format 3: its own points, parts, metrics and characters", async () => {
    const f = await open(enc(three)), t = f.tables;
    expect(f.picked).toEqual({ name: "Light Italic", of: 1, features: true });
    expect([nameText(t, 16), nameText(t, 17), view(t.get("OS/2")!).getUint16(4)]).toEqual(["New", "Light Italic", 300]);
    const box = (c: string) => { const p = outline(t, gidOf(t, c))!.points; return [Math.min(...p.map((q) => q.x)), Math.min(...p.map((q) => q.y)), Math.max(...p.map((q) => q.x)), Math.max(...p.map((q) => q.y))]; };
    expect(box("A")).toEqual([100, 0, 300, 200]);
    expect(box("\u2200")).toEqual([100, 0, 300, 200]);
    expect(room(t, "A\u2200")).toBe(-20);
    expect([view(t.get("hhea")!).getInt16(4), view(t.get("OS/2")!).getInt16(86)]).toEqual([740, 470]);
  });

  it("says that feature code kept before the features was left out, and not for a language list", async () => {
    const said = async (code: string) => (await open(enc(two.replace("unitsPerEm", `featurePrefixes = ( { code = "${code}"; name = Languagesystems; } ); unitsPerEm`)))).picked!.features;
    expect(await said("languagesystem DFLT dflt;")).toBe(false);
    expect(await said("feature liga { sub f i by fi; } liga;")).toBe(true);
  });

  it("says no to a file cut short, and takes no other text for a Glyphs file", async () => {
    await expect(open(enc(two.slice(0, 900)))).rejects.toThrow("breaks off");
    expect(isGlyphs('{ "name": "not a font" }')).toBe(false);
    expect(isGlyphs(three)).toBe(true);
    for (const start of ["{ unitsPerEm = 1000;", "// made by hand\n{ glyphs = (", "{ /* a note */ \"fontMaster\" = ("]) expect(isGlyphs(start)).toBe(true);
    expect(parseOpenStep('{ a = "x\\U0041\\012y\\\\"; /* note */ "b c" = (1, <00ff>,); // end\n }')).toEqual({ a: "xA\ny\\", "b c": ["1", "<00ff>"] });
    expect(() => parseOpenStep("(".repeat(5000))).toThrow("breaks off");
  });
});

describe("the parts of a source", () => {
  const p = (x: number, y: number, type: SourcePoint["type"] = null): SourcePoint => ({ x, y, type });
  it("draw a contour from points that name the segment ending at them", () => {
    expect(contourOf([p(0, 0, "line"), p(10, 0), p(10, 10), p(0, 10, "curve")])).toEqual({ start: { x: 0, y: 0 }, segs: [{ a: { x: 10, y: 0 }, b: { x: 10, y: 10 }, to: { x: 0, y: 10 } }, { to: { x: 0, y: 0 } }] });
    // Two handles in a row have a point of the curve halfway, which stays unwritten; a contour may have no other, and then starts at one.
    expect(contourOf([p(0, 0), p(10, 0), p(10, 10), p(0, 10)])).toEqual({ start: { x: 0, y: 5 }, segs: [{ c: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], to: { x: 0, y: 5 } }] });
    expect(contourOf([p(0, 0, "qcurve"), p(10, 0), p(10, 10)])).toEqual({ start: { x: 0, y: 0 }, segs: [{ c: [{ x: 10, y: 0 }, { x: 10, y: 10 }], to: { x: 0, y: 0 } }] });
    expect(contourOf([p(5, 5, "move")])).toBeNull();
    expect(contourOf([p(0, 0, "move"), p(10, 0, "line"), p(10, 10, "line")])!.segs.length).toBe(2);
  });

  it("read XML and property lists, and stop at a damaged one", () => {
    expect(parsePlist(plist("<key>a &amp; b</key><array><real>1.5</real><true/><string>&#xE9;<![CDATA[<x>]]></string></array><!-- no -->"))).toEqual({ "a & b": [1.5, true, "é<x>"] });
    expect(() => parseXml("<a><b></a>")).toThrow("closes nothing");
    expect(() => parseXml("<a><b/>")).toThrow("cut short");
  });

  it("come out of a zip as they went in, and a damaged or locked zip is turned down", async () => {
    const files = [{ name: "a/one.txt", bytes: enc("one ".repeat(500)) }, { name: "two", bytes: Uint8Array.of(1, 2, 3) }, { name: "empty", bytes: new Uint8Array(0) }], zip = await makeZip(files);
    expect([...await readZip(zip)]).toEqual(files.map((f) => [f.name, f.bytes]));
    await expect(readZip(zip.slice(0, zip.length - 30))).rejects.toThrow("end record");
    const directory = zip.length - 22 - view(zip).getUint32(zip.length - 10, true), locked = zip.slice(), long = zip.slice();
    locked[directory + 8] = 1;
    await expect(readZip(locked)).rejects.toThrow("password");
    view(long).setUint32(directory + 24, 0x7fffffff, true);
    await expect(readZip(long)).rejects.toThrow("more than a font needs");
    view(long).setUint32(directory + 24, 40, true);
    await expect(readZip(long)).rejects.toThrow("past its declared length");
  });
});
