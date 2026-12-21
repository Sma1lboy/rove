import { createInterface } from "node:readline"
import {
  type MachineEntry,
  addMachine,
  getMachine,
  isValidMachineAlias,
  removeMachine,
  sanitizeAlias,
} from "@sma1lboy/rove-core/machines/registry.ts"
import { RelayLink } from "@sma1lboy/rove-core/machines/relay/link.ts"
import { joinPairing, offerPairing } from "@sma1lboy/rove-core/machines/relay/pair.ts"
import {
  readHostPairings,
  readHostSeen,
  readLink,
  removeHostPairing,
  removeLink,
  saveLink,
} from "@sma1lboy/rove-core/machines/relay/store.ts"
import {
  DEFAULT_RELAY_SERVER,
  newPairingCode,
  normalizePairingCode,
  relayServer,
} from "@sma1lboy/rove-core/machines/relay/wire.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"

const CLI = `${ROVE_PRODUCT_NAME} machine`
const PAIR_TTL_MS = 10 * 60_000

type Fail = (message: string) => never

function out(line: string): void {
  process.stdout.write(`${line}\n`)
}

function err(line: string): void {
  process.stderr.write(`${line}\n`)
}

function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer)
      rl.close()
    })
    rl.on("close", () => resolve(""))
  })
}

function serverNote(server: string): string {
  return server === DEFAULT_RELAY_SERVER ? "" : ` --server ${server}`
}

export async function pairHere(server: string, fail: Fail): Promise<void> {
  const code = newPairingCode()
  err(`${CLI}: on the other computer, run:`)
  err("")
  err(`    ${ROVE_PRODUCT_NAME} machine add --code ${code}${serverNote(server)}`)
  err("")
  err(`The code works once and expires in ${PAIR_TTL_MS / 60_000} minutes. Waiting…`)
  const result = await offerPairing({
    server,
    code,
    ttlMs: PAIR_TTL_MS,
    rove: CURRENT_VERSION,
    onState: (state, detail) => {
      if (state === "down") err(`${CLI}: lost the relay (${detail}); retrying…`)
    },
    approve: async (peer, check) => {
      err("")
      err(`"${peer.name}" (Rove ${peer.rove}) asks to control this computer's Rove.`)
      err("If you approve, from there it can:")
      err("  - list, start, message, stop and delete sessions here, and read their files and diffs")
      err(`  - open terminals here, run commands and read or write files as ${process.env.USER ?? "this user"}`)
      err(`Narrow that with \`${CLI} inbound deny <class>\`; cut it off with \`${CLI} revoke\`.`)
      const typed = await ask(`Type the check code ${peer.name} shows to approve (Enter refuses): `)
      const ok = typed.replace(/\D/g, "") === check.replace(/\D/g, "")
      if (!ok) err(typed.trim() ? `${CLI}: that is not the check code shown there; refused.` : `${CLI}: refused.`)
      return ok
    },
  })
  if (!result.ok) {
    const why = {
      expired: "the code expired; nothing was paired",
      denied: "refused; nothing was paired",
      handshake: "the other side did not finish the pairing (or the code was not entered there); nothing was paired",
    }[result.reason]
    fail(why)
  }
  const { connectOrStartDaemon } = await import("@sma1lboy/rove-daemon/client/daemon-process.ts")
  const daemon = await connectOrStartDaemon().catch(() => null)
  daemon?.close()
  out(
    `${CLI}: paired with "${result.peer.name}" (pairing ${result.id}). It reaches this computer through the relay while ${ROVE_PRODUCT_NAME}'s daemon runs here.`,
  )
  const { autostartEntry } = await import("../daemon/daemon-autostart.ts")
  if (!autostartEntry())
    out(`${CLI}: to stay reachable after this computer restarts: ${ROVE_PRODUCT_NAME} daemon autostart on`)
  if (!daemon) out(`${CLI}: the daemon did not start; run \`${ROVE_PRODUCT_NAME} daemon start\` here`)
}

export function listPairs(): void {
  const pairs = readHostPairings()
  const seen = readHostSeen()
  const ids = Object.keys(pairs)
  if (ids.length === 0) {
    out(`No computers are paired with this one. Pair one with \`${CLI} pair\`.`)
    return
  }
  for (const id of ids) {
    const pair = pairs[id]
    if (!pair) continue
    out(
      `${id}  ${pair.peerName}  paired ${pair.createdAt.slice(0, 16)}  last connected ${seen[id]?.slice(0, 16) ?? "never"}`,
    )
  }
}

