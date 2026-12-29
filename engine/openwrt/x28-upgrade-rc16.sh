#!/bin/sh
# Supervised upgrade of the already migrated X28 DU from rc14 to rc16.
set -eu

package=${1:?rc16 IPK path required}
expected=${2:?rc16 IPK SHA-256 required}
prior=/root/digitalwrt-dns-cutover/engine-rc14.ipk
backup=/root/digitalwrt-dns-cutover/rc16-$(date +%Y%m%d-%H%M%S)
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns

test "$(id -u)" = 0
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc14
test -r "$prior" && test -r "$package" && test -r "$config" && test -r "$uci"
test "${#expected}" = 64
case "$expected" in *[!0-9a-fA-F]*) echo 'Invalid checksum' >&2; exit 1 ;; esac
test "$(sha256sum "$package" | awk '{print $1}')" = "$expected"
/usr/sbin/digitalwrt-dns-engine --check-config --config "$config" >/dev/null
mkdir "$backup"
cp -p /usr/sbin/digitalwrt-dns-engine "$backup/engine-rc14"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
chmod 700 "$backup"
chmod 600 "$backup/engine.conf" "$backup/uci.config"

restore() {
    echo 'rc16 check failed; restoring rc14' >&2
    if ! opkg --force-downgrade install "$prior" >/dev/null 2>&1; then
        cp "$backup/engine-rc14" /usr/sbin/digitalwrt-dns-engine
        chmod 755 /usr/sbin/digitalwrt-dns-engine
        echo 'Package downgrade failed; old executable copied. Inspect opkg status.' >&2
    fi
    cp "$backup/engine.conf" "$config"
    cp "$backup/uci.config" "$uci"
    /etc/init.d/digitalwrt-dns restart || true
}

if ! opkg install "$package"; then
    restore
    exit 1
fi
if ! cmp -s "$backup/engine.conf" "$config" ||
   ! cmp -s "$backup/uci.config" "$uci" ||
   ! /usr/sbin/digitalwrt-dns-engine --check-config --config "$config" >/dev/null 2>&1; then
    restore
    exit 1
fi
if ! /etc/init.d/digitalwrt-dns restart; then
    restore
    exit 1
fi
sleep 2
if ! /etc/init.d/digitalwrt-dns status | grep -q running ||
   ! nslookup -type=A example.org 127.0.0.1:6053 >/dev/null 2>&1 ||
   ! nslookup -type=A example.org 127.0.0.1 >/dev/null 2>&1 ||
   ! wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc16"'; then
    restore
    exit 1
fi
echo "rc16 running; previous config and executable: $backup"
