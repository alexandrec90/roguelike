/**
 * The stylized skin's colours: saturated, warm in the light and cool in the
 * shade, the hand-painted fantasy look of the reference board.
 *
 * Every material the low-poly geometry names gets a colour here
 * (`STYLIZED_PALETTE`), handed to the mesh builders through the look, so a tree
 * or a mountain is the same body in both skins and only its paint differs. The
 * knight and the spells have colours of their own (`KNIGHT`, `SPELL`) because
 * nothing in the low-poly skin wears armour or burns this hot.
 *
 * Light and shade are not in these colours: the shaders step them
 * (`toon-glsl.ts`) and lean shadow toward `SHADE`'s blue-violet, as the
 * references do, rather than toward black.
 */

import type { Palette } from "../lowpoly/colours";
import { FLAT_LOOK, type Look } from "../lowpoly/look";
import { rgb, type Rgb } from "../lowpoly/mesh";

export const STYLIZED_PALETTE: Palette = {
  grass: rgb("#4c943c"),
  grassDry: rgb("#93a944"),
  path: rgb("#c19a6c"),
  shore: rgb("#dccb9a"),
  bark: rgb("#6b4434"),
  leaf: rgb("#3c9445"),
  leafLight: rgb("#86c252"),
  pine: rgb("#21705a"),
  autumn: rgb("#e98a35"),
  ash: rgb("#8cc25e"),
  bush: rgb("#358746"),
  // Slate with blue in it: the waterfall's rock, not a grey.
  rock: rgb("#6c7db3"),
  rockDark: rgb("#4b5589"),
  snow: rgb("#f2f6ff"),
  cliff: rgb("#c9764e"),
  mesaTop: rgb("#79bb4f"),
  wall: rgb("#cfc4b0"),
  roof: rgb("#c4473a"),
  mushroomCap: rgb("#ec4a3f"),
  mushroomStem: rgb("#f6eedb"),
  bone: rgb("#e9dfc4"),
  socket: rgb("#20182a"),
  trail: rgb("#c4f7ff"),
  fire: rgb("#ff8a24"),
  fireCore: rgb("#fff3c4"),
  frost: rgb("#8ae9ff"),
  smoke: rgb("#5d5470"),
  ember: rgb("#ff5a1c"),
  waterDeep: rgb("#1c5aa8"),
  shadow: rgb("#2c2458"),
  slimeGreen: rgb("#4ff08a"),
  slimeFire: rgb("#ff7438"),
  slimeFrost: rgb("#5fd6ff"),
  slimeArcane: rgb("#c46cff"),
  slimeEye: rgb("#170f28"),
  eyeGlint: rgb("#ffffff"),
};

/**
 * The look: the flat look's geometry - level ground, round bodies - in this
 * palette. The faces barely vary, because the shaders paint the variety
 * (patches of colour over the ground, strata on rock) rather than leaving it to
 * the triangles: a hand-painted surface is smooth strokes, not confetti.
 */
export const STYLIZED_LOOK: Look = {
  ...FLAT_LOOK,
  name: "stylized",
  palette: STYLIZED_PALETTE,
  faceSpread: 0.012,
  blendGround: true,
  softShadows: true,
};

/** The hero: a dark knight in gunmetal plate, his visor and runes burning cyan. */
export const KNIGHT = {
  plate: rgb("#3b4150"),
  plateDark: rgb("#252831"),
  trim: rgb("#7f899e"),
  leather: rgb("#5b3a2b"),
  cloth: rgb("#3a2a3e"),
  steel: rgb("#a9b6c8"),
  grip: rgb("#3a2620"),
  /** What burns in the visor, the chest rune and the blade's crack. */
  glow: rgb("#3ff2ff"),
} as const satisfies Record<string, Rgb>;

/**
 * The spells' colours, hottest first. The shaders multiply a glow by
 * `GLOW_GAIN` (`toon-glsl.ts`), so these are the hue; how bright a core burns
 * past white is the bloom's business.
 */
export const SPELL = {
  fireWhite: rgb("#fff4d0"),
  fireYellow: rgb("#ffc22e"),
  fireOrange: rgb("#ff6410"),
  fireRed: rgb("#d81e14"),
  frostWhite: rgb("#f2fdff"),
  frostCyan: rgb("#5fe4ff"),
  frostBlue: rgb("#2f7dff"),
  slashWhite: rgb("#f4ffff"),
  slashCyan: rgb("#46f0ff"),
  slashBlue: rgb("#2a6dff"),
} as const satisfies Record<string, Rgb>;

/**
 * The tint shade leans toward, multiplied over a material's own colour: blue
 * violet, as the references' shadow sides are, so a dark face is still a colour.
 */
export const SHADE: Rgb = rgb("#6b6fb8");
