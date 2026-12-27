/**
 * The swing, the fireball and the bursts, as the reference board's effects:
 * bright cores burning past white, hot edges, colour falling off to sheer, and
 * the bloom (`post.ts`) spilling round all of it.
 *
 * | Effect | Built from |
 * | --- | --- |
 * | slash | the blade's sweep (`bladeSweep`) as a crescent in bands across the blade: a white-hot edge at the point, cyan through the middle, blue fading to nothing at the root, every band fading with age - fire's yellow, orange and red when the blade burns |
 * | fireball | a white core in a yellow and orange flame, flame tongues streaming back along its flight and flickering, sparks shed behind |
 * | blast | a white flash, a dome of flame swelling and reddening, shards flung out and up, and swirling arcs of fire racing over the ground |
 * | nova | a crisp white ring racing out with a cyan wash behind it, and a crown of glowing ice shards bursting up along it and sinking back |
 *
 * Every shape is a function of the simulation's numbers - a sample's age, a
 * fireball's flight and age, a burst's age and reach - and a seed; nothing here
 * decides anything. All of it is `Kind.glow`, which this skin's shader burns
 * past white (`GLOW_GAIN`).
 */

import type { Burst } from "../../game/encounter-sim";
import { BURST_MS } from "../../game/encounter-sim";
import { FIREBALL_HEIGHT, fireballPoint, type Fireball } from "../../game/fire/fireball";
import type { BladeSample } from "../../game/hero/swing-trail";
import { wrapDelta, type PlanetPoint } from "../../game/planet";
import { TILE_WIDTH, WALL_RISE } from "../../game/projection";
import type { Vec3 as RigVec3 } from "../../game/rig";
import type { HeroMeshOptions } from "../lowpoly/hero-mesh";
import { Kind, MeshBuilder, mixRgb, type Rgb, type Vec3 } from "../lowpoly/mesh";
import { hash01, seedOf } from "../lowpoly/palette";
import { blob, disc } from "../lowpoly/primitives";
import { SWORD_SHAPE } from "./knight";
import { SPELL } from "./palette";
import { add, ellipsoid, scale, spike, sub, unit } from "./shapes";

const UP_FRAME: readonly [Vec3, Vec3, Vec3] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/**
 * How far past the sweep's tip the slash reaches: the sweep runs from 0.4 of
 * the sword bone to its end, the knight's blade to `SWORD_SHAPE.point`.
 */
export const SLASH_REACH = (SWORD_SHAPE.point - 0.4) / (1 - 0.4);

/** The slash's bands, root to point: where each edge sits across the sweep, and its colour and opacity there. */
export interface SlashBand {
  readonly at: number;
  readonly colour: Rgb;
  readonly alpha: number;
}

export function slashBands(enchanted: boolean): readonly SlashBand[] {
  return enchanted
    ? [
        { at: 0, colour: SPELL.fireRed, alpha: 0 },
        { at: 0.45, colour: SPELL.fireRed, alpha: 0.45 },
        { at: 0.75, colour: SPELL.fireOrange, alpha: 0.8 },
        { at: 0.92, colour: SPELL.fireYellow, alpha: 0.95 },
        { at: 1, colour: SPELL.fireWhite, alpha: 1 },
      ]
    : [
        { at: 0, colour: SPELL.slashBlue, alpha: 0 },
        { at: 0.45, colour: SPELL.slashBlue, alpha: 0.35 },
        { at: 0.78, colour: SPELL.slashCyan, alpha: 0.75 },
        { at: 0.93, colour: SPELL.slashCyan, alpha: 0.95 },
        { at: 1, colour: SPELL.slashWhite, alpha: 1 },
      ];
}

/**
 * The bands with `steps` between each pair, colour and opacity eased across:
 * one face carries one colour, so a gradient is many narrow faces.
 */
export function refineBands(bands: readonly SlashBand[], steps: number): SlashBand[] {
  const out: SlashBand[] = [];
  for (let k = 0; k + 1 < bands.length; k += 1) {
    const a = bands[k]!;
    const b = bands[k + 1]!;
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      out.push({ at: a.at + (b.at - a.at) * t, colour: mixRgb(a.colour, b.colour, t), alpha: a.alpha + (b.alpha - a.alpha) * t });
    }
  }
  out.push(bands[bands.length - 1]!);
  return out;
}

