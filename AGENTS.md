# Project development notes

- Use `README.md` and `docs/DEVELOPMENT.fa.md` for the current build and test commands.
- Treat `core/` and `ui/` as differently licensed components; preserve upstream notices and `UPSTREAM.md` provenance.
- `engine/` is a new MIT-licensed implementation; do not copy code from `core/` into it. The owner explicitly authorized a supervised cutover on the tested X28 DU before full acceptance. The independent engine now serves its dnsmasq upstream on port 6053 there. Keep future devices on sidecar ports until their own migration and rollback checks pass; do not call the X28 trial a general final release.
- Do not claim a target package exists until it is cross-built and installed on the exact OpenWrt target. On the tested X28, the independent rc14 IPK and LuCI v131 view with v130 styling are active. The console is noninteractive and bounded; do not call it PTY parity. The event log is memory-only and records upstream state changes, not full audit parity. The old packages remain installed but their process is stopped and startup disabled for rollback. The previous static dashboard source remains in `ui/`; changing its source does not mean its API has been connected to the independent engine.
- Keep generated `node_modules`, `.next`, `out`, `target` and `dist` outside Git. Prefer a scratch build directory when workspace disk is limited.
- Never commit credentials, cookies, router backups, query histories or private screenshots. Test UI changes in Persian RTL, English and mobile view.
- Package and installation changes require a checksum test, a backup and a rollback check before deployment.
