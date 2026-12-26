#!/usr/bin/env bash
set -euo pipefail

sdk_dir=$(realpath "${1:?OpenWrt SDK directory required}")
target_dir=$(realpath -m "${2:?Cargo target directory required}")
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
compiler="$sdk_dir/staging_dir/toolchain-aarch64_generic_gcc-12.3.0_musl/bin/aarch64-openwrt-linux-musl-gcc"
archiver="$sdk_dir/staging_dir/toolchain-aarch64_generic_gcc-12.3.0_musl/bin/aarch64-openwrt-linux-musl-ar"
test -x "$compiler"
test -x "$archiver"
mkdir -p "$target_dir"

export STAGING_DIR="$sdk_dir/staging_dir"
export CARGO_TARGET_DIR="$target_dir"
export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER="$compiler"
export CC_aarch64_unknown_linux_musl="$compiler"
export AR_aarch64_unknown_linux_musl="$archiver"
export RUSTFLAGS="-C target-feature=-crt-static"
cargo build --manifest-path "$repo_dir/engine/Cargo.toml" --locked --offline \
  --release --target aarch64-unknown-linux-musl

binary="$target_dir/aarch64-unknown-linux-musl/release/digitalwrt-dns-engine"
file "$binary"
sha256sum "$binary"
