import { describe, expect, test } from "bun:test"
import { pairingUrl } from "../src/auth/auth.ts"
import { DEFAULT_RELAY_SERVER, parseBridgeArgs } from "../src/cli-args.ts"

const TS = () => ({ ipv4: "100.64.1.2", dnsName: "mac.tail1234.ts.net" })
const NO_TS = () => ({ ipv4: null, dnsName: null })

describe("presets", () => {
  test("no arguments listens on loopback only", () => {
    expect(parseBridgeArgs([], { tailscale: TS })).toMatchObject({ preset: "none", hosts: ["127.0.0.1"], tls: false })
  })

  test("a plain tunnel keeps loopback and names its https host", () => {
    const a = parseBridgeArgs(["--public-host", "rove.example.com"], { config: { publicHost: "saved.example.com" } })
    expect(a).toMatchObject({ preset: "none", hosts: ["127.0.0.1"], publicHost: "rove.example.com", tls: true })
  })

  test("tailscale binds only the tailnet address and pairs over MagicDNS", () => {
    const a = parseBridgeArgs(["--preset", "tailscale"], { tailscale: TS })
    expect(a).toMatchObject({ hosts: ["100.64.1.2"], publicHost: "mac.tail1234.ts.net", tls: false })
    expect(pairingUrl({ host: a.publicHost ?? "", port: a.port, token: "T", tls: a.tls, preset: a.preset })).toBe(
      "ws://mac.tail1234.ts.net:7878/?token=T&preset=tailscale",
    )
  })

  test("tailscale with a `tailscale serve` name pairs over wss on the default port", () => {
    const a = parseBridgeArgs(["--preset", "tailscale", "--public-host", "mac.tail1234.ts.net"], { tailscale: TS })
    expect(pairingUrl({ host: "mac.tail1234.ts.net", port: a.port, token: "T", tls: a.tls, preset: a.preset })).toBe(
      "wss://mac.tail1234.ts.net/?token=T&preset=tailscale",
    )
  })

  test("tailscale without a tailnet fails instead of widening the bind", () => {
    expect(() => parseBridgeArgs(["--preset", "tailscale"], { tailscale: NO_TS })).toThrow("returned no address")
  })

  test("cf listens on loopback for cloudflared and pairs over the public wss hostname", () => {
    const a = parseBridgeArgs([
      "--preset",
      "cf",
      "--cf-team",
      "acme",
      "--cf-aud",
      "aud1",
      "--public-host",
      "rove.example.com",
    ])
    expect(a).toMatchObject({
      preset: "cf",
      hosts: ["127.0.0.1"],
      tls: true,
      cloudflare: { teamDomain: "https://acme.cloudflareaccess.com", aud: "aud1" },
    })
    expect(pairingUrl({ host: "rove.example.com", port: a.port, token: "T", tls: a.tls, preset: a.preset })).toBe(
      "wss://rove.example.com/?token=T&preset=cf",
    )
  })

  test("cf reads team, AUD and hostname from config, and `cloudflare` is an alias", () => {
    const a = parseBridgeArgs(["--preset", "cloudflare"], {
      config: { cfTeam: "acme.cloudflareaccess.com", cfAud: "aud1", publicHost: "rove.example.com" },
    })
    expect(a.cloudflare?.teamDomain).toBe("https://acme.cloudflareaccess.com")
    expect(a.publicHost).toBe("rove.example.com")
  })

  test("cf refuses to start without Access settings or a hostname", () => {
    expect(() => parseBridgeArgs(["--preset", "cf", "--public-host", "r.example.com"])).toThrow(
      "--cf-team and --cf-aud",
    )
    expect(() => parseBridgeArgs(["--preset", "cf", "--cf-team", "acme", "--cf-aud", "a"])).toThrow("--public-host")
  })

  test("a saved tunnel hostname does not leak into the tailscale preset", () => {
    const a = parseBridgeArgs(["--preset", "tailscale"], { tailscale: TS, config: { publicHost: "rove.example.com" } })
    expect(a.publicHost).toBe("mac.tail1234.ts.net")
    expect(a.tls).toBe(false)
  })

  test("a preset owns the listen address; --host alongside it and unknown presets are refused", () => {
    expect(() => parseBridgeArgs(["--preset", "tailscale", "--host", "0.0.0.0"], { tailscale: TS })).toThrow(
      "cannot be combined",
    )
    expect(() => parseBridgeArgs(["--preset", "lan"])).toThrow("tailscale, cf or relay")
    expect(() =>
      parseBridgeArgs(["--preset", "cf", "--cf-team", "acme.evil.com", "--cf-aud", "x", "--public-host", "h"]),
    ).toThrow("--cf-team")
  })

  test("relay stays on loopback, defaults to Rove's hosted relay, and refuses plain http off loopback", () => {
    const a = parseBridgeArgs(["--preset", "relay"], { config: { relayServer: "https://relay.example.com/x" } })
    expect(a.hosts).toEqual(["127.0.0.1"])
    expect(a.relayServer).toBe("https://relay.example.com")
    expect(parseBridgeArgs(["--preset", "relay"]).relayServer).toBe(DEFAULT_RELAY_SERVER)
    expect(() => parseBridgeArgs(["--preset", "relay", "--relay-server", "http://relay.example.com"])).toThrow(
      "https://",
    )
    expect(parseBridgeArgs(["--preset", "relay", "--relay-server", "http://127.0.0.1:8899"]).relayServer).toBe(
      "http://127.0.0.1:8899",
    )
  })
})

