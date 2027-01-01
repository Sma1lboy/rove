import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { dirname, join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { checkHistoryUnavailable, createMdxConverter, loadLastModifiedMap } from "./sync-docs-helpers.mjs"

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repoRoot = resolve(packageDir, "../..")
const docsSourceDir = join(repoRoot, "docs")
const docsOutDir = join(packageDir, "content/docs")
const assetsOutDir = join(packageDir, "public/docs-assets")

const repoBlob = "https://github.com/Sma1lboy/rove/blob/main/"
const historyUnavailable = checkHistoryUnavailable(repoRoot)
const referencedAssets = new Set()

const MODULES = [
  {
    dir: "rove",
    title: "Rove",
    description: "Using the Rove terminal UI and CLI",
    sections: [
      {
        title: "Getting started",
        pages: [
          ["QUICKSTART.md", "rove/quick-start"],
          {
            title: "Concepts",
            pages: [
              ["CONCEPTS.md", "rove/concepts"],
              ["CONCEPTS-PROCESSES.md", "rove/concepts/processes"],
              ["GLOSSARY.md", "rove/concepts/glossary"],
            ],
          },
        ],
      },
      {
        title: "Guides",
        pages: [
          ["GUIDE-SIDE-BY-SIDE.md", "rove/claude-code-and-codex-side-by-side"],
          ["GUIDE-USAGE-LIMIT.md", "rove/usage-limit-handoff"],
          ["GUIDE-SSH.md", "rove/agents-over-ssh"],
          ["GUIDE-VS-TMUX.md", "rove/rove-vs-tmux"],
        ],
      },
      {
        title: "Sessions",
        pages: [
          {
            title: "The TUI",
            pages: [
              ["TUI.md", "rove/tui"],
              ["TUI-STATUS.md", "rove/tui/status"],
              ["TUI-SESSIONS.md", "rove/tui/sessions"],
              ["TUI-INBOX.md", "rove/tui/inbox"],
              ["TUI-FILES.md", "rove/tui/files"],
              ["TUI-TABS.md", "rove/tui/tabs"],
              ["TUI-PAGES.md", "rove/tui/pages"],
              ["TUI-SETTINGS.md", "rove/tui/settings"],
            ],
          },
          {
            title: "Sessions that survive",
            pages: [
              ["SESSIONS.md", "rove/sessions"],
              ["SESSIONS-DETACH.md", "rove/sessions/detach"],
              ["SESSIONS-RESUME.md", "rove/sessions/resume"],
            ],
          },
          {
            title: "Worktrees",
            pages: [
              ["WORKTREES.md", "rove/worktrees"],
              ["WORKTREES-FORK.md", "rove/worktrees/fork"],
              ["WORKTREES-FORK-MESSAGE.md", "rove/worktrees/fork-message"],
              ["WORKTREES-LAND.md", "rove/worktrees/land"],
              ["WORKTREES-REMOVE.md", "rove/worktrees/remove"],
              ["WORKTREES-REWIND.md", "rove/worktrees/rewind"],
              ["WORKTREES-CHECKPOINTS.md", "rove/worktrees/checkpoints"],
              ["WORKTREES-LAYERFS.md", "rove/worktrees/layerfs"],
            ],
          },
          {
            title: "Engines",
            pages: [
              ["ENGINES.md", "rove/engines"],
              ["ENGINES-PICKING.md", "rove/engines/picking"],
              ["ENGINES-EFFORT.md", "rove/engines/effort"],
              ["ENGINES-CHANGE.md", "rove/engines/change"],
              ["ENGINES-PERMISSIONS.md", "rove/engines/permissions"],
              ["ENGINES-TRUST.md", "rove/engines/trust"],
              ["ENGINES-CATALOG.md", "rove/engines/catalog"],
              ["ENGINES-QUOTA.md", "rove/engines/quota"],
              ["ENGINES-USAGE.md", "rove/engines/usage"],
              ["ENGINES-HANDOFF.md", "rove/engines/handoff"],
              ["ENGINES-PROFILES.md", "rove/engines/profiles"],
              ["ENGINES-ACTIVITY.md", "rove/engines/activity"],
              ["ENGINES-RESUME.md", "rove/engines/resume"],
              ["ENGINES-CUSTOM.md", "rove/engines/custom"],
            ],
          },
        ],
      },
      {
        title: "Review and browser",
        pages: [
          {
            title: "Diff review",
            pages: [
              ["REVIEW.md", "rove/review"],
              ["REVIEW-PR-CHECKS.md", "rove/review/pr-checks"],
              ["REVIEW-AUTO-FIX-CI.md", "rove/review/auto-fix-ci"],
              ["REVIEW-QUEUE.md", "rove/review/queue"],
              ["REVIEW-TUI.md", "rove/review/tui"],
            ],
          },
          {
            title: "Side-panel browser",
            pages: [
              ["BROWSER.md", "rove/browser"],
              ["BROWSER-DEV-SERVERS.md", "rove/browser/dev-servers"],
              ["BROWSER-DEV-MACHINES.md", "rove/browser/other-computers"],
              ["BROWSER-DEV-ADDRESSES.md", "rove/browser/preview-addresses"],
              ["BROWSER-MARKUP.md", "rove/browser/markup"],
              ["BROWSER-PREVIEW.md", "rove/browser/preview"],
              ["BROWSER-AGENT.md", "rove/browser/agent"],
            ],
          },
        ],
      },
      {
        title: "Automation",
        pages: [
          {
            title: "Routines",
            pages: [
              ["ROUTINES.md", "rove/routines"],
              ["ROUTINES-SCHEDULE.md", "rove/routines/schedule"],
              ["ROUTINES-PRECHECK.md", "rove/routines/precheck"],
              ["ROUTINES-SCRIPT.md", "rove/routines/script"],
              ["ROUTINES-REPORTS.md", "rove/routines/reports"],
              ["ROUTINES-SESSIONS.md", "rove/routines/sessions"],
              ["ROUTINES-EVENTS.md", "rove/routines/events"],
              ["ROUTINES-INBOX.md", "rove/routines/inbox"],
              ["ROUTINES-INBOX-WEBHOOKS.md", "rove/routines/inbox-webhooks"],
              ["ROUTINES-INBOX-BOTS.md", "rove/routines/inbox-bots"],
            ],
          },
          {
            title: "Bots",
            pages: [
              ["BOTS.md", "rove/bots"],
              ["BOTS-GROUPS.md", "rove/bots/groups"],
              ["BOTS-GROUPS-REPLIES.md", "rove/bots/group-replies"],
              ["BOTS-GROUPS-TOOLS.md", "rove/bots/group-tools"],
              ["BOTS-GROUPS-BOARD.md", "rove/bots/group-board"],
              ["BOTS-CARDS.md", "rove/bots/cards"],
              ["BOTS-REACTIONS.md", "rove/bots/reactions"],
              ["BOTS-PACKAGES.md", "rove/bots/packages"],
              ["BOTS-ENGINES.md", "rove/bots/engines"],
              ["BOTS-MAGPIE.md", "rove/bots/magpie"],
              ["BOTS-PANEL.md", "rove/bots/panel"],
              ["BOTS-QUESTIONS.md", "rove/bots/questions"],
              ["BOTS-CONVERSATIONS.md", "rove/bots/conversations"],
              ["BOTS-CONNECTORS.md", "rove/bots/connectors"],
              ["BOTS-FACES.md", "rove/bots/faces"],
              ["BOTS-CHECKINS.md", "rove/bots/check-ins"],
              ["BOTS-MANAGE.md", "rove/bots/manage"],
              ["BOTS-CLI.md", "rove/bots/commands"],
            ],
          },
          {
            title: "Orchestrating agents",
            pages: [
              ["ORCHESTRATION.md", "rove/orchestration"],
              ["ORCHESTRATION-FAN-OUT.md", "rove/orchestration/fan-out"],
              ["ORCHESTRATION-REPORTS.md", "rove/orchestration/reports"],
              ["ORCHESTRATION-BATCH.md", "rove/orchestration/batch"],
              ["ORCHESTRATION-WORKFLOWS.md", "rove/orchestration/workflows"],
              ["ORCHESTRATION-WORKFLOWS-SCRIPT.md", "rove/orchestration/workflow-script"],
              ["ORCHESTRATION-WORKFLOWS-RESUME.md", "rove/orchestration/workflow-resume"],
            ],
          },
          ["WORK-TRACKING.md", "rove/work-tracking"],
          {
            title: "Sharing",
            pages: [
              ["SHARING.md", "rove/sharing"],
              ["SHARING-WATCH.md", "rove/sharing/watch"],
              ["SHARING-TOGETHER.md", "rove/sharing/together"],
            ],
          },
        ],
      },
      {
        title: "Clients",
        pages: [
          {
            title: "Web client",
            pages: [
              ["WEB.md", "rove/web"],
              ["WEB-SIDEBAR.md", "rove/web/sidebar"],
              ["WEB-NEW-SESSION.md", "rove/web/new-session"],
              ["WEB-CHAT.md", "rove/web/chat"],
              ["WEB-BLOCKS.md", "rove/web/blocks"],
              ["WEB-CHAT-SENDING.md", "rove/web/chat-sending"],
              ["WEB-SEARCH.md", "rove/web/search"],
              ["WEB-DICTATION.md", "rove/web/dictation"],
              ["WEB-PHONE-LAYOUT.md", "rove/web/phone-layout"],
              ["WEB-PHONE.md", "rove/web/phone"],
              ["WEB-SECURITY.md", "rove/web/security"],
              ["WEB-EMBED.md", "rove/web/embed"],
            ],
          },
          {
            title: "Files",
            pages: [
              ["WEB-FILES.md", "rove/web/files"],
              ["WEB-FILES-SEARCH.md", "rove/web/files-search"],
              ["WEB-FILES-EDIT.md", "rove/web/files-edit"],
            ],
          },
          {
            title: "Project docs",
            pages: [
              ["WEB-DOCS.md", "rove/web/docs"],
              ["WEB-DOCS-NOTES.md", "rove/web/docs-notes"],
              ["WEB-DOCS-HISTORY.md", "rove/web/docs-history"],
              ["WEB-DOCS-SHARE.md", "rove/web/docs-share"],
            ],
          },
          {
            title: "Desktop app",
            pages: [
              ["DESKTOP.md", "rove/desktop"],
              ["DESKTOP-SHORTCUTS.md", "rove/desktop/shortcuts"],
              ["DESKTOP-DIAGNOSTICS.md", "rove/desktop/diagnostics"],
              ["DESKTOP-BUILD.md", "rove/desktop/build"],
            ],
          },
          ["IOS.md", "rove/ios"],
          ["ANDROID.md", "rove/android"],
          {
            title: "Machines",
            pages: [
              ["MACHINES.md", "rove/machines"],
              ["MACHINES-RUN.md", "rove/machines/run"],
              ["MACHINES-WORKSPACE.md", "rove/machines/workspace"],
              ["MACHINES-INBOUND.md", "rove/machines/inbound"],
              ["MACHINES-EXEC.md", "rove/machines/exec"],
              ["MACHINES-RELAY.md", "rove/machines/relay"],
              ["MACHINES-RELAY-ACCESS.md", "rove/machines/relay-access"],
              ["MACHINES-TUNNEL.md", "rove/machines/reverse-tunnel"],
              ["MACHINES-SANDBOX.md", "rove/machines/e2b"],
              ["MACHINES-SANDBOX-IDLE.md", "rove/machines/sandbox-idle"],
              ["MACHINES-SANDBOX-DAYTONA.md", "rove/machines/daytona"],
              ["MACHINES-WINDOWS.md", "rove/machines/windows"],
            ],
          },
        ],
      },
      {
        title: "Connectors",
        pages: [
          {
            title: "WeChat (微信)",
            pages: [
              ["WEIXIN.md", "rove/weixin"],
              ["WEIXIN-COMMANDS.md", "rove/weixin/commands"],
              ["WEIXIN-PUSH.md", "rove/weixin/push"],
            ],
          },
          ["LARK.md", "rove/lark"],
          ["MCP.md", "rove/mcp"],
        ],
      },
      {
        title: "Customize",
        pages: [
          {
            title: "Spaces",
            pages: [
              ["SPACES.md", "rove/spaces"],
              ["SPACES-BUTTONS.md", "rove/spaces/buttons"],
              ["SPACES-SHARE.md", "rove/spaces/share"],
              ["SPACES-WRITE.md", "rove/spaces/write"],
            ],
          },
          {
            title: "Themes",
            pages: [
              ["themes.md", "rove/themes"],
              ["THEME-PACKAGES.md", "rove/themes/packages"],
              ["THEME-IMPORT.md", "rove/themes/import"],
            ],
          },
          {
            title: "Configuration",
            pages: [
              ["CONFIGURATION.md", "rove/configuration"],
              ["CONFIGURATION-REFERENCE.md", "rove/configuration/settings"],
              ["CONFIGURATION-NOTIFICATIONS.md", "rove/configuration/notifications"],
              ["CONFIGURATION-INTEGRATIONS.md", "rove/configuration/integrations"],
            ],
          },
          {
            title: "Keybindings",
            pages: [
              ["KEYBINDINGS.md", "rove/keybindings"],
              ["KEYBINDINGS-PANES.md", "rove/keybindings/panes"],
              ["KEYBINDINGS-DESKTOP.md", "rove/keybindings/desktop"],
              ["KEYBINDINGS-CUSTOM.md", "rove/keybindings/customizing"],
            ],
          },
        ],
      },
      {
        title: "Reference",
        pages: [
          {
            title: "CLI",
            pages: [
              ["CLI.md", "rove/cli"],
              ["CLI-COMMANDS.md", "rove/cli/commands"],
              ["CLI-DAEMON.md", "rove/cli/daemon"],
              ["CLI-DAEMON-VERSIONS.md", "rove/cli/daemon-versions"],
            ],
          },
          {
            title: "rove api",
            pages: [
              ["API.md", "rove/api"],
              ["API-CONTRACT.md", "rove/api/contract"],
              ["API-READ.md", "rove/api/read"],
              ["API-CREATE.md", "rove/api/create"],
              ["API-DRIVE.md", "rove/api/drive"],
              ["API-LIFECYCLE.md", "rove/api/lifecycle"],
              ["API-TRACKING.md", "rove/api/tracking"],
            ],
          },
        ],
      },
      {
        title: "Help",
        pages: [
          {
            title: "Troubleshooting",
            pages: [
              ["TROUBLESHOOTING.md", "rove/troubleshooting"],
              ["TROUBLESHOOTING-INSTALL.md", "rove/troubleshooting/install"],
              ["TROUBLESHOOTING-WINDOWS.md", "rove/troubleshooting/windows"],
              ["TROUBLESHOOTING-DAEMON.md", "rove/troubleshooting/daemon"],
              ["TROUBLESHOOTING-SESSIONS.md", "rove/troubleshooting/sessions"],
              ["TROUBLESHOOTING-TERMINAL.md", "rove/troubleshooting/terminal"],
            ],
          },
          ["PRIVACY.md", "rove/privacy"],
        ],
      },
      {
        title: "Project",
        pages: [
          ["ROADMAP.md", "rove/roadmap"],
          ["GROUND-TRUTH.md", "rove/ground-truth"],
        ],
      },
    ],
  },
  {
    dir: "mods",
    title: "Mods",
    description: "Find, write and publish Rove mods",
    sections: [
      {
        title: "Finding mods",
        pages: [["MOD-DIRECTORY.md", "mods/directory"]],
      },
      {
        title: "Mod development",
        pages: [
          {
            title: "Authoring",
            pages: [
              ["MOD-AUTHORING.md", "mods/authoring"],
              ["MOD-MANIFEST.md", "mods/authoring/manifest"],
              ["MOD-CALLBACKS.md", "mods/authoring/events"],
              ["MOD-UI.md", "mods/authoring/ui"],
              ["MOD-PROCESS.md", "mods/authoring/process"],
              ["MOD-WIDGETS.md", "mods/authoring/widgets"],
            ],
          },
          ["MOD-EVENTS.md", "mods/events"],
          ["MOD-SDK.md", "mods/sdk"],
        ],
      },
    ],
  },
]

const SECTIONS = MODULES.flatMap((m) => m.sections)

const isFolder = (entry) => !Array.isArray(entry)
const PAGES = new Map(SECTIONS.flatMap((section) => section.pages.flatMap((e) => (isFolder(e) ? e.pages : [e]))))
const FOLDER_INDEX_SLUGS = new Set(SECTIONS.flatMap((s) => s.pages.filter(isFolder).map((f) => f.pages[0][1])))
const outFile = (slug) => join(docsOutDir, FOLDER_INDEX_SLUGS.has(slug) ? `${slug}/index.mdx` : `${slug}.mdx`)

const PAGE_BY_LOWER_NAME = new Map([...PAGES].map(([name, slug]) => [name.toLowerCase(), slug]))
const toMdxPage = createMdxConverter({ pageByLowerName: PAGE_BY_LOWER_NAME, repoBlob, referencedAssets })

await mkdir(docsOutDir, { recursive: true })
await Promise.all(
  (await readdir(docsOutDir)).map((entry) => rm(join(docsOutDir, entry), { recursive: true, force: true })),
)
let quickStart = null
const lastModifiedByPath = {}
const lastModifiedMap = await loadLastModifiedMap(repoRoot, [...PAGES.keys()], historyUnavailable)
const pageWrites = []
for (const [sourceFile, slug] of PAGES) {
  const markdown = await readFile(join(docsSourceDir, sourceFile), "utf8")
  const page = toMdxPage(markdown, sourceFile)
  const modified = lastModifiedMap.get(sourceFile) ?? null
  if (modified) lastModifiedByPath[`/${slug}`] = modified
  if (slug.endsWith("/quick-start")) {
    quickStart = page
    if (modified) lastModifiedByPath["/"] = modified
  }
  pageWrites.push([outFile(slug), page, sourceFile, slug])
}
await Promise.all(
  [...new Set(pageWrites.map(([target]) => dirname(target)))].map((dir) => mkdir(dir, { recursive: true })),
)
await Promise.all(
  pageWrites.map(async ([target, page, sourceFile, slug]) => {
    await writeFile(target, page, "utf8")
    console.log(`synced docs/${sourceFile} → content/docs/${slug}`)
  }),
)

await writeFile(join(docsOutDir, "index.mdx"), quickStart, "utf8")
console.log("synced docs/QUICKSTART.md → content/docs/index.mdx (docs home)")

for (const module of MODULES) {
  const meta = {
    title: module.title,
    description: module.description,
    root: true,
    pages: module.sections.flatMap((section) => [
      `---${section.title}---`,
      ...section.pages.map((e) => (isFolder(e) ? e.pages[0][1] : e[1]).slice(module.dir.length + 1)),
    ]),
  }
  for (const folder of module.sections.flatMap((s) => s.pages.filter(isFolder))) {
    const [[, indexSlug], ...children] = folder.pages
    const folderMeta = { title: folder.title, pages: children.map(([, slug]) => posix.relative(indexSlug, slug)) }
    await mkdir(join(docsOutDir, indexSlug), { recursive: true })
    await writeFile(join(docsOutDir, indexSlug, "meta.json"), `${JSON.stringify(folderMeta, null, 2)}\n`, "utf8")
  }
  await mkdir(join(docsOutDir, module.dir), { recursive: true })
  await writeFile(join(docsOutDir, module.dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8")
  console.log(`wrote content/docs/${module.dir}/meta.json`)
}
const meta = { title: "Rove docs", pages: MODULES.map((m) => m.dir) }
await writeFile(join(docsOutDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8")
console.log("wrote content/docs/meta.json")

await writeFile(join(packageDir, "lib/last-modified.json"), `${JSON.stringify(lastModifiedByPath, null, 2)}\n`, "utf8")
console.log(
  historyUnavailable
    ? "wrote lib/last-modified.json (empty — no per-file git history available)"
    : `wrote lib/last-modified.json (${Object.keys(lastModifiedByPath).length} pages)`,
)

await Promise.all(
  [...referencedAssets].sort().map(async (asset) => {
    const out = join(assetsOutDir, asset)
    await mkdir(dirname(out), { recursive: true })
    await copyFile(join(docsSourceDir, "assets", asset), out)
    console.log(`copied docs/assets/${asset} → public/docs-assets/${asset}`)
  }),
)
