# Architecture

## 1) Architectural Style

The codebase combines a C DNS resolver, an in-process Rust HTTP/API plugin, and a static React dashboard. These are source boundaries, not independent deployable services.

## 2) System Flow

Browser dashboard → same-origin `/api/*` → Rust HTTP routes → SmartDNS data and configuration. Production assets are exported by Next.js (`ui/next.config.mjs`).

## 3) Layer/Module Responsibilities

- `core/src/`: DNS engine.
- `core/plugin/smartdns-ui/src/`: HTTP/API, auth and data access.
- `ui/src/lib/backend/`: typed browser API calls.
- `ui/src/components/dashboard/`: presentation and controls.

## 4) Reused Patterns

`API::new()` registers routes with an authentication flag. `DataServer.fetch()` returns `{data,error}` to UI callers. Translations use i18next keys.

## 5) Known Architectural Risks

The X28 currently runs this fork's static dashboard over the upstream SmartDNS engine and API. This fork's Rust plugin has not been installed on the router. A static export alone cannot add backend routes. X28 package integration remains [TODO].

## 6) Evidence

- `core/plugin/smartdns-ui/src/http_server_api.rs`
- `ui/src/lib/backend/server.ts`
- `ui/src/components/core/i18n.tsx`
- `ui/next.config.mjs`
