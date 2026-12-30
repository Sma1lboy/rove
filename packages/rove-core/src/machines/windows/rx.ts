import { quoteShellArg } from "../../lib/pure/shell-command.ts"
import { powershellCommand, psQuote } from "../windows-remote.ts"
import { ownConnection } from "./own-connection.ts"

const LOCATE_GIT_BASH = [
  '$b = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, "$env:LOCALAPPDATA\\Programs") | Where-Object { $_ } |',
  "  ForEach-Object { Join-Path $_ 'Git\\bin\\bash.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1",
  "if (-not $b) { [Console]::Error.WriteLine('rove: Git for Windows (bash.exe) not found on this machine'); exit 127 }",
  "$env:CHERE_INVOKING = '1'",
].join("\n")

export const SSH_SHELL_PROBE = "echo %OS%"
export const SSH_SHELL_IS_CMD = /^Windows_NT\r?$/m

export const RX_MARKER = "@@rove-rx@@"

const LONGEST = { cmd: 7000, powershell: 30_000 }

const RX_PRELUDE = ["$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'", LOCATE_GIT_BASH].join(
  "\n",
)

const END_TREE = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "function tree {",
  "  $all = Get-CimInstance Win32_Process",
  "  & $b -c 'exec 2>/dev/null; for d in /proc/[0-9]*; do read u < $d/ppid && read w < $d/winpid && echo ${d#/proc/} $u $w; done' |",
  "    % { $q = $_ -split ' '; if ($q[1] -eq '1' -and $up[$q[0]]) { $q[1] = $up[$q[0]][1] }; $up[$q[0]] = $q }",
  "  do { $n = $s.Count; foreach ($q in $up.Values) { $w = $up[$q[1]]; if ($w -and $s[[int]$w[2]]) { $s[[int]$q[2]] = $s[[int]$w[2]] } }",
  "    foreach ($q in $all) { $t = $s[[int]$q.ParentProcessId]; if ($t -and $q.CreationDate -ge $t) { $s[[int]$q.ProcessId] = $q.CreationDate } }",
  "  } while ($s.Count -gt $n) }",
  "$up = @{}; $s = @{ [int]$p.Id = $p.StartTime.AddSeconds(-1) }",
  "tree; do { tree; $n = $s.Count; Stop-Process -Id @($s.Keys) -Force; tree } while ($s.Count -gt $n)",
].join("\n")

const CONNECTED = [
  "$c = \"$env:SSH_CONNECTION\" -split ' '",
  "function connected { try { [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpConnections() |",
  "  ? { $_.State -eq 'Established' -and $_.RemoteEndPoint.Port -eq $c[1] -and $_.LocalEndPoint.Port -eq $c[3] }) } catch { $true } }",
  "$watch = $c.Count -eq 4 -and (connected)",
].join("\n")

function rxRun(path: string): string {
  return [
    CONNECTED,
    `Set-Location -LiteralPath ${psQuote(path)}`,
    `[Console]::Out.Write("${RX_MARKER}\`n"); [Console]::Out.Flush()`,
    "$p = Start-Process -FilePath $b -ArgumentList @('-l', ('\"' + $f + '\"')) -NoNewWindow -PassThru",
    "$null = $p.Handle",
    "while (-not $p.WaitForExit(1000)) { if ($watch -and -not (connected)) {",
    END_TREE,
    "} }",
    "Remove-Item -LiteralPath $f -ErrorAction SilentlyContinue",
    "exit $p.ExitCode",
  ].join("\n")
}

const TAKE_COMMAND =
  'f=$(mktemp) && head -c "$n" > "$f" && [ "$(wc -c < "$f")" -eq "$n" ] && cygpath -w "$f" || { rm -f "$f"; exit 1; }'

export const RX_HELP = [
  "case $1 in -h|--help)",
  "  echo \"Usage: rx '<command>'\"",
  '  echo "Run one command in this task\'s workspace on another machine. Flags inside the quotes reach the command."',
  "  exit 0 ;;",
  "esac",
]

export function windowsRxScript(sshArgv: readonly string[], path: string, cmdShell: boolean): string {
  const exit = cmdShell ? "" : "; exit \\$LASTEXITCODE"
  const ps = "powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand"
  const inline = `${RX_PRELUDE}\n$f = [IO.Path]::GetTempFileName()\n[IO.File]::WriteAllBytes($f, [Convert]::FromBase64String('`
  return [
    "#!/bin/sh",
    "# Rove: run one command in this task's workspace on another machine (Windows).",
    ...RX_HELP,
    ...ownConnection(sshArgv),
    `head=${quoteShellArg(inline)}`,
    `tail=${quoteShellArg(`'))\n${rxRun(path)}`)}`,
    `utf16() { iconv -f UTF-8 -t UTF-16LE | base64 | tr -d '\\n'; }`,
    `inline() { printf '%s%s%s' "$head" "$(printf '%s' "$1" | base64 | tr -d '\\n')" "$tail" | utf16; }`,
    `strip() { while IFS= read -r l; do case $l in ${RX_MARKER}*) exec cat ;; esac; done; }`,
    "go() {",
    '  rm -f "$w/out"; mkfifo "$w/out" || bye 255',
    '  strip < "$w/out" 3<&- & s=$!',
    `  own "${ps} $1${exit}" > "$w/out"`,
    '  wait "$s"',
    "}",
    'enc=$(inline "$1")',
    `if [ \${#enc} -gt ${cmdShell ? LONGEST.cmd : LONGEST.powershell} ]; then`,
    `  printf '%s' "$1" > "$w/command"`,
    '  n=$(($(wc -c < "$w/command")))',
    `  go "$(inline "n=$n; "${quoteShellArg(TAKE_COMMAND)})" 3< "$w/command" > "$w/taken"`,
    `  f=$(tr -d '\\r\\n' < "$w/taken" | sed "s/'/''/g")`,
    `  [ -n "$f" ] || { echo "rx: the command did not reach the Windows machine whole, so it did not run" >&2; bye 255; }`,
    `  enc=$(printf '%s\\n$f = '"'%s'"'\\n%s' ${quoteShellArg(RX_PRELUDE)} "$f" ${quoteShellArg(rxRun(path))} | utf16)`,
    "fi",
    'go "$enc"',
    'bye "$rc"',
    "",
  ].join("\n")
}

export function windowsRshScript(sshArgv: readonly string[], path: string): string {
  const [ssh = "ssh", ...rest] = sshArgv
  const script = [LOCATE_GIT_BASH, `Set-Location -LiteralPath ${psQuote(path)}`, "& $b -il"].join("\n")
  return [
    "#!/bin/sh",
    "# Rove: open a shell in this task's workspace on another machine (Windows).",
    `exec ${[ssh, "-t", ...rest].map((a) => quoteShellArg(a)).join(" ")} ${quoteShellArg(powershellCommand(script))}`,
    "",
  ].join("\n")
}
