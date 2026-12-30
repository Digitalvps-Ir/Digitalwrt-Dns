#!/bin/sh
# Upgrade the supervised X28 DU installation with a verified rc16 rollback package.
set -eu

package=${1:?rc17 IPK required}
expected=${2:?rc17 IPK SHA-256 required}
prior=${3:?rc16 rollback IPK required}
prior_sha=f4d090c1f13663e89abdc961cb7deb5d2b5a961c2706939d42464cbfd56afd1d
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns
engine=/usr/sbin/digitalwrt-dns-engine
service=/etc/init.d/digitalwrt-dns

test "$(id -u)" = 0
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc16
test -r "$config" && test -r "$uci" && test -r "$prior" && test -r "$package"
test "$(sha256sum "$prior" | awk '{print $1}')" = "$prior_sha"
test "$(sha256sum "$package" | awk '{print $1}')" = "$expected"
"$engine" --check-config --config "$config"
"$service" status | grep -q running
nslookup -type=A example.org 127.0.0.1 >/dev/null

umask 077
backup=$(mktemp -d /root/digitalwrt-dns-cutover/rc17-XXXXXX)
cp -p "$engine" "$backup/engine"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
cp -p "$prior" "$backup/engine-rc16.ipk"

restore() {
    echo 'rc17 checks failed. Restoring rc16.' >&2
    opkg --force-downgrade install "$backup/engine-rc16.ipk" ||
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
       wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc17"'; then
        echo "rc17 running. Rollback files: $backup"
        exit 0
    fi
fi
restore
exit 1
