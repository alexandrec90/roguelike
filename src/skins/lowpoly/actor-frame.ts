/**
 * Everything that moves, as this frame's four meshes: the hero (built in his
 * own local frame, so he never turns with the world) and the actors round him
 * (slimes, fireballs, bursts, in the planet frame), each split into what is
 * solid and what is sheer. No GL: the frame hands the bytes to the renderer.
 */

import type { Burst, EncounterSim } from "../../game/encounter-sim";
import type { Fireball } from "../../game/fire/fireball";
import { layeredPose } from "../../game/hero/hero-figure";
import { tracksOf } from "../../game/hero/hero-look";
import { bladeSweep, type BladeSample } from "../../game/hero/swing-trail";
import type { RigPose } from "../../game/rig";
import { easeYaw } from "../../game/hero/turn";
import { wadeDepth } from "../../game/lakes";
import type { PlanetPoint } from "../../game/planet";
import type { PlayerState } from "../../game/player";
import { burstMesh, fireballMesh } from "./actor-mesh";
import { heroHeightPx, heroMesh, swingTrailMesh, type HeroMeshOptions } from "./hero-mesh";
import { looseSkeleton } from "./hero-sway";
import { FLAT_LOOK, type Look } from "./look";
import { MeshBuilder } from "./mesh";
import { shadowUnder } from "./scenery-mesh";
import { slimeGaze, slimeMesh } from "./slime-mesh";
import { standingHeight } from "./terrain-mesh";

/** How far into a lake the hero's shins go, tiles, at the edge of the deep water. */
const WADE_SINK = 0.4;

/** The hero's contact shadow, tiles across. */
const HERO_SHADOW = 0.32;

/** How long a slime's eyes take to swing round to a new gaze, ms: a glance, not a cut. */
const GAZE_EASE_MS = 90;

export interface ActorInput {
  readonly player: PlayerState;
  readonly elapsedMs: number;
  /** The yaw his rig is drawn at: facing, eased (`easeYaw`). */
  readonly yaw: number;
  /** His live planet point - what the actors are placed relative to. */
  readonly live: PlanetPoint;
  /** The world's turn this frame - what the actors' meshes are drawn rotated by. */
  readonly turn: number;
  readonly encounter: EncounterSim;
  /** Cast shadows and the swing's trail, each left unbuilt when off (`?off=`); both when absent. */
  readonly shows?: { readonly shadows: boolean; readonly trail: boolean };
}

/**
 * What the hero and his spells are drawn as: a skin built on this geometry
 * (`src/skins/stylized/`) hands its own. Every function reads the shared
 * simulation's numbers - the pose, the sweep, a fireball's flight, a burst's
 * age - and decides nothing.
 */
export interface ActorArt {
  /** The posed hero, local tiles round his foot. */
  hero(b: MeshBuilder, pose: RigPose, options: HeroMeshOptions & { readonly elapsedMs: number }): void;
  /** The swing's trail through the blade's last spans. */
  trail(b: MeshBuilder, sweep: readonly BladeSample[], options: Omit<HeroMeshOptions, "yaw"> & { readonly elapsedMs: number }): void;
  fireball(sheer: MeshBuilder, ball: Fireball, hero: PlanetPoint, elapsedMs: number): void;
  burst(sheer: MeshBuilder, burst: Burst, hero: PlanetPoint, elapsedMs: number): void;
  /** How tall he stands in the base pose, logical pixels. */
  heightPx(): number;
}

/** The low-poly skin's own: a skeleton with a stick, faceted fire and frost. */
export const LOWPOLY_ART: ActorArt = {
  hero: heroMesh,
  trail: swingTrailMesh,
  fireball: fireballMesh,
  burst: burstMesh,
  heightPx: heroHeightPx,
};

export type ActorMeshKey = "heroSolid" | "heroSheer" | "actorSolid" | "actorSheer";

export const ACTOR_MESH_KEYS: readonly ActorMeshKey[] = ["heroSolid", "heroSheer", "actorSolid", "actorSheer"];

export class ActorMeshes {
  private readonly builders: Readonly<Record<ActorMeshKey, MeshBuilder>> = {
    heroSolid: new MeshBuilder(),
    heroSheer: new MeshBuilder(),
    actorSolid: new MeshBuilder(),
    actorSheer: new MeshBuilder(),
  };
  /** Each slime's drawn gaze, by id, chasing `slimeGaze`. Presentation only. */
  private readonly gazes = new Map<number, number>();
  private lastMs: number | undefined;

  constructor(
    private readonly look: Look = FLAT_LOOK,
    private readonly art: ActorArt = LOWPOLY_ART,
  ) {}

  /** Rebuild all four for this frame. */
  build(input: ActorInput): void {
    const b = this.builders;
    for (const key of ACTOR_MESH_KEYS) {
      b[key].reset();
    }
    const { player, live, encounter } = input;
    const shows = input.shows ?? { shadows: true, trail: true };
    const ground = standingHeight(live, this.look);
    const tracks = tracksOf(player, input.elapsedMs);
    const stance = { enchanted: player.enchanted, sunk: wadeDepth(live) * WADE_SINK, ground, elapsedMs: input.elapsedMs };
    this.art.hero(b.heroSolid, looseSkeleton(layeredPose(tracks), tracks), { yaw: input.yaw, ...stance });
    if (shows.shadows) {
      shadowUnder(b.heroSheer, [0, 0, ground], HERO_SHADOW, undefined, this.look);
    }
    if (player.attackMs !== undefined && shows.trail) {
      const sweep = bladeSweep(player.attackMs, layeredPose({ ...tracks, swingMs: undefined }), { yaw: input.yaw });
      this.art.trail(b.heroSheer, sweep, stance);
    }
    const deltaMs = input.elapsedMs - (this.lastMs ?? input.elapsedMs);
    this.lastMs = input.elapsedMs;
    const seen = new Set<number>();
    for (const slime of encounter.slimes.slimes) {
      const target = slimeGaze(slime, live);
      const gaze = easeYaw(this.gazes.get(slime.id) ?? target, target, deltaMs, GAZE_EASE_MS);
      this.gazes.set(slime.id, gaze);
      seen.add(slime.id);
      slimeMesh(b.actorSolid, b.actorSheer, slime, live, {
        elapsedMs: input.elapsedMs,
        turn: input.turn,
        gaze,
        shadow: shows.shadows,
        paint: this.look,
      });
    }
    for (const id of this.gazes.keys()) {
      if (!seen.has(id)) {
        this.gazes.delete(id);
      }
    }
    for (const ball of encounter.fireballs) {
      this.art.fireball(b.actorSheer, ball, live, input.elapsedMs);
    }
    for (const burst of encounter.bursts) {
      this.art.burst(b.actorSheer, burst, live, input.elapsedMs);
    }
  }

  /** One mesh's bytes, as last built. */
  bytes(key: ActorMeshKey): Uint8Array {
    return this.builders[key].bytesView();
  }
}
