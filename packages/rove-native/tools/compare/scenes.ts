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
  readonly web?: (page: Page) => Promise<unknown>
  readonly native?: (app: Native, id: (title: string) => string) => Promise<unknown>
}

const row = (page: Page, title: string) => page.locator("[data-row]").filter({ hasText: title }).first()
const field = (page: Page) => page.locator('[data-tp-part="composer-input"]').last()
const REPLY = "Nothing here talks to Redis"
const DRAFT = "Add a test for the empty page, then run it.\n第二行：中英文混排 with `code`."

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
    web: (page) => row(page, "Bump the lockfile").hover(),
    native: (app, id) => app.hover(`session:${id("Bump the lockfile")}`),
  },
  {
    id: "reply-hover",
    about: "The pointer on a reply",
    open: "Choose a session store",
    web: (page) => page.getByText(REPLY).first().hover(),
    native: async (app) => {
      const { bounds } = await app.find((n) => !!n.bounds && !!n.label?.startsWith(REPLY), REPLY)
      await app.input({ type: "pointerMove", x: bounds!.x + 60, y: bounds!.y + bounds!.height / 2 })
    },
  },
  {
    id: "group-folded",
    about: "A project folded in the sidebar",
    open: "Choose a session store",
    web: (page) => page.locator(".rail").getByText("acme-web", { exact: true }).first().click(),
    native: async (app) =>
      app.press(
        String((await app.find((n) => String(n.key).startsWith("group:") && n.label === "acme-web", "acme-web")).key),
      ),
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
    native: (app) => app.press("panel:files"),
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
    native: (app) => app.press("panel:changes"),
  },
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
