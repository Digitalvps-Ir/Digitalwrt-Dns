# Licenses and provenance

DigitalWRT DNS contains three source components with different origins:

| Component | Directory | License | Original source |
|---|---|---|---|
| SmartDNS resolver and Rust plugin | `core/` | GPL-3.0-or-later | `core/LICENSE` |
| SmartDNS WebUI-derived interface | `ui/` | MIT | `ui/LICENSE` |
| Independent DigitalWRT DNS engine | `engine/` | MIT | New DigitalVPS implementation; `engine/LICENSE` |
| Estedad interface font | `ui/public/licenses/estedad-ofl.txt` | OFL-1.1 | Estedad Project Authors; bundled via Fontsource |

The exact imported commits and source URLs are in [UPSTREAM.md](UPSTREAM.md). The root of this repository does not replace any component's license. Contributions to a component must respect that component's license and attribution. Documentation and helper scripts added by DigitalWRT DNS are available under GPL-3.0-or-later unless a file states otherwise.
