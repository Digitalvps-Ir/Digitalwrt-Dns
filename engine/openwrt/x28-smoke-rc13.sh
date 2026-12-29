#!/bin/sh
# Read-only production path: exercise rc13 on independent loopback sidecar ports.
set -eu
binary=/tmp/digitalwrt-dns-engine-rc13
config=/tmp/digitalwrt-dns-rc13-sidecar.conf
log=/tmp/digitalwrt-dns-rc13-sidecar.log
test -x "$binary"
test -r /etc/digitalwrt-dns/engine.conf
test "$(opkg list-installed digitalwrt-dns-engine | awk '{print $3}')" = 0.1.0-rc12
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
printf '%s\n' "$before" | grep -q '"version":"0.1.0-rc13"'
printf '%s\n' "$before" | grep -Eq '"cache_entries":[1-9]'
flushed=$(wget -qO- -T 2 --post-data='' http://127.0.0.1:16082/v1/cache/flush)
printf '%s\n' "$flushed" | grep -Eq '"cleared":[1-9]'
after=$(wget -qO- -T 2 http://127.0.0.1:16082/v1/status)
printf '%s\n' "$after" | grep -q '"cache_entries":0'
nslookup -type=A openwrt.org 127.0.0.1:15353 >/dev/null
echo 'rc13 sidecar DNS and cache flush passed; production DNS unchanged'
