function embeddedJson(text: string): { prefix: string; value: unknown } | null {
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  try {
    return { prefix: text.slice(0, start).trim(), value: JSON.parse(text.slice(start, end + 1)) }
  } catch {
    return null
  }
}

const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" ? Reflect.get(value, key) : undefined

export function runErrorText(error: string): { summary: string; full: string } {
  const found = embeddedJson(error)
  if (!found) return { summary: error, full: error }
  const inner = field(found.value, "error") ?? found.value
  const message = field(inner, "message")
  const code = field(inner, "code")
  const said = typeof message === "string" ? (typeof code === "string" ? `${code}: ${message}` : message) : null
  const prefix = found.prefix.replace(/:$/, "")
  return {
    summary: said ? `${prefix} — ${said}` : error,
    full: `${found.prefix}\n${JSON.stringify(found.value, null, 2)}`,
  }
}

function prettyJson(text: string): string | null {
  const trimmed = text.trim()
  if (!/^[[{]/.test(trimmed)) return null
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return null
  }
}

export const responseText = (text: string): string => prettyJson(text) ?? text

export function writtenAsMarkdown(run: {
  readonly status: string
  readonly response?: { readonly text: string }
}): boolean {
  return run.status !== "ran" && run.status !== "script_failed" && prettyJson(run.response?.text ?? "") === null
}
