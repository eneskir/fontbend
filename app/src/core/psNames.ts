/** The names PostScript fonts give their glyphs, and the characters they stand for. */

const words = (s: string) => s.trim().split(/\s+/);

const ASCII = words(`space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven
  eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft
  a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde`);

/** Adobe's standard encoding: a glyph's name by its code. */
export const STANDARD: readonly (string | undefined)[] = (() => {
  const out: (string | undefined)[] = [];
  const from = (code: number, names: readonly string[]) => names.forEach((n, i) => { if (n !== ".") out[code + i] = n; });
  from(32, ASCII);
  from(161, words("exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl . endash dagger daggerdbl periodcentered . paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand . questiondown . grave acute circumflex tilde macron breve dotaccent dieresis . ring cedilla . hungarumlaut ogonek caron emdash"));
  from(225, words("AE . ordfeminine . . . . Lslash Oslash OE ordmasculine . . . . . ae . . . dotlessi . . lslash oslash oe germandbls"));
  return out;
})();

/** Names that tell neither a letter with its accent nor a code, each with its character's code. */
const SIGNS: ReadonlyMap<string, number> = new Map([...`
  quoteright 2019 quoteleft 2018 quotesingle 27 grave 60 acute b4 circumflex 2c6 tilde 2dc macron af breve 2d8 dotaccent 2d9 dieresis a8 ring 2da cedilla b8 hungarumlaut 2dd ogonek 2db caron 2c7
  exclamdown a1 cent a2 sterling a3 fraction 2044 yen a5 florin 192 section a7 currency a4 quotedblleft 201c quotedblright 201d guillemotleft ab guillemotright bb guilsinglleft 2039 guilsinglright 203a
  fi fb01 fl fb02 ff fb00 ffi fb03 ffl fb04 endash 2013 emdash 2014 dagger 2020 daggerdbl 2021 periodcentered b7 middot b7 paragraph b6 bullet 2022 quotesinglbase 201a quotedblbase 201e ellipsis 2026 perthousand 2030 questiondown bf
  AE c6 ae e6 OE 152 oe 153 ordfeminine aa ordmasculine ba Lslash 141 lslash 142 Oslash d8 oslash f8 dotlessi 131 germandbls df Eth d0 eth f0 Thorn de thorn fe Dcroat 110 dcroat 111 Dslash 110 dmacron 111
  Hbar 126 hbar 127 Tbar 166 tbar 167 Eng 14a eng 14b kgreenlandic 138 longs 17f IJ 132 ij 133 Ldot 13f ldot 140 napostrophe 149 Idot 130
  copyright a9 registered ae trademark 2122 degree b0 plusminus b1 mu b5 multiply d7 divide f7 minus 2212 brokenbar a6 logicalnot ac onesuperior b9 twosuperior b2 threesuperior b3 onequarter bc onehalf bd threequarters be
  Euro 20ac euro 20ac franc 20a3 lira 20a4 notequal 2260 lessequal 2264 greaterequal 2265 approxequal 2248 infinity 221e partialdiff 2202 summation 2211 product 220f integral 222b radical 221a lozenge 25ca Delta 2206 Omega 2126 pi 3c0 estimated 212e
  arrowleft 2190 arrowup 2191 arrowright 2192 arrowdown 2193 nbspace a0 nonbreakingspace a0 sfthyphen ad softhyphen ad
  Alpha 391 Beta 392 Gamma 393 Epsilon 395 Zeta 396 Eta 397 Theta 398 Iota 399 Kappa 39a Lambda 39b Mu 39c Nu 39d Xi 39e Omicron 39f Pi 3a0 Rho 3a1 Sigma 3a3 Tau 3a4 Upsilon 3a5 Phi 3a6 Chi 3a7 Psi 3a8
  alpha 3b1 beta 3b2 gamma 3b3 delta 3b4 epsilon 3b5 zeta 3b6 eta 3b7 theta 3b8 iota 3b9 kappa 3ba lambda 3bb nu 3bd xi 3be omicron 3bf rho 3c1 sigma1 3c2 sigma 3c3 tau 3c4 upsilon 3c5 phi 3c6 chi 3c7 psi 3c8 omega 3c9
  Alphatonos 386 Epsilontonos 388 Etatonos 389 Iotatonos 38a Omicrontonos 38c Upsilontonos 38e Omegatonos 38f iotadieresistonos 390 Iotadieresis 3aa Upsilondieresis 3ab alphatonos 3ac epsilontonos 3ad etatonos 3ae iotatonos 3af upsilondieresistonos 3b0
  iotadieresis 3ca upsilondieresis 3cb omicrontonos 3cc upsilontonos 3cd omegatonos 3ce tonos 384 dieresistonos 385
`.matchAll(/(\S+) ([0-9a-f]+)/g)].map((m) => [m[1]!, parseInt(m[2]!, 16)]));

