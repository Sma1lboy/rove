export const HERMES_PLUGIN_NAME = "rove-agent-state"

export type HermesConfigEdit =
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly reason: string }

function indentOf(line: string): number | undefined {
  if (!line.trim() || line.trim().startsWith("#")) return undefined
  const match = /^ */.exec(line)
  const indent = match ? match[0].length : 0
  return line[indent] === "\t" ? undefined : indent
}

function keyAt(line: string, indent: number): string | undefined {
  if (indentOf(line) !== indent) return undefined
  const match = /^ *(["']?)([A-Za-z0-9_.-]+)\1:(?:\s|$)/.exec(line)
  return match?.[2]
}

function inlineValue(line: string): string {
  const match = /^ *(["']?)[A-Za-z0-9_.-]+\1:(.*)$/.exec(line)
  return (match?.[2] ?? "").trim()
}

function listItemAt(line: string, indent: number): string | undefined {
  if (indentOf(line) !== indent) return undefined
  const match = /^ *- *(.*)$/.exec(line)
  if (!match) return undefined
  return match[1].trim().replace(/^["']|["']$/g, "")
}

function join(lines: readonly string[], trailingNewline: boolean): string {
  return lines.join("\n") + (trailingNewline ? "\n" : "")
}

export function setHermesPluginEnabled(content: string, enabled: boolean): HermesConfigEdit {
  const trailingNewline = content.endsWith("\n") || content === ""
  const lines = content.length > 0 ? content.replace(/\n$/, "").split("\n") : []

  const pluginsIndex = lines.findIndex((line) => keyAt(line, 0) === "plugins")
  if (pluginsIndex < 0) {
    if (!enabled) return { ok: true, content }
    const head = content.replace(/\n+$/, "")
    const block = `plugins:\n  enabled:\n    - ${HERMES_PLUGIN_NAME}\n`
    return { ok: true, content: head ? `${head}\n${block}` : block }
  }
  if (inlineValue(lines[pluginsIndex] ?? "") !== "") {
    return { ok: false, reason: '"plugins" is written inline; Rove only edits a block mapping' }
  }

  let pluginsEnd = lines.length
  for (let i = pluginsIndex + 1; i < lines.length; i++) {
    if (indentOf(lines[i] ?? "") === 0) {
      pluginsEnd = i
      break
    }
  }

  const enabledIndex = lines.slice(pluginsIndex + 1, pluginsEnd).findIndex((line) => keyAt(line, 2) === "enabled")
  if (enabledIndex < 0) {
    return { ok: false, reason: '"plugins" has no "enabled" key that Rove can add to' }
  }
  const enabledAt = pluginsIndex + 1 + enabledIndex
  const enabledValue = inlineValue(lines[enabledAt] ?? "")

  if (enabledValue === "[]") {
    if (!enabled) return { ok: true, content }
    const next = [...lines]
    next.splice(enabledAt, 1, "  enabled:", `    - ${HERMES_PLUGIN_NAME}`)
    return { ok: true, content: join(next, trailingNewline) }
  }
  if (enabledValue !== "") {
    return { ok: false, reason: '"plugins.enabled" is written inline; Rove only edits a block list' }
  }

  let listEnd = pluginsEnd
  for (let i = enabledAt + 1; i < pluginsEnd; i++) {
    const line = lines[i] ?? ""
    const indent = indentOf(line)
    if (indent !== undefined && indent <= 2 && listItemAt(line, indent) === undefined) {
      listEnd = i
      break
    }
  }

  const itemIndent = (() => {
    for (let i = enabledAt + 1; i < listEnd; i++) {
      const indent = indentOf(lines[i] ?? "")
      if (indent !== undefined && listItemAt(lines[i] ?? "", indent) !== undefined) return indent
    }
    return 4
  })()

  let existing = -1
  for (let i = enabledAt + 1; i < listEnd; i++) {
    if (listItemAt(lines[i] ?? "", itemIndent) === HERMES_PLUGIN_NAME) {
      existing = i
      break
    }
  }

  if (enabled) {
    if (existing >= 0) return { ok: true, content }
    const next = [...lines]
    next.splice(enabledAt + 1, 0, `${" ".repeat(itemIndent)}- ${HERMES_PLUGIN_NAME}`)
    return { ok: true, content: join(next, trailingNewline) }
  }
  if (existing < 0) return { ok: true, content }
  const next = [...lines]
  next.splice(existing, 1)
  return { ok: true, content: join(next, trailingNewline) }
}
