import type { engine } from "../../../rove-harness/e2e/browser.ts"
import type { Native } from "./native.ts"

export type Browser = Awaited<ReturnType<typeof engine.launch>>
export type Page = Awaited<ReturnType<Browser["newPage"]>>

export interface Scene {
  readonly id: string
  readonly about: string
  readonly home?: "empty"
  readonly offline?: true
  readonly open?: string
  readonly terminal?: true
  readonly prefs?: Readonly<Record<string, { readonly value: string; readonly rest: string }>>
  readonly web?: (page: Page) => Promise<unknown>
  readonly native?: (app: Native, id: (title: string) => string) => Promise<unknown>
}

const row = (page: Page, title: string) => page.locator("[data-row]").filter({ hasText: title }).first()
const field = (page: Page) => page.locator('[data-tp-part="composer-input"]').last()
const REPLY = "Nothing here talks to Redis"
const DRAFT = "Add a test for the empty page, then run it.\n第二行：中英文混排 with `code`."

const CARET_X = 79
const CARET_DOWN = 6
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function pressLike(app: Native, key: RegExp, label: string): Promise<void> {
  const node = await app.find((n) => key.test(String(n.key)) && !!n.label?.includes(label), `${key} ${label}`)
  await app.press(String(node.key))
}

const openRoutines = (page: Page) =>
  page
    .locator(".rail")
    .getByText(/^(Routines|例行任务)$/)
    .first()
    .click()

const openRail = (page: Page, label: RegExp) => page.locator(".rail").getByText(label).first().click()

const modPage = (id: "kanban" | "issues", label: RegExp): Scene => ({
  id,
  about: `${id}, first open`,
  web: async (page) => {
    await openRail(page, label)
    await page.waitForTimeout(1200)
  },
  native: async (app) => {
    await app.press(`page:${id}`)
    await wait(1200)
  },
})

function newSession(id: string, about: string, chip?: string, project = false, advanced = false): Scene {
  return {
    id: `new-session-${id}`,
    about: `New session: ${about}`,
    web: async (page) => {
      const button = (field: string) => page.locator(`[data-field="${field}"]`).first()
      if (project) {
        await button("repo").click()
        await page.getByText("acme-api", { exact: true }).last().click()
        await page.locator("main textarea").first().fill(DRAFT)
      }
      if (advanced)
        await page
          .getByRole("button", { name: /^(Advanced|More settings|高级|更多设置)/ })
          .first()
          .click()
      if (chip) await button(id).click()
    },
    native: async (app) => {
      if (project) {
        await app.press("newsession-repo-chip")
        await pressLike(app, /^newsession-repo:/, "acme-api")
        await app.type("newsession-prompt", DRAFT)
      }
      if (advanced) await app.press("newsession-advanced")
      if (chip) await app.press(chip)
    },
  }
}

function settingsPage(id: string, end = false): Scene {
  return {
    id: `settings-${id}${end ? "-end" : ""}`,
    about: `Settings, ${id}${end ? ", scrolled to its end" : ""}`,
    web: async (page) => {
      await page
        .locator(".rail")
        .getByText(/^(Settings|设置)$/)
        .first()
        .click()
      await page.locator(`[data-section="${id}"]`).first().click()
      await page.waitForTimeout(800)
      if (end) await scrollWeb(page, 20_000)
    },
    native: async (app) => {
      await app.press("rail-settings")
      await app.press(`settings-nav:${id}`)
      await wait(800)
      if (end) await app.wheel(20_000)
    },
  }
}

