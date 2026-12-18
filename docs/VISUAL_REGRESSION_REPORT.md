# Rendered inspection and performance

[Offline gallery](../../evidence/phase4/index.html) · [Complete package](../../evidence/phase4-review.zip) · [Interactive design studies](../../evidence/phase4/studio/index.html) · [Raw results](../../evidence/phase4/after/observations.json). Extract the package and open phase4/index.html. The images use disposable test installations only.

There are 109 PNGs. Fourteen P3 captures precede the renderer conversion. The redesigned set contains 38 dark and light pairs, seven width captures and one zoom capture. Eleven more show the separate prototype and feedback states. New views have no manufactured baseline. Baseline OS scaling differs from the final normalization. Compare composition, not exact old pixels.

## Inspection and changes

| Area | Finding and response |
| --- | --- |
| Entry | Plain store login gained an engraved flame, dominant short heading and separate, high-contrast form. Mobile reflow prioritizes fields. Inspect [before](../../evidence/phase4/before/login.png), [dark](../../evidence/phase4/after/dark/login.png), [light](../../evidence/phase4/after/light/login.png). |
| Counter | Initial settlement required scrolling. The right-hand ticket now keeps the payable total, cash and review together. Category chips and records scroll independently. [Old cart](../../evidence/phase4/before/cart.png) and [new cart](../../evidence/phase4/after/dark/cart.png). |
| Review | The first layout could bury the decision. Added sticky confirmation, tightened spacing, checked [partial tender](../../evidence/phase4/after/light/partial.png) and [receipt](../../evidence/phase4/after/dark/receipt.png). |
| Management | Corrected the crowded rail, bright disabled stock fields in dark mode, low visibility of scrolling data and misleading unsaved prompts. Verified [inventory](../../evidence/phase4/after/dark/stock.png), [audit](../../evidence/phase4/after/light/audit-active.png) and [history](../../evidence/phase4/after/light/payments.png). |
| Scope | Inspected branch labels, discard dialog, restricted navigation and empty destination. Compare [active cashier](../../evidence/phase4/after/dark/cashier.png), [other business](../../evidence/phase4/after/dark/business-empty.png) and [expired](../../evidence/phase4/after/light/expired.png). |
| Feedback | Inspected real login and payment errors, an empty branch, expiry and a real denied role read. The separate studio illustrates slow-load, denial and offline states without claiming an actual outage screenshot. |

Visual review used rendered contact sheets and enlarged comparisons. Captures show the first viewport. Below-fold controls, every possible field combination, every menu expansion, OS file pickers and physical prints are outside exhaustive coverage. The seven widths refer to populated checkout. 360, 390 and 768px are shared-layout experiments below the desktop minimum. 1024, 1280, 1440 and 1920px cover desktop widths. Tablets and phones remain future targets.

## Repeatability

`npm run test:visual` uses isolated NestJS, a real sandboxed Electron window, bundled fonts, disabled transitions and a fixed 1280 × 800 region. It checks both themes for every named capture, tagged accessibility violations, inner scroll widths and zoom. For setup, login, checkout, cart, overview and settings it compares each theme to a reviewed 24 × 15 grayscale signature. A mean absolute difference above 3 or any cell difference above 55 fails. These are coarse composition alarms tolerant of clocks and raster differences. They cannot replace inspection of amounts, tiny labels and focus. Explicit financial assertions remain in the test. Earlier the platform returned 1280 × 801 for the full window. Capturing the requested rectangle removed the discrepancy.

## One local run

| Measurement | Observed | Definition |
| --- | ---: | --- |
| Startup | 454 ms | Smoke harness start to first setup condition, excluding backend preparation and packaging |
| Navigation | 31 ms median, 24–67 ms | 18 transitions including repeated views, active nav and two frames. Data may settle later. |
| Search | 106 ms | Synthetic filter to visible match |
| Checkout | 113 ms | Confirm click to purchase receipt |
| Chart | 26 ms | Open existing trend and wait two frames |
| Studio table | 776 ms | 1,000 synthetic rows, 12 mounted, switch to grid and two frames. Includes Electron automation and scheduling. [Metric](../../evidence/phase4/previews/metrics.json) |
| Renderer | 309,848 KiB working set, 3.49% CPU | Process sample during instrumented run including axe and captures. No peak or leak inference. |
| Built assets | 618,569 bytes | JS 502,287, CSS 50,862, Latin fonts 36,932 and 28,488 uncompressed |

Search and receipt waits poll on 100ms intervals. These are observations, not production targets. The table result merits profiling on retail hardware before changing the rendering strategy. Pagination bounds DOM work but still filters client-side. The [verification ledger](PHASE4_CHECKS.json) separately records API timings, initial failures and reruns.
