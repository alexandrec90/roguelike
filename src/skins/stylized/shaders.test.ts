import { describe, expect, it } from "vitest";

import { ALL_FEATURES } from "../lowpoly/backend";
import { LOWPOLY } from "../lowpoly/colours";
import { IMPOSTOR_FRAGMENT, impostorVertex } from "../lowpoly/impostor-glsl";
import { Kind } from "../lowpoly/mesh";
import { worldVertex } from "../lowpoly/shaders";
import { SWAY_STILL_GLSL } from "../lowpoly/sway";
import { STYLIZED_IMPOSTOR_FRAGMENT, stylizedImpostorFragment } from "./impostor-glsl";
import { STYLIZED_LOOK, STYLIZED_PALETTE } from "./palette";
import { bloomLevels, compositeFragment } from "./post";
import { STYLIZED_RAIN_FRAGMENT, STYLIZED_SKY_FRAGMENT } from "./sky-glsl";
import { STYLIZED_SWAY_GLSL, stylizedSwayGlsl } from "./sway";
import { GLOW_GAIN, TOON_GLSL } from "./toon-glsl";
import { CAUSTIC_CELLS } from "./water-glsl";
import { GROUND_PATCH_CELLS, GROUND_STROKE_CELLS, stylizedWorldFragment } from "./world-glsl";

describe("the stylized look", () => {
  it("colours every material the low-poly geometry names, and no other", () => {
    expect(Object.keys(STYLIZED_PALETTE).sort()).toEqual(Object.keys(LOWPOLY).sort());
  });

  it("is its own palette over the flat look's level ground, with blended ground and soft shadows", () => {
    expect(STYLIZED_LOOK.palette).toBe(STYLIZED_PALETTE);
    expect(STYLIZED_LOOK.hills).toBe(0);
    expect(STYLIZED_LOOK.blendGround).toBe(true);
    expect(STYLIZED_LOOK.softShadows).toBe(true);
  });

  it("leans rock toward blue, as the reference's slate does", () => {
    const [r, , b] = STYLIZED_PALETTE.rock;
    expect(b).toBeGreaterThan(r);
  });
});

describe("the world fragment shader", () => {
  it("can discard only in the clipping build, so what stands keeps the early depth test", () => {
    expect(stylizedWorldFragment(true)).toContain("discard");
    expect(stylizedWorldFragment(false)).not.toContain("discard");
  });

  it("paints every kind that needs its own paint", () => {
    const source = stylizedWorldFragment(false);
    for (const kind of [Kind.shadow, Kind.glow, Kind.ground, Kind.liquid, Kind.land, Kind.metal]) {
      expect(source).toContain(`v_kind == ${kind}`);
    }
    expect(source).toContain("GLOW_GAIN");
    expect(GLOW_GAIN).toBeGreaterThan(1);
  });

  it("leaves the foam rings out of the water without ripples", () => {
    expect(stylizedWorldFragment(true)).toContain("rainRings(planet) + stepRings(planet)");
    const calm = stylizedWorldFragment(true, { ...ALL_FEATURES, ripples: false });
    expect(calm).not.toContain("vec3 rainRings(");
    expect(calm).toContain("vec3 rings = vec3(0.0);");
  });

  it("reads the rim's sky from a uniform the flavour sets", () => {
    expect(stylizedWorldFragment(false)).toContain("uniform vec3 u_skyLow;");
  });

  it("paints with noise that closes on itself round the planet: whole cells a lap", () => {
    for (const cells of [GROUND_PATCH_CELLS, GROUND_STROKE_CELLS, CAUSTIC_CELLS]) {
      expect(Number.isInteger(cells)).toBe(true);
    }
    expect(TOON_GLSL).toContain("mod(i, period)");
  });
});

describe("the sway the shaders are built with", () => {
  it("is this skin's, or the low-poly skin's still twin when switched off", () => {
    expect(stylizedSwayGlsl(true)).toBe(STYLIZED_SWAY_GLSL);
    expect(stylizedSwayGlsl(false)).toBe(SWAY_STILL_GLSL);
  });

  it("goes into both vertex stages, so a crown sways with its trunk", () => {
    expect(worldVertex(ALL_FEATURES, STYLIZED_SWAY_GLSL)).toContain("float whip");
    expect(impostorVertex(ALL_FEATURES, STYLIZED_SWAY_GLSL)).toContain("float whip");
    expect(worldVertex({ ...ALL_FEATURES, sway: false }, stylizedSwayGlsl(false))).not.toContain("pushLean(");
  });
});

describe("the impostor fragment shader", () => {
  it("keeps the low-poly ball and replaces only its light", () => {
    expect(STYLIZED_IMPOSTOR_FRAGMENT).toContain("vec4 ball(vec2 q");
    expect(STYLIZED_IMPOSTOR_FRAGMENT).toContain("toonLight(base, n");
    expect(STYLIZED_IMPOSTOR_FRAGMENT).toContain("airOf()");
    expect(STYLIZED_IMPOSTOR_FRAGMENT).not.toContain("0.58 * max(light, 0.0)");
    expect(IMPOSTOR_FRAGMENT).toContain("0.58 * max(light, 0.0)");
  });

  it("refuses a source that no longer has the light it replaces, rather than drawing the old one", () => {
    expect(() => stylizedImpostorFragment("void main() {}")).toThrow(/no longer has the light/);
  });
});

describe("the sky and the rain", () => {
  it("are full-screen passes with the uniforms the backend sets", () => {
    for (const name of ["u_top", "u_bottom", "u_haze", "u_height", "u_horizon"]) {
      expect(STYLIZED_SKY_FRAGMENT).toContain(name);
    }
    expect(STYLIZED_RAIN_FRAGMENT).toContain("uniform vec4 u_rain;");
  });
});

describe("the post chain", () => {
  it("leaves out of the composite whatever is switched off", () => {
    const neither = compositeFragment(false, false);
    expect(neither).not.toContain("texture(u_bloom");
    expect(neither).not.toContain("c = shoulder(c);");
    expect(compositeFragment(true, false)).toContain("texture(u_bloom");
    expect(compositeFragment(false, true)).toContain("c = shoulder(c);");
  });

  it("halves the bloom's pyramid from half size, and never below two pixels", () => {
    const levels = bloomLevels(1280, 720);
    expect(levels[0]).toEqual({ width: 640, height: 360 });
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i]!.width).toBe(Math.floor(levels[i - 1]!.width / 2));
    }
    expect(levels.every((level) => level.width >= 2 && level.height >= 2)).toBe(true);
    expect(bloomLevels(5, 5)).toEqual([{ width: 2, height: 2 }]);
    expect(bloomLevels(2, 2)).toEqual([]);
  });
});
