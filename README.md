# DigitalWRT DNS

DigitalWRT DNS is a Persian-first, RTL DNS dashboard for OpenWrt. English is available in the interface. The source preserves compatibility with the installed DNS engine and API while this project develops its own UI and backend. [Upstream sources and licenses](UPSTREAM.md) are documented separately.

An [independent engine](engine/README.md) is now under development. It is a
separate implementation with its own MIT license and no code dependency on the
inherited resolver. It has passed local, ARM64/QEMU and isolated X28 sidecar
checks, but is not yet a production replacement. The X28 continues to run its
existing resolver on port 53.

> **Release scope:** Version 1.1.0 includes the static dashboard and an X28 DU API plugin for an authenticated command terminal. The tested X28 keeps its existing DNS resolver. These files are **not a firmware image** and do not replace OpenWrt.

## Start here

| Document | Purpose |
|---|---|
| [راهنمای نصب و بازگشت](docs/INSTALL.fa.md) | Install the UI, verify it, and restore the previous UI |
| [وضعیت صفحه‌ها](docs/PREVIEW.fa.md) | Page map and current visual limits |
| [بسته‌ها و انتشار](docs/RELEASES.fa.md) | Download formats, compatibility, checksums, and release gates |
| [توپولوژی](docs/TOPOLOGY.fa.md) | Router, clients, resolver, and upstream DNS paths |
| [معماری](docs/ARCHITECTURE.fa.md) | Current resolver/API, independent engine prototype, static UI and trust boundaries |
| [توسعه](docs/DEVELOPMENT.fa.md) | Reproducible WSL build and local checks |
| [کارایی](docs/PERFORMANCE.md) | Measured size and remaining RAM, CPU, and DNS benchmarks |
| [معیار پذیرش هسته](docs/ENGINE-ACCEPTANCE.fa.md) | Functional parity, performance, reliability and safe replacement gates |
| [سازگاری تنظیمات X28](docs/X28-CONFIG-COMPAT.fa.md) | Active directive inventory and remaining migration work |
| [نقشهٔ راه](docs/ROADMAP.fa.md) | Milestones and acceptance criteria |

## Downloads

The release provides two **UI-only** archives with identical web assets:

- `digitalwrt-dns-ui-<version>.tar.gz` for OpenWrt/Linux installation
- `digitalwrt-dns-ui-<version>.zip` for inspection or extraction on desktop systems
- `install-ui-openwrt.sh` for reversible OpenWrt UI deployment
- `SHA256SUMS` for file verification
- `digitalwrt-dns-x28-api-1.1.0.so` and `install-x28-terminal-plugin.sh` for the tested X28 DU only
- `SHA256SUMS-X28` for the X28 plugin and installer

The [UI installer](scripts/install-ui-openwrt.sh) backs up the current UI, preserves the X28 LuCI SSO helper if present, and switches the webroot without restarting DNS. The [X28 plugin installer](scripts/install-x28-terminal-plugin.sh) backs up the API plugin and config, restarts SmartDNS, checks DNS and HTTPS, and rolls back on failure. See the [installation guide](docs/INSTALL.fa.md). An experimental independent-engine IPK has been built and installed on the X28 as a **disabled loopback sidecar**; it is not part of the 1.1.0 release and is not a production resolver replacement.

## Source layout

- `core/`: inherited C resolver, Rust UI/API plugin, OpenWrt and LuCI packaging (GPL-3.0-or-later)
- `engine/`: new independent DNS engine (MIT; experimental)
- `ui/`: Next.js dashboard source (MIT)
- `scripts/`: UI archive builder and reversible OpenWrt installer
- `docs/`: user guides, design, performance and codebase notes

The exact imported commits and source URLs are recorded in [UPSTREAM.md](UPSTREAM.md). The upstream license files remain in `core/LICENSE` and `ui/LICENSE`; see [LICENSES.md](LICENSES.md) for the licensing boundary.

## Development

Use Ubuntu-Dev as user `star`. From `ui/`, run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. The production build is a static export in `ui/out/`. The Rust API plugin is in `core/plugin/smartdns-ui/`; the resolver is in `core/src/`. Run `make test` from the plugin directory to build its C test library and execute Rust integration tests.

The working X28 at `192.168.70.1` runs the DigitalWRT DNS 1.1.0 dashboard and the X28 API plugin with its existing DNS resolver. SSH and the web terminal were tested on that device. The terminal requires a dashboard session and a separate system login. No router credentials belong in this repository.

## Release status

Version 1.1.0 adds a guarded command terminal at `/dashboard/term` and keeps logs on `/dashboard/log`. The release retains Persian RTL, English, mobile cards, compact charts, and LuCI embedded mode. The original resolver remains active; lower RAM, CPU use and DNS latency have **not** been established. See [PERFORMANCE.md](docs/PERFORMANCE.md), [LuCI integration](luci/README.fa.md), and [release notes](docs/releases/v1.1.0.md).

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change. Use the issue templates for bugs and feature requests. Report vulnerabilities according to [SECURITY.md](SECURITY.md). Release history is in [CHANGELOG.md](CHANGELOG.md).
