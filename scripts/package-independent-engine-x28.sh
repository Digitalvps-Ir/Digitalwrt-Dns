#!/usr/bin/env bash
set -euo pipefail

# Sidecar-only X28 package. Disabled by default; never rewrites dnsmasq.
binary=$(realpath "${1:?ARM64 engine binary required}")
out_dir=$(realpath -m "${2:?output directory required}")
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
name=digitalwrt-dns-engine
version=$(sed -n 's/^version = "\([^"]*\)"$/\1/p' "$repo_dir/engine/Cargo.toml")
[[ "$version" =~ ^[0-9][0-9A-Za-z.+~-]*$ ]]
ipk="$out_dir/${name}_${version}_aarch64_generic.ipk"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

test -f "$binary"
file "$binary" | grep -q 'ELF 64-bit.*ARM aarch64'
needed=$(readelf -d "$binary" | sed -n 's/.*Shared library: \[\([^]]*\)\].*/\1/p' | sort)
test "$needed" = "$(printf 'libc.so\nlibgcc_s.so.1' | sort)"
mkdir -p "$out_dir" "$tmp/control" "$tmp/data/usr/sbin" \
  "$tmp/data/etc/init.d" "$tmp/data/etc/config" \
  "$tmp/data/etc/digitalwrt-dns" "$tmp/data/usr/share/licenses/$name"
install -m 0755 "$binary" "$tmp/data/usr/sbin/digitalwrt-dns-engine"
install -m 0755 "$repo_dir/engine/openwrt/digitalwrt-dns.init" \
  "$tmp/data/etc/init.d/digitalwrt-dns"
install -m 0644 "$repo_dir/engine/openwrt/digitalwrt-dns.config" \
  "$tmp/data/etc/config/digitalwrt-dns"
install -m 0644 "$repo_dir/engine/openwrt/engine.conf" \
  "$tmp/data/etc/digitalwrt-dns/engine.conf"
install -m 0644 "$repo_dir/engine/LICENSE" \
  "$tmp/data/usr/share/licenses/$name/LICENSE"
cat > "$tmp/control/control" <<EOF
Package: $name
Version: $version
Architecture: aarch64_generic
Maintainer: DigitalVPS
Section: net
Priority: optional
Depends: libc, libgcc1
Description: Experimental independent DigitalWRT DNS loopback sidecar for X28 DU; disabled by default
EOF
printf '/etc/config/digitalwrt-dns\n/etc/digitalwrt-dns/engine.conf\n' > "$tmp/control/conffiles"
printf '2.0\n' > "$tmp/debian-binary"
tar -C "$tmp/control" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner \
  -czf "$tmp/control.tar.gz" .
tar -C "$tmp/data" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner \
  -czf "$tmp/data.tar.gz" .
tar -C "$tmp" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner \
  -czf "$ipk" ./debian-binary ./data.tar.gz ./control.tar.gz
(
  cd "$out_dir"
  sha256sum "$(basename "$ipk")" > SHA256SUMS-engine-x28
  sha256sum -c SHA256SUMS-engine-x28
)
printf '%s\n' "$ipk"
