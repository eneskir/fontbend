/**
 * The two strokes that grow out of a stem, each from two corners: the first at the stem, the second at the far side.
 *
 *   arch 90,78 0,0 380,510          the arch of n; from 380,500 to 0,-10 it is that of u
 *   bowl 90,78 0,-10 430,510        the bowl of b and p; from 430,-10 to 0,510 it is that of d and q
 *   arch 90,78 0,0 380,510/190,210  its roundings: 190 along the top, 210 down the side
 *   arch 90,78 round 0,0 380,510    its foot is a half circle
 *
 * The stem is a shape of its own, as thick as the stroke, with its outer edge at the first corner.
 */
import { branching, INNER, meeting, within } from "../core/joins";
import type { Pt } from "../core/svg";
import type { Pen } from "./stroke";

/** Whether a straight piece `left` between two curves on an edge `long` would look like a flat spot. */
export const short = (left: number, long: number) => left <= Math.max(long * 0.04, Math.min(40, long * 0.1));

/** A corner of an outline and how far a curve cuts it off on each side. */
export type Cut = Pt & { readonly before: number; readonly after: number };

/** How far below its top such a stroke leaves the stem: the 10 it stands above a letter's height, and a share of its thickness. */
const dropOf = (level: number) => 10 + 0.38 * level;
/** The least way from the stem to the highest place of the curve, as a share of the whole width: with less, a heavy stroke only makes a bump beside its stem. */
const RISING = 0.2;

/** The outline of an arch, or the outside of a bowl and the space in it. `less`: told where a radius had no room. */
export function grown(kind: "arch" | "bowl", { upright, level }: Pen, stem: Pt, far: Cut, less?: (corner: Pt & { asked: number; got: number }) => void, soft = false): Cut[][] {
  const w = Math.abs(far.x - stem.x), h = Math.abs(far.y - stem.y), sides = kind === "bowl" ? 2 : 1;
  if (w <= 2 * upright) throw new Error(`the ${kind} is ${Math.round(w)} wide, which leaves no space between two strokes of ${upright}: move its second corner`);
  if (h <= sides * level) throw new Error(`the ${kind} is ${Math.round(h)} high, which leaves no space in it: move its second corner`);
  const round = far.before || far.after, usual = Math.min(h / 2, w * 0.56), asked = round ? { rx: far.before, ry: far.after } : { rx: usual * 1.3, ry: usual };
  // The sides of a bowl run into each other where hardly a straight piece would be left between them.
  const rx = Math.min(asked.rx, w / 2), most = Math.min(asked.ry, h / sides), ry = kind === "bowl" && short(h - 2 * most, h) ? h / 2 : most;
  const further = rx > w / 2 - 1 ? Math.max(0, w * RISING - (w / 2 - upright)) : 0, side = rx - further;
  if (round && (rx < asked.rx * 0.97 || ry < asked.ry * 0.97)) less?.({ x: far.x, y: far.y, asked: Math.max(asked.rx, asked.ry), got: rx < asked.rx * 0.97 ? rx : ry });
  const near = { rx: rx + further, ry }, fork = branching(near, upright, dropOf(level)), at = fork ?? { ...meeting(near, upright, level), by: 0 };
  const ix = within(rx, upright, w / 2 - upright), iy = within(ry, level, kind === "bowl" ? h / 2 - level : h - level), kx = fork ? 1 : 0.45, ky = fork ? INNER : 0.45;
  // Written with the stem at the left and the arch at the top, then laid where the two corners are.
  const across = Math.sign(far.x - stem.x), up = Math.sign(far.y - stem.y), to = (x: number, y: number, before = 0, after = 0): Cut => ({ x: stem.x + across * x, y: stem.y + up * y, before, after });
  if (kind === "bowl") return [
    [to(at.by, 0, at.rx, at.ry), to(at.by, h, at.ry, at.rx), to(w, h, side, ry), to(w, 0, ry, side)],
    [to(upright, level, ix * kx, iy * ky), to(upright, h - level, iy * ky, ix * kx), to(w - upright, h - level, ix, iy), to(w - upright, level, iy, ix)],
  ];
  const foot = Math.max(0, Math.min(h * 0.45, h - at.ry, h - level - iy * ky)), end = soft ? upright / 2 : 0;
  return [[to(at.by, foot), to(at.by, h, at.ry, at.rx), to(w, h, side, ry), to(w, 0, end, end), to(w - upright, 0, end, end), to(w - upright, h - level, iy, ix), to(upright, h - level, ix * kx, iy * ky), to(upright, foot)]];
}
