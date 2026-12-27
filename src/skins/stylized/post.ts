/**
 * Where the stylized frame is drawn, and how it reaches the screen.
 *
 * The world is drawn into a float target (multisampled, then resolved), so a
 * glow can burn past white. Then two effects, each a switch:
 *
 * - **Bloom** (`bloom`): what is brighter than `BLOOM.threshold` is cut out at
 *   half size, blurred down a pyramid of halvings and back up it, and added
 *   over the frame - the soft spill round every spell, the visor and the sun's
 *   glint on water.
 * - **Grade** (`grade`): a tone curve with a soft shoulder (a hot core goes to
 *   white, not to a flat clip), a little more saturation, light leant warm and
 *   shade leant cool, and a vignette.
 *
 * Off, an effect's passes are not run and its code is not in the composite
 * shader: a variant is built for each pair of switches the first time it is
 * asked for. Without `EXT_color_buffer_float` the target is bytes: nothing
 * passes white, so the bloom takes the brightest of what there is instead.
 */

import type { EffectSwitches } from "../../game/effects";
import { program, Uniforms } from "../lowpoly/gl-util";
import type { FrameUniforms } from "../lowpoly/backend";
import type { ScreenTarget } from "../lowpoly/renderer";
import { glslFloat } from "./toon-glsl";

export const BLOOM = {
  /** Brightness a pixel must pass to bloom, in a float target; and the soft knee under it. */
  threshold: 1.0,
  knee: 0.45,
  /** The same in a byte target, where nothing passes 1. */
  byteThreshold: 0.82,
  /** How much of the blur is added back over the frame. */
  gain: 0.85,
  /** Halvings below the half-size cut: the widest spill. */
  levels: 6,
} as const;

export const GRADE = {
  /** Where the tone curve's shoulder starts: below it a pixel is untouched. */
  shoulder: 0.78,
  /** How much of the shoulder is taken per channel - what turns a core past white to white. */
  whiten: 0.3,
  saturation: 1.12,
  /** Multiplied over the light and over the shade. */
  warm: [1.04, 1.0, 0.94],
  cool: [0.93, 0.96, 1.08],
  /** How dark the corners go. */
  vignette: 0.28,
} as const;

const FULLSCREEN = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** The bright cut, at half size: four bilinear taps, and the soft-kneed threshold. */
const PREFILTER = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_texel;
uniform vec2 u_cut;   // threshold, knee
out vec4 outColour;
void main() {
  vec3 c = 0.25 * (texture(u_source, v_uv + u_texel * vec2(-1.0, -1.0)).rgb + texture(u_source, v_uv + u_texel * vec2(1.0, -1.0)).rgb
    + texture(u_source, v_uv + u_texel * vec2(-1.0, 1.0)).rgb + texture(u_source, v_uv + u_texel * vec2(1.0, 1.0)).rgb);
  c = min(c, vec3(24.0));
  float bright = max(c.r, max(c.g, c.b));
  float soft = clamp(bright - u_cut.x + u_cut.y, 0.0, 2.0 * u_cut.y);
  soft = soft * soft / (4.0 * u_cut.y + 1e-4);
  float keep = max(soft, bright - u_cut.x) / max(bright, 1e-4);
  outColour = vec4(c * keep, 1.0);
}
`;

/** A halving: four bilinear taps, each the mean of four texels. */
const DOWN = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_texel;
out vec4 outColour;
void main() {
  vec3 c = texture(u_source, v_uv + u_texel * vec2(-1.0, -1.0)).rgb + texture(u_source, v_uv + u_texel * vec2(1.0, -1.0)).rgb
    + texture(u_source, v_uv + u_texel * vec2(-1.0, 1.0)).rgb + texture(u_source, v_uv + u_texel * vec2(1.0, 1.0)).rgb;
  outColour = vec4(c * 0.25, 1.0);
}
`;

