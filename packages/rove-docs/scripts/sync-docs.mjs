
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repoRoot = resolve(packageDir, "../..")
const docsSourceDir = join(repoRoot, "docs")
const docsOutDir = join(packageDir, "content/docs")
const assetsOutDir = join(packageDir, "public/docs-assets")

const repoBlob = "https://github.com/Sma1lboy/rove/blob/main/"

const historyUnavailable = (() => {
  const git = (args) =>
    execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).trim() === "false") return false
    console.log("shallow checkout — fetching commit history for page dates")
    git(["fetch", "--unshallow", "--filter=blob:none", "--quiet"])
    return git(["rev-parse", "--is-shallow-repository"]).trim() !== "false"
  } catch (error) {
    console.warn(`no git history for page dates, shipping without them: ${error.message}`)
    return true
  }
})()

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
              ["WORKTREES-LAND.md", "rove/worktrees/land"],
              ["WORKTREES-REMOVE.md", "rove/worktrees/remove"],
              ["WORKTREES-CHECKPOINTS.md", "rove/worktrees/checkpoints"],
              ["WORKTREES-LAYERFS.md", "rove/worktrees/layerfs"],
            ],
          },
          {
            title: "Engines",
            pages: [
              ["ENGINES.md", "rove/engines"],
              ["ENGINES-PICKING.md", "rove/engines/picking"],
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
            ],
          },
          {
            title: "Orchestrating agents",
            pages: [
              ["ORCHESTRATION.md", "rove/orchestration"],
              ["ORCHESTRATION-FAN-OUT.md", "rove/orchestration/fan-out"],
              ["ORCHESTRATION-REPORTS.md", "rove/orchestration/reports"],
              ["ORCHESTRATION-BATCH.md", "rove/orchestration/batch"],
            ],
          },
          ["WORK-TRACKING.md", "rove/work-tracking"],
        ],
      },
      {
        title: "Clients",
        pages: [
          {
            title: "Web client",
            pages: [
              ["WEB.md", "rove/web"],
              ["WEB-DICTATION.md", "rove/web/dictation"],
              ["WEB-SECURITY.md", "rove/web/security"],
              ["WEB-PHONE.md", "rove/web/phone"],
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
              ["MACHINES-TUNNEL.md", "rove/machines/reverse-tunnel"],
              ["MACHINES-SANDBOX.md", "rove/machines/e2b"],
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
        ],
      },
      {
        title: "Customize",
        pages: [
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
    dir: "plugins",
    title: "Plugins",
    description: "Find, write and publish Rove plugins",
    sections: [
      {
        title: "Finding plugins",
        pages: [
          ["PLUGIN-DIRECTORY.md", "plugins/directory"],
        ],
      },
      {
        title: "Plugin development",
        pages: [
          {
            title: "Authoring",
            pages: [
              ["PLUGIN-AUTHORING.md", "plugins/authoring"],
              ["PLUGIN-MANIFEST.md", "plugins/authoring/manifest"],
              ["PLUGIN-CALLBACKS.md", "plugins/authoring/events"],
              ["PLUGIN-UI.md", "plugins/authoring/ui"],
              ["PLUGIN-MODS.md", "plugins/authoring/mods"],
            ],
          },
          ["PLUGIN-EVENTS.md", "plugins/events"],
          ["PLUGIN-SDK.md", "plugins/sdk"],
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

function rewriteTarget(target) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) return target

  const hashIndex = target.indexOf("#")
  const anchor = hashIndex === -1 ? "" : target.slice(hashIndex)
  let path = hashIndex === -1 ? target : target.slice(0, hashIndex)

  let repoRelativeBase = "docs/"
  if (path.startsWith("../")) {
    repoRelativeBase = ""
    path = path.replace(/^(?:\.\.\/)+/, "")
  } else if (path.startsWith("docs/")) {
    path = path.slice("docs/".length)
  } else if (path.startsWith("./")) {
    path = path.slice("./".length)
  }

  if (path.startsWith("assets/")) return `${rewriteAssetTarget(path)}${anchor}`

  const slug = PAGE_BY_LOWER_NAME.get(basename(path).toLowerCase())
  if (slug && !path.includes("/")) return `/${slug}${anchor}`

  if (path.startsWith("packages/") || path.startsWith("scripts/")) {
    return `${repoBlob}${path}${anchor}`
  }
  if (path.startsWith("src/")) {
    return `${repoBlob}packages/rove/${path}${anchor}`
  }

  if (/\.mdx?$/i.test(path) || repoRelativeBase === "") {
    return `${repoBlob}${repoRelativeBase}${path}${anchor}`
  }

  return target
}

function rewriteAssetTarget(target) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) return target
  const path = target.startsWith("./") ? target.slice("./".length) : target
  if (path.startsWith("assets/")) {
    referencedAssets.add(path.slice("assets/".length))
    return `/docs-assets/${path.slice("assets/".length)}`
  }
  return target
}

function rewriteMdxLines(markdown) {
  let inFence = false
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) inFence = !inFence
      if (inFence) return line
      return line
        .replace(/\b(src|poster)=(['"])([^'"]+)\2/g, (_match, attribute, quote, target) => {
          return `${attribute}=${quote}${rewriteAssetTarget(target)}${quote}`
        })
        .replace(/<(https?:\/\/[^>\s]+)>/g, "[$1]($1)")
    })
    .join("\n")
}

function rewriteLinks(markdown) {
  return (
    markdown
      .replace(
        /(!?)\[([^\]]*)\]\((<)?([^)\s>]+)(>)?((?:\s+"[^"]*")?)\)/g,
        (match, bang, text, _open, target, _close, title) =>
          bang ? `![${text}](${rewriteAssetTarget(target)}${title})` : `[${text}](${rewriteTarget(target)}${title})`,
      )
      .replace(/^(\[[^\]]+\]:\s+)(\S+)/gm, (match, label, target) => `${label}${rewriteTarget(target)}`)
  )
}

