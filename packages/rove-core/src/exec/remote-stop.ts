import { quoteShellArg, quoteShellArgv } from "../lib/pure/shell-command"

export const HEARTBEAT_MS = 15_000
const SILENCE_SECONDS = 60
const GRACE_SECONDS = 2

const WATCHED = [
  `tree() { ps -A -o pid= -o ppid= | awk -v r="$1" '{ p[$1] = $2 } END { print r; for (i in p) { j = p[i]; while (j != r && j > 1 && (j in p)) j = p[j]; if (j == r) print i } }'; };`,
  "hold() { kill -STOP $1; kill -STOP $(tree $1); tree $1; };",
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

export function stoppableCommand(argv: readonly string[]): string {
  return `sh -c ${quoteShellArg(WATCHED)} sh ${quoteShellArgv(argv)}`
}
