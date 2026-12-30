# DigitalWRT DNS LuCI integration

## Restored X28 dashboard shell

The tested X28 DU serves the embedded dashboard from `/www/digitalwrt-dns-ui/engine/` inside LuCI. The rc23 menu selects the versioned view `digitalwrt_shell_rc23.js` so browsers request new JavaScript after deployment. Its navigation tabs sit above the content, including on mobile. The log console and bounded Xterm surface use the authenticated LuCI bridge. The static build bundles Vazirmatn as hashed media, uses compact RTL and ASCII digits, and reports its content height without measuring the iframe viewport. The resolver and dnsmasq configuration are unaffected by this UI switch. The previous menu and view remain rollback targets.

The exact pre-cutover combination was static dashboard 1.1.3 with LuCI integration 1.1.4. Release rc11 reuses its original WebTerminal component and caps its container height. Other historical `/dashboard/` components still require the old 6080 API and have not all been ported to the independent engine. Do not equate this adapted shell with complete historical UI/API parity.

For a reproducible build, run `NEXT_PUBLIC_DW_LUCI_MODE=1 ./node_modules/.bin/next build` from `ui/`. Install `ui/out/` into `/www/digitalwrt-dns-ui/`, the versioned view `digitalwrt_shell_rc23.js` into `/www/luci-static/resources/view/digitalwrt/`, `digitalwrt-dns-menu.json` into `/usr/share/luci/menu.d/digitalwrt-dns.json`, and the release asset `digitalwrt-dns-luci-api.lua` into `/usr/lib/lua/luci/controller/digitalwrt_dns_api.lua`. The bundled font assets live under `/digitalwrt-dns-ui/_next/static/media/`; no `/www/fonts/` copy is needed. Back up the current menu, view, Lua controller and static directory before replacing them. Install the static view file with mode `0644` so uhttpd can serve it. Check the release SHA-256 sums, switch the menu, clear `/tmp/luci-indexcache`, and check the new iframe URL and live DNS before removing any backup. Restore the backed-up files and clear the index cache to roll back. No DNS restart is required.

## Earlier independent X28 view

Release rc8 used `digitalwrt_engine_v131.js` with `digitalwrt-engine-v130.css` at `admin/services/digitalwrt-dns`. The view reads the independent DNS engine through the authenticated LuCI bridge. Its Vazirmatn font files live under `view/digitalwrt/fonts/`, with the SIL OFL license beside them. The v131 view also removes stale analytics rows safely during polling.

Before changing the menu path, back up `digitalwrt-dns.json`, the previous view JavaScript and CSS. After copying the new files, verify the CSS and both fonts return HTTP 200, then change the menu path and clear LuCI's index cache. `x28-restore-ui-v129.sh` restores the previous view from `/root/digitalwrt-dns-cutover/ui-v129-backup` without restarting DNS.

The older static dashboard source remains in `ui/`. Its new `/engine/` routes connect the old shell to the independent API. Historical `/dashboard/` routes still target the previous 6080 API and are not the active interface.

## Legacy integrated settings view

The shell uses the normal LuCI content area and populates LuCI's `#tabmenu` with seven links to distinct `admin/services/digitalwrt-dns/*` routes. The versioned view, `digitalwrt-shell.css`, menu JSON and static UI archive are installed as one set. The shell uses an iframe for the isolated React frontend and LuCI token bridge; its height follows the embedded body. Carbon's appearance choice is sent to the frontend. The legacy fullscreen shell is a rollback artifact only.

Release 1.1.4 updated the native LuCI settings beneath the embedded dashboard. It did not change DNS configuration, the resolver, or the static dashboard (1.1.3).

Install the three files from the release after checking `SHA256SUMS` and backing up the current menu and view. Their destinations on the X28 DU are:

| Release file | Router destination |
| --- | --- |
| `smartdns_x28_full_v114.js` | `/www/luci-static/resources/view/smartdns/smartdns_x28_full_v114.js` |
| `digitalwrt-settings-v114.css` | `/www/luci-static/resources/view/smartdns/digitalwrt-settings-v114.css` |
| `luci-app-smartdns.json` | `/usr/share/luci/menu.d/luci-app-smartdns.json` |

Clear LuCI's index cache and reload the page after copying the files. To roll back, restore the previous menu JSON; its view path selects the previous JavaScript. Keep the old view file until rollback is no longer needed. Test a valid LuCI session, section navigation, form controls, mobile layout, and the running resolver before removing backups.

The view is derived from GPL-3.0 SmartDNS LuCI code and retains the upstream copyright notice. The stylesheet is part of the same LuCI integration.
