# DigitalWRT DNS

DigitalWRT DNS is a Persian-first DNS project for OpenWrt. The tested X28 DU uses its independent Rust resolver and the restored dashboard shell, authenticated through LuCI. [Upstream sources and licenses](UPSTREAM.md) remain documented for the older code retained for rollback.

The [independent engine](engine/README.md) is a separate MIT-licensed implementation with no code dependency on the inherited resolver. On the tested X28 DU, dnsmasq still owns port 53 and forwards to this engine on port 6053. The old resolver process and startup entry are stopped. This is a supervised cutover, not proof of full feature parity or a general X28 release. The previous packages and a private router backup remain for rollback.

> **Current release scope:** `v1.2.0-rc18-height` updates the LuCI UI font delivery, mobile settings tabs, and iframe height reporting. The independent engine package is `0.1.0-rc16`, with bounded hosts-file and local CNAME support. Its ARM64 package and UI archive passed local, package, and emulated ARM64 tests. Installation on the working X28 has not been verified yet. The seven independent-engine pages live inside LuCI's content and tab navigation. The old 6080 API is not active; full legacy settings, interactive PTY, full API and audit parity, long-running load, and reboot acceptance remain open. This is **not a firmware image** and does not replace OpenWrt.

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

## Historical 1.1.x downloads

The earlier UI release provided two archives with identical web assets:

- `digitalwrt-dns-ui-<version>.tar.gz` for OpenWrt/Linux installation
- `digitalwrt-dns-ui-<version>.zip` for inspection or extraction on desktop systems
- `install-ui-openwrt.sh` for reversible OpenWrt UI deployment
- `SHA256SUMS` for file verification
- `digitalwrt-dns-x28-api-1.1.0.so` and `install-x28-terminal-plugin.sh` for the tested X28 DU only
- `SHA256SUMS-X28` for the X28 plugin and installer

The older UI and plugin archives above are historical releases. The native LuCI navigation and independent bridge are described in [v1.2.0-rc13 release notes](docs/releases/v1.2.0-rc13.md). Do not use the exact-device cutover script on a different router without adapting and testing its network and rollback paths.

## Source layout

- `core/`: inherited C resolver, Rust UI/API plugin, OpenWrt and LuCI packaging (GPL-3.0-or-later)
- `engine/`: new independent DNS engine (MIT; experimental)
- `ui/`: Next.js dashboard source (MIT)
- `scripts/`: UI archive builder and reversible OpenWrt installer
- `docs/`: user guides, design, performance and codebase notes

The exact imported commits and source URLs are recorded in [UPSTREAM.md](UPSTREAM.md). The upstream license files remain in `core/LICENSE` and `ui/LICENSE`; see [LICENSES.md](LICENSES.md) for the licensing boundary.

## Development

Use Ubuntu-Dev as user `star`. From `ui/`, run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. The production build is a static export in `ui/out/`. The Rust API plugin is in `core/plugin/smartdns-ui/`; the resolver is in `core/src/`. Run `make test` from the plugin directory to build its C test library and execute Rust integration tests.

The last verified working X28 at `192.168.70.1` ran the independent `0.1.0-rc14` resolver and LuCI view. The current LuCI login rejected the previously supplied root credential, so rc16 has not been installed on the router. A bounded command console works under an authenticated LuCI admin session; SSH remains the path for interactive administration. No router credentials belong in this repository.

## Release status

The adapted shell shows real status, upstreams, searchable bounded query history, top domains/clients, hourly/daily counts, metrics, a memory-only upstream event log, a structured settings form plus raw editor, a CSRF-checked cache flush and a short-command console. The original WebTerminal component remains; navigation now uses LuCI tabs and browser history. The old 6080 API, original query/settings components and interactive PTY are not active. The live engine measured 624 KiB RSS in one earlier short sample; full workload performance and feature parity are still unproven. See the [complete SmartDNS inventory and parity matrix](docs/SMARTDNS-PARITY.fa.md), [PERFORMANCE.md](docs/PERFORMANCE.md) and [release notes](docs/releases/v1.2.0-rc13.md).

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change. Use the issue templates for bugs and feature requests. Report vulnerabilities according to [SECURITY.md](SECURITY.md). Release history is in [CHANGELOG.md](CHANGELOG.md).
