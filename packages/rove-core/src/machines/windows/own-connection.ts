import { basename } from "node:path"
import { quoteShellArg } from "../../lib/pure/shell-command.ts"

const TRIES = 8
const DROPPED = "kex_exchange_identification|Connection (reset|closed) by "
const DROPPED_BEFORE_SIGN_IN = "kex_exchange_identification"
const SIGN_IN_DROPPED =
  "rove: Windows dropped the connection while signing in, so nothing ran. The account there may be locked after wrong passwords: 'net user <name>' on that computer shows it, and it unlocks by itself, after 10 minutes by default. See https://docs.rove.run/rove/troubleshooting/windows"

export function ownConnection(sshArgv: readonly string[]): string[] {
  const [bin = "ssh", ...rest] = sshArgv
  const watched = basename(bin) === "ssh" ? ` -E "$w/log" -o PermitLocalCommand=yes -o "LocalCommand=: > '$w/on'"` : ""
  const ssh = [`${quoteShellArg(bin)}${watched}`, ...rest.map((arg) => quoteShellArg(arg))].join(" ")
  return [
    'w=$(mktemp -d "${TMPDIR:-/tmp}/rove-ssh.XXXXXX") || exit 255',
    "p=",
    `bye() { trap '' HUP INT TERM; [ -z "$p" ] || { kill "$p"; wait "$p"; } 2>/dev/null; rm -rf "$w"; exit "$1"; }`,
    "trap 'bye 129' HUP; trap 'bye 130' INT; trap 'bye 143' TERM",
    "exec 3<&0",
    "own() {",
    "  n=0",
    "  while :; do",
    '    rm -f "$w/on"; : > "$w/log"',
    `    ${ssh} "$1" <&3 3<&- & p=$!`,
    '    wait "$p"; rc=$?; p=',
    `    [ "$rc" = 255 ] && [ ! -e "$w/on" ] && [ "$n" -lt ${TRIES} ] && grep -qE '${DROPPED}' "$w/log" || break`,
    '    n=$((n + 1)); sleep "$((n / 2)).$(($$ % 10))" & p=$!',
    '    wait "$p"; p=',
    "  done",
    '  cat "$w/log" >&2',
    `  if [ "$rc" = 255 ] && [ ! -e "$w/on" ] && grep -qE '${DROPPED}' "$w/log" && ! grep -q ${DROPPED_BEFORE_SIGN_IN} "$w/log"; then`,
    `    echo ${quoteShellArg(SIGN_IN_DROPPED)} >&2`,
    "  fi",
    '  return "$rc"',
    "}",
  ]
}

export function ownConnectionArgv(sshArgv: readonly string[], command: string): string[] {
  return ["sh", "-c", [...ownConnection(sshArgv), 'own "$1"; bye "$rc"'].join("\n"), "sh", command]
}
