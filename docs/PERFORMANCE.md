# Performance budget

## Independent resolver live cutover and rc10 (2026-12-29)

On the tested X28 DU, dnsmasq kept port 53 and forwarded nonlocal DNS to the
independent engine on port 6053. The old resolver process was stopped and its
startup link removed; its packages and private backups remain for rollback.
The engine answered live A, AAAA, TCP, EDNS/DNSSEC and NXDOMAIN checks. Its
LuCI-authenticated read-only API supplied real status, six upstreams and bounded
query history while anonymous access returned 403. The loopback control port
was unreachable from the workstation LAN address.

The rc10 ARM64 binary SHA-256 was
`0636d3ea891324276595dd9475eeb17592d13f3612cfb28b8a6fd9d91d3a49bc`.
The IPK SHA-256 was
`de16ff31cc7856cf68686a362f725cf1d6dcf5ade3960a6129d8e65085ab5201`.
The package upgrade preserved both active configuration files byte for byte.
One short live sample of the rc9 independent process showed 624 KiB RSS and
628 KiB peak RSS with 256 cache entries configured; available system memory
was about 139 MiB. This is not a matched workload comparison with the old
resolver. Router reboot, sustained latency/CPU/RAM comparisons and direct
LAN client compatibility are still open.

## Upstream error categories and rc9 on X28 (2026-12-26)

The release build now exposes a fixed `last_error` code in `/v1/upstreams`
without retaining error strings or query names. Native and ARM64/QEMU unit,
DNS integration and DoT/DoH fixture suites passed. The cross-built ARM64 ELF
SHA-256 was `42e041589e6fc4d73dd37e6d674de56694bcb720720a285af7607ec374086bc4`.
On the physical X28 sidecar, Google and Cloudflare DoT reported `timeout`,
their DoH endpoints reported `connection_closed`, and DigitalDNS DoT/DoH
reported success with `last_error=none`. This confirms the failures are
observable in the release build and is consistent with the separate HTTPS
connection resets; it does not prove the entire network path or every cause.

The disabled `0.1.0-rc9` IPK SHA-256 was
`2fac3490c4c7867bfea6bdde7f85c233ad27eb6f126db307def66e81ec3cb899`.
A backup of the rc8 binary and configs was saved on D:, then rc9 was installed,
downgraded to rc8 with a byte-for-byte binary hash check, and reinstalled.
The preserved config hashes matched before and after each transition. The
final UCI enabled flag is `0`, no independent-engine process is running, and
the existing port 53 resolver answered after the final upgrade. Temporary
IPKs and the generated opkg config copy were removed from the router.

## Fixed-memory time buckets and rc8 on X28 (2026-12-26)

Optional `time-buckets yes` maintains 24 hourly and 31 daily counts in fixed arrays, with no names or client IPs. Native and ARM64/QEMU fixtures verified a current-hour/day query. The ARM64 X28 sidecar ELF SHA-256 was `0770b5220cbe4a0e9941c87655d003491331652adac144ef86efc810a742b858`; one DigitalDNS DoT query populated both endpoints. No sustained load or rollover test was run on X28.

The disabled `0.1.0-rc8` IPK SHA-256 was `8c652a263c0a75286253742d27fa54b75a9660928981660c6d07a38c29e75dab`. It was installed, downgraded to `rc7` with byte-for-byte binary verification, and reinstalled. Final package version is `rc8`, UCI enabled `0`, no engine process. Package configs matched backups; temporary copies were removed. The installed resolver and dnsmasq remained running and port 53 resolved after re-upgrade.

## Bounded approximate top lists and rc7 on X28 (2026-12-26)

Opt-in `analytics-entries` (0 by default, maximum 256) stores bounded heavy-hitter estimates for domain and client IP. The `/v1/top/domains` and `/v1/top/clients` responses explicitly mark counts approximate and include per-key error bounds. Native and ARM64/QEMU fixtures tested capacity and a late frequent domain entering the top list. The ARM64 X28 sidecar ELF SHA-256 was `8591c148014781359b204d28de9b55232efc325844bf57ae11ce156f11efa2d7`; one DigitalDNS DoT query populated both lists with `example.com` and `127.0.0.1`. This is a functional smoke test, not a resource or accuracy comparison under load.

The disabled `0.1.0-rc7` IPK SHA-256 was `ba17690a5e882463a64bf6b4329171935f89b5e9403626e930a8e8863a2dd4f2`. It was installed, downgraded to `rc6` with byte-for-byte binary verification, and reinstalled. Final package version is `rc7`, UCI enabled `0`, no engine process. Package configs matched backups; temporary copies were removed. The installed resolver and dnsmasq remained running and port 53 resolved after re-upgrade.

