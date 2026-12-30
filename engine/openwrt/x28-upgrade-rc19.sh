#!/bin/sh
# Upgrade the supervised X28 DU installation with a verified rc18 rollback package.
set -eu

package=${1:?rc19 IPK required}
expected=${2:?rc19 IPK SHA-256 required}
prior=${3:?rc18 rollback IPK required}
prior_sha=e8e3e333650d623cd1c2641c362e1c70cf7540fb2140ece1ecd1fab4dcf81b73
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns
engine=/usr/sbin/digitalwrt-dns-engine
service=/etc/init.d/digitalwrt-dns

test "$(id -u)" = 0
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc18
test -r "$config" && test -r "$uci" && test -r "$prior" && test -r "$package"
test "$(sha256sum "$prior" | awk '{print $1}')" = "$prior_sha"
test "$(sha256sum "$package" | awk '{print $1}')" = "$expected"
"$engine" --check-config --config "$config"
"$service" status | grep -q running
nslookup -type=A example.org 127.0.0.1 >/dev/null

umask 077
backup=$(mktemp -d /root/digitalwrt-dns-cutover/rc19-XXXXXX)
cp -p "$engine" "$backup/engine"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
cp -p "$prior" "$backup/engine-rc18.ipk"

restore() {
    echo 'rc19 checks failed. Restoring rc18.' >&2
    opkg --force-downgrade install "$backup/engine-rc18.ipk" ||
        cp -p "$backup/engine" "$engine"
    cp -p "$backup/engine.conf" "$config"
    cp -p "$backup/uci.config" "$uci"
    "$service" restart
}

if opkg install "$package" &&
   cmp -s "$backup/engine.conf" "$config" &&
   cmp -s "$backup/uci.config" "$uci" &&
   "$engine" --check-config --config "$config" &&
   "$service" restart; then
    sleep 2
    if "$service" status | grep -q running &&
       nslookup -type=A example.org 127.0.0.1:6053 >/dev/null &&
       nslookup -type=A example.org 127.0.0.1 >/dev/null &&
       wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc19"'; then
        echo "rc19 running. Rollback files: $backup"
        exit 0
    fi
fi
restore
exit 1
