# Contributing

DigitalWRT DNS welcomes focused bug reports, documentation fixes and code changes. Please check [ROADMAP.fa.md](docs/ROADMAP.fa.md) and open issues first.

1. Describe the affected component: C resolver, Rust API, UI, OpenWrt packaging or documentation.
2. Include exact firmware, CPU architecture and package manager when reporting device behavior. A result from one X28 does not establish support for another device.
3. Keep changes scoped. Add or update meaningful tests for API behavior, installation/rollback and user-visible regressions.
4. For UI changes, check Persian RTL and English on desktop and a 390 px mobile viewport. Do not remove motion or theme features as a shortcut to performance.
5. Run the relevant commands in [DEVELOPMENT.fa.md](docs/DEVELOPMENT.fa.md) and report what ran. Do not describe a source build as a target-installed package.
6. Preserve upstream license notices. Do not commit credentials, private DNS history, router backups, keys, cookies or private screenshots.

Use the issue templates for a reproducible report. Security problems should follow [SECURITY.md](SECURITY.md).
