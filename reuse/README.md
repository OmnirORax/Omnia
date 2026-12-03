# Reuse protocol

Preserve discarded functionality, not the application it belonged to. The unit of reuse is the working solution, regardless of its size or where it was implemented.

## Retire

1. Identify the discarded capabilities and distinguish them from surviving functionality.
2. Extract their actual working code into `/reuse/`, retaining only the logic and dependencies necessary to preserve each solution. Exclude incidental application wiring. Preserve existing behavior; do not redesign, simplify or reconstruct the solution. Keep substantially shared logic together rather than duplicating or artificially splitting it. Extracted code need not run as a standalone application.
3. Remove obsolete-only code, UI, settings and dependencies from canon. Keep surviving shared functionality in its active owner. Isolate necessary saved-data compatibility. No dormant or commented-out obsolete implementations.
4. Only when an entire system is being retired may a system snapshot or Git reference be appropriate. Retiring individual features does not warrant preserving the surrounding system.
5. Verify preservation and surviving behavior before removing existing copies.

## Index

Maintain `/reuse/INDEX.md` with one entry per independently reusable capability: original feature name, concise description of what it does, and implementation path/function. For whole-system Git references, include the relevant historical paths.

## Retrieve

When requested, use the indexed implementation and adapt it to current canonical dependencies. Do not rediscover an existing solution.

Reuse is user-directed, outside active dependencies, builds, routine searches and maintenance.