## Independent metrics and rc6 on X28 (2026-12-26)

The loopback-only `/v1/metrics` endpoint now reports completed queries, local blocks, cache-hit rate in basis points and average response duration in microseconds. These are aggregate atomics and require no query-history allocation. Native and ARM64/QEMU integration fixtures passed. An ARM64 sidecar ELF (SHA-256 `39c79d33c4c9b2dd0babb3c4a2f412d0d4b53a3b240d425849b115b87d8c6dc7`) answered one DigitalDNS DoT query on X28 and reported `queries=1`, `completed=1`, `blocked=0`, `failures=0` and `average_duration_us=277839`. That single timing is a smoke result, not a performance comparison.

The disabled `0.1.0-rc6` IPK (SHA-256 `1daae7b720d5f18f34d2d5630f996942c3331e99d17f72cdb9e253c457e60d85`) was installed, downgraded to `rc5` with byte-for-byte binary verification, and reinstalled. Final package version is `rc6`, UCI enabled `0`, no engine process. Package configs matched backups; temporary copies were removed. The installed resolver and dnsmasq remained running and port 53 resolved after re-upgrade.

## Multiple sidecar listeners and rc5 on X28 (2026-12-26)

The engine now accepts up to seven `listen-extra` addresses in addition to the primary UDP/TCP address. Native and ARM64/QEMU fixtures checked both protocols and rejection of duplicate addresses. On the X28, the cross-built ELF (SHA-256 `5f419ca1491b4969fd7850e9a34c286c9ce3fdc17219a2766c322f0f657d3801`) answered 20 warm UDP requests and one TCP query on each of `127.0.0.1:15353` and `127.0.0.1:15354`, with no benchmark errors. This only tests two loopback sidecar ports, not production interface bind parity.

The disabled `0.1.0-rc5` IPK (SHA-256 `c61c8e698e4aa9081ce13a7ce2ab2d0a3bef33af4b21c59b066dc154f16f3665`) was installed, downgraded to `rc4` with a byte-for-byte binary comparison, and reinstalled. Final package version is `rc5`, UCI enabled `0`, with no engine process. Package configs matched pre-upgrade backups; temporary copies were removed. The installed resolver and dnsmasq were running after downgrade and re-upgrade, and port 53 resolved after re-upgrade. No production DNS routing changed.

## Optional stale refresh and rc4 on X28 (2026-12-26)

The engine now has opt-in `stale-refresh yes` when `serve-stale-seconds` is positive. Native and ARM64/QEMU fixtures verified immediate stale replies, one refresh for simultaneous requests to the same name, and replacement with the refreshed answer. An ARM64 binary (SHA-256 `0d04075cc5aca5fc728f09dca79ea16b3b3a8630c50e86f8f2f3ad29b0c7bf09`) ran with this option on a loopback X28 sidecar and answered one DigitalDNS DoT query with no error. That physical smoke test did not wait for expiry, so it does not prove physical refresh behavior.

The disabled `0.1.0-rc4` IPK (SHA-256 `8f0b0849f86ba2d4dccc5eb168a46e0b0eff0236c50af86ce77fdffdc9d25002`) was installed, downgraded to `rc3` with byte-for-byte binary verification, and reinstalled. Final package version is `rc4`, UCI enabled `0`. Production dnsmasq and the old resolver were running after downgrade and re-upgrade; port 53 resolved after re-upgrade. The original package configs matched pre-upgrade backups; temporary transfer files and extra opkg conffile were removed.

## Independent loopback status and bounded query history (2026-12-26)

The engine now reports its own counters and per-upstream health at `/v1/status`
and `/v1/upstreams`. An optional `/v1/queries` ring holds at most 4,096 RAM
entries and is disabled by default. Local tests checked the eight-entry cap;
native and ARM64/QEMU protocol fixtures passed. ARM64 ELF SHA-256 was
`7e0a85dd00d55e7696eeae3c65be665b40daa96f518e9ab5dce99d6d6a7a222a`.
On an isolated X28 sidecar, one DigitalDNS DoT query returned rcode 0. The
status reported one query, one successful upstream attempt and one cache
entry; the opt-in history returned its client, domain and duration. The binary
was removed from `/tmp`. The installed `rc2` package stayed disabled. These
loopback APIs are not a browser-facing authenticated dashboard replacement.

