
-- Apply only after migration 005 on the reviewed database.
GRANT EXECUTE ON FUNCTION pos_restaurant_staff() TO :"runtime";
GRANT SELECT, INSERT ON rest_settings,rest_tables,rest_menus,rest_categories,rest_stations,rest_items,
  rest_modifier_groups,rest_modifier_options,rest_ingredients,rest_recipes,rest_recipe_lines,
  rest_sessions,rest_assignments,rest_orders,rest_order_lines,rest_order_modifiers,rest_requirements,
  rest_movements,rest_tickets,rest_deliveries,rest_bills,rest_bill_lines TO :"runtime";
GRANT UPDATE ON rest_settings,rest_tables,rest_menus,rest_categories,rest_stations,rest_items,
  rest_modifier_groups,rest_modifier_options,rest_ingredients TO :"runtime";
GRANT UPDATE (guests,waiter_id,departed_at,closed_at) ON rest_sessions TO :"runtime";
GRANT UPDATE (ended_at) ON rest_assignments TO :"runtime";
GRANT UPDATE (submitted_at) ON rest_orders TO :"runtime";
GRANT UPDATE (status,accepted_at,started_at,ready_at,collected_at,served_at,cancelled_at,reason) ON rest_order_lines TO :"runtime";
GRANT UPDATE (state) ON rest_requirements TO :"runtime";
-- Restaurant bills accept several cash tenders; the settling tender records change on the sale.
-- Column-level only: never grant table-level UPDATE on the sales ledger.
GRANT UPDATE (changeamount) ON sales TO :"runtime";
-- Migration 006 digital twin. Published layout versions and their placements are append-only.
GRANT SELECT, INSERT ON rest_floors,rest_zones,rest_layouts,rest_layout_versions,rest_layout_tables,
  rest_combinations,rest_combination_tables,rest_adjacency TO :"runtime";
GRANT UPDATE ON rest_floors,rest_zones,rest_combinations TO :"runtime";
GRANT UPDATE (revision,document,updated_by,updated_at) ON rest_layouts TO :"runtime";
GRANT DELETE ON rest_combination_tables,rest_adjacency TO :"runtime";
GRANT UPDATE (kind,accessible,zone_id,notes) ON rest_tables TO :"runtime";
-- Migration 007 reservations. History and allocation decisions are append-only; claims are never deleted,
-- only deactivated or shortened, so the exclusion constraint remains the single source of table protection.
GRANT SELECT, INSERT ON rest_booking_policy,rest_hours,rest_calendar,rest_reservations,rest_claims,
  rest_reservation_history,rest_allocation_decisions,rest_waitlist,rest_waitlist_history TO :"runtime";
GRANT UPDATE ON rest_booking_policy TO :"runtime";
GRANT DELETE ON rest_hours,rest_calendar TO :"runtime";
GRANT UPDATE (closed,opens,closes,reason) ON rest_calendar TO :"runtime";
GRANT UPDATE (state,version,party,starts_at,ends_at,buffer_minutes,guest_name,contact_phone,contact_email,notes,occasion,accessible,
  zone_id,table_kind,combination_id,tables,session_id,hold_expires_at,policy_revision,confirmed_at,arrived_at,seated_at,completed_at,
  cancelled_at,no_show_at,reason) ON rest_reservations TO :"runtime";
GRANT UPDATE (active,during) ON rest_claims TO :"runtime";
GRANT UPDATE (state,reservation_id,offers,seated_at,ended_at,quote_min,quote_max) ON rest_waitlist TO :"runtime";
-- Migration 008 hardening. Channel guard counters are bounded: one row per principal and client; only the window and counts change, and stale rows are deleted.
GRANT SELECT, INSERT, DELETE ON rest_channel_guard TO :"runtime";
GRANT UPDATE (window_start,writes,failures) ON rest_channel_guard TO :"runtime";
-- Guest-data retention: policy rows are versioned, the erasure log is append-only and holds no personal data.
-- Anonymisation clears contact columns (already updatable) and the self-service token hash, and stamps anonymised_at.
GRANT SELECT, INSERT ON rest_guest_retention,rest_guest_erasures TO :"runtime";
GRANT UPDATE (revision,enabled,reservation_days,waitlist_days,approval,updated_by,updated_at) ON rest_guest_retention TO :"runtime";
GRANT UPDATE (token_hash,anonymised_at) ON rest_reservations TO :"runtime";
GRANT UPDATE (guest_name,contact_phone,notes,anonymised_at) ON rest_waitlist TO :"runtime";
