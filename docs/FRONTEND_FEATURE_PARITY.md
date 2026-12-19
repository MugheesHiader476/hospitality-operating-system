# Phase 7.5 feature parity inventory

The existing Phase 4 screen inventory in FRONTEND_SCREEN_INVENTORY.md lists the retail and administration screens, permissions and underlying capabilities. The migration shares the exact executable screen tree rather than maintaining separate copies. The same IPC operation names resolve through shared/rendererApi.ts and packages/contracts/renderer.ts into the typed route registry (packages/contracts/routes.ts and restaurant.ts), whose OpenAPI paths and permissions are the authoritative mapping. All existing renderer components remain available to the desktop.

| Screen / source | API families and permission gate | Browser migration and verification scope |
|---|---|---|
| Access, POSPage | AUTH_LOGIN, AUTH_SESSION_STATUS, AUTH_LOGOUT, SCOPE_SWITCH; public/self | Browser session restoration, cookie gateway, branch switch; operator-controlled bootstrap stays outside browser. |
| Shell and My Account | SCOPES, CONFIG, PREFERENCES, AUTH_CHANGE_PASSWORD; self | Same navigation and responsive CSS, real-time status, theme; permission-filtered destinations. |
| Overview | REPORTS_DASHBOARD; reports.view | Shared real-data dashboard and SYNC event snapshot. |
| Checkout, Catalogue, Receipt | PRODUCTS_GET_ALL/SEARCH, SETTINGS_GET_ALL, SALES_COMPLETE and history; sales.create/products.view | Shared retail checkout, review, tender, receipt and browser printing. Native cash drawer/scanner behavior needs hardware. No fiscal/payment provider expansion. |
| Products | PRODUCTS_CREATE/UPDATE/ACTIVATE/DEACTIVATE, category commands; products.edit/create | Shared search/forms. |
| Stock | STOCK_GET_PRODUCTS, STOCK_ADJUST, STOCK_HISTORY; stock.view/adjust | Shared inventory and movement history. |
| Debts | DEBTS_GET_ALL, DEBTS_RECORD_PAYMENT; accounts.view/repay | Shared account balances and cash repayment. |
| Reports | REPORTS_DAILY/PRODUCTS/CASHIERS, SALES_GET_RANGE, SALES_VOID, REPORTS_EXPORT_PDF; reports.view/export and sales.void | Shared reports, history, authorized void, browser PDF download. |
| Backups, Settings | BACKUP_CREATE/HISTORY/VERIFY, REPORTS_EXPORT_EXCEL, SETTINGS_SET; backup.manage/settings.manage | Branch export and checksum, browser workbook download; native restore remains maintenance-only. |
| Users | USERS_GET_ALL/CREATE/UPDATE/UNLOCK, ROLES_GET_ALL; users.manage | Shared permission-controlled management. |
| Business | TENANT_INFO/EDIT, PROPERTIES_LIST/ADD/EDIT, BRANCH_LIST/ADD/EDIT; branch.manage/tenant.manage | Shared scoped property/branch commands. |
| Access | MEMBERSHIPS, MEMBERSHIP_SET, ACCESS_ROLES, ROLE_SAVE, PERMISSIONS; membership.manage/role.assign | Shared roles and access editing. |
| Devices, Audit | DEVICES, DEVICE_ADD/REVOKE, AUDIT_GET_LOGS; device.manage/audit.view | Shared device metadata and audit history. No camera access. |
| Service floor | REST_ROOM, REST_SESSION_*, REST_ORDER_*, REST_DELIVERY, REST_DELIVERY_CORRECT, REST_BILL_*, REST_PAYMENT, REST_CLEAN; restaurant.view with action-level grants | Dine-in/takeaway, cart/modifiers, parties, transfers, order lifecycle, kitchen delivery, split/partial cash bill, departure and cleaning. REST invalidations. |
| Kitchen | REST_KITCHEN, REST_KITCHEN_STEP; kitchen.work | Station and ticket timing/state, per-item acceptance/preparation/readiness; collection and service remain separate. REST invalidations. |
| Menu | REST_MENU, REST_MENU_SAVE, REST_CATEGORY_SAVE, REST_ITEM_SAVE, REST_GROUP_SAVE, REST_OPTION_SAVE, REST_RECIPE_SAVE; menu.manage/recipe.manage | Shared categories, items, modifiers, current ingredients/recipe inputs. REST invalidations. |
| Ingredients | REST_STOCK, REST_INGREDIENT_SAVE, REST_STOCK_MOVE, REST_WASTE; ingredient.manage | Units and purchase conversion, costs, receipt/adjustment/waste, low-stock and movement history. REST invalidations. |
| Restaurant | REST_CONFIG, REST_CONFIGURE, REST_TABLE_SAVE, REST_REPORT; restaurant.configure/report | Shared table setup, station/configuration and actual analytics. REST invalidations. |
| Floor plan | REST_TWIN, REST_FLOOR_SAVE, REST_ZONE_SAVE, REST_TABLE_SAVE, REST_COMBINATION_SAVE, REST_ADJACENCY_SAVE, REST_LAYOUT_DRAFT/PUBLISH/VERSIONS/RESTORE, REST_TABLE_SERVICE, REST_CLEAN; restaurant.view/layout.edit/publish | SVG floor editor, placement, pan via scrolling, zoom, selection, numeric geometry, undo, redo, snap, alignment, draft validation and publishing/history; explicit floor/zone/table configuration, approved combination and adjacency forms. Staff-recorded occupancy dimensions and unavailable independent physical observation. REST invalidations. |
| Reservations | REST_RESERVATIONS, REST_AVAILABILITY, REST_RESERVATION_*, REST_WAITLIST_*, REST_BOOKING_*, REST_HOURS_SAVE, REST_CALENDAR_SAVE; reservation.view/manage/configure | Shared day sheet/timeline, availability, holds, confirm, modify, check-in, seat, cancel, no-show, waitlist offer/accept/end and policy. REST invalidations. |
| Guest booking | REST_GUEST_AVAILABILITY/HOLD/CONFIRM/LOOKUP/CANCEL/WAITLIST; booking.channel only | Shared responsive private reference booking flow for the signed-in restricted channel; public anonymous gateway and guest modification endpoint are absent. |
| Hardware and legacy | Desktop-local BACKUP_RESTORE, BACKUP_RESTORE_FROM_FILE, PRODUCT_BACKUP_READ; maintenance | Electron retains native capability. Browser unavailable, intentionally no local filesystem authority. |

