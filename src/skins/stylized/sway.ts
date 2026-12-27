/**
 * Plants in the wind, the stylized way: bigger, softer and with follow-through.
 *
 * The low-poly sway (`../lowpoly/sway.ts`) shears a body about its foot by one
 * lean. A hand-animated tree does more: the gust reaches the crown a beat after
 * the trunk, so the bend travels up it and the top whips back past the trunk on
 * the return; a bowed crown sags a little; and with no wind at all a bush still
 * breathes. Each is a term over the same inputs - the shared wind's phases, the
 * pushes, the foot and the height - so nothing is rebuilt and a trunk and its
 * crown, sharing a foot, never part:
 *
 * | Term | What |
 * | --- | --- |
 * | lean | the shared wind at the foot, delayed by `LAG` radians a tile up, plus the pushes - the low-poly lean, `GAIN` times as large |
 * | whip | the crown's overshoot: the wind's turbulence at a further delay, growing with the square of the height |
 * | sag | a bowed body is a little shorter: `droop` times the lean squared |
 * | breath | a slow seeded nod with no wind at all, so a still wood is not a photograph |
 *
 * `stylizedSway` is the reference; `STYLIZED_SWAY_GLSL` is it again for the
 * shaders. Off (`?off=sway`), the shaders take the low-poly skin's still twin.
 */

import { Kind } from "../lowpoly/mesh";
import { LAP_RAD, MAX_LEAN, MAX_PUSHES, pushLean, PUSH_WIDTH, SWAY_STILL_GLSL, SWAYERS, WIND_LEAN, type SwayState } from "../lowpoly/sway";
import type { PlanetPoint } from "../../game/planet";
import { glslFloat } from "./toon-glsl";

/** How much further than the low-poly skin's a plant leans. */
export const GAIN = 1.6;

/** Radians the gust is delayed per tile of height: the bend travelling up the trunk. */
export const LAG = 0.55;

/** The crown's overshoot, per tile² of height, as a share of the lean. */
export const WHIP = 0.05;

/**
 * A still plant's nod: its lean, and how many times it nods a turn of the
 * turbulence's phase - whole, because that phase wraps at 2π and a fraction
 * would jump there.
 */
export const BREATH = { lean: 0.035, rate: 1 } as const;

const CARRIER_WAVES: readonly [number, number] = [24, 13];
const TURBULENCE_WAVES: readonly [number, number] = [-9, 17];

/**
 * The offset of a vertex of a swaying body, local tiles (x right, y ahead, z up),
 * for a world turned by `turn`; `foot` is planet tiles from the hero, `z` the
 * vertex's height over its foot.
 */
export function stylizedSway(
  kind: Kind,
  sway: SwayState,
  foot: readonly [number, number],
  hero: PlanetPoint,
  z: number,
  turn: number,
): readonly [number, number, number] {
  const row = SWAYERS[kind];
  if (row === undefined) {
    return [0, 0, 0];
  }
  const px = foot[0] + hero.x;
  const py = foot[1] + hero.y;
  const carrier = Math.sin(sway.wind[0] - LAP_RAD * (CARRIER_WAVES[0] * px + CARRIER_WAVES[1] * py) - LAG * z);
  const turbulence = Math.sin(sway.wind[1] + LAP_RAD * (TURBULENCE_WAVES[0] * px + TURBULENCE_WAVES[1] * py) - 2 * LAG * z);
  const wind = sway.wind[2] * (0.68 * carrier + 0.42 * turbulence) * WIND_LEAN * GAIN;
  const breath = BREATH.lean * Math.sin(sway.wind[1] * BREATH.rate + LAP_RAD * 61 * (px + py));
  const [pushX, pushY] = pushLean(sway.pushes, foot);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  let lx = wind + breath + (pushX * cos - pushY * sin) * row.push * GAIN;
  let ly = (pushX * sin + pushY * cos) * row.push * GAIN;
  const lean = Math.hypot(lx, ly);
  if (lean > MAX_LEAN) {
    lx *= MAX_LEAN / lean;
    ly *= MAX_LEAN / lean;
  }
  const whip = sway.wind[2] * WHIP * turbulence * z * z;
  const bend = z * (row.flex + z * row.crown);
  const sag = -z * Math.max(row.droop, 0.04) * Math.min(lx * lx + ly * ly, 1);
  return [lx * bend + whip, ly * bend, sag];
}

const CARRIER = `${glslFloat(CARRIER_WAVES[0])}, ${glslFloat(CARRIER_WAVES[1])}`;
const TURBULENCE = `${glslFloat(TURBULENCE_WAVES[0])}, ${glslFloat(TURBULENCE_WAVES[1])}`;

/** `SWAYERS` as a chain of tests on the kind, as the low-poly shaders have it. */
function swayTable(): string {
  const rows = Object.entries(SWAYERS).map(([kind, row]) => {
    const values = [row!.flex, row!.crown, row!.push, row!.droop].map(glslFloat).join(", ");
    return `  if (kind == ${Number(kind)}) { return vec4(${values}); }`;
  });
  return `${rows.join("\n")}\n  return vec4(0.0);`;
}

/** `stylizedSway` in GLSL. Needs `u_wind`, `u_pushes[MAX_PUSHES]` and `u_hero`; `turned` is the world shader's. */
export const STYLIZED_SWAY_GLSL = `
const float LAP_RAD = ${glslFloat(LAP_RAD)};

vec4 swayOf(int kind) {
${swayTable()}
}

vec2 pushLean(vec2 foot) {
  vec2 lean = vec2(0.0);
  for (int i = 0; i < ${MAX_PUSHES}; i++) {
    vec4 p = u_pushes[i];
    vec2 d = foot - p.xy;
    float dist = length(d);
    float across = (dist - p.z) / ${glslFloat(PUSH_WIDTH)};
    lean += d * (p.w * exp(-across * across) / (dist + 0.08));
  }
  return lean;
}

vec3 swayOffset(int kind, vec2 foot, float z) {
  vec4 row = swayOf(kind);
  if (row.x == 0.0 && row.y == 0.0) {
    return vec3(0.0);
  }
  vec2 planet = foot + u_hero;
  float carrier = sin(u_wind.x - LAP_RAD * dot(planet, vec2(${CARRIER})) - ${glslFloat(LAG)} * z);
  float turbulence = sin(u_wind.y + LAP_RAD * dot(planet, vec2(${TURBULENCE})) - ${glslFloat(2 * LAG)} * z);
  float wind = u_wind.z * (0.68 * carrier + 0.42 * turbulence) * ${glslFloat(WIND_LEAN * GAIN)};
  float breath = ${glslFloat(BREATH.lean)} * sin(u_wind.y * ${glslFloat(BREATH.rate)} + LAP_RAD * 61.0 * (planet.x + planet.y));
  vec2 lean = vec2(wind + breath, 0.0) + turned(pushLean(foot)) * row.z * ${glslFloat(GAIN)};
  float size = length(lean);
  if (size > ${glslFloat(MAX_LEAN)}) {
    lean *= ${glslFloat(MAX_LEAN)} / size;
  }
  float whip = u_wind.z * ${glslFloat(WHIP)} * turbulence * z * z;
  float bend = z * (row.x + z * row.y);
  return vec3(lean * bend + vec2(whip, 0.0), -z * max(row.w, 0.04) * min(dot(lean, lean), 1.0));
}
`;

/** The sway the shaders are built with: this skin's, or the still twin when it is off. */
export function stylizedSwayGlsl(on: boolean): string {
  return on ? STYLIZED_SWAY_GLSL : SWAY_STILL_GLSL;
}
