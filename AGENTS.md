# Omnium V2

Identify the task's system and check its active open/unmerged PR before choosing a branch. Work from that PR's latest head, not stale `master`. Never use an unrelated active PR merely because it is open; If multiple system PRs are plausible, inspect their scope and choose autonomously; ask only when the intended implementation or integration target is genuinely ambiguous and consequential. If none is active, use current `master` as the baseline. V1 is obsolete; retrieve specific useful implementations from `archive/v1` or `v1-final`, not its architecture or instructions wholesale. Consult README.md for relevant intent/setup; verify current behavior and commands against code, package.json and workflows.

## System-based development

Every newly authored commit has a permanent system home; PRs are temporary development cycles for that system. Start with `.agents/systems/registry.json` and `node scripts/system-history.mjs list`.

- For every task, autonomously infer the canonical owning system from the request, existing code and system registry; the user never needs to name, select, or approve a system. Identify ownership by intent and responsibility, not just file paths. Reuse or create the system yourself, even when the request does not mention systems. Read its chronological history with `node scripts/system-history.mjs history <system-id>` (fetch relevant refs first), and find open/closed PRs labeled `system:<system-id>`. Read relevant predecessor diffs, decisions and instructions, not unrelated history.
- Reuse an existing system ID; if no existing system owns the change, add a stable lowercase kebab-case ID and concise scope/owner description to the registry in the first commit for that system. Do not invent a category per feature, PR, or bug. Avoid duplicate/overlapping categories.
- Every new authored commit, including tests/docs/reverts, must have a Git message trailer `System: <system-id>` after a blank line. The first trailer is primary; repeat the trailer for genuinely affected secondary systems. Split unrelated changes into distinct commits. Never leave a commit unclassified. For generated PR merge commits, the merged PR's system labels and original classified commits supply their association.
- Add matching GitHub `system:<system-id>` labels to the PR (create missing labels as needed). Normally one primary system per PR; cross-system integration and already-open mixed PRs may carry multiple labels. Retain the same system ID and label for successor PRs, but branch independent successor work from latest master after merge. Existing PR authorization and delivery rules still apply. Preserve individual classified commits when merging (merge commit, not squash/rebase); do not rewrite existing SHAs merely to classify.
- Before pushing, run `node scripts/system-history.mjs check <new-commit-range>` against the authored commits being delivered; resolve any unknown or missing classifications. The history command dynamically groups commit trailers from local reachable refs, including merged work. PR #126's existing commits are seeded by original SHA in `.agents/systems/pr-126.tsv`; do not backfill older commits or manually append future classified commits to that seed.
- If a change establishes a consequential invariant or ownership rule not evident in code, update the relevant system scope or existing conditional instructions. Do not duplicate the chronological Git history into narrative documents.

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
- **hand the commit raw SHA (not as link for easy copy)** and local preview instructions. Never wait for CI, tests, builds or deployment. Report pending checks honestly and handle failures afterward.


- Add or extend synthetic compatibility fixtures only when a change alters the persisted data contract: adds/removes/renames serialized fields, changes a field's shape, meaning, default or normalization, changes load/save/migration behavior, or introduces a new persistence owner or storage slot. Ordinary UI controls, DOFs or options that use an already-covered generic persisted structure and unchanged serializer do not need a new fixture for each value. Reuse existing representative fixtures; add the smallest boundary case only when the changed contract is not already covered. For browser world JSON, extend `workspaceFixtures` in `tests/fixtures/workspace-compatibility.mjs`; for other storage, exercise that data owner's existing load/save functions. Never use private workspace data.
- PR CI already runs the bidirectional compatibility checker automatically. Do not run it manually after every commit; run locally only to diagnose a CI failure, when CI cannot run, or when explicitly requested. Include any necessary fixtures in the same coherent commit as the persistence change.

Use Node 24 and `npm ci` when installing dependencies. For substantive code, default to focused behavioral checks (e.g. `node --test tests/<relevant>.test.mjs`) and `npm run typecheck` as applicable. Run full `npm test` and `npm run build` for broad/shared changes, uncertain impact or required release checks; avoid redundant local runs when equivalent CI covers the same commit. Do not weaken required CI. No tests that merely mirror static UI. Instructions-only changes need text/path verification, not local app builds.

The user owns interactive/visual acceptance: target and fix suspects, no unsolicited browser suites, no ongoing permission inferred from a one-off check, no browser acceptance inferred from builds. The user owns project documentation; edit it or agent instructions only when requested.

Push completed work once to the active relevant system PR's existing branch; update that PR rather than creating another. Open a new PR only when the user explicitly requests one. If none is active and a new PR has not been authorized, prepare the change and ask before opening one. Report actual working scope, verification and private Cloudflare preview status.

When explicitly instructed to open a new PR, branch from the latest master. Never inherit changes from an unmerged PR unless explicitly instructed to do so.
