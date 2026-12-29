#!/bin/sh
# Upgrade only the already-cut-over, tested X28 DU from rc10 to rc11.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
package=/tmp/digitalwrt-dns-engine_0.1.0-rc11_aarch64_generic.ipk
prior_package=/tmp/digitalwrt-dns-engine_0.1.0-rc10_aarch64_generic.ipk
test -r "$package"
test -r "$prior_package"
test -r "$backup_dir/rollback.sh"
test -r /etc/digitalwrt-dns/engine.conf
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc10

cp /usr/sbin/digitalwrt-dns-engine "$backup_dir/engine-pre-rc11"
cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-rc11.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-rc11.config"
cp "$prior_package" "$backup_dir/engine-rc10.ipk"
cp "$package" "$backup_dir/engine-rc11.ipk"
chmod 600 "$backup_dir/engine-pre-rc11.conf" "$backup_dir/uci-pre-rc11.config"
chmod 600 "$backup_dir/engine-rc10.ipk" "$backup_dir/engine-rc11.ipk"

restore() {
    opkg --force-downgrade install "$prior_package" >/dev/null 2>&1 ||
        cp "$backup_dir/engine-pre-rc11" /usr/sbin/digitalwrt-dns-engine
    chmod 755 /usr/sbin/digitalwrt-dns-engine
    cp "$backup_dir/engine-pre-rc11.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-rc11.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg install "$package"; then
    restore
    echo 'rc11 install failed; rc10 restored' >&2
    exit 1
fi
if ! cmp -s "$backup_dir/engine-pre-rc11.conf" /etc/digitalwrt-dns/engine.conf ||
   ! cmp -s "$backup_dir/uci-pre-rc11.config" /etc/config/digitalwrt-dns ||
   ! /usr/sbin/digitalwrt-dns-engine --check-config --config /etc/digitalwrt-dns/engine.conf >/dev/null; then
    restore
    echo 'rc11 config check failed; rc10 restored' >&2
    exit 1
fi
if ! /etc/init.d/digitalwrt-dns restart; then
    restore
    echo 'rc11 restart failed; rc10 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc11"'; then
    restore
    echo 'rc11 runtime failed; rc10 restored' >&2
    exit 1
fi
echo 'Independent engine rc11 active; DNS, config and rollback files checked'
