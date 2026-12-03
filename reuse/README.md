# Reuse protocol

Read this only when the user requests retirement, archiving or reuse. This library is user-directed, outside the canonical application, and carries no routine agent discovery or maintenance obligation.

## Purpose

Retire systems, preserve solved problems. The value of a solution is its discovery cost, not its line count. A few lines may encode hours of reasoning, experiments and edge-case fixes. Preserve that accumulated intelligence so it does not have to be rediscovered.

The system is the historical context; the capability is the unit of retrieval; the method is the unit of preservation. A file's dependency graph is not necessarily the dependency graph of its underlying method.

## Retirement

1. Inventory the retiring system's independently reusable capabilities, using their original user-facing names where possible. Identify what survives in the active system and what is genuinely obsolete. Inspect implementation, relevant tests and available design history before removing anything.
2. Extract the actual working method for each retired capability into a suitably named file or coherent group of files in `/reuse/<system>/`. Prefer existing exact code over rewriting. Separate the solution from incidental UI, renderer, state, persistence, framework and application wiring where that wiring is irrelevant to the method. Keep necessary helpers, types, constants, assumptions, and algorithmic dependencies. A file containing unrelated imports does not make the entire application necessary.
3. Preserve the method's behavioral invariant, inputs/outputs, nonobvious decisions, important limitations and relevant regression cases in concise notes or retained tests. Preserve known reasoning and failed alternatives where they materially explain the solution; do not invent rationale. Small or deceptively simple methods deserve the same care as large ones. Do not silently simplify, redesign, or alter the original behavior during extraction.
4. Use the smallest coherent preservation boundary. If methods share substantial logic, retain them together rather than duplicating or artificially splitting them. If a capability is genuinely integration-dependent, preserve the relevant original implementation and dependencies together. A historical Git commit is provenance and a recovery fallback, not a substitute for preserving the actual valuable method. Use a larger frozen snapshot only where necessary to avoid losing relevant implementation; do not duplicate unrelated application files merely to make a retired system runnable. Reuse artifacts need not form a standalone application.
5. Clean the canon: physically remove obsolete-only implementations, UI, settings, execution paths and dependencies from active source. Mixed files retain only surviving functionality; shared surviving primitives stay in their canonical owners. Copies of surviving code may exist in reuse when needed to preserve a retired method. Do not leave commented-out code, dormant obsolete implementations or version switches solely supporting a retired system. Isolate strictly necessary saved-data compatibility without retaining obsolete execution.
6. Verify surviving behavior and relevant tests/builds. Verify that archived capabilities are recoverable with their required context before deleting any existing preservation copy. Record unverified behavior or missing context explicitly.

## Capability index

Maintain `/reuse/INDEX.md` as a compact human-browsable catalog: one addressable entry per independently reusable capability, not per system alone or per trivial helper. Use the original feature name, a short description of the solved problem/invariant, the actual retained file and function (or group of files), and any essential caveat. Record the original commit and paths as provenance per system or capability. Index retired capabilities separately from active shared functionality so the catalog does not misrepresent what was retired.

Example:

| Capability | Method / invariant | Retained implementation |
| --- | --- | --- |
| Growing rows distribution | Increasing run lengths; exact quantities retained | `image-colorer-v1/distribution.ts::focusSequence` |
| Variation suppression | Occupied-area mipmap averages and nonlinear blending | `image-colorer-v1/variationSuppression.ts` |

These paths illustrate the intended granularity, not existing files.

## Isolation and retrieval

No active imports or dependencies on reuse. Keep it outside active builds, routine searches, tests, refactors and maintenance. Do not add a reuse-discovery rule to AGENTS.md.

When the user requests a retained capability, consult the index and read the actual method, its invariants and regression cases. Adapt it to current canonical owners and dependencies rather than restoring the whole retired system. Do not reinterpret a proven method merely because it looks simple. Consult historical source for missing integration context only when needed.
