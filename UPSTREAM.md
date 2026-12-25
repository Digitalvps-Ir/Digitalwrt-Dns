# Upstream provenance

- Core: https://github.com/pymumu/smartdns at `9d5b8d3ca36084ddeff2a4edeb9a425d4e410bbf` (GPL-3.0)
- UI: https://github.com/pymumu/smartdns-webui at `aff26435ba4532a59e3daf0702c8b470330f4e2f` (MIT)

The two upstream license files remain in `core/LICENSE` and `ui/LICENSE`. DigitalWRT DNS modifications are documented in this repository.

- LuCI integration: `luci/smartdns_x28_full.js` is based on the GPL-3.0 SmartDNS LuCI view installed on the X28. It retains the upstream copyright and license notice. The embedded dashboard and SSO helper are DigitalWRT DNS additions.
- LuCI menu: `luci/luci-app-smartdns.json` retains the upstream route, ACL and UCI identifiers from `pymumu/luci-app-smartdns`; only its visible title is changed. The upstream LuCI package is GPL-3.0-or-later.
