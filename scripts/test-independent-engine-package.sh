#!/usr/bin/env bash
set -euo pipefail

ipk=$(realpath "${1:?X28 engine IPK required}")
binary=$(realpath "${2:?source engine binary required}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
tar -C "$tmp" -xzf "$ipk"
test "$(cat "$tmp/debian-binary")" = 2.0
mkdir "$tmp/control" "$tmp/data"
tar -C "$tmp/control" -xzf "$tmp/control.tar.gz"
tar -C "$tmp/data" -xzf "$tmp/data.tar.gz"
grep -qx 'Architecture: aarch64_generic' "$tmp/control/control"
grep -qx 'Depends: libc, libgcc1' "$tmp/control/control"
cmp "$binary" "$tmp/data/usr/sbin/digitalwrt-dns-engine"
grep -q "option enabled '0'" "$tmp/data/etc/config/digitalwrt-dns"
grep -q '^listen 127.0.0.1:15353$' "$tmp/data/etc/digitalwrt-dns/engine.conf"
sh -n "$tmp/data/etc/init.d/digitalwrt-dns"
test "$(stat -c '%a' "$tmp/data/etc/init.d/digitalwrt-dns")" = 755
test "$(stat -c '%a' "$tmp/data/usr/sbin/digitalwrt-dns-engine")" = 755
printf 'PASS: package metadata, bytes, disabled config, sidecar bind and init syntax\n'
