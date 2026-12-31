#!/bin/sh
# Install or restore the DigitalWRT DNS 1.3.1 interface on an existing X28 DU.
set -eu

asset_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
webroot=/www/digitalwrt-dns-ui
menu=/usr/share/luci/menu.d/digitalwrt-dns.json
views=/www/luci-static/resources/view/digitalwrt
backup_root=/root/digitalwrt-dns-cutover
lock=/tmp/digitalwrt-ui-130.lock
archive=digitalwrt-dns-ui-1.3.1.tar.gz

fail() { printf '%s\n' "$*" >&2; exit 1; }
install_file() {
    cp "$1" "$2.stage-$$" &&
        chmod 644 "$2.stage-$$" &&
        mv "$2.stage-$$" "$2"
}

[ "$(id -u)" = 0 ] || fail 'Run as root on the router.'
[ "$(uname -m)" = aarch64 ] && [ "$(uname -r)" = 4.19.205 ] ||
    fail 'This installer targets the X28 DU OpenWrt build with kernel 4.19.205.'
[ -d "$views" ] && [ -f "$menu" ] &&
    [ -r /usr/lib/lua/luci/controller/digitalwrt_dns_api.lua ] ||
    fail 'The existing DigitalWRT DNS LuCI installation was not found.'

mkdir "$lock" || fail 'Another UI installation or rollback is active.'
trap 'rmdir "$lock"' EXIT

case "${1:-}" in
    install)
        [ "$#" = 1 ] || fail 'Usage: sh install-x28-ui.sh install'
        (cd "$asset_dir" && sha256sum -c SHA256SUMS)
        [ "$(grep -cF 'digitalwrt/digitalwrt_shell_v131' "$asset_dir/digitalwrt-dns-luci-menu.json")" = 7 ] ||
            fail 'The menu does not reference all seven new routes.'
        mkdir -p "$backup_root"
        umask 077
        backup=$(mktemp -d "$backup_root/ui-v131.XXXXXX")
        cp -p "$menu" "$backup/menu.json"
        cp "$asset_dir/install-ui-openwrt.sh" "$asset_dir/install-x28-ui.sh" "$backup/"
        static_backup=
        restore_if_needed() {
            status=$?
            if [ "$status" -ne 0 ] && [ -n "$static_backup" ]; then
                if DIGITALWRT_WEBROOT="$webroot" sh "$backup/install-ui-openwrt.sh" rollback "$static_backup" &&
                    install_file "$backup/menu.json" "$menu"; then
                    rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*.json
                else
                    printf 'Automatic rollback requires attention. Backup directory: %s\n' "$backup" >&2
                fi
            fi
            rmdir "$lock"
            exit "$status"
        }
        trap restore_if_needed EXIT
        trap 'exit 130' INT TERM HUP

        install_file "$asset_dir/digitalwrt-dns-luci-shell.js" "$views/digitalwrt_shell_v131.js"
        install_file "$asset_dir/digitalwrt-dns-shell.css" "$views/digitalwrt-shell-v131.css"
        digest=$(sha256sum "$asset_dir/$archive" | awk '{print $1}')
        result=$(DIGITALWRT_WEBROOT="$webroot" sh "$asset_dir/install-ui-openwrt.sh" install "$asset_dir/$archive" "$digest")
        printf '%s\n' "$result"
        static_backup=$(printf '%s\n' "$result" | sed -n 's/^UI installed\. Backup: //p')
        [ -d "$static_backup" ] || fail 'Could not identify the previous webroot.'
        printf '%s\n' "$static_backup" > "$backup/static-backup"
        install_file "$asset_dir/digitalwrt-dns-luci-menu.json" "$menu"
        rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*.json
        printf 'UI 1.3.1 installed. Rollback directory: %s\n' "$backup"
        ;;
    rollback)
        [ "$#" = 2 ] || fail 'Usage: sh install-x28-ui.sh rollback <backup-directory>'
        backup=$2
        case "$backup" in "$backup_root"/ui-v131.*) ;; *) fail 'Invalid rollback directory.' ;; esac
        [ "$(dirname "$backup")" = "$backup_root" ] && [ ! -L "$backup" ] &&
            [ -s "$backup/static-backup" ] && [ -s "$backup/menu.json" ] ||
            fail 'The rollback directory is incomplete.'
        static_backup=$(cat "$backup/static-backup")
        pre_restore=$(mktemp "$backup/menu-before-rollback.XXXXXX")
        cp -p "$menu" "$pre_restore"
        install_file "$backup/menu.json" "$menu"
        if ! DIGITALWRT_WEBROOT="$webroot" sh "$backup/install-ui-openwrt.sh" rollback "$static_backup"; then
            install_file "$pre_restore" "$menu"
            fail 'Static rollback failed. The current menu has been restored.'
        fi
        rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*.json
        ;;
    *) fail 'Usage: sh install-x28-ui.sh install | rollback <backup-directory>' ;;
esac
