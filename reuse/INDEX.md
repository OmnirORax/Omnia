# Retained capabilities

Retired features of the old Scene → Image colorer. Paths below are under
`image-colorer-v1/`; each entry names actual retained solution code.
Provenance: `e9dec1dc4a19780929e6c4673ca365c8796c340a`, original `src/` paths
mirror these paths except extractions identified in [context](image-colorer-v1/CONTEXT.md).
The [permanent tag](https://github.com/OmnirORax/Omnia/tree/reuse/scene-image-auto-colors-final)
is recovery context, not the preservation boundary.

| Original capability | Solved problem / invariant | Retained implementation |
| --- | --- | --- |
| Theme colors / Include hue | Assign measured coverage to included hue families, rather than equal swatch weights | `scene/colorCombo.ts::includedPalette`, `motifCandidates`, `imageTextPalette` |
| Colored text / Ink mode | Readability adjustment changes only the failing accent; Pale stays linked to glow | `scene/colorCombo.ts::readableAccent`, `imageTextPalette`; `properties/textPalette.ts::paletteInk` |
| Automatic node colors | Apply paired text/node colors through their shared paint owner | `scene/applyImageColors.ts::createImageColorApplication` (write port required) |
| Image relations distribution | Preserve measured spatial relationships and exact color quantities | `scene/imageRelations.ts::imageRelations`; `properties/relationPattern.ts::relationPattern` |
| Two-dimensional image field | Match source structure while meeting bounded color quotas | `scene/imageField.ts::imageField`; `properties/imageField.ts::fieldQuotas` |
| Balanced distribution | Even spacing with exact image-derived counts | `properties/focusPalette.ts::focusSequence`, `imageRatio` |
| Growing rows distribution | Increasing run lengths without changing quantities | `properties/focusPalette.ts::focusSequence` |
| Inverse distribution | Rearrange identical quantities; spatial inverse minimizes overlap | `properties/focusPalette.ts::focusSequence`; `properties/imageField.ts::inverseField`; `scene/carrierAxis.ts::carrierAxis` |
| Smooth / Bands, layout and spread | Cached weighted gradients, hard bands, radial/directional and repeating layouts | `properties/textPalette.ts::textPaletteStops`, `textPaletteCSS` |
| Generated pattern | Stable seeded two-dimensional arrangements without per-frame generation | `properties/generatedTextPalette.ts::generatedTextPalette` |
| Ink serpentine | Skip blank space without advancing or turning the occupied-ink scan | `properties/inkProgression.ts::scanInk`, `paintInkScan`; `text/inkProgression.ts`; `textureInkProgression.ts` |
| Start–end progression | One document stream across paragraphs and wrapped rows | `properties/textStream.ts`; `text/startEndProgression.ts`; `textureInkProgression.ts` |
| Distribution direction / DOM field placement | Share pixel periods and global phase across visible fragments | `properties/focusPalette.ts::focusPaletteAxis`, `focusPaletteGeometry`; `text/fieldPresentation.ts` |
| Saturation Gain / Brightness | Preserve continuous source detail while adjusting value and saturation | `properties/imagePixelInk.ts::imagePixelInkGLSL`, `acquireImagePixelInk` |
| Contrast V1 · Blend | Correct bright low-contrast highlights without inventing hue separation | `properties/imagePixelContrast.ts::imagePixelContrastGLSL` |
| Correction smoothness | Logarithmic screen-pixel footprint, bounded by existing capture filtering | `scene/correctionSmoothness.ts::createCorrectionFootprint`; `scene/staticSampling.glsl::sampleStaticWallpaperDisplay` |
| Variation suppression / Variation allowed / radius | Occupied-area mip averages, nonlinear blend and flat endpoint | `scene/imagePixelVariation.ts::createImagePixelVariation` |
| Black/white and Color contrast: Contour / Full fill | Separately weight marked regions and preserve partial-strength interiors | `ui/paletteFilter.ts::paletteFilter`; `worldPixelComposition.ts::pixelCoverageGLSL`; `properties/imagePixelContour.ts` |
| Text fill % | Combine hollow/manual outlines and fill while retaining original coverage | `ui/paletteFilter.ts::paletteFilter`; `worldPixelComposition.ts::pixelCoverageGLSL` |
| Colored contour adjacency | Jump-flood neighboring ink into marked regions | `scene/imagePixelOutline.ts::createImagePixelOutline` |
| Document glow: SVG | Decode indexed/raw ink and combine bounded SVG glow/filter passes | `ui/paletteFilter.ts::paletteFilter` |
| Document glow: Mipmap / Cached | Separate glyph-clipped emission from cached halo and recolor on composition | `text/pixelGlowShaders.ts::emissionFragment`, `cachedFragment`; `scene/mipmapTextGlow.ts` |
| Batched SVG glow | Bound filter surfaces using stable line groups, with unsupported fragments yielding | `text/documentPixelGlow.ts::documentPixelGlowBatches`, `paintDocumentPixelGlowBatches` |
| Wait for idle | Coalesce geometry work after quiet input; immediate mode bypasses held-pointer waits | `text/idleTextWork.ts::createIdleTextWork` |

Active shared functionality (not retired entries): Images V2, motif selection/copy
layout, occupation inversion, inward glyph contours, Gaussian/mipmap field glow,
manual typography and the composer's scene-color pair remain in `src/`. Necessary
copies of their primitives here support the retired methods; they are not alternate
active owners. See context for host contracts and verification limits.
