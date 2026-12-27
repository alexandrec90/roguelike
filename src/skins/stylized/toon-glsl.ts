/**
 * The stylized skin's shared GLSL: how light falls on anything, and the noise
 * its surfaces are painted with. The world and the impostors both splice it in,
 * so a crown, a rock and the knight's plate step into shade at the same angle.
 *
 * - **Toon light** (`toonLight`): one soft terminator, not a slope - a face is
 *   lit or in shade, and the shade is its own colour leant toward `SHADE`'s
 *   blue-violet rather than toward black. A second, narrower band brightens
 *   what faces the sun squarely, and the sky fills from above.
 * - **Rim** (`rimOf`): a bright edge where a surface turns away from the eye,
 *   the hand-painted edge highlight of the references.
 * - **Glow**: emissive colour times `GLOW_GAIN`, past white, so the bloom
 *   (`post.ts`) can find it; the frame is drawn into a float target.
 * - **Noise** that closes on itself round the planet (`pnoise`, `pfbm`): every
 *   frequency is a whole number of cells a lap, so no seam crosses the field.
 */

import { PLANET_TILES } from "../../game/planet";
import { ROLL_ROWS } from "../../game/horizon";
import type { Rgb } from "../lowpoly/mesh";
import { TOWARD_VIEWER } from "../lowpoly/placement";
import { SHADE } from "./palette";

/** How far past white a glow burns: what the bloom spills. */
export const GLOW_GAIN = 2.2;

/** Where light steps, as a facing toward the sun: the terminator's middle and half its width. */
export const TOON_STEP = { at: 0.02, soft: 0.07, high: 0.66 } as const;

export const glslFloat = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);
export const glslVec3 = (v: Rgb | readonly number[]): string => `vec3(${v.map(glslFloat).join(", ")})`;

export const TOON_GLSL = `
const float LAP_S = ${glslFloat(PLANET_TILES)};
const float ROLL_ROWS_S = ${glslFloat(ROLL_ROWS)};
const vec3 TOWARD_EYE = ${glslVec3(TOWARD_VIEWER)};
const vec3 SHADE = ${glslVec3(SHADE)};
const float GLOW_GAIN = ${glslFloat(GLOW_GAIN)};

/** A seeded unit float for an integer lattice point. */
float hash2(vec2 cell) {
  uvec2 q = uvec2(ivec2(cell) + 65536) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  n ^= n >> 15u;
  n *= 2246822519u;
  n ^= n >> 13u;
  return float(n) / 4294967295.0;
}

/** Value noise over \`p\`, its lattice wrapped every \`period\` cells: whole, so it closes round the planet. */
float pnoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(mod(i, period));
  float b = hash2(mod(i + vec2(1.0, 0.0), period));
  float c = hash2(mod(i + vec2(0.0, 1.0), period));
  float d = hash2(mod(i + vec2(1.0, 1.0), period));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Three octaves at \`cells\` cells a lap (whole), over a planet point: 0..1, seamless. */
float pfbm(vec2 planet, float cells) {
  vec2 p = planet / LAP_S * cells;
  return 0.55 * pnoise(p, cells) + 0.3 * pnoise(p * 2.0 + 13.7, cells * 2.0) + 0.15 * pnoise(p * 4.0 + 29.3, cells * 4.0);
}

/**
 * Light on a face of \`colour\` turned to \`n\`: lit or in shade across one soft
 * step, the shade leant blue-violet, a narrow brighter band where it squarely
 * faces the sun, and the sky's fill from above. \`nudge\` shifts the step - a
 * leafy crown breaks its terminator with noise. Not yet under the hour's colour.
 */
vec3 toonLight(vec3 colour, vec3 n, float nudge) {
  float facing = dot(n, u_lightDir) + nudge;
  float sun = u_shading.x;
  float lit = smoothstep(${glslFloat(TOON_STEP.at - TOON_STEP.soft)}, ${glslFloat(TOON_STEP.at + TOON_STEP.soft)}, facing) * sun;
  float high = smoothstep(${glslFloat(TOON_STEP.high - 0.04)}, ${glslFloat(TOON_STEP.high + 0.04)}, facing) * sun;
  float sky = 0.5 + 0.5 * n.z;
  vec3 shade = colour * mix(SHADE, vec3(1.0), 0.18) * (0.62 + 0.22 * sky);
  vec3 light = colour * vec3(1.06, 1.0, 0.9) * (1.0 + 0.1 * high);
  return mix(shade, light, lit);
}

/** How much of a rim a face turned to \`n\` shows: none facing the eye, most at the silhouette. */
float rimOf(vec3 n, float from, float to) {
  float away = 1.0 - max(dot(n, TOWARD_EYE), 0.0);
  return smoothstep(from, to, away);
}

/** How much of the far air lies over something \`rows\` past the field: the low-poly skin's curve, a little thicker. */
float hazeOf(float rows) {
  float far = clamp(rows / ROLL_ROWS_S, 0.0, 1.0);
  return rows > ROLL_ROWS_S ? 0.86 : far * far * (3.0 - 2.0 * far) * 0.82;
}

/** The far air's colour: the hour's haze, leant toward lavender as the references' distance is. */
vec3 airOf() {
  return mix(u_haze, u_haze * vec3(0.9, 0.9, 1.12), 0.6);
}
`;
