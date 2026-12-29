#!/bin/sh
# Restore the previous LuCI controller and menu; leave the active DNS untouched.
set -eu
backup=/root/digitalwrt-dns-cutover/ui-v126-backup
test -r "$backup/controller.lua"
test -r "$backup/menu.json"
test -r "$backup/view.js"
test -r "$backup/view.css"
cp "$backup/controller.lua" /usr/lib/lua/luci/controller/digitalwrt_dns_api.lua
cp "$backup/menu.json" /usr/share/luci/menu.d/digitalwrt-dns.json
cp "$backup/view.js" /www/luci-static/resources/view/digitalwrt/digitalwrt_engine_v126.js
cp "$backup/view.css" /www/luci-static/resources/view/digitalwrt/digitalwrt-engine-v126.css
rm -f /tmp/luci-indexcache
echo 'LuCI v126 restored; active DNS service untouched'