describe("frame ancestors", () => {
  const APP = "https://app.example.com"
  const flags = (...origins: string[]) => origins.flatMap((origin) => ["--frame-ancestors", origin])

  test("nobody may embed Rove by default; the config lists origins and the flag replaces them, under any preset", () => {
    expect(parseBridgeArgs([]).frameAncestors).toEqual([])
    const config = { frameAncestors: [APP] }
    expect(parseBridgeArgs([], { config }).frameAncestors).toEqual([APP])
    expect(parseBridgeArgs(["--preset", "tailscale"], { config, tailscale: TS }).frameAncestors).toEqual([APP])
    const local = ["http://localhost:4100", "http://127.0.0.1:4100", "https://a.example.com:8443"]
    expect(parseBridgeArgs(flags(...local, ...local), { config }).frameAncestors).toEqual(local)
  })

  test.each([
    "*",
    "https://*",
    "https://*.example.com",
    "https:",
    "https://",
    "app.example.com",
    "http://app.example.com",
    "http://localhost.example.com:4100",
    "https://app.example.com/",
    "https://app.example.com/path",
    "https://app.example.com?q",
    "https://app.example.com#f",
    "https://user:pw@app.example.com",
    "https://app.example.com:443",
    "https://app.example.com:99999",
    "https://App.example.com",
    "https://app.example.com https://b.example.com",
    " https://app.example.com",
    "https://app.example.com\n",
    "https://app.example.com;script-src",
    "https://app.example.com,https://b.example.com",
    "https://app'.example.com",
    'https://app".example.com',
    "'self'",
    "null",
    "",
  ])("refuses %j from the flag and the config, naming it", (bad) => {
    const named = `got ${JSON.stringify(bad)}`
    expect(() => parseBridgeArgs(flags(APP, bad))).toThrow(named)
    expect(() => parseBridgeArgs([], { config: { frameAncestors: [APP, bad] } })).toThrow(named)
  })

  test("refuses a config value that is not a list of strings", () => {
    for (const frameAncestors of [APP, null, {}, [null], [[APP]]])
      expect(() => parseBridgeArgs([], { config: { frameAncestors } })).toThrow("frameAncestors in bridge/config.json")
  })
})
