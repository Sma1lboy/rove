import { realpathSync } from "node:fs"

export function realPathOrSelf(p: string): string {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}
