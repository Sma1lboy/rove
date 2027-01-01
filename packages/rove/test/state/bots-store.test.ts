import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { LOOK_PARTS } from "@sma1lboy/rove-core/bots/look.ts"
import {
  botHome,
  createBot,
  getBot,
  installBotSkill,
  listBots,
  refreshBotRules,
  updateBot,
} from "@sma1lboy/rove-core/bots/store.ts"
import { BOT_REACTIONS } from "@sma1lboy/rove-core/cards/react.ts"
import { afterEach, describe, expect, it } from "vitest"

const PACKAGE_ROOT = new URL("../..", import.meta.url).pathname

function client(h: string, patch: string): Promise<number | null> {
  const code = `const { updateBot } = await import("@sma1lboy/rove-core/bots/store.ts")
for (let i = 1; i <= 200; i++) updateBot("b", ${patch}, ${JSON.stringify(h)})`
  return new Promise((done) => spawn("bun", ["-e", code], { cwd: PACKAGE_ROOT, stdio: "inherit" }).on("close", done))
}

const homes: string[] = []
function home(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-bots-"))
  homes.push(dir)
  return dir
}

afterEach(() => {
  while (homes.length) rmSync(homes.pop()!, { recursive: true, force: true })
})

describe("bot store", () => {
  it("keeps both clients' changes when processes update one bot at once, and the owner's line beats the bot's", async () => {
    const h = home()
    createBot({ name: "b" }, h)
    const codes = await Promise.all([
      client(h, "{ model: `m${i}` }"),
      client(h, "{ look: { color: `#${String(i).padStart(6, '0')}` } }"),
      client(h, "{ describe: { description: `auto ${i}`, descriptionSource: 'auto' } }"),
      client(h, "i === 100 ? { describe: { description: 'mine', descriptionSource: 'manual' } } : {}"),
    ])
    expect(codes).toEqual([0, 0, 0, 0])
    const bot = getBot("b", h)
    expect(bot).toMatchObject({ description: "mine", descriptionSource: "manual" })
    expect([bot?.model, bot?.look?.color]).toEqual(["m200", "#000200"])
  }, 30_000)

  it("creates a home an engine can start in, and lists the bot", () => {
    const h = home()
    const bot = createBot({ name: "Rove Butler" }, h)
    expect(bot.id).toBe("rove-butler")
    for (const file of ["AGENTS.md", "CLAUDE.md", "SOUL.md", "MEMORY.md", "bot.json"])
      expect(existsSync(join(botHome(bot.id, h), file))).toBe(true)
    expect(readFileSync(join(botHome(bot.id, h), "AGENTS.md"), "utf8")).toContain("SOUL.md")
    for (const root of [".claude", ".agents"])
      expect(existsSync(join(botHome(bot.id, h), root, "skills", "rove", "SKILL.md"))).toBe(true)
    expect(listBots(h).map((b) => b.id)).toEqual(["rove-butler"])
  })

  it("a new bot finds every file its rules tell it to look into first", () => {
    const h = home()
    const dir = botHome(createBot({ name: "Star" }, h).id, h)
    const [check = ""] = readFileSync(join(dir, "AGENTS.md"), "utf8").match(/^Check first:[\s\S]*?\n\n/m) ?? []
    const named = [...check.matchAll(/`([\w.]+\.(?:json|md))`/g)].map(([, file = ""]) => file)
    expect(named).toContain("chats.json")
    expect(named.filter((file) => !existsSync(join(dir, file)))).toEqual([])
  })

  it("has a new bot ask about its purpose without opening its file or giving the path", () => {
    const h = home()
    const bot = createBot({ name: "Desk" }, h)
    const rules = readFileSync(join(botHome(bot.id, h), "AGENTS.md"), "utf8")
    const step = rules
      .slice(rules.indexOf("## Setting yourself up"), rules.indexOf("## What the owner sees"))
      .replace(/\s+/g, " ")
    expect(step).toContain('"Looks right"')
    expect(step).not.toContain("beside the chat")
    expect(step).toContain("Do not open the file or give its path")
    expect(step).not.toContain("panel-show")
  })

  it("brings an old bot's AGENTS.md up to date and keeps what was there", () => {
    const h = home()
    const bot = createBot({ name: "Butler" }, h)
    const path = join(botHome(bot.id, h), "AGENTS.md")
    const fresh = readFileSync(path, "utf8")
    expect(fresh).not.toContain("rove api panel-show --view browser --url")
    expect(fresh).toContain("show that page itself, never a copy of it")
    expect(fresh).toContain("rove api web nav <url>")
    expect(fresh).not.toContain("neither is what they mean")
    expect(fresh).toContain("rove lark status")
    expect(fresh).toContain("end your turn with exactly `[quiet]`")
    refreshBotRules(bot, "rove", h)
    expect(existsSync(`${path}.prev`)).toBe(false)
    writeFileSync(path, "old rules")
    refreshBotRules(bot, "rove", h)
    expect(readFileSync(path, "utf8")).toBe(fresh)
    expect(readFileSync(`${path}.prev`, "utf8")).toBe("old rules")
  })

  it("tells a bot how to react, and teaches an existing bot on refresh", () => {
    const h = home()
    const bot = createBot({ name: "Butler" }, h)
    const path = join(botHome(bot.id, h), "AGENTS.md")
    const fresh = readFileSync(path, "utf8")
    const section = fresh.slice(fresh.indexOf("## Reactions"), fresh.indexOf("## Connectors"))
    for (const emoji of BOT_REACTIONS) expect(section).toContain(emoji)
    expect(section).toContain("`[react 👌 k3f]`")
    writeFileSync(path, "rules from before reactions")
    refreshBotRules(bot, "rove", h)
    expect(readFileSync(path, "utf8")).toBe(fresh)
    expect(readFileSync(`${path}.prev`, "utf8")).toBe("rules from before reactions")
  })

  it("puts the make-bot skill in every bot's home, points AGENTS.md at it, and rewrites both for an old bot", () => {
    const h = home()
    const bot = createBot({ name: "Butler" }, h)
    const dir = botHome(bot.id, h)
    const skill = join(dir, ".claude", "skills", "make-bot", "SKILL.md")
    const text = readFileSync(skill, "utf8")
    expect(text).toMatch(/^---\nname: make-bot\ndescription: /)
    for (const [key, values] of Object.entries(LOOK_PARTS)) {
      expect(text).toContain(`- \`${key}\``)
      for (const value of values) expect(text).toContain(value)
    }
    expect(text).toContain("rove api bot-create --name")
    expect(text).toContain("--gate g-N")
    expect(readFileSync(join(dir, ".agents", "skills", "make-bot", "SKILL.md"), "utf8")).toBe(text)
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain(".claude/skills/make-bot/SKILL.md")

    const rules = readFileSync(join(dir, "AGENTS.md"), "utf8")
    writeBotFile(bot.id, "SOUL.md", "# Who I am\n\nI am Butler, the owner's own words.\n", h)
    writeBotFile(bot.id, "MEMORY.md", "- a fact\n", h)

    for (const root of [".claude", ".agents"])
      writeFileSync(join(dir, root, "skills", "make-bot", "SKILL.md"), "old skill")
    writeFileSync(join(dir, "AGENTS.md"), "rules from before bots could make bots")
    installBotSkill(bot.id, h)
    refreshBotRules(bot, "rove", h)
    expect(readFileSync(skill, "utf8")).toBe(text)
    expect(readFileSync(join(dir, ".agents", "skills", "make-bot", "SKILL.md"), "utf8")).toBe(text)
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toBe(rules)
    expect(readBotFile(bot.id, "SOUL.md", h)).toBe("# Who I am\n\nI am Butler, the owner's own words.\n")
    expect(readBotFile(bot.id, "MEMORY.md", h)).toBe("- a fact\n")
  })

  it("puts the chat-cards skill in every bot's home with each card's fence and fields, and AGENTS.md points at it", () => {
    const h = home()
    const bot = createBot({ name: "Butler" }, h)
    const dir = botHome(bot.id, h)
    const skill = join(dir, ".claude", "skills", "chat-cards", "SKILL.md")
    const text = readFileSync(skill, "utf8")
    expect(text).toMatch(/^---\nname: chat-cards\ndescription: /)
    for (const kind of ["chart", "steps", "draft", "location", "diagram"])
      expect(text).toContain(`\`\`\`rove-${kind}\n{`)
    expect(text).toContain("```rove-widget\n<rove-title>")
    expect(text).toContain("`rows` (required)")
    expect(readFileSync(join(dir, ".agents", "skills", "chat-cards", "SKILL.md"), "utf8")).toBe(text)

    writeFileSync(skill, "old skill")
    writeFileSync(join(dir, "AGENTS.md"), "rules from before cards")
    installBotSkill(bot.id, h)
    refreshBotRules(bot, "rove", h)
    expect(readFileSync(skill, "utf8")).toBe(text)
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain(".claude/skills/chat-cards/SKILL.md")
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain("A procedure the owner follows one step at a time")
  })

  it("writes a whole SOUL.md when one is given, keeps the ask-first rule, and remembers which bot and gate made it", () => {
    const h = home()
    const bot = createBot({ name: "Scout", soul: "# Who I am\n\nI am Scout.", madeBy: { bot: "rove", gate: "g-3" } }, h)
    expect(readBotFile(bot.id, "SOUL.md", h)).toBe(
      "# Who I am\n\nI am Scout.\n\n## Boundaries\n\n- I ask before merging, publishing, deleting, or messaging anyone else.\n",
    )
    expect(getBot(bot.id, h)?.madeBy).toEqual({ bot: "rove", gate: "g-3" })
  })

  it("gives a name with no ASCII letters a generated id, and refuses a taken one", () => {
    const h = home()
    expect(createBot({ name: "管家" }, h).id).toMatch(/^bot-[0-9a-f]{6}$/)
    createBot({ name: "x", id: "life" }, h)
    expect(() => createBot({ name: "y", id: "life" }, h)).toThrow(/already exists/)
    expect(() => createBot({ name: "z", id: "../up" }, h)).toThrow(/bad bot id/)
  })

  it("keeps the owner's SOUL.md when edited, and only serves the two bot files", () => {
    const h = home()
    const { id } = createBot({ name: "a" }, h)
    writeBotFile(id, "SOUL.md", "terse", h)
    expect(readBotFile(id, "SOUL.md", h)).toBe("terse")
    expect(() => readBotFile(id, "bot.json", h)).toThrow(/not a bot file/)
    expect(() => writeBotFile(id, "../../x", "", h)).toThrow(/not a bot file/)
  })

  it("pauses, resumes and forgets a session without losing the rest of the record", () => {
    const h = home()
    const { id } = createBot({ name: "a", engine: "codex" }, h)
    updateBot(id, { paused: true, taskId: "T1" }, h)
    expect(getBot(id, h)).toMatchObject({ paused: true, taskId: "T1", engine: "codex" })
    const next = updateBot(id, { paused: false, taskId: null }, h)
    expect(next.paused).toBeUndefined()
    expect(next.taskId).toBeUndefined()
    expect(next.engine).toBe("codex")
  })

  it("lets ownership alone decide WeChat and Lark, whatever an old record says is off", () => {
    const h = home()
    const bot = createBot({ name: "Butler" }, h)
    const record = join(botHome(bot.id, h), "bot.json")
    writeFileSync(record, JSON.stringify({ ...bot, off: ["weixin", "lark", "github"] }))
    expect(getBot(bot.id, h)?.off).toEqual(["github"])
    refreshBotRules(getBot(bot.id, h)!, "rove", h)
    expect(readFileSync(join(botHome(bot.id, h), "AGENTS.md"), "utf8")).toContain("turned these off for you: GitHub.")
  })

  it("skips a directory whose record is unreadable", () => {
    const h = home()
    const { id } = createBot({ name: "a" }, h)
    writeFileSync(join(botHome(id, h), "bot.json"), "{")
    expect(listBots(h)).toEqual([])
  })
})
