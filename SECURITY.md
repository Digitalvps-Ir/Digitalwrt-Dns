# Security policy

This project is in preview. The UI controls a DNS service and may expose query history, configuration and management actions; deploy it only through a trusted management network and HTTPS.

## Reporting

Please use GitHub's private vulnerability reporting for this repository when available. If it is unavailable, contact the repository owner privately through an existing trusted channel. Do not put an exploit, credentials, query logs or private router details in a public issue.

## Supported versions

Only the latest preview source is actively developed. No stable release or security support window is promised yet. The preview UI uses the installed SmartDNS API; security fixes to that binary require updating or replacing the underlying package, not only the static UI.

## Deployment safeguards

- Verify release checksums and the repository/tag before installation.
- Keep an off-device backup and the installer-created rollback directory until acceptance checks pass.
- Keep the dashboard and API off the public WAN unless a separate security review and access design are completed.
- Never store passwords, API keys, private certificates or session cookies in this repository or release files.
