# Retained capabilities

Permanent tag: [`reuse/scene-image-auto-colors-final`](https://github.com/OmnirORax/Omnia/tree/reuse/scene-image-auto-colors-final)
→ `e9dec1dc4a19780929e6c4673ca365c8796c340a`.

| Capability | Paths at the tag | Essential limitations |
| --- | --- | --- |
| Image-based automatic text/node colors and hue inclusions | `src/scene/autoColors.ts`, `themeControls.ts`, `colorInclusions.ts`, `panel.ts` (under `src/scene/`) | Obsolete Scene → Image colorer and Theme colors picker. |
| Legacy distributions, contrast correction, variation suppression and SVG/GPU palette rendering | `src/properties/textPalette.ts`, `focusPalette.ts`, `src/scene/colorCombo.ts`, `documentWallpaper.ts`, `src/ui/palettePaint.ts`, `src/textureGlow.ts`, `src/text/` | Coupled to world appearance, history and renderer. Full source, assets, tests and pinned dependency manifests are retained at the tag. |

No implementations or dependency manifests live in `/reuse/`. The tag is historical
source, not installed or built with the active system. Retrieval is user-directed;
review required dependencies and limitations before restoring selected code.
