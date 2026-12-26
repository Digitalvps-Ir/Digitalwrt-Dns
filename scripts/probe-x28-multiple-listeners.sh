#!/bin/sh
# Two loopback UDP/TCP sidecar listeners; no production port or config changes.
set -eu
engine=${1:-/tmp/dwrt-multi-engine}
bench=${2:-/tmp/dwrt-bench-dns}
log=/tmp/dwrt-multi-listener.log
"$engine" --config /etc/digitalwrt-dns/engine.conf \
    --listen-extra 127.0.0.1:15354 \
    --address local.multi=192.0.2.19 </dev/null >"$log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f "$log"' EXIT INT TERM
sleep 1
kill -0 "$pid"
"$bench" 15353 warm 20
"$bench" 15354 warm 20
for port in 15353 15354; do
    reply=$(printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
        timeout 7 nc 127.0.0.1 "$port" | hexdump -C -n 16)
    printf '%s\n' "$reply" | grep -q 'd0 17 81 80'
done
printf 'PASS: both X28 loopback UDP and TCP listeners answered\n'
