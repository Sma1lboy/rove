
import { PAGE_IDS } from "../../../rove-web/src/ui.ts"
import { SECTION_GROUPS } from "../../../rove-web/src/settings/settings-sections.ts"

export type Target =
  | string
  | { readonly t: string }
  | { readonly css: string }
  | { readonly label: string }
  | { readonly has: string | { readonly t: string } }
export type Step =
  | { readonly report: { readonly title: string; readonly kind: string; readonly tool?: string } }
  | { readonly click: Target }
  | { readonly right: Target }
  | { readonly hover: Target }
  | { readonly wait: Target }
  | { readonly press: string; readonly on?: string }
  | { readonly type: string }

export type Viewport = "desktop" | "phone"
export type HomeKind = "full" | "empty" | "token"

export interface Entry {
  readonly id: string
  readonly caption: string
  readonly home?: HomeKind
  readonly on?: readonly Viewport[]
  readonly storage?: Readonly<Record<string, string>>
  readonly steps?: readonly Step[]
  readonly phoneSteps?: readonly Step[]
  readonly pages?: number
  readonly variants?: true
  readonly electron?: "only" | "desktop"
  readonly offline?: true
  readonly installCmd?: string
  readonly theme?: true
}

const open = (title: string): Step[] => [{ click: title }, { wait: { css: ".term-host canvas" } }]
const settings = (section: string, extra: Step[] = []): Step[] => [
  { click: { t: "rail.settings" } },
  { click: { css: `[data-section="${section}"]` } },
  ...extra,
]
const page = (id: string) => ({ "rove.web.page": JSON.stringify(id) })
const rowMenu = (title: string, ...more: Step[]): Step[] => [{ right: title }, { wait: { css: "[role=menuitem]" } }, ...more]
const composer: Step[] = [{ click: { t: "rail.newTask" } }, { wait: { css: "textarea" } }]
const phoneComposer: Step[] = [{ click: { t: "newTask.title" } }, { wait: { css: "textarea" } }]
const chip = (field: string): Step => ({ click: { css: `[data-field="${field}"]` } })
const advanced: Step = { click: { t: "newSession.advanced" } }
const pickProject: Step[] = [chip("repo"), { click: "acme-api" }]
const inProject: Step[] = [...composer, ...pickProject]
const extension = (name: string): Step[] => [{ click: { t: "rail.tabs.more" } }, { click: name }]
const railKey = (...keys: string[]): Step[] => keys.map((press) => ({ press, on: ".rail" }))
const phonePage: Readonly<Record<string, readonly Step[]>> = {
  bots: [{ click: { t: "rail.tabs.bots" } }],
  routines: extension("Routines"),
  connectors: extension("Connectors"),
  mods: extension("Mods"),
  more: [{ click: { t: "rail.tabs.more" } }],
  worktrees: railKey("x"),
  update: railKey("u"),
  usage: [...railKey("Control+a", "/"), { wait: { css: ".palette input" } }, { type: "usage" }, { click: { css: ".palette [role=option], .palette button" } }],
}
const phoneSettings = (section: string): Step[] => [
  { click: { t: "rail.tabs.more" } },
  { click: { t: "rail.settings" } },
  { click: { css: `[data-section="${section}"]` } },
]
const shellFor = (title: string): Step[] => [...open(title), { click: { css: ".term-host" } }]

const themed = (id: string, caption: string, title?: string, more: Partial<Entry> = {}): Entry => ({
  id: `theme-${id}`,
  caption,
  theme: true,
  on: ["desktop"],
  variants: true,
  steps: title ? [{ click: { has: title } }] : [],
  ...more,
})

