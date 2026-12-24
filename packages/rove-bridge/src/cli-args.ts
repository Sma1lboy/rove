type Preset = "none" | "tailscale" | "cf" | "relay"

export interface CloudflareAccess {
  readonly teamDomain: string
  readonly aud: string
}

export interface BridgeArgs {
  readonly preset: Preset
  readonly hosts: readonly string[]
  readonly port: number
  readonly publicHost: string | null
  readonly previewHost: string | null
  readonly tls: boolean
  readonly cloudflare: CloudflareAccess | null
  readonly relayServer: string | null
  readonly relayPreviewHost: string | null
  readonly frameAncestors: readonly string[]
  readonly rotateToken: boolean
  readonly rotateRelay: boolean
  readonly relayShellDir: string | null
  readonly qr: boolean
  readonly device: string | null
  readonly action:
    | "serve"
    | "list-devices"
    | "revoke-device"
    | "setup"
    | "set-password"
    | "clear-password"
    | "unlock"
    | "relay-shell"
}

export interface BridgeConfig {
  readonly cfTeam?: string
  readonly cfAud?: string
  readonly publicHost?: string
  readonly previewHost?: string
  readonly relayServer?: string
  readonly relayPreviewHost?: string
  readonly frameAncestors?: unknown
}

export interface TailscaleInfo {
  readonly ipv4: string | null
  readonly dnsName: string | null
}

const DEFAULT_BRIDGE_PORT = 7878

export const DEFAULT_RELAY_SERVER = "https://relay.sma1lboy.me"

export const BRIDGE_USAGE = `usage: rove-bridge [--preset tailscale|cf|relay] [--host <addr>]... [--port <n>]
                  [--public-host <name>] [--preview-host <pattern>] [--cf-team <team>] [--cf-aud <aud>]
                  [--relay-server <url>] [--relay-preview-host <pattern>] [--rotate-relay] [--relay-shell <dir>]
                  [--frame-ancestors <origin>]...
                  [--rotate-token] [--no-qr] [--device <name>]
                  [--list-devices] [--revoke-device <name>] [--setup]
                  [--set-password] [--clear-password] [--unlock]

  (no preset)          listen on 127.0.0.1 only (or each --host you name). With
                       --public-host <name> (a tunnel to 127.0.0.1 serving https://<name>)
                       the links name it and a page from that origin is accepted.
  --preset tailscale   listen on this Mac's Tailscale IPv4 only; fails if Tailscale
                       is not up. With --public-host <name> (a \`tailscale serve\`
                       HTTPS name) the phone dials wss://<name>.
  --preset cf          listen on 127.0.0.1 for cloudflared; every connection must
                       carry a valid Cloudflare Access JWT. Needs --public-host
                       (the tunnel hostname), --cf-team and --cf-aud.
  --preset relay       \`rove --web\` only: listen on 127.0.0.1 and dial out to an end-to-end
                       encrypted relay, Rove's hosted one unless --relay-server <url> names
                       your own relay-kit Worker; the browser reaches this machine through it.
                       The bearer token still applies.
  --relay-preview-host <pattern>
                       the https names dev servers open under over the relay, like
                       *.previews.example. Rove's hosted relay has its own already. With a
                       relay of your own it needs the rove-preview Worker on a domain that
                       holds neither Rove nor the relay; without it they do not open there.
  --rotate-relay       mint a new relay pairing code, unpairing every relay browser
  --relay-shell <dir>  write the files the relay Worker serves, then exit
  --frame-ancestors <origin>
                       \`rove --web\` only: let pages on this https origin show Rove in an iframe
                       (repeatable; none by default). Rove runs commands, so list only an origin
                       you trust and where nobody else can publish: on a shared domain,
                       anyone's page there can embed it.
  --preview-host <pattern>
                       with --public-host only: the https names dev servers open under, one per
                       port, like preview-*.example.com next to rove.example.com. The * becomes
                       the port number; point that wildcard at the same tunnel.
  --port <n>           TCP port (default ${DEFAULT_BRIDGE_PORT})
  --rotate-token       mint a new pairing token, revoking every paired phone
  --no-qr              print the pairing URL without a QR code
  --device <name>      give this phone/browser its own token and print its link;
                       revoke it alone later with --revoke-device <name>
  --list-devices       show the devices that have their own token, then exit
  --revoke-device <n>  revoke one device's token (others keep working), then exit
  --install            \`rove --web\` only: run \`rove --web\` (with the flags after it) as a
                       login service (launchd or systemd), restarted when it dies
  --stop, --start      stop that service now (it returns at the next login) or start it again
  --uninstall          stop and remove that service
  --setup              check Tailscale / cloudflared here and print the exact
                       commands to reach this bridge from a phone; changes nothing
  --set-password       prompt (twice, no echo) for a browser login password; the page
                       then offers a password field that mints its own device token.
                       Also lifts a lockout. Never taken from argv or the environment.
  --clear-password     remove the browser login password, then exit
  --unlock             lift a password-login lockout, then exit

  --cf-team, --cf-aud, --public-host, --preview-host, --relay-server and --relay-preview-host
  may also live in <ROVE_HOME>/.rove/bridge/config.json as cfTeam, cfAud, publicHost, previewHost,
  relayServer, relayPreviewHost;
  --frame-ancestors as frameAncestors, an array, which the flag replaces.
  \`auth\` there picks how a browser signs in to \`rove --web\`: "open" (this
  computer's own browser needs nothing; a plain local run's default), "password"
  (the default once --set-password ran) or "token" (the printed link only).`

