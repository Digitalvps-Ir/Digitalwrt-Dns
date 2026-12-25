# DigitalWRT DNS

DigitalWRT DNS is a Persian-first, RTL DNS dashboard for OpenWrt. English is available in the interface. The source preserves compatibility with the installed DNS engine and API while this project develops its own UI and backend. [Upstream sources and licenses](UPSTREAM.md) are documented separately.

> **Release scope:** Version 1.0.0 is a DigitalWRT DNS **UI release**. Its static dashboard uses the compatible DNS engine and API already installed on OpenWrt. A separately built DigitalWRT DNS resolver/plugin package is not included. UI archives are **not firmware images** and do not replace OpenWrt.

## Start here

| Document | Purpose |
|---|---|
| [راهنمای نصب و بازگشت](docs/INSTALL.fa.md) | Install the UI, verify it, and restore the previous UI |
| [وضعیت صفحه‌ها](docs/PREVIEW.fa.md) | Page map and current visual limits |
| [بسته‌ها و انتشار](docs/RELEASES.fa.md) | Download formats, compatibility, checksums, and release gates |
| [توپولوژی](docs/TOPOLOGY.fa.md) | Router, clients, resolver, and upstream DNS paths |
| [معماری](docs/ARCHITECTURE.fa.md) | C resolver, Rust API plugin, static UI, data flow, and trust boundaries |
| [توسعه](docs/DEVELOPMENT.fa.md) | Reproducible WSL build and local checks |
| [کارایی](docs/PERFORMANCE.md) | Measured size and remaining RAM, CPU, and DNS benchmarks |
| [نقشهٔ راه](docs/ROADMAP.fa.md) | Milestones and acceptance criteria |

## Downloads

The release provides two **UI-only** archives with identical web assets:

- `digitalwrt-dns-ui-<version>.tar.gz` for OpenWrt/Linux installation
- `digitalwrt-dns-ui-<version>.zip` for inspection or extraction on desktop systems
- `install-ui-openwrt.sh` for reversible OpenWrt UI deployment
- `SHA256SUMS` for file verification

The [installer](scripts/install-ui-openwrt.sh) backs up the current UI, preserves the X28 LuCI SSO helper if present, and switches the webroot without restarting DNS. It requires the archive and its expected SHA-256 digest. See the [installation guide](docs/INSTALL.fa.md) before use. A target-specific production `.ipk`/`.apk` is **not available yet**; the inherited upstream package templates and the local sidecar probe do not constitute a DigitalWRT DNS binary release.

## Source layout

- `core/`: inherited C resolver, Rust UI/API plugin, OpenWrt and LuCI packaging (GPL-3.0-or-later)
- `ui/`: Next.js dashboard source (MIT)
- `scripts/`: UI archive builder and reversible OpenWrt installer
- `docs/`: user guides, design, performance and codebase notes

The exact imported commits and source URLs are recorded in [UPSTREAM.md](UPSTREAM.md). The upstream license files remain in `core/LICENSE` and `ui/LICENSE`; see [LICENSES.md](LICENSES.md) for the licensing boundary.

## Development

Use Ubuntu-Dev as user `star`. From `ui/`, run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. The production build is a static export in `ui/out/`. The Rust API plugin is in `core/plugin/smartdns-ui/`; the resolver is in `core/src/`. Run `make test` from the plugin directory to build its C test library and execute Rust integration tests.

The working X28 at `192.168.70.1` runs the DigitalWRT DNS static dashboard with its existing DNS engine and API. The new Rust plugin endpoint is source-tested but is not installed on the router. No router credentials belong in this repository.

## Release status

Version 1.0.0 makes DigitalWRT DNS the visible product name across the dashboard and LuCI view. The logs console is the sole terminal-style surface; `/dashboard/term` remains a compatibility path to the live logs. The command-shell UI and its xterm dependencies are removed. The release retains Persian RTL, English, mobile cards, compact charts, and LuCI embedded mode. The installed DNS engine and API are unchanged, so lower resolver RAM, CPU use and DNS latency have not been established. See [PERFORMANCE.md](docs/PERFORMANCE.md), [LuCI integration](luci/README.fa.md), and [release notes](docs/releases/v1.0.0.md).

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change. Use the issue templates for bugs and feature requests. Report vulnerabilities according to [SECURITY.md](SECURITY.md). Release history is in [CHANGELOG.md](CHANGELOG.md).
