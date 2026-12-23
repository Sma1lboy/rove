import { quoteShellArg, quoteShellArgv } from "../lib/pure/shell-command"

export const HEARTBEAT_MS = 15_000
const SILENCE_SECONDS = 60
const GRACE_SECONDS = 2

const FIND_TREE = [
  `tree() { ps -A -o pid= -o ppid= | awk -v r="$1" '{ p[$1] = $2 } END { print r; for (i in p) { j = p[i]; while (j != r && j > 1 && (j in p)) j = p[j]; if (j == r) print i } }'; };`,
  "hold() { kill -STOP $1; kill -STOP $(tree $1); tree $1; };",
]

const WATCHED = [
  ...FIND_TREE,
  `stop() { k=$(hold $c); ( (sleep ${GRACE_SECONDS}; kill -KILL $k) & ); kill -TERM $k; kill -CONT $k; };`,
  "exec 3<&0;",
  '"$@" </dev/null 3<&- & c=$!;',
  "( while :; do",
  `(sleep ${SILENCE_SECONDS}; kill -0 $$ && stop) & z=$!;`,
  "read -r x <&3 || break;",
  "kill -KILL $(hold $z);",
  "done;",
  "kill -KILL $(hold $z); stop ) >/dev/null 2>&1 & w=$!;",
  "wait $c; e=$?;",
  "exec 2>/dev/null;",
  "(kill -KILL $(hold $w)) >/dev/null &",
  "exit $e",
].join(" ")

const STOP_NOW = [
  "exec >/dev/null 2>&1;",
  ...FIND_TREE,
  "k=$(hold $1); kill -TERM $k; kill -CONT $k;",
  `n=${GRACE_SECONDS};`,
  "while [ $n -gt 0 ]; do",
  "l=; for p in $k; do kill -0 $p && l=1; done;",
  '[ "$l" ] || exit 0;',
  "sleep 1; n=$((n-1));",
  "done;",
  "kill -KILL $k; exit 0",
].join(" ")

export function stopTreeCommand(pid: number): string {
  return `sh -c ${quoteShellArg(STOP_NOW)} sh ${pid}`
}

export function announcedCommand(command: string, mark: string): string {
  return `sh -c 'printf "\\036%s %s\\n" "$1" "$PPID" >&2' sh ${mark}; ${command}`
}

export function announcedPid(
  mark: string,
  found: (pid: number) => void,
  pass: (chunk: Buffer) => void,
): (chunk?: Buffer) => void {
  let held = Buffer.alloc(0)
  let seen = false
  return (chunk) => {
    if (seen && chunk) return pass(chunk)
    held = chunk ? Buffer.concat([held, chunk]) : held
    const line = new RegExp(`\x1e${mark} (\\d+)\\r?\\n`).exec(held.toString("latin1"))
    const from = line ? line.index : chunk ? held.indexOf(0x1e) : -1
    const until = from === -1 || held.length - from > 100 ? held.length : from
    if (until > 0) pass(held.subarray(0, line ? line.index : until))
    held = line ? held.subarray(line.index + line[0].length) : held.subarray(until)
    if (!line) return
    seen = true
    found(Number(line[1]))
    if (held.length > 0) pass(held)
    held = Buffer.alloc(0)
  }
}

export function stoppableCommand(argv: readonly string[]): string {
  return `sh -c ${quoteShellArg(WATCHED)} sh ${quoteShellArgv(argv)}`
}
