import { createHash } from "node:crypto"
import { createInterface } from "node:readline/promises"
import { addDevice, approveDevice, awaitingApproval, listDevices, revokeDevice } from "./auth.ts"
import { type PairingRequest, describeAgent } from "./protocol.ts"

export interface PairingInfo {
  readonly userAgent?: string
  readonly name?: string
}

export interface Where {
  readonly ip?: string
  readonly place?: string
}

export type ClaimReply =
  | { readonly state: "pending"; readonly verify: string }
  | { readonly state: "approved"; readonly token: string; readonly device: string }
  | { readonly state: "denied" }

export interface PairingGate {
  awaiting(device: string): boolean
  hello(device: string, info: PairingInfo, where?: () => Promise<Where>): { state: "pending"; verify: string }
  claim(id: string, info: PairingInfo, where?: () => Promise<Where>): ClaimReply
  list(): readonly PairingRequest[]
  decide(id: string, allow: boolean): boolean
}

interface Entry extends PairingRequest {
  readonly device?: string
  ip?: string
  place?: string
  located?: Promise<void>
  outcome?: ClaimReply
}

const MAX_WAITING = 4
const CLAIM_PREFIX = "code:"

export const verifyDigits = (seed: string): string =>
  String(Number.parseInt(createHash("sha256").update(seed).digest("hex").slice(0, 8), 16) % 1_000_000).padStart(6, "0")

const clean = (text: string | undefined, max: number): string =>
  [...(text ?? "")]
    .filter((c) => c >= " " && (c < "\x7f" || c > "\x9f"))
    .join("")
    .slice(0, max)

export function requestBox(request: PairingRequest): string[] {
  const agent = describeAgent(request.userAgent)
  const rows: [string, string][] = [
    ["Device", request.name ? `${request.name} (${agent.device})` : agent.device],
    ["App", agent.app],
    ["System", agent.system],
    ["Network", [request.ip, request.place].filter(Boolean).join(" · ") || "through the relay, address unknown"],
    ["Requested", new Date(request.requestedAt).toLocaleTimeString()],
    ["Code", `${request.verify.slice(0, 3)} ${request.verify.slice(3)}`],
  ]
  const keys = Math.max(...rows.map(([k]) => k.length))
  const body = rows.map(([k, v]) => `  ${k.padEnd(keys)}   ${v}  `)
  const title = " Allow this device to connect? "
  const inner = Math.max(...body.map((line) => line.length), title.length + 2)
  return [
    "",
    `╭─${title}${"─".repeat(inner - title.length - 1)}╮`,
    ...body.map((line) => `│${line.padEnd(inner)}│`),
    `╰${"─".repeat(inner)}╯`,
  ]
}

export function createPairingGate(opts: {
  devicesPath: string
  pairWithinMs: number
  newDeviceName: () => string
  interactive: boolean
  log: (line: string) => void
  now?: () => Date
}): PairingGate {
  const now = opts.now ?? (() => new Date())
  const entries = new Map<string, Entry>()
  const prompts = new Map<string, AbortController>()
  let queue: Promise<void> = Promise.resolve()

  const awaiting = (device: string): boolean => {
    const record = listDevices(opts.devicesPath).find((d) => d.name === device)
    return record !== undefined && awaitingApproval(record, now())
  }
  const live = (entry: Entry): boolean =>
    entry.outcome === undefined &&
    Date.parse(entry.requestedAt) + opts.pairWithinMs > now().getTime() &&
    (entry.device === undefined || awaiting(entry.device))
  const prune = (): void => {
    for (const [id, entry] of entries) {
      const stale = Date.parse(entry.requestedAt) + opts.pairWithinMs <= now().getTime()
      if (stale || (entry.outcome === undefined && !live(entry))) entries.delete(id)
    }
  }

  const decide = (id: string, allow: boolean): boolean => {
    const entry = entries.get(id)
    if (!entry || !live(entry)) return false
    if (entry.device !== undefined) {
      if (allow) approveDevice(opts.devicesPath, entry.device, now())
      else revokeDevice(opts.devicesPath, entry.device)
      entries.delete(id)
    } else if (allow) {
      const device = opts.newDeviceName()
      const token = addDevice(opts.devicesPath, device, now(), opts.pairWithinMs)
      approveDevice(opts.devicesPath, device, now())
      entry.outcome = { state: "approved", token, device }
    } else {
      entry.outcome = { state: "denied" }
    }
    prompts.get(id)?.abort()
    opts.log(allow ? "  ✓ allowed" : "  ✗ not allowed")
    return true
  }

  const ask = async (id: string): Promise<void> => {
    const entry = entries.get(id)
    await entry?.located
    if (!entry || !live(entry)) return
    for (const line of requestBox(entry)) opts.log(line)
    if (!opts.interactive) {
      opts.log("  Answer in the Rove page on this computer.")
      return
    }
    const abort = new AbortController()
    prompts.set(id, abort)
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    rl.on("SIGINT", () => process.kill(process.pid, "SIGINT"))
    try {
      const answer = await rl.question("  Allow? [y/N] ", { signal: abort.signal })
      decide(id, /^y(es)?$/i.test(answer.trim()))
    } catch {
      // silent-catch-ok: the page answered first and aborted the question
    } finally {
      rl.close()
      prompts.delete(id)
    }
  }

  const open = (
    id: string,
    seed: string,
    info: PairingInfo,
    device?: string,
    where?: () => Promise<Where>,
  ): Entry | null => {
    prune()
    const known = entries.get(id)
    if (known) return known
    if ([...entries.values()].filter(live).length >= MAX_WAITING) return null
    const name = clean(info.name, 60)
    const entry: Entry = {
      id,
      userAgent: clean(info.userAgent, 300),
      ...(name ? { name } : {}),
      requestedAt: now().toISOString(),
      verify: verifyDigits(seed),
      ...(device ? { device } : {}),
    }
    entry.located = where?.().then((at) => {
      entry.ip = clean(at.ip, 45)
      entry.place = clean(at.place, 60)
    })
    entries.set(id, entry)
    queue = queue.then(() => ask(id)).catch(() => {})
    return entry
  }

  return {
    awaiting,
    hello: (device, info, where) => {
      const sha = listDevices(opts.devicesPath).find((d) => d.name === device)?.sha256 ?? device
      return { state: "pending", verify: open(device, sha, info, device, where)?.verify ?? verifyDigits(sha) }
    },
    claim: (id, info, where) => {
      const entry = open(`${CLAIM_PREFIX}${id}`, id, info, undefined, where)
      if (!entry) return { state: "denied" }
      if (!entry.outcome) return { state: "pending", verify: entry.verify }
      entries.delete(entry.id)
      return entry.outcome
    },
    list: () => {
      prune()
      return [...entries.values()].filter(live).map(({ id, userAgent, name, ip, place, requestedAt, verify }) => ({
        id,
        userAgent,
        ...(name ? { name } : {}),
        ...(ip ? { ip } : {}),
        ...(place ? { place } : {}),
        requestedAt,
        verify,
      }))
    },
    decide,
  }
}