export const MANIFEST: readonly Entry[] = [
  themed("list", "Theme package: nothing selected"),
  themed("phone", "Theme package: a phone draws Rove's own UI, not the package", "Page the audit log", {
    on: ["phone"],
    variants: undefined,
  }),
  themed("finished", "Theme package: a session whose turn finished", "Add a usage section"),
  themed("running", "Theme package: a session mid-turn, one tool call failed", "Page the audit log", {
    steps: [{ report: { title: "Page the audit log", kind: "turn-start" } }, { click: { has: "Page the audit log" } }],
  }),
  themed("waiting", "Theme package: a session waiting on an answer to its question", "Choose a session store"),
  themed("failed", "Theme package: a session whose turn failed on a command", "Bump the lockfile"),
  themed("live", "Theme package: a tool call reported while the page is open", "Add a usage section", {
    on: ["desktop"],
    variants: undefined,
    steps: [
      { click: { has: "Add a usage section" } },
      { report: { title: "Page the audit log", kind: "turn-start" } },
      { report: { title: "Page the audit log", kind: "tool-pre", tool: "WebFetch" } },
      { wait: { has: "WebFetch" } },
      { report: { title: "Page the audit log", kind: "subagent-start" } },
    ],
  }),
  themed("diff", "Theme package: the side panel on Diff", "Page the audit log", {
    on: ["desktop"],
    steps: [{ click: { has: "Page the audit log" } }, { click: { has: { t: "panel.diff" } } }, { wait: { has: "audit.ts" } }],
  }),

  { id: "setup-rove-missing", caption: "Install window: Rove not found", electron: "only", installCmd: "true" },
  {
    id: "setup-installing",
    caption: "Install window: installing",
    electron: "only",
    installCmd: 'echo "==> Installing Bun"; sleep 600',
    steps: [{ click: "Install Rove" }, { wait: { css: "pre, .log, code" } }],
  },
  {
    id: "setup-install-failed",
    caption: "Install window: install failed",
    electron: "only",
    installCmd: 'echo "curl: (6) Could not resolve host: rove.run" >&2; exit 6',
    steps: [{ click: "Install Rove" }, { wait: "Try again" }],
  },

  { id: "welcome", caption: "First run: welcome checklist", home: "empty", on: ["desktop", "phone"], variants: true, steps: [{ wait: { css: "[data-field=first-run-checks]" } }] },
  { id: "empty-routines", caption: "Routines, none yet", home: "empty", on: ["desktop", "phone"], storage: page("routines"), phoneSteps: phonePage.routines },
  { id: "empty-inbox", caption: "Inbox, empty", home: "empty", steps: [{ click: { t: "rail.inbox" } }] },
  { id: "empty-settings-engines", caption: "Settings › Engines on a fresh home", home: "empty", pages: 3, steps: settings("engines") },
  ...PAGE_IDS.filter((id) => !["routines", "inbox", "kanban", "issues"].includes(id)).map(
    (id): Entry => ({ id: `empty-${id}`, caption: `${id} on a fresh home`, home: "empty", on: phonePage[id] ? ["desktop", "phone"] : ["desktop"], storage: page(id), phoneSteps: phonePage[id] }),
  ),
  { id: "sign-in", caption: "Sign in: token required", home: "token", on: ["desktop", "phone"] },

  { id: "sidebar", caption: "Sidebar with projects, a round and the inbox", on: ["desktop", "phone"], variants: true },
  {
    id: "task-terminal",
    caption: "A task's terminal",
    on: ["desktop", "phone"],
    variants: true,
    steps: [...shellFor("Add rate limiting to /auth"), { type: "git log --oneline\n" }],
    phoneSteps: open("Add rate limiting to /auth"),
  },
  { id: "task-terminal-child", caption: "A child task, with its parent in the path", steps: open("Write tests for limiter") },
  { id: "panel-context", caption: "Side panel: Context", steps: [...open("Fix login redirect loop"), { click: { label: "Context" } }] },
  { id: "panel-files", caption: "Side panel: Files", steps: [...open("Fix login redirect loop"), { click: { label: "Files" } }] },
  {
    id: "panel-files-expanded",
    caption: "Files with a folder open",
    steps: [...open("Fix login redirect loop"), { click: { label: "Files" } }, { click: "src" }, { wait: "redirect.ts" }],
  },
  {
    id: "file-preview",
    caption: "A file open from Files",
    steps: [...open("Fix login redirect loop"), { click: { label: "Files" } }, { click: "README.md" }],
  },
  {
    id: "html-preview-images",
    caption: "An HTML file from Files, with its relative images",
    on: ["desktop", "phone"],
    steps: [{ click: "Fix login redirect loop" }, { click: { label: "Files" } }, { click: "docs" }, { click: "report.html" }, { wait: "Source" }],
    phoneSteps: [
      { click: "Fix login redirect loop" },
      { wait: { css: '[aria-label^="Views"]' } },
      { click: { css: '[aria-label^="Views"]' } },
      { type: "" },
      { click: "Files" },
      { wait: "README.md" },
      { click: "docs" },
      { click: "report.html" },
      { type: "" },
    ],
  },
  {
    id: "panel-diff",
    caption: "Side panel: Diff",
    on: ["desktop", "phone"],
    steps: [...open("Add rate limiting to /auth"), { click: { label: "Diff" } }, { wait: "README.md" }],
    phoneSteps: [...open("Add rate limiting to /auth"), { click: { css: '[aria-label^="Views"]' } }, { click: "Diff" }, { wait: "README.md" }],
  },
  {
    id: "diff-base-picker",
    caption: "Diff: comparing against another base",
    steps: [
      ...open("Add rate limiting to /auth"),
      { click: { label: "Diff" } },
      { wait: "README.md" },
      { click: { css: ".side-panel button[aria-haspopup=menu]" } },
    ],
  },
  { id: "panel-browser", caption: "Side panel: Browser", steps: [...open("Fix login redirect loop"), { click: { label: "Browser" } }] },
  {
    id: "panels-all",
    caption: "Every side panel open",
    steps: [
      ...open("Add rate limiting to /auth"),
      { click: { label: "Context" } },
      { click: { label: "Files" } },
      { click: { label: "Diff" } },
    ],
  },
  { id: "rail-folded", caption: "Sidebar folded", steps: [...open("Fix login redirect loop"), { click: { t: "layout.railFold" } }] },

  { id: "inbox", caption: "Inbox", on: ["desktop", "phone"], variants: true, steps: [{ click: { t: "rail.inbox" } }] },
  { id: "inbox-ask", caption: "Inbox: a question with options, answered in a sheet", on: ["phone"], phoneSteps: [{ click: { t: "rail.inbox" } }, { click: { has: "Where should the rate-limit" } }, { wait: { css: "[data-inbox-sheet]" } }] },
  { id: "inbox-reply", caption: "Inbox: replying to a task", steps: [{ click: { t: "rail.inbox" } }, { hover: { css: "[data-inbox-main]" } }, { click: { css: 'dialog [aria-label="Reply"]' } }] },

  { id: "routines", caption: "Routines", on: ["desktop", "phone"], variants: true, steps: [{ click: "Routines" }], phoneSteps: extension("Routines") },
  { id: "routine-ok", caption: "Routines: a passing routine", steps: [{ click: "Routines" }, { click: "Weekly dependency audit" }] },
  { id: "routine-failed-runs", caption: "Routines: runs filtered to failures", steps: [{ click: "Routines" }, { click: "Failed" }] },
  { id: "routine-delete", caption: "Routines: delete confirm", steps: [{ click: "Routines" }, { click: { css: "[data-routine-more]" } }, { click: "Delete" }] },
  { id: "routine-paused", caption: "Routines: a paused prompt routine", steps: [{ click: "Routines" }, { click: "Weekly changelog draft" }] },
  { id: "routine-new", caption: "Routines: new routine", steps: [{ click: "Routines" }, { click: "New routine" }] },

  { id: "kanban", caption: "Kanban", on: ["desktop", "phone"], variants: true, steps: [{ click: "Kanban" }], phoneSteps: extension("Kanban") },
  { id: "kanban-card", caption: "Kanban: a card's detail", steps: [{ click: "Kanban" }, { click: "Retry failed webhooks" }] },
  { id: "kanban-new", caption: "Kanban: new card", steps: [{ click: "Kanban" }, { click: "New issue" }] },
  { id: "kanban-delete", caption: "Kanban: delete confirm", steps: [{ click: "Kanban" }, { right: "Retry failed webhooks" }, { click: "Delete issue" }] },
  { id: "issues", caption: "Issues", on: ["desktop", "phone"], variants: true, steps: [{ click: "Issues" }], phoneSteps: extension("Issues") },
  { id: "extensions", caption: "More page", on: ["phone"], phoneSteps: [{ click: { t: "rail.tabs.more" } }, { wait: "Kanban" }] },

  { id: "new-task", caption: "New session", on: ["desktop", "phone"], variants: true, steps: composer, phoneSteps: phoneComposer },
  { id: "new-task-project-menu", caption: "New session: project menu", on: ["desktop", "phone"], steps: [...composer, chip("repo")], phoneSteps: [...phoneComposer, chip("repo")] },
  { id: "new-task-engine-menu", caption: "New session: engine menu", on: ["desktop", "phone"], steps: [...composer, chip("engine")], phoneSteps: [...phoneComposer, chip("engine")] },
  { id: "new-task-model-menu", caption: "New session: model menu", steps: [...composer, advanced, chip("model")] },
  { id: "new-task-in-project", caption: "New session from a project's +", steps: [{ click: { css: 'button[title="New session"]' } }] },
  { id: "new-task-project", caption: "New session with a project picked", on: ["desktop", "phone"], steps: inProject, phoneSteps: [...phoneComposer, ...pickProject] },
  { id: "new-task-more-menu", caption: "New session: more options", steps: [...inProject, { click: { css: "textarea" } }, { type: "Add a health check" }, advanced, chip("more")] },
  { id: "new-task-later", caption: "New session: start later", steps: [...inProject, { click: { css: "textarea" } }, { type: "Add a health check" }, advanced, chip("more"), { click: { t: "newSession.later" } }] },
  { id: "new-task-branch-menu", caption: "New session: base branch", steps: [...inProject, chip("branch")] },
  { id: "new-task-worktree-off", caption: "New session: worktree off", steps: [...inProject, { click: { t: "newSession.worktreeOn" } }] },
  {
    id: "new-task-typed",
    caption: "New session with a prompt typed",
    steps: [...inProject, { click: { css: "textarea" } }, { type: "Add a /health endpoint that reports the build sha" }],
  },

  { id: "page-worktrees", caption: "Worktrees", on: ["desktop", "phone"], variants: true, storage: page("worktrees"), phoneSteps: phonePage.worktrees },
  { id: "page-usage", caption: "Usage", on: ["desktop", "phone"], variants: true, storage: page("usage"), phoneSteps: phonePage.usage },
  { id: "page-sessions", caption: "Sessions of a project (its name in the sidebar)", variants: true, steps: [{ click: "acme-api" }] },
  { id: "page-sessions-archived", caption: "Sessions: archived", steps: [{ click: "acme-api" }, { click: "Archived" }] },
  { id: "page-bots", caption: "Bots", on: ["desktop", "phone"], variants: true, storage: page("bots"), phoneSteps: phonePage.bots },
  { id: "page-mods", caption: "Mods", on: ["desktop", "phone"], variants: true, storage: page("mods"), phoneSteps: phonePage.mods },
  { id: "mods-detail", caption: "Mods: a mod's detail sheet", on: ["phone"], phoneSteps: [...extension("Mods"), { click: "Kanban" }, { wait: { css: "[data-mod-sheet]" } }] },
  { id: "mods-github", caption: "Mods: install from GitHub", on: ["phone"], phoneSteps: [...extension("Mods"), { click: "Install from GitHub" }, { wait: { css: "[data-mod-sheet=github]" } }] },
  { id: "mods-installed", caption: "Mods: installed", on: ["phone"], phoneSteps: [...extension("Mods"), { click: "Installed" }] },
  { id: "page-connectors", caption: "Connectors", on: ["desktop", "phone"], variants: true, storage: page("connectors"), phoneSteps: phonePage.connectors },
  { id: "page-update", caption: "Update", on: ["desktop", "phone"], variants: true, storage: page("update"), phoneSteps: phonePage.update },
  { id: "page-compare-empty", caption: "Compare with no round", storage: page("compare") },
  { id: "page-compare", caption: "Compare: a round's two attempts", on: ["desktop", "phone"], variants: true, steps: [{ click: "Try two navbar layouts" }] },
  { id: "compare-land", caption: "Compare › Land this one: confirm", on: ["desktop", "phone"], steps: [{ click: "Try two navbar layouts" }, { wait: "src/menu.ts" }, { click: { t: "compare.land" } }, { wait: { t: "compare.landArchive" } }] },

  { id: "prefix-guide", caption: "Prefix guide (ctrl+a)", steps: railKey("Control+a") },
  { id: "palette", caption: "Command palette (ctrl+a /)", steps: [...railKey("Control+a", "/"), { wait: { css: ".palette input" } }] },
  { id: "palette-search", caption: "Command palette: searching", steps: [...railKey("Control+a", "/"), { wait: { css: ".palette input" } }, { type: "rate" }] },
  { id: "help-keys", caption: "Keybindings help (F1)", steps: railKey("F1") },

  { id: "row-menu", caption: "Task row menu", steps: rowMenu("Fix login redirect loop") },
  { id: "row-menu-copy", caption: "Row menu › Copy", steps: rowMenu("Fix login redirect loop", { hover: "Copy" }) },
  { id: "row-menu-more", caption: "Row menu › More", steps: rowMenu("Fix login redirect loop", { hover: "More" }) },
  { id: "rename", caption: "Rename a task", steps: rowMenu("Fix login redirect loop", { click: "Rename" }) },
  { id: "remove-confirm", caption: "Remove a session: confirm", steps: rowMenu("Fix login redirect loop", { click: "Remove session" }) },
  { id: "land-confirm", caption: "Land into base branch: confirm", steps: rowMenu("Add rate limiting to /auth", { click: "Land into base branch" }) },
  { id: "project-menu", caption: "Project header menu", steps: [{ right: "acme-api" }, { wait: { css: "[role=menuitem]" } }] },
  {
    id: "rail-view-sort",
    caption: "Rail view menu › Sort by",
    on: ["desktop", "phone"],
    steps: [{ click: { t: "rail.view.title" } }, { wait: { css: "[role=menuitem]" } }, { hover: "Sort by" }],
    phoneSteps: [{ click: { t: "rail.view.title" } }, { wait: { css: "[role=menuitem]" } }, { click: "Sort by" }],
  },
  {
    id: "rail-view-state",
    caption: "Workspace grouped by state",
    on: ["phone"],
    phoneSteps: [
      { click: { t: "rail.view.title" } },
      { wait: { css: "[role=menuitem]" } },
      { click: "Group by" },
      { click: "By state" },
    ],
  },

  ...SECTION_GROUPS.flatMap((group) =>
    group.sections.filter((section) => section !== "widgets").map(
      (section): Entry => ({
        id: `settings-${section}`,
        caption: `Settings › ${section}`,
        on: section === "browser" ? ["desktop"] : ["desktop", "phone"],
        pages: 6,
        ...(section === "browser" ? { electron: "desktop" as const } : {}),
        variants: true,
        steps: settings(section),
        phoneSteps: phoneSettings(section),
      }),
    ),
  ),
  { id: "settings-engine-claude", caption: "Settings › Engines › Claude", pages: 2, steps: settings("engines", [{ click: "Claude" }]) },
  { id: "connectors-pair-phone", caption: "Connectors › pair a phone (QR)", storage: page("connectors"), steps: [{ click: { css: "[data-pick=phone]" } }, { click: "Show code" }] },
  { id: "connectors-pair-narrow", caption: "Connectors › pair a device, on a phone", on: ["phone"], phoneSteps: [...extension("Connectors"), { click: { css: "[data-pick=phone]" } }, { click: "Show code" }] },

  { id: "bridge-lost", caption: "The bridge went away", on: ["desktop", "phone"], offline: true },

  { id: "split-right", caption: "Terminal split right (ctrl+\\)", steps: [...shellFor("Dark mode for settings page"), { press: "Control+\\" }] },
  { id: "split-down", caption: "Terminal split down (ctrl+=)", steps: [{ click: { has: "Upgrade React to 19" } }, { wait: { css: ".term-host canvas" } }, { click: { css: ".term-host" } }, { press: "Control+=" }] },
]

export function uncovered(): string[] {
  const ids = new Set(MANIFEST.map((e) => e.id))
  return [
    ...PAGE_IDS.filter((id) => !ids.has(id) && !ids.has(`page-${id}`)).map((id) => `page ${id}`),
    ...SECTION_GROUPS.flatMap((g) => g.sections)
      .filter((s) => !ids.has(`settings-${s}`))
      .map((s) => `settings ${s}`),
  ]
}
