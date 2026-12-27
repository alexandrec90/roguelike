/**
 * The skin's two programs: the world, and the sky behind it.
 *
 * The world's vertex shader is `placement.ts` in GLSL, line for line - the
 * pixel skin's oblique local view and the treadmill lip, with depth. Change one
 * and change the other; `placement.test.ts` pins the TypeScript to the pixel
 * skin's own projection, and this is held to the TypeScript by reading.
 *
 * Shading is deliberately plain, because minimal is the look: one light from
 * the atmosphere's screen-space direction (so it turns with the camera, as the
 * pixel skin's does), a sky-from-above ambient term, the hour's ambient colour
 * multiplied over everything, and the far field fading into the haze as it goes
 * over the lip.
 */

import { HORIZON_SCALE, HORIZON_SINK_RATE, ROLL_ROWS } from "../../game/horizon";
import { TILE_DEPTH, TILE_WIDTH, WALL_RISE } from "../../game/projection";
import { Kind, type Rgb } from "./mesh";
import { PAINT, PAINT_STEPS } from "./palette";
import { TOWARD_VIEWER } from "./placement";
import { ALL_FEATURES, type ShaderFeatures } from "./backend";
import { MAX_PUSHES, SWAY_GLSL, SWAY_STILL_GLSL } from "./sway";
import { waterGlsl } from "./water-glsl";

const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);
const vec3 = (v: Rgb): string => `vec3(${v.map(float).join(", ")})`;

/**
 * `swayOffset` in GLSL, or its still twin when the sway is off (`ShaderFeatures`):
 * the world's and the impostors' vertex shaders both take it from here.
 */
export function swayGlsl(features: ShaderFeatures): string {
  return features.sway ? SWAY_GLSL : SWAY_STILL_GLSL;
}

/**
 * The world's vertex shader, with or without the sway (`ShaderFeatures`). A skin
 * built on this geometry may hand its own `swayOffset` (`src/skins/stylized/`).
 */
export function worldVertex(features: ShaderFeatures, sway: string = swayGlsl(features)): string {
  return WORLD_VERTEX_SOURCE.replace("/*SWAY*/", () => sway);
}

/**
 * `PAINT`'s colours of light as constants, `PAINT_WARM_0` to `PAINT_DEEP_2`, in
 * either shading language: `declare` is `const vec3` or `const`, `spell` its
 * vector constructor. Shared so the GLSL and the WGSL cannot disagree on one.
 */
export function paintConstants(declare: string, spell: (colour: Rgb) => string): string {
  const steps = { WARM: PAINT.warm, COOL: PAINT.cool, DEEP: PAINT.deep };
  return Object.entries(steps)
    .flatMap(([name, colours]) => colours.map((colour, i) => `${declare} PAINT_${name}_${i} = ${spell(colour)};`))
    .join("\n");
}

/**
 * The projection as a GLSL function, with the uniforms it reads: `placement.ts`
 * line for line. Shared by the world's vertex shader and the impostors'
 * (`impostor-glsl.ts`), so a ball lands exactly where a mesh vertex would. The
 * sway is not in it: each shader adds the build it was asked for (`swayGlsl`).
 */
