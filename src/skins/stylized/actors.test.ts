import { describe, expect, it } from "vitest";

import { BURST_MS, EncounterSim, type Burst } from "../../game/encounter-sim";
import { HERO_EQUIPPED, SWING, SWING_BEATS } from "../../game/models";
import { bladeSweep } from "../../game/hero/swing-trail";
import { DEFAULT_SCENE_OPTIONS } from "../../game/scene-options";
import { effectSwitches } from "../../game/effects";
import type { DrawableHandle, FrameScene, FrameUniforms, LowpolyBackend, ShaderFeatures } from "../lowpoly/backend";
import { heroHeightPx } from "../lowpoly/hero-mesh";
import { LowpolyGame } from "../lowpoly/lowpoly-game";
import { Kind, MeshBuilder, VERTEX_BYTES } from "../lowpoly/mesh";
import { STYLIZED_ART, stylizedDisplay } from "./index";
import { bladeEdge, glowPulse, knightHeightPx, knightMesh } from "./knight";
import { STYLIZED_LOOK } from "./palette";
import { dot } from "./shapes";
import { burstFx, fireballFx, refineBands, slashBands, slashMesh, SLASH_REACH } from "./spells";

interface Vertex {
  readonly pos: readonly [number, number, number];
  readonly anchor: readonly [number, number];
  readonly kind: number;
  readonly alpha: number;
}

function vertices(b: MeshBuilder): Vertex[] {
  const bytes = b.bytesView();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Vertex[] = [];
  for (let at = 0; at < bytes.byteLength; at += VERTEX_BYTES) {
    const f = (i: number): number => view.getFloat32(at + i * 4, true);
    out.push({ pos: [f(0), f(1), f(2)], anchor: [f(3), f(4)], kind: bytes[at + 23]!, alpha: bytes[at + 27]! / 255 });
  }
  return out;
}

const STANCE = { yaw: 0, enchanted: false, sunk: 0, elapsedMs: 0 };

describe("the knight", () => {
  const b = new MeshBuilder();
  knightMesh(b, HERO_EQUIPPED.basePose, STANCE);
  const all = vertices(b);

  it("is plate, glowing seams and cloth, every vertex footed at his foot", () => {
    const kinds = new Set(all.map((v) => v.kind));
    expect(kinds.has(Kind.metal)).toBe(true);
    expect(kinds.has(Kind.glow)).toBe(true);
    expect(kinds.has(Kind.body)).toBe(true);
    expect(all.every((v) => v.anchor[0] === 0 && v.anchor[1] === 0)).toBe(true);
  });

  it("stands on his ground and is taller than the skeleton for his spikes and helm", () => {
    expect(Math.min(...all.map((v) => v.pos[2]))).toBeGreaterThan(-0.2);
    expect(knightHeightPx()).toBeGreaterThan(heroHeightPx());
  });

  it("turns as one rig: a quarter turn moves him, it does not rebuild him", () => {
    const turned = new MeshBuilder();
    knightMesh(turned, HERO_EQUIPPED.basePose, { ...STANCE, yaw: Math.PI / 2 });
    expect(turned.vertexCount).toBe(b.vertexCount);
    expect(vertices(turned)).not.toEqual(all);
  });

  it("burns the blade when it is enchanted", () => {
    const glowing = (enchanted: boolean): number => {
      const m = new MeshBuilder();
      knightMesh(m, HERO_EQUIPPED.basePose, { ...STANCE, enchanted });
      return vertices(m).filter((v) => v.kind === Kind.glow).length;
    };
    expect(glowing(true)).toBeGreaterThan(glowing(false));
  });

  it("pulses his glow but never puts it out", () => {
    for (let ms = 0; ms < 5000; ms += 97) {
      expect(glowPulse(ms)).toBeGreaterThan(0.6);
      expect(glowPulse(ms)).toBeLessThanOrEqual(1);
    }
  });

  it("lays the blade's edges square to its length, whichever way it points", () => {
    const right = [1, 0, 0] as const;
    const ahead = [0, 1, 0] as const;
    for (const axis of [[0, 0, -1], [0.6, 0, -0.8], [1, 0, 0], [0, 0.6, 0.8]] as const) {
      const edge = bladeEdge(axis, right, ahead);
      expect(Math.abs(dot(edge, axis))).toBeLessThan(1e-9);
      expect(Math.hypot(...edge)).toBeCloseTo(1, 9);
    }
  });
});

