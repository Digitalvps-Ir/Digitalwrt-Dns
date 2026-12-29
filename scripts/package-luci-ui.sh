#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
version=$(<"$repo_dir/luci/VERSION")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Invalid LuCI version' >&2; exit 1; }
dist_dir=${DIST_DIR:-"$repo_dir/dist/luci-$version"}
mkdir -p -- "$dist_dir"

view="smartdns_x28_full_v${version//./}.js"
css="digitalwrt-settings-v${version//./}.css"
grep -Fq "${view%.js}" "$repo_dir/luci/luci-app-smartdns.json"
grep -Fq "$css" "$repo_dir/luci/smartdns_x28_full.js"

cp -- "$repo_dir/luci/smartdns_x28_full.js" "$dist_dir/$view"
cp -- "$repo_dir/luci/$css" "$dist_dir/$css"
cp -- "$repo_dir/luci/luci-app-smartdns.json" "$dist_dir/luci-app-smartdns.json"
(cd "$dist_dir" && sha256sum "$view" "$css" luci-app-smartdns.json > SHA256SUMS)
printf 'LuCI settings assets: %s\n' "$dist_dir"
