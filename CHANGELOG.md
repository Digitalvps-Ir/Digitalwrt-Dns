# Changelog

## 1.2.0-rc23.1-rules

- Build the static dashboard in LuCI mode in CI, matching the distributed archive.
- Verify HTTP 415 and 413 on independent DoH connections so connection closure does not invalidate the next check.
- Refresh the Persian download and installation pages. Retain the same router-tested engine and UI binaries.

## 1.2.0-rc23-rules

- Add MAC rules, named domain lists, IP-answer filters, optional ECS and an explicit nftset-to-ipset mapping.
- Verify the X28 DU reboot, native LuCI settings and LAN load. Native nftables on the deployed DU awaits a compatible vendor kernel build.

## Unreleased — settings validation and layout

- Show the independent engine's bounded validation reason in the LuCI response and translate common DoH/bootstrap and proxy/UDP conflicts in the settings UI.
- Add client-side checks for supported numeric ranges, DoT/DoH syntax, proxy conflicts and required upstreams before applying a config.
- Refine the grouped RTL settings layout and place save feedback beside the save controls.
- Update the SmartDNS parity report with the current field-by-field scope. Local typecheck, lint, Lua bridge test and engine validation probes passed; X28 installation and live save acceptance remain pending.

## 1.2.0-rc13 native LuCI navigation — 2026-12-29

- Removed the fullscreen iframe overlay and placed DigitalWRT DNS in LuCI's content area, breadcrumb and seven-tab navigation. Each page has a real LuCI URL, so browser Back works.
- Added horizontal mobile tab controls and synchronized Carbon's light/dark switch with the embedded UI. Limited query history to 10 rows per page to bound mobile page height.
- Verified the seven live routes, sidebar, mobile menu, tabs, Back, theme changes, terminal output and DNS on the tested X28 DU. Kept an rc12 UI/menu rollback.

## 1.2.0-rc12 structured engine settings — 2026-12-29

- Added grouped RTL controls for all 26 config directives supported by the independent engine while retaining the complete raw editor.
- Connected both views to the active X28 config through the LuCI session, preserving the existing validation and rollback path.
- Checked an unsaved form edit against the raw file, mobile and desktop layout, active engine validation and live DNS. Legacy settings without engine behavior remain explicitly unsupported.

## 1.2.0-rc11 terminal height and historical component — 2026-12-29

- Identified the exact pre-cutover UI: static dashboard 1.1.3 plus LuCI integration 1.1.4. The independent engine cannot serve the old 6080 API without an adapter.
- Reused the original WebTerminal component with a LuCI command adapter, preserving its start/disconnect controls and Xterm styling.
- Bounded the Xterm container to the viewport to stop a ResizeObserver/FitAddon growth loop. Live browser checks with 200 output lines and reconnects kept the document height bounded; DNS service stayed active.

## 1.2.0-rc10 latest embedded dashboard layout — 2026-12-29

- Corrected the rc9 restoration to use the last embedded layout: navigation tabs across the top on desktop and mobile, with the active tab scrolled into view.
- Restored the redesigned Xterm console appearance and the log console controls. Both use the independent engine's authenticated LuCI bridge; commands remain bounded and noninteractive, and log events remain memory-only.
- Reused the richer overview layout with a sampled query rate, sparkline, cache meter and summary cards. Verified the X28 live route, terminal `id -un`, log navigation, DNS resolution and responsive widths.

## 1.2.0-rc9 restored dashboard shell — 2026-12-29

- Restored the previous DigitalWRT DNS navigation and dashboard shell on the tested X28 DU, with new independent-engine pages for status, queries, upstreams, clients, logs, terminal and settings.
- Connected the shell to the authenticated LuCI bridge, with a session-scoped CSRF token for writes. Kept the native v131 view and menu backup for rollback.
- Verified live data, a read-only terminal command, DNS resolution and responsive widths 320, 390, 768 and 1280 px. Full legacy API, log and PTY parity remain open.

## 1.2.0-rc7 bounded event log and English digits — 2026-12-29

