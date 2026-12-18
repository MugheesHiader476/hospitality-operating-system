# Tracked file inventory

Snapshot and review method in [source audit](EXISTING_REPOSITORY_AUDIT.md). Paths relative to POS-System-. Every row inherits the status, concern, migration conditions and gate of its **key** in the [reuse matrix](COMPONENT_REUSE_MATRIX.md). Dependencies are selected direct or host relationships. React and the prototype class helper are implicit for UI primitives. C# entries use the nearest service tree. Counts are logical text lines or binary bytes.

## Disposition totals

DEPRECATE 35 · ENHANCE 80 · REFACTOR 39 · REPLACE 10 · RETAIN 62 across existing paths. CREATE applies to gaps only.

## root • 6

| Path | Size | Responsibility and dependencies | Action | Key |
| --- | ---: | --- | --- | --- |
| `.env.example` | 8 | Environment instructions / operator | ENHANCE | A |
| `.gitignore` | 31 | Source exclusions / Git | ENHANCE | A |
| `AI_SECURITY_RULES.md` | 1789 | Defensive rule catalog / release review (sample code only) | ENHANCE | A |
| `README.md` | 51 | Operator guide / launcher | ENHANCE | A |
| `Start SecureStore POS` | 5 | Desktop entry / run.sh | RETAIN | B |
| `run-linux.sh` | 4 | Argument forwarding / run.sh | RETAIN | B |

## pos-app • 59

