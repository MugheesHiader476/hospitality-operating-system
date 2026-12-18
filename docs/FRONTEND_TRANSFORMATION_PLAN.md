# Frontend migration • P4–P11

## Preserve till speed

`POSPage.tsx` spans 1,744 lines. Characterize sign-in, role menus, session timeout, scroll/keyboard behavior, product refresh and printed output first. Extract under the existing root in this order.

| Source seam | Destination and contract |
| --- | --- |
| Helpers through line 204 and state at 205–308 | Typed DTO adapter, session shell and cart reducer. Remove casing guesses only after projection parity. Keep responsive focus and scroll behavior |
| Load, polling and identity at 309–551 | Setup/login views and session provider, explicit expiry clearing guest data. Avoid touching idle timer on background reads |
| Search and cart at 552–663 | Catalog grid, search controller, quantity controls and price-change review. Cancel or ignore stale results |
| Sale orchestration 664–804 | Quote, account details, payment review, command receipt recovery and print adapter. One key per intent, distinguish pending from failed |
| View markup and BillView from 805 onward | Navigation, order panel, modal focus controller and immutable receipt rendering. Preserve print CSS and window.print until native printer parity |

Replace one management screen at a time behind typed queries. Keep account and staff controls separate. Combine the backup actions duplicated across BackupScreen and SettingsScreen in a recovery console. Split ReportsScreen filters, totals, drilldown and export progress. Exclude filesystem paths and tax calculation rules from client contracts.

## Reuse filter

`pos-checkout-screen` imports button, input, badge, card, scroll-area and separator into the demonstration. Adapt these first plus dialogs, labels, tables and tabs. Validate Radix focus across desktop and web. Review day-picker time conversion, form errors, chart summaries and sanitized theme input. Sidebar has cookie and keyboard state. Use platform preferences, one toast mechanism and one copy each of the byte-matching mobile/toast hooks. Reconcile two global styles and React 18/19, Tailwind 3/4 peer differences via CSS variables and tested wrappers. Keep pnpm and npm builds separate until parity. Reinstate web build type errors. Exclude analytics until approved, dummy inventory, fake sale timers, client tax, placeholder assets and prototype brand.

## Interface plan

| Surface | Primary information and actions | Required exception |
| --- | --- | --- |
| Customer website and portal | Venue, menu, access details, party/time, options, proof, booking history, QR and queue | Hold countdown from server, conflict alternatives and explicit pending result |
| Management and owner | Branch filter, alerts, workload, floor summary, drilldown, scoped multi-branch comparisons | Synchronization age, excluded branches, no invented zeroes |
| Live vision | Granted tiles, camera health, time-aligned overlays, review and corrections | Expired grant hides media. Stale observation never indicates vacancy |
| Floor editor | Floor/zone layers, booths, seats, approved capacities/combinations, camera polygons, publish diff | Keyboard property grid, move controls, reject unsafe draft and version conflicts |
| Reception and waiting list | Arrival board, accessible alternatives, hold, offer, seating and transfer | Explain eligibility, override reason, consent and overstay |
| Waiter mobile | Assigned sessions, course entry, timers, assistance and delivery quantities | Pending edits, reassignment conflict, corrective action |
| Kitchen display | Station and course lanes, age, instructions, accepted, ready and collection counts | Late changes require acknowledgment, durable reconnect |
| Cashier | Open bills, retail quick sale, split, tender, change, approved reversals and reprint | Indeterminate result lookup before retry, print failure distinct from payment |
| Menu and ingredients | Scheduled price/recipe versions, modifiers, yields, physical stock, adjustments and waste | Incompatible unit, insufficient availability and stale quote |
| Staff and administration | Shift roster, zones, task escalation, roles, devices, entitlements and audit | Denied scope, MFA and grant expiry |
| Analytics and assistant | Timezone, metric definition, cited sources, estimates and coverage | Sparse data, stale tool or permission loss |
| Settings and recovery | Profile, tax, service, retention, archive stages and drill evidence | Maintenance lock, failed verification and approval required |

All surfaces need loading, empty, stale, offline, authorization failure, validation, retry and committed states. Virtualize long lists with accessible pagination, subscribe per visible branch, coalesce superseded render deltas and pause hidden video. Never drop durable actions. Measure key-to-render, event-to-screen and print latency on target devices. Test 320 px mobile, tablet, current 1024×768 minimum till and large KDS with touch, keyboard, screen reader, reduced motion and branch localization.

## Phase 4 execution

The [inventory](FRONTEND_SCREEN_INVENTORY.md) supersedes earlier plans for the desktop. The original React 18 renderer and guarded compatibility paths remain maintained. Token sharing precedes framework convergence. The [architecture](FRONTEND_ARCHITECTURE.md) separates the studio, desktop and future adapters. Remaining work includes counter hardware, physical keyboard and assistive technology trials, individual utility migration, larger datasets and eventual language coverage. Do not connect [future studies](FUTURE_HOSPITALITY_UI_SPECIFICATIONS.md) without their respective approved phase.