describe("the slash", () => {
  it("runs from a clear root to a white-hot point, in either colour", () => {
    for (const enchanted of [false, true]) {
      const bands = slashBands(enchanted);
      expect(bands[0]!.at).toBe(0);
      expect(bands[0]!.alpha).toBe(0);
      expect(bands.at(-1)!.at).toBe(1);
      expect(bands.at(-1)!.alpha).toBe(1);
      for (let i = 1; i < bands.length; i += 1) {
        expect(bands[i]!.at).toBeGreaterThan(bands[i - 1]!.at);
      }
    }
  });

  it("is refined into narrow bands that keep both ends", () => {
    const bands = slashBands(false);
    const fine = refineBands(bands, 3);
    expect(fine).toHaveLength((bands.length - 1) * 3 + 1);
    expect(fine[0]).toEqual(bands[0]);
    expect(fine.at(-1)).toEqual(bands.at(-1));
  });

  it("reaches out to the knight's point, past the sweep's tip", () => {
    expect(SLASH_REACH).toBeGreaterThan(1);
  });

  it("draws glowing faces through a real sweep, nothing through none, and embers only when burning", () => {
    const sweep = bladeSweep(Math.round(SWING.durationMs * (SWING_BEATS.windup + 0.12)), HERO_EQUIPPED.basePose, { yaw: 0 });
    expect(sweep.length).toBeGreaterThan(1);
    const draw = (enchanted: boolean, samples = sweep): Vertex[] => {
      const b = new MeshBuilder();
      slashMesh(b, samples, { enchanted, sunk: 0, elapsedMs: 0 });
      return vertices(b);
    };
    const plain = draw(false);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every((v) => v.kind === Kind.glow)).toBe(true);
    expect(draw(false, [])).toHaveLength(0);
    expect(draw(true).length).toBeGreaterThan(plain.length);
  });
});

describe("the spells", () => {
  it("draw a fireball only while it flies", () => {
    const sim = new EncounterSim();
    const ball = { seed: 7, origin: { x: 10, y: 10 }, heading: { x: 1, y: 0 }, direction: { x: 1, y: 0 }, travelled: 1, ageMs: 100, flying: true } as never;
    const b = new MeshBuilder();
    fireballFx(b, ball, { x: 10, y: 10 }, 0);
    expect(b.vertexCount).toBeGreaterThan(0);
    const out = new MeshBuilder();
    fireballFx(out, { ...(ball as object), flying: false } as never, { x: 10, y: 10 }, 0);
    expect(out.vertexCount).toBe(0);
    expect(sim.fireballs).toHaveLength(0);
  });

  it("draw a blast and a nova at every age of their lives, all of it glowing", () => {
    for (const kind of ["blast", "nova"] as const) {
      for (const share of [0, 0.1, 0.5, 0.9, 1]) {
        const burst: Burst = { kind, at: { x: 5, y: 5 }, radius: 1.4, ageMs: BURST_MS[kind] * share };
        const b = new MeshBuilder();
        burstFx(b, burst, { x: 5, y: 5 }, 0);
        expect(vertices(b).every((v) => v.kind === Kind.glow)).toBe(true);
        if (share < 1) {
          expect(b.vertexCount, `${kind} at ${share}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("raise the nova's ice in the middle of its life and sink it by the end", () => {
    const tallest = (share: number): number => {
      const b = new MeshBuilder();
      burstFx(b, { kind: "nova", at: { x: 0, y: 0 }, radius: 1.4, ageMs: BURST_MS.nova * share }, { x: 0, y: 0 }, 0);
      return Math.max(0, ...vertices(b).map((v) => v.pos[2]));
    };
    expect(tallest(0.35)).toBeGreaterThan(0.2);
    expect(tallest(0.99)).toBeLessThan(tallest(0.35));
  });
});

/** A backend that draws nothing. */
class Recorder implements LowpolyBackend {
  readonly kind = "webgl";
  scene: FrameScene | undefined;
  setFeatures(_features: ShaderFeatures): void {}
  createDrawable(): DrawableHandle {
    return { count: 0 };
  }
  update(drawable: DrawableHandle, bytes: Uint8Array): void {
    drawable.count = bytes.byteLength / VERTEX_BYTES;
  }
  render(_frame: FrameUniforms, scene: FrameScene): void {
    this.scene = scene;
  }
}

describe("the stylized skin on the low-poly frame loop", () => {
  it("frames the knight by his own height and draws him", () => {
    const backend = new Recorder();
    const game = new LowpolyGame(backend, { ...DEFAULT_SCENE_OPTIONS, effects: effectSwitches([]) }, STYLIZED_LOOK, stylizedDisplay(new URLSearchParams()), STYLIZED_ART);
    expect(game.heroHeight).toBe(knightHeightPx());
    game.step(16);
    game.draw(1280, 720);
    const hero = backend.scene!.solids.at(-1)!.drawable;
    expect(hero.count).toBeGreaterThan(0);
  });

  it("draws crowns as round impostors unless `?leaves=mesh` asks for plates", () => {
    expect(stylizedDisplay(new URLSearchParams()).leaves).toBe("impostor");
    expect(stylizedDisplay(new URLSearchParams("leaves=mesh")).leaves).toBe("mesh");
    expect(stylizedDisplay(new URLSearchParams("res=low")).resolution).toBe("low");
  });
});
