const scenes = ["orbit", "comet", "rings", "starlings"] as const
export type SkyScene = (typeof scenes)[number]

const KEY = "rove.web.lastSky"
let unstored: string | null = null

function lastSky(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return unstored
  }
}

export function nextSky(): SkyScene {
  const index = scenes.findIndex((scene) => scene === lastSky())
  const next = scenes[(index + 1) % scenes.length]
  unstored = next
  try {
    sessionStorage.setItem(KEY, next)
  } catch {}
  return next
}