function teamDomainOf(team: string): string {
  const bare = team
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
  if (!/^[A-Za-z0-9-]+(\.cloudflareaccess\.com)?$/.test(bare)) {
    throw new Error(`--cf-team must be a team name or <team>.cloudflareaccess.com, got ${team}`)
  }
  return `https://${bare.endsWith(".cloudflareaccess.com") ? bare : `${bare}.cloudflareaccess.com`}`
}

export function relayOriginOf(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error(`--relay-server must be a URL like https://relay.example.com, got ${raw}`)
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost"
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error(`--relay-server must be https:// (http:// only for 127.0.0.1 or localhost), got ${raw}`)
  }
  return url.origin
}

export function previewHostOf(raw: string, publicHost: string | null): string {
  const pattern = raw.trim().toLowerCase()
  if (publicHost === null) throw new Error("--preview-host needs --public-host: both names lead to the same tunnel")
  const rove = publicHost.toLowerCase()
  const parent = /^([a-z0-9-]*\*[a-z0-9-]*)\.([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(pattern)?.[2]
  if (parent && (parent === rove || rove.slice(rove.indexOf(".") + 1) === parent)) return pattern
  throw new Error(
    `--preview-host must be a name with one * next to or under ${rove}, like preview-*.${rove.split(".").length > 2 ? rove.slice(rove.indexOf(".") + 1) : rove}, got ${raw}`,
  )
}

const site = (host: string): string => host.split(".").slice(-2).join(".")

export function relayPreviewHostOf(raw: string, relayServer: string): string {
  const pattern = raw.trim().toLowerCase()
  const domain = /^\*\.([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(pattern)?.[1]
  const relay = new URL(relayServer).hostname
  if (domain && site(domain) !== site(relay)) return pattern
  throw new Error(`--relay-preview-host must be *.<a domain apart from ${relay}>, got ${raw}`)
}

const FRAME_ORIGIN = /^(https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*|http:\/\/(localhost|127\.0\.0\.1))(:\d+)?$/

function frameAncestorsOf(raw: unknown, from: string): readonly string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new Error(`${from} must be an array of origins, got ${JSON.stringify(raw)}`)
  for (const origin of raw) {
    if (typeof origin === "string" && FRAME_ORIGIN.test(origin) && URL.parse(origin)?.origin === origin) continue
    throw new Error(
      `${from} takes exact origins like https://app.example.com (lowercase; no wildcard, path, sign-in or default port; http:// only for localhost or 127.0.0.1), got ${JSON.stringify(origin)}`,
    )
  }
  return [...new Set<string>(raw)]
}

interface ScannedArgs {
  readonly hosts: string[]
  readonly preset: Preset
  readonly port: number
  readonly publicHost: string | null
  readonly previewHost: string | null
  readonly cfTeam: string | undefined
  readonly cfAud: string | undefined
  readonly relayServer: string | undefined
  readonly relayPreviewHost: string | undefined
  readonly frameAncestors: readonly string[]
  readonly rotateToken: boolean
  readonly rotateRelay: boolean
  readonly relayShellDir: string | null
  readonly qr: boolean
  readonly device: string | null
  readonly action: BridgeArgs["action"]
}

function scanBridgeFlags(argv: readonly string[], config: BridgeConfig): ScannedArgs {
  const hosts: string[] = []
  let preset: Preset = "none"
  let port = DEFAULT_BRIDGE_PORT
  let publicHost: string | null = null
  let previewHost: string | null = null
  let cfTeam = config.cfTeam
  let cfAud = config.cfAud
  let relayServer = config.relayServer
  let relayPreviewHost = config.relayPreviewHost
  const frameAncestors: string[] = []
  let rotateToken = false
  let rotateRelay = false
  let relayShellDir: string | null = null
  let qr = true
  let device: string | null = null
  let action: BridgeArgs["action"] = "serve"
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = (): string => {
      const v = argv[++i]
      if (v === undefined || v.startsWith("--")) throw new Error(`${arg} needs a value\n${BRIDGE_USAGE}`)
      return v
    }
    if (arg === "--host") hosts.push(value())
    else if (arg === "--preset") {
      const p = value()
      if (p === "tailscale") preset = "tailscale"
      else if (p === "cf" || p === "cloudflare") preset = "cf"
      else if (p === "relay") preset = "relay"
      else throw new Error(`--preset must be tailscale, cf or relay, got ${p}`)
    } else if (arg === "--port") {
      const raw = value()
      port = Number(raw)
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`--port must be 1..65535, got ${raw}`)
    } else if (arg === "--public-host") publicHost = value()
    else if (arg === "--preview-host") previewHost = value()
    else if (arg === "--cf-team") cfTeam = value()
    else if (arg === "--cf-aud") cfAud = value()
    else if (arg === "--relay-server") relayServer = value()
    else if (arg === "--relay-preview-host") relayPreviewHost = value()
    else if (arg === "--frame-ancestors") frameAncestors.push(value())
    else if (arg === "--rotate-relay") rotateRelay = true
    else if (arg === "--relay-shell") {
      relayShellDir = value()
      action = "relay-shell"
    } else if (arg === "--rotate-token") rotateToken = true
    else if (arg === "--no-qr") qr = false
    else if (arg === "--device") device = value()
    else if (arg === "--list-devices") action = "list-devices"
    else if (arg === "--revoke-device") {
      device = value()
      action = "revoke-device"
    } else if (arg === "--setup") action = "setup"
    else if (arg === "--set-password") {
      if (argv[i + 1] !== undefined && !argv[i + 1]?.startsWith("--"))
        throw new Error("--set-password takes no value; it prompts on the terminal")
      action = "set-password"
    } else if (arg === "--clear-password") action = "clear-password"
    else if (arg === "--unlock") action = "unlock"
    else throw new Error(`unknown argument ${arg}\n${BRIDGE_USAGE}`)
  }
  return {
    hosts,
    preset,
    port,
    publicHost,
    previewHost,
    cfTeam,
    cfAud,
    relayServer,
    relayPreviewHost,
    frameAncestors: frameAncestors.length
      ? frameAncestorsOf(frameAncestors, "--frame-ancestors")
      : frameAncestorsOf(config.frameAncestors, "frameAncestors in bridge/config.json"),
    rotateToken,
    rotateRelay,
    relayShellDir,
    qr,
    device,
    action,
  }
}

function resolveBridgePreset(
  scanned: ScannedArgs,
  config: BridgeConfig,
  tailscale?: () => TailscaleInfo,
): Omit<BridgeArgs, "previewHost" | "relayPreviewHost"> {
  const { hosts, preset, cfTeam, cfAud, relayServer } = scanned
  const publicHost = preset === "cf" ? (scanned.publicHost ?? config.publicHost ?? null) : scanned.publicHost
  if (publicHost !== null && !/^[A-Za-z0-9.-]+$/.test(publicHost)) {
    throw new Error(`--public-host must be a bare hostname (no scheme, port or path), got ${publicHost}`)
  }
  if (preset !== "none" && hosts.length > 0)
    throw new Error("--host cannot be combined with --preset; the preset picks the address")
  const base = {
    port: scanned.port,
    frameAncestors: scanned.frameAncestors,
    rotateToken: scanned.rotateToken,
    rotateRelay: scanned.rotateRelay,
    relayShellDir: scanned.relayShellDir,
    qr: scanned.qr,
    device: scanned.device,
    action: scanned.action,
    relayServer: null,
  }

  if (preset === "tailscale") {
    const ts = tailscale?.() ?? { ipv4: null, dnsName: null }
    if (!ts.ipv4)
      throw new Error("--preset tailscale: `tailscale ip -4` returned no address — is Tailscale installed and up?")
    return {
      ...base,
      preset,
      hosts: [ts.ipv4],
      publicHost: publicHost ?? ts.dnsName,
      tls: publicHost !== null,
      cloudflare: null,
    }
  }

  if (preset === "cf") {
    if (!cfTeam || !cfAud)
      throw new Error("--preset cf needs --cf-team and --cf-aud (or cfTeam/cfAud in bridge/config.json)")
    if (!publicHost) throw new Error("--preset cf needs --public-host: the tunnel hostname the phone dials")
    return {
      ...base,
      preset,
      hosts: ["127.0.0.1"],
      publicHost,
      tls: true,
      cloudflare: { teamDomain: teamDomainOf(cfTeam), aud: cfAud.trim() },
    }
  }

  if (preset === "relay") {
    if (publicHost !== null) throw new Error("--public-host cannot be combined with --preset relay")
    return {
      ...base,
      preset,
      hosts: ["127.0.0.1"],
      publicHost: null,
      tls: false,
      cloudflare: null,
      relayServer: relayOriginOf(relayServer ?? DEFAULT_RELAY_SERVER),
    }
  }

  return {
    ...base,
    preset,
    hosts: hosts.length > 0 ? [...new Set(hosts)] : ["127.0.0.1"],
    publicHost,
    tls: publicHost !== null,
    cloudflare: null,
  }
}

export function parseBridgeArgs(
  argv: readonly string[],
  deps: { config?: BridgeConfig; tailscale?: () => TailscaleInfo } = {},
): BridgeArgs {
  const config = deps.config ?? {}
  const scanned = scanBridgeFlags(argv, config)
  const args = resolveBridgePreset(scanned, config, deps.tailscale)
  const named = args.tls ? config.previewHost : undefined
  const pattern = scanned.previewHost ?? named
  const relayed = scanned.relayPreviewHost
  return {
    ...args,
    previewHost: pattern ? previewHostOf(pattern, args.tls ? args.publicHost : null) : null,
    relayPreviewHost: relayed
      ? relayPreviewHostOf(relayed, relayOriginOf(scanned.relayServer ?? DEFAULT_RELAY_SERVER))
      : null,
  }
}