That ARM64 binary was packaged as disabled sidecar IPK `0.1.0-rc3` with
SHA-256
`14d67cbc51801a505d8fe0d21544f71a733a25c76da44e716b7ae8048a050aff`.
It was installed on the X28, probed through `/v1/status`, `/v1/upstreams` and
`/v1/queries`, actually downgraded to `rc2`, then upgraded again to `rc3`.
Both package configs matched their pre-upgrade backups; the original DNS chain
resolved throughout. Final installed `rc3` is disabled and no temporary
sidecar process remains.

## Active X28 config import sidecar (2026-12-26)

A strict, secret-free importer read the X28's active DNS configuration and
included files as a streamed tar archive. It did not persist the inherited UI
password or raw config. The generated candidate had six configured IPv4
upstreams plus two unique IPv6 resolv-file upstreams, a 600-second TTL floor,
and an explicitly marked approximation for expired-answer fallback. Candidate
SHA-256 was
`5ec44c3dc34ad8dfcacef38a93b670ba704cbec53e24f8f40153fde1233700e1`.
The installed experimental engine answered eight sequential X28 queries with
cache disabled, rcode 0, `cache_hits: 0`, and `failures: 0`. The temporary
candidate and process were removed; the installed package remains disabled.
This verifies the sidecar draft, not dashboard API migration or production
behavior parity.

## Independent-engine sidecar IPK (2026-12-26)

An `aarch64_generic` IPK was built from the TLS-pooling engine at
`fababd9bdf22783b8ffc0540169e196ca8186dc4e2a098c101c069651c8c8382`.
The final tested `0.1.0-rc2` IPK SHA-256 was
`b47c9b8588416a7b45da1b70e2eb331c80b7a8f8b064d8c2d8bc978984e0fb50`.
Its control metadata, payload bytes, file modes, disabled UCI flag and
loopback bind were checked before transfer. `opkg --noaction install` and
actual installation succeeded on the X28. When manually enabled, the procd
service answered `example.com` with rcode 0 and `/stats` showed one query and
zero failures. The service was stopped, package removal was checked, and it
was reinstalled disabled, then upgraded to `rc2` and probed again. The final
installed package is `rc2`, disabled with no boot symlink. The original
resolver and dnsmasq remained active;
their configuration files matched temporary pre-install backups byte-for-byte.
The temporary backups, transfer file and opkg's extra conffile copy were
removed. This validates package
mechanics and sidecar rollback, not production port 53 replacement.

## Encrypted upstream sidecar (2026-12-26)

The independent engine now supports certificate-verified DoT and DoH with
explicit bootstrap IPs. The native integration fixture passed valid CA,
hostname mismatch, and untrusted CA cases. Ten Rust unit tests, the plain DNS
integration fixture, and clippy passed. The cross-built ARM64 ELF SHA-256 was
`5d104ceea4b3dc72bf5cb46d922b62ecc05c11f8530e5f97a4c6a058bc391845`;
the copied file matched on the X28. On the isolated X28 loopback port 15353,
DigitalDNS returned rcode 0 with two answers through both DoT and DoH.
Google and Cloudflare returned SERVFAIL through both transports on this X28
network path. Direct workstation probes also timed out or reset for those
providers while DigitalDNS worked. This cannot establish a provider outage or
an engine defect. The test did not alter port 53 or the installed resolver.

The first encrypted-upstream candidate opened a fresh TLS connection on each
cache miss. No matched encrypted workload comparison with the installed
resolver was made for that candidate.

The next candidate added bounded per-upstream TLS connection pools. A local
fixture confirmed two queries over one certificate-verified connection for
both transports, and a fresh-connection retry after a pooled socket closes.
The revised ARM64 ELF SHA-256 was
`fababd9bdf22783b8ffc0540169e196ca8186dc4e2a098c101c069651c8c8382`;
its hash matched on the X28. Two uncached X28 queries through each DigitalDNS
transport returned rcode 0 with two answers. A live TCP connection to
`185.118.15.14:853` and `:443` remained established after the second query.
One warm sidecar RSS sample was 584 KiB for DoT and 924 KiB for DoH. These
single-process snapshots are not a matched comparison with the installed
resolver. Google and Cloudflare still returned SERVFAIL on this path. Sustained
load and error-rate testing remain acceptance work.

## Bounded cache persistence (2026-12-26)

