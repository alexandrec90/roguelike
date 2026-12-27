/**
 * The stylized sky and rain: full-screen passes, the low-poly skin's shapes
 * painted for this look.
 *
 * - **Sky**: the hour's colours, the zenith deepened and saturated toward the
 *   reference's cobalt, a pale glowing band where it meets the horizon, and the
 *   far air below the line as the world's haze is.
 * - **Rain**: the low-poly lattice of streaks, brighter and cooler, each with a
 *   bright head, so a downpour reads as glinting strands; the head burns a
 *   little past white for the bloom.
 */

import { glslFloat } from "./toon-glsl";

export const STYLIZED_SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_height;
uniform float u_horizon;
uniform vec3 u_top;
uniform vec3 u_bottom;
uniform vec3 u_haze;
out vec4 outColour;

vec3 saturate3(vec3 c, float amount) {
  float grey = dot(c, vec3(0.299, 0.587, 0.114));
  return max(mix(vec3(grey), c, amount), 0.0);
}

void main() {
  float y = (1.0 - v_uv.y) * u_height;
  float t = clamp(y / max(u_horizon, 1.0), 0.0, 1.0);
  vec3 top = saturate3(u_top, 1.35) * vec3(0.86, 0.92, 1.06);
  vec3 low = saturate3(u_bottom, 1.1) * 1.06;
  vec3 sky = mix(top, low, pow(t, 1.6));
  // The glow along the line, where the air is thickest.
  sky += (low * 0.35 + vec3(0.05)) * smoothstep(0.75, 1.0, t);
  vec3 air = mix(u_haze, u_haze * vec3(0.9, 0.9, 1.12), 0.6);
  outColour = vec4(y > u_horizon ? air : sky, 1.0);
}
`;

/** The rain's streaks: three layers at three speeds, as the low-poly rain is. */
export const STYLIZED_RAIN_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec2 u_size;     // logical width, height
uniform vec4 u_rain;     // strength, time (seconds), slant, light
out vec4 outColour;

float hash(vec2 cell, float salt) {
  uvec2 q = uvec2(ivec2(cell) + 4096) * uvec2(1597334673u, 3812015801u) + uint(salt * 131.0);
  uint n = (q.x ^ q.y) * 1597334673u;
  n ^= n >> 15u;
  n *= 2246822519u;
  n ^= n >> 13u;
  return float(n) / 4294967295.0;
}

void main() {
  vec2 p = vec2(v_uv.x, 1.0 - v_uv.y) * u_size;
  float alpha = 0.0;
  float head = 0.0;
  for (int layer = 0; layer < 3; layer++) {
    float l = float(layer);
    vec2 cell = vec2(6.0 + l * 2.5, 26.0 + l * 12.0);
    float speed = 170.0 + l * 80.0;
    vec2 q = vec2(p.x - p.y * u_rain.z, p.y - u_rain.y * speed + l * 37.0);
    vec2 index = floor(q / cell);
    vec2 inside = fract(q / cell);
    if (hash(index, l) > u_rain.x * 0.8) {
      continue;
    }
    float column = 0.2 + 0.6 * hash(index, l + 9.0);
    float thin = 1.0 - smoothstep(0.0, 0.55 / cell.x, abs(inside.x - column));
    float span = 0.4 + 0.3 * hash(index, l + 17.0);
    float along = inside.y / span;
    float streak = smoothstep(0.0, 0.5, along) * (1.0 - smoothstep(0.92, 1.0, along));
    float tip = smoothstep(0.75, 0.95, along) * (1.0 - smoothstep(0.95, 1.0, along));
    float weight = ${glslFloat(0.15)} + 0.08 * l;
    alpha = max(alpha, thin * streak * weight);
    head = max(head, thin * tip * weight);
  }
  vec3 colour = vec3(0.78, 0.9, 1.0) * u_rain.w * (1.0 + 1.6 * head / max(alpha, 1e-3));
  outColour = vec4(colour, min(alpha + head, 1.0));
}
`;
