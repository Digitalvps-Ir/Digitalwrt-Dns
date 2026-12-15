# Performance budget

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

Candidate measurements: [TODO] until local build and X28 acceptance are complete.
