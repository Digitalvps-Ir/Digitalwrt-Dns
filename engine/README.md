# DigitalWRT DNS independent engine

This directory is a new Rust DNS engine written for DigitalWRT DNS. It does not
compile or link the inherited `core/` resolver or API plugin. The engine is an
**experimental DNS service**. It now handles nonlocal DNS on the tested X28 DU,
but it is not a full replacement for the former dashboard API.

## Implemented

- DNS over UDP and TCP on a primary listen address
- Optional additional UDP/TCP listen addresses (`--listen-extra`), up to eight
  total, with responses sent from the socket that received each query
- `listen-profile IP:port,group` (CLI: `--listen-profile`) uses an additional
  UDP/TCP address to pin forwarded queries to an existing upstream group. For
  example `listen-profile 127.0.0.1:6553,office` uses the `office` group. A profile
  overrides domain/client group selection and bypasses the shared cache. Local
  answers, block rules, IP filtering and mDNS still apply. The limit of seven
  additional addresses is shared with `listen-extra`.
- Bounded worker queues, configurable upstream failover and timeouts
- Dedicated TCP upstreams (`--tcp-upstream IP:port`), independent of DNS-over-TCP client input
- Optional unauthenticated SOCKS5 or HTTP CONNECT tunnel for TCP, DoT and DoH upstreams.
  A proxy configuration with any UDP upstream is rejected instead of silently bypassing it.
  Per-upstream proxy selection and authenticated proxies are not yet supported.
- Failed upstreams enter a short exponential cooldown (one to 32 seconds);
  a probe is still attempted when all upstreams are cooling down
- `/v1/upstreams` exposes a bounded, non-sensitive `last_error` category
  (`none`, `timeout`, `connection_closed`, `refused`, `protocol`, `permission`,
  `mismatch`, `servfail`, or `io`) even in release builds
- Positive and SOA-bounded negative cache with TTL countdown and a fixed entry cap; basic EDNS
  responses are cached without persisting the transaction-specific OPT record
- Optional SERVFAIL retry across configured upstreams (`--retry-servfail yes`);
  disabled by default
- Optional positive-answer cache TTL floor (`--ttl-min 600`) and bounded
  stale-answer fallback after upstream failure (`--serve-stale-seconds 3600`);
  both disabled by default. Stale answers use a three-second reply TTL.
- Indexed exact and suffix local address/block rules; first matching rule wins
- Optional bounded hosts-file imports, exact local CNAME, TXT and SRV records;
  these are local answers and do not implement per-client or upstream-group routing
- Basic DNS packet validation, transaction and question matching, and
  UDP-truncation fallback to TCP upstream
- No background query-history database
- Certificate-verified DNS over TLS and DNS over HTTPS upstreams with
  explicit numeric bootstrap addresses and hostname verification
- Bounded per-upstream TLS connection pools with one fresh connection retry
  when a reused connection was closed by its server
- Optional loopback-only HTTP control endpoint with read-only `/health` and
  `/stats`, plus `/v1/status`, `/v1/metrics`, `/v1/upstreams`, `/v1/top/domains`,
  `/v1/top/clients`, `/v1/stats/hourly`, `/v1/stats/daily` and `/v1/queries`, plus
  `POST /v1/cache/flush`; disabled unless
  `--control-listen 127.0.0.1:PORT` is supplied
- Optional in-memory recent-query ring with `--query-log-entries 1..4096`;
  disabled by default, never written to the cache checkpoint
- Optional compact cache checkpoints (`--cache-file PATH`), capped at 1 MiB;
  a private file is atomically replaced every 300 seconds by default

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
`--hosts-file PATH` reads a file in standard `IP name [alias ...]` format,
relative to the engine config file; each file is limited to 256 KiB and 4096
names. A and AAAA rows for the same name are combined. Bad rows reject the
configuration. `--cname alias.example=target.example` creates an exact local
CNAME answer; self-referential names are rejected. CNAME does not resolve the
target in the same response. Local rules obey the order of config directives.
Encrypted upstreams use `--dot hostname=IP:853` and
`--doh hostname/path=IP:443`. The hostname is used for SNI, HTTP Host and
certificate verification; the IP is only the bootstrap address. For example,
`--dot dns.digitalvps.ir=185.118.15.14:853` or
`--doh dns.digitalvps.ir/dns-query=185.118.15.14:443`.
`--tls-ca-der` adds a DER-encoded CA for controlled test deployments.
The QUIC transports use `--doq hostname=IP:853` and
`--doh3 hostname/path=IP:443`. They share the TLS trust store, validate the
hostname, reuse a QUIC connection per upstream and report distinct transports
in `/v1/upstreams`. These options select outbound transports. Each needs UDP
reachability to the configured endpoint.

