#!/bin/sh
# Return the tested X28 DU from rc11 to its saved rc10 package and config.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
prior_package="$backup_dir/engine-rc10.ipk"
current_package="$backup_dir/engine-rc11.ipk"
test -r "$prior_package"
test -r "$current_package"
test -r "$backup_dir/engine-pre-rc11.conf"
test -r "$backup_dir/uci-pre-rc11.config"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc11

cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-restore-rc10.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-restore-rc10.config"
chmod 600 "$backup_dir/engine-pre-restore-rc10.conf" "$backup_dir/uci-pre-restore-rc10.config"

return_to_rc11() {
    opkg install "$current_package" >/dev/null 2>&1 || true
    cp "$backup_dir/engine-pre-restore-rc10.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-restore-rc10.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg --force-downgrade install "$prior_package"; then
    return_to_rc11
    echo 'rc10 downgrade failed; rc11 restored' >&2
    exit 1
fi
cp "$backup_dir/engine-pre-rc11.conf" /etc/digitalwrt-dns/engine.conf
cp "$backup_dir/uci-pre-rc11.config" /etc/config/digitalwrt-dns
if ! /etc/init.d/digitalwrt-dns restart; then
    return_to_rc11
    echo 'rc10 restart failed; rc11 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc10"'; then
    return_to_rc11
    echo 'rc10 runtime failed; rc11 restored' >&2
    exit 1
fi
echo 'Independent engine rc10 restored; DNS checked'