/** A rig point (pixels, y toward the viewer) as local tiles, raised by `lift`. */
function toLocal(point: RigVec3, lift: number): Vec3 {
  return [point.x / TILE_WIDTH, -point.y / TILE_WIDTH, point.z / TILE_WIDTH + lift];
}

/** The slash: a crescent through the blade's last spans, in bands from root to a white-hot point. */
export function slashMesh(b: MeshBuilder, sweep: readonly BladeSample[], options: Omit<HeroMeshOptions, "yaw"> & { readonly elapsedMs: number }): void {
  const lift = (options.ground ?? 0) - options.sunk;
  const bands = refineBands(slashBands(options.enchanted), 3);
  // Each sample's line across the blade, out to the knight's point; a burning blade's tip flickers ragged.
  const lines = sweep.map((sample, index) => {
    const root = toLocal(sample.a, lift);
    const ragged = options.enchanted ? 1 + 0.12 * (hash01(seedOf(index, Math.floor(options.elapsedMs / 50))) - 0.5) : 1;
    const point = add(root, scale(sub(toLocal(sample.b, lift), root), SLASH_REACH * ragged));
    return { root, point, fade: 1 - sample.age };
  });
  for (let i = 0; i + 1 < lines.length; i += 1) {
    const newer = lines[i]!;
    const older = lines[i + 1]!;
    for (let k = 0; k + 1 < bands.length; k += 1) {
      const inner = bands[k]!;
      const outer = bands[k + 1]!;
      const at = (line: { root: Vec3; point: Vec3 }, t: number): Vec3 => add(line.root, scale(sub(line.point, line.root), t));
      const fade = Math.pow(Math.max(newer.fade, 0), 1.4);
      const alpha = ((inner.alpha + outer.alpha) / 2) * fade;
      if (alpha <= 0.01) {
        continue;
      }
      b.quad(at(newer, inner.at), at(newer, outer.at), at(older, outer.at), at(older, inner.at), {
        colour: mixRgb(inner.colour, outer.colour, 0.5),
        kind: Kind.glow,
        alpha,
        anchor: [0, 0],
      });
    }
  }
  if (options.enchanted) {
    embers(b, lines);
  }
}

/**
 * Flakes of flame flung off a burning slash: from a seeded few of its spans,
 * thrown outward from the point and rising, smaller and dimmer as the span ages.
 */
function embers(b: MeshBuilder, lines: readonly { root: Vec3; point: Vec3; fade: number }[]): void {
  lines.forEach((line, index) => {
    if (hash01(seedOf(index, 0xe3)) > 0.4 || line.fade <= 0.05) {
      return;
    }
    const out = unit(sub(line.point, line.root));
    const flung = (1 - line.fade) * 0.45;
    const at = add(add(line.point, scale(out, flung * (0.6 + hash01(seedOf(index, 0xe4))))), [0, 0, flung * 0.5]);
    const size = 0.07 * line.fade;
    const tip = add(at, add(scale(out, size * 1.5), [0, 0, size * 1.2]));
    const colour = hash01(seedOf(index, 0xe5)) > 0.5 ? SPELL.fireYellow : SPELL.fireOrange;
    spike(b, { base: at, tip, radius: size * 0.6, sides: 3, phase: index }, { colour, kind: Kind.glow, alpha: line.fade, anchor: [0, 0] });
  });
}

function offsetOf(point: PlanetPoint, hero: PlanetPoint): readonly [number, number] {
  return [wrapDelta(point.x, hero.x), wrapDelta(point.y, hero.y)];
}

