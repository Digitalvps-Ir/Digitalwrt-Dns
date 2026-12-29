# DigitalWRT DNS LuCI integration

Release 1.1.4 updates the native LuCI settings beneath the embedded dashboard. It does not change DNS configuration, the resolver, or the static dashboard (1.1.3).

Install the three files from the release after checking `SHA256SUMS` and backing up the current menu and view. Their destinations on the X28 DU are:

| Release file | Router destination |
| --- | --- |
| `smartdns_x28_full_v114.js` | `/www/luci-static/resources/view/smartdns/smartdns_x28_full_v114.js` |
| `digitalwrt-settings-v114.css` | `/www/luci-static/resources/view/smartdns/digitalwrt-settings-v114.css` |
| `luci-app-smartdns.json` | `/usr/share/luci/menu.d/luci-app-smartdns.json` |

Clear LuCI's index cache and reload the page after copying the files. To roll back, restore the previous menu JSON; its view path selects the previous JavaScript. Keep the old view file until rollback is no longer needed. Test a valid LuCI session, section navigation, form controls, mobile layout, and the running resolver before removing backups.

The view is derived from GPL-3.0 SmartDNS LuCI code and retains the upstream copyright notice. The stylesheet is part of the same LuCI integration.
