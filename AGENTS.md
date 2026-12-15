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

- Local previews: give the exact commit via `http://127.0.0.1:5174/?rev=<sha>` in the running launcher tab; missing commits are fetched automatically. Never switch historical previews with raw checkout/dev commands against shared saves.
- After a code change is committed and pushed, hand it to the user immediately with its commit SHA and local-preview instructions when applicable. Do not wait for GitHub Actions, CI, or hosted preview deployment before handing off. State clearly which checks are still pending; never describe pending checks as passed. Let CI continue asynchronously, and inspect results only when they become available or when a failure needs action. Wait for hosted deployment only when the user specifically needs the hosted preview URL or the task itself is to verify deployment/CI behavior.


- Add or extend synthetic compatibility fixtures only when a change alters the persisted data contract: adds/removes/renames serialized fields, changes a field's shape, meaning, default or normalization, changes load/save/migration behavior, or introduces a new persistence owner or storage slot. Ordinary UI controls, DOFs or options that use an already-covered generic persisted structure and unchanged serializer do not need a new fixture for each value. Reuse existing representative fixtures; add the smallest boundary case only when the changed contract is not already covered. For browser world JSON, extend `workspaceFixtures` in `tests/fixtures/workspace-compatibility.mjs`; for other storage, exercise that data owner's existing load/save functions. Never use private workspace data.
- PR CI already runs the bidirectional compatibility checker automatically. Do not run it manually after every commit; run locally only to diagnose a CI failure, when CI cannot run, or when explicitly requested. Include any necessary fixtures in the same coherent commit as the persistence change.

Use Node 24 and `npm ci` when installing dependencies. For substantive code, default to focused behavioral checks (e.g. `node --test tests/<relevant>.test.mjs`) and `npm run typecheck` as applicable. Run full `npm test` and `npm run build` for broad/shared changes, uncertain impact or required release checks; avoid redundant local runs when equivalent CI covers the same commit. Do not weaken required CI. No tests that merely mirror static UI. Instructions-only changes need text/path verification, not local app builds.

The user owns interactive/visual acceptance: target and fix suspects, no unsolicited browser suites, no ongoing permission inferred from a one-off check, no browser acceptance inferred from builds. The user owns project documentation; edit it or agent instructions only when requested.

Push completed work once to the active PR's existing branch; update that PR rather than creating another. Open a new PR only when the user explicitly requests one. If none is active and a new PR has not been authorized, prepare the change and ask before opening one. Report actual working scope, verification and private Cloudflare preview status.
After pushing a code change, hand it off immediately with its commit SHA and local preview instructions when available. Do not wait for GitHub CI, build checks or hosted preview deployment before reporting the implementation complete; report those checks as pending and let them continue asynchronously. Inspect their results later only when needed to diagnose a failure, confirm a requested hosted preview/release, or answer a status question. Never imply pending checks have passed. 

When explicitly instructed to open a new PR, branch from the latest master. Never inherit changes from an unmerged PR unless explicitly instructed to do so.
