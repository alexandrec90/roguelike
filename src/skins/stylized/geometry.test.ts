/**
 * The low-poly geometry under the stylized look: the same bodies in the same
 * places, in this skin's colours, with the ground blended and the shadows soft.
 */

import { describe, expect, it } from "vitest";

import { FLAT_LOOK } from "../lowpoly/look";
import { MeshBuilder, VERTEX_BYTES } from "../lowpoly/mesh";
import { shadowUnder } from "../lowpoly/scenery-mesh";
import { groundColour, groundMesh } from "../lowpoly/terrain-mesh";
import { buildChunk } from "../lowpoly/world-chunks";
import { STYLIZED_LOOK, STYLIZED_PALETTE } from "./palette";

/** Each vertex's colour and opacity, bytes. */
function paints(bytes: Uint8Array): { colour: [number, number, number]; alpha: number }[] {
  const out: { colour: [number, number, number]; alpha: number }[] = [];
  for (let at = 0; at < bytes.byteLength; at += VERTEX_BYTES) {
    out.push({ colour: [bytes[at + 24]!, bytes[at + 25]!, bytes[at + 26]!], alpha: bytes[at + 27]! });
  }
  return out;
}

describe("the stylized look's geometry", () => {
  it("is the flat look's geometry: the same positions, vertex for vertex", () => {
    const flat = buildChunk(2, 6, FLAT_LOOK, "impostor");
    const styled = buildChunk(2, 6, STYLIZED_LOOK, "impostor");
    const positions = (bytes: Uint8Array): number[] => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const out: number[] = [];
      for (let at = 0; at < bytes.byteLength; at += VERTEX_BYTES) {
        out.push(view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true));
      }
      return out;
    };
    expect(positions(styled.ground)).toEqual(positions(flat.ground));
    expect(positions(styled.land)).toEqual(positions(flat.land));
  });

  it("paints the ground from its own palette", () => {
    const point = { x: 40.5, y: 40.5 };
    expect(groundColour(point, [], STYLIZED_PALETTE)).not.toEqual(groundColour(point, [], FLAT_LOOK.palette));
  });

  it("colours the ground by corner, so materials meet across a face", () => {
    const blended = new MeshBuilder();
    groundMesh(blended, { x: 0, y: 0 }, 32, [], STYLIZED_LOOK);
    const flat = new MeshBuilder();
    groundMesh(flat, { x: 0, y: 0 }, 32, [], FLAT_LOOK);
    const faceVaries = (bytes: Uint8Array): boolean => {
      const all = paints(bytes);
      for (let i = 0; i < all.length; i += 3) {
        const [a, b, c] = [all[i]!, all[i + 1]!, all[i + 2]!];
        if (a.colour.join() !== b.colour.join() || a.colour.join() !== c.colour.join()) {
          return true;
        }
      }
      return false;
    };
    expect(faceVaries(blended.bytesView())).toBe(true);
    expect(faceVaries(flat.bytesView())).toBe(false);
  });

  it("lays a soft shadow: darkest at the foot, nothing at its rim", () => {
    const soft = new MeshBuilder();
    shadowUnder(soft, [0, 0, 0], 0.5, undefined, STYLIZED_LOOK);
    const all = paints(soft.bytesView());
    expect(Math.max(...all.map((p) => p.alpha))).toBeGreaterThan(0);
    expect(all.filter((p) => p.alpha === 0).length).toBe((all.length / 3) * 2);
    const hard = new MeshBuilder();
    shadowUnder(hard, [0, 0, 0], 0.5);
    expect(new Set(paints(hard.bytesView()).map((p) => p.alpha)).size).toBe(1);
  });
});