- Cross-built and installed independent engine rc14 on the tested X28 DU without changing the active DNS configuration; preserved rc13 IPK and configuration for rollback.
- Added a bounded, memory-only upstream failure/recovery event ring and fixed local read/clear routes. The LuCI bridge protects clear with the admin session and CSRF check.
- Deployed LuCI v129 with English digits in Persian RTL, isolated LTR version/timing values, and an event panel. Live checks at 320, 390, 768 and 1280 pixels found no horizontal overflow.
- Passed Rust unit, integration, proxy/TLS fixture, controller, checksum, isolated router sidecar, live DNS and browser checks. Full legacy parity, persistent audit, PTY, reboot and sustained-load acceptance remain open.

All notable DigitalWRT DNS changes are recorded here. UI and X28 API plugin releases are separate from a complete resolver release.

## 1.2.0-rc6 bounded command console — 2026-12-29

- Added a LuCI-authenticated, CSRF-checked one-shot command console without a
  separate daemon or stored command history. Commands are limited to 2048
  bytes, 15 seconds and 16 KiB of output; temporary script files are removed.
- Deployed versioned v127 LuCI assets and controller with a v126 backup on the
  tested X28. A live harmless command returned `root`; GET was 405 and POST
  without a CSRF token was 403. No stable horizontal overflow was observed at
  320, 390, 768 and 1280 CSS pixels.
- This console is not an interactive PTY. Run/audit log streams and full old
  dashboard API parity remain open. The DNS engine and its active config were
  unchanged in this UI update.

## 1.2.0-rc5 TCP and proxy upstreams — 2026-12-29

- Added dedicated DNS-over-TCP upstreams and optional unauthenticated SOCKS5 or
  HTTP CONNECT tunnels for TCP, DoT and DoH. A mixed UDP-plus-proxy config is
  rejected to avoid accidental direct DNS egress.
- Passed local direct TCP, both proxy tunnel types and proxied DoT/DoH fixtures.
  Cross-built ARM64 rc13, checked its package, ran isolated DNS and direct-TCP
  sidecars on X28 DU, then upgraded the active resolver with rc12 staged for rollback.
- The live configuration remains unchanged and does not enable a proxy. Proxy
  authentication, UDP tunneling, per-upstream routing, full SmartDNS parity,
  matched-load and reboot acceptance remain open.

## 1.2.0-rc4 SmartDNS inventory and independent cache control — 2026-12-29

- Inventoried 114 pinned SmartDNS core directives, 145 legacy LuCI fields and
  34 legacy WebUI API routes with source locations and a Persian parity matrix.
- Added `POST /v1/cache/flush` to the loopback engine. It clears the bounded
  in-memory cache and immediately replaces an optional on-disk checkpoint;
  checkpoint writes are serialized with flushes.
- Added a LuCI-authenticated, CSRF-checked cache action and a compact mobile
  control. Cross-built rc12, passed local DNS/cache fixtures, ran an isolated
  sidecar smoke test, upgraded the tested X28 DU from rc11 with backup and
  rollback package staged, and verified direct/dnsmasq DNS and the UI action.
- This does not close proxy, dual-stack selection, client/domain/IP rule,
  DNS64, full log/terminal, matched-load or reboot acceptance gaps.

## 1.2.0-rc3 independent X28 configuration editor — 2026-12-29

- Added `--check-config` to the independent engine and cross-built rc11 for the
  tested X28 DU. Upgraded with a staged rc10 rollback package; live DNS and
  active configuration survived the package change.
- Added a LuCI-authenticated configuration read and CSRF-guarded save route.
  Saves stage a candidate, validate it with the engine, keep the old file,
  restart the service, and restore the old file if health fails.
- Added an advanced configuration editor to the independent LuCI view. A
  no-change save and an invalid candidate were checked on the real router.
- The command terminal, full old-core feature parity, equivalent sustained
  load test and reboot acceptance remain open.

## 1.2.0-rc2 independent X28 UI update — 2026-12-29

- Kept LuCI metric and query DOM nodes across refreshes and tolerated a single API
  failure without flashing the entire dashboard offline. Prevented overlapping polls.
- Added searchable recent queries, top domains and clients, and hourly/daily
  activity from the independent engine's authenticated LuCI bridge.
