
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
