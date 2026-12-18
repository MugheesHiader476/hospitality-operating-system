# Restaurant domain (Phase 5, as implemented)

The source of truth is `pos-app/packages/restaurant/*`, `packages/contracts/restaurant.ts` and `packages/database/v5.ts`. The tables below are generated from that code. Evidence: [PHASE5_EXECUTION.md](PHASE5_EXECUTION.md).

## State machines
**Order line** (`rest_order_lines.status`), with one row per unit:
`draft →(submit) queued →(kitchen) accepted → preparing → ready →(waiter) collected → served`. `cancelled` can be reached from draft, queued, accepted, preparing or ready, and requires `order.cancel` and a reason. A correction moves `served → collected` only while the line is unbilled, and requires `delivery.correct`.

**Ingredient requirement** (`rest_requirements.state`, per line × ingredient):
`draft →(order submit) reserved →(kitchen "preparing") consumed`. A cancel from queued or accepted moves reserved to `released`. A cancel from preparing or ready keeps the requirement consumed and adds a `prepared_waste` movement, never a restock. **The authoritative consumption event is preparation start.** A unique `(line, ingredient, kind)` movement index makes double deduction impossible.

**Dining session** (`rest_sessions`): opened → (seated by an open `rest_assignments` row) → departed (`departed_at`, which requires every line served or cancelled; it ends the assignment and makes the table dirty) → closed (`closed_at`, which requires every non-cancelled line on a Completed sale). Payment, departure and closure are separate facts.

**Table readiness** (`rest_tables.readiness`): `ready → dirty` (departure or transfer) `→ cleaning → ready`. Ready is refused while the last session at the table has departed but is not closed. Occupancy is derived from an open assignment, not stored, and `active=false` takes the table out of service. Partial unique indexes allow one open assignment per table and one per session.

**Bill**: an issue creates a `sales` row (Pending, or Completed when net is 0), `saleitems` linked by `restaurant_line_id`, and `rest_bill_lines` with `UNIQUE(line_id)`. Each payment inserts into `payments` and adds to `paidamount`. The settling tender records change, and the status becomes Completed when the due amount reaches 0. Restaurant sales cannot be voided through the retail void path.

## Financial invariants (tested)
- Money is stored in integer minor units in `rest_*`, and the existing `sales`/`payments` ledger is reused (no second ledger).
- Line price = item price + modifier charges, snapshotted at entry. Later menu or recipe changes never alter it.
- Discount and tax are allocated across lines by largest remainder, so the line sum equals the bill total exactly. The discount cap comes from the cashier/admin policy.
- Revenue is recorded when the bill is issued (Pending sale). Cash is collected per payment. A sale is finalized at Completed. Open orders and unpaid bills are never counted as collected.
- Reconciliation: no Pending sale with `paid − change ≥ net`; every Completed sale has `paid − change = net`; payments sum to `paid − change`; no line is billed twice.
- Not implemented (needs a policy decision): service charge, amount-based or equal splits, refunds, card payments.

## Relations (22, all with tenant_id+branch_id composite keys and RLS policy `scoped`)

rest_settings, rest_tables, rest_menus, rest_categories, rest_stations, rest_items, rest_modifier_groups, rest_ingredients, rest_modifier_options, rest_recipes, rest_recipe_lines, rest_sessions, rest_assignments, rest_orders, rest_order_lines, rest_order_modifiers, rest_requirements, rest_movements, rest_tickets, rest_deliveries, rest_bills, rest_bill_lines

Plus `saleitems.restaurant_line_id` (nullable FK, exactly one of productid or restaurant_line_id). Totals after v5: 52 public tables, 41 with RLS.

## API (38 operations, base `/v1/branches/local/restaurant`)

