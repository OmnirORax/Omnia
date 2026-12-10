# Omnium V2

Work from the current active, open/unmerged PR's latest head, not stale `master`. Check existing PRs before choosing a branch; if multiple are plausible, resolve which is active with the user. If none is active, use current `master` as the baseline. V1 is obsolete; retrieve specific useful implementations from `archive/v1` or `v1-final`, not its architecture or instructions wholesale. Consult README.md for relevant intent/setup; verify current behavior and commands against code, package.json and workflows.

## Working principles

New visual elements must participate in the shared appearance and auto-color systems where applicable. Reuse existing bindings and rendering paths.

- Challenge the framing: identify the underlying need, common rule behind recurring failures, and canonical owner before patching. Inspect closest related implementations, shared invariants and intended deltas.
- One canonical, inheritable owner for reusable capabilities, behavior and appearance. Preserve shared behavior and resolved settings; derived representations store only explicit deltas. Reuse existing functions; extract local duplication implicated by the task before adding consumers. Consolidate relevant parallel implementations/registries; do not expand into unrelated refactors or speculative frameworks. Targets declare capabilities; selection, operations and contextual controls derive from them.
- Keep active module paths unique when compared case-insensitively and without their file extensions. Use distinct descriptive names, never capitalization or extensions alone to distinguish modules. The module-path test enforces this across platforms.
- Seek the smallest evidence that distinguishes causes. Where verification is warranted, reproduce the actual failure and check its resolution, not an easier proxy. Consider the full lifecycle: enter, continue, reverse, cancel, complete, recover.
- Investigate consequential code/infrastructure decisions; explain trade-offs and ask when the answer materially changes architecture. Match planning to propagation and reversal cost; optimize total effort, including user time, integration and rework. Report blockers and newly discovered architectural choices promptly.
- Keep UI compact, neatly arranged and task-relevant: minimal space/text, no tooltips/descriptions or controls for nonexistent capabilities. Bound pointer/frame work; avoid unrelated updates, discovery and persistence in hot paths.

## Performance
NEVER: just to solve a task implement unwarranted peformance affecting solutions/costly workarounds, explore efficient ones that have minimal computational cost and if can't find > consult & explore solutions on how to proceed. 

Do not sacrifice performance to complete a task without explicit user approval. Eliminate unnecessary work before optimizing it and preserve existing performance invariants. Before introducing potentially non-negligible cost or uncertain hot-path work, establish its necessity, consider cheaper alternatives, explain the trade-off and obtain approval. Verify affected existing workloads for regressions; resolve or report them before declaring completion.

Assess before implementation and at delivery. Disclose potentially non-negligible runtime, memory, storage, network or startup costs (including material uncertainty) before introducing them and summarize remaining costs at delivery. State execution frequency, bounds/caching, whole-application significance, conditions for noticeable cost, and measured vs code-based evidence. Caching is not free; subsystem-relative increases need not be significant overall. Check the disclosure threshold at delivery; omit negligible costs and unsupported zero-cost claims.

## Conditional instructions

Read the applicable files before working on these topics, including changes outside their owning directories. They are complementary, not mandatory reading for unrelated tasks.

- DOF creation, selection, editing or preview: `.agents/dof.md`.
- Numeric/count controls, math dial, snapping, symmetry refinement, direction/axis selection: `.agents/math-and-axis.md`.
- Source-backed structural editing through Omnic: `.agents/structural-editing.md`.
- Hosting, workflows, backend, auth or persistence integration: `.agents/infrastructure.md` and `docs/DEPLOYMENT.md` (verify historical claims against current state).
- User-requested retirement, archiving or retrieval: `reuse/README.md`; otherwise ignore `/reuse/`.
- Consult `docs/PERFORMANCE.md` when revisiting a listed performance trade-off.

## Delivery

- Local previews: give the exact commit via `http://127.0.0.1:5174/__omnium_workspace__/switch?rev=<sha>` in the running launcher tab; fetch first if needed (`git fetch origin` in a separate terminal). Never switch historical previews with raw checkout/dev commands against shared saves.

- For changes to persisted workspace data, add synthetic compatibility cases covering newly introduced values, options, boundaries and structures. Reuse builders and data from existing feature tests where possible. For browser world JSON, export an array named `workspaceFixtures` from `tests/fixtures/workspace-compatibility.mjs`, with entries shaped as `{id, edit(world)}`. For data saved elsewhere, extend the compatibility check through that data owner's existing load and save functions. Never use private workspace data.
- Run `node scripts/workspace-compatibility.mjs [previous [candidate]]` from the checkout after committing the changes and fixtures. It checks both directions using the fixtures tracked in each revision and defaults to HEAD and its first parent. It prints a JSON result with full commit IDs, fixture IDs, outcome and any failure reasons. Exit codes 0, 1 and 2 mean compatible, incompatible and indeterminate respectively. A compatible result covers the fixtures exercised.

Use Node 24 and `npm ci` when installing dependencies. For substantive code, default to focused behavioral checks (e.g. `node --test tests/<relevant>.test.mjs`) and `npm run typecheck` as applicable. Run full `npm test` and `npm run build` for broad/shared changes, uncertain impact or required release checks; avoid redundant local runs when equivalent CI covers the same commit. Do not weaken required CI. No tests that merely mirror static UI. Instructions-only changes need text/path verification, not local app builds.

The user owns interactive/visual acceptance: target and fix suspects, no unsolicited browser suites, no ongoing permission inferred from a one-off check, no browser acceptance inferred from builds. The user owns project documentation; edit it or agent instructions only when requested.

Push completed work once to the active PR's existing branch; update that PR rather than creating another. Open a new PR only when the user explicitly requests one. If none is active and a new PR has not been authorized, prepare the change and ask before opening one. Report actual working scope, verification and private Cloudflare preview status. 

When explicitly instructed to open a new PR, branch from the latest master. Never inherit changes from an unmerged PR unless explicitly instructed to do so.
