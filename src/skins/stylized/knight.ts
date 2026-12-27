/**
 * The stylized hero: a dark knight in spiked gunmetal plate, his visor, the
 * rune on his chest and the crack down his blade burning cyan - the reference
 * board's knight, built on the shared rig.
 *
 * He is `HERO_EQUIPPED`, posed by the same layered clips and turned by the same
 * yaw as in every skin, so he walks, swings and casts with nothing written for
 * it here. Only what hangs on the bones is this skin's: smooth plate
 * (`ellipsoid`, `tube`), faceted spikes and a faceted blade (`spike`, `blade`),
 * and glowing seams. Plate is `Kind.metal`, which this skin's shader gives a
 * hard highlight and a bright edge; the seams are `Kind.glow`.
 *
 * Each piece is placed in rig space - pixels, x right, y toward the viewer
 * (his front, at yaw 0), z up - along its bone, nudged by an offset turned with
 * him, then converted to local tiles once (`toLocal`).
 */

import { HERO_EQUIPPED } from "../../game/models";
import { orientVector, solveModel, vec3, type BoneSegment, type RigPose, type Vec3 as RigVec3 } from "../../game/rig";
import { TILE_WIDTH } from "../../game/projection";
import type { HeroMeshOptions } from "../lowpoly/hero-mesh";
import { Kind, MeshBuilder, mixRgb, type Rgb, type Vec3 } from "../lowpoly/mesh";
import { KNIGHT, SPELL } from "./palette";
import { add, blade, cross, dot, ellipsoid, ribbon, scale, spike, sub, tube, unit } from "./shapes";

type KnightColour = keyof typeof KNIGHT;

/** A smooth piece on a bone: a tube from `from` to `to` along it, or a ball at `from`. Rig pixels. */
interface Plate {
  readonly from: number;
  readonly to?: number;
  /** A tube's radius at each end; a ball's radii across, front-back and up, in his frame. */
  readonly radius: number;
  readonly radiusEnd?: number;
  readonly radii?: RigVec3;
  readonly offset?: RigVec3;
  readonly colour: KnightColour;
  readonly kind: "metal" | "body" | "glow";
}

/** A spike off a bone: its base along the bone, nudged, pointing `toward` in his frame. */
interface Spike {
  readonly at: number;
  readonly offset: RigVec3;
  readonly toward: RigVec3;
  readonly length: number;
  readonly radius: number;
}

const metal = (from: number, radius: number, colour: KnightColour, more: Partial<Plate> = {}): Plate => ({ from, radius, colour, kind: "metal", ...more });

const ARM: readonly Plate[] = [
  metal(0, 0.95, "plateDark", { to: 0.5, radiusEnd: 0.9 }),
  metal(0.5, 1.15, "trim"),
  metal(0.52, 0.95, "plate", { to: 0.9, radiusEnd: 1.18 }),
  metal(1, 1.3, "plateDark"),
];

const LEG: readonly Plate[] = [
  metal(0, 1.3, "plateDark", { to: 0.47, radiusEnd: 1.1 }),
  metal(0.5, 1.35, "trim"),
  metal(0.53, 1.15, "plate", { to: 0.93, radiusEnd: 0.95 }),
  metal(0.97, 1, "plateDark", { radii: vec3(1.15, 1.9, 0.85), offset: vec3(0, 0.8, 0.1) }),
];

/** One shoulder's pauldron: a great dome over a lip of trim. */
const PAULDRON: readonly Plate[] = [
  metal(1, 1, "trim", { radii: vec3(2.35, 2.4, 0.75), offset: vec3(0, 0, -0.15) }),
  metal(1, 1, "plate", { radii: vec3(2.15, 2.25, 1.85), offset: vec3(0, 0, 0.7) }),
];