| Operation | Method | Path | Grant | Idempotent write |
| --- | --- | --- | --- | --- |
| REST_CONFIG | GET | …/settings | restaurant.view | no |
| REST_CONFIGURE | PUT | …/settings | restaurant.configure | yes |
| REST_MENU | GET | …/menus | restaurant.view | no |
| REST_MENU_SAVE | PUT | …/menus | menu.manage | yes |
| REST_CATEGORY_SAVE | PUT | …/categories | menu.manage | yes |
| REST_ITEM_SAVE | PUT | …/items | menu.manage | yes |
| REST_GROUP_SAVE | PUT | …/modifier-groups | menu.manage | yes |
| REST_OPTION_SAVE | PUT | …/modifier-options | menu.manage | yes |
| REST_STATION_SAVE | PUT | …/stations | restaurant.configure | yes |
| REST_STOCK | GET | …/ingredients | ingredient.manage | no |
| REST_INGREDIENT_SAVE | PUT | …/ingredients | ingredient.manage | yes |
| REST_STOCK_MOVE | POST | …/ingredient-movements | ingredient.adjust | yes |
| REST_WASTE | POST | …/waste | ingredient.waste | yes |
| REST_RECIPE | GET | …/items/:id/recipes | recipe.manage | no |
| REST_RECIPE_SAVE | POST | …/recipes | recipe.manage | yes |
| REST_ROOM | GET | …/room | restaurant.view | no |
| REST_TABLE_SAVE | PUT | …/tables | restaurant.configure | yes |
| REST_CLEAN | POST | …/tables/:id/cleaning | dining.clean | yes |
| REST_SESSION_OPEN | POST | …/sessions | dining.manage | yes |
| REST_SESSION_SEAT | POST | …/sessions/:id/seating | dining.manage | yes |
| REST_SESSION_ASSIGN | POST | …/sessions/:id/assignment | dining.manage | yes |
| REST_SERVICE | POST | …/sessions/:id/service | order.write | yes |
| REST_SESSION_DEPART | POST | …/sessions/:id/departure | dining.manage | yes |
| REST_SESSION_CLOSE | POST | …/sessions/:id/close | dining.manage | yes |
| REST_ORDERS | GET | …/sessions/:id/orders | restaurant.view | no |
| REST_ORDER_CREATE | POST | …/orders | order.write | yes |
| REST_ORDER_ADD | POST | …/orders/:id/items | order.write | yes |
| REST_ORDER_SUBMIT | POST | …/orders/:id/submit | order.write | yes |
| REST_ITEM_CANCEL | POST | …/order-items/:id/cancel | order.cancel | yes |
| REST_KITCHEN | GET | …/kitchen | kitchen.work | no |
| REST_KITCHEN_STEP | POST | …/kitchen/items/:id/state | kitchen.work | yes |
| REST_DELIVERY | POST | …/order-items/:id/delivery | delivery.confirm | yes |
| REST_DELIVERY_CORRECT | POST | …/order-items/:id/delivery-correction | delivery.correct | yes |
| REST_BILLS | GET | …/sessions/:id/bills | restaurant.view | no |
| REST_BILL_QUOTE | POST | …/sessions/:id/bill-quote | bill.issue | no |
| REST_BILL_ISSUE | POST | …/sessions/:id/bills | bill.issue | yes |
| REST_PAYMENT | POST | …/bills/:id/payments | bill.pay | yes |
| REST_REPORT | GET | …/report | restaurant.report | no |

## Events (41 outbox kinds, topic `restaurant`; the WebSocket projection omits payload and entity id)

restaurant.settings_updated, restaurant.menu_saved, restaurant.category_saved, restaurant.item_saved, restaurant.modifier_group_saved, restaurant.modifier_saved, restaurant.station_saved, restaurant.ingredient_saved, restaurant.recipe_version_created, restaurant.inventory_received, restaurant.inventory_adjusted, restaurant.inventory_reserved, restaurant.inventory_consumed, restaurant.inventory_released, restaurant.waste_recorded, restaurant.table_saved, restaurant.table_assigned, restaurant.table_vacated, restaurant.table_cleaning, restaurant.table_ready, restaurant.session_opened, restaurant.session_departed, restaurant.session_closed, restaurant.waiter_assigned, restaurant.assistance_logged, restaurant.bill_requested, restaurant.order_created, restaurant.order_item_added, restaurant.order_submitted, restaurant.order_item_cancelled, restaurant.ticket_created, restaurant.kitchen_accepted, restaurant.kitchen_preparing, restaurant.kitchen_ready, restaurant.item_collected, restaurant.item_served, restaurant.delivery_corrected, restaurant.bill_issued, restaurant.bill_split, restaurant.payment_recorded, restaurant.bill_settled

## Phase 6 and Phase 7 additions (17 Dec 2026)
- **Phase 6 (schema v6, commit 017b44a)**:
  - 10 operations and 9 event kinds.
  - Floors, zones, versioned layouts, combinations and adjacency.
  - See DIGITAL_TWIN_ARCHITECTURE.md, SPATIAL_DATA_MODEL.md, TABLE_STATE_MACHINES.md, TABLE_COMBINATION_RULES.md and FLOOR_PLAN_EDITOR.md.
- **Phase 7 (schema v7, commit e98f1dc)**:
  - 26 operations, 26 IPC mappings and 16 event kinds.
  - 9 tables: policy, hours, calendar, reservations, claims (with exclusion constraint), reservation history, allocation decisions, waitlist and waitlist history.
  - See RESERVATION_ENGINE.md, RESERVATION_STATE_MACHINES.md, AVAILABILITY_CALCULATION.md, TABLE_ALLOCATION_ENGINE.md, WAITLIST_ENGINE.md and BOOKING_CONCURRENCY_INVARIANTS.md.
- **Totals after Phase 7**:
  - 74 restaurant API operations (38 + 10 + 26) and 74 restaurant IPC mappings.
  - 66 restaurant event kinds (41 + 9 + 16).
  - All 149 OpenAPI operations and 143 IPC registry entries.
  - The isolated restore covers 69 relations, with 58 RLS tables expected.
- **Dining integration**:
  - Seating a reservation opens a Phase 5 session and assignment in the same transaction.
  - Departure completes the reservation and releases its claims.
  - Walk-in seating, table deactivation, capacity reduction and layout publication all respect future claims.
