#!/bin/sh
# Read process RSS while the independent engine runs only as a loopback sidecar.
set -eu
engine=${1:-/usr/sbin/digitalwrt-dns-engine}
bench=${2:-/tmp/dwrt-bench-dns}
"$engine" --config /etc/digitalwrt-dns/engine.conf </dev/null >/tmp/dwrt-memory-probe.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f /tmp/dwrt-memory-probe.log' EXIT INT TERM
sleep 1
kill -0 "$pid"
old=$(pidof smartdns | awk '{print $1}')
test -n "$old"
printf 'DigitalWRT DNS sidecar: '
grep '^VmRSS:' "/proc/$pid/status"
printf 'Installed SmartDNS: '
grep '^VmRSS:' "/proc/$old/status"
"$bench" 15353 warm 60
printf 'DigitalWRT DNS after benchmark: '
grep '^VmRSS:' "/proc/$pid/status"
