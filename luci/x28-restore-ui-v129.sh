#!/bin/sh
# Restore the previous LuCI view without touching the active DNS service.
set -eu
backup=/root/digitalwrt-dns-cutover/ui-v129-backup
view=/www/luci-static/resources/view/digitalwrt
test -r "$backup/digitalwrt-dns.json"
test -r "$backup/digitalwrt_engine_v129.js"
test -r "$backup/digitalwrt-engine-v129.css"
cp "$backup/digitalwrt_engine_v129.js" "$view/digitalwrt_engine_v129.js"
cp "$backup/digitalwrt-engine-v129.css" "$view/digitalwrt-engine-v129.css"
cp "$backup/digitalwrt-dns.json" /usr/share/luci/menu.d/digitalwrt-dns.json
rm -f /tmp/luci-indexcache* /tmp/luci-modulecache*
echo 'LuCI v129 restored; DNS service untouched'
