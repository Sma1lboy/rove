import { createHmac, timingSafeEqual } from "node:crypto"
import { SPACE_LIMITS } from "@sma1lboy/rove-mod-sdk/contract"

export const ticket = (secret: string, person: string): string =>
  `${person}.${createHmac("sha256", secret).update(person).digest("base64url")}`

export function returning(secret: string, raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const person = raw.split(".")[0] ?? ""
  const [given, real] = [Buffer.from(raw), Buffer.from(ticket(secret, person))]
  return given.length === real.length && timingSafeEqual(given, real) ? person : null
}

export const nameOf = (raw: unknown): string =>
  typeof raw === "string"
    ? raw
        .replace(/[\p{C}\p{Z}]+/gu, " ")
        .trim()
        .slice(0, SPACE_LIMITS.personName)
    : ""
