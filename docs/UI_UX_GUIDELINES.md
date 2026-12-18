# UI and UX guidelines

Use a responsive, professional hospitality interface with clear type, meaningful accent colors, concise labels and a high-contrast operational floor plan. Design desktop, tablet and mobile states, including portrait layouts for staff and customers. Support keyboard and screen reader operation, equivalent list views for spatial controls, visible focus, meaningful labels/descriptions and status indicators with text or icons. Target WCAG 2.2 AA and verify through manual and automated checks. [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)

| Surface | Main interactions and trust cues |
| --- | --- |
| Manager command center | Branch/date selectors, credible KPI cards, table map with section filters, accessible table list, alerts and camera-health badges. Table drill-down shows guest count, seating capacity, assigned waiter, reservation, orders, timers, stage, confidence, camera health and timeline. Corrections and overrides expose reason, actor permissions and effective state. |
| Floor plan editor | Draft/publish, keyboard position/resize/capacity controls, zones, approved combinations and camera calibration. Preview seating and geometry changes and flag active bookings affected. |
| Customer portal | Fast availability query, booking/management, history, guest check-in QR, waitlist and menu. Assistance, bill request and feedback are scoped to a session. Show estimates as ranges. Explain availability conflicts and recovery without leaking private inventory history, staff or video. |
| Waiter and kitchen | Assigned tables and stations, timers, due-task badges, one-step acknowledgements and confirmations where safe, item quantity controls, alerts and shift information. Distinguish queued drafts from committed actions when disconnected. |
| Reports and assistant | Date filters, accessible charts and data tables, export state, data completeness, verified vs estimated source cues and links to underlying authorized facts. |

Show connected, stale, offline and unavailable states with as-of timestamps where relevant. Use specific labels such as Staff confirmed, camera estimate, awaiting review and monitoring unavailable. Degrade gracefully while data loads or a device goes offline. Empty and error states provide a route back or a safe retry. Configurable notifications use role, severity, acknowledgement and preference. Use platform locale and IANA timezone formatting, support currency and pluralization, and store business-safe values separately from presentation strings. Avoid layout assumptions about language lengths or writing direction.
