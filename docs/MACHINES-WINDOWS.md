# Windows machines

Enable OpenSSH Server in an elevated PowerShell on Windows:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service sshd -StartupType Automatic; Start-Service sshd
```

Then register from your hub:

```bash
rove machine add jackson@192.168.1.45 --alias win
```

- **Administrator keys:** OpenSSH on Windows reads `%ProgramData%\ssh\administrators_authorized_keys` (restricted to `Administrators` and `SYSTEM`) instead of `~\.ssh\authorized_keys`:

```powershell
Add-Content "$env:ProgramData\ssh\administrators_authorized_keys" '<public key>'
icacls.exe "$env:ProgramData\ssh\administrators_authorized_keys" /inheritance:r /grant "*S-1-5-32-544:F" /grant "SYSTEM:F"
```

- **PowerShell profile output:** guard banners with `if (-not [Console]::IsOutputRedirected) { … }` to avoid slowing every connection.
- **Stdio relay:** Windows uses stdio relaying automatically. On any Unix host whose `sshd` disables Unix-socket forwarding, set `ROVE_MACHINE_TRANSPORT=stdio`.
