import { randomUUID } from "node:crypto"
import { recordInbound } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"

export function modPrompt(text: string): string {
  const id = process.env.ROVE_MOD_ID
  const root = process.env.ROVE_MOD_ROOT
  if (!id || !root) return text
  try {
    const { manifest } = readModManifest(root)
    if (manifest.id !== id) return text
    const marker = `[Rove mod ${id} ${randomUUID()}]`
    recordInbound(marker, { connector: "mod", modId: id, sender: manifest.name, owner: false, text: "" })
    return `${marker}\n\n${text}`
  } catch (error) {
    console.error(`[rove] could not label prompt from ${id}:`, error)
    return text
  }
}
