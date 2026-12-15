# Project development notes

- Use `README.md` and `docs/DEVELOPMENT.fa.md` for the current build and test commands.
- Treat `core/` and `ui/` as differently licensed components; preserve upstream notices and `UPSTREAM.md` provenance.
- Do not claim a target package exists until it is cross-built and installed on the exact OpenWrt target. The current X28 runs this project's static UI over the original SmartDNS engine and API.
- Keep generated `node_modules`, `.next`, `out`, `target` and `dist` outside Git. Prefer a scratch build directory when workspace disk is limited.
- Never commit credentials, cookies, router backups, query histories or private screenshots. Test UI changes in Persian RTL, English and mobile view.
- Package and installation changes require a checksum test, a backup and a rollback check before deployment.
