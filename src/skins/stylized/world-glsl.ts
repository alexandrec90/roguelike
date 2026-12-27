/**
 * The stylized world's fragment shader: the low-poly geometry painted.
 *
 * The vertex stage is the low-poly skin's own (`worldVertex`, with this skin's
 * sway), so every body lands exactly where it does there. What changes is each
 * kind's paint:
 *
 * | Kind | Paint |
 * | --- | --- |
 * | ground | its material broken into broad patches and strokes of lighter, sun-yellowed and cooler colour; soft light; water over it (`water-glsl.ts`) |
 * | body, foliage, sprig, grass | the toon step (`toonLight`), a pale rim at the silhouette |
 * | land | the toon step, strata and cracks banded across it by height, mossy-light tops, rim |
 * | metal | dark plate, a hard toon highlight, a bright edge: the knight's armour |
 * | liquid | jelly: toon light, a glowing rim of its own colour and a hard glint |
 * | glow | emissive: its colour past white (`GLOW_GAIN`), unlit, for the bloom |
 * | shadow | blue-violet, not black |
 *
 * The far air is the low-poly skin's curve, a little thicker and leant toward
 * lavender, so a mountain past the field goes to a cool silhouette.
 */

import { ROLL_ROWS } from "../../game/horizon";
import { ALL_FEATURES, type ShaderFeatures } from "../lowpoly/backend";
import { Kind } from "../lowpoly/mesh";
import { CLIP_GLSL } from "../lowpoly/shaders";
import { glslFloat, TOON_GLSL } from "./toon-glsl";
import { stylizedWaterGlsl } from "./water-glsl";

/** Cells a lap of the ground's broad patches and of its strokes: whole, so they close round the planet. */
export const GROUND_PATCH_CELLS = 48;
export const GROUND_STROKE_CELLS = 384;