- Fixed upstream health to use the latest error instead of cumulative failures.
- Fixed the historical static UI's cache dialog refetch loop and rebuilt its
  mobile dialog as a full-screen card list; the old UI is not active on X28.
- Verified the new view on the real X28 at 320, 390, 768 and 1280 CSS pixels,
  with no horizontal overflow or browser console error. The engine is unchanged.
- Full settings editing, terminal, feature parity and long-running/reboot
  acceptance remain open; this is still a release candidate.

## 1.2.0-rc1 independent X28 DNS trial — 2026-12-29

- Switched the tested X28 DU dnsmasq upstream on port 6053 to the independent
  Rust engine. Kept dnsmasq on port 53 for DHCP and local names.
- Stopped and disabled the inherited resolver process, retained its package and
  private config backups for rollback, and installed the cross-built rc10 IPK.
- Replaced the DigitalWRT DNS LuCI entry with an independent, Persian RTL
  read-only status view. Its API is loopback-only behind LuCI authentication.
- Verified A, AAAA, TCP, EDNS/DNSSEC bypass, NXDOMAIN, live browser data,
  rejected anonymous API access, and package/config checksums. No reboot,
  long-running load, full settings editor, or terminal acceptance yet.

## 1.1.4 LuCI settings UI — 2026-12-29

- Redesigned the native LuCI settings below the dashboard with compact tabs,
  responsive field cards, clearer section headings and Carbon light/dark tokens.
- Shortened tab labels and replaced repetitive descriptions for General,
  Secondary DNS and Client Rules. DNS configuration values and behavior are unchanged.
- Added a versioned LuCI view and stylesheet path to avoid stale browser assets.
- The static dashboard remains at 1.1.3 and the resolver is not restarted.

## 1.1.3 UI — 2026-12-29

- Resized the desktop Query Log columns for the embedded LuCI view and raised table text size.
  Dates and ping values now stay on one line, with a 24-hour local timestamp.
- Added a direct domain search to the desktop toolbar and refreshed saved column settings
  so older, oversized column layouts do not override the new defaults.
- Measured embedded page height from scroll height to avoid an internal vertical scrollbar.
- Versioned the LuCI view module path so browsers with a cached 1.0.0 module load
  the new integration on a normal page visit.
- Preserve the previous build's immutable CSS and JS chunks during installation,
  so browsers still showing a cached page do not lose their styling. An asset
  manifest bounds this compatibility set to one previous release.
- This is a UI-only update; it does not change or restart the resolver.

## 1.1.2 UI — 2026-12-29

- Reworked the Clients card on narrow screens: grouped search and actions,
  kept MAC addresses intact, and separated the last-query date and 24-hour time.
  A client without a recorded query shows a dash instead of a 1970 date.
- Replaced the clipped embedded dashboard tab strip with a compact native page
  selector on phones and tablets. Desktop widths keep the full navigation tabs.
- Wrapped the LuCI Settings tab menu into two columns on phones and three on
  tablets inside the DigitalWRT DNS view, so all categories remain visible.
  Updated the embedded-page version URL so browsers load the new UI after install.
- Verified the static UI with synthetic client data at mobile, tablet and
  desktop widths. The production X28 DU was not reachable during this work;
  physical-router visual acceptance and installation remain pending.

## 1.1.1 UI — 2026-12-29

- Explain upstreams with zero observed queries instead of showing an ambiguous
  `Unknown` status, `0%` success and `0 ms` latency. Plain UDP/TCP/mDNS is
  identified as having no TLS; encrypted transports retain an unmeasured
  security state until data exists. The UI handles the currently installed API,
  while the API source also reports these states directly for future builds.
- Improved Query Log cards with a compact date and time, grouped search actions,
  and the DNS WKS type label. Query Log, Clients and Upstream Servers use cards
  on tablet widths where wide tables hid most columns.
- Verified the built UI against synthetic data in a local browser at 320px,
  390px, 768px, 1024px and 1440px in Persian; the 390px upstream view was
  also checked in English. This does not prove live X28 counters or DNS health.
- The X28 was outside the workstation's current network during this release;
  installation and live acceptance on the router remain pending.

## Unreleased — interface typography

- Replaced separate Persian and Latin dashboard fonts with self-hosted Estedad
  variable subsets, and included its OFL license in the UI package.