/** Every bone's plate. The sword is built apart (`sword`): a blade is not round. */
export const KNIGHT_PLATE: Readonly<Record<string, readonly Plate[]>> = {
  torso: [
    metal(0, 1.75, "plateDark", { to: 0.42, radiusEnd: 1.85 }),
    { from: 0.05, to: -0.45, radius: 2.05, radiusEnd: 2.6, colour: "cloth", kind: "body" },
    { from: 0.02, to: 0.15, radius: 2.02, colour: "leather", kind: "body" },
    metal(0.08, 1, "trim", { radii: vec3(0.6, 0.35, 0.5), offset: vec3(0, 1.95, 0) }),
    metal(0.7, 1, "plate", { radii: vec3(2.55, 2.05, 2.2), offset: vec3(0, 0.25, 0) }),
  ],
  head: [
    metal(0, 0.9, "plateDark", { to: 0.5 }),
    metal(1, 1, "plate", { radii: vec3(2.35, 2.5, 2.75), offset: vec3(0, 0.2, 0.35) }),
  ],
  "shoulder-l": PAULDRON,
  "shoulder-r": PAULDRON,
  "arm-l": ARM,
  "arm-r": ARM,
  "leg-l": LEG,
  "leg-r": LEG,
};

/** The spikes: a crown on the helm, three on each pauldron, one off each knee. */
export const KNIGHT_SPIKES: Readonly<Record<string, readonly Spike[]>> = {
  head: [-1, -0.5, 0, 0.5, 1].map((x) => ({
    at: 1,
    offset: vec3(x * 1.3, -0.3, 2.3 - Math.abs(x) * 0.35),
    toward: vec3(x * 0.55, -0.15, 1),
    length: 3 - Math.abs(x) * 1.1,
    radius: 0.42,
  })),
  "shoulder-l": [-0.9, 0, 0.9].map((y) => ({ at: 1, offset: vec3(-0.6, y, 2.1), toward: vec3(-0.75, y * 0.3, 1), length: 2.3 - Math.abs(y) * 0.6, radius: 0.48 })),
  "shoulder-r": [-0.9, 0, 0.9].map((y) => ({ at: 1, offset: vec3(0.6, y, 2.1), toward: vec3(0.75, y * 0.3, 1), length: 2.3 - Math.abs(y) * 0.6, radius: 0.48 })),
  "leg-l": [{ at: 0.5, offset: vec3(0, 1.1, 0), toward: vec3(0, 1, 0.35), length: 1.2, radius: 0.36 }],
  "leg-r": [{ at: 0.5, offset: vec3(0, 1.1, 0), toward: vec3(0, 1, 0.35), length: 1.2, radius: 0.36 }],
};

/** The glowing seams in his frame, from the head's or the torso's end: the visor's T and the chest's chevron. */
const VISOR: readonly RigVec3[][] = [
  [vec3(-1.3, 2.18, 0.5), vec3(0, 2.72, 0.5), vec3(1.3, 2.18, 0.5)],
  [vec3(0, 2.72, 0.4), vec3(0, 2.6, -0.9)],
];
const RUNE: readonly RigVec3[][] = [
  [vec3(-1.35, 1.95, 0.95), vec3(-0.6, 2.25, 0.2), vec3(0, 2.32, -0.55)],
  [vec3(1.35, 1.95, 0.95), vec3(0.6, 2.25, 0.2), vec3(0, 2.32, -0.55)],
];

/** The sword along its bone (8.5 px), as shares of it: pommel, grip, guard, blade root and point. */
export const SWORD_SHAPE = {
  pommel: -0.22,
  gripFrom: -0.18,
  gripTo: 0.08,
  guard: 0.1,
  guardReach: 2.3,
  root: 0.13,
  /** Past the bone's end: a greatsword, longer than the low-poly skin's stick. */
  point: 1.32,
  width: 0.95,
  thickness: 0.3,
} as const;

/** A rig point (pixels, y toward the viewer) as local tiles (y ahead), raised by `lift` tiles. */
function toLocal(point: RigVec3, lift: number): Vec3 {
  return [point.x / TILE_WIDTH, -point.y / TILE_WIDTH, point.z / TILE_WIDTH + lift];
}

/** A rig direction as a local one. */
function direction(v: RigVec3): Vec3 {
  return unit([v.x, -v.y, v.z]);
}

function along(segment: BoneSegment, t: number, nudge: RigVec3): RigVec3 {
  return {
    x: segment.start.x + (segment.end.x - segment.start.x) * t + nudge.x,
    y: segment.start.y + (segment.end.y - segment.start.y) * t + nudge.y,
    z: segment.start.z + (segment.end.z - segment.start.z) * t + nudge.z,
  };
}

