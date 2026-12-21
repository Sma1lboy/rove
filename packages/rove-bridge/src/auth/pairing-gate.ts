import { createHash } from "node:crypto"
import { createInterface } from "node:readline/promises"
import { type PairingRequest, describeAgent } from "../transport/protocol.ts"
import { addDevice, approveDevice, awaitingApproval, listDevices, revokeDevice } from "./auth.ts"

interface PairingInfo {
  readonly userAgent?: string
  readonly name?: string
}

export interface Where {
  readonly ip?: string
  readonly place?: string
}

type ClaimReply =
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

interface PairingGateOpts {
  devicesPath: string
  pairWithinMs: number
  newDeviceName: () => string
  interactive: boolean
  log: (line: string) => void
  /** The waiting list may read differently now. */
  onChange?: () => void
  now?: () => Date
}

interface GateState {
  readonly opts: PairingGateOpts
  readonly now: () => Date
  readonly entries: Map<string, Entry>
  readonly prompts: Map<string, AbortController>
  queue: Promise<void>
}

const MAX_WAITING = 4
const CLAIM_PREFIX = "code:"

const verifyDigits = (seed: string): string =>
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

function isAwaiting(state: GateState, device: string): boolean {
  const record = listDevices(state.opts.devicesPath).find((d) => d.name === device)
  return record !== undefined && awaitingApproval(record, state.now())
}

function isLive(state: GateState, entry: Entry): boolean {
  return (
    entry.outcome === undefined &&
    Date.parse(entry.requestedAt) + state.opts.pairWithinMs > state.now().getTime() &&
    (entry.device === undefined || isAwaiting(state, entry.device))
  )
}

function pruneEntries(state: GateState): void {
  for (const [id, entry] of state.entries) {
    const stale = Date.parse(entry.requestedAt) + state.opts.pairWithinMs <= state.now().getTime()
    if (stale || (entry.outcome === undefined && !isLive(state, entry))) state.entries.delete(id)
  }
}

function decideEntry(state: GateState, id: string, allow: boolean): boolean {
  const entry = state.entries.get(id)
  if (!entry || !isLive(state, entry)) return false
  if (entry.device !== undefined) {
    if (allow) approveDevice(state.opts.devicesPath, entry.device, state.now())
    else revokeDevice(state.opts.devicesPath, entry.device)
    state.entries.delete(id)
  } else if (allow) {
    const device = state.opts.newDeviceName()
    const token = addDevice(state.opts.devicesPath, device, state.now(), state.opts.pairWithinMs)
    approveDevice(state.opts.devicesPath, device, state.now())
    entry.outcome = { state: "approved", token, device }
  } else {
    entry.outcome = { state: "denied" }
  }
  state.prompts.get(id)?.abort()
  state.opts.onChange?.()
  state.opts.log(allow ? "  ✓ allowed" : "  ✗ not allowed")
  return true
}

async function askEntry(state: GateState, id: string): Promise<void> {
  const entry = state.entries.get(id)
  await entry?.located
  if (!entry || !isLive(state, entry)) return
  for (const line of requestBox(entry)) state.opts.log(line)
  if (!state.opts.interactive) {
    state.opts.log("  Answer in the Rove page on this computer.")
    return
  }
  const abort = new AbortController()
  state.prompts.set(id, abort)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  rl.on("SIGINT", () => process.kill(process.pid, "SIGINT"))
  try {
    const answer = await rl.question("  Allow? [y/N] ", { signal: abort.signal })
    decideEntry(state, id, /^y(es)?$/i.test(answer.trim()))
  } catch {
    // silent-catch-ok: the page answered first and aborted the question
  } finally {
    rl.close()
    state.prompts.delete(id)
  }
}

function openEntry(
  state: GateState,
  id: string,
  seed: string,
  info: PairingInfo,
  device?: string,
  where?: () => Promise<Where>,
): Entry | null {
  pruneEntries(state)
  const known = state.entries.get(id)
  if (known) return known
  if ([...state.entries.values()].filter((e) => isLive(state, e)).length >= MAX_WAITING) return null
  const name = clean(info.name, 60)
  const entry: Entry = {
    id,
    userAgent: clean(info.userAgent, 300),
    ...(name ? { name } : {}),
    requestedAt: state.now().toISOString(),
    verify: verifyDigits(seed),
    ...(device ? { device } : {}),
  }
  entry.located = where?.().then((at) => {
    entry.ip = clean(at.ip, 45)
    entry.place = clean(at.place, 60)
    state.opts.onChange?.()
  })
  state.entries.set(id, entry)
  state.opts.onChange?.()
  setTimeout(() => state.opts.onChange?.(), state.opts.pairWithinMs + 1000).unref?.()
  state.queue = state.queue.then(() => askEntry(state, id)).catch(() => {})
  return entry
}

export function createPairingGate(opts: PairingGateOpts): PairingGate {
  const state: GateState = {
    opts,
    now: opts.now ?? (() => new Date()),
    entries: new Map(),
    prompts: new Map(),
    queue: Promise.resolve(),
  }

  return {
    awaiting: (device) => isAwaiting(state, device),
    hello: (device, info, where) => {
      const sha = listDevices(opts.devicesPath).find((d) => d.name === device)?.sha256 ?? device
      return {
        state: "pending",
        verify: openEntry(state, device, sha, info, device, where)?.verify ?? verifyDigits(sha),
      }
    },
    claim: (id, info, where) => {
      const entry = openEntry(state, `${CLAIM_PREFIX}${id}`, id, info, undefined, where)
      if (!entry) return { state: "denied" }
      if (!entry.outcome) return { state: "pending", verify: entry.verify }
      state.entries.delete(entry.id)
      return entry.outcome
    },
    list: () => {
      pruneEntries(state)
      return [...state.entries.values()]
        .filter((e) => isLive(state, e))
        .map(({ id, userAgent, name, ip, place, requestedAt, verify }) => ({
          id,
          userAgent,
          ...(name ? { name } : {}),
          ...(ip ? { ip } : {}),
          ...(place ? { place } : {}),
          requestedAt,
          verify,
        }))
    },
    decide: (id, allow) => decideEntry(state, id, allow),
  }
}
