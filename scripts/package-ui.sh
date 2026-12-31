#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
ui_out=${UI_OUT:-"$repo_dir/ui/out"}
dist_dir=${DIST_DIR:-"$repo_dir/dist"}
version=${VERSION:-$(cd "$repo_dir" && node -p "require('./ui/package.json').version")}

if [[ ! "$version" =~ ^[0-9A-Za-z][0-9A-Za-z.+-]*$ ]]; then
  printf 'Invalid version: %s\n' "$version" >&2
  exit 1
fi
for required in index.html _next; do
  if [[ ! -e "$ui_out/$required" ]]; then
    printf 'Missing UI build output: %s\n' "$ui_out/$required" >&2
    exit 1
  fi
done
if [[ ! -f "$ui_out/dashboard.html" && ! -f "$ui_out/dashboard/index.html" ]]; then
  printf 'Missing dashboard output\n' >&2
  exit 1
fi
settings_html="$ui_out/engine/settings.html"
[[ -f "$settings_html" ]] || settings_html="$ui_out/engine/settings/index.html"
if [[ ! -f "$settings_html" ]] || ! grep -Fq '/digitalwrt-dns-ui/_next/' "$settings_html"; then
  printf 'Build is not configured for the LuCI /digitalwrt-dns-ui base path\n' >&2
  exit 1
fi

python3 "$repo_dir/scripts/normalize-next-static.py" "$ui_out"

# Turbopack can reuse its bootstrap filename across builds while its contents
# change. A versioned URL prevents browsers from mixing old bootstrap code with
# the new hashed chunks after an in-place router UI update.
python3 - "$ui_out" "$version" <<'PY'
from pathlib import Path
import re
import sys

root, version = Path(sys.argv[1]), sys.argv[2]
pattern = re.compile(r'(turbopack-[0-9a-f]+\.js)(?:\?v=[0-9A-Za-z.+-]+)?')
for path in root.rglob('*.html'):
    original = path.read_text(encoding='utf-8')
    updated = pattern.sub(lambda match: f'{match.group(1)}?v={version}', original)
    if updated != original:
        path.write_text(updated, encoding='utf-8')
PY

mkdir -p -- "$dist_dir"
dist_dir=$(cd -- "$dist_dir" && pwd -P)
base="digitalwrt-dns-ui-$version"
tar_path="$dist_dir/$base.tar.gz"
zip_path="$dist_dir/$base.zip"
zip_temp="$dist_dir/$base.tmp.zip"
epoch=$(cd "$repo_dir" && git log -1 --format=%ct 2>/dev/null || printf '0')

tar --sort=name --mtime="@$epoch" --owner=0 --group=0 --numeric-owner --exclude='./fonts' \
  -czf "$tar_path.tmp" -C "$ui_out" .
(cd "$ui_out" && zip -q -X -r "$zip_temp" . -x 'fonts/*')
mv -- "$tar_path.tmp" "$tar_path"
mv -- "$zip_temp" "$zip_path"
cp -- "$repo_dir/scripts/install-ui-openwrt.sh" "$dist_dir/install-ui-openwrt.sh"
cp -- "$repo_dir/luci/smartdns_x28_full.js" "$dist_dir/digitalwrt-dns-luci.js"
cp -- "$repo_dir/luci/x28-luci-sso.html" "$dist_dir/digitalwrt-dns-luci-sso.html"
cp -- "$repo_dir/luci/digitalwrt-dns-menu.json" "$dist_dir/digitalwrt-dns-luci-menu.json"
cp -- "$repo_dir/luci/digitalwrt_dns_api.lua" "$dist_dir/digitalwrt-dns-luci-api.lua"
cp -- "$repo_dir/luci/digitalwrt_shell_rc26.js" "$dist_dir/digitalwrt-dns-luci-shell.js"
cp -- "$repo_dir/luci/digitalwrt-shell.css" "$dist_dir/digitalwrt-dns-shell.css"
cp -- "$repo_dir/engine/openwrt/digitalwrt-terminal.init" "$dist_dir/digitalwrt-terminal.init"
(cd "$dist_dir" && sha256sum "$base.tar.gz" "$base.zip" install-ui-openwrt.sh digitalwrt-dns-luci.js digitalwrt-dns-luci-sso.html digitalwrt-dns-luci-menu.json digitalwrt-dns-luci-api.lua digitalwrt-dns-luci-shell.js digitalwrt-dns-shell.css digitalwrt-terminal.init > SHA256SUMS)

printf 'UI-only archives created in %s\n' "$dist_dir"
du -h "$tar_path" "$zip_path"
cat "$dist_dir/SHA256SUMS"