/** Back up a level: a 3×3 tent, added over the level above. */
const UP = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_texel;
out vec4 outColour;
void main() {
  vec3 c = texture(u_source, v_uv).rgb * 4.0;
  c += (texture(u_source, v_uv + vec2(u_texel.x, 0.0)).rgb + texture(u_source, v_uv - vec2(u_texel.x, 0.0)).rgb
    + texture(u_source, v_uv + vec2(0.0, u_texel.y)).rgb + texture(u_source, v_uv - vec2(0.0, u_texel.y)).rgb) * 2.0;
  c += texture(u_source, v_uv + u_texel).rgb + texture(u_source, v_uv - u_texel).rgb
    + texture(u_source, v_uv + vec2(u_texel.x, -u_texel.y)).rgb + texture(u_source, v_uv + vec2(-u_texel.x, u_texel.y)).rgb;
  outColour = vec4(c / 16.0, 1.0);
}
`;

const vec3 = (v: readonly number[]): string => `vec3(${v.map(glslFloat).join(", ")})`;

/** The composite: the frame, its bloom if on, its grade if on. Only what is on is in the source. */
export function compositeFragment(bloom: boolean, grade: boolean): string {
  return `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
out vec4 outColour;

/** A value untouched below the shoulder, then easing toward 1 rather than clipping at it. */
float ease(float x) {
  const float s = ${glslFloat(GRADE.shoulder)};
  return x <= s ? x : s + (1.0 - s) * (1.0 - exp(-(x - s) / (1.0 - s)));
}

/**
 * The shoulder, mostly by the brightest channel so a hot orange stays orange
 * rather than clipping to yellow, with a share taken per channel so the very
 * hottest cores still go white.
 */
vec3 shoulder(vec3 c) {
  float top = max(c.r, max(c.g, c.b));
  vec3 kept = top > 0.0 ? c * (ease(top) / top) : c;
  vec3 each = vec3(ease(c.r), ease(c.g), ease(c.b));
  return mix(kept, each, ${glslFloat(GRADE.whiten)});
}

