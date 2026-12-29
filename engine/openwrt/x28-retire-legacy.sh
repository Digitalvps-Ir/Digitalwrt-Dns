#!/bin/sh
# Keep the old package for rollback, but stop its process after the independent
# LuCI view and resolver both pass live checks.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
test -r "$backup_dir/rollback.sh"
test "$(uci get digitalwrt-dns.main.enabled)" = 1
test -r /usr/share/luci/menu.d/digitalwrt-dns.json
nslookup -type=A example.com 127.0.0.1:6053 >/dev/null
touch "$backup_dir/legacy-stop-pending"
( sleep 300; if test -e "$backup_dir/legacy-stop-pending"; then /etc/init.d/smartdns enable; /etc/init.d/smartdns start; fi ) </dev/null >/dev/null 2>&1 &
/etc/init.d/smartdns disable
/etc/init.d/smartdns stop
sleep 1
if pidof smartdns >/dev/null ||
   ! pidof digitalwrt-dns-engine >/dev/null ||
   ! nslookup -type=A example.com 127.0.0.1 >/dev/null ||
   ! wget -qO- -T 2 http://127.0.0.1:16081/v1/status >/dev/null; then
    /etc/init.d/smartdns enable
    /etc/init.d/smartdns start
    rm -f "$backup_dir/legacy-stop-pending"
    echo 'Legacy service stop failed; restored it' >&2
    exit 1
fi
echo 'Independent DNS is active and old process is stopped; confirm LuCI before 5 min'