function kindOf(kind: Plate["kind"]): Kind {
  return kind === "metal" ? Kind.metal : kind === "glow" ? Kind.glow : Kind.body;
}

/** How bright the cyan burns now: a slow pulse, never out. */
export function glowPulse(elapsedMs: number): number {
  return 0.82 + 0.18 * Math.sin(elapsedMs / 420);
}

/** The posed knight, in local tiles round his foot at the origin. */
export function knightMesh(b: MeshBuilder, pose: RigPose, options: HeroMeshOptions & { readonly elapsedMs: number }): void {
  const yaw = options.yaw;
  const solved = solveModel(HERO_EQUIPPED, pose, { yaw });
  const lift = (options.ground ?? 0) - options.sunk;
  const turn = (v: RigVec3): RigVec3 => orientVector(v, yaw, false);
  const frame: [Vec3, Vec3, Vec3] = [direction(turn(vec3(1, 0, 0))), direction(turn(vec3(0, 1, 0))), [0, 0, 1]];
  const anchor = [0, 0] as const;
  const glow = scaleRgb(KNIGHT.glow, glowPulse(options.elapsedMs));

  for (const [bone, plates] of Object.entries(KNIGHT_PLATE)) {
    const segment = solved[bone];
    if (segment === undefined) {
      continue;
    }
    for (const plate of plates) {
      const style = { colour: KNIGHT[plate.colour], kind: kindOf(plate.kind), anchor };
      const at = toLocal(along(segment, plate.from, turn(plate.offset ?? vec3(0, 0, 0))), lift);
      if (plate.to !== undefined) {
        const end = toLocal(along(segment, plate.to, turn(plate.offset ?? vec3(0, 0, 0))), lift);
        tube(b, { from: at, to: end, r0: plate.radius / TILE_WIDTH, r1: (plate.radiusEnd ?? plate.radius) / TILE_WIDTH, sides: 10 }, style);
      } else {
        const r = plate.radii ?? vec3(plate.radius, plate.radius, plate.radius);
        ellipsoid(b, at, frame, [r.x / TILE_WIDTH, r.y / TILE_WIDTH, r.z / TILE_WIDTH], style);
      }
    }
  }
  for (const [bone, spikes] of Object.entries(KNIGHT_SPIKES)) {
    const segment = solved[bone];
    if (segment === undefined) {
      continue;
    }
    for (const s of spikes) {
      const base = toLocal(along(segment, s.at, turn(s.offset)), lift);
      const tip = add(base, scale(direction(turn(s.toward)), s.length / TILE_WIDTH));
      spike(b, { base, tip, radius: s.radius / TILE_WIDTH, sides: 5 }, { colour: KNIGHT.trim, kind: Kind.metal, anchor });
    }
  }
  seams(b, solved.head, VISOR, turn, lift, glow);
  seams(b, solved.torso, RUNE, turn, lift, glow, 0.7);
  sword(b, solved.sword, frame, { lift, enchanted: options.enchanted, glow, elapsedMs: options.elapsedMs });
}

/** Glowing lines in his frame, from a bone's end (or `t` along it): tubes thin enough to read as light in a slit. */
function seams(
  b: MeshBuilder,
  segment: BoneSegment | undefined,
  lines: readonly RigVec3[][],
  turn: (v: RigVec3) => RigVec3,
  lift: number,
  colour: Rgb,
  t = 1,
): void {
  if (segment === undefined) {
    return;
  }
  const style = { colour, kind: Kind.glow, anchor: [0, 0] as const };
  for (const line of lines) {
    const points = line.map((p) => toLocal(along(segment, t, turn(p)), lift));
    for (let i = 0; i + 1 < points.length; i += 1) {
      tube(b, { from: points[i]!, to: points[i + 1]!, r0: 0.3 / TILE_WIDTH, r1: 0.3 / TILE_WIDTH, sides: 5 }, style);
    }
  }
}

