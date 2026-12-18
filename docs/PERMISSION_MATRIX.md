# Authorization contract • RBAC-01/02, SEC-01–06

Default deny. Each cell lists the maximum proposed base scope. Omitted rights require explicit additional grants within delegated limits. Validate active principal, membership, device, shift/assignment where required, resource ownership and branch on every transport, query, export, job and stream. Entitlements limit features without granting access. Separate tenant operator, business actor and system identities.

| Actor | Base capabilities | Restriction or extra approval |
| --- | --- | --- |
| Platform administrator | Tenant provisioning, plan lifecycle and health | No routine business data. Time-bound break-glass with reason, approver and audit |
| Owner | Tenant policy, subscriptions, delegated grants, approved branch comparisons | No inherent video, recovery keys or direct ledger edit |
| Branch manager | Branch layout publish, staffing, policies, reports and exception review | Separate export, video, refund and void grants with step-up |
| Supervisor | Shift assignments, service corrections, queue overrides with reason | No role administration or settlement reversal by default |
| Reception | Necessary contacts, reservations, queue, arrival, seat and move | Own branch only, no bulk exports or costs |
| Waiter | Assigned sessions, order submission, tasks, service and quantity delivery | No KDS preparation or financial completion |
| Kitchen staff | Assigned station tickets and prep/ready transitions | Minimum instructions and allergy details only |
| Kitchen manager | Station configuration, recipes and approved consumption/waste | Cost access and manual corrections separately delegated |
| Cashier | Catalog without costs, bill split, tender and own receipts | No void, refund, customer lists or stock adjustment by default |
| Inventory clerk | Approved deliveries, counts and signed movements | Price setting and large adjustments need delegated approval |
| Cleaner | Assigned reset tasks, cleaning completion | Readiness requires explicit clearance grant, no guest detail |
| Technical administrator | Device enrollment, health, backup job status | No automatic raw stream or restore. Separate recovery operator and independent approver |
| Customer | Published menu/availability and own booking, queue, request or bill through purpose-limited proof | No internal IDs beyond own resources, other guests, staff records or streams |
| Edge / provider | Enrolled evidence and health, or assigned signed callbacks | No arbitrary domain commands or direct DB grants |
| Assistant / worker | Caller-filtered typed read views, or named job purpose and branch | No ambient owner privileges. Enforce redaction again before output |

