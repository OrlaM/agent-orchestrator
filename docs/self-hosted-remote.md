# Self-hosted remote hosts

## Set up a VM

Build and run the daemon from [this source tree](development.md). Keep its primary listener on loopback. Use a separate authenticated listener to pair each client.

1. On the host, run `ao remote on --lan-only` for a trusted private network. Traffic over plain LAN HTTP is unencrypted. Use `ao remote on` to open a Cloudflare tunnel instead. Cloudflare can read traffic at its HTTPS endpoint.
2. Run `ao remote pair`. The code works once and expires after ten minutes.
3. On the desktop, open **Settings → Remote hosts → Add host** and enter the host name, address and code. On a phone, use the pairing flow in **Machines**. Generate a new code for each client.

This fork keeps a separate desktop pairing file. Pair hosts again when switching from an upstream installation. Previously saved credentials are left untouched.

## Pair and revoke devices

Use `ao remote devices` to list devices, `ao remote devices revoke <ID>` to revoke one device, and `ao remote devices revoke --all` to revoke every device and rotate the pairing password. A device with an old shared password may pair again until you rotate the password or require device credentials. Run `ao remote off` to disable remote access.

## Use the VM

For private Git clones, pushes, or PRs, authenticate on the VM as the AO user:

```bash
gh auth login
gh auth setup-git
gh auth status
```

Pairing does not copy GitHub credentials from your laptop.

## If the VM does not show up

Run `ao remote` on the host. If a tunnel address changes, edit the saved address. If the credential has been revoked, pair again. Check that **Remote hosts** is enabled and that your client can reach the host.

## Status and other hosts

Use `ao status` on the host. For upgrades, install a matching build of this fork on the host. A manual host update can replace it with upstream software.

## Security and limits

- Host-ID checks prevent connecting to the wrong host, but not an active
  network attacker or a copied AO data directory. Desktop credentials are stored
  in `~/.ao/local-remotes.json` (or `AO_DATA_DIR/local-remotes.json`) with owner-only
  access, encrypted with the OS keychain where one is available.
- Cloudflare terminates tunnel TLS and can see traffic. Quick tunnels have no
  uptime guarantee and change hostname on restart.
- AO can edit host files; opening them in a client-side external editor needs
  a separate remote workspace connection.
