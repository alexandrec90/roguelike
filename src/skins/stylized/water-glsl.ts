/**
 * Standing water, painted: the waterfall pool of the reference board rather
 * than a mirror.
 *
 * *Where* water stands is the low-poly skin's, untouched: the same puddle field
 * and lakes texture read by `waterAt` (`../lowpoly/water-glsl.ts`), so the shore
 * the hero wades at is the shore drawn. *What it looks like* is this file:
 *
 * | Layer | How |
 * | --- | --- |
 * | body | bright cyan in the shallows going to a saturated blue as it deepens, the bed showing through at the edge |
 * | caustics | a cellular (Voronoi) web drifting over the planet, brightest in the shallows |
 * | mirror | a small share of the reflection - water that is mostly its own colour |
 * | shore foam | a crisp white band where the depth runs out, broken by noise, and a fainter line lapping in and out |
 * | rings | rain and footsteps as crisp white foam rings, not as slope alone - and their slope still bends the mirror |
 * | glint | the sun's highlight as a hard toon spot |
 *
 * Without `ripples` (`?off=ripples`) neither ring lattice is compiled in.
 */

import { PLANET_TILES } from "../../game/planet";
import { MAX_RIPPLES, RIPPLE_LIFE_S, WATER_GLSL } from "../lowpoly/water-glsl";
import { glslFloat } from "./toon-glsl";

/** Cells a planet lap for the caustic web: whole, so it closes on itself; about 2.5 a tile. */
export const CAUSTIC_CELLS = PLANET_TILES * 2.5;

/** The water's colours and shares, one place to tune them. */
export const STYLIZED_WATER = {
  shallow: [0.32, 0.88, 0.86],
  deep: [0.07, 0.33, 0.78],
  foam: [0.94, 1.0, 1.0],
  reflect: 0.2,
  caustic: 0.12,
} as const;

const vec3 = (v: readonly number[]): string => `vec3(${v.map(glslFloat).join(", ")})`;

/** Rain's foam rings: the low-poly lattice of cells, each ring drawn as a crisp white line. */
const RING_FOAM = `
/** Rain's rings as foam and as slope: x, y slope, z foam. */
vec3 rainRings(vec2 p) {
  vec3 sum = vec3(0.0);
  float rain = u_water.z;
  if (rain <= 0.0) {
    return sum;
  }
  const float size = 0.6;
  float cells = LAP / size;
  vec2 base = floor(p / size - 0.5);
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 cell = base + vec2(i, j);
      vec4 h = cellHash(mod(cell, cells), 0.0);
      if (h.z > rain * 0.85) {
        continue;
      }
      float period = 0.9 + h.w * 0.6;
      float t = fract(u_water.w / period + h.w * 7.0);
      vec2 centre = (cell + 0.25 + 0.5 * h.xy) * size;
      vec2 away = p - centre;
      float dist = length(away);
      float front = t * size * 0.7;
      float fade = (1.0 - t) * (1.0 - t);
      float line = 1.0 - smoothstep(0.012, 0.03, abs(dist - front));
      sum.z = max(sum.z, line * fade * 0.85);
      sum.xy += (away / max(dist, 1e-4)) * ringWave(dist - front, 900.0) * fade;
    }
  }
  return sum;
}

/** Footsteps' and landings' rings: two crisp lines each, the inner one slower. */
vec3 stepRings(vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 ripple = u_ripples[i];
    float age = u_water.w - ripple.z;
    if (ripple.w <= 0.0 || age < 0.0 || age > ${glslFloat(RIPPLE_LIFE_S)}) {
      continue;
    }
    vec2 away = wrapped(p, ripple.xy);
    float dist = length(away);
    float life = 1.0 - age / ${glslFloat(RIPPLE_LIFE_S)};
    for (int ring = 0; ring < 2; ring++) {
      float front = age * (0.75 - 0.25 * float(ring));
      float width = 0.025 + 0.02 * age;
      float line = 1.0 - smoothstep(width * 0.5, width, abs(dist - front));
      sum.z = max(sum.z, line * life * min(ripple.w, 1.0));
      sum.xy += (away / max(dist, 1e-4)) * ringWave(dist - front, 260.0) * life * life * ripple.w;
    }
  }
  return sum;
}
`;