The engine can optionally write a private cache checkpoint, capped at 1 MiB,
and atomically replace it at a configurable interval (300 seconds by default).
On restart it deducts elapsed wall-clock time and rejects expired entries.
The local and ARM64 QEMU fixtures passed positive and NXDOMAIN restoration,
cross-question-type negative reuse, file permission, and expiry tests. The
ARM64 ELF SHA-256 was
`60f2e747555ea9245cfc89a652532b41179e30aa836444839d632b70534122d7`.
The hash matched on the X28. Its isolated sidecar wrote a 198-byte mode-0600
checkpoint, then after a restart answered two `example.com` queries with
`cache_hits: 2` and no failures. The sidecar and temporary checkpoint were
removed. This validates cache restoration on the device; it is not a matched
production performance comparison.

## Upstream failure cooldown (2026-12-26)

After a timeout, invalid reply or SERVFAIL, an upstream now enters a bounded
exponential cooldown of one to 32 seconds. If all upstreams are cooling down,
the engine probes the one whose retry time is earliest. A local fixture sent
three uncached queries and confirmed that the failing server received only the
first request while the healthy server answered all three. This removes
repeated timeout exposure in that fixture; physical-router latency under the
six configured upstreams has not yet been measured for this change.

The combined ARM64 build with cooldown and loopback control had SHA-256
`19302418744473467035a9c380f43bc93c25dd9984693f097a7f540d8fcafcf9`.
That hash matched after transfer to X28. Its isolated sidecar answered
`example.com`, `/health` returned `ok`, and `/stats` returned live counters.
The previous and current temporary sidecars were stopped and their files
removed. dnsmasq still owned port 53 and the installed resolver port 6053.

## Independent loopback control endpoint (2026-12-26)

The engine now has an optional read-only HTTP endpoint for `/health` and
`/stats`. It rejects non-loopback binds and has no command or settings route.
The local and ARM64 QEMU integration fixtures passed the endpoint and bind
guard. The ARM64 ELF SHA-256 was
`6824836d096a77b9e82fac310269a9ed1e344bcb66dd8a180d6e6a5604b57aa7`.
The X28 was unreachable from the workstation's current subnet, so this exact
build has not been run on the physical modem. The endpoint is not yet a
replacement for the authenticated dashboard API.

## Indexed domain rules (2026-12-26)

The engine now indexes exact and suffix rules by DNS wire name instead of
scanning every rule for each query. The original first-match order is retained
for overlapping exact and suffix rules. Ten unit tests and the local and ARM64
QEMU integration suites passed. The new ARM64 ELF hash is
`fe5b323d77946c3cf26a6830ba31abdb0d218aedd6dede36cae2c9ee54e62224`.
The workstation was on another subnet during this build, so this exact binary
has not yet been checked on the physical X28. No new matched-workload latency
or RSS result is claimed for the index change.

## Independent engine: TTL floor, stale fallback and strict config (2026-12-26)

The engine now accepts a bounded positive-cache TTL floor, a stale-answer
fallback only after all upstream attempts fail, and a strict config file with
relative block-list loading. The local and ARM64 QEMU fixtures passed the TTL
floor, upstream-loss fallback, config loading, and unknown-directive rejection.
The ARM64 ELF SHA-256 was
`81904d75c3d32cf4f147f0a045a043b49486f636d9a6059f2da26ebbc6b1f2da`.
That hash matched on the X28. The config-file sidecar on `127.0.0.1:15353`
returned a positive `example.com` response. At inventory time, dnsmasq owned
port 53 and forwarded nonlocal DNS to SmartDNS on port 6053. These tests do
not prove matched-workload speed, memory or feature parity. The workstation
later moved off the X28 subnet, so sidecar cleanup requires a fresh check when
the X28 is reachable again.

## Independent engine: negative cache and SERVFAIL retry (2026-12-26)

The current independent engine has an SOA-bounded negative cache for NXDOMAIN
and NODATA. NXDOMAIN entries are reused across question types; NODATA remains
specific to the question type. Negative responses without SOA are not cached.
SERVFAIL can optionally trigger another configured upstream with
`--retry-servfail yes`; the default remains `no`.

Nine Rust unit tests, local integration tests, and the same integration tests
under ARM64 QEMU passed. The ARM64 ELF SHA-256 was
`64e2442a4bb5857e49b41ce1f442437b95c3946516160855e6e8c4718ba3ee74`.
The same hash was verified on the X28. On isolated `127.0.0.1:15353`, the
sidecar resolved a positive answer and returned NXDOMAIN for a missing name.
The test sidecar and its temporary files were removed. The installed resolver
continued serving port 53. These checks do not establish feature parity or a
performance gain for a matched production DNS workload.

