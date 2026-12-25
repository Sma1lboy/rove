const SAFE_BARE_TOKEN = /^[A-Za-z0-9_/.:=-]+$/

export interface QuoteShellArgvOptions {
  readonly bareSafe?: boolean
  readonly windows?: boolean
}

export function quoteShellArg(value: string, opts: QuoteShellArgvOptions = {}): string {
  if (opts.bareSafe && SAFE_BARE_TOKEN.test(value)) return value
  if (opts.windows) return quoteWindowsArg(value)
  return `'${value.replace(/'/g, "'\\''")}'`
}

function quoteWindowsArg(value: string): string {
  let out = '"'
  let backslashes = 0
  for (const ch of value) {
    if (ch === "\\") {
      backslashes++
      continue
    }
    if (ch === '"') {
      out += `${"\\".repeat(backslashes * 2 + 1)}"`
      backslashes = 0
      continue
    }
    out += "\\".repeat(backslashes) + ch
    backslashes = 0
  }
  return `${out}${"\\".repeat(backslashes * 2)}"`
}

export function quoteShellArgv(argv: readonly string[], opts: QuoteShellArgvOptions = {}): string {
  return argv.map((arg) => quoteShellArg(arg, opts)).join(" ")
}

export function downloadThenRun(url: string, args: readonly string[], failed: string): string {
  const pass = args.length > 0 ? ` -s -- ${args.map((arg) => quoteShellArg(arg, { bareSafe: true })).join(" ")}` : ""
  return `script=$(curl -fsSL ${url}) && [ -n "$script" ] || { printf '%s\\n' ${quoteShellArg(failed)} >&2; exit 1; }; printf '%s\\n' "$script" | sh${pass}`
}