/**
 * The stylized water's GLSL, after the low-poly water's uniforms and helpers
 * (`WATER_GLSL`, whose \`waterAt\` says where water is). Needs the toon helpers
 * (`TOON_GLSL`) declared first.
 */
export function stylizedWaterGlsl(ripples: boolean): string {
  const rings = ripples ? "vec3 rings = rainRings(planet) + stepRings(planet);" : "vec3 rings = vec3(0.0);";
  return `${WATER_GLSL}
${ripples ? RING_FOAM : ""}

const vec3 WATER_SHALLOW = ${vec3(STYLIZED_WATER.shallow)};
const vec3 WATER_DEEP_S = ${vec3(STYLIZED_WATER.deep)};
const vec3 FOAM = ${vec3(STYLIZED_WATER.foam)};
const float CAUSTIC_CELLS = ${glslFloat(CAUSTIC_CELLS)};

/** The caustic web at a planet point: bright on the cells' edges, drifting with time. */
float caustic(vec2 planet, float t) {
  vec2 p = planet / LAP * CAUSTIC_CELLS;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float near = 9.0;
  float next = 9.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 c = mod(cell + o, CAUSTIC_CELLS);
      vec2 h = vec2(hash2(c), hash2(c + 91.7));
      vec2 at = o + 0.5 + 0.38 * sin(t * (0.6 + 0.5 * h) + 6.2831 * h);
      float d = length(at - f);
      if (d < near) {
        next = near;
        near = d;
      } else if (d < next) {
        next = d;
      }
    }
  }
  // Thin bright seams that swell where three cells meet, softened by a second, slower web.
  return (1.0 - smoothstep(0.0, 0.14, next - near)) * smoothstep(0.25, 0.75, pnoise(p * 0.375 + t * 0.2, CAUSTIC_CELLS * 0.375));
}

/**
 * Water at \`planet\` over a bed already lit, \`deep\` of the way from the
 * shallows' cyan to the deep blue, \`shore\` 0 at the waterline growing inward
 * (1 where the foam is gone). Lit and under the hour's colour.
 */
vec3 stylizedWater(vec2 planet, vec3 bed, float deep, float shore) {
  float t = u_water.w;
  ${rings}
  vec2 slope = rings.xy;
  slope *= min(1.0, SLOPE_CAP / max(length(slope), 1e-4));
  vec3 body = mix(WATER_SHALLOW, WATER_DEEP_S, smoothstep(0.0, 1.0, deep));
  body = mix(body, bed * vec3(0.9, 1.1, 1.1), (1.0 - deep) * 0.18);
  // Broad lighter and darker drifts, then the web over them, brightest where the water is shallow.
  body *= 0.88 + 0.24 * pfbm(planet + vec2(t * 0.05, t * 0.03), 128.0);
  body += caustic(planet + slope * 0.2, t) * (1.0 - deep * 0.75) * ${glslFloat(STYLIZED_WATER.caustic)};
  vec2 uv = gl_FragCoord.xy / u_resolution + slope * BEND;
  vec3 mirrored = texture(u_reflect, uv).rgb / max(u_ambient, vec3(0.05));
  body = mix(body, mirrored, ${glslFloat(STYLIZED_WATER.reflect)});
  vec3 normal = normalize(vec3(-slope * 0.35, 1.0));
  vec3 halfway = normalize(u_lightDir + vec3(0.0, -0.45, 0.9));
  float glint = smoothstep(0.985, 0.992, dot(normal, halfway)) * u_shading.x;
  // The shore's foam: a crisp band at the waterline broken by noise, and a line lapping in and out behind it.
  float broken = pfbm(planet * 1.0 + vec2(t * 0.15, 0.0), 512.0);
  float band = 1.0 - smoothstep(0.16, 0.24, shore + (broken - 0.5) * 0.18);
  float lap = 0.42 + 0.12 * sin(t * 1.3 + broken * 6.0);
  float wave = (1.0 - smoothstep(0.02, 0.05, abs(shore - lap))) * 0.6;
  float foam = clamp(max(max(band, wave * (1.0 - deep)), rings.z), 0.0, 1.0);
  vec3 c = mix(body, FOAM, foam) + glint * 0.9;
  return c * u_ambient;
}
`;
}
