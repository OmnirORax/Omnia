# Retained capabilities

Retired features of the old Scene → Image colorer. Paths below are under
`image-colorer-v1/`; each entry names actual retained solution code.
Provenance: `e9dec1dc4a19780929e6c4673ca365c8796c340a`, original `src/` paths
mirror these paths except extractions identified in [context](image-colorer-v1/CONTEXT.md).
The [permanent tag](https://github.com/OmnirORax/Omnia/tree/reuse/scene-image-auto-colors-final)
is recovery context, not the preservation boundary.

| Original capability | Solved problem / invariant | Retained implementation |
| --- | --- | --- |
| Theme colors / Include hue | Assign measured coverage to included hue families, rather than equal swatch weights | `scene/colorCombo.ts::nearestIncluded`, `includedPalette`; inclusion branches of `motifCandidates` / `imageTextPalette` |
| Colored text — sampled readability correction | CPU sampled-tone 4.5:1 accent correction only; excludes active per-pixel field contrast and Pale/ink mixing | `scene/colorCombo.ts::readableAccent`, `imageTextPalette` (readability branch) |
| Automatic node colors | Discarded automatic node/body color and glow writes; excludes surviving text writes | `scene/applyImageColors.ts::createImageColorApplication` (write port required) |
| Image relations distribution | Preserve measured spatial relationships and exact color quantities | `scene/imageRelations.ts::imageRelations`; `properties/relationPattern.ts::relationPattern` |
| Image relations — two-dimensional quota field | Discarded discrete palette-cell arrangement with exact quotas; not the active GPU fill/contour/emission fields | `scene/imageField.ts::imageField`; `properties/imageField.ts::fieldQuotas` |
| Balanced distribution | Even spacing with exact image-derived counts | `properties/focusPalette.ts::focusSequence`, `imageRatio` |
| Growing rows distribution | Increasing run lengths without changing quantities | `properties/focusPalette.ts::focusSequence` |
| Inverse distribution | Rearrange identical quantities; spatial inverse minimizes overlap | `properties/focusPalette.ts::focusSequence`; `properties/imageField.ts::inverseField`; `scene/carrierAxis.ts::carrierAxis` |
| Smooth / Bands, layout and spread | Cached weighted gradients, hard bands, radial/directional and repeating layouts | `properties/textPalette.ts::textPaletteStops`, `textPaletteCSS` |
| Generated pattern | Stable seeded two-dimensional arrangements without per-frame generation | `properties/generatedTextPalette.ts::generatedTextPalette` |
| Ink serpentine | Skip blank space without advancing or turning the occupied-ink scan | `properties/inkProgression.ts::scanInk`, `paintInkScan`; `text/inkProgression.ts`; `textureInkProgression.ts` |
| Start–end progression | One document stream across paragraphs and wrapped rows | `properties/textStream.ts`; `text/startEndProgression.ts`; `textureInkProgression.ts` |
| Distribution direction — horizontal/vertical palette placement | Discarded palette-axis selection and DOM tiling/progression, not active GPU screen-coordinate placement | `properties/focusPalette.ts::focusPaletteAxis`, `focusPaletteGeometry`; `text/fieldPresentation.ts` |
| Saturation mode: Gain / Brightness % | Relative source-saturation gain and value adjustment only; absolute saturation and source lookup survive | `properties/imagePixelInk.ts::imagePixelInkGLSL`, `acquireImagePixelInk` |
| Contrast V1 · Blend | Correct bright low-contrast highlights without inventing hue separation | `properties/imagePixelContrast.ts::imagePixelContrastGLSL` |
| Correction smoothness | Logarithmic screen-pixel footprint, bounded by existing capture filtering | `scene/correctionSmoothness.ts::createCorrectionFootprint`; `scene/staticSampling.glsl::sampleStaticWallpaperDisplay` |
| Variation suppression / Variation allowed / radius | Occupied-area mip averages, nonlinear blend and flat endpoint | `scene/imagePixelVariation.ts::createImagePixelVariation` |
| Black/white and Color contrast — independent Full fill / strength | Discarded per-region fill choices and partial correction weights; not surviving inward contours or flood toggle | `ui/paletteFilter.ts::paletteFilter`; `worldPixelComposition.ts::pixelCoverageGLSL`; `properties/imagePixelContour.ts` |
| Text fill % | Discarded manual fill-opacity and outer-outline composition; not automatic inward contours | `ui/paletteFilter.ts::paletteFilter`; `worldPixelComposition.ts::pixelCoverageGLSL` |
| Colored contour adjacency — prepass correction | Discarded colored-region alpha tags and hue-conditioned neighboring-ink correction; endpoint jump flooding survives | `scene/coloredContourAdjustment.glsl` (mark/pack fragments); `properties/imagePixelContour.ts` (colored encoding) |
| Document glow: SVG — encoded palette filters | Discarded indexed/raw-ink SVG decoding and region masks; not the surviving Gaussian glow profile | `ui/paletteFilter.ts::paletteFilter` |
| Document glow: Mipmap / Cached — non-field emission | Discarded glyph-clipped color emission and cached-halo recoloring; field coverage baking/mipmap blur survive | `text/pixelGlowShaders.ts::emissionFragment`, `cachedFragment`; `scene/mipmapTextGlow.ts` |
| Batched SVG glow | Bound filter surfaces using stable line groups, with unsupported fragments yielding | `text/documentPixelGlow.ts::documentPixelGlowBatches`, `paintDocumentPixelGlowBatches` |
| Wait for idle | Discarded quiet-period/held-pointer gating; excludes surviving immediate coalescing | `text/idleTextWork.ts::createIdleTextWork` |

See [comparison and extraction context](image-colorer-v1/CONTEXT.md) for the
current-canon comparison, supporting dependencies and verification limits.

## Retired non-AC renderers

Source: `8b2dfabb976299b4ee3c065e421fe20286c2fbf4`. Paths relative to `non-ac-colorers/`. Pattern selection, motif classification, overrides, and geometry are not retired.

| Capability | Retained implementation |
| --- | --- |
| V4 proportional radiance, soft compression, peak-preserving composition | `properties/uiEmissionV4.ts`, `text/uiEmissionV4Composite.ts`, V4 branch in `scene/uiEmissionField.ts` |
| V2 endpoint flood and outline construction | `scene/imagePixelOutline.ts`, `properties/imagePixelContour.ts` |
| V2 selective readability contrast and encoded pixel fill | `scene/imagePixelColorField.ts`, `properties/imagePixelContrast.ts` |
| Non-AC Gaussian halo | `scene/gaussianTextGlow.ts`, `text/legacyGlyphHalo.ts.txt` |
| Legacy mipmap halo and fill/outline composition | `text/legacyGlyphHalo.ts.txt`, `text/legacyDocumentComposite.glsl`, `text/uiEmissionComposite.ts` |

Shared source-sampling, geometry and shader helpers are still active; original import paths in these extracts refer to the source commit. The V4 regression test is preserved under `tests/` as recovery context, not an active test.

## Builder transcript

Switch Omnium to a commit and update Builder from a standalone SHA. [Restore patch](builder/shaAction.patch) contains the matcher, button, activation handlers, navigation and tests from af7816b607fd61c5ef8573549e7ce2019cc7841c in `src/text/{builderPreview,presentation}.ts` and `tests/builder-preview.test.mjs`. Apply from the repository root with `git apply reuse/builder/shaAction.patch`.
