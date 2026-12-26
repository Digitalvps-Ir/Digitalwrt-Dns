#!/bin/sh
# X28 DU only: install the tested API plugin, with automatic service rollback.
set -eu

plugin=/usr/lib/smartdns/smartdns_ui.so
backup=/usr/lib/smartdns/smartdns_ui.so.dwrt-pre110
config=/etc/smartdns/custom.conf
config_backup=/etc/smartdns/custom.conf.dwrt-pre110
api=https://192.168.70.1:6080/api/server/version

healthy() {
    pidof smartdns >/dev/null 2>&1 || return 1
    [ "$(curl -ksS -o /dev/null -w '%{http_code}' --max-time 8 "$api")" = 200 ] || return 1
    nslookup openwrt.org 127.0.0.1 >/dev/null 2>&1
}

wait_healthy() {
    count=0
    while [ "$count" -lt 10 ]; do
        healthy && return 0
        count=$((count + 1))
        sleep 2
    done
    return 1
}

restore() {
    cp -p "$backup" "$plugin"
    cp -p "$config_backup" "$config"
    /etc/init.d/smartdns restart || true
    wait_healthy
}

case "${1:-}" in
    install)
        [ "$#" -eq 3 ] || exit 2
        candidate=$2
        expected=$3
        [ -f "$candidate" ] && [ -f "$plugin" ] && [ -f "$config" ] || exit 2
        [ "$(sha256sum "$candidate" | cut -d ' ' -f1)" = "$expected" ] || exit 2
        [ "$(grep -c '^smartdns-ui.enable-terminal no$' "$config")" = 1 ] || exit 2
        [ ! -e "$backup" ] || cmp -s "$backup" "$plugin" || exit 2
        [ ! -e "$config_backup" ] || cmp -s "$config_backup" "$config" || exit 2
        healthy || { echo 'Current service failed baseline check' >&2; exit 1; }
        [ -e "$backup" ] || cp -p "$plugin" "$backup"
        [ -e "$config_backup" ] || cp -p "$config" "$config_backup"
        cp -p "$candidate" "$plugin.new"
        [ "$(sha256sum "$plugin.new" | cut -d ' ' -f1)" = "$expected" ] || exit 1
        mv "$plugin.new" "$plugin"
        sed -i 's/^smartdns-ui.enable-terminal no$/smartdns-ui.enable-terminal yes/' "$config"
        if [ "$(grep -c '^smartdns-ui.enable-terminal yes$' "$config")" = 1 ] &&
            /etc/init.d/smartdns restart && wait_healthy; then
            echo 'API plugin installed; DNS and HTTPS API healthy'
        else
            echo 'New plugin failed; restoring prior plugin and config' >&2
            restore || { echo 'Rollback needs manual repair' >&2; exit 1; }
            exit 1
        fi
        ;;
    rollback)
        [ "$#" -eq 1 ] || exit 2
        [ -f "$backup" ] && [ -f "$config_backup" ] || exit 2
        restore
        echo 'Previous plugin and config restored; DNS and HTTPS API healthy'
        ;;
    *)
        echo 'Usage: install-x28-terminal-plugin.sh install <plugin.so> <sha256> | rollback' >&2
        exit 2
        ;;
esac
