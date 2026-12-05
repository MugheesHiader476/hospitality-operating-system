# SecureStore POS

A secure desktop point-of-sale app for small and medium shops: checkout, products, stock, reports,
users, backups and audit logs, all stored locally with no server required.

![Electron](https://img.shields.io/badge/Electron-39-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)

## Features

- **Checkout:** product search with autocomplete, cart, customer details and receipt preview.
- **Inventory:** products, stock reduced on each sale, and an inventory transaction log.
- **Reports:** sales reports and charts.
- **Users and security:** user management, bcrypt password hashing and sessions. The UI reaches the
  backend only through Electron's secure preload bridge (`window.api`), never through HTTP.
- **Backups and audit:** database backups and an audit trail of critical actions.

## Repository layout

| Path | Contents |
| --- | --- |
| `pos-app/` | **The maintained app:** Electron + React + TypeScript + SQLite |
| `SecureStore.POS/` | Earlier version in C# / .NET 8 with Avalonia UI and Entity Framework Core (kept for reference) |
| `pos-checkout-screen/` | Checkout screen prototype (Next.js) |

## Getting started (Linux)

Requirements: Node.js 20+.

```bash
cd pos-app
npm ci
npm run dev          # development mode
npm run build && npm start
```

Or run `./run-linux.sh` from the repository root. The shop database is stored in Electron's user-data
directory, outside the source checkout.

## Tests

```bash
cd pos-app
npm run typecheck
npm test             # service tests
npm run test:ui      # UI smoke test
```

More detail: [pos-app/README.md](pos-app/README.md) and [pos-app/PROJECT_DETAILS.md](pos-app/PROJECT_DETAILS.md).
