#!/bin/sh
# Enable bounded, in-memory statistics for the independent LuCI overview.
set -eu
config=/etc/digitalwrt-dns/engine.conf
backup=/root/digitalwrt-dns-cutover/engine-before-dashboard.conf
test -r "$config"
test ! -e "$backup"
cp "$config" "$backup"
chmod 600 "$backup"
printf '\nquery-log-entries 128\nanalytics-entries 32\ntime-buckets yes\n' >> "$config"
/etc/init.d/digitalwrt-dns restart
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/queries | grep -q '"capacity":128'; then
    cp "$backup" "$config"
    /etc/init.d/digitalwrt-dns restart
    echo 'Dashboard data change failed and was rolled back' >&2
    exit 1
fi
echo 'Bounded dashboard data active; DNS checks passed'