Use secure HttpOnly SameSite cookies with CSRF and origin checks on web. Rotate opaque identifiers on sign-in and elevation. Store only token hashes, enforce idle and absolute expiry plus auth-version invalidation. Desktop main holds device-bound credentials via OS keystore, renderer receives narrow methods. Require privileged MFA and recovery controls. Throttle by subject, network, device and operation with bounded sizes and audit. See [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Migration grants existing Admin a reviewed legacy branch bundle, Cashier only validated retail needs. No automatic platform access. Test each row against same role in another scope, reused connection, revoked device, expired proof, unauthorized fields and direct object references. Record decision, actor, purpose, resource, branch, outcome and time with no token content.

## P2 local grants

The [policy](../pos-app/packages/permissions/policy.ts) and [operation schemas](../pos-app/packages/contracts/routes.ts) implement a two-role subset. Authenticated Cashiers may manage their session and password, read the projected catalog and public shop settings, submit a sale and read their own sales or command outcomes. Admin adds costs, cross-cashier sales, catalog changes, stock, accounts, voids, reports and exports, users and roles, settings changes, audit, diagnostics and archive management. Even Admin cannot remotely restore or read raw snapshot files. Clients cannot assert role, actor or another scope. The device label is informational.

Opaque 32-byte random tokens are held in main-process memory. PostgreSQL stores only digests. Idle expiry follows the validated session policy at login, with a twelve-hour deadline. Session polling, passive sync and WebSocket checks do not renew idle expiry. Revalidate account status, role and authentication version. Logout revokes one session. Password or account changes invalidate prior versions. No web login is enabled. A future browser flow needs trusted origins, Secure HttpOnly SameSite cookies and CSRF defenses before activation.

## Effective v4 permissions

See [the executable policy](../pos-app/packages/permissions/policy.ts) and [operation registry](API_CONTRACTS.md). An active membership in the selected branch is mandatory even for a business owner. Resolve grants on each authenticated call. Grant names are literal.

| Scope | Permission set | Assignment |
|---|---|---|
| Installation | `bootstrap` | Controlled secret for provisioning only. No platform role available for delegation. |
| Business | `tenant.manage`, `branch.manage`, `role.assign` | Owner only. Branch management includes properties. |
| Selected outlet administration | `membership.manage`, `users.manage` | Owner only. Assignment never changes another business's grant. |
| Self | `self` | Active assignment, including own preferences and allowed scope selection |
| POS | `products.view`, `settings.view`, `sales.create`, `sales.view` | Cashier defaults plus self. View own sales unless granted `sales.all`. |
| Catalogue and stock | `catalogue.manage`, `products.create`, `products.edit`, `stock.view`, `stock.adjust` | Shared category and catalogue operations affect the business. Listings, prices, activation, stock and cost access are outlet-specific. |
| Finance | `sales.all`, `sales.void`, `accounts.view`, `accounts.repay`, `discount.override` | Outlet only. Changes to stock and payment records remain transactional. |
| Other sensitive operations | `reports.view`, `reports.export`, `audit.view`, `settings.manage`, `device.manage`, `backup.manage` | Outlet only. Export permission includes customer information. |
| Recovery | `backup.restore` | Unavailable in the v4 API, including to owners |

Owners retain the operational grants. Admin assignments receive the assignable set. Cashier and custom roles are narrower. Subtract denied permissions from non-owner grants and retain self. An empty custom role has only self. Built-ins and owner status cannot be overwritten. At least one owner is established before normal operation. No owner removal, self-promotion or transfer API. Suspensions of the current property or outlet are refused. Sessions for affected assignments are revoked on role changes, membership changes and suspension.

Future property managers need explicit constituent branch grants. Branch management staff, supervisors, reception, waiters, kitchen managers and staff, cleaning, inventory, technical and audit roles will receive only the capabilities their modules provide. Customers require separate guest grants. No hospitality or customer authority is inferred from an existing Admin or Cashier label.

## Phase 6–7 grants (17 Dec 2026)
| Grant | Allows |
|---|---|
| `layout.edit` | Floors, zones, layout drafts, combinations, adjacency |
| `layout.publish` | Publish and restore immutable layout versions |
| `reservation.view` | Booking setup, availability, day sheet, reservation detail and waitlist. Contact details are masked unless the caller also holds `reservation.contact` |
| `reservation.manage` | Book, hold, confirm, modify, cancel, arrive, seat and no-show; waitlist join, offer, accept and end |
| `reservation.configure` | Booking policy, weekly hours, calendar, maintenance blocks |
| `reservation.contact` | Unmasked guest name, phone and email |
| `booking.channel` | `REST_GUEST_*` only. A dedicated customer-channel principal holding no other grant (enforced at role save and at runtime). Capped party size. Durable limits (v8 `rest_channel_guard`): 30 holds/waiting-list joins per minute per channel session device, 120 per principal, 10 reference misses per minute per session; a valid reference is always honoured |
| `guest.retention` | Guest-data retention policy, dry-run eligibility, apply and individual erasure (`/guest-data/*`). **Owner-only**: not assignable to Admin or custom roles |

- **Defaults (18 Dec 2026, ADR-036/037)**: owners and the Admin role hold every restaurant grant except `booking.channel`. `guest.retention` is held only by owners. An owner may delegate `booking.channel` to a custom role without holding it, but only as that role's sole grant.
- **Consequence**: the Guest booking screen is shown only to channel principals. Owner, Admin and staff tokens get 403 on guest operations.
- **Narrowing**: a custom role is required to restrict a member to `booking.channel` alone. Verified in tests with the BookViewer, BookHost and BookChannel members.
