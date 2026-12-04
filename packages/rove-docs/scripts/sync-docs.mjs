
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
          ["CONCEPTS.md", "rove/concepts"],
          ["TUI.md", "rove/tui"],
          ["KEYBINDINGS.md", "rove/keybindings"],
        ],
      },
      {
        title: "Using Rove",
        pages: [
          ["CLI.md", "rove/cli"],
          ["CONFIGURATION.md", "rove/configuration"],
          ["ENGINES.md", "rove/engines"],
          ["WORKTREES.md", "rove/worktrees"],
          ["MACHINES.md", "rove/machines"],
          ["IOS.md", "rove/ios"],
          ["ANDROID.md", "rove/android"],
          ["WEB.md", "rove/web"],
          ["DESKTOP.md", "rove/desktop"],
          ["REVIEW.md", "rove/review"],
          ["BROWSER.md", "rove/browser"],
          ["WEIXIN.md", "rove/weixin"],
          ["LARK.md", "rove/lark"],
          ["themes.md", "rove/themes"],
          ["SESSIONS.md", "rove/sessions"],
        ],
      },
      {
        title: "Automating",
        pages: [
          ["ORCHESTRATION.md", "rove/orchestration"],
          ["ROUTINES.md", "rove/routines"],
          ["API.md", "rove/api"],
          ["WORK-TRACKING.md", "rove/work-tracking"],
        ],
      },
      {
        title: "Help",
        pages: [
          ["TROUBLESHOOTING.md", "rove/troubleshooting"],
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
        pages: [["PLUGIN-DIRECTORY.md", "plugins/directory"]],
      },
      {
        title: "Plugin development",
        pages: [
          ["PLUGIN-AUTHORING.md", "plugins/authoring"],
          ["PLUGIN-EVENTS.md", "plugins/events"],
          ["PLUGIN-SDK.md", "plugins/sdk"],
        ],
      },
    ],
  },
]

const SECTIONS = MODULES.flatMap((m) => m.sections)

const PAGES = new Map(SECTIONS.flatMap((section) => section.pages))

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
  await mkdir(dirname(join(docsOutDir, `${slug}.mdx`)), { recursive: true })
  await writeFile(join(docsOutDir, `${slug}.mdx`), page, "utf8")
  console.log(`synced docs/${sourceFile} → content/docs/${slug}.mdx`)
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
      ...section.pages.map(([, slug]) => slug.slice(module.dir.length + 1)),
    ]),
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
