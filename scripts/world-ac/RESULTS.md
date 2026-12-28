World AC propagation experiment
===============================

Run from the repository root with Node 24 and Chromium.

    node scripts/world-ac/run.mjs

The fixture uses the actual atomic carrier material, a transparent binder line, and an Omnic radial recipe rendered by vectorGlyph. It invokes SceneGlow with an optional experimental propagation driver. Existing callers continue through the legacy path. The experimental driver bypasses UnrealBloomPass entirely.

Measured on headless Chromium 156 with SwiftShader, 256 × 192 graph pixels, 12-pixel AC spread. Numbers are synchronous wall time including gl.finish(), excluding the base graph draw. They are small software-renderer samples, not hardware GPU timings or full application frame times. Camera movement has three warmed samples and stationary rendering has four. Compilation is excluded from medians.

| Mode | Moving median ms | Stationary median ms | Draw calls per glow render | Resident texture count |
|---|---:|---:|---:|---:|
| Legacy bloom | 0.60 | 1.10 | 12 | 8 |
| Existing AC preview | 0.50 | 0.70 | 7 | 8 |
| Canonical exact GPU | 1.70 | 2.15 | 42 | 14 |

Cold first frames were approximately 42 ms, 96 ms and 146 ms respectively in this run. Texture counts are renderer inventory, not byte measurements. Exact float FFT scratch uses two dual-attachment ping targets plus a spectrum target. At a 512 × 256 FFT extent those five RGBA32F attachments account for 10 MiB, excluding output fields and other graph resources. Source MRT adds 384 KiB at this fixture size. Larger graph targets and kernels require separate measurements.

Source encoding
---------------

The old mask is linear HDR, with material intensity in RGB and background alpha equal to one. Canonical exact propagation expects straight display-space RGB and emission coverage in alpha. Directly feeding the old mask into AC would linearize it twice and treat nonemitters as coverage.

The experiment adds one attachment to the existing emission scene draw. Its red channel carries emitting coverage, while its alpha retains native material opacity for blending and attenuation. Both attachments retain native geometry, analytical coverage hooks and depth settings. Black nonemitters still occlude emission through the same depth/blend path. A fullscreen GPU pass divides accumulated linear emission RGB by emitting coverage and converts to display-space RGB for canonical propagation. No CPU sampling or per-object field is used.

The preview consumes the same converted source and coverage attachment. Exact mode calls createACGpuPropagation().convolve(). Both use acResponse() from the canonical illumination response. The whole graph uses one propagation field.

Operations eliminated in the experimental path
-----------------------------------------------

UnrealBloomPass bright extraction, its four separable blur passes, mip composite and additive bloom pass are bypassed. The preview substitutes conversion, emitter preparation and one composite after the existing geometry pass. Exact mode substitutes conversion, tiled FFT propagation and one composite. Kernel spectra are cached by the canonical implementation.

Outstanding fidelity and integration decisions
-----------------------------------------------

* This is an opt-in experiment. It does not wire a global world AC configuration into createSceneComposite().
* RGB already contains each owner's inherited manual glow intensity and color, along with existing motif routing. The fixture verifies shader execution for native node, binder and Omnic materials. It does not establish image parity across all authored manual and motif settings.
* Alpha coverage survives analytical material hooks. Transparent ordering follows the existing scene draw and therefore retains its existing order-dependent limitations. Uniform-intensity and capped emission across overlapping objects with different local gains need a defined contract before migration.
* The experimental final composite adds canonical response on black to the graph color. Destination-aware wallpaper illumination and HDR output placement need verification in the actual wallpaper composition path. Base alpha is retained. Labels and UI are outside this experiment.
* The preview uses mipmap area averages and cannot reproduce the exact discrete circular kernel at thin edges, overlap boundaries or viewport edges. Images and error metrics for these differences remain unverified. Its source mipmaps clamp at the viewport edge while the FFT zero-pads.
* The fixture uses graph pixel ratio one. Production spread must use graph-target pixels per CSS pixel, including graph DPR and the existing 512-edge emission budget. Camera projection detail fading must remain separate from this ratio.
* Stationary samples intentionally regenerate the field to measure its cost. A production integration needs a shared graph emission revision covering camera, viewport, geometry, material, animation and motif source changes. Once stationary and unchanged, reuse the exact field. Existing cached material clones alone do not provide this revision.

Recommendation
--------------

Use the existing AC approximation while the graph emission revision changes, then replace it with a cached exact GPU result after settling. Keep one coverage source and one active propagation result for the graph. The measured exact path costs more draws and memory even at this small viewport. Resolve the coverage/gain and wallpaper composition contracts and measure representative hardware at the current graph budget before enabling this architecture by default.
