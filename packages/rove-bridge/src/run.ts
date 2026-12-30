import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { ensureModEnginesLoaded } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { resolveProductHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { listDevices, revokeDevice, startupCredentials } from "./auth/auth.ts"
import { runPasswordAction } from "./auth/password-cmd.ts"
import { printBanner } from "./banner.ts"
import { type BridgeArgs, type BridgeConfig, type TailscaleInfo, parseBridgeArgs, relayOriginOf } from "./cli-args.ts"
import { warmComputerName } from "./computer-name.ts"
import { webAddress } from "./feeds/spaces/space-presence.ts"
import { daemonNote } from "./feeds/status/daemon-note.ts"
import { startInboxAgent } from "./inbox-agent.ts"
import { updating } from "./ops/machines/update.ts"
import { buildBridgeDeps, connectBridgeRuntime } from "./run-wiring.ts"
import { printSetup } from "./setup.ts"
import { beforeRelaunch, followDaemon } from "./transport/follow.ts"
import { type RelayRef, claimRelay, freeRelay, relayPlace, startRelay } from "./transport/relay.ts"
import { type BridgeDeps, startBridgeServer } from "./transport/server.ts"
import { exitWithStdinHolder } from "./transport/stdin-lease.ts"
import { type WebRoot, prewarmWebFiles } from "./transport/web-static.ts"

const TAILSCALE_BINARIES = ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]

function tailscaleInfo(): TailscaleInfo {
  for (const bin of TAILSCALE_BINARIES) {
    const ip = spawnSync(bin, ["ip", "-4"], { encoding: "utf8", timeout: 5000 })
    const ipv4 = ip.status === 0 ? (ip.stdout.split("\n")[0]?.trim() ?? "") : ""
    if (!ipv4) continue
    const status = spawnSync(bin, ["status", "--json"], { encoding: "utf8", timeout: 5000 })
    let dnsName: string | null = null
    try {
      const self: unknown = JSON.parse(status.stdout).Self
      if (self && typeof self === "object" && "DNSName" in self && typeof self.DNSName === "string") {
        dnsName = self.DNSName.replace(/\.$/, "") || null
      }
    } catch {}
    return { ipv4, dnsName }
  }
  return { ipv4: null, dnsName: null }
}

function readConfig(path: string): BridgeConfig {
  if (!existsSync(path)) return {}
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
  if (!raw || typeof raw !== "object") throw new Error(`${path} must hold a JSON object`)
  const fields = new Map<string, unknown>(Object.entries(raw))
  const pick = (k: string): string | undefined => {
    const v = fields.get(k)
    return typeof v === "string" && v.trim() ? v.trim() : undefined
  }
  return {
    cfTeam: pick("cfTeam"),
    cfAud: pick("cfAud"),
    publicHost: pick("publicHost"),
    previewHost: pick("previewHost"),
    relayServer: pick("relayServer"),
    relayPreviewHost: pick("relayPreviewHost"),
    frameAncestors: fields.get("frameAncestors"),
  }
}

export interface RunBridgeOptions {
  readonly name: string
  readonly web?: WebRoot
  readonly modBinPath?: string
  readonly followDaemon?: () => Promise<void>
  readonly joinDaemon?: (say: (sentence: string) => void) => Promise<void>
}

async function handleBridgeAction(
  args: BridgeArgs,
  opts: RunBridgeOptions,
  bridgeDir: string,
  devicesPath: string,
): Promise<boolean> {
  if (args.action === "list-devices") {
    const devices = listDevices(devicesPath)
    console.log(devices.length ? devices.map((d) => `${d.name}  since ${d.createdAt}`).join("\n") : "no device tokens")
    return true
  }
  if (args.action === "revoke-device") {
    const name = args.device ?? ""
    console.log(revokeDevice(devicesPath, name) ? `revoked ${name}` : `no device named ${name}`)
    return true
  }
  if (args.action === "setup") {
    printSetup(args.port)
    return true
  }
  if ((args.action === "relay-shell" || args.preset === "relay") && !opts.web) {
    console.error(`${opts.name}: the relay is for the browser client; run it as \`rove --web\``)
    process.exit(2)
  }
  if (args.action === "relay-shell" && opts.web) {
    const shell = join(opts.web.root, "relay", "index.html")
    if (!existsSync(shell)) {
      console.error(`${opts.name}: ${shell} is missing; build the web client first`)
      process.exit(1)
    }
    const dir = args.relayShellDir ?? "."
    mkdirSync(dir, { recursive: true })
    for (const file of readdirSync(dirname(shell))) {
      copyFileSync(join(dirname(shell), file), join(dir, file))
      console.log(`wrote ${join(dir, file)}`)
    }
    return true
  }
  if (args.action === "set-password" || args.action === "clear-password" || args.action === "unlock") {
    try {
      process.exitCode = await runPasswordAction(args.action, bridgeDir)
    } catch (err) {
      console.error(`${opts.name}: ${err instanceof Error ? err.message : String(err)}`)
      process.exitCode = 1
    }
    return true
  }
  return false
}

