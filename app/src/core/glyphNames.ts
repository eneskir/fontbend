/** The two name lists font files refer to by number, and the names of a font's glyphs. */
import { glyphMap } from "./cmap";
import { view } from "./sfnt";

const list = (text: string): readonly string[] => text.trim().split(/\s+/);

/** The strings every CFF font shares, by number (Adobe Technical Note 5176, appendix A). */
export const CFF_STRINGS = list(`
  .notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven
  eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a
  b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft
  guillemotleft guilsinglleft guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis
  perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae
  dotlessi lslash oslash oe germandbls onesuperior logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior registered
  minus eth multiply threesuperior copyright Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde
  Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring atilde ccedilla eacute
  ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde oacute ocircumflex odieresis ograve otilde scaron uacute ucircumflex udieresis ugrave yacute ydieresis
  zcaron exclamsmall Hungarumlautsmall dollaroldstyle dollarsuperior ampersandsmall Acutesmall parenleftsuperior parenrightsuperior twodotenleader onedotenleader zerooldstyle
  oneoldstyle twooldstyle threeoldstyle fouroldstyle fiveoldstyle sixoldstyle sevenoldstyle eightoldstyle nineoldstyle commasuperior threequartersemdash periodsuperior questionsmall
  asuperior bsuperior centsuperior dsuperior esuperior isuperior lsuperior msuperior nsuperior osuperior rsuperior ssuperior tsuperior ff ffi ffl parenleftinferior parenrightinferior
  Circumflexsmall hyphensuperior Gravesmall Asmall Bsmall Csmall Dsmall Esmall Fsmall Gsmall Hsmall Ismall Jsmall Ksmall Lsmall Msmall Nsmall Osmall Psmall Qsmall Rsmall Ssmall
  Tsmall Usmall Vsmall Wsmall Xsmall Ysmall Zsmall colonmonetary onefitted rupiah Tildesmall exclamdownsmall centoldstyle Lslashsmall Scaronsmall Zcaronsmall Dieresissmall Brevesmall
  Caronsmall Dotaccentsmall Macronsmall figuredash hypheninferior Ogoneksmall Ringsmall Cedillasmall questiondownsmall oneeighth threeeighths fiveeighths seveneighths onethird
  twothirds zerosuperior foursuperior fivesuperior sixsuperior sevensuperior eightsuperior ninesuperior zeroinferior oneinferior twoinferior threeinferior fourinferior fiveinferior
  sixinferior seveninferior eightinferior nineinferior centinferior dollarinferior periodinferior commainferior Agravesmall Aacutesmall Acircumflexsmall Atildesmall Adieresissmall
  Aringsmall AEsmall Ccedillasmall Egravesmall Eacutesmall Ecircumflexsmall Edieresissmall Igravesmall Iacutesmall Icircumflexsmall Idieresissmall Ethsmall Ntildesmall Ogravesmall
  Oacutesmall Ocircumflexsmall Otildesmall Odieresissmall OEsmall Oslashsmall Ugravesmall Uacutesmall Ucircumflexsmall Udieresissmall Yacutesmall Thornsmall Ydieresissmall 001.000
  001.001 001.002 001.003 Black Bold Book Light Medium Regular Roman Semibold
`);

/** The glyph names a post table refers to by number (Apple's standard Macintosh order). */
const MAC_NAMES = list(`
  .notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three
  four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum
  underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave
  acircumflex adieresis atilde aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis otilde uacute ugrave
  ucircumflex udieresis dagger degree cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus lessequal
  greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta
  guillemotleft guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis
  fraction currency guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute
  Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron
  Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc
  Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat
`);

/** The names stored in a post table of format 2, by glyph; empty for any other format. */
function postNames(post: Uint8Array): string[] {
  const v = view(post);
  if (v.getUint32(0) !== 0x00020000) return [];
  const count = v.getUint16(32), own: string[] = [];
  for (let at = 34 + count * 2; at < post.length; at += 1 + post[at]!) own.push(String.fromCharCode(...post.subarray(at + 1, at + 1 + post[at]!)));
  return Array.from({ length: count }, (_, g) => {
    const n = v.getUint16(34 + g * 2);
    return (n < MAC_NAMES.length ? MAC_NAMES[n] : own[n - MAC_NAMES.length]) ?? "";
  });
}

/**
 * A name for every glyph: the font's own, else its ASCII character's or "uni" and the character's code, else its number.
 * Each is unique, starts with a letter (.notdef aside) and holds only what a CFF font and a UFO both take.
 */
export function glyphNames(tables: ReadonlyMap<string, Uint8Array>): string[] {
  const count = view(tables.get("maxp")!).getUint16(4), own = postNames(tables.get("post")!);
  const chars = new Map<number, number>();
  for (const [c, g] of glyphMap(tables.get("cmap")!)) if (!chars.has(g)) chars.set(g, c);
  // The standard names 3 to 97 are printable ASCII in order.
  const code = (c: number) => { if (c >= 0x20 && c <= 0x7e) return MAC_NAMES[c - 0x1d]!; const hex = c.toString(16).toUpperCase().padStart(4, "0"); return hex.length > 4 ? `u${hex}` : `uni${hex}`; };
  const used = new Set([".notdef"]);
  return Array.from({ length: count }, (_, g) => {
    if (g === 0) return ".notdef";
    const c = chars.get(g);
    const base = /^[A-Za-z_][A-Za-z0-9._]{0,62}$/.test(own[g] ?? "") ? own[g]! : c === undefined ? `glyph${String(g).padStart(5, "0")}` : code(c);
    let name = base;
    for (let n = 1; used.has(name); n++) name = `${base.slice(0, 56)}.alt${n}`;
    used.add(name);
    return name;
  });
}

/** post with every glyph's name in it, or without names where the font has none to give. */
export function writePost(old: Uint8Array | undefined, names: readonly string[] | null): Uint8Array {
  const head = new Uint8Array(32);
  if (old) head.set(old.subarray(0, 32));
  if (!names || names.length + 258 > 0xffff || names.some((n) => !n || n.length > 63)) { view(head).setUint32(0, 0x00030000); return head; }
  view(head).setUint32(0, 0x00020000);
  const out = new Uint8Array(34 + names.length * 2 + names.reduce((n, s) => n + 1 + s.length, 0)), w = view(out);
  out.set(head);
  w.setUint16(32, names.length);
  let at = 34 + names.length * 2;
  names.forEach((name, g) => {
    w.setUint16(34 + g * 2, 258 + g);
    out[at++] = name.length;
    for (const c of name) out[at++] = c.charCodeAt(0) & 0xff;
  });
  return out;
}
