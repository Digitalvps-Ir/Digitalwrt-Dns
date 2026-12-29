#!/bin/sh
# Exact-device, supervised DNS-path cutover. The existing dashboard API stays
# online on a different internal resolver port until it has an independent replacement.
set -eu
backup_dir=/root/digitalwrt-dns-cutover
candidate=/tmp/digitalwrt-dns-production.conf
test "$(uci get smartdns.@smartdns[0].port)" = 6053
test "$(uci get digitalwrt-dns.main.enabled)" = 0
test -r "$candidate"
test "$(grep -c '^listen 127.0.0.1:6053$' "$candidate")" = 1
test "$(grep -c '^listen-extra 192.168.70.1:6053$' "$candidate")" = 1
test ! -e "$backup_dir"
mkdir -m 700 "$backup_dir"
cp /etc/config/smartdns "$backup_dir/smartdns.config"
cp /etc/config/digitalwrt-dns "$backup_dir/digitalwrt-dns.config"
cp /etc/digitalwrt-dns/engine.conf "$backup_dir/engine.conf"
chmod 600 "$backup_dir"/*
touch "$backup_dir/pending"
cp /tmp/x28-rollback.sh "$backup_dir/rollback.sh"
chmod 700 "$backup_dir/rollback.sh"

# The watchdog restores the old resolver if the operator loses access or does
# not explicitly confirm both DNS and the management interface within 10 min.
( sleep 600; if test -e "$backup_dir/pending"; then sh "$backup_dir/rollback.sh" >"$backup_dir/watchdog.log" 2>&1; fi ) </dev/null >/dev/null 2>&1 &
echo "$!" > "$backup_dir/watchdog.pid"

trap 'sh "$backup_dir/rollback.sh" >&2' 0
uci set smartdns.@smartdns[0].port=15360
uci commit smartdns
/etc/init.d/smartdns restart
cp "$candidate" /etc/digitalwrt-dns/engine.conf
chmod 600 /etc/digitalwrt-dns/engine.conf
uci set digitalwrt-dns.main.enabled=1
uci commit digitalwrt-dns
/etc/init.d/digitalwrt-dns enable
/etc/init.d/digitalwrt-dns start
sleep 2
pidof digitalwrt-dns-engine >/dev/null
nslookup -type=A example.com 127.0.0.1:6053 >/dev/null
nslookup -type=A example.com 127.0.0.1 >/dev/null
wget -qO- -T 2 http://127.0.0.1:16081/health >/dev/null
trap - 0
printf 'DNS cutover active; confirm browser and remove %s/pending before 10 min.\n' "$backup_dir"
