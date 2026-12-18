# Hospitality design system • UX-01–04

## Reference and license check • 15 December 2026

Mehmet Kırlangıç’s [Embra Restaurant listing](https://www.framer.com/marketplace/templates/embra-restaurant/) identifies a free remix, a **Limited** license and a demonstration reservation form. The [public preview](https://convivial-daisy-928647.framer.app/) pairs numbered navigation and section shortcuts with a prominent reservation action, tasting menu narrative, seating detail and release information. The listing emphasizes charcoal, lively orange, condensed display letters and fire-lit photography. Sample seating numbers are presentation content.

The listing’s license link goes to [Framer Community Terms §7.3.1](https://www.framer.com/legal/community-terms), effective June 1, 2026. The free-content grant permits modification and commercial projects including incorporation into broader client work. It is revocable, nontransferable and nonsublicensable. It restricts standalone redistribution, competing marketplace/repository reposts, competing design assets and ownership claims. The paid-content terms differ. This review establishes the posted terms only. No separate license to ship photographs, fonts, Figma files or code was established. Use an independently authored implementation and cleared assets, no Framer runtime, remix import or template redistribution. Recheck specific terms before any actual reuse.

## Original direction

Use a warm charcoal canvas for the venue. On wide screens a narrow column of branch, hours and dietary information accompanies a large changing seasonal photograph. Below it pair course descriptions with a persistent booking summary. On mobile put party/date before the photo and keep the next action in thumb reach. Use approved images with responsive crops, meaningful alt text and a plain background fallback. On a till, replace photography with a stable two-pane catalog and receipt, high-contrast quantities and an unambiguous amount due.

| Token family | Proposed values | Use |
| --- | --- | --- |
| Surface | coal `#181715`, raised `#272522`, paper `#FFF6E6`, ink `#211C17` | Dark guest/manager surfaces, light work/print variant |
| Action | ember `#FF893F` on coal, ink text on ember, deep orange `#943400` on paper | Primary action and selection, never the only warning cue |
| Status | mint `#89DEB2`, amber `#FFD16E`, coral `#FF928C`, ash `#C9C2B7` on coal | Confirmed check, pending clock, blocking triangle, stale timestamp. Use separate labels for forecasts and staff review |
| Type | condensed display 40–76 px, humanist sans 16/24 body, 14/20 metadata, tabular 24–40 totals | Local licensed font files with system fallback. Keep operational text mixed case |
| Layout | 4 px spacing unit, 8/16/24/32 gaps, 8 px control radius, 44 px touch target, 3 px focus ring | 4/8/12 columns at compact/tablet/wide sizes, content-driven pane collapse |
| Motion | 120 ms feedback, 200 ms panel, 320 ms guest photo fade | No motion dependency. Disable animation and smooth scroll under reduced motion. No automatic change to focused controls |

Deliver versioned semantic CSS variables, TS types and print rules in design-system. UI components consume roles, never hardcoded tenant colors. Test both themes and tenant overrides for WCAG 2.2 AA, zoom/reflow, contrast, focus trapping/return, high contrast and non-color interpretation. Provide keyboard list equivalents for canvas maps and accessible numeric summaries for charts. Keep critical failures persistent, announce asynchronous outcomes without interrupting entry. [UX baseline](UI_UX_GUIDELINES.md)

## Phase 4 implementation • 16 December 2026

The [implemented token registry](DESIGN_TOKEN_REGISTRY.md) supersedes proposed values above for the till. See [reference observations](EMBRA_REFERENCE_ANALYSIS.md), [components](COMPONENT_REGISTRY.md), [operational views](../../evidence/phase4/index.html) and [separate design studies](../../evidence/phase4/studio/index.html). The product remains SecureStore POS. Reserve the engraved flame for entry and the public concept. Inside the till use short display headings, a small context line, left-aligned labels, aligned money columns and one clear commitment action. Separate changes of privilege, scope and financial confirmation from routine navigation. Keep receipt printing monochrome. Respect reduced motion and status text even when the color signal is unavailable.
