# DOF interaction invariants

Apply when touching Omnic creation, selected-object DOF menus, DOF parameters or their preview/edit lifecycle, even outside the composer.

- Omnic creation and selected-object DOF menus share the same `ObjectDegreeMenu` and existing `DegreeSetter` / `createDegreeHover` / `HoverPreviewScope` session. Trace the existing owners under `src/composer/runtime/` and both entry points; do not merely copy appearance.
- Once activated, ordinary free pointer movement adjusts the DOF without holding a mouse button or dragging a slider. Click accepts; Esc cancels and restores baseline; switching DOFs cancels the previous preview first. Pointer events must not become persistent edits until acceptance.
- Preserve explicit object-position click-to-arm and the manual Path exception.
- Count and new DOFs declare their writable parameter and inherit the same lifecycle; do not introduce separate interactions. For numeric/count or axis changes also read `.agents/math-and-axis.md`.
- Test free-pointer preview, acceptance, cancellation and handoff through the shared session. Trace both creation and selection entry points before claiming a UI change complete. Browser/visual acceptance remains user-owned.
