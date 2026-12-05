export interface TmuxCommand {
  readonly name: string
  readonly bools: ReadonlySet<string>
  readonly values: Readonly<Record<string, readonly string[]>>
  readonly args: readonly string[]
}

interface CommandSpec {
  readonly bools: string
  readonly values: string
}

const SPECS: Readonly<Record<string, CommandSpec>> = {
  "split-window": { bools: "bdfhIPvZ", values: "celpFt" },
  "new-window": { bools: "abdkPS", values: "cenFt" },
  "send-keys": { bools: "FHlMRX", values: "Nt" },
  "display-message": { bools: "aIlNpv", values: "cdFt" },
  "list-panes": { bools: "as", values: "Ft" },
  "select-pane": { bools: "DdegLlMmRUZ", values: "Tt" },
  "kill-pane": { bools: "a", values: "t" },
  "has-session": { bools: "", values: "t" },
}

const ALIASES: Readonly<Record<string, string>> = {
  splitw: "split-window",
  neww: "new-window",
  send: "send-keys",
  display: "display-message",
  lsp: "list-panes",
  selectp: "select-pane",
  killp: "kill-pane",
  has: "has-session",
}

export const COSMETIC_COMMANDS: ReadonlySet<string> = new Set([
  "select-layout",
  "selectl",
  "resize-pane",
  "resizep",
  "set-option",
  "set",
  "set-window-option",
  "setw",
  "rename-window",
  "renamew",
  "select-window",
  "selectw",
  "refresh-client",
  "refresh",
  "bind-key",
  "bind",
  "unbind-key",
  "unbind",
  "source-file",
  "source",
])

const GLOBAL_VALUES = new Set(["L", "S", "f", "c", "T"])

export type TmuxInvocation =
  | { readonly kind: "version" }
  | { readonly kind: "command"; readonly command: TmuxCommand }
  | { readonly kind: "other"; readonly name: string | null }

function getopt(words: readonly string[], spec: CommandSpec) {
  const bools = new Set<string>()
  const values: Record<string, string[]> = {}
  let i = 0
  for (; i < words.length; i++) {
    const word = words[i] as string
    if (word === "--") {
      i++
      break
    }
    if (!word.startsWith("-") || word === "-") break
    for (let j = 1; j < word.length; j++) {
      const flag = word[j] as string
      if (spec.values.includes(flag)) {
        const value = j + 1 < word.length ? word.slice(j + 1) : words[++i]
        if (value !== undefined) values[flag] = [...(values[flag] ?? []), value]
        break
      }
      bools.add(flag)
    }
  }
  return { bools, values, rest: words.slice(i) }
}

export function parseTmuxArgv(argv: readonly string[]): TmuxInvocation {
  let i = 0
  for (; i < argv.length; i++) {
    const word = argv[i] as string
    if (!word.startsWith("-") || word === "-") break
    if (word === "-V") return { kind: "version" }
    if (GLOBAL_VALUES.has(word.slice(1, 2))) {
      if (word.length === 2) i++
    }
  }
  const raw = argv[i]
  if (raw === undefined) return { kind: "other", name: null }
  const name = ALIASES[raw] ?? raw
  const spec = SPECS[name]
  if (!spec) return { kind: "other", name }
  const { bools, values, rest } = getopt(argv.slice(i + 1), spec)
  return { kind: "command", command: { name, bools, values, args: rest } }
}

export function lastValue(command: TmuxCommand, flag: string): string | undefined {
  return command.values[flag]?.at(-1)
}

export function expandFormat(format: string, vars: Readonly<Record<string, string>>): string {
  return format.replace(/#\{([a-z_]+)\}/g, (_, name: string) => vars[name] ?? "")
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  enter: "\r",
  kpenter: "\r",
  escape: "\x1b",
  tab: "\t",
  btab: "\x1b[Z",
  space: " ",
  bspace: "\x7f",
  up: "\x1b[A",
  down: "\x1b[B",
  right: "\x1b[C",
  left: "\x1b[D",
  home: "\x1b[H",
  end: "\x1b[F",
  pageup: "\x1b[5~",
  ppage: "\x1b[5~",
  pagedown: "\x1b[6~",
  npage: "\x1b[6~",
  dc: "\x1b[3~",
  delete: "\x1b[3~",
  ic: "\x1b[2~",
}

function keyBytes(word: string): string | null {
  const named = KEY_NAMES[word.toLowerCase()]
  if (named !== undefined) return named
  const ctrl = /^(?:C-|\^)(.)$/i.exec(word)?.[1]
  if (ctrl !== undefined) {
    if (ctrl === " " || ctrl === "@") return "\0"
    const code = ctrl.toUpperCase().charCodeAt(0)
    return code >= 0x40 && code <= 0x5f ? String.fromCharCode(code & 0x1f) : null
  }
  const meta = /^M-(.+)$/.exec(word)?.[1]
  if (meta !== undefined) return `\x1b${keyBytes(meta) ?? meta}`
  return null
}

export function encodeKeys(args: readonly string[], literal: boolean): string {
  return args.map((arg) => (literal ? arg : (keyBytes(arg) ?? arg))).join("")
}
