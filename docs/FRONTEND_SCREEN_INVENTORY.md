# Screen inventory and migration record

All rows are implemented in the maintained Electron app. New surfaces use existing v1 reads and commands. The roles below describe typical use. Effective permissions and current scope always control access. See [paired captures](../../evidence/phase4/index.html) for actual surfaces and [component guidance](COMPONENT_REGISTRY.md) for shared behavior.

| Screen and code | Authorized work and dependencies | Earlier problem → implemented treatment |
| --- | --- | --- |
| Setup and sign-in • Access, POSPage | Uninitialized installation administrator setup, then public credential entry. Setup status, bootstrap, sessions and lockout responses | Plain forms, inconsistent emphasis → split folio, visible labels, password reveal, policy hint, error and expired status. |
| Workspace • Shell | Signed-in staff. Session status, scope choices, switch and logout | Fragmented chrome, no in-app context picker → active rail, branch clock, connection, business and outlet pair, account menu, guarded discard. |
| Overview | reports.view. Dashboard, recent invoices, net sales, collections, due amounts and stock exceptions | No dedicated destination → daily score, labeled bars and two searchable lists. No projected or occupancy data. |
| Checkout • POSPage, Catalogue | sales.create with catalogue access. Products, barcode search, settings, sale and reconciliation | Crowded discovery and payment below the fold → paged catalogue, F2 and Enter, independent ticket, editable quantity, removal, discount, tax, cash, exact tender and change. |
| Customer details and bill | Cashier with a partial tender. Customer identity or existing account reference in the sale command | Ambiguous missing amounts → explicit invalid tender, balance and account details, review and focus containment. |
| Receipt • Receipt, POSPage | Completing cashier. Authoritative response, last receipt and native print | Preview mixed with operations → sticky actions, receipt-only print, cashier and invoice identity. |
| Products • ProductsScreen | Product editors. Product, category and stock reads, create if granted, edit, activation, catalogue category if granted | Dense flat form → searchable records, preview, price and threshold fields, category disclosure and status. |
| Stock • StockScreen | stock.view, separately gated adjustment and edit. Stock, movements and product state | Click-only selection and dense costs → named selector, keyboard product buttons, reason, metrics, status and movement drawer. |
| Debts • DebtsScreen | accounts.view and accounts.repay. Account summaries and repayment | High-risk single submission → searchable account, due amount, explicit amount confirmation, lock and refresh. Invoice-level history lives in Reports. |
| Reports • ReportsScreen | reports.view. Daily, product, employee and sale ranges, sales.view for invoice history, reports.export for PDF | Long tables with weak hierarchy → range shortcuts, search, daily sort, readable totals, expandable trend, payment drawer and export feedback. |
| Backups • BackupScreen | backup.manage, separate reports.export. Create branch extract or local archive, workbook save dialog | Ambiguous recovery promises → separate checksum and recovery meanings, scoped labeling, progress and error feedback. |
| Settings • SettingsScreen | settings.manage and separately granted backup controls. Settings, export history and verification | Busy settings, restore risk → grouped identity, tax and policy, sample print, scoped verify and history. Only legacy staging can use existing recovery controls. |
| Users • UsersScreen | users.manage. Account list, create, roles, activation and unlock | Privilege changes lacked a distinct decision step → role selection, lock indicators and confirmation for access changes. |
| My Account • AccountScreen and Editor | Self. Password change, resolved config and preference write | Generic credentials → named password controls, policy guidance and API-mode language/time preferences. Appearance remains device-local. |
| Business • Administration | Owner. Organization read/update, property list/create/update, outlet list/create/update | Previously service-only → explicit business context, property grouping, zone, locale, status, searchable tables, confirmed edits. |
| Access • Administration | Owner. Membership listing/assignment/revocation, denials, permission list and custom role writes | Service-only rights → separate branch and business sections, protected assignments and grant checklist. No platform privileges. |
| Devices • Administration | device.manage. List, register and revoke metadata | Service-only → last-seen and revocation data, scoped editor. No stream or credential access. |
| Audit • Administration | audit.view. Bounded audit log | Service-only as a dedicated view → time, actor, action and entity, filter, sort and pagination. |

Legacy staging, privileged recovery and printed physical output were not visually certified. The Next sample checkout and the Windows application remain archival references. The studio is an isolated prototype. Future work is recorded [separately](FUTURE_HOSPITALITY_UI_SPECIFICATIONS.md).
