import { t } from "../i18n/index.ts"
import { BODY_COLORS, SHAPE_IDS } from "./bot-plush.ts"
import { BOT_WAKE, type BotLook } from "./bots.ts"

export const ROLES = {
  prs: { shape: "circle", color: "#2fbfa0" },
  brief: { shape: "squircle", color: "#f08a24" },
  research: { shape: "cloud", color: "#8b5cf6" },
  review: { shape: "triangle", color: "#3ecf8e" },
} as const satisfies Record<string, BotLook>
export type Role = keyof typeof ROLES
export type Start = Role | "rove" | "own"
export const ROLE_IDS = Object.keys(ROLES) as Role[]

export const SAMPLED = ["brief", "prs", "review", "research", "rove"] as const satisfies readonly Start[]
export type Sampled = (typeof SAMPLED)[number]
export const roleName = (id: Sampled): string => (id === "rove" ? "Rove" : t(`bots.role_${id}`))

export function roleToTry(names: readonly string[]): Role | undefined {
  const made = new Set(names.map((name) => name.trim().toLowerCase()))
  return SAMPLED.find((id): id is Role => id !== "rove" && !made.has(roleName(id).toLowerCase()))
}

export function botStart(start: Start, taken: readonly string[]): { name: string; purpose: string; look?: BotLook } {
  if (start === "rove" || start === "own") return { name: "", purpose: "" }
  const base = t(`bots.role_${start}`)
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`
  return { name, purpose: t(`bots.roleFor_${start}`), look: ROLES[start] }
}

export const botOp = (asks: boolean): string => (asks ? "bots.createAsking" : "bots.create")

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

export interface BotRole {
  readonly id: string
  readonly name: string
  readonly purpose: string
}

export interface RoleWithLook {
  readonly role: BotRole
  readonly look: BotLook
}

function freeLook(worn: readonly (BotLook | undefined)[]): BotLook {
  const free = (all: readonly string[], key: "shape" | "color"): string =>
    all.find((value) => !worn.some((look) => look?.[key] === value)) ?? (all[worn.length % all.length] as string)
  return { shape: free(SHAPE_IDS, "shape"), color: free(BODY_COLORS, "color") }
}

export function roleLooks(count: number, worn: readonly (BotLook | undefined)[]): BotLook[] {
  const looks: BotLook[] = []
  for (let n = 0; n < count; n++) looks.push(freeLook([...worn, ...looks]))
  return looks
}

export function roleStart(
  role: BotRole,
  taken: readonly string[],
  look: BotLook,
): { name: string; purpose: string; look: BotLook } {
  const used = taken.map((name) => name.toLowerCase())
  let name = role.name
  for (let n = 2; used.includes(name.toLowerCase()); n++) name = `${role.name} ${n}`
  return { name, purpose: role.purpose, look }
}
