#!/bin/sh
# Restore the exact X28 resolver configuration after an independent-engine trial.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
test -r "$backup_dir/smartdns.config"
test -r "$backup_dir/digitalwrt-dns.config"
test -r "$backup_dir/engine.conf"

/etc/init.d/digitalwrt-dns stop || true
/etc/init.d/digitalwrt-dns disable
cp "$backup_dir/smartdns.config" /etc/config/smartdns
cp "$backup_dir/digitalwrt-dns.config" /etc/config/digitalwrt-dns
cp "$backup_dir/engine.conf" /etc/digitalwrt-dns/engine.conf
chmod 600 /etc/digitalwrt-dns/engine.conf
if test -r "$backup_dir/luci-app-smartdns.json"; then
    cp "$backup_dir/luci-app-smartdns.json" /usr/share/luci/menu.d/luci-app-smartdns.json
    rm -f /usr/share/luci/menu.d/digitalwrt-dns.json
    rm -f /tmp/luci-indexcache /tmp/luci-modulecache
fi
/etc/init.d/smartdns enable
/etc/init.d/smartdns restart
rm -f "$backup_dir/pending"
nslookup -type=A example.com 127.0.0.1 >/dev/null
printf 'Rollback complete; original DNS resolver is answering.\n'