export function revokePair(target: string | undefined, fail: Fail): void {
  if (!target) fail("revoke needs a pairing id or name (see `machine pairs`)")
  const pairs = readHostPairings()
  const hits = Object.entries(pairs).filter(([id, pair]) => id === target || pair.peerName === target)
  if (hits.length === 0) fail(`no pairing "${target}" (see \`${CLI} pairs\`)`)
  if (hits.length > 1) fail(`"${target}" names ${hits.length} pairings; revoke one by id`)
  const [id, pair] = hits[0] as [string, (typeof pairs)[string]]
  try {
    removeHostPairing(id)
  } catch (err) {
    fail(
      `could not revoke "${pair.peerName}" (${id}): ${err instanceof Error ? err.message : String(err)}. The pairing still works; fix the file permissions under ~/.rove/machine-relay and run this again.`,
    )
  }
  out(`${CLI}: revoked "${pair.peerName}" (${id}). Its open connection stops at once; it cannot reconnect.`)
}

export async function addByCode(
  opts: { readonly code: string; readonly alias?: string; readonly server?: string },
  fail: Fail,
): Promise<void> {
  const code = normalizePairingCode(opts.code)
  if (!code) fail(`"${opts.code}" is not a pairing code (it looks like ABCD-1234)`)
  if (opts.alias && getMachine(opts.alias)) fail(`a machine named "${opts.alias}" is already registered`)
  let server = ""
  try {
    server = relayServer(opts.server)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  err(`${CLI}: looking for the computer waiting with ${code}…`)
  const result = await joinPairing({
    server,
    code,
    rove: CURRENT_VERSION,
    onCheck: (check) => err(`${CLI}: check code ${check}. Type it on the other computer to approve. Waiting…`),
  })
  if (!result.ok) {
    fail(
      {
        "no-host": `no computer is waiting with ${code} on ${server} (expired, already used, mistyped, or it pairs through another --server)`,
        denied: "the other computer refused; nothing was saved",
        handshake: "the pairing did not complete; nothing was saved. Run `machine pair` there again for a new code",
        timeout: "nobody approved it in time; nothing was saved",
      }[result.reason],
    )
  }
  const alias = opts.alias ?? freeAlias(sanitizeAlias(result.hostName))
  if (!isValidMachineAlias(alias)) fail(`could not derive an alias from "${result.hostName}"; pass --alias`)
  saveLink(result.id, { secret: result.secret, server, hostName: result.hostName })
  addMachine(alias, { host: "", auth: { kind: "key" }, relay: { id: result.id, server, hostName: result.hostName } })
  const entry = { alias, ...getMachine(alias) } as MachineEntry
  const version = await relayHello(entry)
  out(`${CLI}: ${alias} → ${result.hostName} through the relay (Rove ${result.hostRove}).`)
  if (!version) {
    err(
      `${CLI}: paired, but ${alias}'s daemon does not answer through the relay yet; it shows as offline until it does`,
    )
  }
}

function freeAlias(base: string): string {
  if (!getMachine(base)) return base
  for (let n = 2; ; n++) if (!getMachine(`${base}-${n}`)) return `${base}-${n}`
}

async function relayHello(entry: MachineEntry): Promise<string | null> {
  const { ensureForwards } = await import("@sma1lboy/rove-core/machines/tunnel.ts")
  if (!(await ensureForwards({ alias: entry.alias, config: entry, remoteDaemonSocket: "", remotePtySocket: "" })))
    return null
  const client = new RoveDaemonClient(localDaemonSocketPath(entry.alias, undefined, entry))
  try {
    const hello = await client.request<{ roveVersion?: string; version?: string }>("hello", { tasks: false })
    return hello.roveVersion ?? hello.version ?? "?"
  } catch {
    return null
  } finally {
    client.close()
  }
}

export async function doctorRelay(entry: MachineEntry): Promise<boolean> {
  const version = await relayHello(entry)
  out(
    version
      ? `${entry.alias}  ✓  through the relay to ${entry.relay?.hostName} (rove ${version})`
      : `${entry.alias}  ✗  ${entry.relay?.hostName} does not answer through the relay: its daemon is stopped, it is offline, or it revoked this pairing`,
  )
  if (!readLink(entry.relay?.id ?? "")) out("  this computer lost the pairing's key: remove the machine and pair again")
  return version !== null
}

export async function removeRelay(alias: string, entry: MachineEntry, fail: Fail): Promise<void> {
  const id = entry.relay?.id ?? ""
  const creds = readLink(id)
  let forgot = false
  if (creds) {
    const link = new RelayLink(creds.server, creds.secret)
    forgot = await link.forget().catch(() => false)
    link.close()
  }
  try {
    removeLink(id)
  } catch (err) {
    fail(
      `could not delete this computer's key for ${alias} (${err instanceof Error ? err.message : String(err)}); ${alias} was not removed.${forgot ? ` ${entry.relay?.hostName} already forgot the pairing, so the key no longer opens anything there.` : ""}`,
    )
  }
  removeMachine(alias)
  out(
    forgot
      ? `${CLI}: removed ${alias}; ${entry.relay?.hostName} confirmed it forgot this pairing. Its sessions are untouched.`
      : `${CLI}: removed ${alias} here only: ${entry.relay?.hostName} did not answer; if it still lists this pairing, run \`${CLI} revoke ${id}\` there.`,
  )
}
