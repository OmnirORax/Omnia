# Reuse protocol

Read this only when the user requests retirement, archiving or reuse. This library is user-directed, outside the canonical application, and carries no routine agent discovery or maintenance obligation.

## Purpose

Retire systems, preserve solved problems. The value of a solution is its discovery cost, not its line count. A few lines may encode hours of reasoning, experiments and edge-case fixes. Preserve that accumulated intelligence so it does not have to be rediscovered.

The system is the historical context; the capability is the unit of retrieval; the method is the unit of preservation. A file's dependency graph is not necessarily the dependency graph of its underlying method.

## Retirement

1. Inventory the functionality being retired, using its original user-facing names where possible. Identify what survives in the active system and what is genuinely obsolete. Inspect the implementation before removing anything.
2. Extract the actual working method for each retired capability into a suitably named file or coherent group of files in `/reuse/<system>/`. Prefer existing exact code over rewriting. Separate the solution from incidental UI, renderer, state, persistence, framework and application wiring where that wiring is irrelevant to the method. Keep necessary helpers, types, constants, assumptions, and algorithmic dependencies. A file containing unrelated imports does not make the entire application necessary.
3. Preserve the actual functional solution, including small or deceptively simple methods. Retain existing code comments that explain the method; no separate reasoning or design-history documentation is required. Do not silently simplify, redesign, or alter the original behavior during extraction.
4. Use the smallest coherent preservation boundary. If methods share substantial logic, retain them together rather than duplicating or artificially splitting them. Preserve only dependencies necessary to the solution itself, not the surrounding system it happened to use. When individual features are retired from a surviving system, extract those features rather than preserving the old system. In most cases its going to be individual features that want retainment bcz the larger system iteratively updated until figures out its shape, and the explorative experimental features are the things that need retirement to potential reuse, not full system, cuz the full system is the thing that survived/got developed and updated. A frozen system snapshot or Git reference is appropriate only when the entire system is explicitly retired.
5. Clean the canon: physically remove obsolete-only implementations, UI, settings, execution paths and dependencies from active source. Mixed files retain only surviving functionality; shared surviving primitives stay in their canonical owners. Copies of surviving code may exist in reuse when needed to preserve a retired method. Do not leave commented-out code, dormant obsolete implementations or version switches solely supporting a retired system. Isolate strictly necessary saved-data compatibility without retaining obsolete execution.
6. Verify surviving behavior and relevant tests/builds. Verify that archived capabilities are recoverable with their required context before deleting any existing preservation copy. Record unverified behavior or missing context explicitly.

## Capability index

Maintain `/reuse/INDEX.md` as a compact human-browsable catalog: one addressable entry per independently reusable retired capability, not per system alone or per trivial helper. Use the original feature name, a short description of what it does, and the actual retained file and function (or group of files). Record the original commit and paths as provenance per system or capability.

Index exclusively what was discarded from canon. If a capability partially survives, preserve and index only its discarded functional delta, not the surviving capability itself. Surviving functionality may be copied only where necessary to support a retired solution; it must not receive an index entry. Compare against the current active implementation to establish this distinction.

Example:

| Capability | Method / invariant | Retained implementation |
| --- | --- | --- |
| Growing rows distribution | Increasing run lengths; exact quantities retained | `image-colorer-v1/distribution.ts::focusSequence` |
| Variation suppression | Occupied-area mipmap averages and nonlinear blending | `image-colorer-v1/variationSuppression.ts` |

These paths illustrate the intended granularity, not existing files.

## Isolation and retrieval

No active imports or dependencies on reuse. Keep it outside active builds, routine searches, tests, refactors and maintenance. Do not add a reuse-discovery rule to AGENTS.md.

When the user requests a retained capability, consult the index and read the actual method. Adapt it to current canonical owners and dependencies rather than restoring the whole retired system. Do not reinterpret a proven method merely because it looks simple. Consult historical source for missing integration context only when needed.