/** A fireball: a white core in its flame, tongues streaming back along its flight, sparks shed behind. */
export function fireballFx(sheer: MeshBuilder, ball: Fireball, hero: PlanetPoint, elapsedMs: number): void {
  if (!ball.flying) {
    return;
  }
  const [x, y] = offsetOf(fireballPoint(ball), hero);
  const z = FIREBALL_HEIGHT / WALL_RISE;
  const centre: Vec3 = [x, y, z];
  const anchor = [x, y] as const;
  const back: Vec3 = unit([-ball.heading.x, -ball.heading.y, 0.15], [0, -1, 0]);
  const flicker = (salt: number): number => hash01(seedOf(ball.seed, salt, Math.floor(ball.ageMs / 45)));
  const glow = (colour: Rgb, alpha: number) => ({ colour, kind: Kind.glow, alpha, anchor });
  ellipsoid(sheer, centre, UP_FRAME, [0.09, 0.09, 0.09], glow(SPELL.fireWhite, 1));
  ellipsoid(sheer, centre, UP_FRAME, [0.15, 0.15, 0.14], glow(SPELL.fireYellow, 0.6));
  blob(sheer, centre, [0.26, 0.26, 0.23], glow(SPELL.fireOrange, 0.55), Math.floor(ball.ageMs / 40), { jitter: 0.35 });
  blob(sheer, centre, [0.33, 0.33, 0.3], glow(SPELL.fireRed, 0.25), Math.floor(ball.ageMs / 55) + 9, { jitter: 0.45 });
  for (let i = 0; i < 7; i += 1) {
    const around = (i / 7) * Math.PI * 2 + elapsedMs / 160;
    const side: Vec3 = [Math.cos(around) * back[1], -Math.cos(around) * back[0], Math.sin(around)];
    const base = add(centre, scale(side, 0.14));
    const reach = 0.5 + 0.45 * flicker(i);
    const tip = add(add(base, scale(back, reach)), scale(side, 0.16 * Math.sin(elapsedMs / 70 + i)));
    const colour = i % 3 === 0 ? SPELL.fireYellow : i % 3 === 1 ? SPELL.fireOrange : SPELL.fireRed;
    spike(sheer, { base, tip, radius: 0.13 + 0.05 * flicker(i + 11), sides: 4, phase: i }, glow(colour, 0.65));
  }
  for (let i = 0; i < 5; i += 1) {
    const behind = 0.3 + 0.9 * flicker(20 + i);
    const at = add(add(centre, scale(back, behind)), [(flicker(30 + i) - 0.5) * 0.3, (flicker(40 + i) - 0.5) * 0.3, (flicker(50 + i) - 0.3) * 0.25]);
    const r = 0.03 * (1.2 - behind * 0.6);
    ellipsoid(sheer, at, UP_FRAME, [r, r, r], glow(SPELL.fireYellow, 0.9));
  }
}

/** Corners round a burst's ring: enough to read as round at full size. */
const RING_SIDES = 36;

/** A blast or a nova. */
export function burstFx(sheer: MeshBuilder, burst: Burst, hero: PlanetPoint, elapsedMs: number): void {
  const [x, y] = offsetOf(burst.at, hero);
  const t = Math.min(burst.ageMs / BURST_MS[burst.kind], 1);
  if (burst.kind === "blast") {
    blast(sheer, [x, y], burst.radius, t, elapsedMs);
    return;
  }
  nova(sheer, [x, y], burst.radius, t);
}

function blast(sheer: MeshBuilder, [x, y]: readonly [number, number], radius: number, t: number, elapsedMs: number): void {
  const anchor = [x, y] as const;
  const fade = 1 - t;
  const glow = (colour: Rgb, alpha: number) => ({ colour, kind: Kind.glow, alpha, anchor });
  if (t < 0.18) {
    const r = radius * (0.2 + 1.1 * t);
    ellipsoid(sheer, [x, y, r * 0.5], UP_FRAME, [r, r, r * 0.8], glow(SPELL.fireWhite, 0.7 * (1 - t / 0.18)));
  }
  const r = radius * (0.35 + 0.65 * Math.sqrt(t));
  const flame = t < 0.25 ? mixRgb(SPELL.fireYellow, SPELL.fireOrange, t / 0.25) : mixRgb(SPELL.fireOrange, SPELL.fireRed, Math.min((t - 0.25) / 0.5, 1));
  blob(sheer, [x, y, r * 0.3], [r * 0.4, r * 0.4, r * 0.35], glow(SPELL.fireYellow, 0.7 * fade * fade), 5 + Math.floor(elapsedMs / 50), { jitter: 0.4 });
  blob(sheer, [x, y, r * 0.45], [r * 0.85, r * 0.85, r * 0.75], glow(flame, 0.5 * fade), 3 + Math.floor(elapsedMs / 60), { jitter: 0.3 });
  // Shards flung out and up, lengthening as they go.
  for (let i = 0; i < 9; i += 1) {
    const around = (i / 9) * Math.PI * 2 + 0.4;
    const out: Vec3 = [Math.cos(around), Math.sin(around), 0.7 + 0.4 * ((i * 7) % 3) / 2];
    const base: Vec3 = [x + out[0] * r * 0.3, y + out[1] * r * 0.3, r * 0.3];
    const tip = add(base, scale(unit(out), radius * 0.9 * Math.sqrt(t)));
    spike(sheer, { base, tip, radius: 0.08 * fade + 0.02, sides: 4, phase: i }, glow(i % 2 === 0 ? SPELL.fireYellow : SPELL.fireOrange, 0.75 * fade));
  }
  // Swirling arcs over the ground, spinning out.
  for (let arc = 0; arc < 3; arc += 1) {
    const reach = radius * (0.5 + 0.7 * Math.sqrt(t)) * (1 - arc * 0.15);
    const start = (arc / 3) * Math.PI * 2 + t * 5;
    groundArc(
      sheer,
      { centre: [x, y, 0.04 + arc * 0.01], radius: reach, width: 0.16 * (1 - arc * 0.2), start, span: Math.PI * 0.75 },
      glow(arc === 0 ? SPELL.fireYellow : SPELL.fireOrange, 0.85 * fade),
    );
  }
}

