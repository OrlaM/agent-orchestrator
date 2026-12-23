# Network access in this fork

This fork runs sessions on your computer. The daemon, desktop and phone builds have no product analytics or crash-reporting exporters. The daemon does not accept account tokens for remote access. Local logs, session history, usage and cost calculations remain on disk. Upgrading does not erase previous records, revoke credentials or delete information held by other services.

This is a source review of the main network paths. It is not a packet capture or a guarantee that the application or its subprocesses can work offline. Each destination can see connection metadata such as your IP address and the resources requested.

## Background connections

| Trigger | Destination and data |
| --- | --- |
| Packaged desktop update and minimum-version checks | The [updater](../frontend/src/main/auto-updater.ts) and [version check](../frontend/src/main/desktop-version-floor.ts) use upstream GitHub release and raw file endpoints. Requests can identify the app version and platform. The installer, CLI update and host update workflows can also download upstream code. |
| Phone app startup | The [Expo update configuration](../packages/mobile/app.json) points at the upstream project on u.expo.dev. Update requests can identify the project, runtime and platform. |
| Pricing refresh | The daemon downloads the public [LiteLLM price list](../backend/internal/pricing/catalogsync/fetch.go) from raw.githubusercontent.com at startup and [roughly daily](../backend/internal/pricing/refresher.go). This fetch does not upload your token counts or prompts. |
| Agent version checks | Installed tools are checked against [vendor releases](../backend/internal/service/systeminstall/official_versions.go) or registries at startup and every six hours by default. Package names and platform can be visible. Set `AO_HARNESS_UPDATE_CHECKS=off` in the daemon environment to disable these checks. |
| Connected repositories and accounts | Git and provider tools may refresh branches, pull requests, issues, CI status, identity, agent availability and quotas. These requests use the relevant credentials and identify repositories, accounts or resources, even while you are not typing. |
| Content displayed in the app | [Repository avatars](../frontend/src/renderer/lib/repository-avatar.ts) can send owner names or IDs to their hosts. Hovering a link can cause the daemon to [fetch the target](../backend/internal/service/linkpreview/service.go), including its path and query string. |

**Use builds from this fork.** Upstream installers and updates can replace these changes. Before distributing a build, configure independent update channels or disable upstream updates.

## Connections you initiate or enable

- **Agents and tools.** A coding agent can send prompts, code, diffs, attachments, terminal output and tool results to its model provider. It can run programs that contact other services. Each installed tool has its own settings for data collection. Installation and dictation model downloads also contact package registries, GitHub or Hugging Face.
- **Repository and workflow actions.** Pushes, issues, reviews, CI operations and automation can send code, comments, build logs or other task data to Git hosts, trackers and configured services. Connectors, MCP servers and webhooks can exchange credentials, arguments, events and results with their configured endpoints.
- **Phone access.** Pairing exposes a separate authenticated listener. A paired device can read session content and control work. Plain HTTP on a LAN does not encrypt the connection. If enabled, Tailscale or a Cloudflare tunnel adds another network service. Cloudflare terminates public HTTPS and can see the connection password and traffic. The default `ao remote on` starts a tunnel. Use `ao remote on --lan-only` to avoid starting a public tunnel or `ao remote off` to disable remote access.
- **Push notifications.** When a device registers for push, [Expo](../backend/internal/push/expo.go) receives a device push token, [notification title and body, host, project, session and notification IDs, event type and any PR URL](../backend/internal/push/dispatcher.go). Avoid enabling push for sensitive sessions.
- **Browsing and support.** Browsers, external links and embedded web content contact the sites you visit. Opening an orchestrator.inc project or session link can disclose the corresponding identifiers in the URL. Opening a [prefilled GitHub report](../frontend/src/renderer/lib/report-problem.ts) can send its text in the URL before you submit the issue.

For strict isolation, restrict network access for the application, daemon and subprocesses. A local project can still use an external model, repository or tool.
