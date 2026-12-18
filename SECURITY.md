# Security and data handling

## Local access

This project is a single-user learning environment. The Compose stack binds the web interface and database to loopback. Nginx serves the dashboard and forwards API calls to FastAPI. HTTP Basic authentication protects the dashboard and API, with public health and readiness probes. Basic authentication over HTTP provides no transport encryption. Keep the stack on a trusted computer. The development launchers have no login.

Use a separate clean folder for source distribution. Keep `.env`, `.env.postgis`, `.oceanlens-private`, database volumes, exports, backups and `.oceanlens-ml` private. The login file holds a plaintext password. Never share container configuration dumps, screen recordings of login details or unreviewed logs. Close active browser sessions after a demo.

## Provider access

[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) The sample and derived fishing results use [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Keep the linked attribution with every web visualization using these data. Preserve source, license and change notices on redistributed material.

The [API terms](https://globalfishingwatch.org/our-apis/documentation/docs/license-rate-limits) describe organization representation and authority in section 2.B. An individual student should clarify eligibility with [Global Fishing Watch](https://globalfishingwatch.org/contact-us/) before relying on live access or publishing an API-backed service. A working token alone does not confirm authorization for each use case. Do not represent an institution without its authority.

The sample uses no API key. Only an authorized account holder should supply their own token to the backend. Do not let other users issue requests under your credentials. Use screenshots or the local sample for demonstrations. Keep live mode private. Review the [weather provider's terms](https://open-meteo.com/en/terms) before refreshing its bundled estimates.

## Before pushing

1. Inspect staged filenames with `git diff --cached --name-only`. Use a fresh repository for a first publication.
2. Run `python -m tools.release_check` after staging. This checks paths and text in the full Git index. It prints matched rule names without secret values.
3. Inspect images and binary exports separately. The check does not review screenshots, past commits, remote branches, dependency vulnerabilities or every possible credential format.
4. Review provider permissions, credits, third-party notices and the intended repository visibility. Keep GitHub image delivery disabled for a source-only release.

If a credential is exposed, revoke or rotate it at its issuer immediately. Review access logs and remove exposed copies from history and artifacts before republishing. Report vulnerabilities privately to the repository owner. Omit tokens and private archives from reports.
