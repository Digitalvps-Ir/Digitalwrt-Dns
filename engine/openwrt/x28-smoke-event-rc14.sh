#!/bin/sh
# Isolated failure event smoke test; production port 6053 is never touched.
set -eu
binary=/tmp/digitalwrt-dns-engine-rc14
log=/tmp/digitalwrt-dns-rc14-event-sidecar.log
test -x "$binary"
test "$(awk '/^Package: digitalwrt-dns-engine$/{getline; print $2; exit}' /usr/lib/opkg/status)" = 0.1.0-rc14
pid=
trap 'if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -f "$log"' EXIT INT TERM
"$binary" --listen 127.0.0.1:15355 --control-listen 127.0.0.1:16083 \
    --upstream 127.0.0.1:9 --timeout-ms 300 --cache-entries 0 \
    --event-log-entries 4 >"$log" 2>&1 &
pid=$!
sleep 1
kill -0 "$pid"
/usr/bin/timeout 3 nslookup -type=A example.com 127.0.0.1:15355 >/dev/null 2>&1 || true
events=$(wget -qO- -T 2 http://127.0.0.1:16083/v1/log)
printf '%s\n' "$events" | grep -q '"capacity":4'
printf '%s\n' "$events" | grep -q '"kind":"upstream_failed"'
cleared=$(wget -qO- -T 2 --post-data='' http://127.0.0.1:16083/v1/log/clear)
printf '%s\n' "$cleared" | grep -Eq '"cleared":[1-9]'
test "$(wget -qO- -T 2 http://127.0.0.1:16083/v1/log)" = '{"capacity":4,"events":[]}'
echo 'rc14 failure event and clear passed on sidecar; production DNS unchanged'
