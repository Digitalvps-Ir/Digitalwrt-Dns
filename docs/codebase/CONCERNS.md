# Known Concerns

## 1) Top Risks (Prioritized)

1. Packaging the Rust plugin for the X28 target ABI is [TODO]. Source import does not establish a working router package.
2. The RTL layout requires browser review on narrow screens, especially tables and terminal.
3. Upstream SmartDNS and WebUI are separate source histories; upgrades need both revision pins in `UPSTREAM.md`.

## 2) Technical Debt

The dashboard still contains upstream component layouts beyond the first brand and RTL pass. User-requested rules management and full device integration are [TODO].

## 3) Security Concerns

The plugin has authentication flags per route. Any new route must require auth unless deliberately public. Router credentials must never be committed.

## 4) Performance and Scaling Concerns

The UI has large MUI and icon dependencies (`ui/package.json`). Bundle size and X28 browser/render performance have not yet been measured.

## 5) Fragile/High-Churn Areas

There is only one fork baseline commit, so fork-specific churn cannot yet be measured. Router-specific LuCI embedding and SSO are not packaged in this repo [TODO].

## 6) `[ASK USER]` Questions

- None for this development pass; Persian RTL, all operational areas and the GitHub destination were specified.

## 7) Evidence

- `UPSTREAM.md`
- `ui/package.json`
- `ui/src/components/core/i18n.tsx`
- `core/plugin/smartdns-ui/src/http_server_api.rs`