All screens inherit dark/light themes, keyboard focus, accessible labels, loading/error and empty states. Existing desktop rendering tests remain preserved. Browser coverage and status are recorded separately in PHASE7_5_CHECKS.json and PHASE7_5_EXECUTION.md. Shared desktop source is implementation evidence; browser runtime status must be established by actual checks.

## Unimplemented or incomplete capabilities

Payment methods beyond existing cash, new fiscal tax policy, refunds outside existing authorization/void semantics, anonymous external booking, guest self-rescheduling, new notification providers, hotel PMS, new AI metrics, camera input, building hierarchy beyond branch floors, API-only guest retention/erasure and table maintenance blocks, physical hardware certification, cloud failover and commercial licensing are not implemented here. Backend or owner-approved contracts are required for new capabilities. Existing table count represents staff-recorded party size and is never presented as camera detection. The browser has no separate authoritative stock, sales or booking records.

## Verification classification

| Capability | Browser status | Other evidence |
|---|---|---|
| Authentication, refresh, session expiry, logout, branch switching and role-filtered shell | Implemented and verified | Backend tenant and API regression, desktop API UI. |
| Overview and report/management read surfaces | Implemented and verified for render and read | Screenshots, backend projection tests. |
| Retail product selection, cash checkout, receipt rendering, sales PDF and workbook | Implemented and verified | Browser sale and actual downloaded PDF; desktop print and export tests. |
| Retail product/stock/debt/user/settings and organization writes | Implemented, partly verified in browser | Shared components rendered; existing Electron and API suites exercise mutations. |
| Restaurant menu/ingredients and recipes | Implemented, partly verified in browser | Shared screens, browser management/movement coverage, backend stock and recipe version tests. Modifier option update needs a permission-safe management read contract that includes the current ingredient association. |
| Service floor, order composition, kitchen stages, collection, delivery, billing, departure and cleaning | Implemented and verified for main flow | Browser lifecycle, backend concurrency, inventory and payment invariants. |
| Table transfer, two-item order, split bills and partial cash settlement | Implemented and verified in browser | Real browser test and backend integrity suite. |
| Alternate order modifications, cancellation and waiter reassignment | Implemented where present in shared renderer, partially verified | Backend suite tests invariants; waiter reassignment command remains API-only. |
| Digital twin floor creation, zones, physical table details, approved combinations, adjacency, draft validation, publishing, monitoring | Implemented and verified | Real browser configuration and availability selection, backend layout invariants and history. |
| Layout version restore, drag, multi-select, alignment, geometry validation variations, large layouts | Implemented, partially verified | Shared SVG editor, backend version/geometry regression. |
| Reservation creation, availability, branch-local modification, cancellation, waitlist join/departure | Implemented and verified | Real browser; all 50 backend reservation scenarios passed. |
| Reservation check-in, no-show, waitlist offers/expiry/seating, concurrent reservation conflicts | Implemented, partially verified | Backend tests pass, detailed browser lifecycle coverage remains incomplete. |
| Guest booking channel with hold, confirmation, private reference lookup/cancel | Implemented and verified | Restricted channel browser flow and backend abuse/isolation checks. |
| Anonymous public channel, guest self-reschedule, new payment providers and external notifications | Not implemented | Separate gateway and domain/provider contracts needed. |
| Guest retention, erasure, maintenance blocks | API implemented and verified, frontend not implemented | Existing hardening and reservation suites; retention owner policy remains open. |
| Native recovery and hardware | Not applicable in browser, desktop software verified | Existing guarded packaging and UI tests; physical printer/scanner/cash drawer checks pending. |
| AI/camera, cloud licensing, actual site deployment | Not implemented / requires owner authorization | Architecture contracts only. |
