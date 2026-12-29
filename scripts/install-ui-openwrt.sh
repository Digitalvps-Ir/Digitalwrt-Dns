#!/bin/sh
# Reversible UI-only deployment; does not change or restart the DNS resolver.
set -eu

webroot=${DIGITALWRT_WEBROOT:-/usr/share/smartdns/wwwroot}
parent=$(dirname "$webroot")

fail() { echo "Error: $*" >&2; exit 1; }
usage() {
  echo "Usage: sh install-ui-openwrt.sh install <ui.tar.gz> <sha256>"
  echo "       sh install-ui-openwrt.sh rollback <backup-directory>"
}

case "$webroot" in
  /*) ;;
  *) fail 'DIGITALWRT_WEBROOT must be an absolute path' ;;
esac
if [ "$webroot" = /usr/share/smartdns/wwwroot ] && [ "$(id -u)" != 0 ]; then
  fail 'Run as root on OpenWrt'
fi

case "${1:-}" in
  install)
    [ "$#" -eq 3 ] || { usage; exit 2; }
    archive=$2
    expected=$3
    [ -f "$archive" ] || fail "Archive not found: $archive"
    if [ ! -d "$webroot" ] || [ -L "$webroot" ]; then
      fail "Existing webroot is missing or a symlink: $webroot"
    fi
    [ -f "$webroot/index.html" ] || fail 'Existing webroot has no index.html'
    [ "${#expected}" -eq 64 ] || fail 'Expected SHA-256 must be 64 hex characters'
    case "$expected" in *[!0-9a-fA-F]*) fail 'Expected SHA-256 is not hexadecimal' ;; esac
    actual=$(sha256sum "$archive" | awk '{print $1}')
    [ "$actual" = "$expected" ] || fail 'SHA-256 mismatch; webroot was not changed'
    tar -tzf "$archive" | awk '
      /^\// || /(^|\/)\.\.(\/|$)/ { bad=1 }
      END { exit bad }
    ' || fail 'Archive contains an unsafe path'
    tar -tvzf "$archive" | awk '
      substr($0, 1, 1) != "-" && substr($0, 1, 1) != "d" { bad=1 }
      END { exit bad }
    ' || fail 'Archive contains a link or unsupported entry'

    stage="$parent/.digitalwrt-stage-$$"
    backup="$parent/.digitalwrt-backup-$(date +%Y%m%d-%H%M%S)-$$"
    if [ -e "$stage" ] || [ -e "$backup" ]; then
      fail 'Temporary path already exists'
    fi
    mkdir "$stage"
    trap '[ ! -d "$stage" ] || rm -rf -- "$stage"' 0
    tar -xzf "$archive" -C "$stage" || fail 'Extraction failed; webroot was not changed'
    if [ ! -f "$stage/index.html" ] || { [ ! -f "$stage/dashboard.html" ] && [ ! -f "$stage/dashboard/index.html" ]; } || [ ! -d "$stage/_next" ]; then
      fail 'Archive is not a DigitalWRT DNS static UI export'
    fi
    settings_html="$stage/engine/settings.html"
    [ -f "$settings_html" ] || settings_html="$stage/engine/settings/index.html"
    if [ ! -f "$settings_html" ] || ! grep -Fq '/digitalwrt-dns-ui/_next/' "$settings_html"; then
        fail 'Archive lacks the LuCI base path; existing UI was not changed'
    fi
    find "$stage/_next/static" -type f | sed "s|^$stage/||" > "$stage/.digitalwrt-current-assets"
    if [ -f "$webroot/x28-luci-sso.html" ]; then
      cp -p "$webroot/x28-luci-sso.html" "$stage/x28-luci-sso.html"
    fi
    # A browser can keep HTML from the previous build after the webroot switch.
    # Retain its immutable chunks so cached pages do not lose their CSS or JS.
    if [ -d "$webroot/_next/static" ]; then
      find "$webroot/_next/static" -type f | while IFS= read -r old_asset; do
        relative=${old_asset#"$webroot"/}
        if [ -f "$webroot/.digitalwrt-current-assets" ] &&
           ! grep -Fqx "$relative" "$webroot/.digitalwrt-current-assets"; then
          continue
        fi
        [ -f "$stage/$relative" ] && continue
        mkdir -p "$(dirname "$stage/$relative")"
        cp -p "$old_asset" "$stage/$relative"
      done
    fi
    mv "$webroot" "$backup"
    if mv "$stage" "$webroot"; then
      trap - 0
      echo "UI installed. Backup: $backup"
      echo 'DNS service was not restarted. Verify the dashboard and API before removing any backup.'
    else
      mv "$backup" "$webroot" || fail 'Switch failed and automatic restore failed; restore the backup manually'
      fail 'Switch failed; previous webroot restored'
    fi
    ;;
  rollback)
    [ "$#" -eq 2 ] || { usage; exit 2; }
    backup=$2
    case "$backup" in "$parent"/.digitalwrt-backup-*) ;; *) fail 'Backup must be a DigitalWRT backup in the webroot parent directory' ;; esac
    [ "$(dirname "$backup")" = "$parent" ] || fail 'Backup must be directly in the webroot parent directory'
    if [ ! -d "$backup" ] || [ -L "$backup" ] || [ ! -f "$backup/index.html" ]; then
      fail 'Backup is missing or invalid'
    fi
    if [ ! -d "$webroot" ] || [ -L "$webroot" ]; then
      fail 'Current webroot is missing or invalid'
    fi
    replaced="$parent/.digitalwrt-replaced-$(date +%Y%m%d-%H%M%S)-$$"
    [ ! -e "$replaced" ] || fail 'Rollback staging path exists'
    mv "$webroot" "$replaced"
    if mv "$backup" "$webroot"; then
      echo "Previous UI restored. Replaced UI retained at: $replaced"
    else
      mv "$replaced" "$webroot" || fail 'Rollback failed and current UI could not be restored automatically'
      fail 'Rollback failed; current UI restored'
    fi
    ;;
  *) usage; exit 2 ;;
esac
