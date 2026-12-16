import { mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"
import { type AlignFinding, measureAlignment, measureIconInk, measureOverflow, measureRowInk } from "./web-align-page.ts"

const WEB = resolve(import.meta.dirname, "../../rove-web")
const AUDIT = process.argv.includes("--audit")
const OUT = resolve(process.env.ROVE_ALIGN_DIR ?? join(WEB, "../../.scratch/web-align"))
const STEP_MS = 5_000

const SIZES = {
  1440: { width: 1440, height: 900 },
  1280: { width: 1280, height: 800 },
  760: { width: 760, height: 900 },
  390: { width: 390, height: 844 },
  320: { width: 320, height: 640 },
} as const
type Size = keyof typeof SIZES

interface Scene {
  readonly name: string
  readonly steps: readonly string[]
  readonly phone?: readonly string[] | null
}
const SCENES: readonly Scene[] = [
  { name: "home", steps: [] },
  { name: "archive", steps: ["payments-api", "Archived 1"] },
  { name: "archive-active", steps: ["payments-api", "Select"] },
  { name: "bot-chat", steps: ["Alfred"] },
  { name: "bot-message-menu", steps: ["Alfred", "menu:Confirm item 1."] },
  { name: "bot-panel", steps: ["Alfred", "Bot"] },
  { name: "bot-panel-context", steps: ["Alfred", "Bot", "24% used"] },
  { name: "bot-panel-stopped", steps: ["Alfred", "Bot", "1 more stopped"] },
  { name: "panel-context", steps: ["Alfred", "Context"], phone: null },
  { name: "memory-append", steps: ["Alfred", "Bot", "Edit MEMORY.md"] },
  { name: "memory-filter", steps: ["Alfred", "Bot", "Expand MEMORY.md"] },
  { name: "panel-files", steps: ["Alfred", "Files"], phone: null },
  {
    name: "panel-files-background",
    steps: ["Alfred", "Files", "bun run dev --port 5173 --host 0.0.0.0"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "bun run dev --port 5173 --host 0.0.0.0"],
  },
  { name: "session-overlap", steps: ["Fix flaky refund webhook test", "Diff"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Diff"] },
  { name: "panel-diff", steps: ["Alfred", "Diff"], phone: null },
  { name: "bot-file-draft", steps: ["Alfred", "Bot", "Edit MEMORY.md"] },
  { name: "panel-browser", steps: ["Alfred", "Browser"], phone: null },
  { name: "engine-menu", steps: ["Alfred", "Claude · Engine default"], phone: null },
  { name: "session-recap", steps: ["payments-api"], phone: ["View all sessions"] },
  { name: "fork-composer", steps: ["menu:Verify refund webhook signatures", "Fork into a new worktree"] },
  { name: "run-again", steps: ["menu:Verify refund webhook signatures", "Run again"] },
  { name: "retry-edited", steps: ["menu:Verify refund webhook signatures", "More", "Retry with edited prompt…"] },
  { name: "resume-handoff", steps: ["menu:Verify refund webhook signatures", "Continue in another engine…"] },
  { name: "handoff", steps: ["menu:Fix flaky refund webhook test", "Continue in another engine…"] },
  { name: "session-setup", steps: ["Prepare payment retries"] },
  { name: "session-opening", steps: ["Add retry backoff"] },
  { name: "session-terminal", steps: ["Add pagination to invoices"] },
  {
    name: "session-chat",
    steps: ["Fix flaky refund webhook test", "Chat"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Chat"],
  },
  {
    name: "session-chat-open",
    steps: ["Fix flaky refund webhook test", "Chat", "3 tool calls"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Chat", "3 tool calls"],
  },
  { name: "routine-tab", steps: ["Routines", "Friday week review"] },
  { name: "routine-tab-open", steps: ["Routines", "Friday week review", "run:tab-2"] },
  { name: "new-folder", steps: ["Choose folder"], phone: null },
  { name: "new-engine", steps: ["Claude"], phone: null },
  { name: "new-advanced", steps: [] },
  { name: "new-mode", steps: ["Advanced", "Default"], phone: null },
  { name: "new-error", steps: [] },
  { name: "kanban", steps: ["Kanban"], phone: ["Mods", "Kanban"] },
  { name: "routines", steps: ["Routines"] },
  { name: "routine-edit", steps: ["Routines", "docs link check", "Edit"], phone: ["Routines", "docs link check", "More actions", "Edit routine"] },
  { name: "routine-delivery", steps: ["Routines", "Morning brief: PRs, CI, inbox", "Routine-owned standing session"] },
  { name: "bot-routine-open", steps: ["Alfred", "Bot", "Morning brief: PRs, CI, inbox"] },
  { name: "bot-new-routine", steps: ["Alfred", "Bot", "New routine"] },
  { name: "connectors", steps: ["Connectors"] },
  { name: "routine-no-runs", steps: ["Routines", "Morning brief: PRs, CI, inbox"] },
  { name: "issues", steps: ["Issues"], phone: ["Mods", "Issues"] },
  { name: "mod-menu", steps: ["Dispatch", "Repo default"], phone: ["Mods", "Dispatch", "Repo default"] },
  { name: "mods", steps: ["Mods"] },
  { name: "inbox", steps: ["Inbox 9"] },
  { name: "inbox-bot", steps: ["6 waiting on you"] },
  { name: "bots", steps: ["Bots"] },
  { name: "bot-group-new", steps: ["Bots", "New group"] },
  { name: "bot-group-chat", steps: ["Bots", "Groups", "Release planning"] },
  { name: "bot-group-mention", steps: ["Bots", "Groups", "Release planning", "Mention a bot"] },
  { name: "bot-group-invite", steps: ["Alfred", "Add to group"] },
  { name: "bot-group-rail", steps: ["Release planning"] },
  { name: "bot-group-rail-new", steps: ["Collapse Bots", "New group", "Alfred", "Yuzu", "Start chat"] },
  { name: "bot-group-details", steps: ["Release planning", "Group actions", "Group info"] },
  { name: "bot-group-say", steps: ["Release planning"] },
  { name: "bot-group-new-bot-return", steps: ["Bots", "New group", "Make a new bot", "Cancel"] },
  { name: "bot-group-dissolve", steps: ["Release planning", "Group actions", "Dissolve group", "Dissolve"] },
  { name: "bot-unread", steps: ["Alfred"] },
  { name: "add-bot", steps: ["Add bot"] },
  { name: "group-sort", steps: ["Group and sort"] },
  { name: "computers", steps: ["Switch computer or pair another"] },
  ...["General", "Appearance", "Notifications", "Keybindings", "Voice", "About"].map(
    (tab) => ({ name: `settings-${tab.toLowerCase().replace(/\W+/g, "-")}`, steps: ["Settings", tab] }),
  ),
]

async function click(page: Page, label: string): Promise<void> {
  if (label.startsWith("menu:")) {
    await page.getByText(label.slice(5), {exact:true}).first().click({button:"right",timeout: STEP_MS})
    return
  }
  if (label.startsWith("run:")) {
    const tabId = label.slice(4)
    await page.locator("[data-run-link]").filter({ hasText: tabId }).click({ timeout: STEP_MS })
    await page.waitForFunction((tab) => {
      const selected = JSON.parse(localStorage.getItem("rove.web.selection") ?? "{}")
      return selected.taskId === "B-ALFRED" && selected.tabId === tab
    }, tabId, { timeout: STEP_MS })
    return
  }
  const exact = { name: label, exact: true }
  const tries = [
    page.getByRole("button", exact),
    page.getByRole("tab", exact),
    page.getByRole("button", { name: label }),
    page.getByText(label, { exact: true }),
  ]
  const any = tries.reduce((all, one) => all.or(one))
  await any.filter({ visible: true }).first().waitFor({ timeout: STEP_MS })
  for (const target of tries) {
    const hit = target.filter({ visible: true }).first()
    if (!(await hit.count())) continue
    await hit.click({ timeout: STEP_MS })
    await page.waitForTimeout(350)
    return
  }
  throw new Error(`nothing to press named ${label}`)
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready)
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
  })
  await page.waitForTimeout(250)
}

async function checkBotComposition(page: Page): Promise<void> {
  const file = page.locator('[data-tp-part="bot-file"]').filter({ hasText: "MEMORY.md" })
  const draft = "每周发送中文周报"
  for (const action of ["Edit MEMORY.md", "Have the bot change MEMORY.md"]) {
    await file.getByRole("button", { name: action, exact: true }).click({ timeout: STEP_MS })
    const field = file.getByRole("textbox")
    await field.fill(draft, { timeout: STEP_MS })
    for (const key of [
      { key: "Enter", ctrlKey: true, isComposing: true },
      { key: "Enter", metaKey: true, keyCode: 229 },
      { key: "Escape", isComposing: true },
      { key: "Escape", keyCode: 229 },
    ]) {
      await field.dispatchEvent("keydown", key, { timeout: STEP_MS })
      if (await field.inputValue({ timeout: STEP_MS }) !== draft) throw new Error("Lost the composing bot draft")
    }
    await file.getByRole("button", { name: "Cancel", exact: true }).click({ timeout: STEP_MS })
  }
}

async function annotate(page: Page, findings: readonly AlignFinding[]): Promise<void> {
  await page.evaluate((list) => {
    const layer = document.createElement("div")
    layer.id = "align-marks"
    layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none"
    list.forEach((f, i) => {
      for (const b of [f.a, f.b]) {
        const d = document.createElement("div")
        d.style.cssText = `position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;outline:1px solid #e0006a`
        d.innerHTML = `<span style="position:absolute;right:100%;top:0;font:9px/1 monospace;background:#e0006a;color:#fff;padding:1px">${i + 1}</span>`
        layer.append(d)
      }
    })
    document.body.append(layer)
  }, findings)
}

const server = process.env.ROVE_ALIGN_URL ? null : Bun.spawn(["bunx", "vite", "dev"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let origin = ""
if (server) {
  const decoder = new TextDecoder()
  let seen = ""
  for await (const chunk of server.stdout) {
    seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
    origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
    if (origin) break
  }
  if (!origin) throw new Error(`vite did not start:\n${seen}`)
}
const URL = process.env.ROVE_ALIGN_URL ?? `${origin}/demo.html?bots`

const KNOWN_ON_MAIN_ONLY_SHRINKS: readonly { has: string; why: string }[] = []

const sizes: readonly Size[] = AUDIT ? [1440, 1280, 760, 390, 320] : [1440, 390]
const schemes = AUDIT ? (["light", "dark"] as const) : (["light"] as const)
const report: { scene: string; size: Size; scheme: string; shot: string; findings: AlignFinding[] }[] = []
const unreached: string[] = []
await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()
const jobs = sizes.flatMap((size) => schemes.flatMap((scheme) => SCENES.map((scene) => ({ size, scheme, scene }))))

async function run({ size, scheme, scene }: (typeof jobs)[number]): Promise<void> {
  const steps = size <= 390 && scene.phone !== undefined ? scene.phone : scene.steps
  if (!steps) return
  const id = `${scene.name}-${size}-${scheme}`
  const context = await browser.newContext({
    viewport: SIZES[size],
    colorScheme: scheme,
    hasTouch: size <= 390,
    reducedMotion: "reduce",
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    const fixture = scene.name === "session-recap" ? "&recap" : scene.name === "bot-unread" ? "&unread" : ""
    await page.goto(URL + fixture)
    await page.getByText("payments-api").first().waitFor()
    try {
      if (scene.name === "session-recap" && size <= 390) {
        await page.getByText("payments-api", { exact: true }).first().click({ button: "right", timeout: STEP_MS })
      }
      for (const step of steps) await click(page, step)
      if (scene.name === "bot-group-invite") {
        const dialog = page.getByRole("dialog", { name: "New group" })
        await dialog.getByText("Choose 2–6 bots.").waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "bot-group-rail") {
        await page.locator("[data-group-title]").getByText("2 bots", { exact: true }).waitFor({ timeout: STEP_MS })
        const backs = await page.getByRole("button", { name: /^(Back to the list|Groups|Sessions)$/ }).filter({ visible: true }).count()
        if (backs !== (size < 600 ? 1 : 0)) throw new Error(`group shows ${backs} back buttons`)
      }
      if (scene.name === "bot-group-details") {
        const members = page.locator("[data-group-members]")
        await members.locator("[data-member-mention]").first().waitFor({ timeout: STEP_MS })
        await members.locator("[data-owner-face]").waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "bot-chat") {
        const lefts = await page.evaluate(() =>
          ["Nightly build 41", "Noted: build 41"].map((text) => {
            const entry = [...document.querySelectorAll("[data-tp-part=entry]")].find((e) => e.textContent?.includes(text))
            return entry?.querySelector("[data-tp-part=entry-text]")?.getBoundingClientRect().left ?? null
          }),
        )
        if (lefts[0] === null || lefts[0] !== lefts[1])
          throw new Error(`an External message is not in the bot's column: ${JSON.stringify(lefts)}`)
      }
      if (scene.name === "bot-group-say") {
        const box = page.getByPlaceholder("Message the group or @mention a bot")
        await box.fill("Any blockers?", { timeout: STEP_MS })
        await box.press("Enter", { timeout: STEP_MS })
        await page.locator('[data-msg="2.1"]').waitFor({ timeout: STEP_MS })
        if (await page.getByText(/Nothing to add|No bot had anything/).count()) throw new Error("quiet bots are listed again")
        if (await page.locator('[data-tp-part="group-discuss"], [data-group-plan]').count()) throw new Error("rounds UI is back")
      }
      if (scene.name === "bot-group-new-bot-return") {
        await page.getByRole("dialog", { name: "New group" }).getByRole("textbox").waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "bot-group-rail-new") {
        await page.getByRole("heading", { name: "Alfred · Yuzu" }).waitFor({ timeout: STEP_MS })
        const folded = await page.evaluate(() => localStorage.getItem("rove.collapsedProjects") ?? "[]")
        if (folded.includes("~bots")) throw new Error("Bots stayed collapsed")
      }
      if (scene.name === "bot-group-dissolve") {
        await page.getByText("Start a group with two or more bots.").waitFor({ timeout: STEP_MS })
        if (await page.locator("[data-group-row]").count()) throw new Error("dissolved group still in the sidebar")
      }
      if (scene.name === "bot-group-mention") {
        const menu = page.locator('[data-tp-part="composer-picker"]')
        await menu.getByRole("button", { name: /Yuzu.*@Yuzu/ }).click({ timeout: STEP_MS })
        if (await menu.count()) throw new Error("picking a member kept the menu open")
        const sent = await page.getByPlaceholder("Message the group or @mention a bot").inputValue()
        if (sent.includes("@Yuzu")) throw new Error("the pick stayed raw text instead of a badge")
      }
      if (scene.name === "bot-new-routine") {
        const composer = page.getByRole("dialog", { name: "New routine" })
        await composer.getByText("Alfred", { exact: true }).waitFor({ timeout: STEP_MS })
        await composer.getByRole("button", { name: "Cancel" }).click({ trial: true, timeout: STEP_MS })
        if ((await composer.locator("input").nth(1).inputValue({ timeout: STEP_MS })) !== "tab-1") throw new Error("Expected Alfred's engine tab")
      }
      if (scene.name === "routine-edit") {
        const editor = page.getByRole("dialog", { name: "Edit routine" })
        const prompt = editor.locator("textarea")
        if (!(await prompt.inputValue({ timeout: STEP_MS })).startsWith("Run the docs link check")) throw new Error("Editor lost the prompt")
        const typed = "Check the docs links.\nList the broken ones."
        await prompt.fill(typed, { timeout: STEP_MS })
        await editor.getByRole("button", { name: "Save" }).click({ timeout: STEP_MS })
        await editor.waitFor({ state: "hidden", timeout: STEP_MS })
        await page.waitForFunction((text) => {
          const saved = Reflect.get(window, "__roveDemo").answer("routine.list").automations.find((row: { id: string }) => row.id === "r-skip")
          return saved.prompt === text && saved.schedule === "0 9 * * MON-FRI"
        }, typed, { timeout: STEP_MS })
        for (const step of steps.slice(size <= 390 ? 1 : 2)) await click(page, step)
      }
      if (scene.name === "routine-delivery") {
        await page.waitForFunction(() => JSON.parse(localStorage.getItem("rove.web.selection") ?? "{}").taskId === "B-ALFRED", null, { timeout: STEP_MS })
      }
      if (scene.name === "bot-routine-open") {
        const name = "Morning brief: PRs, CI, inbox"
        if (size <= 390) await page.locator("[data-routine-sheet]").waitFor({ timeout: STEP_MS })
        else await page.getByRole("heading", { level: 2, name }).waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "archive-active") {
        const archive = page.getByRole("button", { name: /^Archive \d+ session/ })
        if (await archive.count()) throw new Error("archive action before selection")
        await page.getByRole("checkbox", { name: "Update invoice labels" }).check({ timeout: STEP_MS })
        await page.getByRole("button", { name: "Archive 1 session" }).waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "resume-handoff") {
        await page.locator("form textarea[data-field=message]").waitFor({timeout:STEP_MS})
        if (size <= 390) await page.locator("main:visible button:visible").first().click({timeout:STEP_MS})
        else await click(page, "Add pagination to invoices")
        await page.getByText("Resume handoff",{exact:true}).waitFor({timeout:STEP_MS})
      }
      if (scene.name === "bot-file-draft") {
        const field = page.getByRole("textbox", { name: "MEMORY.md", exact: true })
        const draft = `${await field.inputValue({ timeout: STEP_MS })}\n- Quiet hours start at nine.`
        await field.fill(draft, { timeout: STEP_MS })
        if (size <= 390) await page.mouse.click(8, 8)
        else await page.getByRole("button", { name: "Close", exact: true }).last().click({ timeout: STEP_MS })
        await field.waitFor({ state: "detached", timeout: STEP_MS })
        await click(page, "Bot")
        await field.scrollIntoViewIfNeeded({ timeout: STEP_MS })
        if (await field.inputValue({ timeout: STEP_MS }) !== draft) throw new Error("The bot file draft was lost")
      }
      if (scene.name === "handoff") {
        const draft = page.locator("form textarea[data-field=message]")
        await draft.waitFor({ timeout: STEP_MS })
        const picker = page.locator("form [data-field=engine]")
        await page.locator('form button[type=submit]:enabled').waitFor({ timeout: STEP_MS })
        if ((await picker.textContent({ timeout: STEP_MS })) !== "Codex") throw new Error("Expected a ready alternative to the source")
        const original = await draft.inputValue({ timeout: STEP_MS })
        await draft.dispatchEvent("keydown", { key: "Enter", isComposing: true }, { timeout: STEP_MS })
        await draft.press("End", { timeout: STEP_MS })
        await draft.press("Shift+Enter", { timeout: STEP_MS })
        if ((await draft.inputValue({ timeout: STEP_MS })).length !== original.length + 1) throw new Error("Expected a line break")
        await draft.fill(original, { timeout: STEP_MS })
        await picker.click({ timeout: STEP_MS })
        await page.getByRole("option", { name: "Copilot", exact: true }).click({ timeout: STEP_MS })
        await page.locator('form button[type=submit]:disabled').waitFor({ timeout: STEP_MS })
        await draft.press("Enter", { timeout: STEP_MS })
        await page.getByRole("option", { name: "Codex", exact: true }).click({ timeout: STEP_MS })
        await page.locator('form button[type=submit]:enabled').waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "new-advanced") {
        if (size <= 390) await click(page, "New session worktree")
        await page.evaluate(() => document.fonts.ready)
        if (size <= 390) {
          const prompt = page.locator("form textarea")
          const height = () => prompt.evaluate((el) => el.clientHeight)
          const portrait = await height()
          await page.setViewportSize({ width: SIZES[size].height, height: size })
          await page.locator(".app:not(.is-narrow)").waitFor({ timeout: STEP_MS })
          await page.setViewportSize(SIZES[size])
          await page.locator(".app.is-narrow").waitFor({ timeout: STEP_MS })
          if ((await height()) !== portrait) throw new Error("Rotation resized the empty prompt")
        }
        const toggle = page.getByRole("button", { name: "Advanced", exact: true })
        const positions = () =>
          Promise.all([page.locator("form textarea"), toggle].map((el) => el.evaluate((node) => node.getBoundingClientRect().top)))
        if (size <= 390) {
          const [repo, engine, advanced] = await Promise.all(
            [page.locator("form [data-field=repo]"), page.locator("form [data-field=engine]"), toggle].map((control) =>
              control.evaluate((el) => el.getBoundingClientRect().toJSON()),
            ),
          )
          if (repo.y !== engine.y || engine.y !== advanced.y || Math.abs(repo.width - engine.width) > 0.5)
            throw new Error("Workspace and engine must split the row beside Advanced")
          if (advanced.width !== 44 || [repo, engine, advanced].some((rect) => rect.height !== 44))
            throw new Error("Phone session controls must share a 44px height and a square Advanced button")
        }
        const before = await positions()
        if (before[1] >= before[0]) throw new Error("Advanced must open above the prompt")
        await toggle.click()
        await page.locator('form [data-field="model"]').waitFor({ timeout: STEP_MS })
        const after = await positions()
        if (before.some((y, i) => Math.abs(y - after[i]) > 0.5)) throw new Error("Advanced moved the composer")
      }
      if (scene.name === "session-recap") await page.getByText("Since your last visit").waitFor({ timeout: STEP_MS })
      if (scene.name === "memory-append") {
        const edit = page.getByRole("textbox", { name: "MEMORY.md", exact: true })
        const base = await edit.inputValue({ timeout: STEP_MS })
        await edit.fill(base.replace("Lark", "Slack"), { timeout: STEP_MS })
        await page.evaluate((expected) => {
          const demo = Reflect.get(window, "__roveDemo")
          demo.answer("bots.fileSave", {
            taskId: "B-ALFRED",
            file: "MEMORY.md",
            expected,
            text: `${expected}\n- Prefer a short weekly summary.\n`,
          })
        }, base)
        await click(page, "Save")
        await click(page, "Add to draft")
        if (!(await edit.inputValue({ timeout: STEP_MS })).endsWith("Slack, not email\n- Prefer a short weekly summary.\n"))
          throw new Error("The added memory did not reach the draft")
      }
      if (scene.name === "new-error") {
        if (size <= 390) await click(page, "New session worktree")
        await page.getByPlaceholder("Describe a task or ask a question").fill("Review checkout", { timeout: STEP_MS })
        await click(page, "Start session")
        await page.getByRole("alert").filter({ hasText: "Engine unavailable" }).waitFor({ timeout: STEP_MS })
      }
      if (scene.name === "bot-unread" && size <= 390)
        await page.locator('[data-nav="bot-reply"]').waitFor({ timeout: STEP_MS })
      if (scene.name === "session-setup") await page.getByText("Preparing the worktree…").waitFor({ timeout: STEP_MS })
      if (scene.name === "session-opening") await page.getByText("Opening the session…").waitFor({ timeout: STEP_MS })
    } catch {
      unreached.push(id)
      return
    }
    await page.mouse.move(0, 0)
    await settle(page)
    if (scene.name === "routine-no-runs") {
      await page.getByText("Not run yet.", { exact: true }).first().waitFor({ timeout: STEP_MS })
      if (await page.getByText(/Audited 41 packages/).count()) throw new Error("Another routine's reply in this one")
    }
    if (await page.getByRole("button", { name: "Copy report" }).count()) {
      unreached.push(`${id} (crashed)`)
      return
    }
    const findings = [
      ...(await page.evaluate(measureAlignment, { min: 0.5, max: AUDIT ? 6 : 3, wide: AUDIT ? 40 : 12 })),
      ...(await page.evaluate(measureOverflow)),
      ...(await page.evaluate(measureIconInk, { ratio: 2 })),
    ]
    const shot = join(OUT, `${id}.png`)
    await page.screenshot({ path: shot })
    if (scene.name === "bot-panel" && !findings.length) await checkBotComposition(page)
    if (findings.length) {
      await annotate(page, findings)
      await page.screenshot({ path: join(OUT, `${id}.marked.png`) })
    }
    if (scene.name === "handoff") {
      const draft = page.locator("form textarea[data-field=message]")
      await draft.press("Enter", { timeout: STEP_MS })
      await draft.waitFor({ state: "hidden", timeout: STEP_MS })
    }
    report.push({ scene: scene.name, size, scheme, shot, findings })
  } finally {
    await context.close()
  }
}

async function runRowInk(scheme: (typeof schemes)[number]): Promise<void> {
  const context = await browser.newContext({ viewport: SIZES[1440], colorScheme: scheme, deviceScaleFactor: 4, reducedMotion: "reduce" })
  try {
    const page = await context.newPage()
    await page.goto(URL)
    const row = page.locator("button", { hasText: "Bump stripe SDK to 19" }).first()
    await row.waitFor()
    await settle(page)
    const shot = join(OUT, `row-ink-${scheme}.png`)
    const png = (await row.screenshot({ path: shot })).toString("base64")
    report.push({ scene: "row-ink", size: 1440, scheme, shot, findings: await row.evaluate(measureRowInk, png) })
  } finally {
    await context.close()
  }
}

try {
  for (const scheme of schemes) await runRowInk(scheme)
  const queue = [...jobs]
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await run(job)
  }
  await Promise.all(Array.from({ length: Number(process.env.ROVE_ALIGN_JOBS ?? 4) }, worker))
} finally {
  await browser.close()
  server?.kill()
}

await writeFile(join(OUT, "report.json"), JSON.stringify({ report, unreached }, null, 1))
const order = (r: (typeof report)[number]) => `${String(r.size).padStart(5, "0")}${r.scheme}${r.scene}`
report.sort((a, b) => order(a).localeCompare(order(b)))
const seen = new Set<string>()
let total = 0
let known = 0
const hit = new Set<(typeof KNOWN_ON_MAIN_ONLY_SHRINKS)[number]>()
for (const { scene, size, scheme, findings } of report) {
  for (const f of findings) {
    const key = `${f.rule}|${f.a.what}|${f.b.what}`
    if (seen.has(key)) continue
    seen.add(key)
    const old = AUDIT ? undefined : KNOWN_ON_MAIN_ONLY_SHRINKS.find((k) => key.includes(k.has))
    if (old) hit.add(old)
    if (old) known++
    else total++
    console.log(
      `${old ? "known" : "✗"} ${scene} @${size} ${scheme}: ${f.rule === "ink" ? `one icon carries ${f.delta.toFixed(2)}× the ink of another in ${f.region}; give the heavier one a FIT entry in packages/rove-ui/src/icon.tsx or pick a lighter icon` : `${f.rule === "overflow" ? "content runs" : `${f.rule} off by`} ${f.delta.toFixed(2)}px ${f.rule === "overflow" ? "past the right edge of" : "in"} ${f.region}`}\n    ${f.a.what}\n    ${f.b.what}${old ? `\n    (${old.why})` : ""}`,
    )
  }
}
if (unreached.length) console.log(`could not open: ${unreached.join(", ")}`)
console.log(`${total} misalignment(s), ${known} known, across ${report.length} view(s); screenshots in ${OUT}`)
if (total && !AUDIT)
  console.log(
    "Two things that should share an edge, a height or a gap do not. Open the .marked.png for the view, then make both use the same src/ui primitive or token (packages/rove-web/src/AGENTS.md § Alignment).",
  )
const fixed = AUDIT ? [] : KNOWN_ON_MAIN_ONLY_SHRINKS.filter((k) => !hit.has(k))
for (const k of fixed) console.log(`fixed, delete its KNOWN_ON_MAIN_ONLY_SHRINKS entry in web-align.ts: ${k.why}`)
process.exit((total || unreached.length || fixed.length) && !AUDIT ? 1 : 0)
