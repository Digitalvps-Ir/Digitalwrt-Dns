#!/bin/sh
# Run under /tmp on the X28 with the dedicated, compiled tap-client.
set -eu
engine="$1"
client="$2"
name="$3"
dev=dwrt-mac-test
! ip link show dev "$dev" >/dev/null 2>&1
test -z "$(ip route show exact 192.0.2.0/29)"
ip tuntap add dev "$dev" mode tap
fixture1= fixture2= resolver=
allow=no
cleanup() {
    for pid in "$resolver" "$fixture1" "$fixture2"; do
        if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; fi
    done
    if [ "$allow" = yes ]; then iptables -w -D INPUT -i "$dev" -d 192.0.2.1 -p udp --dport 55355 -j ACCEPT; fi
    ip tuntap del dev "$dev" mode tap
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
ip addr add 192.0.2.1/29 dev "$dev"
ip link set dev "$dev" up
iptables -w -I INPUT 1 -i "$dev" -d 192.0.2.1 -p udp --dport 55355 -j ACCEPT
allow=yes
lua upstream.lua 55351 41 >mac-default.log 2>&1 &
fixture1=$!
lua upstream.lua 55352 42 >mac-office.log 2>&1 &
fixture2=$!
"$engine" --listen 192.0.2.1:55355 --control-listen 127.0.0.1:15681 --upstream 127.0.0.1:55351 --group-upstream office,udp,127.0.0.1:55352 --mac-interface "$dev" --client-group mac:02:58:28:00:00:02=office --client-block mac:02:58:28:00:00:02=.deny.fixture.test --cache-entries 256 >mac-engine.log 2>&1 &
resolver=$!
sleep 1
kill -0 "$resolver"
./tap-client "$client" "$name"
