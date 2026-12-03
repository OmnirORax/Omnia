# Reusable capabilities

Inactive snapshots only. No active imports, builds, dependency installation,
analysis or routine maintenance. Inspect only when explicitly reusing a capability.

| Capability | Implementation paths (under `scene-image-auto-colors/`) | Essential limitations |
| --- | --- | --- |
| Image-based automatic text/node colors, hue inclusions and manual channel overrides | `src/scene/autoColors.ts`, `themeControls.ts`, `colorInclusions.ts`, `panel.ts` (all under `src/scene/`) | Obsolete Scene → Image colorer and Theme colors picker; active replacement is Images V2. |
| Motif extraction, membership, spatial distributions, contrast/contours, wallpaper and glyph rendering | `src/scene/`, `src/properties/`, `src/text/`, `src/ui/palettePaint.ts`, `src/textureGlow.ts` | Tightly coupled to world appearance, inheritance, history and renderer. Shared active capabilities remain owned by active source. |

Complete repository snapshot at `scene-image-auto-colors/`, captured verbatim from
`e9dec1dc4a19780929e6c4673ca365c8796c340a` (PR #100 before retirement).
Includes source, assets, tests, configuration and pinned `package.json` /
`package-lock.json`; external npm packages require Node 24 and a separate explicit
restore/install. No `node_modules`, credentials, saved user data or hosted services.
Snapshot instructions, documentation and workflows are historical only. Restore
outside `/reuse/` and review integration before executing; never run its deployments.

Legacy saved rules remain loadable but dormant; their stored paint is retained.
Enable Auto image colors in the current Image panel to opt into V2. Old controls
and hue-picker behavior are recoverable from the snapshot, not executed on load.
