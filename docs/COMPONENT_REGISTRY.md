# Component register • UX-01 and UX-04

[Interactive study](../../evidence/phase4/studio/index.html) · [Electron gallery](../../evidence/phase4/index.html) · [React primitives](../pos-app/src/design/primitives.tsx). Sizes, focus and themes follow the [token registry](DESIGN_TOKEN_REGISTRY.md).

| Family | Status and implementation | Usage and behavior |
| --- | --- | --- |
| Brand, display, icons and links | Implemented. Brand, engraved Access art, Lucide, anchor and link-action styling | Use a button for state changes, a link for navigation. Decorative SVG stays hidden from assistive technology. Name icon actions explicitly. |
| Buttons | Implemented. Button primary, quiet, icon and danger. Older domain actions share the CSS bridge | 44px primary, 40px icon, compact utilities. Hover, press, keyboard focus, disabled and pending. Confirm consequential actions and block repeats. |
| Text, numeric, search, password, select, textarea, dates and validation | Implemented via Field and native forms | Explicit label or accessible name, associated required/min/step constraints, reveal toggle and status or alert. Validate again at the service. |
| Multiple selection | Implemented grant/deny fieldsets and native checkboxes | Label the group and each right. Avoid opaque multi-selects for privileges. |
| Radio, switch and time input | Studio examples only | Use a labeled native checkbox with switch semantics, radio group for mutually exclusive samples and native time entry. |
| Dialog, confirmation, drawer | Implemented Dialog, Confirm, stock and payment history, dedicated purchase flow | Title, dismiss and Escape, focus management, scrollable content, cancel before commit. Preserve in-flight sale. |
| Account menu, navigation and context actions | Implemented Shell, details, inline actions, title hints, segmented groups and report tab buttons | Tab and activate with keyboard. Use labeled inline actions instead of requiring right-click. The studio includes a contextual disclosure. No independent floating context menu, custom tooltip, global command palette or breadcrumb widget for the flat application. F2 targets the operational search. |
| Tables and filters | Implemented DataGrid, catalogue and financial tables | Header buttons expose aria-sort. Filter locally, page 12 records or 24 products, permit bounded horizontal scrolling. Use numeric source values for quantitative analysis. Older report grids retain domain-specific columns and daily ordering. |
| Cards, charts and financial figures | Implemented StatCard, Overview, Bars, Receipt | Right-align amounts where compared, keep currency and numeric bar labels, show empty periods and provide tabular equivalents. |
| Feedback | Implemented NoticeBar, skeleton, empty, error, connection, denial and session-end states | Announce outcomes in place. Use a dismissible live region for toast-style feedback. Access denial stays visible when an authorized action fails. No disappearing error-only signal. |
| Export, destructive and state controls | Implemented native save paths, confirmation, progress, grant and verification states | Separate branch export from operator recovery. Keep sensitive file handles outside renderer. Switching context discards confirmed drafts only after warning. |
| Occupancy, forecasting, kitchen, guest and camera | Designs only. Future semantic aliases, floor, guest and service examples | Never bind the synthetic studies to a live operational menu. |

The studio exercises local selection, themes, filtering, sorting, paging, drawer focus, loading, empty, error, denied and offline examples. No Storybook, Radix dependency or general-purpose state library was necessary. New components should use semantic CSS and small typed props. Mixed older utilities remain a migration cost.
