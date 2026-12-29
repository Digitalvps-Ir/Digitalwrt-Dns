#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
archive=${1:?Pass the UI .tar.gz archive}
archive=$(realpath "$archive")
digest=$(sha256sum "$archive" | awk '{print $1}')
if [[ "$digest" == *0 ]]; then bad_digest="${digest%?}1"; else bad_digest="${digest%?}0"; fi
test_dir=$(mktemp -d "${TMPDIR:-/tmp}/digitalwrt-ui-test.XXXXXX")
trap 'rm -rf -- "$test_dir"' EXIT

webroot="$test_dir/wwwroot"
mkdir -p "$webroot"
printf 'previous UI\n' > "$webroot/index.html"
printf 'SSO helper\n' > "$webroot/x28-luci-sso.html"
mkdir -p "$webroot/_next/static/chunks"
printf 'previous CSS\n' > "$webroot/_next/static/chunks/old.css"

if DIGITALWRT_WEBROOT="$webroot" sh "$repo_dir/scripts/install-ui-openwrt.sh" install "$archive" "$bad_digest" >/dev/null 2>&1; then
  echo 'Checksum mismatch unexpectedly succeeded' >&2
  exit 1
fi
grep -q 'previous UI' "$webroot/index.html"

DIGITALWRT_WEBROOT="$webroot" sh "$repo_dir/scripts/install-ui-openwrt.sh" install "$archive" "$digest"
test -f "$webroot/dashboard.html" || test -f "$webroot/dashboard/index.html"
grep -q 'SSO helper' "$webroot/x28-luci-sso.html"
grep -q 'previous CSS' "$webroot/_next/static/chunks/old.css"
test -s "$webroot/.digitalwrt-current-assets"
for subset in arabic latin; do
  if ! compgen -G "$webroot/_next/static/media/vazirmatn-$subset-wght-normal.*.woff2" >/dev/null; then
    echo "Missing bundled Vazirmatn $subset font" >&2
    exit 1
  fi
done
if ! grep -R -Fq 'url(../media/vazirmatn-arabic-wght-normal.' "$webroot/_next/static/chunks"; then
  echo 'CSS does not reference the bundled Persian font' >&2
  exit 1
fi
backups=("$test_dir"/.digitalwrt-backup-*)
test "${#backups[@]}" -eq 1
test -d "${backups[0]}"

DIGITALWRT_WEBROOT="$webroot" sh "$repo_dir/scripts/install-ui-openwrt.sh" rollback "${backups[0]}"
grep -q 'previous UI' "$webroot/index.html"
grep -q 'SSO helper' "$webroot/x28-luci-sso.html"
echo 'UI archive install, SSO preservation, checksum rejection and rollback passed'
