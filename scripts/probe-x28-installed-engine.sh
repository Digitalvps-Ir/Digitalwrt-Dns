#!/bin/sh
# Read-only probe for the disabled-by-default sidecar package after manual start.
set -eu
reply=$(printf '\000\035\320\027\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
    timeout 7 nc 127.0.0.1 15353 | hexdump -C -n 16)
printf '%s\n' "$reply"
printf '%s\n' "$reply" | grep -q 'd0 17 81 80'
wget -qO- http://127.0.0.1:16081/stats
printf '\n'