export const SCENES: readonly Scene[] = [
  { id: "empty-home", about: "A home with no sessions", home: "empty" },
  { id: "start", about: "First open, nothing clicked" },
  { id: "markdown", about: "Markdown: headings, lists, table, code", open: "Walk through the retry design" },
  {
    id: "markdown-top",
    about: "The same chat scrolled to its start",
    open: "Walk through the retry design",
    web: (page) => scrollWeb(page, -20_000),
    native: (app) => app.wheel(-20_000),
  },
  { id: "tools", about: "Every kind of tool call", open: "Page the audit log" },
  {
    id: "tools-top",
    about: "The same chat scrolled to its start",
    open: "Page the audit log",
    web: (page) => scrollWeb(page, -20_000),
    native: (app) => app.wheel(-20_000),
  },
  {
    id: "tools-open",
    about: "The folded tool calls opened",
    open: "Page the audit log",
    web: openFolds,
    native: openNativeFolds,
  },
  { id: "running", about: "A turn in progress, a command running", open: "Move the write path" },
  { id: "waiting", about: "Waiting for an answer to its question", open: "Choose a session store" },
  { id: "failed", about: "A turn that failed", open: "Bump the lockfile" },
  { id: "chinese", about: "A Chinese chat with mixed text", open: "把登录页改成响应式布局" },
  {
    id: "long",
    about: "A 60 question chat, at its end",
    open: "Migrate every table, one step at a time, without downtime for anyone",
  },
  { id: "no-messages", about: "A session with no messages yet", open: "新会话还没有内容" },
  { id: "bot", about: "A bot's chat", open: "Scout" },
  { id: "terminal", about: "A plain shell session", open: "Dark mode for settings page", terminal: true },
  {
    id: "engine-terminal",
    about: "An agent session as the desktop app first opens it: its terminal",
    open: "Choose a session store",
    terminal: true,
  },
  {
    id: "draft",
    about: "Two lines typed in the composer",
    open: "Choose a session store",
    web: async (page) => {
      await field(page).click()
      await page.keyboard.insertText(DRAFT)
    },
    native: (app) => app.type("composer-input", DRAFT),
  },
  {
    id: "row-hover",
    about: "The pointer on a sidebar row",
    open: "Choose a session store",
    web: (page) => row(page, "Page the audit log").hover(),
    native: (app, id) => app.hover(`session:${id("Page the audit log")}`),
  },
  {
    id: "reply-hover",
    about: "The pointer on a reply",
    open: "Choose a session store",
    web: (page) => page.getByText(REPLY).first().hover(),
    native: async (app) => {
      const { bounds } = await app.find((n) => n.key === "text" && !!n.bounds && !!n.label?.startsWith(REPLY), REPLY)
      await app.input({ type: "pointerMove", x: bounds!.x + 60, y: bounds!.y + bounds!.height / 2 })
    },
  },
  {
    id: "project-page",
    about: "A project's page, opened by its name",
    open: "Choose a session store",
    web: (page) => page.locator(".rail").getByText("acme-web", { exact: true }).first().click(),
    native: async (app) => pressLike(app, /^group:/, "acme-web"),
  },
  {
    id: "group-folded",
    about: "A project folded in the sidebar",
    open: "Choose a session store",
    web: async (page) => {
      const head = page.locator('[data-row^="project:"]').filter({ hasText: "acme-api" }).first()
      await head.hover()
      await head
        .getByRole("button", { name: /acme-api/ })
        .last()
        .click()
    },
    native: async (app) => {
      const group = await app.find((n) => String(n.key).startsWith("group:") && n.label === "acme-api", "acme-api")
      const { x, y } = await app.at(String(group.key))
      const caret = { x: x - group.bounds!.width / 2 + CARET_X, y: y + CARET_DOWN }
      await app.input({ type: "pointerMove", ...caret })
      await app.input({ type: "pointerDown", ...caret }, { type: "pointerUp", ...caret })
    },
  },
  {
    id: "sidebar-hidden",
    about: "The sidebar folded away",
    open: "Choose a session store",
    web: (page) =>
      page
        .getByRole("button", { name: /^(Fold the session list|折叠会话列表)$/ })
        .first()
        .click(),
    native: (app) => app.press("sidebar-collapse"),
  },
  {
    id: "tool-detail",
    about: "An edit and a failed command opened in native; the web chat has nothing to open there",
    open: "Page the audit log",
    web: async (page) => {
      await openFolds(page)
      await scrollWeb(page, -20_000)
    },
    native: async (app) => {
      await openNativeFolds(app)
      await app.wheel(-20_000)
      await app.press("tool:call_3")
      await app.press("tool:call_4")
      await app.wheel(-20_000)
    },
  },
  {
    id: "files",
    about: "The Files panel",
    open: "Page the audit log",
    web: (page) =>
      page
        .getByRole("button", { name: /^(Files|文件)$/ })
        .first()
        .click(),
    native: async (app) => {
      await app.press("panel:files")
      await wait(2000)
    },
  },
  {
    id: "file-open",
    about: "src/math.ts opened from the Files panel",
    open: "Page the audit log",
    web: async (page) => {
      await page
        .getByRole("button", { name: /^(Files|文件)$/ })
        .first()
        .click()
      await page.getByText("src", { exact: true }).last().click()
      await page.getByText("math.ts", { exact: true }).last().click()
      await page.waitForTimeout(1500)
    },
    native: async (app) => {
      await app.press("panel:files")
      await pressLike(app, /^file:/, "src")
      await pressLike(app, /^file:.*math\.ts/, "math.ts")
      await wait(1500)
    },
  },
  {
    id: "changes",
    about: "The Diff panel, two files changed",
    open: "Page the audit log",
    web: (page) =>
      page
        .getByRole("button", { name: /^(Diff|差异)$/ })
        .first()
        .click(),
    native: async (app) => {
      await app.press("panel:changes")
      await wait(2000)
    },
  },
  {
    id: "search-content",
    about: "Searching file contents",
    open: "Page the audit log",
    web: async (page) => {
      await page
        .getByRole("button", { name: /^(Files|文件)$/ })
        .first()
        .click()
      await page
        .getByPlaceholder(/^(Search text in files|搜索文件内容)/)
        .first()
        .fill("export")
      await page.waitForTimeout(1500)
    },
    native: async (app) => {
      await app.press("panel:files")
      await app.type("files-search", "export")
      await wait(1500)
    },
  },
  {
    id: "split",
    about: "A tab split into three panes",
    open: "Compare two builds",
    terminal: true,
  },
  {
    id: "tabs-on",
    about: "Two tabs, the tab strip always shown",
    open: "Watch the logs",
    terminal: true,
    prefs: { tabStrip: { value: "always", rest: "never" } },
  },
  { id: "tabs-off", about: "Two tabs, the tab strip off", open: "Watch the logs", terminal: true },
  newSession("repo", "Project menu", "newsession-repo-chip"),
  newSession("engine", "Engine menu", "newsession-engine-chip"),
  newSession("branch", "Base branch menu", "newsession-branch", true),
  newSession("more", "More options", "newsession-more", true, true),
  newSession("typed", "A project picked and a prompt typed", undefined, true),
  {
    id: "routines",
    about: "Routines, first open",
    web: openRoutines,
    native: async (app) => app.press("page:routines"),
  },
  {
    id: "routine-failed",
    about: "A routine whose last run failed",
    web: async (page) => {
      await openRoutines(page)
      await page.locator("main").getByText("Lint on weekdays").first().click()
    },
    native: async (app) => {
      await app.press("page:routines")
      await pressLike(app, /^routine-row:/, "Lint on weekdays")
    },
  },
  {
    id: "routine-prompt",
    about: "A paused routine that sends a prompt",
    web: async (page) => {
      await openRoutines(page)
      await page.locator("main").getByText("每周更新日志").first().click()
    },
    native: async (app) => {
      await app.press("page:routines")
      await pressLike(app, /^routine-row:/, "每周更新日志")
    },
  },
  {
    id: "routine-new",
    about: "The new routine dialog",
    web: async (page) => {
      await openRoutines(page)
      await page
        .getByRole("button", { name: /^(New routine|新建例行任务|新建)$/ })
        .first()
        .click()
    },
    native: async (app) => {
      await app.press("page:routines")
      await app.press("routines-new")
    },
  },
  ...["general", "appearance", "notifications", "keys", "engines", "voice", "about", "feedback", "dev"].map((id) =>
    settingsPage(id),
  ),
  ...["general", "appearance", "keys", "engines", "about"].map((id) => settingsPage(id, true)),
  {
    id: "palette",
    about: "The command palette",
    open: "Choose a session store",
    web: async (page) => {
      await page.locator(".rail").first().press("Control+a")
      await page.keyboard.press("/")
    },
    native: (app) => app.key("CmdOrCtrl+K"),
  },
  modPage("kanban", /^(Kanban|看板)$/i),
  modPage("issues", /^(Issues|议题)$/i),
  {
    id: "usage",
    about: "Usage, opened from the palette",
    web: async (page) => {
      await page.locator(".rail").first().press("Control+a")
      await page.keyboard.press("/")
      await page.keyboard.type((await page.evaluate(() => document.documentElement.lang)).startsWith("zh") ? "用量" : "usage")
      await page.waitForTimeout(400)
      await page.keyboard.press("Enter")
      await page.waitForTimeout(3000)
    },
    native: async (app) => {
      await app.key("CmdOrCtrl+K")
      await wait(500)
      const field = await app.find((node) => node.key === "palette-input", "palette-input")
      await app.type("palette-input", /[\u4e00-\u9fff]/.test(JSON.stringify(field)) ? "用量" : "usage")
      await wait(400)
      await app.key("Enter")
      await wait(3000)
    },
  },
  { id: "offline", about: "The bridge has gone away", open: "Choose a session store", offline: true },
]

async function scrollWeb(page: Page, dy: number): Promise<void> {
  await page.mouse.move(860, 450)
  await page.mouse.wheel(0, dy)
}

async function openFolds(page: Page): Promise<void> {
  await page.locator('details[data-tp-part="tools-fold"]').first().waitFor()
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll<HTMLDetailsElement>('details[data-tp-part="tools-fold"]'))
      fold.open = true
  })
}

async function openNativeFolds(app: Native): Promise<void> {
  const folds = (await app.tree()).filter((node) => String(node.key).startsWith("chat-tools:"))
  if (!folds.length) throw new Error("native: no folded tool calls on screen")
  for (const fold of folds) await app.press(String(fold.key))
}
