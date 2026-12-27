/**
 * The low-poly skin's materials, and the shape every palette over them has.
 *
 * A palette is one colour per material name. The low-poly look paints with
 * `LOWPOLY`; another skin built on this geometry (`src/skins/stylized/`) hands
 * its own through `Look.palette`, and every mesh builder reads the look's,
 * never this table directly. It lives apart from `palette.ts` so `look.ts` can
 * hold it without the two importing each other.
 */

import { rgb, type Rgb } from "./mesh";

export const LOWPOLY = {
  grass: rgb("#7fae5a"),
  grassDry: rgb("#a7b865"),
  path: rgb("#c9a978"),
  shore: rgb("#d8c99a"),
  bark: rgb("#7a5a44"),
  leaf: rgb("#5f9b4c"),
  leafLight: rgb("#86b55a"),
  pine: rgb("#3f7a5a"),
  autumn: rgb("#d08a3e"),
  ash: rgb("#9cbf6a"),
  bush: rgb("#6aa452"),
  rock: rgb("#9a9a96"),
  rockDark: rgb("#7b7c7d"),
  snow: rgb("#f2f4f2"),
  cliff: rgb("#c98b5e"),
  mesaTop: rgb("#9cb565"),
  wall: rgb("#bdb4a4"),
  roof: rgb("#b9584a"),
  mushroomCap: rgb("#d9574a"),
  mushroomStem: rgb("#efe6d2"),
  bone: rgb("#e6dcc0"),
  socket: rgb("#2a2224"),
  trail: rgb("#f4faff"),
  fire: rgb("#ffb347"),
  fireCore: rgb("#fff1b0"),
  frost: rgb("#bfe9ff"),
  smoke: rgb("#7a7471"),
  ember: rgb("#ff7d3a"),
  /** Water's own body where it is deep: what a lake shows through, under the sky it mirrors. */
  waterDeep: rgb("#2c5866"),
  shadow: rgb("#1c2030"),
  slimeGreen: rgb("#6cc98a"),
  slimeFire: rgb("#f08a4b"),
  slimeFrost: rgb("#8fd3f0"),
  slimeArcane: rgb("#a77be0"),
  slimeEye: rgb("#15171e"),
  eyeGlint: rgb("#dfe6e8"),
} as const satisfies Record<string, Rgb>;

export type LowpolyColour = keyof typeof LOWPOLY;

/** A colour for every material: what a look paints with (`Look.palette`). */
export type Palette = Readonly<Record<LowpolyColour, Rgb>>;
