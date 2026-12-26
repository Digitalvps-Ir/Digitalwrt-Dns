#!/usr/bin/env bash
set -euo pipefail

# Build for the OpenWrt 23.05.5 armsr/armv8 userspace used by the X28 DU.
# Usage: build-x28-binaries.sh SDK_DIR WORK_DIR CARGO_TARGET_DIR
sdk_dir=$(realpath "${1:?OpenWrt SDK directory required}")
work_dir=$(realpath -m "${2:?scratch work directory required}")
cargo_target_dir=$(realpath -m "${3:?Cargo target directory required}")
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
toolchain="$sdk_dir/staging_dir/toolchain-aarch64_generic_gcc-12.3.0_musl"
target="$sdk_dir/staging_dir/target-aarch64_generic_musl"
compiler="$toolchain/bin/aarch64-openwrt-linux-musl-gcc"
archiver="$toolchain/bin/aarch64-openwrt-linux-musl-ar"

test -x "$compiler"
test -f "$target/usr/include/openssl/ssl.h"
test -f "$target/usr/lib/libssl.so"
test -d "$repo_dir/core/src"
test -d "$repo_dir/core/plugin/smartdns-ui"
mkdir -p "$work_dir" "$cargo_target_dir"
if [[ ${DWRT_RESUME:-0} == 1 ]]; then
  test -d "$work_dir/src" && test -d "$work_dir/plugin/smartdns-ui"
else
  test ! -e "$work_dir/src" || { echo "Work directory already contains src; choose another work directory" >&2; exit 1; }
  # Copy source only. A local Cargo target/ can be hundreds of megabytes and
  # must not enter the target build tree or exhaust the WSL root filesystem.
  tar -C "$repo_dir/core" --exclude=target --exclude=.git -cf - src plugin | tar -C "$work_dir" -xf -
fi

export STAGING_DIR="$sdk_dir/staging_dir"
make -C "$work_dir/src" -j4 \
  CC="$compiler" AR="$archiver" WITH_ZLIB=0 CFLAGS=-O2 \
  EXTRA_CFLAGS="-I$target/usr/include" \
  EXTRA_LDFLAGS="-L$target/usr/lib"

export CC_aarch64_unknown_linux_musl="$compiler"
export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER="$compiler"
clang_resource=$(clang -print-resource-dir)
# Explicit musl headers prevent bindgen from mixing Ubuntu's cross-glibc
# headers with the OpenWrt target headers.
export BINDGEN_EXTRA_CLANG_ARGS="--target=aarch64-unknown-linux-musl -nostdinc -isystem$toolchain/include -isystem$clang_resource/include -I$target/usr/include"
export RUSTFLAGS="-C target-feature=-crt-static -C link-arg=-L$target/usr/lib"
export CARGO_TARGET_DIR="$cargo_target_dir"
profile_args=(--release)
profile_dir=release
if [[ ${DWRT_PROFILE:-release} == size ]]; then
  profile_args=(--profile release-optmize-size)
  profile_dir=release-optmize-size
fi
cargo build --manifest-path "$work_dir/plugin/smartdns-ui/Cargo.toml" \
  --locked "${profile_args[@]}" --target aarch64-unknown-linux-musl --features build-release

file "$work_dir/src/smartdns" "$cargo_target_dir/aarch64-unknown-linux-musl/$profile_dir/libsmartdns_ui.so"
sha256sum "$work_dir/src/smartdns" "$cargo_target_dir/aarch64-unknown-linux-musl/$profile_dir/libsmartdns_ui.so"
