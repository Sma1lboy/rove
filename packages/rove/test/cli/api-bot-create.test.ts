import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { BOT_WAKE, botDeps } from "@sma1lboy/rove-api/cli/api/handlers/service/handlers-bots.ts"
import { LOOK_PARTS } from "@sma1lboy/rove-core/bots/look.ts"
import { ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import { botHome, createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let home: string
let before: string | undefined
const real = { ...botDeps }
let sent: [string, string][]

const client = {
  request: async (name: string) =>
    name === "task.list" ? { tasks: [] } : name === "task.openDir" ? { taskId: "T-1" } : {},
} as unknown as DaemonRpc

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-api-bot-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  sent = []
  botDeps.claude = async () => "/bin/claude"
  botDeps.send = async (_ctx, taskId, prompt) => void sent.push([taskId, prompt])
})

afterEach(() => {
  Object.assign(botDeps, real)
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

it("bot-create makes the bot, opens its session and sends the first message", async () => {
  const made = await invokeVerb("bot-create", ["--name", "Butler"], { client })
  expect(made).toMatchObject({
    bot: { id: "butler" },
    home: botHome("butler"),
    taskId: "T-1",
    created: true,
    greeted: true,
  })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.[0]).toBe("T-1")
  expect(sent[0]?.[1].startsWith(BOT_WAKE)).toBe(true)
  expect(await invokeVerb("bots", [], { client })).toMatchObject({ bots: [{ id: "butler", taskId: "T-1" }] })
})

it("one call gives the bot its whole SOUL.md, model and face, and the first message has it read what it is for", async () => {
  const draft = join(home, "draft.md")
  writeFileSync(draft, "# Who I am\n\nI am Scout. I sum up GitHub notifications each morning.\n")
  const made = await invokeVerb(
    "bot-create",
    ["--name", "Scout", "--soul-file", draft, "--model", "opus", "--look", '{"hair":"bob","acc":["glasses"]}'],
    { client },
  )
  expect(made).toMatchObject({ bot: { id: "scout" }, home: botHome("scout"), taskId: "T-1", greeted: true })
  expect(readFileSync(join(botHome("scout"), "SOUL.md"), "utf8")).toContain("I sum up GitHub notifications")
  expect(getBot("scout")).toMatchObject({ model: "opus", look: { hair: "bob", acc: ["glasses"] } })
  expect(sent[0]?.[1]).toContain("SOUL.md already says what you are for")
  await expect(
    invokeVerb("bot-create", ["--name", "B", "--soul-file", draft, "--prompt", "x"], { client }),
  ).rejects.toMatchObject({ code: "CONFLICTING_FLAGS" })
  await expect(invokeVerb("bot-create", ["--name", "C", "--look", "{hair"], { client })).rejects.toMatchObject({
    code: "BAD_BOT",
  })
})

it("bot-create refuses another engine's model when --engine is left out", async () => {
  await expect(invokeVerb("bot-create", ["--name", "Scout", "--model", "gpt-5.5"], { client })).rejects.toMatchObject({
    code: "BAD_MODEL",
    data: { nextCommandArgs: ["api", "bot-create", "--name=Scout", "--model=gpt-5.5", "--engine=codex"] },
  })
  expect(getBot("scout")).toBeNull()
})

it("a bot makes another bot only with a gate the owner answered `create` in the app, once per gate", async () => {
  createBot({ name: "Maker", cli: "rove" })
  updateBot("maker", { taskId: "T-MAKER" })
  botDeps.self = async () => ({ taskId: "T-MAKER" })
  const gate = (id: string, option: string, by: string, taskId = "T-MAKER") => ({
    id,
    taskId,
    status: "answered",
    answer: { option, by },
  })
  const gated = {
    request: async (name: string) =>
      name === "gate.list"
        ? {
            gates: [
              gate("g-1", "change", "bridge"),
              gate("g-2", "create", "cli"),
              gate("g-3", "create", "bridge"),
              gate("g-4", "create", "bridge", "T-OTHER"),
            ],
          }
        : name === "task.list"
          ? { tasks: [] }
          : name === "task.openDir"
            ? { taskId: "T-2" }
            : {},
  } as unknown as DaemonRpc
  const make = (name: string, ...more: string[]) =>
    invokeVerb("bot-create", ["--name", name, ...more], { client: gated })
  for (const flags of [[], ["--gate", "g-1"], ["--gate", "g-2"], ["--gate", "g-4"], ["--gate", "g-9"]])
    await expect(make("Scout", ...flags)).rejects.toMatchObject({ code: "BOT_NEEDS_OWNER_OK" })
  expect(getBot("scout")).toBeNull()
  expect(await make("Scout", "--gate", "g-3")).toMatchObject({
    bot: { id: "scout", madeBy: { bot: "maker", gate: "g-3" } },
  })
  await expect(make("Second", "--gate", "g-3")).rejects.toMatchObject({ code: "BOT_NEEDS_OWNER_OK" })

  botDeps.self = async () => ({ taskId: "T-WORKER" })
  expect(await make("Third")).toMatchObject({ bot: { id: "third" } })
})

it("--hello goes out as the bot's wake message, which the chat keeps out of the owner's bubbles", async () => {
  await invokeVerb("bot-create", ["--name", "Scout", "--hello", "Say hi in one line."], { client })
  expect(sent[0]?.[1]).toBe(`${BOT_WAKE}Say hi in one line.`)
})

it("--no-hello sends nothing, and a taken id is refused", async () => {
  expect(await invokeVerb("bot-create", ["--name", "Butler", "--no-hello"], { client })).toMatchObject({
    greeted: false,
  })
  expect(sent).toEqual([])
  await expect(invokeVerb("bot-create", ["--name", "Butler"], { client })).rejects.toMatchObject({ code: "BAD_BOT" })
})

it("a bot from the old claude-sdk engines keeps its session and moves to headless Claude", async () => {
  patchStateFile({ customEngineIds: ["claude-sdk", "claude-sdk-claudecpa", "mine"] })
  createBot({ name: "Old", engine: "claude-sdk-claudecpa", cli: "rove" })
  updateBot("old", { taskId: "T-OLD" })
  const asked: [string, Record<string, unknown>][] = []
  const old = {
    request: async (name: string, payload: Record<string, unknown>) => {
      asked.push([name, payload])
      return name === "task.list" ? { tasks: [{ id: "T-OLD", vendor: "claude-sdk-claudecpa" }] } : {}
    },
  } as unknown as DaemonRpc
  expect(await ensureBotSession(old, getBot("old") ?? never())).toBe("T-OLD")
  const [, set] = asked.find(([name]) => name === "task.setCommand") ?? never()
  expect(set).toMatchObject({ taskId: "T-OLD", vendor: "claude" })
  expect(String(set.command)).toMatch(/ _headless claude --dangerously-skip-permissions$/)
  expect(asked.map(([name]) => name)).not.toContain("task.openDir")
  expect(getBot("old")?.engine).toBe("claude")
  expect(getCustomEngineIds()).toEqual(["mine"])
})

function never(): never {
  throw new Error("missing")
}

it("--from installs a bot package, and a package of the wrong shape is refused", async () => {
  botDeps.read = async (src) =>
    src.endsWith("ok.json") ? JSON.stringify({ name: "Scout", id: "scout", prompt: "Watch my pull requests." }) : "[1]"
  expect(await invokeVerb("bot-create", ["--from", "https://example.test/ok.json"], { client })).toMatchObject({
    bot: { id: "scout", name: "Scout" },
    greeted: true,
  })
  expect(readFileSync(join(botHome("scout"), "SOUL.md"), "utf8")).toContain("Watch my pull requests.")
  await expect(invokeVerb("bot-create", ["--from", "https://example.test/bad.json"], { client })).rejects.toMatchObject(
    {
      code: "BAD_BOT_PACKAGE",
    },
  )
  Object.assign(botDeps, { read: real.read })
  await expect(invokeVerb("bot-create", ["--from", "http://example.test/x.json"], { client })).rejects.toMatchObject({
    code: "BAD_BOT_PACKAGE",
  })
})

it("a package's `soul` becomes the whole SOUL.md with the ask-first rule kept; a prompt-only package still gets the default sections", async () => {
  const soul = [
    "# Who I am\n\nI am Coach.",
    "## What I am for\n\nI keep the owner's runs on plan.",
    "## How I talk\n\n- Cheerful, one line.",
    "## Boundaries\n\n- I never touch the calendar.",
  ].join("\n\n")
  botDeps.read = async (src) =>
    JSON.stringify(
      src.endsWith("coach.json")
        ? { name: "Coach", id: "coach", prompt: "ignored when soul is there", soul }
        : { name: "Old", id: "old", prompt: "Watch my pull requests." },
    )
  await invokeVerb("bot-create", ["--from", "https://example.test/coach.json"], { client })
  expect(readFileSync(join(botHome("coach"), "SOUL.md"), "utf8")).toBe(
    `${soul.replace("## Boundaries\n\n", "## Boundaries\n\n- I ask before merging, publishing, deleting, or messaging anyone else.\n")}\n`,
  )
  expect(sent.at(-1)?.[1]).toContain("SOUL.md already says what you are for")

  await invokeVerb("bot-create", ["--from", "https://example.test/old.json"], { client })
  const old = readFileSync(join(botHome("old"), "SOUL.md"), "utf8")
  expect(old).toContain("## What I am for\n\nWatch my pull requests.")
  expect(old).toContain("## How I talk\n\n- Short, conclusion first.")
  expect(old).toContain("## Boundaries\n\n- I ask before merging, publishing, deleting, or messaging anyone else.")
})

it("a package's routines deliver into the bot's chat, and a missing requirement stops the install before anything is made", async () => {
  const calls: [string, Record<string, unknown>][] = []
  const rpc = {
    request: async (name: string, payload: Record<string, unknown>) => {
      calls.push([name, payload])
      if (name === "task.list") return { tasks: [] }
      if (name === "task.openDir") return { taskId: "T-1" }
      if (name === "automation.create") return { automation: { id: `R-${calls.length}` } }
      return {}
    },
  } as unknown as DaemonRpc
  const pkg = {
    name: "Desk",
    id: "desk",
    prompt: "Review what waits on me.",
    routines: [
      { name: "Queue", schedule: "*/15 * * * *", prompt: "Look at the review queue.", precheck: "test -f queue" },
      {
        name: "CI",
        events: ["ci_failed", "ci_failed"],
        eventFilter: { branch: "main" },
        prompt: "Say what broke.",
        precheck: "./ci-state",
        fireOn: "break",
      },
    ],
    requires: { connectors: ["github"], mods: ["issues"], cli: ["osv-scanner"] },
  }
  botDeps.read = async (src) => JSON.stringify(src.endsWith("old.json") ? { name: "Old", id: "old", prompt: "P" } : pkg)
  botDeps.has = {
    connector: (id) => id === "github",
    mod: () => false,
    cli: () => false,
  }
  const refused = (await invokeVerb("bot-create", ["--from", "https://example.test/desk.json"], { client: rpc }).catch(
    (err: unknown) => err,
  )) as Error & { code?: string }
  expect(refused).toMatchObject({ code: "BOT_REQUIREMENTS_MISSING" })
  expect(refused.message).toContain("`rove mod install issues`")
  expect(refused.message).toContain("`osv-scanner` is not on PATH")
  expect(refused.message).not.toContain("GitHub")
  expect(getBot("desk")).toBeNull()

  botDeps.has = { connector: () => true, mod: () => true, cli: () => true }
  const made = await invokeVerb("bot-create", ["--from", "https://example.test/desk.json"], { client: rpc })
  expect(made).toMatchObject({
    routines: [
      { name: "Desk: Queue", schedule: "*/15 * * * *" },
      { name: "Desk: CI", events: ["ci_failed"] },
    ],
  })
  expect(calls.filter(([n, p]) => n === "automation.create" && p.target).map(([, p]) => p)).toEqual([
    {
      name: "Desk: Queue",
      prompt: "Look at the review queue.",
      schedule: "*/15 * * * *",
      workDir: botHome("desk"),
      precheck: { command: "test -f queue", timeoutSeconds: 120 },
      target: { kind: "existing-tab", taskId: "T-1", tabId: "tab-1" },
    },
    {
      name: "Desk: CI",
      prompt: "Say what broke.",
      workDir: botHome("desk"),
      eventTriggers: [{ kind: "ci_failed", filter: { branch: "main" } }],
      precheck: { command: "./ci-state", timeoutSeconds: 120, fireOn: "break" },
      target: { kind: "existing-tab", taskId: "T-1", tabId: "tab-1" },
    },
  ])

  calls.length = 0
  expect(
    await invokeVerb("bot-create", ["--from", "https://example.test/old.json"], { client: rpc }),
  ).not.toHaveProperty("routines")
  expect(calls.some(([n, p]) => n === "automation.create" && p.target)).toBe(false)
})

it("a package with a malformed routine or requirement is refused", async () => {
  for (const bad of [
    { routines: [{ name: "x", schedule: "every day", prompt: "p" }] },
    { routines: [{ name: "x", prompt: "p" }] },
    { routines: [{ name: "x", events: ["push"], prompt: "p" }] },
    { routines: [{ name: "x", schedule: "0 9 * * *", eventFilter: { branch: "main" }, prompt: "p" }] },
    { routines: [{ name: "x", events: ["local"], prompt: "p", precheck: "true", fireOn: "sometimes" }] },
    { routines: [{ name: "x", events: ["local"], prompt: "p", fireOn: "change" }] },
    { requires: { connectors: ["slack"] } },
    { requires: { cli: ["rm -rf /"] } },
  ]) {
    botDeps.read = async () => JSON.stringify({ name: "B", id: "b", prompt: "p", ...bad })
    await expect(invokeVerb("bot-create", ["--from", "https://example.test/b.json"], { client })).rejects.toMatchObject(
      {
        code: "BAD_BOT_PACKAGE",
      },
    )
  }
})

it("a bot nobody gave a face gets one no other bot wears; the Rove bot keeps its own", async () => {
  for (const name of ["One", "Two", "Three"]) await invokeVerb("bot-create", ["--name", name], { client })
  await invokeVerb("bot-create", ["--template", "rove"], { client })
  const looks = ["one", "two", "three"].map((id) => getBot(id)?.look)
  expect(looks.every((look) => look?.shape && look.color)).toBe(true)
  expect(new Set(looks.map((look) => look?.shape)).size).toBe(3)
  expect(new Set(looks.map((look) => look?.color)).size).toBe(3)
  expect(getBot("rove")?.look).toBeUndefined()
})

it("a part that does not exist is refused with the ones that do, and nothing is made or changed", async () => {
  const make = (look: string) => invokeVerb("bot-create", ["--name", "Scout", "--look", look], { client })
  await expect(make('{"shape":"clowd"}')).rejects.toMatchObject({
    code: "BAD_BOT",
    message: expect.stringContaining("circle, pebble, squircle"),
  })
  await expect(make('{"acc":["glasses","monocle"]}')).rejects.toThrow(/"monocle".*headphones/)
  await expect(make('{"color":"teal"}')).rejects.toThrow(/"teal".*#rrggbb/)
  await expect(make('{"hat":"cap"}')).rejects.toThrow(/"hat".*shape/)
  expect(getBot("scout")).toBeNull()
  await make('{"shape":"cloud","color":"#123ABC"}')
  await expect(invokeVerb("bot-look", ["--id", "scout", "--look", '{"shape":"clowd"}'], { client })).rejects.toThrow(
    /circle, pebble, squircle/,
  )
  expect(getBot("scout")?.look).toEqual({ shape: "cloud", color: "#123ABC" })
})

it("bot-look lists the parts and what each bot wears, and changes one bot's face", async () => {
  createBot({ name: "Scout", look: { hair: "bun" } })
  expect(await invokeVerb("bot-look", [], { client })).toEqual({
    parts: LOOK_PARTS,
    bots: [{ id: "scout", name: "Scout", look: { hair: "bun" } }],
  })
  await invokeVerb("bot-look", ["--id", "scout", "--look", '{"color":"#3fa860","face":"shy"}'], { client })
  expect(getBot("scout")?.look).toEqual({ color: "#3fa860", face: "shy" })
  for (const args of [
    ["--id", "scout"],
    ["--look", "{}"],
  ])
    await expect(invokeVerb("bot-look", args, { client })).rejects.toMatchObject({ code: "MISSING_FLAG" })
  for (const id of ["nobody", "rove"])
    await expect(invokeVerb("bot-look", ["--id", id, "--look", "{}"], { client })).rejects.toMatchObject({
      code: "BAD_BOT",
    })
})

it("a face saved with parts no longer offered is still read, and survives other changes to the bot", () => {
  const look = { hair: "mohawk-2024", color: "#010203", acc: ["monocle"] }
  mkdirSync(botHome("old"), { recursive: true })
  writeFileSync(join(botHome("old"), "bot.json"), JSON.stringify({ id: "old", name: "Old", look }))
  expect(getBot("old")?.look).toEqual(look)
  expect(updateBot("old", { model: "opus" }).look).toEqual(look)
})

it("a package's own face is used; one with unknown parts installs with an automatic face; --look wins", async () => {
  const install = async (id: string, look: unknown, ...more: string[]) => {
    botDeps.read = async () => JSON.stringify({ name: id, id, prompt: "p", look })
    await invokeVerb("bot-create", ["--from", "https://example.test/p.json", ...more], { client })
    return getBot(id)?.look
  }
  expect(await install("own", { hair: "curly", acc: ["star"] })).toEqual({ hair: "curly", acc: ["star"] })
  expect(await install("newer", { hair: "from-the-future" })).toMatchObject({ shape: "circle" })
  expect(await install("told", { hair: "curly" }, "--look", '{"hair":"side"}')).toEqual({ hair: "side" })
})

it("a bot made with a gate wears what its card showed: the owner's change, else the look it was raised with", async () => {
  createBot({ name: "Maker" })
  updateBot("maker", { taskId: "T-MAKER" })
  botDeps.self = async () => ({ taskId: "T-MAKER" })
  const gate = (id: string, answer: object) => ({
    id,
    taskId: "T-MAKER",
    status: "answered",
    look: { hair: "bob" },
    answer: { option: "create", by: "bridge", ...answer },
  })
  const gated = {
    request: async (name: string) =>
      name === "gate.list"
        ? { gates: [gate("g-1", {}), gate("g-2", { look: { hair: "twin" } })] }
        : name === "task.list"
          ? { tasks: [] }
          : name === "task.openDir"
            ? { taskId: "T-2" }
            : {},
  } as unknown as DaemonRpc
  const make = (name: string, id: string) =>
    invokeVerb("bot-create", ["--name", name, "--gate", id, "--look", '{"hair":"hawk"}'], { client: gated })
  await make("Kept", "g-1")
  await make("Changed", "g-2")
  expect(getBot("kept")?.look).toEqual({ hair: "bob" })
  expect(getBot("changed")?.look).toEqual({ hair: "twin" })
  botDeps.self = async () => null
  await make("Shell", "g-2")
  expect(getBot("shell")?.look).toEqual({ hair: "twin" })
})