function lastModified(sourceFile) {
  if (historyUnavailable) return null
  const iso = execFileSync("git", ["log", "-1", "--format=%cs", "--", `docs/${sourceFile}`], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim()
  return iso || null
}

function toMdxPage(markdown, sourceFile) {
  const h1 = markdown.match(/^# (.+)$/m)
  if (!h1) throw new Error(`${sourceFile}: no H1 found to derive the page title`)
  const title = h1[1].trim()
  const body = markdown.replace(/^# .+\r?\n(?:\r?\n)*/m, "")

  const frontmatter = [
    "---",
    "# Generated by packages/rove-docs/scripts/sync-docs.mjs from",
    `# docs/${sourceFile} — edit the source, not this file.`,
    `title: "${title.replace(/"/g, '\\"')}"`,
    "---",
    "",
  ].join("\n")

  return `${frontmatter}${rewriteMdxLines(rewriteLinks(body))}`
}

await mkdir(docsOutDir, { recursive: true })
for (const entry of await readdir(docsOutDir)) {
  await rm(join(docsOutDir, entry), { recursive: true, force: true })
}
let quickStart = null
const lastModifiedByPath = {}
for (const [sourceFile, slug] of PAGES) {
  const markdown = await readFile(join(docsSourceDir, sourceFile), "utf8")
  const page = toMdxPage(markdown, sourceFile)
  const modified = lastModified(sourceFile)
  if (modified) lastModifiedByPath[`/${slug}`] = modified
  if (slug.endsWith("/quick-start")) {
    quickStart = page
    if (modified) lastModifiedByPath["/"] = modified
  }
  await mkdir(dirname(outFile(slug)), { recursive: true })
  await writeFile(outFile(slug), page, "utf8")
  console.log(`synced docs/${sourceFile} → content/docs/${slug}`)
}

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
    const folderMeta = { title: folder.title, pages: children.map(([, slug]) => slug.slice(indexSlug.length + 1)) }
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

for (const asset of [...referencedAssets].sort()) {
  const out = join(assetsOutDir, asset)
  await mkdir(dirname(out), { recursive: true })
  await copyFile(join(docsSourceDir, "assets", asset), out)
  console.log(`copied docs/assets/${asset} → public/docs-assets/${asset}`)
}