`--dns64 PREFIX/LENGTH` enables AAAA synthesis for a network with a NAT64
translator using the same prefix. Supported RFC 6052 lengths are 32, 40, 48,
56, 64 and 96. A native AAAA answer takes precedence. The forwarder preserves
NXDOMAIN, authenticated responses and queries carrying DNSSEC flags. A lookup
with eligible AAAA NODATA uses A records from the same upstream and can follow
a CNAME chain. DNS64 does not configure NAT64 or implement DNAME synthesis.

Use `--tcp-upstream IP:53` for a DNS-over-TCP upstream. A single
`--proxy-socks5 IP:port` or `--proxy-http IP:port` tunnels all configured
TCP, DoT and DoH upstreams. The proxy uses no credentials; a DNS-over-UDP
upstream or QUIC transport cannot coexist with it. Both endpoints must be numeric addresses.
Encrypted connections are reused across cache misses up to the configured
worker count. A matched router benchmark remains necessary before replacement.
The stale fallback is used only after all upstream attempts fail; it is not
background refresh or a replacement for the installed resolver's full
`serve-expired` behavior. Answers with an upstream TTL of zero remain uncached.

## Configuration file

`--config /path/to/engine.conf` reads one `name value` directive per line.
Blank lines and lines beginning with `#` are ignored. Unknown directives,
missing values and invalid rules stop startup. `block-file` paths are relative
to the configuration file and contain one domain per line. This is the new
engine's format; do not pass an existing SmartDNS configuration to it.

```text
listen 127.0.0.1:15353
control-listen 127.0.0.1:16081
upstream 127.0.0.1:6053
workers 2
cache-entries 256
timeout-ms 1500
ttl-min 600
serve-stale-seconds 3600
retry-servfail yes
block-file domain-block.list
```

The example is for isolated loopback testing on the X28. The production
upstream must be configured independently before replacing the installed
resolver, or DNS would loop back through itself.
The control endpoint does not accept shell commands or settings and is not a
replacement for the former full dashboard API. The active LuCI-authenticated
bridge in `luci/` maps eight fixed read-only data routes to the loopback endpoint,
offers a guarded configuration editor, and forwards CSRF-checked cache flushes.
The flush clears memory and immediately replaces an optional cache checkpoint.
`/v1/status` reports
uptime, query/cache counters, and configured capacity; `/v1/upstreams` reports
per-upstream transport and health counters. `/v1/metrics` reports completed
requests, local blocks, cache hit rate in basis points and average response
duration in microseconds without storing domain names. The engine control socket
is loopback-only; LuCI supplies the authenticated browser-facing transport.
`/v1/queries` returns at most the 100 newest in-memory events. Configure its
capacity explicitly; the default is zero for privacy and low memory use.
`analytics-entries` enables bounded approximate heavy-hitter tables for domains
and client IPs, with a maximum of 256 keys in each table. The default is zero;
no per-domain/client aggregates are kept unless enabled. Top-list counts include
an error bound because new frequent names can replace older low-frequency keys.
`time-buckets yes` enables 24 hourly and 31 daily counters with fixed memory;
the default is `no`. These aggregate counters store no names or client IPs.
`cache-file` paths in a config file are relative to that file. A checkpoint
stores only unexpired answers; elapsed wall-clock time is deducted on restart.
Set `cache-checkpoint-seconds` between 1 and 3600 to change the write interval.
The checkpoint is optional and disabled by default to avoid flash writes during
sidecar testing. The destination directory must already exist.

For the current X28 profile, `scripts/import-x28-smartdns-sidecar.py` can read
a tar stream of the live config and known includes, validate all active DNS
directives, and write a **loopback-only candidate** without retaining API
credentials. It rejects new or unsupported rules. The draft approximates
expired-answer handling and cannot be used for production cutover.

```sh
ssh root@192.168.70.1 tar -cf - \
  /var/etc/smartdns/smartdns.conf \
  /etc/smartdns/address.conf /etc/smartdns/blacklist-ip.conf \
  /etc/smartdns/custom.conf /etc/smartdns/domain-block.list \
  /tmp/resolv.conf.d/resolv.conf.auto \
  | python3 ../scripts/import-x28-smartdns-sidecar.py \
      --output /path/outside/git/x28-sidecar.conf
```

The tar data passes through memory; do not save or print it because it includes
the old dashboard configuration. The generated candidate contains only DNS
settings and must be inspected before any use.

## Test and cross-build

```sh
CARGO_TARGET_DIR=/path/on/spacious/disk cargo test --locked
CARGO_TARGET_DIR=/path/on/spacious/disk cargo clippy --locked --all-targets -- -D warnings
CARGO_TARGET_DIR=/path/on/spacious/disk cargo build --locked --release
python3 tests/integration.py /path/on/spacious/disk/release/digitalwrt-dns-engine
python3 tests/tls_integration.py /path/on/spacious/disk/release/digitalwrt-dns-engine
python3 tests/proxy_integration.py /path/on/spacious/disk/release/digitalwrt-dns-engine
bash ../scripts/build-independent-engine-x28.sh /absolute/path/to/openwrt-sdk /path/on/spacious/disk/target
```

