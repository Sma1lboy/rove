import { BOT_WAKE, type BotLook, HAIR_COLORS } from "./bots.ts"
import { t } from "./i18n/index.ts"

export const ROLES = {
  prs: { hair: "short", color: HAIR_COLORS[0] },
  brief: { hair: "bob", color: HAIR_COLORS[1] },
  research: { hair: "curly", color: HAIR_COLORS[2] },
  review: { hair: "spiky", color: HAIR_COLORS[5] },
} as const satisfies Record<string, BotLook>
export type Role = keyof typeof ROLES
export type Start = Role | "rove" | "own"
export const ROLE_IDS = Object.keys(ROLES) as Role[]

export function botStart(start: Start, taken: readonly string[]): { name: string; purpose: string; look?: BotLook } {
  if (start === "rove" || start === "own") return { name: "", purpose: "" }
  const base = t(`bots.role_${start}`)
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`
  return { name, purpose: t(`bots.roleFor_${start}`), look: ROLES[start] }
}

export function botRequest(
  draft: { name: string; purpose: string; look: BotLook } | "rove",
  checkins = true,
): Record<string, unknown> {
  const quiet = checkins ? {} : { checkins: false }
  if (draft === "rove") return { template: "rove", hello: `${BOT_WAKE}${t("bots.wakeRove")}`, ...quiet }
  const prompt = draft.purpose.trim()
  return {
    name: draft.name.trim(),
    look: draft.look,
    ...(prompt ? { prompt } : {}),
    hello: `${BOT_WAKE}${t(prompt ? "bots.wakeBriefed" : "bots.wake")}`,
    ...quiet,
  }
}
