#!/bin/sh
# Upgrade only the already-cut-over, tested X28 DU from rc12 to rc13.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
package=/tmp/digitalwrt-dns-engine_0.1.0-rc13_aarch64_generic.ipk
prior_package=/tmp/digitalwrt-dns-engine_0.1.0-rc12_aarch64_generic.ipk
test -r "$package"
test -r "$prior_package"
test -r "$backup_dir/rollback.sh"
test -r /etc/digitalwrt-dns/engine.conf
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc12

cp /usr/sbin/digitalwrt-dns-engine "$backup_dir/engine-pre-rc13"
cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-rc13.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-rc13.config"
cp "$prior_package" "$backup_dir/engine-rc12.ipk"
cp "$package" "$backup_dir/engine-rc13.ipk"
chmod 600 "$backup_dir/engine-pre-rc13.conf" "$backup_dir/uci-pre-rc13.config"
chmod 600 "$backup_dir/engine-rc12.ipk" "$backup_dir/engine-rc13.ipk"

restore() {
    opkg --force-downgrade install "$prior_package" >/dev/null 2>&1 ||
        cp "$backup_dir/engine-pre-rc13" /usr/sbin/digitalwrt-dns-engine
    chmod 755 /usr/sbin/digitalwrt-dns-engine
    cp "$backup_dir/engine-pre-rc13.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-rc13.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg install "$package"; then
    restore
    echo 'rc13 install failed; rc12 restored' >&2
    exit 1
fi
if ! cmp -s "$backup_dir/engine-pre-rc13.conf" /etc/digitalwrt-dns/engine.conf ||
   ! cmp -s "$backup_dir/uci-pre-rc13.config" /etc/config/digitalwrt-dns ||
   ! /usr/sbin/digitalwrt-dns-engine --check-config --config /etc/digitalwrt-dns/engine.conf >/dev/null; then
    restore
    echo 'rc13 config check failed; rc12 restored' >&2
    exit 1
fi
if ! /etc/init.d/digitalwrt-dns restart; then
    restore
    echo 'rc13 restart failed; rc12 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc13"'; then
    restore
    echo 'rc13 runtime failed; rc12 restored' >&2
    exit 1
fi
echo 'Independent engine rc13 active; DNS, config and rollback files checked'
