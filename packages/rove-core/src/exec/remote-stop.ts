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

export interface RemoteProcess {
  readonly pid: number
  readonly born: string
}

const BORN =
  "born() { if [ -r /proc/$1/stat ]; then sed 's/.*) //' /proc/$1/stat | cut -d ' ' -f 20; else LC_ALL=C TZ=UTC0 ps -o lstart= -p $1; fi; };"

const ANNOUNCE = `${BORN} printf "\\036%s %s %s\\n" "$1" "$PPID" "$(born $PPID)" >&2`

const END_HELD = [
  "kill -TERM $k; kill -CONT $k;",
  `n=${GRACE_SECONDS};`,
  "while [ $n -gt 0 ]; do",
  "l=; for p in $k; do kill -0 $p && l=1; done;",
  '[ "$l" ] || exit 0;',
  "sleep 1; n=$((n-1));",
  "done;",
  "kill -KILL $k; exit 0",
]

const STOP_NOW = [
  "exec >/dev/null 2>&1;",
  BORN,
  ...FIND_TREE,
  '[ -n "$2" ] && [ "$(born $1)" = "$2" ] || exit 3;',
  "k=$(hold $1);",
  ...END_HELD,
].join(" ")

const STOP_CHILD = [
  "exec >/dev/null 2>&1;",
  ...FIND_TREE,
  `c=$(ps -A -o pid= -o ppid= | awk -v r="$1" -v w=$$ '$2 == r && $1 != w { print $1 }');`,
  '[ "$c" ] || exit 0;',
  "k=$(hold $c); kill -KILL $1;",
  ...END_HELD,
].join(" ")

const ON_HANGUP =
  '($s,$p,@f)=@ARGV; close STDIN if $f[0]; @h=(*STDIN,*STDOUT,*STDERR)[@f]; (-p $_ || -S _) or exit for @h; for (@h) { $r=""; vec($r,fileno $_,1)=1; 1 until select($x=$r,undef,undef,undef)>0 } exec "sh","-c",$s,"sh",$p if getppid==$p'

const ENDS_WITH_CONNECTION = [
  'w=; command -v perl >/dev/null 2>&1 && { LC_ALL=C perl -e "$1" "$2" $$ $3 <&3 3<&- & w=$!; } 3<&0;',
  '[ "$3" = 0 ] && exec </dev/null;',
  '[ "$w" ] || exec "${SHELL:-sh}" -lc "$4";',
  "exec 3>&2 2>/dev/null;",
  '(exec "${SHELL:-sh}" -lc "$4") 2>&3 3>&-; e=$?;',
  "kill -KILL $w; exit $e",
].join(" ")

export const LOGIN_SHELL_COMMAND = `sh -c ${quoteShellArgv([ENDS_WITH_CONNECTION, "sh", ON_HANGUP, STOP_CHILD])} `

const STDIN_ENDED =
  'exit 0 if -c STDIN && !-t STDIN; exit 1 unless -p STDIN || -S _; vec($r="",0,1)=1; exit 1 unless select($r,undef,undef,0)>0; $n=pack("i",0); ioctl(STDIN,$^O eq "linux"?0x541b:0x4004667f,$n) or exit 1; exit(unpack("i",$n)?1:0)'

export const HOLD_STDIN_OPEN = [
  'watch="1 2"',
  'quiet="${0%/*}/quiet"',
  `if perl -e ${quoteShellArg(STDIN_ENDED)} 2>/dev/null && { [ -p "$quiet" ] || mkfifo "$quiet" 2>/dev/null || [ -p "$quiet" ]; }; then`,
  '  exec 0<>"$quiet"',
  "  watch=0",
  "fi",
]

export function stopTreeCommand({ pid, born }: RemoteProcess): string {
  return `sh -c ${quoteShellArg(STOP_NOW)} sh ${pid} ${quoteShellArg(born)}`
}

export function announcedCommand(command: string, mark: string): string {
  return `sh -c ${quoteShellArg(ANNOUNCE)} sh ${mark}; ${command}`
}

export function announcedProcess(
  mark: string,
  found: (process: RemoteProcess) => void,
  pass: (chunk: Buffer) => void,
): (chunk?: Buffer) => void {
  let held = Buffer.alloc(0)
  let seen = false
  return (chunk) => {
    if (seen && chunk) return pass(chunk)
    held = chunk ? Buffer.concat([held, chunk]) : held
    const line = new RegExp(`\x1e${mark} (\\d+) ([^\\r\\n]*)\\r?\\n`).exec(held.toString("latin1"))
    const from = line ? line.index : chunk ? held.indexOf(0x1e) : -1
    const until = from === -1 || held.length - from > 200 ? held.length : from
    if (until > 0) pass(held.subarray(0, line ? line.index : until))
    held = line ? held.subarray(line.index + line[0].length) : held.subarray(until)
    if (!line) return
    seen = true
    found({ pid: Number(line[1]), born: line[2] ?? "" })
    if (held.length > 0) pass(held)
    held = Buffer.alloc(0)
  }
}

export function stoppableCommand(argv: readonly string[]): string {
  return `sh -c ${quoteShellArg(WATCHED)} sh ${quoteShellArgv(argv)}`
}
