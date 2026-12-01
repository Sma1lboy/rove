import { homedir } from "node:os"
import { updateSharedJsonSync } from "../shared-config-write.ts"
import { copilotConfigPath } from "../vendor-home.ts"

function splitJsoncHeader(raw: string): { header: string; body: string } {
  const lines = raw.split("\n")
  let i = 0
  while (i < lines.length && (lines[i].trim().startsWith("//") || lines[i].trim() === "")) i++
  return { header: lines.slice(0, i).join("\n"), body: lines.slice(i).join("\n") }
}

export function trustCopilotWorktree(worktreePath: string, home: string = homedir()): void {
  let carriedHeader = ""
  updateSharedJsonSync(
    copilotConfigPath((name) => process.env[name], home),
    (raw) => {
      carriedHeader = ""
      if (raw === undefined) return {}
      const { header, body } = splitJsoncHeader(raw)
      carriedHeader = header
      try {
        return JSON.parse(body) as Record<string, unknown>
      } catch {
        return {}
      }
    },
    (doc) => {
      const existing = Array.isArray(doc.trustedFolders) ? (doc.trustedFolders as unknown[]) : []
      if (existing.some((entry) => entry === worktreePath)) return undefined
      const merged = { ...doc, trustedFolders: [...existing, worktreePath] }
      const body = JSON.stringify(merged, null, 2)
      return carriedHeader ? `${carriedHeader}\n${body}\n` : `${body}\n`
    },
  )
}
