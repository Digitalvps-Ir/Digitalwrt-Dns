# Changelog

All notable DigitalWRT DNS changes are recorded here. UI releases are separate from resolver releases.

## Unreleased — X28 engine candidate

- Built a separate ARM64 resolver/API probe package and checked it on the X28 without replacing the active DNS service.
- Removed the API command-shell route and its PTY implementation. The UI compatibility path continues to show logs only.
- Passed 32 native plugin tests, ARM64 QEMU smoke checks, and an isolated physical X28 smoke check. The removed route returned HTTP 404 on the candidate.
- Measured local DNS latency and process RSS against the installed pair. The candidate has not demonstrated lower RAM use or latency, so it remains experimental.
- Packaged the modified pair as an isolated `0.1.0-rc2` X28 probe and checked its contents in QEMU and its OpenWrt package metadata with `opkg --noaction` on the X28.

## 1.0.0 — 2026-12-25

- Unified visible dashboard and LuCI branding as DigitalWRT DNS.
- Replaced the unused command-shell page with a compatibility view of live logs and removed xterm packages.
- Updated project links, login copy, status text, and release documentation.
- Preserved upstream license and engine/API identifiers required by the installed service.

## 0.1.0-preview.3 — 2026-12-24

- Added a compact LuCI embedded mode: one navigation row replaces the duplicate dashboard header and sidebar.
- Made the embedded frame follow its actual content height and match LuCI's light or dark appearance. The original LuCI settings remain below the dashboard.
- Kept the LuCI view and SSO helper as reproducible project sources under `luci/`, with upstream license attribution.
- Versioned the reusable Turbopack bootstrap URL so an update cannot pair stale browser code with newly deployed chunks.
- Confirmed typecheck, lint, static build, archive checksums, installer rollback and live X28 desktop/mobile rendering. The SmartDNS resolver was not restarted.

### Known limits

- The dashboard is still served from the SmartDNS UI port and embedded in LuCI; a fully native LuCI rewrite is not part of this preview.
- The original SmartDNS resolver and API plugin remain in use.

## 0.1.0-preview.2 — 2026-12-24

- Reworked the dashboard into a compact responsive overview with lightweight native history bars instead of chart libraries.
- Added mobile cards and page controls for query logs, clients and upstream servers; kept full tables available.
- Added Persian labels and fixed mobile pagination when the result count shrinks.
- Removed two unused error images from the static package.
- Built and installed the UI-only archive on the same X28 DU after a verified workstation backup. Live Persian and English views, mobile navigation, query-log pagination, upstreams and DNS resolution passed. The SmartDNS process was not restarted.

### Known limits

- The resolver and API plugin remain the existing SmartDNS binaries; lower resolver RAM or CPU use is not established.
- The terminal and audit log still need backend support and separate acceptance.
- The preview UI has no target-built X28 engine package.

## 0.1.0-preview.1 — 2026-12-16

- Imported pinned SmartDNS core and WebUI sources with preserved licenses.
- Added Persian RTL dashboard, English switch, DigitalWRT DNS branding, and authenticated product-info API source.
- Reduced static UI font payload and paused hidden-page statistics polling.
- Fixed RTL navigation and Persian data-table controls; tested desktop and 390 px mobile views on the X28.
- Added UI-only `tar.gz`/`zip` packaging, SHA-256 checksums, reversible OpenWrt installer, architecture, topology, install and release guides.
- Measured clean static web directory at 5,292 KiB on the X28 versus 7,672 KiB for the original installed web assets.

### Known limits

- The router still uses the original SmartDNS resolver and API plugin. The new Rust route is not live on the X28.
- An X28 `.ipk` or other complete engine binary is not yet available.
- Lower resolver RAM, CPU or DNS latency has not yet been established.
- Some wide data tables still need mobile layout work.
