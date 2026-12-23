# Omnium V2

Identify the task's system and check its active open/unmerged PR before choosing a branch. Work from that PR's latest head, not stale `master`. Never use an unrelated active PR merely because it is open; if multiple system PRs are plausible, inspect their scope and choose autonomously; ask only when the intended implementation or integration target is genuinely ambiguous and consequential. If none is active, use current `master` as the baseline. V1 is obsolete; retrieve specific useful implementations from `archive/v1` or `v1-final`, not its architecture or instructions wholesale. Consult README.md for relevant intent/setup; verify current behavior and commands against code, package.json and workflows.

## Immediate execution protocol

- Treat "go", "do", "fix", "proceed" and equivalent short confirmations as explicit authorization to execute the previously discussed task.
- Begin actual tool-based work immediately in the same response, starting with the mandatory system classification and context retrieval below.
- Do not respond with another plan, confirmation request, promise to act, or workflow-switch button when the necessary tools are already available.
- Continue through implementation, verification, commit and push without requiring additional messages, subject to the existing system, approval and PR rules.
- Ask questions only when a consequential ambiguity or genuine blocker prevents execution.
- Never end a response merely acknowledging an authorized task. Deliver the result or report a concrete blocker.

## System-based execution protocol (mandatory, in this order)

**Hard gate for every development task, including follow-ups in existing chats:** Refresh and read `AGENTS.md` and the registry from the current relevant PR head before implementation. Do not rely on cached instructions or a stale checkout. Determine the system ID and parent issue first, even for one-line fixes, urgent changes, rollbacks and instructions-only tasks.

1. **Classify first.** Immediately upon receiving a development task, read `.agents/systems/registry.json` and identify its canonical owning system by intent/responsibility, not only file paths. Do this before implementation, edits or branch selection. The user never names or approves routine classifications. If no existing category fits, autonomously create a stable lowercase kebab-case ID, a concise scope/owner description and one permanent GitHub issue titled `System: <id>` with labels `system:<id>` and `system-parent`; record its issue number in the registry and link it in `.agents/systems/README.md`. Avoid overlapping categories and category-per-feature/PR/bug.
2. **Retrieve context and choose the PR.** Open the system's permanent parent issue and read relevant predecessor commits, decisions and instructions. Use `node scripts/system-history.mjs history <system-id>` (fetch relevant refs first) and find matching open/closed PRs labeled `system:<id>`. Reuse the relevant active PR; otherwise use current master, respecting existing PR authorization. The same parent survives all successor PRs. Do not mix unrelated work.
3. **Execute the actual task.** Only after classification and context retrieval, implement and verify the requested change. Split unrelated changes into separate commits. Update consequential ownership/invariants in relevant instructions if needed.
4. **Commit gate — never create or push an unclassified commit.** Before invoking ANY commit-writing tool, confirm its exact message ends with a blank line followed by `System: <registered-id>` (first trailer primary; repeat for genuine secondary systems). Example: `git commit -m "Describe change" -m "System: sliders"`. Include the same trailer in GitHub API commit messages; use create-tree/create-commit then update-ref, not a direct file-writing API that pushes before validation. Inspect the resulting commit's actual message and run `node scripts/system-history.mjs check <new-commit-range>` before push. With API-only tools, fetch the created commit object and verify its actual trailers against the current registry before update-ref. Missing/invalid trailer is a blocker: amend/recreate the unpublished commit before push. Retrospective issue comments, PR labels and seed entries NEVER substitute for trailers. Do not rewrite an already-pushed SHA; report an accidental violation and reconcile it explicitly. Add corresponding `system:<id>` PR labels. Preserve individual commit SHAs on merge (merge commit, not squash/rebase). For generated PR merge commits, use the associated PR's systems.
5. **Publish every commit under its parent.** After a successful push, publish each newly delivered commit's exact SHA link, authored date/time, subject and PR link on its registered system parent issue, including secondary parents when applicable. Append chronological comments (one batch per parent if appropriate); inspect existing entries to avoid duplicates and verify each SHA appears under every assigned parent. This also applies to the indexing/workflow commits themselves and generated merge commits when performing a merge. Never close the system parent when a PR merges. Do not create another parent for a system that already has one. If parent publication fails, report it and retry/reconcile; do not claim indexing is complete. Return the SHA/local preview immediately on push without waiting for CI. Parent issue maintenance does not require another Git commit.

Only persistent system parent issues receive `system-parent`; never apply it to ordinary bug/feature issues or PRs. Ordinary issues may use the relevant `system:<id>` label without `system-parent`.

The user-facing library is `.agents/systems/README.md`; each linked issue is the persistent parent containing its chronological commit list. Git trailers plus the PR #126 historical seed remain the machine-readable source for validation and recovery. The seed includes the already-pushed d0263d8 exception; do not append future authored commits as a substitute for a trailer or backfill older PRs. Each commit belongs to one primary system and optionally secondary systems, not to an isolated category of its own.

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
