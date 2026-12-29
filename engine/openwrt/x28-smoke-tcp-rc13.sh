#!/bin/sh
# Isolated TCP upstream smoke test; keeps production dnsmasq and port 6053 intact.
set -eu
binary=/tmp/digitalwrt-dns-engine-rc13
log=/tmp/digitalwrt-dns-rc13-tcp-sidecar.log
test -x "$binary"
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc12
pid=
trap 'if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -f "$log"' EXIT INT TERM
"$binary" --listen 127.0.0.1:15354 --tcp-upstream 1.1.1.1:53 \
    --cache-entries 0 --timeout-ms 2000 >"$log" 2>&1 &
pid=$!
sleep 1
kill -0 "$pid"
nslookup -type=A openwrt.org 127.0.0.1:15354 >/dev/null
echo 'rc13 TCP upstream sidecar passed; production DNS unchanged'
