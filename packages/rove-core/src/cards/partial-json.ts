const CLOSER: Record<string, string> = { "{": "}", "[": "]" }

export function parsePartialJson(src: string): unknown {
  try {
    return JSON.parse(src)
  } catch {}
  const stack: string[] = []
  const closers = (): string => stack.slice().reverse().join("")
  let safe = ""
  let inString = false
  let isKey = false
  let escaped = false
  let prev = ""
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') {
        inString = false
        if (!isKey) safe = src.slice(0, i + 1) + closers()
        prev = ch
      }
      continue
    }
    if (ch === '"') {
      inString = true
      isKey = stack.at(-1) === "}" && (prev === "{" || prev === ",")
    } else if (ch === "{" || ch === "[") {
      stack.push(CLOSER[ch] as string)
      safe = src.slice(0, i + 1) + closers()
    } else if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) break
      safe = src.slice(0, i + 1) + closers()
    } else if (ch === ",") {
      safe = src.slice(0, i) + closers()
    }
    if (ch.trim() !== "") prev = ch
  }
  const attempts = inString && !isKey ? [`${src.replace(/\\(u[0-9a-fA-F]{0,3})?$/, "")}"${closers()}`, safe] : [safe]
  for (const text of attempts) {
    try {
      return JSON.parse(text)
    } catch {}
  }
  return undefined
}
