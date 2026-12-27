import { describe, expect, it } from "vitest";

import { Kind } from "../lowpoly/mesh";
import { MAX_LEAN, MAX_PUSHES, STILL_WIND, SWAYERS, swayOffset, type SwayState } from "../lowpoly/sway";
import { BREATH, GAIN, LAG, stylizedSway, WHIP } from "./sway";

const HERO = { x: 100, y: 60 };
const FOOT = [3, -2] as const;

function state(wind: SwayState["wind"], pushes: readonly number[] = []): SwayState {
  const packed = new Float32Array(MAX_PUSHES * 4);
  packed.set(pushes);
  return { wind, pushes: packed };
}

const GUSTY = state([1.2, 0.4, 1, 0]);

describe("the stylized sway", () => {
  it("moves nothing that does not sway", () => {
    expect(stylizedSway(Kind.body, GUSTY, FOOT, HERO, 2, 0)).toEqual([0, 0, 0]);
    expect(stylizedSway(Kind.land, GUSTY, FOOT, HERO, 2, 0)).toEqual([0, 0, 0]);
  });

  it("never moves a root: a body's foot stays where the simulation put it", () => {
    for (const kind of [Kind.foliage, Kind.grass, Kind.sprig]) {
      const [x, y, z] = stylizedSway(kind, GUSTY, FOOT, HERO, 0, 0.7);
      expect(Math.hypot(x, y, z)).toBe(0);
    }
  });

  it("bends further than the low-poly skin's in the same gust", () => {
    const z = 2;
    const mine = Math.abs(stylizedSway(Kind.foliage, GUSTY, FOOT, HERO, z, 0)[0]);
    const theirs = Math.abs(swayOffset(Kind.foliage, GUSTY, FOOT, HERO, z, 0)[0]);
    expect(GAIN).toBeGreaterThan(1);
    expect(mine).toBeGreaterThan(theirs);
  });

  it("reaches the crown a beat after the trunk: the lean is not one shear up the whole body", () => {
    expect(LAG).toBeGreaterThan(0);
    const lean = (z: number): number => {
      const row = SWAYERS[Kind.foliage]!;
      return stylizedSway(Kind.foliage, GUSTY, FOOT, HERO, z, 0)[0] / (z * (row.flex + z * row.crown));
    };
    // A plain shear has one lean at every height; this one's changes as the gust climbs.
    expect(Math.abs(lean(0.5) - lean(3))).toBeGreaterThan(0.01);
  });

  it("whips the top on the turbulence, by the square of the height and not the lean", () => {
    expect(WHIP).toBeGreaterThan(0);
    // A grass blade has no crown term, so its bend is linear in height: whatever is not, is the whip.
    const row = SWAYERS[Kind.grass]!;
    const offsetPerBend = (z: number): number => stylizedSway(Kind.grass, GUSTY, FOOT, HERO, z, 0)[0] / (z * row.flex);
    const near = offsetPerBend(0.001);
    const far = offsetPerBend(1);
    expect(Math.abs(far - near)).toBeGreaterThan(0.001);
  });

  it("breathes a little with no wind at all, and only a little", () => {
    const z = 2;
    const row = SWAYERS[Kind.foliage]!;
    let largest = 0;
    for (let phase = 0; phase < Math.PI * 2; phase += 0.3) {
      largest = Math.max(largest, Math.abs(stylizedSway(Kind.foliage, state([0, phase, 0, 0]), FOOT, HERO, z, 0)[0]));
    }
    expect(largest).toBeGreaterThan(0);
    expect(largest).toBeLessThanOrEqual(BREATH.lean * z * (row.flex + z * row.crown) + 1e-9);
  });

  it("breathes on a whole number of nods a turn of the phase, so it never jumps where the phase wraps", () => {
    expect(Number.isInteger(BREATH.rate)).toBe(true);
    const at = (phase: number): number => stylizedSway(Kind.foliage, state([0, phase, 0, 0]), FOOT, HERO, 2, 0)[0];
    expect(at(0)).toBeCloseTo(at(Math.PI * 2), 9);
  });

  it("leans away from a push, and no further than a plant can lean", () => {
    const push = state(STILL_WIND, [0, 0, 0, 40]);
    const [x, y] = stylizedSway(Kind.grass, push, [0.3, 0], { x: 0, y: 0 }, 0.4, 0);
    expect(x).toBeGreaterThan(0);
    const row = SWAYERS[Kind.grass]!;
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(MAX_LEAN * 0.4 * (row.flex + 0.4 * row.crown) + BREATH.lean + 1e-9);
  });
});