export const PLACE_GLSL = `
uniform vec2 u_offset;   // planet tiles from the hero to this draw's origin
uniform vec2 u_rot;      // cos, sin of the turn: planet to local
uniform vec4 u_view;     // logical width, height, foot x, foot y
uniform vec4 u_roll;     // ground top, roll height, knee, atan(ROLL_ROWS / knee)
uniform vec2 u_depth;    // nearest and farthest depth key
uniform vec2 u_shake;    // logical pixels
uniform vec2 u_hero;     // the hero's planet point
uniform float u_mirror;  // 1, or -1 to draw the world reflected in still water at z = 0
uniform vec4 u_wind;     // carrier phase, turbulence phase, gust strength (sway.ts)
uniform vec4 u_pushes[${MAX_PUSHES}];  // planet x, y from the hero, front radius, strength

const float ROLL_ROWS = ${float(ROLL_ROWS)};
const float HORIZON_SCALE = ${float(HORIZON_SCALE)};
const float SINK_RATE = ${float(HORIZON_SINK_RATE)};
const float TILE_WIDTH = ${float(TILE_WIDTH)};
const float TILE_DEPTH = ${float(TILE_DEPTH)};
const float WALL_RISE = ${float(WALL_RISE)};

vec2 turned(vec2 p) {
  return vec2(p.x * u_rot.x - p.y * u_rot.y, p.x * u_rot.y + p.y * u_rot.x);
}

float squash(float row) {
  float r = row / u_roll.z;
  return 1.0 / (1.0 + r * r);
}

float shrinkAt(float rows) {
  if (rows > ROLL_ROWS) {
    return HORIZON_SCALE * ROLL_ROWS / rows;
  }
  if (u_roll.z <= 0.0) {
    return HORIZON_SCALE;
  }
  float far = squash(ROLL_ROWS);
  float share = max(0.0, (squash(rows) - far) / (1.0 - far));
  return HORIZON_SCALE + (1.0 - HORIZON_SCALE) * sqrt(share);
}

/**
 * Where a point of a body lands: \`foot\` its body's foot and \`off\` the point
 * from it, both local tiles, and \`rise\` its height in tiles (negated in the
 * mirror). Returns the logical pixel, shake included, the body's scale and its
 * rows past the field.
 */
vec4 place(vec2 foot, vec2 off, float rise) {
  float groundTop = u_roll.x;
  float affineY = u_view.w - foot.y * TILE_DEPTH;
  float ground = affineY;
  float scale = 1.0;
  float rows = 0.0;
  if (affineY < groundTop) {
    rows = (groundTop - affineY) / TILE_DEPTH;
    float lift = u_roll.z > 0.0 ? min(atan(rows / u_roll.z) / u_roll.w, 1.0) : 1.0;
    scale = shrinkAt(rows);
    float over = rows - ROLL_ROWS;
    float sink = over > 0.0 ? SINK_RATE * over * over : 0.0;
    ground = groundTop - u_roll.y * lift + sink * scale;
  }
  float x = u_view.z + (foot.x + off.x) * TILE_WIDTH * scale + u_shake.x;
  float y = ground - (off.y * TILE_DEPTH + rise * WALL_RISE) * scale + u_shake.y;
  return vec4(x, y, scale, rows);
}

/** A depth key, rows ahead, as clip-space z. */
float clipDepth(float depth) {
  return clamp((depth - u_depth.x) / (u_depth.y - u_depth.x), 0.0, 1.0) * 2.0 - 1.0;
}
`;

const WORLD_VERTEX_SOURCE = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec2 a_anchor;
layout(location = 2) in vec4 a_normal;
layout(location = 3) in vec4 a_colour;
${PLACE_GLSL}
/*SWAY*/
out vec4 v_colour;
out vec3 v_normal;
out float v_rows;
out vec2 v_planet;
out float v_ahead;
out float v_height;  // tiles above the draw's ground, sway included: unread here, read by a stylized fragment shader
flat out int v_kind;

void main() {
  int kind = int(a_normal.w * 127.0 + 0.5);
  vec2 foot = turned(a_anchor + u_offset);
  vec3 sway = swayOffset(kind, a_anchor + u_offset, a_pos.z);
  vec2 off = turned(a_pos.xy - a_anchor) + sway.xy;
  float height = a_pos.z + sway.z;
  vec4 placed = place(foot, off, height * u_mirror);
  float scale = placed.z;

  // Things lying on the ground sit a hair behind anything standing on the same row.
  float bias = kind == ${Kind.ground} ? 0.06 : (kind == ${Kind.shadow} ? 0.04 : (kind == ${Kind.water} ? 0.03 : 0.0));
  float depth = foot.y + off.y * scale + bias;

  gl_Position = vec4(placed.x / u_view.x * 2.0 - 1.0, 1.0 - placed.y / u_view.y * 2.0, clipDepth(depth), 1.0);
  v_colour = a_colour;
  v_normal = vec3(turned(a_normal.xy), a_normal.z);
  v_rows = placed.w;
  v_planet = a_pos.xy + u_offset + u_hero;
  v_ahead = foot.y + off.y * scale;
  v_height = height;
  v_kind = kind;
}
`;

/** The vertex shader with everything in it. */
export const WORLD_VERTEX = worldVertex(ALL_FEATURES);

/**
 * The cut a fragment may make: what lies past the horizon, and in the mirror
 * anything lying flat or sunk past it.
 *
 * Only in the variant that needs it. A shader that *can* discard switches off
 * the GPU's early depth test for every draw it makes, so every hidden fragment
 * of every overlapping mountain and tree is shaded in full - measured at most of
 * the frame on an integrated GPU. What stands, on screen, never needs to
 * discard, and draws with `WORLD_FRAGMENT_SOLID`.
 */
export const CLIP_GLSL = `
  bool lies = v_kind == ${Kind.ground} || v_kind == ${Kind.shadow} || v_kind == ${Kind.water};
  // The reflection is of what stands; the ground it would lie on is the water itself.
  if (lies && (v_rows > ROLL_ROWS || u_mirror < 0.0)) {
    discard;
  }
  // Past the horizon a body is hidden behind the curve by the ground in front of
  // it. The mirror draws no ground, so it must not draw those bodies either, or
  // their sunken images land in the middle of every puddle.
  if (u_mirror < 0.0 && v_rows > ROLL_ROWS) {
    discard;
  }
  // The window round the hero (\`cutaway.ts\`): land nearer than his foot, inside the oval.
  if (v_kind == ${Kind.land} && u_mirror > 0.0 && u_cut.z > 0.0 && v_ahead < 0.0 && cutAway(gl_FragCoord.xy)) {
    discard;
  }`;

/**
 * The world's fragment shader: `clips` for the ground, the mirror and the
 * sheer pass; without, for what stands on screen. Without `ripples` the water
 * is still - neither the rain's rings nor the footsteps' are compiled in.
 */
export const worldFragment = (clips: boolean, features: ShaderFeatures = ALL_FEATURES): string => `#version 300 es
precision highp float;