function bindBridgeServers(deps: BridgeDeps, args: BridgeArgs, opts: RunBridgeOptions) {
  return args.hosts.map((hostname) => {
    try {
      return startBridgeServer(deps, { hostname, port: args.port })
    } catch (err) {
      if (!(err && typeof err === "object" && "code" in err && err.code === "EADDRINUSE")) throw err
      console.error(
        `${opts.name}: ${hostname}:${args.port} is already in use (another rove-bridge?). Stop it or pass --port <n>.`,
      )
      process.exit(2)
    }
  })
}

export async function runBridge(argv: readonly string[], opts: RunBridgeOptions): Promise<void> {
  const home = resolveProductHomeDir()
  const bridgeDir = join(home, ".rove", "bridge")
  let args: BridgeArgs
  let config: BridgeConfig = {}
  try {
    config = readConfig(join(bridgeDir, "config.json"))
    args = parseBridgeArgs(argv, { config, tailscale: tailscaleInfo })
  } catch (err) {
    console.error(`${opts.name}: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(2)
  }

  if (args.action === "serve") await opts.followDaemon?.()
  exitWithStdinHolder(args.port)
  Reflect.deleteProperty(process.env, "ROVE_TASK_ID")
  Reflect.deleteProperty(process.env, "ROVE_TAB_ID")
  ensureModEnginesLoaded()

  const devicesPath = join(bridgeDir, "devices.json")
  if (await handleBridgeAction(args, opts, bridgeDir, devicesPath)) return
  await opts.joinDaemon?.(daemonNote.set)

  const { sharedToken, token, revoked } = startupCredentials({
    tokenPath: join(bridgeDir, "token"),
    devicesPath,
    rotate: args.rotateToken,
    device: args.device,
  })
  if (revoked > 0) console.log(`${opts.name}: --rotate-token signed out ${revoked} device token(s)`)

  void warmComputerName()
  if (opts.web) void prewarmWebFiles(opts.web).catch(() => {})
  const runtime = await connectBridgeRuntime(bridgeDir)
  const relayRef: RelayRef = { current: null }
  const { deps, signIn } = buildBridgeDeps({
    args,
    web: opts.web,
    modBinPath: opts.modBinPath ?? ROVE_PRODUCT_NAME,
    bridgeDir,
    devicesPath,
    sharedToken,
    runtime,
    relayRef,
  })
  const servers = bindBridgeServers(deps, args, opts)
  void runtime.feed.refresh().catch(() => {})
  beforeRelaunch(() => {
    for (const server of servers) void server.stop(true)
    relayRef.current?.stop()
    if (claimRelay(bridgeDir)) freeRelay(bridgeDir)
  })
  if (opts.followDaemon) followDaemon(runtime.daemonVersion, updating)
  const relayServer = args.relayServer ?? (opts.web && config.relayServer ? relayOriginOf(config.relayServer) : null)
  if (relayServer && !claimRelay(bridgeDir))
    console.error(`${opts.name}: another bridge in ${home} holds the relay; this one is not the relay agent`)
  else if (relayServer) relayRef.current = startRelay(deps, relayServer, bridgeDir, args.rotateRelay)
  if (opts.web) {
    const web = webAddress(args, servers[0]?.port ?? args.port)
    void runtime.spaces.answerAt(web, () => relayPlace(relayRef.current))
  }
  if (claimRelay(bridgeDir)) startInboxAgent(runtime.api, (line) => console.error(line))

  printBanner({
    name: opts.name,
    web: opts.web !== undefined,
    home,
    bridgeDir,
    args,
    token,
    servers,
    signIn: signIn?.mode() ?? null,
    relay: relayRef.current,
  })
}
