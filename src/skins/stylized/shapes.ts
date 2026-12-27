/**
 * The stylized skin's solids. The low-poly skin's primitives are faceted on
 * purpose; a hand-painted knight is smooth plate with crisp spikes and a keen
 * edge, so these add what that needs:
 *
 * | Shape | Shading | For |
 * | --- | --- | --- |
 * | `tube` | smooth: a normal per corner, so light rolls round it | limbs, a belt, a skirt, a glowing seam |
 * | `ellipsoid` | smooth, on any three axes | helm, pauldrons, breastplate, knee cops |
 * | `spike` | faceted: a few flat sides to a point | the knight's spikes, a flame's tongue, an ice shard |
 * | `blade` | faceted: a diamond section to a point | the sword, so its edges catch the light |
 *
 * Every coordinate is local tiles, x right, y ahead, z up, as `mesh.ts` has them.
 */

import { MeshBuilder, type FaceStyle, type Vec3 } from "../lowpoly/mesh";
import { smoothBlob } from "../lowpoly/primitives";

type Style = Omit<FaceStyle, "inside">;

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(v: Vec3, k: number): Vec3 {
  return [v[0] * k, v[1] * k, v[2] * k];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function unit(v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length < 1e-9 ? fallback : [v[0] / length, v[1] / length, v[2] / length];
}

/** Two unit vectors square to `axis` and to each other. */
export function basis(axis: Vec3): [Vec3, Vec3] {
  const ref: Vec3 = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross(axis, ref));
  return [u, cross(axis, u)];
}

/** A tube from `from` to `to`, radius `r0` at the start and `r1` at the end, `sides` round. */
export interface TubeShape {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly r0: number;
  readonly r1: number;
  readonly sides: number;
  /** False leaves both ends open. */
  readonly capped?: boolean;
}

/** A smooth tapered tube, capped both ends unless told not to. */
export function tube(b: MeshBuilder, shape: TubeShape, style: Style): void {
  const { from, to, r0, r1, sides, capped = true } = shape;
  const length = Math.hypot(...sub(to, from));
  if (length < 1e-6) {
    return;
  }
  const axis = scale(sub(to, from), 1 / length);
  const [u, v] = basis(axis);
  const around = (i: number): Vec3 => {
    const angle = (i / sides) * Math.PI * 2;
    return add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
  };
  for (let i = 0; i < sides; i += 1) {
    const n0 = around(i);
    const n1 = around(i + 1);
    const a = add(from, scale(n0, r0));
    const c = add(to, scale(n1, r1));
    b.smoothTri(a, add(from, scale(n1, r0)), c, [n0, n1, n1], style);
    b.smoothTri(a, c, add(to, scale(n0, r1)), [n0, n1, n0], style);
    if (capped) {
      const back = scale(axis, -1);
      b.smoothTri(from, add(from, scale(n1, r0)), a, [back, back, back], style);
      b.smoothTri(to, add(to, scale(n0, r1)), c, [axis, axis, axis], style);
    }
  }
}

/** A smooth ellipsoid about `centre`, `radii` along `axes` (three unit vectors). */
export function ellipsoid(b: MeshBuilder, centre: Vec3, axes: readonly [Vec3, Vec3, Vec3], radii: Vec3, style: Style): void {
  smoothBlob(b, (d) => add(centre, add(add(scale(axes[0], d[0] * radii[0]), scale(axes[1], d[1] * radii[1])), scale(axes[2], d[2] * radii[2]))), style);
}

/** A spike: a `sides`-sided base of `radius` round `base`, a point at `tip`; `phase` turns its corners. */
export interface SpikeShape {
  readonly base: Vec3;
  readonly tip: Vec3;
  readonly radius: number;
  readonly sides: number;
  readonly phase?: number;
}

/** A faceted spike. */
export function spike(b: MeshBuilder, shape: SpikeShape, style: Style): void {
  const { base, tip, radius, sides, phase = 0 } = shape;
  const axis = unit(sub(tip, base));
  const [u, v] = basis(axis);
  const rim = Array.from({ length: sides }, (_, i): Vec3 => {
    const angle = phase + (i / sides) * Math.PI * 2;
    return add(base, add(scale(u, Math.cos(angle) * radius), scale(v, Math.sin(angle) * radius)));
  });
  const inside = add(base, scale(sub(tip, base), 0.25));
  for (let i = 0; i < sides; i += 1) {
    b.tri(rim[i]!, rim[(i + 1) % sides]!, tip, { ...style, inside });
  }
}

/** A blade's cross-section and length: half-width and half-thickness at its root, and where it narrows to its point. */
export interface BladeShape {
  readonly root: Vec3;
  readonly tip: Vec3;
  /** The way its edges point, square to its length. */
  readonly edge: Vec3;
  readonly width: number;
  readonly thickness: number;
  /** Share of the length at which it starts to narrow to the point. */
  readonly shoulder: number;
}

/** A faceted blade: a diamond section, tapering a little, then to a point. */
export function blade(b: MeshBuilder, shape: BladeShape, style: Style): void {
  const { root, tip, edge, width, thickness, shoulder } = shape;
  const along = sub(tip, root);
  const flat = unit(cross(unit(along), edge));
  const section = (t: number, w: number): Vec3[] => {
    const at = add(root, scale(along, t));
    return [add(at, scale(edge, w)), add(at, scale(flat, thickness * (w / width))), add(at, scale(edge, -w)), add(at, scale(flat, -thickness * (w / width)))];
  };
  const base = section(0, width);
  const mid = section(shoulder, width * 0.82);
  const inside = add(root, scale(along, 0.5));
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    b.quad(base[i]!, base[j]!, mid[j]!, mid[i]!, { ...style, inside });
    b.tri(mid[i]!, mid[j]!, tip, { ...style, inside });
  }
  b.tri(base[0]!, base[2]!, base[1]!, { ...style, inside });
  b.tri(base[0]!, base[3]!, base[2]!, { ...style, inside });
}

/**
 * A flat ribbon of quads through `points`, `width` across in the direction
 * `across`: a glowing seam or crack laid on a surface.
 */
export function ribbon(b: MeshBuilder, points: readonly Vec3[], across: Vec3, width: number, style: Style): void {
  const half = scale(unit(across), width / 2);
  for (let i = 0; i + 1 < points.length; i += 1) {
    const p = points[i]!;
    const q = points[i + 1]!;
    b.quad(sub(p, half), add(p, half), add(q, half), sub(q, half), style);
  }
}
