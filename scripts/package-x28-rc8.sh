#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
engine_ipk=$(realpath "${1:?rc14 IPK required}")
rollback_ipk=$(realpath "${2:?rc13 rollback IPK required}")
out_dir=$(realpath -m "${3:?output directory required}")
[[ $(basename "$engine_ipk") == digitalwrt-dns-engine_0.1.0-rc14_aarch64_generic.ipk ]]
[[ $(basename "$rollback_ipk") == digitalwrt-dns-engine_0.1.0-rc13_aarch64_generic.ipk ]]
test -s "$engine_ipk"
test -s "$rollback_ipk"
mkdir -p "$out_dir"
if find "$out_dir" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  printf 'Output directory must be empty: %s\n' "$out_dir" >&2
  exit 1
fi

cp -- "$engine_ipk" "$rollback_ipk" "$out_dir/"
cp -- "$repo_dir/luci/digitalwrt_engine.js" "$out_dir/digitalwrt_engine_v131.js"
cp -- "$repo_dir/luci/digitalwrt-engine-v130.css" "$out_dir/digitalwrt-engine-v130.css"
cp -- "$repo_dir/luci/fonts/vazirmatn-arabic-wght-normal.woff2" "$repo_dir/luci/fonts/vazirmatn-latin-wght-normal.woff2" "$repo_dir/luci/fonts/OFL.txt" "$out_dir/"
cp -- "$repo_dir/luci/digitalwrt-dns-menu.json" "$out_dir/"
cp -- "$repo_dir/luci/digitalwrt_dns_api.lua" "$out_dir/"
cp -- "$repo_dir/luci/luci-app-digitalwrt-dns-api.json" "$out_dir/"
cp -- "$repo_dir/luci/x28-restore-ui-v129.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-upgrade-rc14.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-restore-rc13.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-smoke-rc14.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-smoke-event-rc14.sh" "$out_dir/"
cp -- "$repo_dir/engine/openwrt/x28-smoke-tcp-rc14.sh" "$out_dir/"

(
  cd "$out_dir"
  node --check digitalwrt_engine_v131.js
  python3 -m json.tool digitalwrt-dns-menu.json >/dev/null
  python3 -m json.tool luci-app-digitalwrt-dns-api.json >/dev/null
  sh -n x28-restore-ui-v129.sh
  bash -n x28-upgrade-rc14.sh x28-restore-rc13.sh x28-smoke-rc14.sh x28-smoke-event-rc14.sh x28-smoke-tcp-rc14.sh
  rm -f SHA256SUMS
  sha256sum -- * > SHA256SUMS
  sha256sum -c SHA256SUMS
)
printf 'DigitalWRT DNS X28 rc8 assets: %s\n' "$out_dir"
