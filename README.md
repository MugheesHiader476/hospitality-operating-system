# SecureStore POS

SecureStore POS is a web-first hospitality operations platform with restaurant service, kitchen, menu and inventory, digital floor plans, reservations, checkout and scoped management through a local NestJS API. The Electron companion remains available for desktop operations. See [web setup and architecture](docs/WEB_FRONTEND_ARCHITECTURE.md) and [desktop and database boundaries](pos-app/README.md).

![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)


## Features

- **Checkout:** product search with autocomplete, cart, customer details and receipt preview.
- **Inventory:** products, stock reduced on each sale, and an inventory transaction log.
- **Reports:** sales reports and charts.
- **Users and security:** user management, bcrypt password hashing and sessions. The renderer uses the restricted
  `window.api` bridge. In API mode Electron main connects to the local NestJS server.
- **Backups and audit:** scoped branch exports and an audit trail of critical actions. Full database recovery is an infrastructure operation.

## Repository layout

| Path | Contents |
| --- | --- |
| `pos-app/web/` | Primary browser application (Next.js, React, TypeScript) |
| `pos-app/` | Shared operational renderer, Electron companion, NestJS core API and PostgreSQL |
| `SecureStore.POS/` | Earlier version in C# / .NET 8 with Avalonia UI and Entity Framework Core (kept for reference) |
| `pos-checkout-screen/` | Checkout screen prototype (Next.js) |

## Getting started (Linux)

For the web application, follow the [web frontend guide](docs/WEB_FRONTEND_ARCHITECTURE.md) to connect to an authorized local backend. The guarded browser integration command is `npm run test:web` from `pos-app`.

Read [the desktop guide](pos-app/README.md) for configuration, test isolation and recovery. Use Node 24, npm 11 and PostgreSQL 18 tools for the verified Linux workflow. The desktop starts against the explicitly configured server. Never use an installed shop database for testing.

## Tests

```bash
cd pos-app
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix services/core-api --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm run typecheck
npm run web:typecheck
npm run test:web
npm test
npm run test:ui
npm run test:package
npm run test:package-api
npm run test:boundaries
npm run test:api
npm run test:evolution
npm run test:tenants
npm run test:desktop-api
```
