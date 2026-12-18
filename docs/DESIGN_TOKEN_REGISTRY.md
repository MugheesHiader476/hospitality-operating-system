# Design tokens • UX-01, UX-02, UX-04

Source of truth is [tokens.css](../pos-app/src/design/tokens.css). The order in each cell follows the names in the first column. Values are authored here. Light inherits undeclared defaults.

| CSS custom properties (omit leading double hyphen) | Dark | Light |
| --- | --- | --- |
| canvas, surface, raised, hover | #121210 #1c1c19 #262520 #333029 | #f5f2eb #fffefa #f2eee6 #eee8dc |
| text, secondary, muted | #f7f1e6 #d7d0c4 #b1aa9e | #211f1a #454139 #665f54 |
| line, control | #3b3932 #80796b | #dcd5c9 #8c8171 |
| ember, ink | #ff7845 #20150f | inherited |
| accent, tint, gold | #ff9369 #40281d #dbbc8c | #a4370a #ffe7d6 #795527 |
| success, info, warning | #92ddb0 #98d3ff #ffc76e | #15623d #175a81 #805000 |
| error, critical, focus, disabled | #ffa099 #ffb3ce #ffd095 #908878 | #a02a25 #9c1246 #963200 #756d60 |
| shadow | 0 20px 64px #0005 | 0 18px 56px #37260720 |

Use line for decorative separators, control for field edges, focus for a 3px outline offset 2px. Ember pairs with ink. Use accent for warm text. Offline aliases error, stale aliases muted, uncertain aliases warning. Future-only meanings map occupied to accent, available and kitchen-ready to success, reserved to gold, cleaning and camera-health to info, delayed to critical. Always add a label and provenance when applicable. An unknown or stale state cannot establish availability.

| System | Implementation |
| --- | --- |
| Type | Oswald 600 display, fluid H1 26–38px. DM Sans 15px at 1.45, 14px fields and tables, 21/17px section heads, tracked 11px metadata. Tabular numeric feature with system fallback. |
| Rhythm | s1–s6 and s8 are 4, 8, 12, 16, 20, 24 and 32px. Radii 5 and 8px. Default glyph 18px, primary target 44px, dense desktop controls 32–40px. |
| Grid | 208px navigation or 72px compact. Flexible catalogue and bounded cart, two-column overview, records with approximately 36% editor. 1240px compact rail, 1100px tighter grids, 900px menu and stacked checkout. Additional short-height rail rules at 820 and 760px. |
| Feedback | 130ms color response, 210ms entrance with cubic-bezier(.2,.7,.1,1), small vertical displacement. Reduced motion disables transitions and animation. No delay before submitting. |
| Theme | Dark default. Light and system selectable. Store only the appearance choice in localStorage. A system preference listener updates the resolved theme. The dedicated print tree uses black on white. |

[Foundation](../pos-app/src/design/foundation.css) defines type, focus and primitive styling. [Shell](../pos-app/src/design/shell.css) defines layouts. [Management](../pos-app/src/design/management.css) bridges older Tailwind utilities while screens migrate. Breakpoints are media queries because custom properties cannot serve as media conditions.
