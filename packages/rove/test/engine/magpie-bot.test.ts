import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { resolveCommandProtocol, sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  MAGPIE_APP_KEY,
  MAGPIE_ENGINE,
  type MagpieBotDeps,
  claudeArgvForBot,
  magpieChildEnv,
  magpieEnv,
  magpieGet,
  magpieStatus,
  runMagpieWith,
} from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { HeadlessHost, HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { describe, expect, it } from "vitest"

const CATALOG = {
  data: [
    { id: "openai/gpt-6", display_name: "GPT-6" },
    { id: "fast-group", display_name: "fast-group" },
    { id: "ark/seedream", display_name: "Seedream", kind: "image" },
  ],
}

function deps(over: Partial<MagpieBotDeps> & { hello?: unknown } = {}): MagpieBotDeps {
  return {
    installed: () => true,
    gateway: () => ({ port: 4100, running: true }),
    get: async (url) => {
      if (url !== "http://127.0.0.1:4100/api/hello" && url !== "http://127.0.0.1:4100/v1/models")
        throw new Error(`unexpected ${url}`)
      return url.endsWith("/api/hello") ? (over.hello ?? { name: "magpie" }) : CATALOG
    },
    ...over,
  }
}

function host() {
  const ends: (string | undefined)[] = []
  const h = {
    turnStart: () => {},
    turnEnd: (e?: string) => void ends.push(e),
    update: () => {},
    note: () => {},
    session: () => {},
  } as unknown as HeadlessHost
  return { h, ends }
}

function fakeClaude() {
  const sent: string[] = []
  const routes: Record<string, string>[] = []
  const argvs: (readonly string[])[] = []
  const run = async (argv: readonly string[], h: HeadlessHost, route: { env: Record<string, string> }) => {
    routes.push({ ...route.env })
    argvs.push(argv)
    const pin = argv.includes("--resume") ? "--resume" : "--session-id"
    h.session(argv.includes(pin) ? (argv[argv.indexOf(pin) + 1] as string) : `new-${argvs.length}`)
    return {
      mode: null,
      model: null,
      done: new Promise<void>(() => {}),
      send: (t: string) => void sent.push(t),
      interrupt: async () => void interrupts.push(sent.length),
      setMode: async () => {},
      setModel: async () => {},
      close: () => {},
    } satisfies HeadlessSession
  }
  const interrupts: number[] = []
  return { run, sent, routes, argvs, interrupts }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe("Magpie bot engine", () => {
  it("is offered only when the mod is on and the loopback gateway says it is Magpie, chat models only", async () => {
    expect(await magpieStatus(deps({ installed: () => false }))).toEqual({ ready: false, reason: "off" })
    expect(await magpieStatus(deps({ gateway: () => null }))).toEqual({ ready: false, reason: "down" })
    expect(await magpieStatus(deps({ gateway: () => ({ port: 4100, running: false }) }))).toEqual({
      ready: false,
      reason: "down",
    })
    expect(await magpieStatus(deps({ hello: { name: "not-magpie" } }))).toEqual({ ready: false, reason: "down" })
    expect(await magpieStatus(deps())).toEqual({
      ready: true,
      port: 4100,
      models: [
        { id: "openai/gpt-6", label: "GPT-6", detail: "openai/gpt-6" },
        { id: "fast-group", label: "fast-group", detail: "fast-group" },
      ],
    })
  })

  it("does not follow a redirect off the gateway, and names itself only with the public app key", async () => {
    let elsewhere = 0
    let auth = ""
    const other = createServer((_q, s) => {
      elsewhere++
      s.end(JSON.stringify({ name: "magpie" }))
    })
    const gateway = createServer((q, s) => {
      auth = String(q.headers.authorization)
      s.writeHead(302, { location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/api/hello` }).end()
    })
    await Promise.all([other, gateway].map((srv) => new Promise<void>((r) => srv.listen(0, "127.0.0.1", r))))
    const port = (gateway.address() as AddressInfo).port
    try {
      const status = await magpieStatus({
        installed: () => true,
        gateway: () => ({ port, running: true }),
        get: magpieGet,
      })
      expect(status).toEqual({ ready: false, reason: "down" })
      expect(elsewhere).toBe(0)
      expect(auth).toBe(`Bearer ${MAGPIE_APP_KEY}`)
    } finally {
      gateway.close()
      other.close()
    }
  })

  it("strips every Anthropic credential and endpoint from the Claude child, then points it at the loopback gateway", () => {
    const env = magpieChildEnv(
      {
        PATH: "/bin",
        ANTHROPIC_API_KEY: "MARK-old-key",
        ANTHROPIC_BASE_URL: "https://MARK-old-endpoint",
        ANTHROPIC_CUSTOM_HEADERS: "x-mark: MARK-header",
        ANTHROPIC_VERTEX_PROJECT_ID: "MARK-vertex",
        CLAUDE_CODE_OAUTH_TOKEN: "MARK-oauth",
        CLAUDE_CODE_USE_BEDROCK: "1",
        AWS_BEARER_TOKEN_BEDROCK: "MARK-bedrock",
        ROVE_BOT_AUTH_TOKEN: "MARK-bot-endpoint",
      },
      magpieEnv(4100, "openai/gpt-6"),
    )
    expect(JSON.stringify(env)).not.toContain("MARK")
    expect(env).toMatchObject({
      PATH: "/bin",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:4100",
      ANTHROPIC_AUTH_TOKEN: MAGPIE_APP_KEY,
      ANTHROPIC_API_KEY: MAGPIE_APP_KEY,
      ANTHROPIC_SMALL_FAST_MODEL: "openai/gpt-6",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "openai/gpt-6",
      CLAUDE_CODE_USE_BEDROCK: "",
    })
    expect(env.AWS_BEARER_TOKEN_BEDROCK).toBeUndefined()
  })

  it("runs on Claude's protocol under its own id, without touching an engine of the same name", () => {
    expect(sessionProtocol(MAGPIE_ENGINE)).toBe("claude")
    expect(resolveCommandProtocol(`rove _headless ${MAGPIE_ENGINE} --dangerously-skip-permissions`)).toBe("claude")
    expect(engineEntry(MAGPIE_ENGINE).displayName).toBe("Magpie")
    expect(engineEntry("magpie").headless).toBeUndefined()
    expect(sessionProtocol("magpie")).toBe("magpie")
  })

  it("refuses a turn while Magpie is down or the model is gone, and recovers on the next message", async () => {
    let up = false
    const d = deps({ gateway: () => (up ? { port: 4100, running: true } : null) })
    const claude = fakeClaude()
    const { h, ends } = host()
    const s = await runMagpieWith(["--model", "openai/gpt-6"], h, d, claude.run)
    s.send("one")
    await tick()
    expect(ends).toEqual(["Magpie isn't running on this computer. Start Magpie, then send again."])
    expect(claude.routes).toEqual([])

    up = true
    s.send("two")
    await tick()
    await tick()
    expect(claude.sent).toEqual(["two"])
    expect(claude.routes[0]?.ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:4100")

    const g = host()
    const s2 = await runMagpieWith(["--model", "openai/retired"], g.h, d, claude.run)
    s2.send("x")
    await tick()
    expect(g.ends[0]).toContain("doesn't offer")
  })

  it("never sends a message that was stopped or whose session closed while the gateway was being checked", async () => {
    let release: () => void = () => {}
    const held = deps()
    const slow: MagpieBotDeps = {
      ...held,
      get: (url) =>
        new Promise((r) => {
          release = () => r(held.get(url))
        }),
    }
    const claude = fakeClaude()
    const { h, ends } = host()
    const s = await runMagpieWith(["--model", "openai/gpt-6"], h, slow, claude.run)
    s.send("stop me")
    await tick()
    await s.interrupt()
    expect(ends).toEqual([undefined])
    for (let i = 0; i < 4; i++) {
      release()
      await tick()
    }
    expect(claude.sent).toEqual([])

    const closing = await runMagpieWith(["--model", "openai/gpt-6"], host().h, slow, claude.run)
    closing.send("closed")
    await tick()
    closing.close()
    for (let i = 0; i < 4; i++) {
      release()
      await tick()
    }
    expect(claude.sent).toEqual([])
  })

  it("delivers messages sent during the gateway check in order and once, and Stop cancels only those not yet delivered", async () => {
    const waits: (() => void)[] = []
    const held = deps()
    const slow: MagpieBotDeps = { ...held, get: (url) => new Promise((r) => void waits.push(() => r(held.get(url)))) }
    const flush = async () => {
      for (let i = 0; i < 20; i++) {
        for (const go of waits.splice(0)) go()
        await tick()
      }
    }
    const claude = fakeClaude()
    const { h, ends } = host()
    const s = await runMagpieWith(["--model", "openai/gpt-6"], h, slow, claude.run)

    s.send("one")
    s.send("two")
    await flush()
    expect(claude.sent).toEqual(["one", "two"])

    s.send("three")
    s.send("four")
    await tick()
    await s.interrupt()
    await flush()
    expect(claude.sent).toEqual(["one", "two"])
    expect(claude.interrupts).toEqual([2])

    s.send("five")
    await flush()
    expect(claude.sent).toEqual(["one", "two", "five"])
    expect(ends.filter(Boolean)).toEqual([])
  })

  it("never carries a conversation across the Claude/Magpie boundary, and refuses when ownership can't be proven", async () => {
    const before = { home: process.env.ROVE_HOME_DIR, task: process.env.ROVE_TASK_ID }
    const home = mkdtempSync(join(tmpdir(), "rove-magpie-bot-"))
    process.env.ROVE_HOME_DIR = home
    process.env.ROVE_TASK_ID = "T-BOT"
    try {
      createBot({ name: "Probe", engine: MAGPIE_ENGINE })
      updateBot("probe", { taskId: "T-BOT" })
      const record = join(botHome("probe"), "magpie-sessions.json")
      expect(claudeArgvForBot(["--resume", "claude-old"])).toEqual(["--resume", "claude-old"])

      const claude = fakeClaude()
      const send = async (argv: readonly string[]) => {
        const h = host()
        const s = await runMagpieWith(argv, h.h, deps(), claude.run)
        s.send("hi")
        for (let i = 0; i < 4; i++) await tick()
        s.close()
        return h.ends
      }
      await send(["--model", "openai/gpt-6", "--resume", "claude-old"])
      const first = claude.argvs.at(-1) ?? []
      expect(first).not.toContain("claude-old")
      expect(first).not.toContain("--resume")
      const mine = first[first.indexOf("--session-id") + 1] as string
      expect(JSON.parse(readFileSync(record, "utf8"))).toEqual([mine])

      await send(["--model", "fast-group", "--resume", mine])
      expect(claude.argvs.at(-1)).toEqual(["--model", "fast-group", "--resume", mine])

      const launched = async (argv: readonly string[]) => {
        const seen: string[] = []
        const h = { ...host().h, session: (id: string) => void seen.push(id) } as HeadlessHost
        const runs = claude.argvs.length
        const sent = claude.sent.length
        const s = await runMagpieWith(argv, h, deps(), claude.run)
        expect(seen).toEqual([])
        for (let i = 0; i < 4; i++) await tick()
        s.close()
        expect(claude.sent.length).toBe(sent)
        return { seen, started: claude.argvs.slice(runs) }
      }
      expect(await launched(["--model", "fast-group", "--resume", mine])).toEqual({
        seen: [mine],
        started: [["--model", "fast-group", "--resume", mine]],
      })
      expect(await launched(["--model", "fast-group", "--resume", "claude-old"])).toEqual({ seen: [], started: [] })
      expect(claudeArgvForBot(["--resume", mine, "--dangerously-skip-permissions"])).toEqual([
        "--dangerously-skip-permissions",
      ])
      expect(claudeArgvForBot([`--resume=${mine}`, "-p"])).toEqual(["-p"])
      expect(claudeArgvForBot(["--resume", "claude-old"])).toEqual(["--resume", "claude-old"])

      for (const broken of ["{not json", JSON.stringify({ ids: [mine] }), JSON.stringify([mine, 7])]) {
        writeFileSync(record, broken)
        expect(claudeArgvForBot(["--resume", mine])).toEqual([])
        expect(claudeArgvForBot(["--resume", "claude-old"])).toEqual([])
        const runs = claude.argvs.length
        const ends = await send(["--model", "fast-group", "--resume", mine])
        expect(claude.argvs.length).toBe(runs)
        expect(ends[0]).toContain("can't be read")
        expect(readFileSync(record, "utf8")).toBe(broken)
      }
    } finally {
      for (const [k, v] of [
        ["ROVE_HOME_DIR", before.home],
        ["ROVE_TASK_ID", before.task],
      ] as const)
        if (v === undefined) Reflect.deleteProperty(process.env, k)
        else process.env[k] = v
      rmSync(home, { recursive: true, force: true })
    }
  })
})