/** Accents by name, as the marks that join the letter before them. */
const ACCENT: Readonly<Record<string, number>> = { grave: 0x300, acute: 0x301, circumflex: 0x302, tilde: 0x303, macron: 0x304, breve: 0x306, dotaccent: 0x307, dot: 0x307, dieresis: 0x308, ring: 0x30a, hungarumlaut: 0x30b, dblacute: 0x30b, caron: 0x30c, cedilla: 0x327, ogonek: 0x328, commaaccent: 0x327 };
/** Romanian writes a comma under these two, not a cedilla. */
const COMMA: Readonly<Record<string, number>> = { S: 0x218, s: 0x219, T: 0x21a, t: 0x21b };

/** Cyrillic letters as Adobe numbered them, in the alphabet's order: "afii10017" is the capital A. */
function cyrillic(n: number): number | null {
  if (n >= 10017 && n <= 10049) return n === 10023 ? 0x401 : n < 10023 ? 0x410 + n - 10017 : 0x416 + n - 10024;
  if (n >= 10065 && n <= 10097) return n === 10071 ? 0x451 : n < 10071 ? 0x430 + n - 10065 : 0x436 + n - 10072;
  if (n >= 10050 && n <= 10062) return n === 10050 ? 0x490 : n === 10062 ? 0x40e : 0x402 + n - 10051;
  if (n >= 10098 && n <= 10110) return n === 10098 ? 0x491 : n === 10110 ? 0x45e : 0x452 + n - 10099;
  return ({ 10145: 0x40f, 10193: 0x45f, 61352: 0x2116, 57636: 0x20aa } as Readonly<Record<number, number>>)[n] ?? null;
}

const ACCENTED = new RegExp(`^([A-Za-z])(${Object.keys(ACCENT).join("|")})$`), PLAIN = new Map(ASCII.map((n, i) => [n, 32 + i]));

/** The characters a glyph's name stands for; none for a name of its own, or for another shape of a letter ("a.sc"). */
export function charsOfName(name: string): number[] {
  const sign = SIGNS.get(name) ?? PLAIN.get(name);
  if (sign) return [sign];
  const code = name.match(/^uni([0-9A-F]{4})$/)?.[1] ?? name.match(/^u([0-9A-F]{4,6})$/)?.[1], afii = name.match(/^afii(\d{5})$/)?.[1];
  if (code) return [parseInt(code, 16)];
  if (afii) { const c = cyrillic(Number(afii)); return c === null ? [] : [c]; }
  const [, letter, accent] = name.match(ACCENTED) ?? [];
  if (!letter || !accent) return [];
  const comma = accent === "commaaccent" ? COMMA[letter] : undefined, whole = [...(letter + String.fromCharCode(ACCENT[accent]!)).normalize("NFC")];
  return comma ? [comma] : whole.length === 1 ? [whole[0]!.codePointAt(0)!] : [];
}
