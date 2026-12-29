#!/bin/sh
# Upgrade the running independent resolver after the rc10 sidecar passes.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
package=/tmp/digitalwrt-dns-engine_0.1.0-rc10_aarch64_generic.ipk
test -r "$package"
test -r "$backup_dir/engine-rc9"
test -r /etc/digitalwrt-dns/engine.conf
cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-rc10.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-rc10.config"
chmod 600 "$backup_dir/engine-pre-rc10.conf" "$backup_dir/uci-pre-rc10.config"

restore() {
    cp "$backup_dir/engine-rc9" /usr/sbin/digitalwrt-dns-engine
    chmod 755 /usr/sbin/digitalwrt-dns-engine
    cp "$backup_dir/engine-pre-rc10.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-rc10.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

opkg install "$package"
if ! cmp -s "$backup_dir/engine-pre-rc10.conf" /etc/digitalwrt-dns/engine.conf ||
   ! cmp -s "$backup_dir/uci-pre-rc10.config" /etc/config/digitalwrt-dns; then
    restore
    echo 'Upgrade changed the active config; restored rc9' >&2
    exit 1
fi
/etc/init.d/digitalwrt-dns restart
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc10"'; then
    restore
    echo 'rc10 runtime failed; restored rc9' >&2
    exit 1
fi
echo 'Independent engine rc10 active; DNS and config checks passed'
