#!/usr/bin/env bash
# Build the kernel and modules together in a fresh directory. Does not deploy.
set -euo pipefail

src=$(realpath "${1:?pass the exact X28 DU vendor source directory}")
base=$(realpath "${2:?pass the original X28 DU kernel config}")
out=$(realpath -m "${3:?pass a fresh build output directory}")
toolchain=${CROSS_COMPILE:?set CROSS_COMPILE to the vendor AArch64 GCC prefix}
fragment=$(realpath "$(dirname "$0")/../engine/openwrt/x28-nftables-4.19.fragment")
jobs=${JOBS:-4}

test -f "$src/Makefile" && test -x "$src/scripts/kconfig/merge_config.sh"
if ! grep -Fxq 'CONFIG_ARM64=y' "$base" || ! grep -Fxq 'CONFIG_MODVERSIONS=y' "$base"; then
    echo 'Expected the original ARM64 X28 DU configuration with module versions.' >&2
    exit 1
fi
if ! grep -Fxq 'VERSION = 4' "$src/Makefile" ||
   ! grep -Fxq 'PATCHLEVEL = 19' "$src/Makefile" ||
   ! grep -Fxq 'SUBLEVEL = 205' "$src/Makefile"; then
    echo 'Expected vendor Linux 4.19.205. The generic OpenWrt 5.15 SDK is incompatible.' >&2
    exit 1
fi
if [[ -e "$out" ]]; then
    echo 'The output directory must be new.' >&2
    exit 1
fi
command -v "${toolchain}gcc" >/dev/null

mkdir -p "$out"
export ARCH=arm64 CROSS_COMPILE="$toolchain"
"$src/scripts/kconfig/merge_config.sh" -m -O "$out" "$base" "$fragment"
make -C "$src" O="$out" olddefconfig
while IFS= read -r setting; do
    grep -Fxq "$setting" "$out/.config" || {
        printf 'The vendor Kconfig did not preserve %s\n' "$setting" >&2
        exit 1
    }
done < <(grep '^CONFIG_' "$fragment")
make -C "$src" O="$out" -j "$jobs" Image modules
test -s "$out/arch/arm64/boot/Image"
test -s "$out/Module.symvers"
test -s "$out/net/netfilter/nf_tables.ko"
(
    cd "$out"
    sha256sum .config Module.symvers arch/arm64/boot/Image net/netfilter/nf_tables.ko
) > "$out/SHA256SUMS-nftables"
printf 'Build output: %s\nThe board image and module acceptance must run before deployment.\n' "$out"
