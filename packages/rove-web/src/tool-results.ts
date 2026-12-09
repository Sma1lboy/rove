export function shellCommandsInCodexExecScript(code: string): string | null {
  if (!/\btools\.\w+\(/.test(code)) return null
  const quoted = [...code.matchAll(/\btools\.\w+\(\{\s*cmd\s*:\s*("(?:[^"\\]|\\.)*")/g)].map(([, cmd = '""']) => {
    try {
      return String(JSON.parse(cmd))
    } catch {
      return cmd.slice(1, -1)
    }
  })
  return quoted.length > 0
    ? quoted.join("\n")
    : [...new Set([...code.matchAll(/\btools\.(\w+)\(/g)].map(([, name = ""]) => name))].join(", ")
}

export function askedAnswers(output: string | undefined): string[] {
  return output ? [...output.matchAll(/"(?:[^"\\]|\\.)*"="((?:[^"\\]|\\.)*)"/g)].map(([, answer = ""]) => answer) : []
}
