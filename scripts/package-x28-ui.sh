#!/usr/bin/env bash
# Assemble the X28 DU installer for the audited 1.3.0 LuCI release.
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
output=$(realpath "${1:?Pass the directory created by package-ui.sh for v1.3.0}")
stage_name=x28-du-1.3.0
stage="$output/$stage_name"
mkdir -p "$stage"
cp "$repo_dir/scripts/install-x28-ui.sh" "$stage/"
cp "$output"/{install-ui-openwrt.sh,digitalwrt-dns-luci-shell.js,digitalwrt-dns-shell.css,digitalwrt-dns-luci-menu.json,digitalwrt-dns-ui-1.3.0.tar.gz} "$stage/"
(
    cd "$stage"
    sha256sum digitalwrt-dns-ui-1.3.0.tar.gz digitalwrt-dns-luci-shell.js digitalwrt-dns-shell.css \
        digitalwrt-dns-luci-menu.json install-ui-openwrt.sh install-x28-ui.sh > SHA256SUMS
    sha256sum -c SHA256SUMS
)
tar -C "$output" -czf "$output/digitalwrt-dns-x28-du-1.3.0.tar.gz" "$stage_name"
(
    cd "$output"
    sha256sum digitalwrt-dns-x28-du-1.3.0.tar.gz digitalwrt-dns-ui-1.3.0.tar.gz \
        digitalwrt-dns-ui-1.3.0.zip > SHA256SUMS-release
    sha256sum -c SHA256SUMS-release
)
