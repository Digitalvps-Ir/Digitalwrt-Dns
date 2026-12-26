#!/bin/sh
# Runs only the imported loopback candidate and cleans its process on exit.
set -eu
config=${1:-/tmp/dwrt-x28-imported-sidecar.conf}
test -r "$config"
test "$(grep -c '^listen 127.0.0.1:15353$' "$config")" -eq 1
test "$(grep -c '^control-listen 127.0.0.1:16081$' "$config")" -eq 1
/usr/sbin/digitalwrt-dns-engine --config "$config" --cache-entries 0 </dev/null \
    >/tmp/dwrt-x28-import-probe.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f /tmp/dwrt-x28-import-probe.log' EXIT INT TERM
sleep 1
failures=0
for attempt in 1 2 3 4 5 6 7 8; do
    reply=$(printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
        timeout 30 nc 127.0.0.1 15353 | hexdump -C -n 16)
    printf 'upstream attempt %s: %s\n' "$attempt" "$(printf '%s\n' "$reply" | head -n 1)"
    printf '%s\n' "$reply" | grep -q 'd0 17 81 80' || failures=$((failures + 1))
done
wget -qO- http://127.0.0.1:16081/stats
printf '\n'
test "$failures" -eq 0
