#!/bin/sh
# Limited local sidecar comparison. Never changes dnsmasq or port 53.
set -eu
bench=${1:-/tmp/dwrt-bench-dns}
engine=${2:-/usr/sbin/digitalwrt-dns-engine}
log=/tmp/dwrt-bench-engine.log
"$engine" --config /etc/digitalwrt-dns/engine.conf </dev/null >"$log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f "$log"' EXIT INT TERM
sleep 1
kill -0 "$pid"
for port in 6053 15353 15353 6053; do
    "$bench" "$port" warm 60
done
for port in 6053 15353 15353 6053; do
    "$bench" "$port" miss 20
done
printf 'original_dns='
"$bench" 53 warm 20
