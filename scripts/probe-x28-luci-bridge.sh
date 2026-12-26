#!/bin/sh
# SPDX-License-Identifier: MIT
# Sidecar and LuCI transport probe. Does not change UCI or production DNS.
set -eu
pid=
cleanup() {
    if [ -n "$pid" ]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -f /tmp/dwrt-luci-bridge-probe.log
}
trap cleanup EXIT INT TERM
test "$(uci -q get digitalwrt-dns.main.enabled)" = 0
test -r /usr/lib/lua/luci/controller/digitalwrt_dns_api.lua
test -r /usr/share/luci/menu.d/luci-app-digitalwrt-dns-api.json
if /usr/sbin/wget -qO- -T 1 http://127.0.0.1:16081/v1/status >/dev/null 2>&1; then
    echo 'control port already occupied' >&2
    exit 1
fi
/usr/sbin/digitalwrt-dns-engine --config /etc/digitalwrt-dns/engine.conf \
    </dev/null >/tmp/dwrt-luci-bridge-probe.log 2>&1 &
pid=$!
sleep 1
for path in status metrics upstreams queries top/domains top/clients stats/hourly stats/daily; do
    body=$(/usr/bin/timeout 2 /usr/sbin/wget -qO- -T 1 "http://127.0.0.1:16081/v1/$path")
    case "$body" in
        \{*\}) echo "sidecar /v1/$path: JSON" ;;
        *) echo "invalid response: $path" >&2; exit 1 ;;
    esac
done
code=$(curl -ksS -o /dev/null -w '%{http_code}' \
    https://127.0.0.1/cgi-bin/luci/admin/services/digitalwrt-dns-api/status)
test "$code" = 403
echo 'LuCI without login: 403'
