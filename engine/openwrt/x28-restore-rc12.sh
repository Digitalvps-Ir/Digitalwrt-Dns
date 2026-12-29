#!/bin/sh
# Return the tested X28 DU from rc13 to its saved rc12 package and config.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
prior_package="$backup_dir/engine-rc12.ipk"
current_package="$backup_dir/engine-rc13.ipk"
test -r "$prior_package"
test -r "$current_package"
test -r "$backup_dir/engine-pre-rc13.conf"
test -r "$backup_dir/uci-pre-rc13.config"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc13

cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-restore-rc12.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-restore-rc12.config"
chmod 600 "$backup_dir/engine-pre-restore-rc12.conf" "$backup_dir/uci-pre-restore-rc12.config"

return_to_rc13() {
    opkg install "$current_package" >/dev/null 2>&1 || true
    cp "$backup_dir/engine-pre-restore-rc12.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-restore-rc12.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg --force-downgrade install "$prior_package"; then
    return_to_rc13
    echo 'rc12 downgrade failed; rc13 restored' >&2
    exit 1
fi
cp "$backup_dir/engine-pre-rc13.conf" /etc/digitalwrt-dns/engine.conf
cp "$backup_dir/uci-pre-rc13.config" /etc/config/digitalwrt-dns
if ! /etc/init.d/digitalwrt-dns restart; then
    return_to_rc13
    echo 'rc12 restart failed; rc13 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc12"'; then
    return_to_rc13
    echo 'rc12 runtime failed; rc13 restored' >&2
    exit 1
fi
echo 'Independent engine rc12 restored; DNS checked'
