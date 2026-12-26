#!/bin/sh
# Read-only DNS probes. Run on X28 after copying the experimental ELF to /tmp.
set -eu
binary=${1:-/tmp/dwrt-dns-tls-probe}
port=15353
pid=
cleanup() {
    if [ -n "$pid" ]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -f /tmp/dwrt-dns-tls-sidecar.log
}
trap cleanup EXIT INT TERM
for provider in google cloudflare digitaldns; do
    case "$provider" in
        google) host=dns.google; ip=8.8.8.8 ;;
        cloudflare) host=one.one.one.one; ip=1.1.1.1 ;;
        digitaldns) host=dns.digitalvps.ir; ip=185.118.15.14 ;;
    esac
    for transport in dot doh; do
        if [ "$transport" = dot ]; then
            flag=--dot
            upstream="$host=$ip:853"
        else
            flag=--doh
            upstream="$host/dns-query=$ip:443"
        fi
        "$binary" --listen "127.0.0.1:$port" "$flag" "$upstream" \
            --timeout-ms 4000 --workers 1 --cache-entries 0 \
            </dev/null >/tmp/dwrt-dns-tls-sidecar.log 2>&1 &
        pid=$!
        sleep 1
        printf '%s %s: ' "$provider" "$transport"
        # TCP DNS message: two-byte length, ID d017, example.com A/IN.
        printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
            timeout 7 nc 127.0.0.1 "$port" | hexdump -C -n 16
        if [ "$provider" = digitaldns ]; then
            printf 'second query: '
            printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
                timeout 7 nc 127.0.0.1 "$port" | hexdump -C -n 16
            netstat -ant 2>/dev/null | grep '185.118.15.14' || true
        fi
        grep '^VmRSS:' "/proc/$pid/status" || true
        grep 'upstream error:' /tmp/dwrt-dns-tls-sidecar.log | head -2 || true
        cleanup
        pid=
    done
done
