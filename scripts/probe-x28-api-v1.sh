#!/bin/sh
# Probe the new loopback-only read API without changing the installed package.
set -eu
binary=${1:-/tmp/dwrt-engine-v1-probe}
if [ "$#" -gt 0 ]; then shift; fi
"$binary" --config /etc/digitalwrt-dns/engine.conf --query-log-entries 8 --analytics-entries 8 --time-buckets yes "$@" </dev/null \
    >/tmp/dwrt-engine-v1-probe.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f /tmp/dwrt-engine-v1-probe.log' EXIT INT TERM
sleep 1
reply=$(printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
    timeout 7 nc 127.0.0.1 15353 | hexdump -C -n 16)
printf '%s\n' "$reply" | grep -q 'd0 17 81 80'
status=$(wget -qO- http://127.0.0.1:16081/v1/status)
metrics=$(wget -qO- http://127.0.0.1:16081/v1/metrics)
domains=$(wget -qO- http://127.0.0.1:16081/v1/top/domains)
clients=$(wget -qO- http://127.0.0.1:16081/v1/top/clients)
hourly=$(wget -qO- http://127.0.0.1:16081/v1/stats/hourly)
daily=$(wget -qO- http://127.0.0.1:16081/v1/stats/daily)
upstreams=$(wget -qO- http://127.0.0.1:16081/v1/upstreams)
queries=$(wget -qO- http://127.0.0.1:16081/v1/queries)
printf '%s\n%s\n%s\n%s\n%s\n%s\n' "$status" "$metrics" "$domains" "$clients" "$upstreams" "$queries"
printf '%s\n' "$status" | grep -q '"queries":1'
printf '%s\n' "$metrics" | grep -q '"completed":1'
printf '%s\n' "$domains" | grep -q '"domain":"example.com"'
printf '%s\n' "$clients" | grep -q '"client":"127.0.0.1"'
printf '%s\n' "$hourly" | grep -q '"enabled":true'
printf '%s\n' "$daily" | grep -q '"enabled":true'
printf 'PASS: hourly and daily counters are enabled\n'
printf '%s\n' "$upstreams" | grep -q '"attempts":1'
printf '%s\n' "$queries" | grep -q '"domain":"example.com"'