export const stylizedWorldFragment = (clips: boolean, features: ShaderFeatures = ALL_FEATURES): string => `#version 300 es
precision highp float;

in vec4 v_colour;
in vec3 v_normal;
in float v_rows;
in vec2 v_planet;
in float v_ahead;
in float v_height;
flat in int v_kind;

uniform vec4 u_view;
uniform vec4 u_cut;
uniform vec3 u_lightDir;
uniform vec3 u_ambient;
uniform vec3 u_haze;
uniform vec4 u_shading;   // sun strength, shadow strength, daylight, unused
uniform float u_mirror;
uniform vec3 u_skyLow;    // the sky at the horizon: what a rim catches

out vec4 outColour;

const float ROLL_ROWS = ${glslFloat(ROLL_ROWS)};
${TOON_GLSL}
${stylizedWaterGlsl(features.ripples)}

const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);

bool cutAway(vec2 fragment) {
  vec2 logical = vec2(fragment.x / u_resolution.x, 1.0 - fragment.y / u_resolution.y) * u_view.xy;
  float distance = length((logical - u_cut.xy) / u_cut.zw);
  ivec2 cell = ivec2(mod(fragment, 4.0));
  float threshold = (BAYER[cell.y * 4 + cell.x] + 0.5) / 16.0;
  return distance < 0.8 || (distance < 1.0 && (1.0 - distance) / 0.2 > threshold);
}

/** The rim's colour: the low sky's, warmed toward white. */
vec3 rimLight() {
  return mix(u_skyLow, vec3(1.0, 0.97, 0.9), 0.45);
}

/**
 * The ground's own colour painted: broad patches lighter and darker, some
 * leant to sun-yellow and some to cool green, and short strokes across them.
 */
vec3 paintGround(vec3 colour, vec2 planet) {
  float patches = pfbm(planet, ${glslFloat(GROUND_PATCH_CELLS)});
  float stroke = pfbm(vec2(planet.x * 1.0, planet.y * 0.45), ${glslFloat(GROUND_STROKE_CELLS)});
  vec3 c = colour * (0.88 + 0.26 * patches);
  c = mix(c, c * vec3(1.12, 1.07, 0.74), smoothstep(0.56, 0.76, patches) * 0.55);
  c = mix(c, c * vec3(0.8, 0.96, 1.08), smoothstep(0.42, 0.22, patches) * 0.45);
  c *= 0.93 + 0.14 * smoothstep(0.35, 0.75, stroke);
  return c;
}

/** Ground light: soft, never stepped - a field is one plane, and a step across it would read as a fold. */
vec3 groundLight(vec3 colour, vec3 n) {
  // Mostly the plane's own up: the ground's facets are geometry, not paint, and must not show as a quilt.
  float facing = dot(normalize(mix(n, vec3(0.0, 0.0, 1.0), 0.8)), u_lightDir);
  float lit = smoothstep(-0.15, 0.45, facing) * u_shading.x;
  vec3 shade = colour * mix(SHADE, vec3(1.0), 0.3) * 0.7;
  return mix(shade, colour * vec3(1.04, 1.0, 0.92), lit);
}

/** Rock: the toon step, strata banded by height, cracks, light tops and a cool rim. */
vec3 paintRock(vec3 colour, vec3 n) {
  float grain = pfbm(v_planet, 256.0);
  float blocks = pfbm(v_planet + vec2(v_height * 0.7, 0.0), 128.0);
  // Ledges, not contour lines: a band here and there across the steep faces, broken where the blocks say.
  float strata = abs(fract(v_height * 1.3 + grain * 2.4) - 0.5);
  float line = (1.0 - smoothstep(0.02, 0.06, strata)) * smoothstep(0.45, 0.6, blocks);
  float steep = 1.0 - smoothstep(0.55, 0.85, n.z);
  vec3 c = colour * (0.86 + 0.28 * blocks);
  c *= 1.0 - 0.32 * line * steep;
  // Tops catch the sky: paler and a touch cooler, the reference's chipped highlight.
  c = mix(c, c * 1.12 + vec3(0.02, 0.03, 0.05), smoothstep(0.72, 0.9, n.z) * 0.6);
  vec3 lit = toonLight(c, n, (grain - 0.5) * 0.1);
  return lit + rimLight() * rimOf(n, 0.55, 0.8) * 0.16 * colour;
}

/** Plate: dark, a hard highlight where it mirrors the sun, and a bright edge. */
vec3 paintMetal(vec3 colour, vec3 n) {
  vec3 lit = toonLight(colour, n, 0.0);
  vec3 halfway = normalize(u_lightDir + TOWARD_EYE);
  float spec = smoothstep(0.86, 0.9, dot(n, halfway)) * u_shading.x;
  float edge = rimOf(n, 0.55, 0.75);
  return lit * 0.92 + spec * vec3(0.95, 0.92, 0.85) * 0.7 + edge * mix(rimLight(), colour * 2.0, 0.4) * 0.2;
}

/** Jelly: lit, a glowing rim of its own colour, and a hard glint; returns colour and opacity. */
vec4 paintJelly(vec3 colour, float alpha) {
  vec3 n = normalize(v_normal);
  float rim = rimOf(n, 0.35, 0.9);
  vec3 halfway = normalize(u_lightDir + TOWARD_EYE);
  float glint = smoothstep(0.93, 0.96, dot(n, halfway)) * u_shading.x;
  vec3 c = toonLight(colour, n, 0.0) * u_ambient + colour * rim * 1.4 + glint * vec3(1.2);
  return vec4(c, clamp(mix(alpha, 1.0, 0.7 * rim) + glint, 0.0, 1.0));
}

void main() {${clips ? CLIP_GLSL : ""}
  vec3 colour = v_colour.rgb;
  float alpha = v_colour.a;
  vec3 n = normalize(v_normal);
  bool emissive = false;
  if (v_kind == ${Kind.shadow}) {
    colour = vec3(0.17, 0.13, 0.36) * u_ambient;
    alpha *= u_shading.y * 1.15;
  } else if (v_kind == ${Kind.glow}) {
    colour *= GLOW_GAIN;
    emissive = true;
  } else if (v_kind == ${Kind.ground} || v_kind == ${Kind.water}) {
    float wet = u_water.y;
    vec3 ground = groundLight(paintGround(colour, v_planet), n) * u_ambient * (1.0 - 0.16 * wet);
    vec2 water = waterAt(v_planet);
    float depth = v_kind == ${Kind.water} ? 0.2 : water.x;
    ground *= 1.0 - 0.25 * smoothstep(-0.03, 0.0, depth);
    float deep = max(0.45 * smoothstep(0.0, 0.18, depth), 0.95 * smoothstep(0.3, 3.0, water.y));
    float shore = max(depth / 0.05, water.y / 0.5);
    vec3 pool = stylizedWater(v_planet, ground / max(u_ambient, vec3(0.05)), deep, shore);
    colour = depth > 0.0 ? mix(ground, pool, smoothstep(0.0, 0.01, depth)) : ground;
    alpha = 1.0;
  } else if (v_kind == ${Kind.liquid}) {
    vec4 jelly = paintJelly(colour, alpha);
    colour = jelly.rgb;
    alpha = jelly.a;
    emissive = true;
  } else if (v_kind == ${Kind.land}) {
    // A landform's level faces - a ledge of grass, a mesa's top - are painted as the field is, so they meet it softly.
    vec3 level = groundLight(paintGround(colour, v_planet), n);
    colour = mix(paintRock(colour, n), level, smoothstep(0.84, 0.96, n.z)) * u_ambient;
  } else if (v_kind == ${Kind.metal}) {
    colour = paintMetal(colour, n) * u_ambient;
  } else {
    vec3 lit = toonLight(colour, n, 0.0);
    colour = (lit + rimLight() * rimOf(n, 0.6, 0.85) * 0.22 * colour) * u_ambient;
  }
  float haze = hazeOf(v_rows) * (emissive ? 0.5 : 1.0);
  colour = mix(colour, airOf(), haze);
  outColour = vec4(colour, alpha);
}
`;
