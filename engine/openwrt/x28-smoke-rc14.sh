#!/bin/sh
# Read-only production path: exercise rc14 on independent loopback sidecar ports.
set -eu
binary=/tmp/digitalwrt-dns-engine-rc14
config=/tmp/digitalwrt-dns-rc14-sidecar.conf
log=/tmp/digitalwrt-dns-rc14-sidecar.log
test -x "$binary"
test -r /etc/digitalwrt-dns/engine.conf
test "$(awk '/^Package: digitalwrt-dns-engine$/{getline; print $2; exit}' /usr/lib/opkg/status)" = 0.1.0-rc13
test ! -e "$config"
pid=
sed -e 's/^listen 127\.0\.0\.1:6053$/listen 127.0.0.1:15353/' \
    -e '/^listen-extra /d' \
    -e 's/^control-listen 127\.0\.0\.1:16081$/control-listen 127.0.0.1:16082/' \
    /etc/digitalwrt-dns/engine.conf > "$config"
trap 'if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -f "$config" "$log"' EXIT INT TERM
"$binary" --check-config --config "$config" >/dev/null
"$binary" --config "$config" >"$log" 2>&1 &
pid=$!
sleep 1
kill -0 "$pid"
nslookup -type=A openwrt.org 127.0.0.1:15353 >/dev/null
nslookup -type=A openwrt.org 127.0.0.1:15353 >/dev/null
before=$(wget -qO- -T 2 http://127.0.0.1:16082/v1/status)
printf '%s\n' "$before" | grep -q '"version":"0.1.0-rc14"'
printf '%s\n' "$before" | grep -Eq '"cache_entries":[1-9]'
flushed=$(wget -qO- -T 2 --post-data='' http://127.0.0.1:16082/v1/cache/flush)
printf '%s\n' "$flushed" | grep -Eq '"cleared":[1-9]'
after=$(wget -qO- -T 2 http://127.0.0.1:16082/v1/status)
printf '%s\n' "$after" | grep -q '"cache_entries":0'
events=$(wget -qO- -T 2 http://127.0.0.1:16082/v1/log)
printf '%s\n' "$events" | grep -q '"capacity":64'
cleared_events=$(wget -qO- -T 2 --post-data='' http://127.0.0.1:16082/v1/log/clear)
printf '%s\n' "$cleared_events" | grep -Eq '"cleared":[0-9]+'
nslookup -type=A openwrt.org 127.0.0.1:15353 >/dev/null
echo 'rc14 sidecar DNS, cache flush and event log passed; production DNS unchanged'
