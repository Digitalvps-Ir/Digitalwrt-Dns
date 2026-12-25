#!/usr/bin/env bash
set -euo pipefail

# Verify the sidecar package contents and run its exact binaries under QEMU.
ipk=$(realpath "${1:?probe ipk required}")
sdk_root=$(realpath "${2:?SDK root-armsr required}")
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
tar -xOzf "$ipk" ./debian-binary > "$tmp/debian-binary"
tar -xOzf "$ipk" ./control.tar.gz > "$tmp/control.tar.gz"
tar -xOzf "$ipk" ./data.tar.gz > "$tmp/data.tar.gz"
test "$(cat "$tmp/debian-binary")" = 2.0
mkdir "$tmp/root"
tar -C "$tmp/root" -xzf "$tmp/data.tar.gz"
test -f "$tmp/root/usr/lib/digitalwrt-dns-x28-probe/resolver"
test -f "$tmp/root/usr/lib/digitalwrt-dns-x28-probe/api.so"
python3 "$repo_dir/scripts/smoke-x28-qemu.py" "$sdk_root" \
  "$tmp/root/usr/lib/digitalwrt-dns-x28-probe/resolver" \
  "$tmp/root/usr/lib/digitalwrt-dns-x28-probe/api.so"
sha256sum "$ipk"
