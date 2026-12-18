import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { parse as parseToml } from "smol-toml"
import { isRoveHook } from "./json-hooks.ts"

const BLOCK_BEGIN = "# >>> rove hooks"
const BLOCK_END = "# <<< rove hooks"

export function wrapTomlHookBlock(tables: readonly string[]): string {
  return [BLOCK_BEGIN, ...tables, BLOCK_END].join("\n")
}

export function removeTomlHookBlock(content: string, isRoveTable: (body: readonly string[]) => boolean): string {
  const lines = content.split("\n")
  const out: string[] = []
  let removed = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const trimmed = line.trim()
    if (trimmed === BLOCK_BEGIN || trimmed === BLOCK_END) {
      removed = true
      continue
    }
    if (trimmed === "[[hooks]]") {
      let end = i + 1
      while (end < lines.length && !/^\s*(\[|#|$)/.test(lines[end] ?? "")) end++
      if (isRoveTable(lines.slice(i + 1, end))) {
        removed = true
        i = end - 1
        continue
      }
    }
    if (removed && trimmed === "" && (out.length === 0 || out[out.length - 1] === "")) continue
    removed = false
    out.push(line)
  }
  return out.join("\n")
}

export function isRoveTomlHookTable(body: readonly string[], verbs: readonly string[]): boolean {
  try {
    const doc = parseToml(["[[hooks]]", ...body].join("\n"))
    const hook = Array.isArray(doc.hooks) ? doc.hooks[0] : undefined
    return !!hook && typeof hook === "object" && isRoveHook({ command: (hook as { command?: unknown }).command }, verbs)
  } catch {
    return false
  }
}

export function appendTomlHookBlock(content: string, block: string): string {
  const trimmed = content.replace(/\n+$/, "")
  return `${trimmed.length > 0 ? `${trimmed}\n\n` : ""}${block}\n`
}

export async function editTomlConfig(path: string, transform: (current: string) => string): Promise<void> {
  try {
    let current = ""
    try {
      current = await readFile(path, "utf8")
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) return
    }
    const next = transform(current)
    if (next === current) return
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, next)
  } catch {}
}
