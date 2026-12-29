# Network access in this fork

This fork runs sessions on your computer. The daemon, desktop and phone builds have no product analytics or crash-reporting exporters. The daemon does not accept account tokens for remote access. Local logs, session history, usage and cost calculations remain on disk. Upgrading does not erase previous records, revoke credentials or delete information held by other services.

This is a source review of the main network paths. It is not a packet capture or a guarantee that the application or its subprocesses can work offline. Each destination can see connection metadata such as your IP address and the resources requested.

## Local defaults

- Startup reads cached pricing and user overrides. A model without a local price may show no estimate. The daemon skips registry checks, account polling, model discovery and credential validation for passive device listings. Launching or explicitly refreshing a provider can run its CLI and contact that provider.
- The welcome screen neither lists GitHub repositories nor starts GitHub sign-in. During project import, opening the owner selector requests GitHub accounts and organizations. Choosing an owner can send the proposed repository name to GitHub. Opening the GitHub picker requests your repositories. Typing a search there can send the search text to GitHub. The GitHub prerequisite check runs `gh auth token` locally with its output discarded. Project reads no longer look up GitHub renames or owner photos.
- Project pictures use the local cache. The desktop shell permits local and loopback resources. It skips external link metadata, favicons and pull request previews, including for drafts and hovers. The explicit daemon preview endpoints still fetch URLs when called directly. Generated pages and render checks run with external resources blocked. Mobile PR screenshots load when you choose **Show**.
- The following switches are independent and off by default. Set daemon variables before starting the daemon. Set the renderer variable when building the desktop app.

| Opt-in | What can leave the machine |
| --- | --- |
| `AO_PRICING_REFRESH=on` | [LiteLLM prices](../backend/internal/pricing/catalogsync/fetch.go) from raw.githubusercontent.com at startup and roughly daily. No prompts or usage counts are sent. |
| `AO_HARNESS_UPDATE_CHECKS=on` | [Release and registry checks](../backend/internal/service/systeminstall/official_versions.go) for installed agents at startup and every six hours. Package names and platform can be visible. |
| `AO_BACKGROUND_AGENT_PROBES=on` | Installed agents can check credentials, identity, models and limits with their providers in the background. |
| `VITE_AO_LINK_PREVIEWS=on` | The desktop can ask the daemon to fetch websites, icons and GitHub PR metadata on display or hover. Hosts may see paths and query strings. This does not relax the shell's image policy. |

## Configured background connections

- Paired computers can exchange credentials, status, version, project and session data through their saved addresses. Pair each client separately.
- Active sessions, saved accounts, configured repositories, trackers, and automations can refresh provider data, PRs, branches, issues, identity, quotas, and CI status without another click. These requests can identify accounts and repositories. Disable the integration or remove its configuration to stop them.

## Updates

Build upgrades from this checkout. The desktop no longer starts the upstream update or minimum-version checks. [Mobile updates](../packages/mobile/app.json) are disabled. The desktop does not automatically upgrade remote hosts, even with a saved preference from an older version. These changes do not update an already installed copy.

The CLI can open an existing installation. Verify which application it opens, especially when an upstream copy is already installed. Explicit commands such as `ao update`, manual remote-host upgrades, upstream package managers, installers and legacy npm launchers can fetch or install upstream software. Independently installed agents can still update from their vendors.

## Connections you initiate or enable

- **Agents and tools.** A coding agent can send prompts, code, diffs, attachments, terminal output and tool results to its model provider. It can run programs that contact other services. Each installed tool has its own settings for data collection. Installation and dictation model downloads also contact package registries, GitHub or Hugging Face.
- **Repository and workflow actions.** Pushes, issues, reviews, CI operations and automation can send code, comments, build logs or other task data to Git hosts, trackers and configured services. Connectors, MCP servers and webhooks can exchange credentials, arguments, events and results with their configured endpoints.
- **Phone access.** Pairing exposes a separate authenticated listener. A paired device can read session content and control work. Plain HTTP on a LAN does not encrypt the connection. If enabled, Tailscale or a Cloudflare tunnel adds another network service. Cloudflare terminates public HTTPS and can see the connection password and traffic. Desktop pairing starts LAN-only. Use `ao remote on --lan-only` for a trusted LAN, `ao remote on --tunnel` for Cloudflare, or add `--lan` to the latter for both. `ao remote off` stops access. Older LAN pairings require explicit tunnel setup again. Existing tunnel-only configurations and explicitly configured Tailscale routes can reconnect on restart.
- **Push notifications.** Pairing does not register for push. Enable notifications in phone settings for each machine. Older registrations need a new opt-in on builds of this fork. Once enabled, [Expo](../backend/internal/push/expo.go) receives a device push token, [notification title and body, host, project, session and notification IDs, event type and any PR URL](../backend/internal/push/dispatcher.go). Avoid enabling push for sensitive sessions.
- **Browsing and support.** Browsers, external links and embedded web content contact the sites you visit. Session links the daemon hands out use the local `ao://` scheme and open the desktop app without a network request. Opening a [prefilled GitHub report](../frontend/src/renderer/lib/report-problem.ts) can send its text in the URL before you submit the issue.

For strict isolation, restrict network access for the application, daemon and subprocesses. A local project can still use an external model, repository or tool.