## Independent engine prototype (2026-12-26)

The new dependency-free Rust engine built to an approximately **390 KiB** stripped ARM64 ELF. Its initial build passed six unit tests, a local UDP/TCP/failover/cache/rules integration test, the same test under ARM64 QEMU, and isolated X28 loopback DNS checks. The binary hash matched after transfer. At one light sidecar sample with two UDP and two TCP workers, it used **652 KiB RSS**; the concurrently active legacy resolver used **12,260 KiB RSS**. The sidecar used simple rules and forwarded to the active resolver, so this is **not** a matched workload or feature-parity comparison. The new engine has no dashboard API, encrypted upstream support, persistent cache, lease integration, or advanced rules yet. It remains off port 53.

## Independent engine local-override comparison (2026-12-26)

The installed SmartDNS binary and the independent engine were run sequentially as loopback sidecars on the same physical X28. Both answered `smoke.invalid` as `192.0.2.1` with an upstream at `127.0.0.1:53`. A native ARM64 client made 100 warmup and 1,000 measured UDP queries per run. Each sidecar had six threads at the measured point. The first independent-engine version queued even local replies; the revised version answers local rules and cache hits directly in the receiving thread.

| Sidecar | Run 1 median / p95 | Run 2 median / p95 | Run 3 median / p95 | One warm RSS sample |
|---|---:|---:|---:|---:|
| Installed SmartDNS | 215.0 / 302.2 µs | 174.1 / 279.5 µs | 135.0 / 227.4 µs | 5,168 KiB |
| Independent engine before fast path | 255.7 / 379.8 µs | 249.4 / 373.0 µs | 249.8 / 378.5 µs | not sampled |
| Independent engine with fast path | 161.5 / 209.5 µs | 143.8 / 172.9 µs | 123.5 / 156.9 µs | 948 KiB |
| Independent engine, later EDNS-capable build | 140.7 / 195.4 µs | 123.2 / 150.5 µs | 98.7 / 129.8 µs | not sampled in that run |
| Installed SmartDNS, later repeat | 223.4 / 313.9 µs | 140.0 / 245.9 µs | 132.7 / 223.7 µs | not sampled in that run |

These are local-rule measurements, not public upstream, EDNS, high-concurrency or feature-parity benchmarks. The runs were sequential and show warmup drift; more interleaved runs and production-like workloads are required before claiming generally lower latency or RAM at equal capability. The local-rule improvement is real within this fixture; the active port 53 resolver was not changed. Basic EDNS caching and DNSSEC bypass passed local and ARM64/QEMU fixture tests; on the physical X28, TCP `dig` confirmed an OPT record for both a local answer and a forwarded answer. The current unit suite has eight tests. EDNS under router load still needs measurement.

## Four-client local-rule load (2026-12-26)

`scripts/bench-x28-udp-parallel.c` ran four concurrent native ARM64 UDP clients against sidecars bound only to `127.0.0.1:15353`. Each client sent 100 warmup and 1,000 measured queries for the same `smoke.invalid` override. Every reply had the expected transaction ID and address; each run completed with zero errors. The installed SmartDNS sidecar and independent engine used six threads each. SmartDNS was measured, then the independent engine, then SmartDNS once more to check run-order drift.

| Sidecar | Median latency (µs) | p95 (µs) | Total QPS | Errors |
|---|---:|---:|---:|---:|
| Installed SmartDNS, run 1 | 186.7 | 288.3 | 18,720 | 0 |
| Installed SmartDNS, run 2 | 185.5 | 217.5 | 20,729 | 0 |
| Installed SmartDNS, run 3 | 184.6 | 221.5 | 20,854 | 0 |
| Independent engine, run 1 | 108.1 | 133.5 | 35,229 | 0 |
| Independent engine, run 2 | 108.3 | 122.1 | 35,966 | 0 |
| Independent engine, run 3 | 108.1 | 123.8 | 35,829 | 0 |
| Installed SmartDNS, repeated | 186.2 | 331.4 | 17,475 | 0 |

After the warm concurrent workload, one RSS sample was **956 KiB** for the independent engine and **5,128 KiB** for the installed SmartDNS sidecar. These sidecars had only a local address rule and did not run the dashboard API, domain sets, encrypted upstreams, leases, or a production configuration. The lower latency, higher throughput and smaller RSS are demonstrated for **this local-rule workload**, not for the intended full resolver. The probes and benchmark binary were removed from the router; the original port 53 service still resolved normally.

