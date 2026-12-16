import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { writeOwnerOnly } from "../auth/web-password.ts"

export interface WidgetGrant {
  readonly id: string
  readonly device: string
  readonly pairedAt: string
  readonly widget: string
  readonly scope: string
  readonly ask: readonly string[]
  readonly lock: boolean
}

interface PairedDevice {
  readonly name: string
  readonly createdAt: string
}

function isGrant(v: unknown): v is WidgetGrant {
  if (!v || typeof v !== "object") return false
  const g = v as Record<string, unknown>
  return (
    ["id", "device", "pairedAt", "widget", "scope"].every((key) => typeof g[key] === "string") &&
    typeof g.lock === "boolean" &&
    Array.isArray(g.ask) &&
    g.ask.every((name) => typeof name === "string")
  )
}

export class WidgetGrants {
  constructor(
    private readonly path: string,
    private readonly devices: () => readonly PairedDevice[],
  ) {}

  private read(): WidgetGrant[] {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.path, "utf8"))
    } catch {
      return []
    }
    if (!Array.isArray(raw)) return []
    const paired = new Set(this.devices().map((d) => `${d.name} ${d.createdAt}`))
    return raw.filter(isGrant).filter((g) => paired.has(`${g.device} ${g.pairedAt}`))
  }

  of(device: string): WidgetGrant[] {
    return this.read().filter((g) => g.device === device)
  }

  allow(device: string, choice: Pick<WidgetGrant, "widget" | "scope" | "ask" | "lock">): boolean {
    const paired = this.devices().find((d) => d.name === device)
    if (!paired) return false
    const all = this.read()
    const mine = (g: WidgetGrant) => g.device === device && g.widget === choice.widget
    const id = all.find(mine)?.id ?? randomBytes(12).toString("base64url")
    this.write([...all.filter((g) => !mine(g)), { id, device, pairedAt: paired.createdAt, ...choice }])
    return true
  }

  stop(device: string, widget: string): void {
    this.write(this.read().filter((g) => g.device !== device || g.widget !== widget))
  }

  private write(grants: readonly WidgetGrant[]): void {
    writeOwnerOnly(this.path, `${JSON.stringify(grants, null, 2)}\n`)
  }
}
