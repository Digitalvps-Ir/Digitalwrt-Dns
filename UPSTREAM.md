# Upstream provenance

- Core: https://github.com/pymumu/smartdns at `9d5b8d3ca36084ddeff2a4edeb9a425d4e410bbf` (GPL-3.0)
- UI: https://github.com/pymumu/smartdns-webui at `aff26435ba4532a59e3daf0702c8b470330f4e2f` (MIT)
- Persian UI font: Vazirmatn variable subsets from `@fontsource-variable/vazirmatn@6.0.1` (SIL OFL 1.1). License copies are in `ui/public/licenses/Vazirmatn-OFL.txt` and `luci/fonts/OFL.txt`.

The two upstream license files remain in `core/LICENSE` and `ui/LICENSE`. DigitalWRT DNS modifications are documented in this repository.

- LuCI integration: `luci/smartdns_x28_full.js` is based on the GPL-3.0 SmartDNS LuCI view installed on the X28. It retains the upstream copyright and license notice. The embedded dashboard and SSO helper are DigitalWRT DNS additions.
- LuCI menu: `luci/luci-app-smartdns.json` matches the X28's installed menu route, view path, ACL and UCI identifiers; only its visible title is changed. The original LuCI package is GPL-3.0-or-later.