/** The way a blade's edges point: his right, squared off against the blade - or ahead, if the blade points right. */
export function bladeEdge(axis: Vec3, right: Vec3, ahead: Vec3): Vec3 {
  const square = (v: Vec3): Vec3 => sub(v, scale(axis, dot(v, axis)));
  const fromRight = square(right);
  return Math.hypot(...fromRight) > 0.25 ? unit(fromRight) : unit(square(ahead));
}

/** The greatsword: pommel, grip, guard, a faceted blade and the crack burning down it. */
function sword(
  b: MeshBuilder,
  segment: BoneSegment | undefined,
  frame: readonly [Vec3, Vec3, Vec3],
  stance: { readonly lift: number; readonly enchanted: boolean; readonly glow: Rgb; readonly elapsedMs: number },
): void {
  if (segment === undefined) {
    return;
  }
  const { lift, enchanted, glow, elapsedMs } = stance;
  const s = SWORD_SHAPE;
  const at = (t: number): Vec3 => toLocal(along(segment, t, vec3(0, 0, 0)), lift);
  const axis = unit(sub(at(1), at(0)));
  const edge = bladeEdge(axis, frame[0], frame[1]);
  const flat = unit(cross(axis, edge));
  const anchor = [0, 0] as const;
  const px = (v: number): number => v / TILE_WIDTH;
  ellipsoid(b, at(s.pommel), frame, [px(0.75), px(0.75), px(0.75)], { colour: KNIGHT.trim, kind: Kind.metal, anchor });
  tube(b, { from: at(s.gripFrom), to: at(s.gripTo), r0: px(0.5), r1: px(0.5), sides: 6 }, { colour: KNIGHT.grip, anchor });
  const guard = at(s.guard);
  const trim = { colour: KNIGHT.trim, kind: Kind.metal, anchor };
  tube(b, { from: add(guard, scale(edge, -px(s.guardReach))), to: add(guard, scale(edge, px(s.guardReach))), r0: px(0.42), r1: px(0.42), sides: 6 }, trim);
  for (const side of [-1, 1]) {
    const end = add(guard, scale(edge, side * px(s.guardReach)));
    spike(b, { base: end, tip: add(end, add(scale(edge, side * px(0.8)), scale(axis, px(0.7)))), radius: px(0.4), sides: 4 }, trim);
  }
  const root = at(s.root);
  const tip = at(s.point);
  const fire = enchanted ? mixRgb(SPELL.fireOrange, SPELL.fireYellow, 0.5 + 0.5 * Math.sin(elapsedMs / 90)) : undefined;
  blade(
    b,
    { root, tip, edge, width: px(s.width), thickness: px(s.thickness), shoulder: 0.8 },
    fire === undefined ? { colour: KNIGHT.steel, kind: Kind.metal, anchor } : { colour: fire, kind: Kind.glow, anchor },
  );
  // The crack: a zigzag down the middle of each face, a hair proud of it.
  const crack = enchanted ? SPELL.fireWhite : glow;
  const points = (side: number): Vec3[] =>
    Array.from({ length: 7 }, (_, i) => {
      const t = 0.08 + i * 0.12;
      const zig = (i % 2 === 0 ? -1 : 1) * px(s.width) * 0.32 * (1 - t * 0.6);
      return add(add(root, scale(sub(tip, root), t)), add(scale(edge, zig), scale(flat, side * px(s.thickness) * 0.85 * (1 - t * 0.5))));
    });
  for (const side of [-1, 1]) {
    ribbon(b, points(side), edge, px(0.32), { colour: crack, kind: Kind.glow, anchor });
  }
}

function scaleRgb(colour: Rgb, k: number): Rgb {
  return [colour[0] * k, colour[1] * k, colour[2] * k];
}

/** How tall he stands in the base pose, logical pixels, crown of spikes included: what centres him on screen. */
export function knightHeightPx(): number {
  const b = new MeshBuilder();
  knightMesh(b, HERO_EQUIPPED.basePose, { yaw: 0, enchanted: false, sunk: 0, elapsedMs: 0 });
  const bytes = b.bytesView();
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  let top = 0;
  for (let i = 2; i < floats.length; i += 7) {
    top = Math.max(top, floats[i]!);
  }
  return Math.ceil(top * TILE_WIDTH);
}
