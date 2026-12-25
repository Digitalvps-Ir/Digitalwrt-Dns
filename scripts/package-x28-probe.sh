#!/usr/bin/env bash
set -euo pipefail

# Sidecar package for physical-device acceptance. No init script or config edits.
# Usage: package-x28-probe.sh RESOLVER PLUGIN OUT_DIR
resolver=$(realpath "${1:?resolver path required}")
plugin=$(realpath "${2:?plugin path required}")
out_dir=$(realpath -m "${3:?output directory required}")
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
version=0.1.0-rc2
name=digitalwrt-dns-x28-probe
ipk="$out_dir/${name}_${version}_aarch64_generic.ipk"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

test -f "$resolver" && test -f "$plugin"
file "$resolver" "$plugin" | grep -c 'ARM aarch64' | grep -qx 2
mkdir -p "$out_dir" "$tmp/control" "$tmp/data/usr/lib/$name" "$tmp/data/usr/share/licenses/$name"
install -m 0755 "$resolver" "$tmp/data/usr/lib/$name/resolver"
install -m 0644 "$plugin" "$tmp/data/usr/lib/$name/api.so"
install -m 0644 "$repo_dir/core/LICENSE" "$tmp/data/usr/share/licenses/$name/LICENSE"
cat > "$tmp/control/control" <<EOF
Package: $name
Version: $version
Architecture: aarch64_generic
Maintainer: DigitalVPS
Section: net
Priority: optional
Depends: libc, libgcc1, libopenssl3
Description: Isolated DigitalWRT DNS binaries for X28 DU acceptance testing; no service changes
EOF
printf '2.0\n' > "$tmp/debian-binary"
tar -C "$tmp/control" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -czf "$tmp/control.tar.gz" .
tar -C "$tmp/data" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -czf "$tmp/data.tar.gz" .
tar -C "$tmp" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner \
  -czf "$ipk" ./debian-binary ./data.tar.gz ./control.tar.gz
tar -tzf "$ipk"
sha256sum "$ipk"
