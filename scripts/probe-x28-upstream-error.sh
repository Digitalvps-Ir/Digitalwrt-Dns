#!/bin/sh
# SPDX-License-Identifier: MIT
# Diagnose a copied candidate ELF on loopback; never touches port 53 or UCI.
set -eu
binary=${1:-/tmp/dwrt-dns-candidate}
pid=
cleanup() {
    if [ -n "$pid" ]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -f /tmp/dwrt-dns-error-probe.log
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
            endpoint="$host=$ip:853"
        else
            endpoint="$host/dns-query=$ip:443"
        fi
        "$binary" --listen 127.0.0.1:15353 \
            --control-listen 127.0.0.1:16081 \
            "--$transport" "$endpoint" --timeout-ms 4000 \
            --workers 1 --cache-entries 0 \
            </dev/null >/tmp/dwrt-dns-error-probe.log 2>&1 &
        pid=$!
        sleep 1
        printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
            timeout 7 nc 127.0.0.1 15353 >/dev/null
        printf '%s %s: ' "$provider" "$transport"
        /usr/sbin/wget -qO- -T 1 http://127.0.0.1:16081/v1/upstreams
        printf '\n'
        cleanup
        pid=
    done
done
