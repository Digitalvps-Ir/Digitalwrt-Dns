#!/bin/sh
set -eu
engine="$1"
samples="${2:-2500}"
rate="${3:-100}"
baseline="${4:-}"
test -x "$engine" && test -x ./bench
test -z "$baseline" || test -x "$baseline"
pid=''
upstream=''
stop_resolver() {
    if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; fi
    pid=
}
cleanup() {
    stop_resolver
    if [ -n "$upstream" ]; then kill "$upstream" 2>/dev/null || :; wait "$upstream" 2>/dev/null || :; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
cat > smartdns-lab.conf <<EOF
bind 127.0.0.1:55360
bind-tcp 127.0.0.1:55360
server 127.0.0.1:55351
cache-size 256
cache-persist no
prefetch-domain no
serve-expired no
speed-check-mode none
dualstack-ip-selection no
rr-ttl-min 0
log-level error
log-file $PWD/smartdns-lab.log
audit-enable no
EOF
lua upstream.lua 55351 41 > upstream-lab.log 2>&1 &
upstream=$!
sleep 1
kill -0 "$upstream"
ticks() { awk '{print $14+$15}' "/proc/$pid/stat"; }
stats() { awk '/^(VmRSS|VmHWM|Threads):/ {printf "%s%s ",$1,$2} END{print ""}' "/proc/$pid/status"; }
run() {
    name="$1" mode="$2"
    if [ "$name" != smartdns ]; then
        binary="$engine"
        if [ "$name" = digitalwrt-baseline ]; then binary="$baseline"; fi
        "$binary" --listen 127.0.0.1:55360 --control-listen 127.0.0.1:15681 --upstream 127.0.0.1:55351 --cache-entries 256 --workers 2 --query-log-entries 0 --analytics-entries 0 --event-log-entries 0 --time-buckets no > digitalwrt-lab.log 2>&1 &
    else
        /usr/sbin/smartdns -f -p - -c "$PWD/smartdns-lab.conf" > smartdns-stdout.log 2>&1 &
    fi
    pid=$!
    sleep 1
    if ! kill -0 "$pid" 2>/dev/null; then
        tail -15 digitalwrt-lab.log smartdns-stdout.log smartdns-lab.log 2>/dev/null || :
        exit 1
    fi
    before="$(ticks)"
    idle="$(stats)"
    printf 'resolver=%s ' "$name"
    ./bench "$mode" "$samples" "$rate"
    after="$(ticks)"
    printf 'resources %s %s user_system_jiffies=%s idle=[%s] end=[%s]\n' "$name" "$mode" "$((after-before))" "$idle" "$(stats)"
    stop_resolver
}
if [ "${5:-}" = cold ]; then
    test -n "$baseline"
    set -- digitalwrt:cold smartdns:cold digitalwrt-baseline:cold \
        digitalwrt-baseline:cold smartdns:cold digitalwrt:cold
elif [ -z "$baseline" ]; then
    set -- digitalwrt:warm smartdns:warm smartdns:cold digitalwrt:cold \
        smartdns:warm digitalwrt:warm digitalwrt:cold smartdns:cold
else
    set -- digitalwrt-baseline:warm digitalwrt:warm smartdns:warm \
        smartdns:cold digitalwrt:cold digitalwrt-baseline:cold \
        smartdns:warm digitalwrt:warm digitalwrt-baseline:warm \
        digitalwrt-baseline:cold digitalwrt:cold smartdns:cold
fi
for spec do run "${spec%:*}" "${spec#*:}"; done
