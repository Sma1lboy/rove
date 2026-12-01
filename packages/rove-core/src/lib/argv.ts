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