For the tested X28 DU, use the [scoped stable upgrade guide](../docs/releases/v1.2.3-x28-du.md).

### TXT and SRV records

```text
txt-record example.test=v=spf1 -all
srv-record _sip._tcp.example.test=10,5,5060,sip.example.test
srv-record _off._tcp.example.test=0,0,0,.
```

Owners are exact DNS names. TXT takes the text after the first equals sign and supports spaces and up to 1024 UTF-8 bytes per record. Long values are represented as consecutive character strings in the same record. SRV values are priority, weight, port and target. A target of `.` marks an unavailable service and stands alone. Answers use a 60-second TTL and support up to 16 records per owner and type, with up to 1024 records in the configuration.

The resolver applies matching client blocks and existing block or CNAME rules before TXT and SRV. Local A and AAAA records can coexist at the same owner. Large answers that exceed a client's UDP limit are marked truncated and can be retrieved over TCP. [TXT record format](https://www.rfc-editor.org/rfc/rfc1035.html#section-3.3.14) and [SRV record format](https://www.rfc-editor.org/rfc/rfc2782.html)

The audit log is optional. Supply an absolute `audit-file` path to enable it. The default cap is 256 KiB per file with one archive. Set `audit-file-limit-kib` between 16 and 1024 and `audit-archives` between 0 and 4. Archive counts take effect at the next rotation. A count of 0 retains only the active log. Audit files require private regular files, and archive names are reserved beside the configured log.
The upgrade checks both the resolver and dnsmasq paths and keeps the rc19 package for rollback.

The cross-build script only produces an ELF binary. Test it as a loopback
sidecar and compare active DNS before making any port 53 change.

## X28 package

`scripts/package-independent-engine-x28.sh` builds an experimental
`aarch64_generic` IPK from the cross-built ELF. Its init service is disabled
by default and its bundled config listens only on `127.0.0.1:15353` with a
loopback health endpoint at `127.0.0.1:16081`. A fresh installation does not
change dnsmasq or port 53. On the tested X28 DU, a separately supervised
cutover changed the active config and runs the resolver on port 6053. The packaged
default config uses DigitalDNS DoT and DoH as test upstreams.

```sh
bash ../scripts/package-independent-engine-x28.sh /absolute/path/to/engine /path/to/output
bash ../scripts/test-independent-engine-package.sh /path/to/output/digitalwrt-dns-engine_0.1.0-rc17_aarch64_generic.ipk /absolute/path/to/engine
```

For a new sidecar test, after verifying `SHA256SUMS-engine-x28` and installing the IPK on X28, start
the isolated service only for a test with `uci set digitalwrt-dns.main.enabled=1`,
`uci commit digitalwrt-dns`, and `/etc/init.d/digitalwrt-dns start`. Stop it
with `/etc/init.d/digitalwrt-dns stop` and set `enabled=0` again. `opkg remove
digitalwrt-dns-engine` removes the binary and init service; a modified UCI
conffile may remain for operator review. Do not direct another router's clients
or dnsmasq to this package without its own migration and rollback checks.

## Remaining before full acceptance

The tested X28 uses dnsmasq on port 53 forwarding to this engine on port 6053.
dnsmasq still owns local hosts and DHCP leases. The former resolver also had
configuration includes, a domain set, a TTL floor, stale answers, cache
persistence, and a dashboard API. This engine has only partial equivalents:
the new LuCI view can also validate and save the engine configuration under
LuCI authentication and CSRF protection. The old command terminal is unavailable.
EDNS queries with options or DNSSEC DO are forwarded without caching; basic
EDNS is cached with a fresh OPT record per response. Feature and security
acceptance, matched load, reboot and a complete settings migration remain
necessary before a final public release.

# Optional bounded stale refresh

When `serve-stale-seconds` is positive, `stale-refresh yes` can serve a cached positive answer immediately after expiry while one background request refreshes it. The default is `no`. A maximum of 32 distinct refresh jobs can run at once; simultaneous requests for the same cache key share one job. This is separate from the existing stale fallback after upstream failure. The feature has local integration coverage and must pass physical X28 sidecar and matched-load checks before production use.


### Local service binding records

```text
https-record example.test=1,.;alpn=h2,h3;port=443;ipv4hint=192.0.2.7
svcb-record _example.example.test=0,edge.example.test
```

The format is `owner=priority,target;parameter=value`. Supported parameters are `alpn`, `no-default-alpn`, `port`, `ipv4hint`, `ipv6hint`, `mandatory` and `ech` (base64). New parameter codes can be encoded as hex with `keyNN` for keys from 7 to 65534. AliasMode (priority 0) stands alone and takes no parameters. The engine sorts wire keys, checks required relationships and caps records at 2048 wire bytes. [DNS service bindings](https://www.rfc-editor.org/rfc/rfc9460.html)
