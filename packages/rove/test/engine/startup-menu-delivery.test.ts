import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { protocolSpec } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { awaitEngineInput } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import {
  deliverToHostedKey,
  pastePromptWhenEngineUp,
  writeHostedPrompt,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const KEY = "task::tab-1"
const RULE = "─".repeat(80)

const CODEX_BOX = ["• Done.", "", "› Ask Codex to do anything", "", "  gpt-5.5 default · /tmp/project"]
const CLAUDE_BOX = ["⏺ Done.", "", RULE, "❯ ", RULE, "  ⏵⏵ auto mode on (shift+tab to cycle)"]

const claudeBox = (text: string) => ["⏺ Done.", "", RULE, `❯\u00a0${text}`, RULE, "  ⏵⏵ bypass permissions on"]
const SUGGESTED = claudeBox("\x1b[2mRun the tests again\x1b[m\x1b[3G")

const NEW_TRUST = [
  RULE,
  " Trust this repository?",
  "",
  " /private/tmp/repo",
  "",
  " Files here can run code without asking.",
  "",
  " ❯ No, exit",
  "   Yes, I trust this repository",
  "",
  " enter to confirm · esc to cancel",
]

const LIMIT_MENU = [
  "  ⎿ You've hit your weekly limit · resets Sep 2 at 3am",
  "",
  "✻ Churned for 0s · done 1:19 AM",
  "",
  "   What do you want to do?",
  "",
  "   ❯ 1. Stop and wait for limit to reset",
  "     2. Wait here, then continue automatically",
  "     3. Upgrade your plan",
  "",
  "   Enter to confirm · Esc to cancel",
]

const MENUS: ReadonlyArray<readonly [string, string, string, readonly string[]]> = [
  [
    "Codex's login menu",
    "codex",
    "Sign in with ChatGPT",
    [
      "  Welcome to Codex, OpenAI's command-line coding agent",
      "",
      "  Sign in with ChatGPT to use Codex as part of your paid plan",
      "  or connect an API key for usage-based billing",
      "",
      "> 1. Sign in with ChatGPT",
      "     Usage included with Plus, Pro, Business, and Enterprise plans",
      "",
      "  2. Sign in with Device Code",
      "     Sign in from another device with a one-time code",
      "",
      "  3. Provide your own API key",
      "     Pay for what you use",
      "",
      "  Press Enter to continue",
    ],
  ],
  [
    "Codex's update prompt",
    "codex",
    "Update now (runs `npm install -g @openai/codex@latest`)",
    [
      "  ✨ Update available! 0.0.0 -> 9.9.9",
      "",
      "  Release notes: https://github.com/openai/codex/releases/latest",
      "",
      "› 1. Update now (runs `npm install -g @openai/codex@latest`)",
      "  2. Skip",
      "  3. Skip until next version",
      "",
      "  Press enter to continue",
    ],
  ],
  [
    "Codex's folder trust question",
    "codex",
    "Yes, continue",
    [
      "> You are in /workspace/project",
      "",
      "  Do you trust the contents of this directory? Working with untrusted",
      "  contents comes with higher risk of prompt injection.",
      "",
      "› 1. Yes, continue",
      "  2. No, quit",
      "",
      "  Press enter to continue",
    ],
  ],
  [
    "Codex's note that the conversation is open elsewhere",
    "codex",
    "This conversation is open in another app",
    [
      "› Reply with the single word READY and nothing else.",
      "",
      "■ You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to",
      "purchase more credits or try again at Jan 5th, 2027 6:01 PM.",
      "",
      "  🔒   This conversation is open in another app                      r to retry",
      "      Close it there and press R to continue here.",
      "",
      "   r retry   f fork   ←/esc command center   ⌃c/q exit   ⌃t transcript",
    ],
  ],
  [
    "a Codex approval under an earlier message",
    "codex",
    "Yes, proceed (y)",
    [
      "› run the tests",
      "",
      "  Would you like to run the following command?",
      "",
      "  $ echo hello world",
      "",
      "› 1. Yes, proceed (y)",
      "  2. No, and tell Codex what to do differently (esc)",
      "",
      "  Press enter to confirm or esc to cancel",
    ],
  ],
  [
    "Claude's folder trust question",
    "claude",
    "Yes, I trust this folder",
    [
      RULE,
      " Accessing workspace:",
      "",
      " /workspace/project",
      "",
      " ❯ 1. Yes, I trust this folder",
      "   2. No, exit",
      "",
      " Enter to confirm · Esc to cancel",
    ],
  ],
  ["Claude's usage limit menu", "claude", "Stop and wait for limit to reset", LIMIT_MENU],
  [
    "Claude's usage limit menu below its input box",
    "claude",
    "Stop and wait for limit to reset",
    [...CLAUDE_BOX, "", ...LIMIT_MENU],
  ],
  ["Claude's trust question without numbers", "claude", "No, exit", NEW_TRUST],
  [
    "Claude's theme picker",
    "claude",
    "Auto (match terminal)",
    [
      "Welcome to Claude Code v2.1.357",
      "",
      " Choose the text style that looks best with your terminal",
      "",
      " ❯ ✔ Auto (match terminal)",
      "     Dark mode",
      "     Light mode",
      "",
      " ↑/↓ to navigate · enter to continue",
    ],
  ],
]

function host(frames: ReadonlyArray<readonly string[]>, offsets: number[] = []) {
  const writes: string[] = []
  let shown = 0
  const request = async (name: string, payload?: unknown) => {
    if (name === "pty.list") return { sessions: [{ key: KEY, alive: true, pid: 42 }] }
    if (name === "pty.write") {
      writes.push((payload as { data: string }).data)
      return {}
    }
    const since = (payload as { sinceOffset?: number }).sinceOffset
    if (since) offsets.push(since)
    const frame = frames[Math.min(shown, frames.length - 1)] as readonly string[]
    const data = `\x1b[?2004h\x1b[2J\x1b[H${frame.join("\r\n")}${writes.join("")}`
    return {
      exists: true,
      alive: true,
      pid: 42,
      offset: 1,
      cols: 80,
      rows: 24,
      data: Buffer.from(data).toString("base64"),
    }
  }
  return {
    rpc: { request: request as HostedSessionRpc["request"] } satisfies HostedSessionRpc,
    writes,
    next: async () => {
      shown += 1
      await new Promise((resolve) => setTimeout(resolve, 1))
    },
  }
}

describe("a message is never typed into an engine's menu", () => {
  it.each(MENUS)("%s takes neither the text nor Enter", async (_name, vendor, needs, screen) => {
    const { rpc, writes } = host([screen])
    const refused = { code: "AWAITING_PERMISSION", data: { needs } }
    await expect(deliverToHostedKey(rpc, KEY, "keep going", { vendor })).rejects.toMatchObject(refused)
    await expect(writeHostedPrompt(rpc, KEY, "keep going", { ready: true, vendor })).rejects.toMatchObject(refused)
    expect(writes).toEqual([])
  })

  it.each([
    ["codex", CODEX_BOX],
    ["codex", ["› 1. fix the tests", "  2. then the docs", "", ...CODEX_BOX]],
    ["codex", ["  Press enter to continue", "", ...CODEX_BOX]],
    ["claude", CLAUDE_BOX],
    ["claude", ["❯ 1. fix the tests", "  2. then the docs", "", ...CLAUDE_BOX]],
  ])("an open %s input box gets the message", async (vendor, screen) => {
    const { rpc, writes } = host([screen])
    expect(await deliverToHostedKey(rpc, KEY, "keep going", { vendor })).toMatchObject({ confirmed: true })
    expect(writes).toHaveLength(2)
    expect(writes[0]).toContain("keep going")
    expect(writes[1]).toMatch(/\r$/)
  })

  it.each([
    ["codex", ["› 1. fix the tests", "  2. then the docs", "", "  gpt-5.5 default · /tmp/project"]],
    ["claude", [RULE, "❯ 1. fix the tests", "  2. then the docs", RULE, "  ⏵⏵ auto mode on"]],
    ["claude", claudeBox("1. fix the tests")],
  ])("a numbered draft in the %s input box is not a menu", async (vendor, screen) => {
    const { rpc } = host([screen])
    await expect(awaitEngineInput(rpc, KEY, vendor)).resolves.toBeUndefined()
  })

  it("a menu drawn below an old input box is still a menu", async () => {
    const { rpc } = host([[...CLAUDE_BOX, "", ...(MENUS.at(-1)?.[3] as readonly string[])]])
    await expect(awaitEngineInput(rpc, KEY, "claude")).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
  })

  it("in a reopened tab only the new engine's screen counts, not the input box the old one left", async () => {
    const answers = (payload?: unknown) => {
      const since = (payload as { sinceOffset?: number }).sinceOffset
      const text = (since === 900 ? (MENUS[0]?.[3] as readonly string[]) : CODEX_BOX).join("\r\n")
      const data = Buffer.from(text).toString("base64")
      return { alive: true, cols: 80, rows: 24, launchedAt: 900, sinceValid: since === 900, data }
    }
    const rpc = {
      request: (async (_name: string, payload?: unknown) => answers(payload)) as HostedSessionRpc["request"],
    }
    await expect(awaitEngineInput(rpc, KEY, "codex")).rejects.toMatchObject({ data: { needs: "Sign in with ChatGPT" } })
  })

  it("a starting engine is waited for until its input box shows, reading only what it drew since the launch", async () => {
    const offsets: number[] = []
    const { rpc, next } = host([[""], ["  Loading…"], CODEX_BOX], offsets)
    let polls = 0
    const sleep = async () => {
      polls += 1
      await next()
    }
    await awaitEngineInput(rpc, KEY, "codex", { starting: true, launchedAt: 900, sleep })
    expect(polls).toBe(2)
    expect(offsets).toEqual([900, 900, 900])
  })

  const awaitStart = async (
    screenAt: (poll: number) => readonly string[],
    opts: { boxOnly?: boolean; starting?: boolean } = {},
  ) => {
    let now = 0
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
    const request = async () => ({
      alive: true,
      cols: 80,
      rows: 24,
      data: Buffer.from(screenAt(now / 1_000).join("\r\n")).toString("base64"),
    })
    const sleep = async () => {
      now += 1_000
    }
    try {
      await awaitEngineInput({ request: request as HostedSessionRpc["request"] }, KEY, "claude", {
        starting: true,
        sleep,
        ...opts,
      })
      return now
    } finally {
      clock.mockRestore()
    }
  }
  const REDESIGNED = ["Claude Code 9", "", "Ask anything", "[ ]"]

  it.each([
    ["blank", () => [""]],
    ["still changing", (poll: number) => [`  Loading… ${poll}`]],
  ])("a starting engine whose screen is %s when the time is up is not typed into", async (_name, screenAt) => {
    await expect(awaitStart(screenAt)).rejects.toMatchObject({ code: "AWAITING_PERMISSION", data: { needs: "" } })
  })

  it("a starting engine that has settled on a screen Rove does not know gets the message, but only after the full wait", async () => {
    expect(await awaitStart(() => REDESIGNED)).toBe(20_000)
  })

  it("a session already held back once still needs its input box", async () => {
    await expect(awaitStart(() => REDESIGNED, { boxOnly: true })).rejects.toMatchObject({
      code: "AWAITING_PERMISSION",
    })
  })

  it.each(["To call it, log in with your api key.", "The script stops there. Press Enter to go on, or Esc to cancel."])(
    "a running engine with an unknown input box still gets the message when the chat says: %s",
    async (reply) => {
      const screen = () => [
        ...REDESIGNED.slice(0, 1),
        reply,
        "",
        "[ Ask anything ]",
        "",
        "  opus · 42% left",
        "  ~/repo",
      ]
      expect(await awaitStart(screen, { starting: false })).toBe(5_000)
      await expect(awaitStart(screen)).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
    },
  )

  it("a next message Claude suggests in its box neither holds up a message nor goes out with it", async () => {
    expect(await awaitStart(() => SUGGESTED, { starting: false })).toBe(0)
    for (const guarded of [false, true]) {
      const { rpc, writes } = host([SUGGESTED])
      await deliverToHostedKey(rpc, KEY, "keep going", { vendor: "claude", guarded })
      expect(writes).toEqual(["\x1b[200~keep going\x1b[201~", "\r"])
    }
  })

  it("a message that must not join a draft is refused when Claude's box holds one", async () => {
    const { rpc, writes } = host([claudeBox("half a thought")])
    const sent = deliverToHostedKey(rpc, KEY, "keep going", { vendor: "claude", guarded: true })
    await expect(sent).rejects.toMatchObject({ code: "ENGINE_DRAFT" })
    expect(writes).toEqual([])
  })

  it("a settled sign-in screen with neither options nor a footer is not typed into", async () => {
    const signIn = [
      "Browser didn't open? Use the url below to sign in (c to copy)",
      "",
      "https://claude.com/oauth/authorize?code=true",
      "",
      "Paste code here if prompted >",
    ]
    await expect(awaitStart(() => signIn)).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
    await expect(awaitStart(() => signIn, { starting: false })).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
  })

  it.each([
    "  tab to queue message                                       100% context left",
    "  ? for shortcuts · Plan mode (shift+tab to cycle)         100% context left",
    "  shift + enter for newline                  tab to queue message",
    "  ctrl + g to edit in external editor        esc again to edit previous message",
    "  gpt-5.5 default · … Side from main thread · main needs input · Esc to return",
  ])("Codex at work takes the message with this hint under its input box: %s", async (hint) => {
    const busy = ["• Analyzing (0s • esc to interrupt)", "", "", "› Ask Codex to do anything", "", hint]
    await expect(awaitEngineInput(host([busy]).rpc, KEY, "codex")).resolves.toBeUndefined()
  })

  it.each([
    ["gemini", "Say yes and I will start. Do you want to proceed?"],
    ["qwen", "Say yes and I will start. Do you want to proceed?"],
    ["codebuddy", "Say yes and I will start. Do you want to proceed?"],
    ["cursor", "Do you want me to run this command?"],
    ["amp", "Do you want me to run this command?"],
    ["qodercli", "It failed with: permission required"],
    ["hermes", "I need your approval. Type it below and press enter"],
  ])("a reply that reads like %s's menu does not stop an ordinary send", async (vendor, reply) => {
    const screen = [reply, "", "> ", "  ~/project"]
    const manifest = protocolSpec(vendor).screenManifest
    expect(manifest && classifyScreen(manifest, screen.join("\n"))).toBe("blocked")
    const { rpc, writes } = host([screen])
    expect(await deliverToHostedKey(rpc, KEY, "go on", { vendor })).toMatchObject({ confirmed: true })
    expect(writes).toHaveLength(2)
  })

  it("a first message waits behind a startup menu and goes in once it is answered", async () => {
    const trust = MENUS[2]?.[3] as readonly string[]
    const { rpc, writes, next } = host([trust, trust, CODEX_BOX])
    const outcome = await pastePromptWhenEngineUp(rpc, KEY, "codex", "fix it", {
      snapshot: async () => "42 1 /bin/zsh\n43 42 codex\n",
      sleep: async () => {
        expect(writes).toEqual([])
        await next()
      },
    })
    expect(outcome).toMatchObject({ confirmed: true })
  })

  it("a menu answered late still leaves the engine its full start time", async () => {
    const trust = MENUS[2]?.[3] as readonly string[]
    const { rpc, next } = host([trust, trust, ["  Loading…"], ["  Loading…"], CODEX_BOX])
    let now = 0
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
    const sleep = async () => {
      now += now === 0 ? 59_000 : 1_000
      await next()
    }
    try {
      await awaitEngineInput(rpc, KEY, "codex", { starting: true, menuTimeoutMs: 60_000, sleep })
      expect(now).toBe(62_000)
    } finally {
      clock.mockRestore()
    }
  })

  it("a wrapper script whose engine is not known yet is judged as the task's own engine", async () => {
    const { rpc, writes } = host([MENUS[0]?.[3] as readonly string[]])
    const sent = pastePromptWhenEngineUp(rpc, KEY, "my-codex", "fix it", {
      vendor: "codex",
      snapshot: async () => "42 1 /bin/zsh\n43 42 my-codex\n",
      timeoutMs: 20,
      intervalMs: 1,
    })
    await expect(sent).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
    expect(writes).toEqual([])
  })

  it("when the engine exits at its menu, the message is not typed into the shell that is left", async () => {
    const shell = ["Claude Code didn't start.", "", "user@mac repo % "]
    const { rpc, writes, next } = host([NEW_TRUST, shell])
    let left = false
    const outcome = await pastePromptWhenEngineUp(rpc, KEY, "claude", "rm notes", {
      menuTimeoutMs: Number.POSITIVE_INFINITY,
      snapshot: async () => `42 1 /bin/zsh\n${left ? "" : "43 42 claude\n"}`,
      sleep: async () => {
        left = true
        await next()
      },
    })
    expect(outcome).toBeNull()
    expect(writes).toEqual([])
  })

  it("a message is not typed behind Claude's ! prompt, where it would run as a command, nor called a menu", async () => {
    const shellMode = [RULE, "! ", RULE, "  ! for shell mode"]
    for (const screen of [shellMode, ["❯ 1. fix the tests", "", ...shellMode]]) {
      const { rpc, writes } = host([screen])
      const sent = deliverToHostedKey(rpc, KEY, "keep going", { vendor: "claude" })
      await expect(sent).rejects.toMatchObject({ message: expect.stringContaining("shell mode"), data: { needs: "" } })
      expect(writes).toEqual([])
    }
  })

  it("a Codex draft that mentions a key is still a draft", async () => {
    const draft = ["› explain this line:", "  press enter to continue", "", "  gpt-5.5 default · /tmp/project"]
    await expect(awaitEngineInput(host([draft]).rpc, KEY, "codex")).resolves.toBeUndefined()
  })

  it.each([
    ["alone", ["› fix the tests"]],
    ["with its answer", ["› fix the tests", "", "• Done."]],
  ])("a resumed Codex that has only drawn an old message %s is still waited for", async (_name, history) => {
    const { rpc, next } = host([history, [...history, "", ...CODEX_BOX]])
    const sleep = vi.fn(next)
    await awaitEngineInput(rpc, KEY, "codex", { starting: true, sleep })
    expect(sleep).toHaveBeenCalledOnce()
  })
})

describe("the first message to a bot's background engine", () => {
  const live = headlessLivePath("task", "tab-1")
  afterEach(() => rmSync(live, { force: true }))

  it("goes in as soon as the engine is up: it draws no input box to wait for", async () => {
    mkdirSync(dirname(live), { recursive: true })
    const state = { pid: process.pid, engine: "claude", working: false }
    writeFileSync(live, JSON.stringify({ ...state, starting: true }))
    const { rpc } = host([["Claude (headless). Type a message and press Enter."]])
    let waited = 0
    await awaitEngineInput(rpc, KEY, "claude", {
      starting: true,
      timeoutMs: 200,
      sleep: async () => {
        waited += 1
        if (waited === 2) writeFileSync(live, JSON.stringify(state))
        await new Promise((resolve) => setTimeout(resolve, 1))
      },
    })
    expect(waited).toBe(2)
  })
})