in vec4 v_colour;
in vec3 v_normal;
in float v_rows;
in vec2 v_planet;
in float v_ahead;
flat in int v_kind;

uniform vec4 u_view;      // logical width, height, foot x, foot y
uniform vec4 u_cut;       // the window round the hero, logical pixels: centre, radii; radius 0 for none
uniform vec3 u_lightDir;  // toward the light, local frame
uniform vec3 u_ambient;   // the hour's colour, multiplied over everything lit
uniform vec3 u_haze;      // the air at the far edge of the world
uniform vec4 u_shading;   // sun strength, shadow strength, daylight, stepped (look.ts)
uniform float u_mirror;   // -1 while drawing the reflection

out vec4 outColour;

const float ROLL_ROWS = ${float(ROLL_ROWS)};
${paintConstants("const vec3", vec3)}

${waterGlsl(features.ripples)}

const vec3 TOWARD_VIEWER = ${vec3(TOWARD_VIEWER)};

/** One of three by a share 0..1: a face's own pick from a step's colours of light. */
vec3 pick3(vec3 a, vec3 b, vec3 c, float share) {
  return share < 0.3333 ? a : (share < 0.6667 ? b : c);
}

/**
 * The painted look's light (\`look.ts\`): a few flat steps, not a slope. A body
 * steps by how squarely it faces the sun. The ground steps by how much more or
 * less than level ground does, so the open field is always the middle step and
 * only a hill's flanks cross a line. Each face nudges its own lines a little -
 * read off its colour, which \`faceTint\` already made its own - so the steps
 * fall unevenly, as a painter's would; and each picks its own colour of light
 * from \`PAINT\`'s three a step, so the sun is yellow on one plane and orange on
 * the next.
 */
