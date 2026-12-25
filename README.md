# DigitalWRT DNS

DigitalWRT DNS is a Persian-first, RTL dashboard and ongoing development of [SmartDNS](https://github.com/pymumu/smartdns) for OpenWrt. English is available in the interface. The source preserves the upstream DNS engine and API compatibility while this project develops its own UI and backend.

> **Preview status:** The X28 DU currently runs this project's static dashboard with the existing SmartDNS engine and API. A DigitalWRT DNS resolver/plugin package has not been built or installed on the router. UI archives are **not firmware images** and do not replace OpenWrt.

## Start here

| Document | Purpose |
|---|---|
| [راهنمای نصب و بازگشت](docs/INSTALL.fa.md) | Install the UI preview, verify it, and restore the previous UI |
| [پیش‌نمایش و وضعیت صفحه‌ها](docs/PREVIEW.fa.md) | Live page map and current visual limits |
| [بسته‌ها و انتشار](docs/RELEASES.fa.md) | Download formats, compatibility, checksums, and release gates |
| [توپولوژی](docs/TOPOLOGY.fa.md) | Router, clients, resolver, and upstream DNS paths |
| [معماری](docs/ARCHITECTURE.fa.md) | C resolver, Rust API plugin, static UI, data flow, and trust boundaries |
| [توسعه](docs/DEVELOPMENT.fa.md) | Reproducible WSL build and local checks |
| [کارایی](docs/PERFORMANCE.md) | Measured size and remaining RAM, CPU, and DNS benchmarks |
| [نقشهٔ راه](docs/ROADMAP.fa.md) | Milestones and acceptance criteria |

## Downloads

The preview release provides two **UI-only** archives with identical web assets:

- `digitalwrt-dns-ui-<version>.tar.gz` for OpenWrt/Linux installation
- `digitalwrt-dns-ui-<version>.zip` for inspection or extraction on desktop systems
- `install-ui-openwrt.sh` for reversible OpenWrt UI deployment
- `SHA256SUMS` for file verification

The [installer](scripts/install-ui-openwrt.sh) backs up the current UI, preserves the X28 LuCI SSO helper if present, and switches the webroot without restarting DNS. It requires the archive and its expected SHA-256 digest. See the [installation guide](docs/INSTALL.fa.md) before use. A target-specific `.ipk`/`.apk` is **not available yet**; the inherited upstream package templates do not constitute a DigitalWRT DNS binary release.

## Source layout

- `core/`: SmartDNS C resolver, Rust UI/API plugin, OpenWrt and LuCI packaging (GPL-3.0-or-later)
- `ui/`: Next.js dashboard source (MIT)
- `scripts/`: UI archive builder and reversible OpenWrt installer
- `docs/`: user guides, design, performance and codebase notes

The exact imported commits and source URLs are recorded in [UPSTREAM.md](UPSTREAM.md). The upstream license files remain in `core/LICENSE` and `ui/LICENSE`; see [LICENSES.md](LICENSES.md) for the licensing boundary.

## Development

Use Ubuntu-Dev as user `star`. From `ui/`, run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. The production build is a static export in `ui/out/`. The Rust API plugin is in `core/plugin/smartdns-ui/`; the resolver is in `core/src/`. Run `make test` from the plugin directory to build its C test library and execute Rust integration tests.

The working X28 at `192.168.70.1` runs the DigitalWRT DNS static dashboard with its existing SmartDNS engine and API. The new Rust plugin endpoint is source-tested but is not installed on the router. No router credentials belong in this repository.

## Release status

The 0.1.0-preview.9 UI gives live logs and the interactive terminal a shared, responsive console design. It adds explicit connection status and retry controls, fixes terminal resize and event-listener leaks, and reduces terminal scrollback memory. It retains the filtering, pagination and refresh fixes, the self-hosted Vazirmatn Arabic-script subset for Persian text and Inter for Latin text, the corrected cache labels, the Persian RTL dashboard, English switch, compact history charts, mobile cards and LuCI embedded mode. Typecheck, lint, static build, archive checksum rejection and installer rollback are checked before deployment. The resolver and API plugin remain the existing SmartDNS binaries, so lower resolver RAM, CPU use and DNS latency have not been established. See [PERFORMANCE.md](docs/PERFORMANCE.md) and [LuCI integration](luci/README.fa.md). No target-built X28 engine package or production release is claimed yet.

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change. Use the issue templates for bugs and feature requests. Report vulnerabilities according to [SECURITY.md](SECURITY.md). Release history is in [CHANGELOG.md](CHANGELOG.md).
