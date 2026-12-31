#!/bin/sh
# Upgrade the deployed X28 DU from engine 0.1.4 to 0.1.5.
set -eu

package=$(readlink -f "${1:?0.1.5 IPK required}")
expected="${2:?0.1.5 IPK SHA-256 required}"
prior=$(readlink -f "${3:?0.1.4 rollback IPK required}")
prior_sha=ad0183100eb0b406f98c9922dea777cee80f3a19aa4d4514784cd055ca93c364
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns
engine=/usr/sbin/digitalwrt-dns-engine
service=/etc/init.d/digitalwrt-dns
bridge=/usr/lib/lua/luci/controller/digitalwrt_dns_api.lua

test "$(id -u)" = 0
test "$(uname -m)" = aarch64
test "$(uname -r)" = 4.19.205
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.4
test -r "$config" && test -r "$uci" && test -r "$prior" && test -r "$package"
test "$(sha256sum "$prior" | awk '{print $1}')" = "$prior_sha"
test "$(sha256sum "$package" | awk '{print $1}')" = "$expected"
"$engine" --check-config --config "$config"

dns_ready() {
    lua - "$bridge" <<'LUA'
package.loaded["luci.http"] = {
    getenv = function() return "GET" end,
    status = function(code) assert(code == 200, "DNS readiness returned " .. code) end,
    header = function() end, prepare_content = function() end, write = function() end,
}
assert(loadfile(arg[1]))()
assert(package.loaded["luci.controller.digitalwrt_dns_api"]).read("dns-check")
LUA
}

running_version() {
    wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -Fq "\"version\":\"$1\""
}

dns_ready
running_version 0.1.4
umask 077
mkdir -p /root/digitalwrt-dns-cutover
backup=$(mktemp -d /root/digitalwrt-dns-cutover/v124-XXXXXX)
cp -p "$engine" "$backup/engine"
cp -p "$service" "$backup/service"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
cp -p "$prior" "$backup/engine-0.1.4.ipk"

restore() {
    echo 'Upgrade checks failed. Restoring engine 0.1.4.' >&2
    package_restored=1
    if ! opkg --force-downgrade install "$backup/engine-0.1.4.ipk"; then
        package_restored=0
        cp -p "$backup/engine" "$engine" || return 1
        cp -p "$backup/service" "$service" || return 1
    fi
    cp -p "$backup/engine.conf" "$config" || return 1
    cp -p "$backup/uci.config" "$uci" || return 1
    "$service" restart || return 1
    sleep 2
    running_version 0.1.4 && dns_ready || return 1
    if [ "$package_restored" = 0 ]; then
        echo 'Previous DNS runtime restored. Package metadata still needs repair.' >&2
    fi
}
trap 'if ! restore; then echo "Rollback could not be verified: $backup" >&2; fi' EXIT
trap 'exit 130' INT TERM HUP

opkg install "$package"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.5
cmp -s "$backup/engine.conf" "$config"
cmp -s "$backup/uci.config" "$uci"
"$engine" --check-config --config "$config"
"$service" restart
sleep 2
running_version 0.1.5
dns_ready
trap - EXIT
printf '0.1.5 running. Verified DNS and rollback files: %s\n' "$backup"