vec3 painted(vec3 colour, vec3 n, bool ground) {
  float seed = fract(sin(dot(colour, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float own = seed - 0.5;
  float facing = dot(n, u_lightDir);
  float nudge = ground ? ${float(PAINT_STEPS.groundNudge)} : ${float(PAINT_STEPS.bodyNudge)};
  float level = (ground ? facing - u_lightDir.z : max(facing, 0.0)) * u_shading.x + own * nudge;
  vec2 bar = ground ? vec2(${float(PAINT_STEPS.groundShade)}, ${float(PAINT_STEPS.groundLit)}) : vec2(${float(PAINT_STEPS.bodyShade)}, ${float(PAINT_STEPS.bodyLit)});
  float bright = smoothstep(bar.y - ${float(PAINT_STEPS.edge)}, bar.y + ${float(PAINT_STEPS.edge)}, level);
  float shade = 1.0 - smoothstep(bar.x - ${float(PAINT_STEPS.edge)}, bar.x + ${float(PAINT_STEPS.edge)}, level);
  float deep = ground ? 0.0 : 1.0 - smoothstep(-0.3, -0.2, n.z);
  vec3 warm = pick3(PAINT_WARM_0, PAINT_WARM_1, PAINT_WARM_2, fract(seed * 3.7));
  vec3 cool = pick3(PAINT_COOL_0, PAINT_COOL_1, PAINT_COOL_2, fract(seed * 7.3));
  vec3 under = pick3(PAINT_DEEP_0, PAINT_DEEP_1, PAINT_DEEP_2, fract(seed * 11.9));
  vec3 c = colour * (0.75 + 0.3 * u_shading.x);
  c = mix(c, mix(colour, warm, ${float(PAINT_STEPS.warmMix)}) * 1.1, bright);
  c = mix(c, mix(colour, cool, ${float(PAINT_STEPS.coolMix)}) * 0.8, shade);
  c = mix(c, mix(colour, under, ${float(PAINT_STEPS.deepMix)}) * 0.65, deep);
  return c * u_ambient;
}

/** A face lit by the sun and the sky, under the hour's colour; \`ground\` for what lies on it. */
vec3 lit(vec3 colour, bool ground) {
  vec3 n = normalize(v_normal);
  if (u_shading.w > 0.5) {
    return painted(colour, n, ground);
  }
  float lambert = max(dot(n, u_lightDir), 0.0);
  float sky = 0.5 + 0.5 * n.z;
  return colour * (0.4 + 0.24 * sky + 0.58 * lambert * u_shading.x) * u_ambient;
}

/**
 * Jelly: lit, plus the sun's highlight where it glances toward the eye, and a
 * rim that brightens and thickens toward the silhouette - thin where you look
 * straight through it, as a drop of liquid is.
 */
vec4 liquid(vec3 colour, float alpha) {
  vec3 n = normalize(v_normal);
  float facing = max(dot(n, TOWARD_VIEWER), 0.0);
  float rim = (1.0 - facing) * (1.0 - facing);
  float toward = max(dot(n, normalize(u_lightDir + TOWARD_VIEWER)), 0.0);
  float glint = (0.9 * pow(toward, 48.0) + 0.15 * pow(toward, 6.0)) * u_shading.x;
  vec3 shaded = lit(colour, false) *(1.0 + 0.35 * rim) + glint * u_ambient;
  return vec4(shaded, clamp(mix(alpha, 1.0, 0.75 * rim) + glint, 0.0, 1.0));
}

const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);

/** Whether the window takes this device pixel: inside the oval, its rim dithered over the outer fifth. */
bool cutAway(vec2 fragment) {
  vec2 logical = vec2(fragment.x / u_resolution.x, 1.0 - fragment.y / u_resolution.y) * u_view.xy;
  float distance = length((logical - u_cut.xy) / u_cut.zw);
  ivec2 cell = ivec2(mod(fragment, 4.0));
  float threshold = (BAYER[cell.y * 4 + cell.x] + 0.5) / 16.0;
  return distance < 0.8 || (distance < 1.0 && (1.0 - distance) / 0.2 > threshold);
}

void main() {${clips ? CLIP_GLSL : ""}
  vec3 colour = v_colour.rgb;
  float alpha = v_colour.a;
  float wet = u_water.y;
  if (v_kind == ${Kind.shadow}) {
    alpha *= u_shading.y;
  } else if (v_kind == ${Kind.water}) {
    colour = waterColour(v_planet, lit(colour, true) * 0.6, u_lightDir, 0.5);
    alpha = 0.94;
  } else if (v_kind == ${Kind.ground}) {
    // Soaked ground is darker; standing water is a mirror over it, with a damp rim.
    vec3 ground = lit(colour, true) * (1.0 - 0.18 * wet);
    vec2 water = waterAt(v_planet);
    float depth = water.x;
    float rim = smoothstep(-0.03, 0.0, depth);
    ground *= 1.0 - 0.22 * rim;
    // A lake's middle is deeper than any puddle: its bed gives way to the water's own colour.
    float deep = max(PUDDLE_DEEP * smoothstep(0.0, 0.15, depth), LAKE_DEEP * smoothstep(0.3, 3.0, water.y));
    colour = depth > 0.0 ? mix(ground, waterColour(v_planet, ground * 0.7, u_lightDir, deep), smoothstep(0.0, 0.012, depth)) : ground;
  } else if (v_kind == ${Kind.liquid}) {
    vec4 jelly = liquid(colour, alpha);
    colour = jelly.rgb;
    alpha = jelly.a;
  } else if (v_kind != ${Kind.glow}) {
    colour = lit(colour, false);
  }
  float far = clamp(v_rows / ROLL_ROWS, 0.0, 1.0);
  float haze = v_rows > ROLL_ROWS ? 0.82 : far * far * (3.0 - 2.0 * far) * 0.78;
  colour = mix(colour, u_haze, haze);
  outColour = vec4(colour, alpha);
}
`;

/** For the ground, the mirror and the sheer pass: may discard. */
export const WORLD_FRAGMENT = worldFragment(true);

/** For what stands, on screen: never discards, so the depth test runs early. */
export const WORLD_FRAGMENT_SOLID = worldFragment(false);

/** One triangle over the whole screen; the fragment shader paints the sky by scanline. */
export const SKY_VERTEX = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_height;   // logical scanlines
uniform float u_horizon;  // the horizon line's scanline
uniform vec3 u_top;
uniform vec3 u_bottom;
uniform vec3 u_haze;
out vec4 outColour;
void main() {
  float y = (1.0 - v_uv.y) * u_height;
  float t = clamp(y / max(u_horizon, 1.0), 0.0, 1.0);
  vec3 sky = mix(u_top, u_bottom, t * t);
  outColour = vec4(y > u_horizon ? u_haze : sky, 1.0);
}
`;
