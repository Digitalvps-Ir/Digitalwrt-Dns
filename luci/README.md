# DigitalWRT DNS LuCI integration

## Independent X28 view

The tested X28 DU uses `digitalwrt_engine_v131.js` with `digitalwrt-engine-v130.css` at `admin/services/digitalwrt-dns`. The view reads the independent DNS engine through the authenticated LuCI bridge. Its Vazirmatn font files live under `view/digitalwrt/fonts/`, with the SIL OFL license beside them. It keeps ASCII digits in its rendered metrics and labels. The active resolver and dnsmasq configuration are unaffected by this UI update. The v131 view also removes stale analytics rows safely during polling.

Before changing the menu path, back up `digitalwrt-dns.json`, the previous view JavaScript and CSS. After copying the new files, verify the CSS and both fonts return HTTP 200, then change the menu path and clear LuCI's index cache. `x28-restore-ui-v129.sh` restores the previous view from `/root/digitalwrt-dns-cutover/ui-v129-backup` without restarting DNS.

The older static dashboard source remains in `ui/`. It is not currently connected to the independent engine API. Its font and typography changes in this repository are source changes until that adapter is completed and deployed.

## Legacy integrated settings view

Release 1.1.4 updated the native LuCI settings beneath the embedded dashboard. It did not change DNS configuration, the resolver, or the static dashboard (1.1.3).

Install the three files from the release after checking `SHA256SUMS` and backing up the current menu and view. Their destinations on the X28 DU are:

| Release file | Router destination |
| --- | --- |
| `smartdns_x28_full_v114.js` | `/www/luci-static/resources/view/smartdns/smartdns_x28_full_v114.js` |
| `digitalwrt-settings-v114.css` | `/www/luci-static/resources/view/smartdns/digitalwrt-settings-v114.css` |
| `luci-app-smartdns.json` | `/usr/share/luci/menu.d/luci-app-smartdns.json` |

Clear LuCI's index cache and reload the page after copying the files. To roll back, restore the previous menu JSON; its view path selects the previous JavaScript. Keep the old view file until rollback is no longer needed. Test a valid LuCI session, section navigation, form controls, mobile layout, and the running resolver before removing backups.

The view is derived from GPL-3.0 SmartDNS LuCI code and retains the upstream copyright notice. The stylesheet is part of the same LuCI integration.
