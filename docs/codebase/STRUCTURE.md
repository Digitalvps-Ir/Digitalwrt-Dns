# Repository Structure

## 1) Top-Level Map

- `core/`: upstream SmartDNS resolver, plugin, LuCI and OpenWrt packaging.
- `ui/`: dashboard source and static assets.
- `docs/codebase/`: verified development map.
- `UPSTREAM.md`: imported source revisions and licenses.

## 2) Entry Points

- Resolver build: `core/Makefile` and `core/src/Makefile`.
- API routing: `core/plugin/smartdns-ui/src/http_server_api.rs`.
- Dashboard root: `ui/src/app/layout.tsx`.
- Dashboard navigation: `ui/src/components/dashboard/layout/config.ts`.
- Static export: `ui/next.config.mjs`.

## 3) Module Boundaries

The dashboard calls `/api/*` through `ui/src/lib/backend/server.ts`; the Rust plugin provides those routes. The C resolver supplies DNS behavior and data to the plugin.

## 4) Naming and Organization Rules

The UI uses `@/` for `ui/src/` imports (`ui/tsconfig.json`). API paths are registered in `http_server_api.rs`. Generated `ui/out/`, `.next/`, and `node_modules/` are excluded from source control (`.gitignore`).

## 5) Evidence

- `.gitignore`
- `ui/tsconfig.json`
- `ui/src/lib/backend/server.ts`
- `core/plugin/smartdns-ui/src/http_server_api.rs`