DigitalWRT DNS must be measured against the installed SmartDNS package on the same X28 before replacement. A smaller source tree is not evidence of lower router resource use.

## Installed X28 baseline (2026-12-16)

| Measure | Observed value | Method |
|---|---:|---|
| SmartDNS process RSS | 9,776 KiB | `/proc/<smartdns-pid>/status` `VmRSS` |
| SmartDNS process virtual size | 30,656 KiB | `/proc/<smartdns-pid>/status` `VmSize` |
| SmartDNS web assets | 7,672 KiB | `du -sk /usr/share/smartdns/wwwroot` |
| SmartDNS plugin directory | 4,568 KiB | `du -sk /usr/lib/smartdns` |
| SmartDNS engine directory | 6,948 KiB | `du -sk /usr/local/lib/smartdns` |
| Router available memory | 132,444 KiB | `/proc/meminfo` `MemAvailable` |

The one-shot CPU sample showed 95% idle while the load average was 4.04. That snapshot does not establish that SmartDNS caused the load.

## Acceptance gate

1. Compare production static export bytes and compressed transfer bytes with the installed web assets. The current font and background-polling changes target this measure.
2. Compare process RSS after boot and after a warm DNS workload on the same configuration. Report median and peak, not one sample.
3. Compare DNS query latency and CPU over the same query set, upstreams, cache state, and radio conditions.
4. Compare installed engine, plugin, and web directory sizes. Do not deploy if a claimed improvement is unmeasured or if DNS correctness regresses.

## First development build

The 2026-12-16 static export is 5,188 KiB by `du -sk ui/out`, about 32% below the installed web directory's 7,672 KiB. This is a local build versus an installed directory comparison; the exact file mix differs. The browser preview confirmed desktop and 390 px mobile login layout. The router process RSS, CPU and DNS latency of the fork are [TODO] until a target package is built and tested on the X28.

## Live X28 static UI deployment (2026-12-16)

The static export was installed over the existing SmartDNS UI, then deployed as a clean web directory with the X28 LuCI SSO helper retained. The final web directory measured **5,292 KiB** by `du -sk`, versus **7,672 KiB** for the pre-deployment web directory: **2,380 KiB (31.0%) less**. The previously overlaid directory had grown to 10,388 KiB from obsolete hashed assets; a verified workstation backup was retained before removing that router-side copy. The clean dashboard and query log loaded real X28 data in the browser at desktop and mobile widths, and the domain column and RTL navigation were visually checked.

The resolver and Rust plugin binaries on the router are still the original SmartDNS installation. A later one-shot `VmRSS` sample was 11,980 KiB, under a different live workload than the baseline, so it cannot establish a memory improvement or regression. CPU, DNS latency, warm-workload RSS and total installed size remain unverified for a DigitalWRT DNS engine build.

## UI preview.2 measurement (2026-12-24)

The production static export measured **4,640 KiB** (`du -sk ui/out`), compared with **5,188 KiB** for the first local development build. Removing two unused error images accounts for 400 KiB of the change; the package also no longer declares the chart libraries replaced by native bars.

On the same X28 DU, the webroot measured **5,092 KiB before** this deployment and **4,708 KiB after** the final UI-only installation, a reduction of **384 KiB (7.5%)**. The pre-deployment webroot and the new UI both retain the LuCI SSO helper. A verified backup archive is on the workstation, and the installer kept a router-side rollback directory. SmartDNS retained PID `6571` through the UI swaps; a local DNS lookup succeeded. These measurements do not show reduced resolver RSS, CPU use or query latency.

## UI 1.0.0 and X28 cross-build (2026-12-26)

The installed UI 1.0.0 webroot on X28 measured **4,396 KiB**, compared with **4,784 KiB** for the immediate previous UI backup. This is a **388 KiB (8.1%)** decrease for those two router directories. The active resolver was still the installed SmartDNS process. A single live sample showed `VmRSS` **10,200 KiB**, `MemAvailable` **131,516 KiB**, and load average **4.09/4.21/4.15**; it is not a before/after workload comparison.

The experimental OpenWrt 23.05.5 `aarch64_generic` cross-build produced a stripped resolver of **604,744 bytes** and a size-profile API plugin of **4,680,048 bytes**. The installed binaries measured **5,714,720** and **4,675,952 bytes**, respectively. The experimental pair totals **5,284,792 bytes**, compared with **10,390,672 bytes** for those two installed files. These are file-size observations only. The new binaries have not replaced the router's active engine or plugin, so RAM, CPU, DNS latency, firmware ABI behavior and actual installed footprint are still unproven.

