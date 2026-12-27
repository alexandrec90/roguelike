/**
 * The impostors - crowns, bushes, clouds and smoke - painted for this skin.
 *
 * The ball itself is the low-poly skin's (`../lowpoly/impostor-glsl.ts`): the
 * same quad, the same billowing outline, the same depth it writes. Only its
 * light is replaced, so a crown sways and rides the lip exactly as there:
 *
 * | Kind | Paint |
 * | --- | --- |
 * | foliage | the toon step with a leafy, noise-broken terminator; sun-yellowed tips; a pale rim |
 * | cloud | white with a lavender shade across a soft step, and a silver lining at the edge |
 * | smoke | violet-grey in two tones, its young underside glowing past white with the vent's heat |
 *
 * The far air laid over a ball is this skin's lavender-leant haze.
 */

import { IMPOSTOR_FRAGMENT } from "../lowpoly/impostor-glsl";
import { Kind } from "../lowpoly/mesh";
import { TOON_GLSL } from "./toon-glsl";

/** Where the low-poly ball's light begins and ends: the span this skin replaces. */
const LIGHT_FROM = "  float light = dot(n, u_lightDir);";
const LIGHT_TO = "u_shading.x) * u_ambient, 1.0);\n}";

const STYLIZED_LIGHT = `  float light = dot(n, u_lightDir);
  if (v_kind == ${Kind.cloud}) {
    float lit = smoothstep(-0.28, 0.02, light + (grain - 0.5) * 0.4);
    vec3 shade = mix(u_cloudShade, vec3(0.6, 0.62, 0.88), 0.45);
    vec3 c = mix(shade, v_colour.rgb, lit);
    // The silver lining is the sun's: none by night.
    return vec4(c + vec3(0.16) * smoothstep(0.55, 0.95, 1.0 - s.z) * u_shading.z, 1.0);
  }
  if (v_kind == ${Kind.smoke}) {
    float lit = smoothstep(-0.12, 0.12, light + (grain - 0.5) * 0.3) * u_shading.x;
    vec3 c = mix(v_colour.rgb * vec3(0.55, 0.5, 0.78), v_colour.rgb * 1.12, lit) * u_ambient;
    return vec4(c + EMBER * heatOf(s.y) * 2.2, 1.0);
  }
  vec3 base = v_colour.rgb * (0.84 + 0.3 * grain);
  vec3 c = toonLight(base, n, (grain - 0.5) * 0.32);
  float tips = smoothstep(0.5, 0.72, light + (grain - 0.5) * 0.25) * u_shading.x;
  c += base * vec3(0.5, 0.42, 0.05) * tips * 0.5;
  c += mix(vec3(0.85, 1.0, 0.7), base, 0.5) * smoothstep(0.55, 0.95, 1.0 - s.z) * 0.2;
  return vec4(c * u_ambient, 1.0);
}`;

/** The low-poly impostor fragment shader with this skin's light, toon helpers and air spliced in. */
export function stylizedImpostorFragment(source: string = IMPOSTOR_FRAGMENT): string {
  const from = source.indexOf(LIGHT_FROM);
  const to = source.indexOf(LIGHT_TO, from);
  if (from < 0 || to < 0) {
    throw new Error("The low-poly impostor shader no longer has the light this skin replaces");
  }
  return `${source.slice(0, from)}${STYLIZED_LIGHT}${source.slice(to + LIGHT_TO.length)}`
    .replace("float hash3(vec3 p) {", `${TOON_GLSL}\nfloat hash3(vec3 p) {`)
    .replace("return vec3(0.18, 2.4, 0.0);", "return vec3(0.22, 2.9, 0.0);")
    .replace("colour.rgb = mix(colour.rgb, u_haze * colour.a, haze);", "colour.rgb = mix(colour.rgb, airOf() * colour.a, haze);");
}

export const STYLIZED_IMPOSTOR_FRAGMENT = stylizedImpostorFragment();
