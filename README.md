# DigitalWRT DNS

DigitalWRT DNS is a source-based development of [SmartDNS](https://github.com/pymumu/smartdns) for OpenWrt routers, with a bilingual Persian/English administration interface and a first-class X28 integration. It retains SmartDNS's DNS engine and API compatibility while developing the UI and backend in this repository.

## Source layout

- `core/`: SmartDNS C resolver, Rust UI/API plugin, OpenWrt and LuCI packaging (GPL-3.0-or-later)
- `ui/`: Next.js dashboard source (MIT)
- `docs/codebase/`: architecture and development notes

The exact imported commits and source URLs are recorded in [UPSTREAM.md](UPSTREAM.md). The upstream license files remain in `core/LICENSE` and `ui/LICENSE`.

## Development

Use Ubuntu-Dev as user `star`. From `ui/`, run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. The production build is a static export in `ui/out/`. The Rust API plugin is in `core/plugin/smartdns-ui/`; the resolver is in `core/src/`. Run `make test` from the plugin directory to build its C test library and execute Rust integration tests.

The working X28 at `192.168.70.1` runs the DigitalWRT DNS static dashboard with its existing SmartDNS engine and API. The new Rust plugin endpoint is source-tested but is not installed on the router. No router credentials belong in this repository.

## Release status

The 0.1.0 source preview has a Persian RTL dashboard, English switch, authenticated product info API, smaller font payload and visibility-aware statistics polling. UI typecheck, lint, static build and Rust plugin tests passed in local development. The dashboard and query log were checked against real X28 data at desktop and 390 px mobile widths. The clean static dashboard occupies 5,292 KiB on the X28, compared with 7,672 KiB for the original installed web assets. See [the performance budget](docs/PERFORMANCE.md) for measurement limits and the remaining engine checks. No target-built X28 package or production release is claimed yet.