function nova(sheer: MeshBuilder, [x, y]: readonly [number, number], radius: number, t: number): void {
  const anchor = [x, y] as const;
  const fade = 1 - t;
  // A ring from the first frame, not a point: the cast reads at once.
  const front = radius * (0.08 + 0.92 * Math.sqrt(t));
  const glow = (colour: Rgb, alpha: number) => ({ colour, kind: Kind.glow, alpha, anchor });
  const ring = { start: 0, span: Math.PI * 2 };
  groundArc(sheer, { ...ring, centre: [x, y, 0.06], radius: front, width: 0.07 }, glow(SPELL.frostWhite, 0.95 * fade));
  groundArc(sheer, { ...ring, centre: [x, y, 0.05], radius: front - 0.07, width: 0.45 }, glow(SPELL.frostCyan, 0.4 * fade));
  disc(sheer, [x, y, 0.04], front, RING_SIDES, glow(SPELL.frostBlue, 0.14 * fade));
  // A crown of ice shards bursting up along the front and sinking back.
  const rise = Math.sin(Math.PI * Math.min(t * 1.4, 1));
  const shards = 16;
  for (let i = 0; i < shards; i += 1) {
    const around = (i / shards) * Math.PI * 2 + hash01(i * 31) * 0.3;
    const at: Vec3 = [x + Math.cos(around) * front * 0.92, y + Math.sin(around) * front * 0.92, 0];
    const tall = (0.25 + 0.3 * hash01(i * 17 + 5)) * rise;
    if (tall < 0.02) {
      continue;
    }
    const lean: Vec3 = [Math.cos(around) * 0.35, Math.sin(around) * 0.35, 1];
    spike(sheer, { base: at, tip: add(at, scale(unit(lean), tall)), radius: 0.07, sides: 4, phase: i * 0.7 }, glow(i % 3 === 0 ? SPELL.frostWhite : SPELL.frostCyan, 0.85));
  }
}

/** A band of arc lying on the ground: `width` wide inside `radius` round `centre`, from angle `start` round `span`. */
interface GroundArc {
  readonly centre: Vec3;
  readonly radius: number;
  readonly width: number;
  readonly start: number;
  readonly span: number;
}

/** A flat arc on the ground, tapering at its ends unless it closes into a ring. */
function groundArc(sheer: MeshBuilder, arc: GroundArc, style: { colour: Rgb; kind: Kind; alpha: number; anchor: readonly [number, number] }): void {
  const { centre, radius, width, start, span } = arc;
  if (radius <= 0) {
    return;
  }
  const steps = Math.max(4, Math.round((RING_SIDES * span) / (Math.PI * 2)));
  const full = span >= Math.PI * 2 - 1e-6;
  for (let i = 0; i < steps; i += 1) {
    const a0 = start + (i / steps) * span;
    const a1 = start + ((i + 1) / steps) * span;
    // An arc tapers to nothing at both ends; a full ring does not.
    const taper = (k: number): number => (full ? 1 : Math.sin(Math.PI * (k / steps)));
    const at = (angle: number, r: number): Vec3 => [centre[0] + Math.cos(angle) * r, centre[1] + Math.sin(angle) * r, centre[2]];
    const w0 = width * taper(i);
    const w1 = width * taper(i + 1);
    sheer.quad(at(a0, Math.max(radius - w0, 0)), at(a0, radius), at(a1, radius), at(a1, Math.max(radius - w1, 0)), style);
  }
}
