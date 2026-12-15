# Changelog

All notable DigitalWRT DNS changes are recorded here. This project is in preview; a UI preview is not a full resolver release.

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
