# ao remote

Run `ao remote` to check access, and `ao remote pair` to print a one-time code. Treat codes and passwords as secrets.

Use `ao remote on --lan-only` for a trusted network. LAN connections use plaintext HTTP. For a managed tunnel use `ao remote on --tunnel`. Cloudflare terminates TLS and can read the traffic.

List devices with `ao remote devices`, revoke a device with `ao remote devices revoke <id>`, or turn off the listener with `ao remote off`.
