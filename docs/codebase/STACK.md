# Technology Stack

## 1) Runtime Summary

| Area | Value | Evidence |
|---|---|---|
| Resolver | C, built with Make | `core/src/Makefile` |
| API plugin | Rust 2021, Cargo | `core/plugin/smartdns-ui/Cargo.toml` |
| Dashboard | TypeScript, React 19, Next.js 16 | `ui/package.json` |
| Package managers | Cargo and npm | `core/plugin/smartdns-ui/Cargo.toml`, `ui/package-lock.json` |

## 2) Production Frameworks and Dependencies

| Dependency | Role | Evidence |
|---|---|---|
| Hyper and Tokio | HTTP API | `core/plugin/smartdns-ui/Cargo.toml` |
| rusqlite | Statistics store | `core/plugin/smartdns-ui/Cargo.toml` |
| React, Next.js, MUI | Dashboard | `ui/package.json` |
| i18next | Interface translations | `ui/src/components/core/i18n.tsx` |

## 3) Development Toolchain

ESLint, TypeScript, and Next build scripts are defined in `ui/package.json`; Rust tests use Cargo. The OpenWrt package uses `core/package/openwrt/Makefile`.

## 4) Key Commands

```bash
cd ui && npm ci && npm run typecheck && npm run lint && npm run build
cd core/plugin/smartdns-ui && cargo test
```

## 5) Environment and Config

`ui/next.config.mjs` exports static files in production and proxies `/api` to local port 6080 in development. Router packaging and cross compilation are [TODO] for this fork.

## 6) Evidence

- `ui/package.json`
- `ui/next.config.mjs`
- `core/plugin/smartdns-ui/Cargo.toml`
- `core/package/openwrt/Makefile`
