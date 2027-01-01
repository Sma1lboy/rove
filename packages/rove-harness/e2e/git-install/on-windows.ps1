$ErrorActionPreference = "Stop"
$rove = (Get-Location).Path
New-Item -ItemType Directory -Force C:\first | Out-Null
Copy-Item (Get-Command bun).Source C:\first\bun.exe

Start-Process "C:\Program Files\Git\unins000.exe" "/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES" -Wait
while (Test-Path "C:\Program Files\Git\cmd\git.exe") { Start-Sleep 1 }
if (Test-Path "C:\Program Files\Git") { Rename-Item "C:\Program Files\Git" "Git-gone" }
Rename-Item "C:\Program Files\nodejs" "nodejs-gone"

@"
`$env:PATH = "C:\first;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
`$env:USERPROFILE = [Environment]::GetFolderPath("UserProfile")
`$env:HOMEDRIVE = `$env:USERPROFILE.Substring(0, 2)
`$env:HOMEPATH = `$env:USERPROFILE.Substring(2)
`$env:APPDATA = "`$env:USERPROFILE\AppData\Roaming"
`$env:LOCALAPPDATA = "`$env:USERPROFILE\AppData\Local"
`$env:TEMP = "`$env:LOCALAPPDATA\Temp"
`$env:TMP = `$env:TEMP
New-Item -ItemType Directory -Force `$env:APPDATA, `$env:TEMP | Out-Null
Remove-Item Env:SHELL, Env:HOME, Env:GIT_INSTALL_ROOT -ErrorAction SilentlyContinue
whoami /groups | findstr /c:"Mandatory Label" /c:"BUILTIN\Administrators"
Set-Location "$rove"
bun --conditions=browser packages/rove-harness/e2e/git-install/check.ts
"exit `$LASTEXITCODE"
"PATH of this user: " + [Environment]::GetEnvironmentVariable("PATH", "User")
"@ | Set-Content C:\first\first.ps1

$start = @{
  FilePath = "powershell"
  ArgumentList = "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:\first\first.ps1"
  RedirectStandardOutput = "C:\first\out.txt"
  RedirectStandardError = "C:\first\err.txt"
  PassThru = $true
}
if ($env:WHO -like "not*") {
  $password = ConvertTo-SecureString ("A1!" + [guid]::NewGuid().ToString("N")) -AsPlainText -Force
  New-LocalUser person -Password $password | Out-Null
  Add-LocalGroupMember Users person
  icacls C:\first /grant "person:(OI)(CI)M" /T /Q | Out-Null
  New-Item -ItemType Directory -Force "$rove\packages\rove-daemon\.cache" | Out-Null
  icacls "$rove\packages\rove-daemon\.cache" /grant "person:(OI)(CI)M" /Q | Out-Null
  $start.Credential = New-Object pscredential("person", $password)
  $start.LoadUserProfile = $true
  $start.WorkingDirectory = "C:\first"
}
$run = Start-Process @start
if (-not $run.WaitForExit(900000)) { "gave up after 15 minutes" }
Get-Content C:\first\out.txt, C:\first\err.txt
"Git for everyone: " + (Test-Path "C:\Program Files\Git\cmd\git.exe")
if (-not (Select-String -Quiet -Path C:\first\out.txt -Pattern "^exit 0$")) { exit 1 }
exit 0
