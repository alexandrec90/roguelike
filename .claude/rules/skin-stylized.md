---
description: The stylized skin - hand-painted fantasy look (toon light, rims, bloom, cyan water, a dark knight) painted over the low-poly skin's geometry through a WebGL2 flavour
paths:
  - src/skins/stylized/**/*.ts
---

# Rule: The stylized skin

`?skin=stylized`. The look of the reference board the owner collected: stylized,
hand-painted fantasy 3D - soft toon light with blue-violet shade, bright rim and edge
highlights, emissive effects with white-hot cores and bloom, cyan water with foam and
caustics, hazy distance, and a dark spiked knight with a glowing cyan visor.

**It owns no geometry and decides nothing.** It runs the low-poly skin's frame loop and
chunks (`mountGeometry` in `../lowpoly/index.ts`), so every body is where, and the shape,
it is in the low-poly skin; `.claude/rules/skin-lowpoly.md` binds everything it reuses.
What it brings is three seams the low-poly skin exposes:

| Seam | Low-poly side | What this skin hands it |
| --- | --- | --- |
| a **look** (data) | `Look` (`look.ts`): `palette`, `blendGround`, `softShadows`, ... | `STYLIZED_LOOK`: `STYLIZED_PALETTE`, ground coloured per corner, blob shadows |
| the **actor art** | `ActorArt` (`actor-frame.ts`) | `STYLIZED_ART`: the knight, the slash, the fireball, the bursts |
| a **WebGL2 flavour** | `WebGlFlavour` (`renderer.ts`): every shader source, extra uniforms, a `ScreenTarget` | `stylizedFlavour`: this skin's shaders and its `PostChain` |

A colour is never a hex inline: materials are `STYLIZED_PALETTE`, the knight `KNIGHT`,
the spells `SPELL`, the shade tint `SHADE` (`palette.ts`).

## WebGL2 only

The bloom and grade are written for the WebGL2 backend, so this skin never tries
WebGPU and does not use its wave simulation: water rings are the procedural ones. The
canvas has no samples and no depth; the frame is multisampled in `PostChain`'s own float
target (`RGBA16F`, needing `EXT_color_buffer_float`; without it, bytes, and the bloom
cuts at `BLOOM.byteThreshold`). A port to WebGPU is the low-poly skin's "write it twice"
rule applied to every file below.

## How light falls

One description, spliced into the world and the impostors (`toon-glsl.ts`):

- **`toonLight`**: one soft terminator (`TOON_STEP`), the shade side the material leant
  toward `SHADE`, a narrow brighter band facing the sun, the sky's fill from above.
- **`rimOf`**: a bright edge where a face turns from the eye. Plate (`Kind.metal`) gets
  a hard specular step and a stronger edge; jelly a rim of its own colour, emissive.
- **Ground is never stepped** (`groundLight`), and its facets are hidden by lighting
  mostly by the plane's up: a step across a field reads as a fold.
- **Painted, not textured**: ground patches and strokes, rock strata and blocks are
  seamless noise over planet coordinates (`pfbm`). **Every frequency is a whole number
  of cells a lap** (`GROUND_PATCH_CELLS`, `CAUSTIC_CELLS`), or a seam crosses the field.
- **Glow** is `Kind.glow` times `GLOW_GAIN`, past white, unlit, half-hazed.

## Effects and their switches

`bloom` and `grade` are this skin's rows in `EFFECTS`; it also reads every low-poly
switch (`effects.test.ts` holds both directions). Off, `bloom` runs no pass and `grade`
is not in the composite's source (`compositeFragment`); `ripples` leaves the foam rings
out of the water (`stylizedWaterGlsl`); `sway` swaps in the still twin
(`stylizedSwayGlsl`).

The tone curve eases by the **brightest channel**, with only `GRADE.whiten` of it per
channel: a per-channel shoulder turned every orange flame yellow.

## Wind

`sway.ts` is the low-poly sway's inputs with more terms: `GAIN` times the lean, the gust
delayed `LAG` radians a tile up the trunk (the bend travels upward), a `WHIP` on the
turbulence by height squared, and a seeded `BREATH` with no wind. `stylizedSway` is the
reference and `STYLIZED_SWAY_GLSL` the shader; both vertex stages take it
(`worldVertex(features, sway)`, `impostorVertex(features, sway)`). A term must be a
function of the body's foot and height only, never of a vertex's own position, or a
crown and its trunk part (and the low-poly skin found per-vertex flutter reads as jelly).
`BREATH.rate` is whole because the turbulence phase wraps at 2π.

## Checking it

The automated browser here renders at ~1.5 fps even for the low-poly skin, so capture by
replacing `__lowpoly.step` with a no-op and stepping it by hand (16 ms at a time), then
waiting two animation frames for a draw. Judge at `?time=10`, `?time=21&weather=storm`,
and mid-swing, mid-cast, mid-nova; zoom with a CSS transform on the canvas.

## The API, in one table

Export-checked by `src/skins/stylized/skin-rule.test.ts`.

| Module | Symbols |
| --- | --- |
| `index.ts` | `mount` · `STYLIZED_ART` · `stylizedFlavour` · `stylizedDisplay` |
| `palette.ts` | `STYLIZED_PALETTE` · `STYLIZED_LOOK` · `KNIGHT` · `SPELL` · `SHADE` |
| `toon-glsl.ts` | `TOON_GLSL` · `GLOW_GAIN` · `TOON_STEP` · `glslFloat` · `glslVec3` |
| `world-glsl.ts` | `stylizedWorldFragment` · `GROUND_PATCH_CELLS` · `GROUND_STROKE_CELLS` |
| `water-glsl.ts` | `stylizedWaterGlsl` · `STYLIZED_WATER` · `CAUSTIC_CELLS` |
| `impostor-glsl.ts` | `stylizedImpostorFragment` · `STYLIZED_IMPOSTOR_FRAGMENT` |
| `sky-glsl.ts` | `STYLIZED_SKY_FRAGMENT` · `STYLIZED_RAIN_FRAGMENT` |
| `sway.ts` | `stylizedSway` · `STYLIZED_SWAY_GLSL` · `stylizedSwayGlsl` · `GAIN` · `LAG` · `WHIP` · `BREATH` |
| `post.ts` | `PostChain` · `BLOOM` · `GRADE` · `bloomLevels` · `compositeFragment` |
| `knight.ts` | `knightMesh` · `knightHeightPx` · `KNIGHT_PLATE` · `KNIGHT_SPIKES` · `SWORD_SHAPE` · `bladeEdge` · `glowPulse` |
| `shapes.ts` | `tube` · `ellipsoid` · `spike` · `blade` · `ribbon` · `TubeShape` · `SpikeShape` · `BladeShape` |
| `spells.ts` | `slashMesh` · `slashBands` · `refineBands` · `fireballFx` · `burstFx` · `SLASH_REACH` · `SlashBand` |
