# Floor plan editor (Phase 6)

Implementation: `src/features/restaurant/Twin.tsx` (`LayoutEditor`, `LiveFloor`). Status: implemented and built; **not verified in a running Electron window** (host chrome-sandbox blocker).

Controls: add registered table / 11 element types; drag (pointer) and shift-multi-select; arrow nudge by grid (Shift ×5); R / Shift+R rotate ±15°; Delete; Ctrl+D duplicate; Ctrl+Z / Ctrl+Y (50 steps); zoom; grid snap; align left/top; distribute horizontally; numeric inspector (centre, size, rotation); geometry-source selector; approved-overlap flag; server validation issues inline; save draft (optimistic revision, 409 on stale); publish (blocked while issues exist); version list with restore-as-new-version confirmation.

## Editor
- SVG renderer, chosen over React Konva: no new dependency, no CSP change, and accessible DOM nodes.
- Everything that can be done by pointer has a keyboard or list alternative: checkbox element list, numeric inspector, arrow nudge, R rotate, Delete, Ctrl+D, Ctrl+Z/Y.
- Server-side validation is authoritative. The client only displays the returned issues.
