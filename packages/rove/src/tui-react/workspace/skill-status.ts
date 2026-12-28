import { installedEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { installSkillErrors, missingSkillNames } from "@sma1lboy/rove-core/lib/node/skill-install.ts"

export const skillMissing = createStateCell<readonly string[]>([])

const POLL_MS = 30_000
let started = false

export function refreshSkillStatus(): void {
  if (!started) return
  installedEngineIds()
    .then((installed) => {
      const next = missingSkillNames(installed)
      if (next.join("\n") !== skillMissing.get().join("\n")) skillMissing.set(next)
    })
    .catch(() => {})
}

export function startSkillStatus(): void {
  if (started) return
  started = true
  refreshSkillStatus()
  setInterval(refreshSkillStatus, POLL_MS).unref?.()
}

export function installSkillNow(): string | null {
  const error = installSkillErrors()
  if (error === null) skillMissing.set([])
  else refreshSkillStatus()
  return error
}