void main() {
  vec3 c = texture(u_scene, v_uv).rgb;
  ${bloom ? `c += texture(u_bloom, v_uv).rgb * ${glslFloat(BLOOM.gain)};` : ""}
  ${
    grade
      ? `c = shoulder(c);
  float grey = dot(c, vec3(0.299, 0.587, 0.114));
  c = max(mix(vec3(grey), c, ${glslFloat(GRADE.saturation)}), 0.0);
  c *= mix(${vec3(GRADE.cool)}, ${vec3(GRADE.warm)}, smoothstep(0.15, 0.7, grey));
  vec2 from = v_uv - 0.5;
  c *= 1.0 - ${glslFloat(GRADE.vignette)} * smoothstep(0.2, 0.75, dot(from, from) * 1.6);`
      : ""
  }
  // A whisper of noise breaks the banding a smooth sky shows in eight bits.
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  outColour = vec4(clamp(c, 0.0, 1.0) + (n - 0.5) / 255.0, 1.0);
}
`;
}

interface Level {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
}

/** The sizes of the bloom's pyramid for a frame this big: half, then halvings, none under 2 pixels. */
export function bloomLevels(width: number, height: number, levels: number = BLOOM.levels): { width: number; height: number }[] {
  const out: { width: number; height: number }[] = [];
  let w = Math.max(1, Math.floor(width / 2));
  let h = Math.max(1, Math.floor(height / 2));
  for (let i = 0; i <= levels && w >= 2 && h >= 2; i += 1) {
    out.push({ width: w, height: h });
    w = Math.floor(w / 2);
    h = Math.floor(h / 2);
  }
  return out;
}

export class PostChain implements ScreenTarget {
  private readonly float: boolean;
  private readonly samples: number;
  private readonly drawBuffer: WebGLFramebuffer;
  private readonly colourStore: WebGLRenderbuffer;
  private readonly depthStore: WebGLRenderbuffer;
  private readonly sceneTexture: WebGLTexture;
  private readonly sceneBuffer: WebGLFramebuffer;
  private readonly vao: WebGLVertexArrayObject;
  private readonly prefilter: Uniforms;
  private readonly down: Uniforms;
  private readonly up: Uniforms;
  private readonly composites = new Map<string, Uniforms>();
  private levels: Level[] = [];
  private width = 0;
  private height = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    samples: number,
    private readonly effects: EffectSwitches,
  ) {
    this.float = gl.getExtension("EXT_color_buffer_float") !== null;
    this.samples = Math.max(1, Math.min(samples, gl.getParameter(gl.MAX_SAMPLES) as number));
    this.drawBuffer = gl.createFramebuffer();
    this.colourStore = gl.createRenderbuffer();
    this.depthStore = gl.createRenderbuffer();
    this.sceneTexture = gl.createTexture();
    this.sceneBuffer = gl.createFramebuffer();
    this.vao = gl.createVertexArray();
    this.prefilter = new Uniforms(gl, program(gl, FULLSCREEN, PREFILTER));
    this.down = new Uniforms(gl, program(gl, FULLSCREEN, DOWN));
    this.up = new Uniforms(gl, program(gl, FULLSCREEN, UP));
  }

  /** Whether glows can pass white here: the target is float. */
  get hdr(): boolean {
    return this.float;
  }

  begin(width: number, height: number): void {
    const gl = this.gl;
    this.fit(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.samples > 1 ? this.drawBuffer : this.sceneBuffer);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  finish(_frame: FrameUniforms): void {
    const gl = this.gl;
    if (this.samples > 1) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.drawBuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.sceneBuffer);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    gl.bindVertexArray(this.vao);
    const bloom = this.effects.on("bloom") && this.levels.length > 0;
    if (bloom) {
      this.blur();
    }
    const grade = this.effects.on("grade");
    const composite = this.composite(bloom, grade);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(composite.target);
    this.bind(0, this.sceneTexture, composite, "u_scene");
    if (bloom) {
      this.bind(1, this.levels[0]!.texture, composite, "u_bloom");
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.depthMask(true);
  }

  /** The bright cut down the pyramid and back up, ending in level 0. */
  private blur(): void {
    const gl = this.gl;
    const levels = this.levels;
    this.pass(this.prefilter, this.sceneTexture, this.width, this.height, levels[0]!);
    gl.uniform2f(this.prefilter.at("u_cut"), this.float ? BLOOM.threshold : BLOOM.byteThreshold, BLOOM.knee);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (let i = 1; i < levels.length; i += 1) {
      const from = levels[i - 1]!;
      this.pass(this.down, from.texture, from.width, from.height, levels[i]!);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = levels.length - 1; i > 0; i -= 1) {
      const from = levels[i]!;
      this.pass(this.up, from.texture, from.width, from.height, levels[i - 1]!);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }

  /** Draw from `source` (that size) into `into` with `uniforms`' program; the caller draws. */
  private pass(uniforms: Uniforms, source: WebGLTexture, width: number, height: number, into: Level): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
    gl.viewport(0, 0, into.width, into.height);
    gl.useProgram(uniforms.target);
    this.bind(0, source, uniforms, "u_source");
    gl.uniform2f(uniforms.at("u_texel"), 1 / width, 1 / height);
  }

  private bind(unit: number, texture: WebGLTexture, uniforms: Uniforms, name: string): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniforms.at(name), unit);
  }

  private composite(bloom: boolean, grade: boolean): Uniforms {
    const key = `${bloom ? "B" : "b"}${grade ? "G" : "g"}`;
    let built = this.composites.get(key);
    if (built === undefined) {
      built = new Uniforms(this.gl, program(this.gl, FULLSCREEN, compositeFragment(bloom, grade)));
      this.composites.set(key, built);
    }
    return built;
  }

  private fit(width: number, height: number): void {
    if (width === this.width && height === this.height) {
      return;
    }
    const gl = this.gl;
    this.width = width;
    this.height = height;
    const [internal, type] = this.float ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
    if (this.samples > 1) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.colourStore);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, internal, width, height);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthStore);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawBuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.colourStore);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthStore);
    } else {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthStore);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    }
    this.texture(this.sceneTexture, width, height, internal, type);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTexture, 0);
    if (this.samples === 1) {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthStore);
    }
    for (const level of this.levels) {
      gl.deleteTexture(level.texture);
      gl.deleteFramebuffer(level.framebuffer);
    }
    this.levels = bloomLevels(width, height).map(({ width: w, height: h }) => {
      const texture = gl.createTexture();
      this.texture(texture, w, h, internal, type);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, framebuffer, width: w, height: h };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private texture(texture: WebGLTexture, width: number, height: number, internal: number, type: number): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}
