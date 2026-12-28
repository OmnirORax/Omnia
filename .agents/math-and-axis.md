# Canonical math dial and axis wheel

Apply to all count-based value selection and direction/axis selection, including counts, subdivisions, fractions, increments, placement/movement/rotation snap values and symmetry refinement.

- Inherit the existing shared mathematical dial and value/preview/commit lifecycle (see `src/ui/operationMathDial.tsx` and composer runtime UI). Numeric keyboard input and visual controls address one parameter owner; no separate digit handlers or independent /2 and ×2 setters. Consolidate local implementations when bringing an operation into the shared system.
- Direction/axis selection inherits the composer's existing axis-wheel presentation AND behavior (see `src/composer/runtime/ui/`); implement only operation-specific deltas. Do not recreate the wheel or merely copy appearance.
- Preserve existing arithmetic and interactions unless explicitly changed by the user. Resolve ambiguous number meanings or interaction choices before changing them globally.
- Default to the base value setter. Halving/doubling operate on a frozen, received starting value using powers of two. Integer-valued consumers refuse fractional results; fractional snap consumers may refine further.
- Show the applicable maximum; rejected edits use the shared system-message route. Grow/retract number rings from committed marks; no manual ring-count or clear buttons.
- Shift after operation activation opens the shared math-dial parameter editor; ordinary activation uses the default setting. No separate halving/doubling controls per operation.
- Keep the final confirmed numerical configuration under the cursor for the owning operation, separate from unconfirmed previews; clear it when that owner ends.
- If editing DOF previews or parameters, also read `.agents/dof.md`.
