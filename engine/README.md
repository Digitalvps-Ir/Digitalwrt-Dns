# DigitalWRT DNS independent engine

This directory is a new Rust DNS engine written for DigitalWRT DNS. It does not
compile or link the inherited `core/` resolver or API plugin. The engine is an
**experimental DNS service**, not a drop-in replacement for the X28's current
port 53 service or dashboard API.

## Implemented

- DNS over UDP and TCP on one listen address
- Bounded worker queues, configurable upstream failover and timeouts
- Positive and SOA-bounded negative cache with TTL countdown and a fixed entry cap; basic EDNS
  responses are cached without persisting the transaction-specific OPT record
- Optional SERVFAIL retry across configured upstreams (`--retry-servfail yes`);
  disabled by default
- Exact and suffix local address/block rules
- Basic DNS packet validation, transaction and question matching, and
  UDP-truncation fallback to TCP upstream
- No third-party Rust dependencies or background query-history database

## Run a sidecar

```sh
cargo build --release
./target/release/digitalwrt-dns-engine \
  --listen 127.0.0.1:5353 \
  --upstream 1.1.1.1:53 --upstream 9.9.9.9:53 \
  --workers 2 --cache-entries 256 --timeout-ms 1500 \
  --address local.example=192.0.2.7 --block .blocked.example
```

All addresses must be numeric `IP:port`; IPv6 addresses use `[IPv6]:port`.
`--address` accepts an IPv4 or IPv6 literal. Rules match exactly; a leading dot
also matches subdomains. The first matching rule wins. The default listen
address is `127.0.0.1:5353`, so LAN exposure requires an explicit setting.

## Test and cross-build

```sh
CARGO_TARGET_DIR=/path/on/spacious/disk cargo test --offline
CARGO_TARGET_DIR=/path/on/spacious/disk cargo clippy --offline --all-targets -- -D warnings
CARGO_TARGET_DIR=/path/on/spacious/disk cargo build --release --offline
python3 tests/integration.py /path/on/spacious/disk/release/digitalwrt-dns-engine
bash ../scripts/build-independent-engine-x28.sh /absolute/path/to/openwrt-sdk /path/on/spacious/disk/target
```

The cross-build script only produces an ELF binary. Test it as a loopback
sidecar and compare active DNS before making any port 53 change.

## Remaining before replacement

The active X28 uses advanced domain rules, configuration includes, leases,
cache persistence, and a dashboard API. This engine currently has no
equivalent for those features, no DoT/DoH upstream, no
configuration migration, and no production service package. EDNS queries with
options or DNSSEC DO are forwarded without caching; basic EDNS is cached with a
fresh OPT record per response. The existing
dashboard still talks to the inherited API. A feature and security acceptance
pass, matched workload benchmark, service package, and tested rollback are
required before replacing the active resolver.