| Path | Size | Responsibility and dependencies | Action | Key |
| --- | ---: | --- | --- | --- |
| `pos-app/PROJECT_DETAILS.md` | 573 | Historical workflows / legacy SQLite | ENHANCE | A |
| `pos-app/README.md` | 15 | Desktop guide / root README | ENHANCE | A |
| `pos-app/build/icon.png` | 72752 B | Package icon / builder | RETAIN | B |
| `pos-app/electron.vite.config.ts` | 1 | Vite config forwarding / npm, Electron → ./vite.config | ENHANCE | Z |
| `pos-app/electron/config.ts` | 10 | Private storage root and umask → electron, fs, path | ENHANCE | D |
| `pos-app/electron/database/database.ts` | 140 | Pool, parsers, translator and transactions → pg, utils/logger | REPLACE | F |
| `pos-app/electron/database/migrations.ts` | 231 | Startup DDL and defaults → pg, utils/logger, ./database | REPLACE | G |
| `pos-app/electron/database/seeder.ts` | 99 | Roles, users, crop categories and settings → bcryptjs, security/password, ./database, utils/logger | REPLACE | G |
| `pos-app/electron/ipc/handlers.ts` | 322 | Trusted calls, queue and role routing → electron, shared/types, database/database, services/authService, services/productService, services/saleService, services/stockService, services/debtService, services/reportService, services/auditService, services/userService, services/settingsService, services/backupService, security/session, utils/safeErrors, utils/logger, security/renderer | REFACTOR | E |
| `pos-app/electron/main.ts` | 122 | Startup, browser isolation and shutdown → ./config, electron, path, ./database/database, ./database/migrations, ./ipc/handlers, ./utils/logger, ./security/renderer, ./services/backupService, ./database/seeder | ENHANCE | D |
| `pos-app/electron/preload.ts` | 78 | Allowlisted renderer bridge → electron, shared/types | REFACTOR | E |
| `pos-app/electron/security/password.ts` | 6 | Password byte bounds / Node Buffer | ENHANCE | H |
| `pos-app/electron/security/renderer.ts` | 19 | Renderer URL policy → electron, path, url | ENHANCE | D |
| `pos-app/electron/security/session.ts` | 51 | Singleton timeout and role checks → shared/types, database/database, utils/safeErrors | REPLACE | I |
| `pos-app/electron/services/auditService.ts` | 41 | Optional transaction audit and log reads → database/database, utils/logger, utils/safeErrors | ENHANCE | J |
| `pos-app/electron/services/authService.ts` | 239 | Setup, login and lockout → security/password, utils/safeErrors, database/database, ./auditService, bcryptjs, utils/logger, shared/dates, shared/types | ENHANCE | H |
| `pos-app/electron/services/backupService.ts` | 93 | Dumps, restore, scheduler and JSON snapshots → electron, crypto, fs, path, util, child_process, database/database, ./auditService, utils/logger, utils/safeErrors, shared/types | REPLACE | K |
| `pos-app/electron/services/debtService.ts` | 74 | Customer balances and FIFO cash allocation → ./auditService, database/database, utils/logger, utils/safeErrors | REFACTOR | L |
| `pos-app/electron/services/productService.ts` | 423 | SKU validation, prices, search, edits and snapshots → database/database, ./auditService, ./backupService, utils/logger, utils/safeErrors, shared/types | REFACTOR | M |
| `pos-app/electron/services/reportService.ts` | 1099 | Metrics, XML workbook, HTML to PDF → shared/dates, database/database, utils/logger, utils/safeErrors, shared/types, electron, fs | REFACTOR | N |
| `pos-app/electron/services/saleService.ts` | 427 | Checkout, account linkage, invoice reads and void → shared/dates, database/database, ./auditService, utils/logger, utils/safeErrors, shared/types | REFACTOR | L |
| `pos-app/electron/services/settingsService.ts` | 121 | Settings allowlist and upsert → database/database, ./auditService, utils/logger, utils/safeErrors, shared/types | REPLACE | G |
| `pos-app/electron/services/stockService.ts` | 67 | Quantity adjustments and history → database/database, ./auditService, ./backupService, utils/logger, utils/safeErrors, shared/types | REFACTOR | M |
| `pos-app/electron/services/userService.ts` | 148 | Account admin and password changes → security/password, database/database, ./auditService, utils/logger, utils/safeErrors, bcryptjs, shared/types | ENHANCE | H |
| `pos-app/electron/utils/logger.ts` | 45 | Rotating logs and pattern redaction → winston, path, electron, fs | ENHANCE | J |
| `pos-app/electron/utils/safeErrors.ts` | 10 | Public error boundary / JS Error | ENHANCE | J |
| `pos-app/index.html` | 13 | Renderer host and CSP / main.tsx | ENHANCE | O |
| `pos-app/package-lock.json` | 7665 | Resolved npm graph / npm, Electron | ENHANCE | Z |
| `pos-app/package.json` | 77 | Scripts and dependency policy / npm, Electron | ENHANCE | Z |
| `pos-app/postcss.config.js` | 6 | CSS transforms / npm, Electron | ENHANCE | Z |
| `pos-app/public/securestore-pos.svg` | 30 | Launcher icon / desktop entry | RETAIN | B |
| `pos-app/run.sh` | 29 | Preflight and logs / Electron output | RETAIN | B |
| `pos-app/scripts/fix-migration.cjs` | 110 | One-off source rewrites / fixed paths → fs | DEPRECATE | C |
| `pos-app/scripts/install-desktop.cjs` | 13 | XDG entry / run.sh → node:fs, node:os, node:path | RETAIN | B |
| `pos-app/shared/dates.ts` | 13 | Civil date and UTC parsing / JS Date | REPLACE | F |
| `pos-app/shared/types.ts` | 420 | DTOs, enums and channel names / Electron IPC | REFACTOR | E |
| `pos-app/src/App.tsx` | 5 | Root checkout route → ./pages/POSPage | ENHANCE | O |
| `pos-app/src/index.css` | 60 | Screen, focus, motion and print / Tailwind | ENHANCE | O |
| `pos-app/src/main.tsx` | 10 | StrictMode bootstrap → react-dom/client, ./App, ./index.css | ENHANCE | O |
| `pos-app/src/pages/ManagementScreens.tsx` | 7 | Management re-exports → ./management/ProductsScreen, ./management/BackupScreen, ./management/StockScreen, ./management/ReportsScreen, ./management/DebtsScreen, ./management/UsersScreen, ./management/SettingsScreen | ENHANCE | O |
| `pos-app/src/pages/POSPage.tsx` | 1744 | Setup, identity, navigation, cart, review and receipt → ./management/AccountScreen, lucide-react, shared/types, ./ManagementScreens | REFACTOR | P |
| `pos-app/src/pages/management/AccountScreen.tsx` | 40 | Self-service password → shared/types, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/BackupScreen.tsx` | 90 | Dump and workbook export → lucide-react, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/DebtsScreen.tsx` | 142 | Balance filter and repayment form → lucide-react, shared/types, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/ProductsScreen.tsx` | 328 | Catalog editor and activation → lucide-react, shared/types, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/ReportsScreen.tsx` | 494 | Date filters, summaries, drill-down and PDF → lucide-react, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/SettingsScreen.tsx` | 286 | Contact, policy and restore controls → lucide-react, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/StockScreen.tsx` | 241 | Cost totals and adjustment preview → lucide-react, shared/types, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/UsersScreen.tsx` | 119 | User creation, activation and unlock → lucide-react, shared/types, ./shared + IPC | ENHANCE | Q |
| `pos-app/src/pages/management/shared.tsx` | 132 | Form, data and currency helpers → lucide-react, shared/types, shared/dates | ENHANCE | Q |
| `pos-app/src/types/electron.d.ts` | 72 | Optional bridge declarations → shared/types | REFACTOR | E |
| `pos-app/src/vite-env.d.ts` | 1 | Client declarations / vite | ENHANCE | O |
| `pos-app/tailwind.config.ts` | 13 | Content scan and theme extension / npm, Electron → tailwindcss | ENHANCE | Z |
| `pos-app/tests/package-smoke.cjs` | 26 | Window log probe / linux-unpacked → node:child_process, node:fs, node:os, node:path | REPLACE | R |
| `pos-app/tests/services.cjs` | 50 | Database and service smoke / .test-build → node:assert/strict, node:module, node:os | REPLACE | R |
| `pos-app/tests/ui-smoke.cjs` | 125 | Renderer workflow / Electron main → electron, node:fs, node:os, node:path, node:assert/strict, out/main/main.js | REPLACE | R |
| `pos-app/tsconfig.json` | 38 | TS compilation and aliases / npm, Electron | ENHANCE | Z |
| `pos-app/tsconfig.node.json` | 24 | Main/preload compilation / npm, Electron | ENHANCE | Z |
| `pos-app/vite.config.ts` | 60 | Entry bundles and production CSP / npm, Electron → electron-vite, @vitejs/plugin-react, path | ENHANCE | Z |

## pos-checkout-screen • 85

| Path | Size | Responsibility and dependencies | Action | Key |
| --- | ---: | --- | --- | --- |
| `pos-checkout-screen/.gitignore` | 21 | Artifact exclusions / Next, pnpm | REFACTOR | T |
| `pos-checkout-screen/app/globals.css` | 137 | Active theme variables / Tailwind → tailwindcss, tw-animate-css | REFACTOR | T |
| `pos-checkout-screen/app/layout.tsx` | 41 | Metadata, icons and analytics → next, @vercel/analytics/next, ./globals.css | REFACTOR | T |
| `pos-checkout-screen/app/page.tsx` | 5 | Demo home → @/components/pos-checkout | DEPRECATE | S |
| `pos-checkout-screen/components.json` | 21 | shadcn paths and theme / Next, pnpm | REFACTOR | T |
| `pos-checkout-screen/components/pos-checkout.tsx` | 594 | Simulated retail terminal → ui/button, ui/input, ui/badge, ui/card, ui/scroll-area, ui/separator, lucide-react | DEPRECATE | S |
| `pos-checkout-screen/components/theme-provider.tsx` | 11 | Theme context → next-themes | REFACTOR | T |
| `pos-checkout-screen/components/ui/accordion.tsx` | 66 | Accordion component → Radix/accordion, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/alert-dialog.tsx` | 157 | Alert dialog component → Radix/alert-dialog, ui/button | ENHANCE | AA |
| `pos-checkout-screen/components/ui/alert.tsx` | 66 | Alert component → class-variance-authority | ENHANCE | AA |
| `pos-checkout-screen/components/ui/aspect-ratio.tsx` | 11 | Aspect ratio component → Radix/aspect-ratio | ENHANCE | AA |
| `pos-checkout-screen/components/ui/avatar.tsx` | 53 | Avatar component → Radix/avatar | ENHANCE | AA |
| `pos-checkout-screen/components/ui/badge.tsx` | 46 | Badge component → Radix/slot, class-variance-authority | ENHANCE | AA |
| `pos-checkout-screen/components/ui/breadcrumb.tsx` | 109 | Breadcrumb component → Radix/slot, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/button-group.tsx` | 83 | Button group component → Radix/slot, class-variance-authority, ui/separator | ENHANCE | AA |
| `pos-checkout-screen/components/ui/button.tsx` | 60 | Button component → Radix/slot, class-variance-authority | ENHANCE | AA |
| `pos-checkout-screen/components/ui/calendar.tsx` | 213 | Calendar component → lucide-react, react-day-picker, ui/button | REFACTOR | T |
| `pos-checkout-screen/components/ui/card.tsx` | 92 | Card component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/carousel.tsx` | 243 | Carousel component → embla-carousel-react, lucide-react, ui/button | REFACTOR | T |
| `pos-checkout-screen/components/ui/chart.tsx` | 365 | Chart component → recharts | REFACTOR | T |
| `pos-checkout-screen/components/ui/checkbox.tsx` | 32 | Checkbox component → Radix/checkbox, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/collapsible.tsx` | 33 | Collapsible component → Radix/collapsible | ENHANCE | AA |
| `pos-checkout-screen/components/ui/command.tsx` | 184 | Command component → cmdk, lucide-react, ui/dialog | REFACTOR | T |
| `pos-checkout-screen/components/ui/context-menu.tsx` | 252 | Context menu component → Radix/context-menu, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/dialog.tsx` | 143 | Dialog component → Radix/dialog, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/drawer.tsx` | 135 | Drawer component → vaul | REFACTOR | T |
| `pos-checkout-screen/components/ui/dropdown-menu.tsx` | 257 | Dropdown menu component → Radix/dropdown-menu, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/empty.tsx` | 104 | Empty component → class-variance-authority | ENHANCE | AA |
| `pos-checkout-screen/components/ui/field.tsx` | 244 | Field component → class-variance-authority, ui/label, ui/separator | ENHANCE | AA |
| `pos-checkout-screen/components/ui/form.tsx` | 167 | Form component → Radix/label, Radix/slot, react-hook-form, ui/label | REFACTOR | T |
| `pos-checkout-screen/components/ui/hover-card.tsx` | 44 | Hover card component → Radix/hover-card | ENHANCE | AA |
| `pos-checkout-screen/components/ui/input-group.tsx` | 169 | Input group component → class-variance-authority, ui/button, ui/input, ui/textarea | ENHANCE | AA |
| `pos-checkout-screen/components/ui/input-otp.tsx` | 77 | Input otp component → input-otp, lucide-react | REFACTOR | T |
| `pos-checkout-screen/components/ui/input.tsx` | 21 | Input component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/item.tsx` | 193 | Item component → Radix/slot, class-variance-authority, ui/separator | ENHANCE | AA |
| `pos-checkout-screen/components/ui/kbd.tsx` | 28 | Kbd component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/label.tsx` | 24 | Label component → Radix/label | ENHANCE | AA |
| `pos-checkout-screen/components/ui/menubar.tsx` | 276 | Menubar component → Radix/menubar, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/navigation-menu.tsx` | 166 | Navigation menu component → Radix/navigation-menu, class-variance-authority, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/pagination.tsx` | 127 | Pagination component → lucide-react, ui/button | ENHANCE | AA |
| `pos-checkout-screen/components/ui/popover.tsx` | 48 | Popover component → Radix/popover | ENHANCE | AA |
| `pos-checkout-screen/components/ui/progress.tsx` | 31 | Progress component → Radix/progress | ENHANCE | AA |
| `pos-checkout-screen/components/ui/radio-group.tsx` | 45 | Radio group component → Radix/radio-group, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/resizable.tsx` | 56 | Resizable component → lucide-react, react-resizable-panels | REFACTOR | T |
| `pos-checkout-screen/components/ui/scroll-area.tsx` | 58 | Scroll area component → Radix/scroll-area | ENHANCE | AA |
| `pos-checkout-screen/components/ui/select.tsx` | 185 | Select component → Radix/select, lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/separator.tsx` | 28 | Separator component → Radix/separator | ENHANCE | AA |
| `pos-checkout-screen/components/ui/sheet.tsx` | 139 | Sheet component → Radix/dialog, lucide-react | REFACTOR | T |
| `pos-checkout-screen/components/ui/sidebar.tsx` | 723 | Sidebar component → Radix/slot, class-variance-authority, lucide-react, @/hooks/use-mobile, ui/button, ui/input, ui/separator, ui/sheet, ui/skeleton, ui/tooltip | REFACTOR | T |
| `pos-checkout-screen/components/ui/skeleton.tsx` | 13 | Skeleton component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/slider.tsx` | 59 | Slider component → Radix/slider | ENHANCE | AA |
| `pos-checkout-screen/components/ui/sonner.tsx` | 25 | Sonner component → next-themes, sonner | REFACTOR | T |
| `pos-checkout-screen/components/ui/spinner.tsx` | 16 | Spinner component → lucide-react | ENHANCE | AA |
| `pos-checkout-screen/components/ui/switch.tsx` | 29 | Switch component → Radix/switch | ENHANCE | AA |
| `pos-checkout-screen/components/ui/table.tsx` | 116 | Table component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/tabs.tsx` | 66 | Tabs component → Radix/tabs | ENHANCE | AA |
| `pos-checkout-screen/components/ui/textarea.tsx` | 18 | Textarea component | ENHANCE | AA |
| `pos-checkout-screen/components/ui/toast.tsx` | 129 | Toast component → Radix/toast, class-variance-authority, lucide-react | REFACTOR | T |
| `pos-checkout-screen/components/ui/toaster.tsx` | 35 | Toaster component → @/hooks/use-toast, ui/toast | REFACTOR | T |
| `pos-checkout-screen/components/ui/toggle-group.tsx` | 73 | Toggle group component → Radix/toggle-group, class-variance-authority, ui/toggle | ENHANCE | AA |
| `pos-checkout-screen/components/ui/toggle.tsx` | 47 | Toggle component → Radix/toggle, class-variance-authority | ENHANCE | AA |
| `pos-checkout-screen/components/ui/tooltip.tsx` | 61 | Tooltip component → Radix/tooltip | ENHANCE | AA |
| `pos-checkout-screen/components/ui/use-mobile.tsx` | 20 | Viewport hook / React | DEPRECATE | U |
| `pos-checkout-screen/components/ui/use-toast.ts` | 189 | Toast queue / React → ui/toast | DEPRECATE | U |
| `pos-checkout-screen/eslint.config.mjs` | 6 | Next lint presets / Next, pnpm → eslint-config-next/core-web-vitals, eslint-config-next/typescript | REFACTOR | T |
| `pos-checkout-screen/hooks/use-mobile.ts` | 20 | Viewport hook / React | REFACTOR | T |
| `pos-checkout-screen/hooks/use-toast.ts` | 189 | Toast queue / React → ui/toast | REFACTOR | T |
| `pos-checkout-screen/lib/utils.ts` | 6 | Class composition → clsx, tailwind-merge | REFACTOR | T |
| `pos-checkout-screen/next-env.d.ts` | 6 | Framework declarations / Next, pnpm → ./.next/types/routes.d.ts | REFACTOR | T |
| `pos-checkout-screen/next.config.mjs` | 11 | Next build and image policy / Next, pnpm → next | REFACTOR | T |
| `pos-checkout-screen/package.json` | 74 | Scripts and dependency policy / Next, pnpm | REFACTOR | T |
| `pos-checkout-screen/pnpm-lock.yaml` | 6270 | Resolved pnpm graph / Next, pnpm | REFACTOR | T |
| `pos-checkout-screen/pnpm-workspace.yaml` | 3 | Allowed native builds / Next, pnpm | REFACTOR | T |
| `pos-checkout-screen/postcss.config.mjs` | 8 | CSS transforms / Next, pnpm → postcss-load-config | REFACTOR | T |
| `pos-checkout-screen/public/apple-icon.png` | 2626 B | Demo apple-icon / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/icon-dark-32x32.png` | 585 B | Demo icon-dark-32x32 / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/icon-light-32x32.png` | 566 B | Demo icon-light-32x32 / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/icon.svg` | 26 | Demo icon / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/placeholder-logo.png` | 568 B | Demo placeholder-logo / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/placeholder-logo.svg` | 1 | Demo placeholder-logo / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/placeholder-user.jpg` | 1635 B | Demo placeholder-user / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/placeholder.jpg` | 1064 B | Demo placeholder / Next public path | DEPRECATE | U |
| `pos-checkout-screen/public/placeholder.svg` | 1 | Demo placeholder / Next public path | DEPRECATE | U |
| `pos-checkout-screen/styles/globals.css` | 125 | Alternate stylesheet / Tailwind → tailwindcss, tw-animate-css | DEPRECATE | U |
| `pos-checkout-screen/tsconfig.json` | 41 | TS compilation and aliases / Next, pnpm | REFACTOR | T |

## SecureStore.POS • 76

| Path | Size | Responsibility and dependencies | Action | Key |
| --- | ---: | --- | --- | --- |
| `SecureStore.POS/App.cs` | 57 | Informational window / Avalonia | RETAIN | V |
| `SecureStore.POS/Application/DTOs/ProductDto.cs` | 48 | ProductDto, CreateProductDto, UpdateProductDto, ProductSearchResultDto / Application | RETAIN | X |
| `SecureStore.POS/Application/DTOs/ReportDto.cs` | 62 | DashboardDto, RecentSaleDto, LowStockItemDto, DailySalesReportDto, ProductSalesReportDto, CashierSalesReportDto, DiscountReportDto, StockAdjustmentDto / Application | RETAIN | X |
| `SecureStore.POS/Application/DTOs/SaleDto.cs` | 70 | CartItemDto, SaleItemDto, CompleteSaleDto, SaleResultDto, SaleDto / Application | RETAIN | X |
| `SecureStore.POS/Application/DTOs/UserDto.cs` | 40 | LoginDto, LoginResultDto, UserDto, CreateUserDto, UpdateUserDto, ChangePasswordDto / Application | RETAIN | X |
| `SecureStore.POS/Application/Interfaces/IAuthService.cs` | 12 | IAuthService / Application | RETAIN | X |
| `SecureStore.POS/Application/Interfaces/IProductService.cs` | 17 | IProductService / Application | RETAIN | X |
| `SecureStore.POS/Application/Interfaces/ISaleService.cs` | 18 | ISaleService / Application | RETAIN | X |
| `SecureStore.POS/Application/Interfaces/IServices.cs` | 50 | IStockService, IReportService, IAuditService, IUserManagementService, IBackupService, ISettingsService / Application | RETAIN | X |
| `SecureStore.POS/Application/Services/AuditService.cs` | 49 | AuditService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/AuthService.cs` | 187 | AuthService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/BackupAndSettingsService.cs` | 200 | BackupAndSettingsService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/ProductService.cs` | 255 | ProductService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/ReportService.cs` | 143 | ReportService / DTO layer, EF context | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/SaleService.cs` | 455 | SaleService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/StockService.cs` | 86 | StockService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Application/Services/UserManagementService.cs` | 122 | UserManagementService / DTO layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Configuration/AppSettings.cs` | 25 | Typed settings / .NET config | RETAIN | W |
| `SecureStore.POS/Database/Schema.SQLite.sql` | 182 | Embedded schema / SQLite | RETAIN | W |
| `SecureStore.POS/Database/Schema.sql` | 245 | SQL Server schema / T-SQL | RETAIN | W |
| `SecureStore.POS/Domain/Entities/AuditLog.cs` | 17 | AuditLog record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/BackupLog.cs` | 16 | BackupLog record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Category.cs` | 13 | Category record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Customer.cs` | 18 | Customer record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/InventoryTransaction.cs` | 21 | InventoryTransaction record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Payment.cs` | 17 | Payment record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Product.cs` | 26 | Product record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/ProductBackup.cs` | 15 | ProductBackup record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Role.cs` | 12 | Role record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Sale.cs` | 29 | Sale record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/SaleItem.cs` | 18 | SaleItem record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/Setting.cs` | 10 | Setting record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Entities/User.cs` | 25 | User record / AppDbContext | RETAIN | W |
| `SecureStore.POS/Domain/Enums/AccountStatus.cs` | 8 | AccountStatus codes / entity mappings | RETAIN | W |
| `SecureStore.POS/Domain/Enums/PaymentMethod.cs` | 10 | PaymentMethod codes / entity mappings | RETAIN | W |
| `SecureStore.POS/Domain/Enums/PaymentStatus.cs` | 10 | PaymentStatus codes / entity mappings | RETAIN | W |
| `SecureStore.POS/Domain/Enums/TransactionType.cs` | 10 | TransactionType codes / entity mappings | RETAIN | W |
| `SecureStore.POS/Domain/Enums/UserRole.cs` | 8 | UserRole codes / entity mappings | RETAIN | W |
| `SecureStore.POS/Infrastructure/Data/AppDbContext.cs` | 313 | EF mappings, constraints and provider branches / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Data/DatabaseInitializer.cs` | 100 | EnsureCreated, accounts and agriculture seeds / UoW | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/AuditLogRepository.cs` | 37 | AuditLogRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/IRepository.cs` | 18 | IRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/InventoryRepository.cs` | 32 | InventoryRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/ProductRepository.cs` | 72 | ProductRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/Repository.cs` | 53 | Repository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/SaleRepository.cs` | 72 | SaleRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/Repositories/UserRepository.cs` | 36 | UserRepository persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/UnitOfWork/IUnitOfWork.cs` | 27 | IUnitOfWork persistence / EF Core | RETAIN | W |
| `SecureStore.POS/Infrastructure/UnitOfWork/UnitOfWork.cs` | 61 | UnitOfWork persistence / EF Core | RETAIN | W |
| `SecureStore.POS/PRELAUNCH_FIX_REPORT.md` | 37 | Historical checks / prelaunch script | RETAIN | V |
| `SecureStore.POS/Presentation/Models/CartItem.cs` | 34 | Observable cart line / INotifyPropertyChanged | DEPRECATE | Y |
| `SecureStore.POS/Program.cs` | 52 | Mutex, logger and startup / Avalonia | RETAIN | V |
| `SecureStore.POS/README.md` | 122 | Reference instructions / .NET | RETAIN | V |
| `SecureStore.POS/SecureStore.POS.csproj` | 65 | Build references / .NET 8, EF, Avalonia | RETAIN | V |
| `SecureStore.POS/Security/PasswordHasher.cs` | 46 | Hash, verify and rehash / BCrypt.Net | DEPRECATE | Y |
| `SecureStore.POS/Security/PermissionGuard.cs` | 61 | Three-role discount guard / SessionManager | DEPRECATE | Y |
| `SecureStore.POS/Security/SessionManager.cs` | 72 | Singleton activity expiry / User | DEPRECATE | Y |
| `SecureStore.POS/Services/AuditService.cs` | 47 | AuditService / entity layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Services/AuthenticationService.cs` | 134 | AuthenticationService / entity layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Services/BackupService.cs` | 210 | BackupService / entity layer, EF context | DEPRECATE | Y |
| `SecureStore.POS/Services/IAuditService.cs` | 9 | IAuditService / Services | RETAIN | X |
| `SecureStore.POS/Services/IAuthenticationService.cs` | 14 | AuthenticationResult, IAuthenticationService / Services | RETAIN | X |
| `SecureStore.POS/Services/IBackupService.cs` | 10 | IBackupService / Services | RETAIN | X |
| `SecureStore.POS/Services/IProductService.cs` | 17 | IProductService / Services | RETAIN | X |
| `SecureStore.POS/Services/IReportService.cs` | 11 | IReportService / Services | RETAIN | X |
| `SecureStore.POS/Services/ISaleService.cs` | 13 | ISaleService / Services | RETAIN | X |
| `SecureStore.POS/Services/ProductService.cs` | 146 | ProductService / entity layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Services/ReportModels/ReportModels.cs` | 35 | DailySalesSummary, ProductSalesSummary, CashierSalesSummary, LowStockProduct / Services | RETAIN | X |
| `SecureStore.POS/Services/ReportService.cs` | 88 | ReportService / entity layer, EF context | DEPRECATE | Y |
| `SecureStore.POS/Services/Requests/SaleItemRequest.cs` | 10 | SaleItemRequest / Services | RETAIN | X |
| `SecureStore.POS/Services/Requests/SaleRequest.cs` | 21 | SaleRequest / Services | RETAIN | X |
| `SecureStore.POS/Services/SaleService.cs` | 306 | SaleService / entity layer, UoW | DEPRECATE | Y |
| `SecureStore.POS/Utilities/AppLogger.cs` | 53 | Exception and file logging / Serilog | DEPRECATE | Y |
| `SecureStore.POS/Utilities/ReceiptGenerator.cs` | 114 | Text and HTML receipts / C# models | DEPRECATE | Y |
| `SecureStore.POS/appsettings.json` | 36 | Legacy provider and shop defaults / .NET config | RETAIN | V |
| `SecureStore.POS/prelaunch-verify.sh` | 25 | Build and pattern checks / dotnet, rg | RETAIN | V |
