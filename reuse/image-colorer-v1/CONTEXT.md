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
- `scene/applyImageColors.ts`: original `colorCombo.ts::applyImageColorCombo` body;
  `createImageColorApplication(writePaint)` supplies the application's paint writer.
  The writer owns validation, inheritance, transactions and manual-override semantics.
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

Other implementation files are exact source copies. Shared type/validation and
palette primitives are necessary dependencies, not additional retired capabilities.
Retained test bodies come from the corresponding original `tests/` paths; imports
and palette-method ports are adapted to this extraction. Pure cases are selected
without reinstating application/renderer tests or their owners.

Required external context: Node 24 for the retained Node tests; TypeScript 6.0.2;
Three.js/@types/three 0.186.x for GPU methods; @codemirror/view 6.43.15 for DOM/batch
adapters. Browser methods require DOM/Canvas; GPU methods require WebGL2 and an
owning renderer. Original dependency versions are recoverable from the tagged
package lock, but no archive dependencies are installed by the active app.

Verification for this retirement: all retained relative source dependencies resolve;
explicit standalone TypeScript checking and 33 retained behavioral regressions pass.
Original comments and algorithm bodies are retained. The shader/DOM adapters are
source/type checked, not visually or GPU-raster verified in isolation. Their host
contracts above must be supplied on retrieval. No claim of standalone application
execution or visual acceptance is made. Active application checks remain separate.
