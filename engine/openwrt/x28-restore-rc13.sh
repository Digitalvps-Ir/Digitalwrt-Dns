#!/bin/sh
# Return the tested X28 DU from rc14 to its saved rc13 package and config.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
prior_package="$backup_dir/engine-rc13.ipk"
current_package="$backup_dir/engine-rc14.ipk"
test -r "$prior_package"
test -r "$current_package"
test -r "$backup_dir/engine-pre-rc14.conf"
test -r "$backup_dir/uci-pre-rc14.config"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc14

cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine-pre-restore-rc13.conf"
cp /etc/config/digitalwrt-dns "$backup_dir/uci-pre-restore-rc13.config"
chmod 600 "$backup_dir/engine-pre-restore-rc13.conf" "$backup_dir/uci-pre-restore-rc13.config"

return_to_rc14() {
    opkg install "$current_package" >/dev/null 2>&1 || true
    cp "$backup_dir/engine-pre-restore-rc13.conf" /etc/digitalwrt-dns/engine.conf
    cp "$backup_dir/uci-pre-restore-rc13.config" /etc/config/digitalwrt-dns
    /etc/init.d/digitalwrt-dns restart
}

if ! opkg --force-downgrade install "$prior_package"; then
    return_to_rc14
    echo 'rc13 downgrade failed; rc14 restored' >&2
    exit 1
fi
cp "$backup_dir/engine-pre-rc14.conf" /etc/digitalwrt-dns/engine.conf
cp "$backup_dir/uci-pre-rc14.config" /etc/config/digitalwrt-dns
if ! /etc/init.d/digitalwrt-dns restart; then
    return_to_rc14
    echo 'rc13 restart failed; rc14 restored' >&2
    exit 1
fi
sleep 2
if ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1:6053 >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc13"'; then
    return_to_rc14
    echo 'rc13 runtime failed; rc14 restored' >&2
    exit 1
fi
echo 'Independent engine rc13 restored; DNS checked'