Both experimental binaries started together under QEMU user-mode ARM64 with the SDK's musl root. A local DNS override returned the expected address, the public version endpoint responded, and an unauthenticated request to the protected DigitalWRT endpoint was rejected. This smoke check does not substitute for testing on the physical X28.

## Physical X28 sidecar probe (2026-12-26)

The probe `.ipk` was accepted by `opkg --noaction`, installed only under `/usr/lib/digitalwrt-dns-x28-probe/`, and its installed file hashes matched the cross-build. The sidecar resolver and API started on loopback ports `15353` and `16080` while the original SmartDNS process retained PID `6612`. A TCP DNS request for a local test override returned `192.0.2.1`; the public API version returned HTTP 200 and the protected DigitalWRT endpoint returned HTTP 401 without a session. The active port 53 still resolved a public domain. The sidecar was stopped and its package removed. The original engine and plugin hashes were unchanged before and after the probe.

One simultaneous process sample showed **10,280 KiB RSS** for active SmartDNS and **10,096 KiB RSS** for the sidecar. These processes had different configurations and workloads. This result cannot establish a RAM improvement, a latency improvement, or suitability for replacing the active service.

## Matched local-only comparison (2026-12-26)

The installed engine/plugin pair and the candidate pair were started sequentially as sidecars with the same loopback ports, local test override, upstream line, cache setting, and 100 warmup plus 1,000 measured UDP queries per run. Each measurement used a native ARM64 client on the X28, so SSH forwarding latency was excluded. The query was answered locally; this test does not measure upstream DNS, 5G radio, cache misses, or production workload.

| Run | Installed pair median / p95 | Candidate pair median / p95 |
|---|---:|---:|
| 1 | 181.8 / 299.4 µs | 145.5 / 274.2 µs |
| 2 | 154.8 / 271.1 µs | 168.2 / 283.6 µs |
| 3 | 131.1 / 247.4 µs | 162.8 / 297.8 µs |

The runs overlap and do not establish lower latency. After one warm run, the installed sidecar was **9,668 KiB RSS** and the candidate was **10,056 KiB RSS**; those single snapshots do not establish lower RAM use either. The candidate must be improved and remeasured before replacing the active resolver. Both benchmark sidecars were stopped, their temporary files removed, and the original PID `6612` remained active.

The benchmark client source is `scripts/bench-x28-udp.c`. It sends 100 warmup and 1,000 measured queries to an isolated loopback DNS service on port `15353`, checks the expected local override, then prints median and p95. It must not be used to claim real upstream or mobile-network latency.

## Command-shell removal check (2026-12-26)

After removing the command-shell route and PTY code from the candidate API plugin, the full native plugin suite passed **32 tests**. The rebuilt ARM64 pair passed QEMU DNS/API smoke checks. On the physical X28, the modified pair ran only on isolated loopback ports `15353` and `16080`: the local DNS override returned `192.0.2.1`, the version route returned HTTP 200, the protected product route returned HTTP 401 without a session, and `/api/tool/term` returned HTTP 404. The sidecar was stopped and its temporary files removed; the installed SmartDNS process remained PID `6612`. This validates the removal in the candidate, not in the still-active original plugin.

The isolated `0.1.0-rc2` probe `.ipk` contains that modified pair. Its SHA-256 is `cac35616f0695fe8d59c88bb8ffa28a1553e41ae29dd58c49df4c575b0f95e16`. The exact package passed QEMU DNS/API smoke checks, including the absent command route. The X28 accepted its metadata with `opkg --noaction install`; the uploaded package was then removed from `/tmp`. No production service or installed package was changed by this check.

## X28 UI and API 1.1.0 rollout (2026-12-26)

The API plugin 1.1.0 was cross-built for the X28, checked in QEMU, and tested as a loopback sidecar with both the experimental resolver and the installed resolver. The installed resolver was retained when the plugin and UI were deployed. The authenticated WebSocket reached a system login prompt, a foreign Origin was rejected, and a live browser command returned the expected account name. DNS and HTTPS API checks passed after the plugin restart.

The installed UI directory measured **4,764 KiB**, compared with **4,396 KiB** for the immediate previous UI. The command terminal and xterm assets account for a larger UI footprint. A live resolver sample after browser testing was **12,060 KiB RSS**; an earlier sample before this rollout was **10,580 KiB RSS** under a different workload. This does **not** show lower RAM use. Load average was **4.83/4.57/4.55** on the four-core X28 in one later sample, so the high-load issue remains unproven and unresolved.

