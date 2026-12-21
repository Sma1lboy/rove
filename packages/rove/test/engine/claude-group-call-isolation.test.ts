import { createRequire } from "node:module"
import type { HeadlessHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { describe, expect, it, vi } from "vitest"

type Options = Record<string, unknown>

const HEADLESS = "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless.ts"
const calls: Options[] = []

const core = createRequire(createRequire(import.meta.url).resolve("@sma1lboy/rove-core/package.json"))

vi.doMock(core.resolve("@anthropic-ai/claude-agent-sdk"), () => ({
  query: ({ options }: { options: Options }) => {
    calls.push(options)
    return { supportedModels: async () => [], close: () => {}, [Symbol.asyncIterator]: async function* () {} }
  },
}))
vi.mock("@sma1lboy/rove-core/engine/adapters/claude-code-local/binary.ts", () => ({
  findClaudeBinary: async () => "claude",
}))
vi.mock("@sma1lboy/rove-core/bots/endpoint.ts", () => ({ botEndpointEnv: () => ({}) }))

const host = new Proxy({ cwd: "/group/bot" }, { get: (base, key) => base[key as "cwd"] ?? (() => {}) }) as HeadlessHost

async function sdkOptions(flags: string[]): Promise<Options> {
  calls.length = 0
  const { runClaudeHeadless } = await import(HEADLESS)
  const session = await runClaudeHeadless(flags, host)
  session.close()
  return calls[0] as Options
}

describe("what a Claude bot's engine may load", () => {
  it.each(["--group", "--judge"])("a %s call loads no Claude memory, settings or tools", async (flag) => {
    const options = await sdkOptions([flag])
    expect(options.settings).toMatchObject({ autoMemoryEnabled: false })
    expect(options.settingSources).toEqual([])
    expect(options.tools).toEqual([])
    expect(options.persistSession).toBe(false)
  })

  it.each(["--group", "--judge"])(
    "a %s call brings its own title, so Claude makes no call to name it",
    async (flag) => {
      expect((await sdkOptions([flag])).title).toBeTruthy()
    },
  )

  it("a private chat keeps the user's Claude settings and memory", async () => {
    const options = await sdkOptions([])
    expect(options.settingSources).toEqual(["user", "project", "local"])
    expect(options.settings).toBeUndefined()
    expect(options.title).toBeUndefined()
  })
})
