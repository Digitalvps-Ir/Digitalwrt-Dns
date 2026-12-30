#!/bin/sh
# Exact X28 DU upgrade from the verified rc19 deployment and rc26 LuCI bridge.
set -eu

package=$(readlink -f "${1:?0.1.1 IPK required}")
expected="${2:?0.1.1 IPK SHA-256 required}"
prior=$(readlink -f "${3:?rc19 rollback IPK required}")
prior_sha=1903a2b7a123347a5000e807aa1052aba4ae7091d07e961a94fa6ea0a79abe59
config=/etc/digitalwrt-dns/engine.conf
uci=/etc/config/digitalwrt-dns
engine=/usr/sbin/digitalwrt-dns-engine
service=/etc/init.d/digitalwrt-dns
bridge=/usr/lib/lua/luci/controller/digitalwrt_dns_api.lua

test "$(id -u)" = 0
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc19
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
dns_ready

umask 077
backup=$(mktemp -d /root/digitalwrt-dns-cutover/stable-XXXXXX)
cp -p "$engine" "$backup/engine"
cp -p "$service" "$backup/service"
cp -p "$config" "$backup/engine.conf"
cp -p "$uci" "$backup/uci.config"
cp -p "$prior" "$backup/engine-rc19.ipk"

restore() {
    echo 'Stable engine checks failed. Restoring rc19.' >&2
    if ! opkg --force-downgrade install "$backup/engine-rc19.ipk"; then
        cp -p "$backup/engine" "$engine" || return 1
        cp -p "$backup/service" "$service" || return 1
    fi
    cp -p "$backup/engine.conf" "$config" || return 1
    cp -p "$backup/uci.config" "$uci" || return 1
    "$service" restart || return 1
    sleep 2
    dns_ready
}
trap 'if ! restore; then echo "Rollback could not be verified: $backup" >&2; fi' EXIT
trap 'exit 130' INT TERM HUP

opkg install "$package"
cmp -s "$backup/engine.conf" "$config"
cmp -s "$backup/uci.config" "$uci"
"$engine" --check-config --config "$config"
"$service" restart
sleep 2
dns_ready
wget -qO- -T 3 http://127.0.0.1:16081/v1/status | grep -q '"version":"0.1.1"'
trap - EXIT
printf '0.1.1 running. Verified DNS and rollback files: %s\n' "$backup"
