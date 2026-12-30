#!/bin/sh
# Upgrade the supervised X28 DU installation with a verified rc17 rollback package.
set -eu

package=${1:?rc18 IPK required}
expected=${2:?rc18 IPK SHA-256 required}
prior=${3:?rc17 rollback IPK required}
prior_sha=973d6176eb65a57adec2c5469e44916d97bd37733207aa3628fbd93a66ba76bd
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns
engine=/usr/sbin/digitalwrt-dns-engine
service=/etc/init.d/digitalwrt-dns

test "$(id -u)" = 0
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc17
test -r "$config" && test -r "$uci" && test -r "$prior" && test -r "$package"
test "$(sha256sum "$prior" | awk '{print $1}')" = "$prior_sha"
test "$(sha256sum "$package" | awk '{print $1}')" = "$expected"
"$engine" --check-config --config "$config"
"$service" status | grep -q running
nslookup -type=A example.org 127.0.0.1 >/dev/null

umask 077
backup=$(mktemp -d /root/digitalwrt-dns-cutover/rc18-XXXXXX)
cp -p "$engine" "$backup/engine"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
cp -p "$prior" "$backup/engine-rc17.ipk"

restore() {
    echo 'rc18 checks failed. Restoring rc17.' >&2
    opkg --force-downgrade install "$backup/engine-rc17.ipk" ||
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
       wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.0-rc18"'; then
        echo "rc18 running. Rollback files: $backup"
        exit 0
    fi
fi
restore
exit 1
