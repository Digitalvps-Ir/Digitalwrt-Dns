#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
ipk=$(realpath "${1:?rc10 IPK required}")
out_dir=$(realpath -m "${2:?output directory required}")
[[ $(basename "$ipk") == digitalwrt-dns-engine_0.1.0-rc10_aarch64_generic.ipk ]]
test -s "$ipk"
mkdir -p "$out_dir"

cp -- "$ipk" "$out_dir/"
cp -- "$repo_dir/luci/digitalwrt_engine.js" "$out_dir/digitalwrt_engine_v122.js"
cp -- "$repo_dir/luci/digitalwrt-engine-v120.css" "$out_dir/digitalwrt-engine-v122.css"
cp -- "$repo_dir/luci/digitalwrt-dns-menu.json" "$out_dir/"
cp -- "$repo_dir/luci/digitalwrt_dns_api.lua" "$out_dir/"
cp -- "$repo_dir/luci/luci-app-digitalwrt-dns-api.json" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-activate.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-enable-dashboard-data.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-retire-legacy.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-rollback.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-upgrade-rc10.sh" "$out_dir/"

(
  cd "$out_dir"
  node --check digitalwrt_engine_v122.js
  python3 -m json.tool digitalwrt-dns-menu.json >/dev/null
  python3 -m json.tool luci-app-digitalwrt-dns-api.json >/dev/null
  rm -f SHA256SUMS
  sha256sum -- * > SHA256SUMS
  sha256sum -c SHA256SUMS
)
printf 'Independent X28 release assets: %s\n' "$out_dir"