- Improved Persian text sizes, line spacing and RTL alignment across dashboard
  summaries, mobile data cards, navigation, console controls and the sign-in form.
- Checked the local browser preview at desktop and 390px mobile widths. The X28
  management address was unreachable from the workstation's current network;
  router installation and visual acceptance remain open.

## Unreleased — independent engine work

- Consume the complete chunked DoH response, including bounded trailers, before
  returning a TLS connection to the pool. A delayed-trailer fixture now checks
  two queries reuse one connection; this was verified on the native engine only.
- Added optional fixed-memory 24-hour/31-day query counters, independent of
  per-key history. Native, ARM64/QEMU and X28 loopback sidecar checks passed.
  The disabled `rc8` package was downgraded to `rc7` and reinstalled.
- Added optional bounded approximate top domain/client tables. The API
  reports capacity and error bounds; the default retains no per-key analytics.
  Native, ARM64/QEMU and X28 loopback sidecar checks passed. The disabled
  `rc7` package was downgraded to `rc6` and reinstalled for rollback proof.
- Added aggregate `/v1/metrics` counters without storing client/domain history;
  version reporting now matches the experimental `rc6` package. Native,
  ARM64/QEMU and X28 loopback sidecar checks passed. The disabled package was
  downgraded to `rc5` and reinstalled with the old DNS chain intact.
- Added up to eight UDP/TCP listen addresses with source-correct replies.
  Native, ARM64/QEMU and two-port X28 sidecar tests passed; the main DNS
  listener and dnsmasq routing were not changed.
- Added opt-in single-flight stale refresh with a 32-job cap. Native and
  ARM64/QEMU fixtures passed; the X28 loopback smoke test confirmed the new
  binary starts and answers with the option enabled. The installed `rc4` IPK
  remains disabled and was downgraded to `rc3` then reinstalled successfully.
- Added loopback-only independent `/v1/status` and `/v1/upstreams` endpoints;
  live X28 sidecar verification returned real query and upstream counters.
- Added an opt-in bounded RAM query history and `/v1/queries`. The default
  retains no client queries; an eight-entry live X28 sidecar test passed.
- Added a strict streaming importer for the active X28 DNS directives. It
  excludes UI credentials, rejects unrecognized rules, and produced a loopback
  candidate that answered eight uncached router queries.
- Built and installed a disabled-by-default X28 `0.1.0-rc2` IPK for the independent
  engine. Its loopback service answered a live DNS query, and package removal
  and reinstall preserved the active dnsmasq and resolver configuration.
- Added certificate-verified DoT and DoH upstreams with explicit bootstrap IPs.
  Local CA, hostname rejection, ARM64/QEMU, and X28 loopback sidecar tests passed.
  DigitalDNS answered on the X28; Google and Cloudflare were unreachable over
  both encrypted transports from the tested network path. The production DNS
  chain remains unchanged.
- Added bounded TLS connection reuse and fresh connection recovery for closed
  pooled sockets; validated both DoT and DoH with two uncached X28 queries.
- Removed the worker-queue hop from local-rule and cache-hit UDP responses, eliminating a measured latency regression on the X28 local-override fixture.
- Added basic EDNS positive caching without storing OPT records, fresh OPT responses for local answers with EDNS options, case-insensitive reply question matching, and malformed-packet regression tests.
- Measured the independent engine and installed resolver as isolated X28 sidecars. The independent engine was faster and used less RSS in the limited local-rule test; feature-parity and production-load comparison remain open. No active DNS service was replaced.
- Added a four-client native ARM64 UDP load fixture; the independent engine sustained about 35,000 local-rule QPS with zero errors versus about 18,000–21,000 for the installed SmartDNS sidecar in that fixture.

## 1.1.0 — 2026-12-26