Thirteen earlier UI backup directories were verified in an 18.4 MiB compressed archive on the workstation. Twelve were then removed from the router, leaving the immediate rollback directory. Overlay usage fell from **67.8 MiB** to **39.3 MiB** and available overlay rose to **243.6 MiB**. This disk cleanup is separate from resolver performance.
# Limited X28 live sidecar sample (2026-12-26)

`scripts/bench-x28-live-dns.c` and `scripts/bench-x28-live-sidecar.sh` sent 60 warm and 20 unique `example.com` subdomain requests per round to the installed resolver on `127.0.0.1:6053` and the disabled-by-default engine temporarily started at `127.0.0.1:15353`. The sequence was old/new/new/old. No DNS errors occurred. The sidecar was stopped afterward and port 53 stayed with dnsmasq.

| Workload | Installed resolver median/p95 (µs) | New engine median/p95 (µs) |
| --- | ---: | ---: |
| Warm, round 1 | 263/316 | 200/216 |
| Warm, round 2 | 112/318 | 82/207 |
| Unique names, round 1 | 115167/134168 | 157726/327088 |
| Unique names, round 2 | 134344/145157 | 153446/174750 |

This is a diagnostic sample, not a matched performance comparison. The production resolver and the sidecar use different upstream sets and cache policies. The new engine was slower for unique names in this sample. CPU/RSS and concurrency were not measured here, so no claim of lower resource use or overall speed is supported. A full matched three-round physical test remains a release gate.

A separate `/proc/PID/status` snapshot on the same X28 reported 648 kB VmRSS for the sidecar before and after 80 warm requests, versus 12,372 kB for the running installed service. These are process snapshots under different workloads and feature sets, not peak memory or equivalent-load measurements. The new engine's lower disk/RAM target remains unproven for a production replacement.
## X28 rc8 encrypted-upstream and LuCI transport probe, 2026-12-26

The installed but disabled `0.1.0-rc8` ARM64 engine was started only as a
loopback sidecar for each provider/transport pair. A TCP DNS query for
`example.com A` returned NOERROR with two answers through DigitalDNS DoT and
DoH. Google and Cloudflare returned SERVFAIL in all four cases. Separate
`curl --resolve` checks on the router showed the Google and Cloudflare HTTPS
connections reset by the network path, while DigitalDNS returned HTTP 400 to
an intentionally empty request. These are route-specific observations, not a
general judgement of the providers or an engine parity result. The endpoint
hostnames and paths match the providers' published documentation.

The new LuCI bridge was tested with a Lua 5.1 controller fixture on the X28:
eight fixed routes, GET-only behavior, an unknown-route rejection, offline
response and 64 KiB output bound passed. A short-lived sidecar then returned
JSON through the exact loopback `wget` command for all eight paths, and an
unauthenticated HTTPS request to the LuCI route returned 403. The browser
session was on the LuCI login page, so an authenticated HTTP request remains
untested. No port 53, dnsmasq, resolver, or UCI setting was changed.

## Matched X28 DU stable comparison

The v1.2.0 release records 20,000 verified DNS answers with equal cache limits, an identical local upstream, and repeated warm and cold rounds. DigitalWRT DNS 0.1.1 used less RSS and had lower warm-cache p95. SmartDNS Release48.5 had lower cold-cache p95. See the [matched benchmark and raw results](releases/v1.2.0-x28-du.md#matched-x28-performance).

The v1.2.1 comparison repeated the same workload with the new engine, the preceding engine and SmartDNS. All 30,000 requests returned the expected address. In cold rounds, engine 0.1.2 reached a median p50 of 1.166 ms and 180.5 CPU ticks per 2,500 requests. SmartDNS recorded 1.224 ms and 214.5 ticks. SmartDNS retained a cold p95 advantage of 0.042 ms. [Matched rounds, methodology and raw results](releases/v1.2.1-x28-du.md#matched-x28-du-performance)

The v1.2.2 head-to-head test checked another 30,000 requests under the same fixture. Cold p95 was 1.246 ms for engine 0.1.3, 1.408 ms for engine 0.1.2, and 1.454 ms for SmartDNS. Engine 0.1.3 also lowered cold CPU ticks and peak RSS relative to 0.1.2. [Matched X28 DU results](releases/v1.2.2-x28-du.md#matched-x28-du-performance)
