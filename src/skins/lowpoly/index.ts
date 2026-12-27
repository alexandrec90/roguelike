/**
 * The low-poly skin: the same planet and the same hero, as flat-shaded 3D
 * geometry at the window's own resolution.
 *
 * What it keeps from the pixel skin is the identity, exactly: the pitched-back
 * local view (`placement.ts`) and the treadmill-lip horizon, from the same
 * curve. What it drops is the pixel contract - no 320×180 target, no closed ink
 * set, no dither - because a skin owns its look.
 *
 * | Module | Owns |
 * | --- | --- |
 * | `placement.ts` | the projection: local view plus lip, with a depth key; the CPU twin of the vertex shader |
 * | `shaders.ts` | the GLSL: placement, flat light, haze; and the sky |
 * | `renderer.ts` | the WebGL2 context: buffers, passes, uniforms |
 * | `lowpoly-game.ts` | a frame: step the shared simulation, build the actors, draw |
 * | `world-chunks.ts` | the planet as 64 static chunks, drawn at their nearest image round the wrap |
 * | `terrain-mesh.ts`, `scenery-mesh.ts` | ground, lakes, landforms; each scenery species |
 * | `hero-mesh.ts`, `actor-mesh.ts` | the rigged hero; slimes, fireballs, bursts |
 * | `mesh.ts`, `primitives.ts`, `palette.ts` | flat-shaded triangles, the solids, the skin's colours |
 * | `look.ts`, `ground-relief.ts`, `ground-facets.ts` | `?look=`: flat, or painted (stepped light in many colours, hills of planes and facets) |
 */

import { FrameClock } from "../../engine/loop";
import type { EffectSwitches } from "../../game/effects";
import { aimAt, pressButton, pressKey, releaseAll, releaseButton, releaseKey } from "../../game/controls";
import { HelpOverlay } from "../../game/help-overlay";
import { mouseButtonOf } from "../../game/keybindings";
import { readSceneOptions } from "../../game/scene-options";
import { puddleField } from "../../game/water/puddle-field";
import type { ActorArt } from "./actor-frame";
import { backendOrder, parseGpu, parseMsaa, shaderFeatures, type GpuChoice, type LowpolyBackend, type ShaderFeatures } from "./backend";
import { parseLook, type Look } from "./look";
import { lowResCanvas, readLookOptions, type LookOptions } from "./look-options";
import { LowpolyGame } from "./lowpoly-game";
import { backingSize } from "./placement";
import { WebGlBackend } from "./renderer";
import { WebGpuBackend } from "./webgpu/webgpu-renderer";


export function mount(host: HTMLElement, query: URLSearchParams, effects: EffectSwitches): void {
  mountGeometry(host, query, effects, {
    look: parseLook(query.get("look")),
    display: readLookOptions(query),
    createBackend,
  });
}

/** What the backends are chosen from: `?gpu=`, the samples a pixel, and the first shader build. */
export interface BackendChoice {
  readonly gpu: GpuChoice;
  readonly samples: number;
  readonly features: ShaderFeatures;
}

/**
 * A skin drawn with this skin's geometry: the low-poly skin itself, or one that
 * paints the same planet its own way (`src/skins/stylized/`). Its look and
 * palette, the hero and spells it draws, its drawing knobs, and how it makes
 * a backend and a canvas.
 */
export interface GeometrySkin {
  readonly look: Look;
  readonly art?: ActorArt;
  readonly display: LookOptions;
  createBackend(host: HTMLElement, choice: BackendChoice, display: LookOptions): Promise<{ canvas: HTMLCanvasElement; backend: LowpolyBackend }>;
}

/** Start a skin drawn with this geometry: pick its backend, then run the frame loop. */
export function mountGeometry(host: HTMLElement, query: URLSearchParams, effects: EffectSwitches, skin: GeometrySkin): void {
  // The page's live effect switches, not the query's copy: the panel flips them mid-run.
  const options = { ...readSceneOptions(query), effects };
  const display = skin.display;
  // An effect switched off that lives in a shader is left out of it (`ShaderFeatures`);
  // these are the first shaders built, and a switch later swaps in another build.
  const choice = {
    gpu: parseGpu(query.get("gpu")),
    samples: parseMsaa(query.get("msaa"), display.resolution === "low" ? 1 : 4),
    features: shaderFeatures(options.effects),
  };
  void skin
    .createBackend(host, choice, display)
    .then(({ canvas, backend }) => start(host, canvas, new LowpolyGame(backend, options, skin.look, display, skin.art), display));
}