- Added an opt-in command terminal with two authentication layers: the dashboard session and the X28 system login. The API checks WebSocket Origin, limits one session, bounds message sizes, and closes idle sessions.
- Restored `/dashboard/term` as a command terminal while `/dashboard/log` continues to show live logs.
- Cross-built the X28 ARM64 API plugin and tested it with both the experimental resolver and the installed X28 resolver on isolated loopback ports. Authenticated terminal upgrade and PTY output passed; a foreign Origin was rejected.
- Installed the API plugin and UI 1.1.0 on the X28 DU with checksums and backups. Live browser login, the system login prompt, and `id -un` returning `root` passed. DNS and HTTPS API remained healthy after restart.
- Kept the installed resolver. The experimental resolver has no proven RAM or DNS latency improvement and is not part of this release.
- Archived 13 prior UI backups on the workstation and retained one immediate rollback directory on the X28, freeing router overlay space.

## Historical candidate — X28 engine rc2

- Built a separate ARM64 resolver/API probe package and checked it on the X28 without replacing the active DNS service.
- Removed the API command-shell route and its PTY implementation. The UI compatibility path continues to show logs only.
- Passed 32 native plugin tests, ARM64 QEMU smoke checks, and an isolated physical X28 smoke check. The removed route returned HTTP 404 on the candidate.
- Measured local DNS latency and process RSS against the installed pair. The candidate has not demonstrated lower RAM use or latency, so it remains experimental.
- Packaged the modified pair as an isolated `0.1.0-rc2` X28 probe and checked its contents in QEMU and its OpenWrt package metadata with `opkg --noaction` on the X28.

## 1.0.0 — 2026-12-25

- Unified visible dashboard and LuCI branding as DigitalWRT DNS.
- Replaced the unused command-shell page with a compatibility view of live logs and removed xterm packages.
- Updated project links, login copy, status text, and release documentation.
- Preserved upstream license and engine/API identifiers required by the installed service.

## 0.1.0-preview.3 — 2026-12-24

- Added a compact LuCI embedded mode: one navigation row replaces the duplicate dashboard header and sidebar.
- Made the embedded frame follow its actual content height and match LuCI's light or dark appearance. The original LuCI settings remain below the dashboard.
- Kept the LuCI view and SSO helper as reproducible project sources under `luci/`, with upstream license attribution.
- Versioned the reusable Turbopack bootstrap URL so an update cannot pair stale browser code with newly deployed chunks.
- Confirmed typecheck, lint, static build, archive checksums, installer rollback and live X28 desktop/mobile rendering. The SmartDNS resolver was not restarted.

### Known limits

- The dashboard is still served from the SmartDNS UI port and embedded in LuCI; a fully native LuCI rewrite is not part of this preview.
- The original SmartDNS resolver and API plugin remain in use.

## 0.1.0-preview.2 — 2026-12-24

- Reworked the dashboard into a compact responsive overview with lightweight native history bars instead of chart libraries.
- Added mobile cards and page controls for query logs, clients and upstream servers; kept full tables available.
- Added Persian labels and fixed mobile pagination when the result count shrinks.
- Removed two unused error images from the static package.
- Built and installed the UI-only archive on the same X28 DU after a verified workstation backup. Live Persian and English views, mobile navigation, query-log pagination, upstreams and DNS resolution passed. The SmartDNS process was not restarted.

### Known limits

- The resolver and API plugin remain the existing SmartDNS binaries; lower resolver RAM or CPU use is not established.
- The terminal and audit log still need backend support and separate acceptance.
- The preview UI has no target-built X28 engine package.

## 0.1.0-preview.1 — 2026-12-16

- Imported pinned SmartDNS core and WebUI sources with preserved licenses.
- Added Persian RTL dashboard, English switch, DigitalWRT DNS branding, and authenticated product-info API source.
- Reduced static UI font payload and paused hidden-page statistics polling.
- Fixed RTL navigation and Persian data-table controls; tested desktop and 390 px mobile views on the X28.
- Added UI-only `tar.gz`/`zip` packaging, SHA-256 checksums, reversible OpenWrt installer, architecture, topology, install and release guides.
- Measured clean static web directory at 5,292 KiB on the X28 versus 7,672 KiB for the original installed web assets.

### Known limits

- The router still uses the original SmartDNS resolver and API plugin. The new Rust route is not live on the X28.
- An X28 `.ipk` or other complete engine binary is not yet available.
- Lower resolver RAM, CPU or DNS latency has not yet been established.
- Some wide data tables still need mobile layout work.
