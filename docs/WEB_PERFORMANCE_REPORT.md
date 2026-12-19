# Web performance — local fixture measurements

Measurements use the independent workstation (8 logical CPUs, 14 GiB RAM), local PostgreSQL, local NestJS and a production Next.js build served from loopback. Chromium runs with sandboxing enabled; network, database and data all belong to the guarded fixture. This is a workstation benchmark with synthetic training records.

The final successful browser run reported 238 ms from navigation start to visible sign-in, 6,502 ms for the scripted restaurant lifecycle including UI actions and screenshots, and 12 static resources with 275,210 transferred / 814,168 decoded bytes. This is a small restaurant fixture. The test also captured checkout and management screens, verified scoped updates and backend restart recovery and traversed mobile/tablet/desktop viewports.

The full guarded backend regression reported 1,613 ms for the restaurant workflow, 124 events, one inventory fixture and two tenants. Reservation allocation over 80 tables and 30 combinations returned three daily availability calculations in 8.096, 6.933 and 5.373 ms; 20 booking decisions had median 4.322 ms and maximum 5.293 ms. These measurements concern the authoritative backend.

The browser shares the existing renderer and loads it dynamically after the initial shell. No externally hosted font or media is required. Browser event transport sends invalidations, coalesces refreshes and deduplicates sequence cursors. Backend decisions remain server side. Large menu/floor rendering, concurrent browser terminals at capacity, production CPU/memory/thermal limits and WAN/TLS latency require separate workload tests. See final execution evidence for the latest run.