/** A full-window canvas for the skin; at `?res=low`, its pixels blown up whole rather than smoothed. */
export function makeCanvas(host: HTMLElement, display: LookOptions): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.imageRendering = display.resolution === "low" ? "pixelated" : "auto";
  host.appendChild(canvas);
  return canvas;
}

/**
 * The first backend that works, in `backendOrder`. Each try gets a fresh canvas:
 * a canvas keeps the first kind of context it was asked for, so one that
 * WebGPU refused cannot become a WebGL2 canvas.
 */
async function createBackend(
  host: HTMLElement,
  choice: BackendChoice,
  display: LookOptions,
): Promise<{ canvas: HTMLCanvasElement; backend: LowpolyBackend }> {
  const reasons: string[] = [];
  for (const kind of backendOrder(choice.gpu, "gpu" in navigator)) {
    const canvas = makeCanvas(host, display);
    try {
      const backend =
        kind === "webgpu"
          ? await WebGpuBackend.create(canvas, puddleField(), choice.samples, choice.features)
          : webglBackend(canvas, choice.samples, choice.features);
      console.info(`Low-poly skin: drawing with ${kind}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}`);
      return { canvas, backend };
    } catch (error) {
      canvas.remove();
      reasons.push(`${kind} unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`The low-poly skin has no way to draw: ${reasons.join("; ")}`);
}

function webglBackend(canvas: HTMLCanvasElement, samples: number, features: ShaderFeatures): LowpolyBackend {
  const gl = canvas.getContext("webgl2", { antialias: samples > 1, alpha: false, depth: true, powerPreference: "low-power" });
  if (gl === null) {
    throw new Error("no WebGL2 context");
  }
  return new WebGlBackend(gl, puddleField(), features);
}

function start(host: HTMLElement, canvas: HTMLCanvasElement, game: LowpolyGame, display: LookOptions): void {
  const fit = (): void => {
    if (display.resolution === "low") {
      // One logical pixel to one buffer pixel, blown up by a whole factor: the canvas overhangs by under a pixel.
      const size = lowResCanvas(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.style.width = `${size.cssWidth}px`;
      canvas.style.height = `${size.cssHeight}px`;
      game.resize(size.width / size.height, size.height);
      return;
    }
    const size = backingSize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
    canvas.width = size.width;
    canvas.height = size.height;
    game.resize(host.clientWidth / Math.max(host.clientHeight, 1));
  };
  fit();
  window.addEventListener("resize", fit);
  bindInput(canvas, game);
  HelpOverlay.attach(host);

  const clock = new FrameClock();
  document.addEventListener("visibilitychange", () => clock.reset());
  const frame = (now: number): void => {
    const delta = clock.tick(now);
    if (game.ready()) {
      game.step(delta);
      game.draw(canvas.width, canvas.height);
    } else {
      game.build();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // A handle for a browser-driving agent in a dev build; never shipped.
  if (import.meta.env.DEV) {
    (window as unknown as { __lowpoly: LowpolyGame }).__lowpoly = game;
  }
}

/**
 * Keys and the mouse into the shared control state - the same translation the
 * pixel skin's hero layer does, against this skin's logical view.
 */
function bindInput(canvas: HTMLCanvasElement, game: LowpolyGame): void {
  const controls = game.hero.controls;
  window.addEventListener("keydown", (event) => {
    if (pressKey(controls, event.code)) {
      event.preventDefault();
    }
  });
  window.addEventListener("keyup", (event) => {
    if (releaseKey(controls, event.code)) {
      event.preventDefault();
    }
  });
  // Aim from his chest, in the logical pixels the projection is written in.
  const aim = (event: MouseEvent): void => {
    const box = canvas.getBoundingClientRect();
    const view = game.view;
    const x = ((event.clientX - box.left) / box.width) * view.width;
    const y = ((event.clientY - box.top) / box.height) * view.height;
    aimAt(controls, x - view.footX, y - (view.footY - game.heroHeight / 2));
  };
  window.addEventListener("pointermove", aim);
  canvas.addEventListener("pointerdown", (event) => {
    aim(event);
    pressButton(controls, mouseButtonOf(event.button));
  });
  window.addEventListener("pointerup", (event) => releaseButton(controls, mouseButtonOf(event.button)));
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("blur", () => releaseAll(controls));
}
