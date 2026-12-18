# Accessibility review • 16 December 2026

**Target** WCAG 2.2 AA for the implemented desktop. The [final observations](../../evidence/phase4/after/observations.json) contain 38 real Electron views in each of two themes. All 76 tagged axe-core 4.14.1 runs returned zero reported violations. The harness enabled wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa rule tags. It records violations only. Rules that need human judgment, incompletes and unvisited states cannot be inferred to pass.

## Corrections and direct checks

- Early checks found an accessible-name mismatch for the account summary and unfocusable scrolling table regions. Kept visible names, provided a menu title and made overflowing tables keyboard reachable. Dense forms now have explicit names. Stock selection has both a native select and named buttons.
- The compact rail initially crowded its brand and bottom actions. Adjusted density at short heights. The settlement review controls now remain in a sticky action row. Inspect [review](../../evidence/phase4/after/dark/review.png), [stock](../../evidence/phase4/after/light/stock.png) and [short checkout](../../evidence/phase4/after/checkout-1024.png).
- F2 focuses product search. Escape from partial entry cancels without posting a sale. The purchase dialog focuses within, makes the background inert, cycles Tab and Shift+Tab and restores prior focus on exit. The native drawer test verifies initial focus and Escape. Full tab order and every AT combination have not been independently exercised.
- Status text accompanies color, including active role, connection, stock, debt, revoked sessions and error outcomes. Charts include textual amounts. Core fields expose labels, password reveal has pressed state, table controls expose sorted state and the visible focus ring is 3px. Reduced-motion CSS disables animation and transitions. Forced-colors CSS restores outlines. Captures disable transitions for stability.
- At 200% zoom the checkout reflowed to a 640px CSS viewport with a 640px body. The seven width checks found no document, workspace or screen overflow. Dense records use their own scrollable region. 44px primary controls and coarse-pointer rules coexist with smaller desktop icons and buttons. Check physical targets on final hardware.

## Contrast samples

Computed from the token RGB values with linearized sRGB relative luminance and the 0.05 offset. Values are ratios to surface except primary text against ember.

| Sample | Dark | Light |
| --- | ---: | ---: |
| Text | 15.19 | 16.31 |
| Muted | 7.41 | 6.25 |
| Accent | 7.83 | 6.65 |
| Error | 8.74 | 7.29 |
| Success | 10.73 | 7.31 |
| Control edge | 3.96 | 3.79 |
| Focus | 11.96 | 7.56 |
| Primary action text | 6.83 | 6.83 |

These samples exclude blended hover states and disabled controls. The line token is for decorative divisions. Retest contrast at adjacent backgrounds on real displays. Remaining checks include screen-reader announcements, magnifier interaction, touch and scanner use, high contrast and motion preferences on physical systems, long localized names, printer output and complete keyboard traversal. No universal compliance claim.
