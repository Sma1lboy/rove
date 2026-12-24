export function argvHasFlag(argv: readonly string[], flag: string): boolean {
  return argv.some((a) => a === flag || a.startsWith(`${flag}=`))
}

export function flagValue(argv: readonly string[], flag: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag) return argv[i + 1]
    if (argv[i].startsWith(`${flag}=`)) return argv[i].slice(flag.length + 1)
  }
  return undefined
}

export function parseBoolLiteral(raw: string): boolean | undefined {
  if (["true", "1", "yes"].includes(raw)) return true
  if (["false", "0", "no"].includes(raw)) return false
  return undefined
}

export function switchFlag(argv: readonly string[], flag: string): boolean | undefined {
  let on = false
  for (const a of argv) {
    if (a === flag) on = true
    else if (a.startsWith(`${flag}=`)) {
      const value = parseBoolLiteral(a.slice(flag.length + 1))
      if (value === undefined) return undefined
      on = value
    }
  }
  return on
}

export function bypassFlag(
  flag: string,
  ...aliases: string[]
): { argv: (argv: readonly string[]) => readonly string[]; present: readonly string[] } {
  return { argv: (argv) => [...argv, flag], present: [flag, ...aliases] }
}

export function hasHelpFlag(argv: readonly string[]): boolean {
  for (const a of argv) {
    if (a === "--") return false
    if (a === "--help" || a === "-h") return true
  }
  return false
}

export function hasHelpOutsideValues(argv: readonly string[]): boolean {
  return argv.some((arg, i) => (arg === "--help" || arg === "-h") && !argv[i - 1]?.startsWith("--"))
}

export function parseStrictInt(raw: string | undefined, opts?: { min?: number; max?: number }): number | undefined {
  if (raw === undefined || !/^-?\d+$/.test(raw.trim())) return undefined
  const n = Number.parseInt(raw.trim(), 10)
  if (!Number.isSafeInteger(n)) return undefined
  if (opts?.min !== undefined && n < opts.min) return undefined
  if (opts?.max !== undefined && n > opts.max) return undefined
  return n
}

export function matchFlagValue(
  argv: readonly string[],
  index: number,
  names: readonly string[],
): { matched: true; flag: string; value: string | undefined; nextIndex: number } | { matched: false } {
  const arg = argv[index]
  if (arg === undefined) return { matched: false }
  for (const name of names) {
    if (arg === name) {
      return { matched: true, flag: name, value: argv[index + 1], nextIndex: index + 1 }
    }
    if (arg.startsWith(`${name}=`)) {
      return { matched: true, flag: name, value: arg.slice(name.length + 1), nextIndex: index }
    }
  }
  return { matched: false }
}
