# Reverse tunnel

If another machine (for example behind NAT or WSL) needs to be reached from `mac`, run on the behind-NAT machine:

![The behind-NAT machine opens an outbound ssh -N -R reverse tunnel to mac port 2222, allowing mac to connect back to local port 22](assets/automation/machines-tunnel.svg)

```bash
rove machine tunnel mac --install
```

This installs a persistent `ssh -N -R` service (systemd user unit on Linux/WSL, launchd agent on macOS) forwarding `127.0.0.1:2222` on `mac` to local port `22`, then register it on `mac` with `rove machine add <you>@127.0.0.1:2222`.

| Flag | Default | Effect |
|---|---|---|
| `--install` | Dry-run only | Install and start the background tunnel service |
| `--uninstall` | — | Remove the tunnel service |
| `--remote-port <n>` | `2222` | Loopback port opened on the target machine |
| `--local-port <n>` | `22` | Local `sshd` port to expose |

On WSL, systemd must be enabled (`[boot] systemd=true` in `/etc/wsl.conf`).
