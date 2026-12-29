#!/bin/sh
# Return the tested X28 DU from rc12 to its saved rc11 package and config.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
prior_package="$backup_dir/engine-rc11.ipk"
current_package="$backup_dir/engine-rc12.ipk"
test -r "$prior_package"
test -r "$current_package"
test -r "$backup_dir/engine-pre-rc12.conf"
test -r "$backup_dir/uci-pre-rc12.config"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc12

cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-restore-rc11.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-restore-rc11.config"
chmod 600 "$backup_dir/engine-pre-restore-rc11.conf" "$backup_dir/uci-pre-restore-rc11.config"

return_to_rc12() {
    opkg install "$current_package" >/dev/null 2>&1 || true
    cp "$backup_dir/engine-pre-restore-rc11.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-restore-rc11.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg --force-downgrade install "$prior_package"; then
    return_to_rc12
    echo 'rc11 downgrade failed; rc12 restored' >&2
    exit 1
fi
cp "$backup_dir/engine-pre-rc12.conf" /etc/digitalwrt-dns/engine.conf
cp "$backup_dir/uci-pre-rc12.config" /etc/config/digitalwrt-dns
if ! /etc/init.d/digitalwrt-dns restart; then
    return_to_rc12
    echo 'rc11 restart failed; rc12 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc11"'; then
    return_to_rc12
    echo 'rc11 runtime failed; rc12 restored' >&2
    exit 1
fi
echo 'Independent engine rc11 restored; DNS checked'
