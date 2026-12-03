# Extraction context

Source: `e9dec1dc4a19780929e6c4673ca365c8796c340a` (tag
`reuse/scene-image-auto-colors-final`), before retirement. This is a feature library,
not a runnable copy of Omnium. No application entry, UI panel, world store, backend,
assets, package manifest or deployment wiring is retained.

Files mirror their historical `src/` paths and preserve original method bodies and
comments, with these boundary changes:

- `scene/colorCombo.ts`: surviving motif-layout builders/caches are omitted.
  `createImageColorMethods(resolvedPixelMotifs)` supplies that dependency explicitly;
  the original matching/extraction method bodies remain intact. Supply the current
  motif owner only when combining these retired methods with motif layout.
- `scene/applyImageColors.ts`: discarded node-writing statement from `colorCombo.ts::applyImageColorCombo`;
  the surviving automatic text write is omitted.
  `createImageColorApplication(writePaint)` supplies the application's paint writer.
  The writer owns node validation, inheritance, transactions and manual-override semantics.
- `scene/carrierAxis.ts`: only the original carrier-axis mapping from `motifMapper.ts`.
- `scene/correctionSmoothness.ts`: original `documentWallpaper.ts::correctionFootprint`
  body; wrapper supplies the source texture uniform and output Vector2 uniform.
- `scene/staticSampling.glsl`: original `wallpaperSample.ts` static-gradient sampler.
  Host ports `wallpaperCover`, `coveredWallpaperUV`, `displayWallpaperPixel` and the
  image sampler supply the surviving cover transform and normalization pipeline.
- `ui/paletteFilter.ts`: original SVG filter implementation from `palettePaint.ts`,
  exported without wallpaper registration, tile/UI presentation or application types.
- `text/pixelGlowShaders.ts`: original emission/cached shader strings from
  `documentGpuGlow.ts`, without editor/viewport/controller wiring.
- `worldPixelComposition.ts`: original `textureGlow.ts` palette shader and coverage
  template, specialized through its original `imagePixels=true, field=false` flags.
  It is a shader fragment, not a complete material. The host supplies packed coverage,
  ink/glow locals, samplers, uniforms, Three.js material chunks, sRGB conversion and
  the decode/contour GLSL from the retained properties. No field renderer is archived.
- `scene/pulse.ts`: only `SCENE_COLOR_SPACE_GLSL`; no audio/pulse implementation.

- `scene/coloredContourAdjustment.glsl`: colored alpha marking from
  `documentWallpaper.ts` and the colored pack/adjustment fragment from
  `imagePixelOutline.ts`. The old endpoint jump-flood implementation is deliberately
  omitted: use the current endpoint owner when integrating the discarded correction.
- `text/idleTextWork.ts`: original quiet-input scheduler with its request specialized
  to the discarded idle branch. The immediate branch is omitted; it survives canon.
- `scene/mipmapTextGlow.ts`: original non-field emission/halo backend; the separated
  three-channel field-coverage mode is omitted because it survives canon.

Other implementation files are exact source copies. Shared type/validation and
palette primitives are necessary dependencies, not additional retired capabilities.
Except for the new focused `tests/discarded-deltas.test.mjs` cases, retained test bodies come from the corresponding original `tests/` paths; imports
and palette-method ports are adapted to this extraction. Pure cases are selected
without reinstating application/renderer tests or their owners.

Required external context: Node 24 for the retained Node tests; TypeScript 6.0.2;
Three.js/@types/three 0.186.x for GPU methods; @codemirror/view 6.43.15 for DOM/batch
adapters. Browser methods require DOM/Canvas; GPU methods require WebGL2 and an
owning renderer. Original dependency versions are recoverable from the tagged
package lock, but no archive dependencies are installed by the active app.

Verification for this retirement: all retained relative source dependencies resolve;
explicit standalone TypeScript checking and 35 retained behavioral regressions pass.
Original comments and algorithm bodies are retained. The shader/DOM adapters are
source/type checked, not visually or GPU-raster verified in isolation. Their host
contracts above must be supplied on retrieval. No claim of standalone application
execution or visual acceptance is made. Active application checks remain separate.

## Comparison with canon

Compared directly against active `src/` at
`3c7dd87`'s branch state (the source tree is unchanged from `2776e4f`; the
intervening commit updates the protocol). This is comparison evidence, not a
catalog of surviving capabilities:

| Current active owner inspected | Discarded delta retained here |
| --- | --- |
| `scene/colorCombo.ts::motifCandidates`, `imageTextPalette` | Hue-family inclusion/remapping and sampled `readableAccent`; ordinary motif membership, Pale mixing and occupation inversion are supporting context only. |
| `scene/autoColors.ts::createAutoColors` | Node/body color and glow writes only. Text writes, serial sampling/cache and manual text overrides are not retired. |
| `scene/imagePixelColorField.ts` | Legacy discrete quota/relationship layouts, not the current continuous fill/contour/emission fields. |
| `properties/imagePixelInk.ts::imagePixelInkGLSL` | Relative saturation-gain fallback and brightness mapping only. Lookup/classification, source detail and absolute saturation are dependencies, not retired features. |
| `scene/imagePixelOutline.ts::createImagePixelOutline` | Colored prepass alpha tagging/hue-conditioned correction only; endpoint seed propagation and nearest-neighbor flooding survive. |
| `scene/imagePixelColorField.ts`, `text/documentColorComposite.ts`, `textureGlow.ts` | Independent black/white versus colored full-fill choices, partial contrast strength, manual fill-opacity/outer outline and encoded-palette SVG composition only. Automatic inward contours, weight scaling and flood selection survive. |
| `scene/gaussianTextGlow.ts`, `scene/mipmapTextGlow.ts`, `text/documentGpuGlow.ts` | Old non-field emission/recoloring and SVG encoded-palette filters only. Gaussian/mipmap blur, shared glow profile and field coverage rendering are unindexed dependencies. |
| `text/textWork.ts` | Quiet-period and held-pointer gating only. Immediate coalescing is omitted from the retained scheduler. |
| `text/palettePresentation.ts`, `text/imagePixelPresentation.ts` | Old DOM palette tiling/axis/progression only; current GPU viewport placement is not retired. |

The full legacy shader lookup, text-palette types, color/coverage helpers and
mipmap backend are retained only where retired branches consume them. They have
no catalog entries as independent surviving capabilities. The original source
reference remains available for host wiring; no active source imports this library.
