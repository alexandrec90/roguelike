/**
 * The stylized skin: the low-poly skin's planet, painted like a hand-painted
 * fantasy game - toon light with blue-violet shade and bright rims, a dark
 * knight with a glowing visor, spells that burn past white into a bloom,
 * cyan water with foam, and a graded, vignetted frame.
 *
 * It owns no geometry and decides nothing. Where everything is, and every
 * body's shape, is the low-poly skin's (`mountGeometry`), so the two skins show
 * the same hills and trees; the hero is the shared rig. What is this skin's:
 *
 * | Module | Owns |
 * | --- | --- |
 * | `palette.ts` | every material's colour (`STYLIZED_LOOK`), the knight's and the spells' |
 * | `toon-glsl.ts` | the light: one soft step, shade leant blue-violet, rims, seamless noise, the air |
 * | `world-glsl.ts` | each kind's paint: painted ground, banded rock, plate, jelly, glow |
 * | `water-glsl.ts` | cyan water: caustics, shore foam, foam rings |
 * | `impostor-glsl.ts` | crowns, clouds and smoke in the same light |
 * | `sky-glsl.ts` | the sky and the rain |
 * | `sway.ts` | the wind: bigger, with follow-through and a still wood's breath |
 * | `knight.ts`, `shapes.ts` | the hero's plate, spikes, seams and greatsword |
 * | `spells.ts` | the slash, the fireball, the blast and the nova |
 * | `post.ts` | the float target, bloom and grade |
 *
 * It draws with WebGL2 only: its bloom and grade are written for that backend.
 * The low-poly skin's WebGPU wave simulation is not used here; the water's
 * rings are the procedural ones.
 */

import type { EffectSwitches } from "../../game/effects";
import { puddleField } from "../../game/water/puddle-field";
import type { ActorArt } from "../lowpoly/actor-frame";
import type { LowpolyBackend } from "../lowpoly/backend";
import { makeCanvas, mountGeometry, type BackendChoice } from "../lowpoly/index";
import { impostorVertex } from "../lowpoly/impostor-glsl";
import { readLookOptions, type LookOptions } from "../lowpoly/look-options";
import { rgb } from "../lowpoly/mesh";
import { WebGlBackend, type WebGlFlavour } from "../lowpoly/renderer";
import { worldVertex } from "../lowpoly/shaders";
import { STYLIZED_IMPOSTOR_FRAGMENT } from "./impostor-glsl";
import { knightHeightPx, knightMesh } from "./knight";
import { STYLIZED_LOOK } from "./palette";
import { PostChain } from "./post";
import { STYLIZED_RAIN_FRAGMENT, STYLIZED_SKY_FRAGMENT } from "./sky-glsl";
import { burstFx, fireballFx, slashMesh } from "./spells";
import { stylizedSwayGlsl } from "./sway";
import { stylizedWorldFragment } from "./world-glsl";

/** The knight and his spells. */
export const STYLIZED_ART: ActorArt = {
  hero: knightMesh,
  trail: slashMesh,
  fireball: fireballFx,
  burst: burstFx,
  heightPx: knightHeightPx,
};

/** This skin's shaders and screen, for the WebGL2 backend. */
export function stylizedFlavour(samples: number, effects: EffectSwitches): WebGlFlavour {
  return {
    worldVertex: (features) => worldVertex(features, stylizedSwayGlsl(features.sway)),
    worldFragment: stylizedWorldFragment,
    impostorVertex: (features) => impostorVertex(features, stylizedSwayGlsl(features.sway)),
    impostorFragment: STYLIZED_IMPOSTOR_FRAGMENT,
    skyFragment: STYLIZED_SKY_FRAGMENT,
    rainFragment: STYLIZED_RAIN_FRAGMENT,
    uniforms: (gl, program, frame) => {
      gl.uniform3fv(program.at("u_skyLow"), rgb(frame.atmosphere.skyHorizon));
    },
    screen: (gl) => new PostChain(gl, samples, effects),
  };
}

/** `?leaves=mesh` keeps the faceted plates; otherwise crowns are round, toon-lit impostor balls. */
export function stylizedDisplay(query: URLSearchParams): LookOptions {
  return { ...readLookOptions(query), leaves: query.get("leaves")?.trim().toLowerCase() === "mesh" ? "mesh" : "impostor" };
}

export function mount(host: HTMLElement, query: URLSearchParams, effects: EffectSwitches): void {
  mountGeometry(host, query, effects, {
    look: STYLIZED_LOOK,
    art: STYLIZED_ART,
    display: stylizedDisplay(query),
    createBackend: (into, choice, display) => createBackend(into, choice, display, effects),
  });
}

async function createBackend(
  host: HTMLElement,
  choice: BackendChoice,
  display: LookOptions,
  effects: EffectSwitches,
): Promise<{ canvas: HTMLCanvasElement; backend: LowpolyBackend }> {
  const canvas = makeCanvas(host, display);
  // The frame is multisampled in the post chain's own target, so the canvas needs neither samples nor depth.
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (gl === null) {
    canvas.remove();
    throw new Error("The stylized skin needs WebGL2");
  }
  const backend = new WebGlBackend(gl, puddleField(), choice.features, stylizedFlavour(choice.samples, effects));
  console.info("Stylized skin: drawing with webgl");
  return { canvas, backend };
}
