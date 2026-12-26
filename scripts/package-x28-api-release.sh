#!/usr/bin/env bash
set -euo pipefail

# Package the exact tested X28 API plugin beside the architecture-neutral UI.
# Usage: package-x28-api-release.sh PLUGIN_SO DIST_DIR VERSION
plugin=$(realpath "${1:?ARM64 plugin path required}")
dist=$(realpath -m "${2:?release directory required}")
version=${3:?release version required}
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
[[ $version =~ ^[0-9A-Za-z][0-9A-Za-z.+-]*$ ]]
test -f "$plugin"
file "$plugin" | grep -q 'ARM aarch64'
mkdir -p "$dist"
asset="digitalwrt-dns-x28-api-$version.so"
install -m 0644 "$plugin" "$dist/$asset"
install -m 0755 "$repo/scripts/install-x28-terminal-plugin.sh" "$dist/install-x28-terminal-plugin.sh"
(cd "$dist" && sha256sum "$asset" install-x28-terminal-plugin.sh > SHA256SUMS-X28)
cat "$dist/SHA256SUMS-X28"
