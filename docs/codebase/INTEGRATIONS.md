# Integrations

## 1) Integration Inventory

The dashboard integrates with the plugin's same-origin `/api/*` routes. The Rust plugin integrates with the C SmartDNS engine and its data server. OpenWrt packaging is in `core/package/openwrt/`.

## 2) Data Stores

The Rust plugin depends on SQLite through `rusqlite` (`core/plugin/smartdns-ui/Cargo.toml`). Runtime database path and X28 storage policy remain [TODO] for this fork.

## 3) Secrets and Credentials Handling

API routes declare whether authentication is required in `API::new()`. The dashboard uses browser cookies for API requests. No router credentials are part of this repository.

## 4) Reliability and Failure Behavior

`DataServer.fetch()` catches transport errors and handles 401 by invoking sign-out. The new `/api/digitalwrt/info` route requires authentication; production compatibility testing remains [TODO].

## 5) Observability for Integrations

Run-log and audit-log stream routes are registered in `http_server_api.rs`; their runtime behavior on X28 must be verified separately.

## 6) Evidence

- `core/plugin/smartdns-ui/Cargo.toml`
- `core/plugin/smartdns-ui/src/http_server_api.rs`
- `ui/src/lib/backend/server.ts`
- `core/package/openwrt/Makefile`
