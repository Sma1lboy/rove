import { execFile, execFileSync, spawn } from "node:child_process"
import { basename } from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export function checkHistoryUnavailable(repoRoot) {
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
}

export async function loadLastModifiedMap(repoRoot, sourceFiles, historyUnavailable) {
  const out = new Map()
  if (historyUnavailable) return out
  const remaining = new Set(sourceFiles.map((f) => `docs/${f}`))
  await new Promise((resolve, reject) => {
    const child = spawn(
      "git",
      ["-c", "core.quotepath=false", "log", "-n", "500", "--no-renames", "--format=%x00%cs", "--name-only", "--", "docs"],
      { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] },
    )
    let currentDate = null
    let carry = ""
    let stopped = false
    const handleLine = (line) => {
      if (!line || stopped) return
      if (line.charCodeAt(0) === 0) {
        currentDate = line.slice(1).trim() || null
        return
      }
      if (currentDate && remaining.delete(line)) {
        out.set(line.slice("docs/".length), currentDate)
        if (remaining.size === 0) {
          stopped = true
          child.kill()
        }
      }
    }
    child.stdout.on("data", (chunk) => {
      if (stopped) return
      const text = carry + chunk.toString("utf8")
      const lines = text.split("\n")
      carry = lines.pop() ?? ""
      for (const line of lines) handleLine(line)
    })
    child.on("error", reject)
    child.on("close", () => {
      if (carry && !stopped) handleLine(carry)
      resolve()
    })
  })
  if (remaining.size > 0) {
    await Promise.all(
      [...remaining].map(async (rel) => {
        const { stdout } = await execFileAsync("git", ["log", "-1", "--format=%cs", "--", rel], {
          cwd: repoRoot,
          encoding: "utf8",
        })
        const iso = stdout.trim()
        if (iso) out.set(rel.slice("docs/".length), iso)
      }),
    )
  }
  return out
}

export function pageDescription(body, max = 160) {
  const paragraph = body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(?:[!<|#>]|\s*```|\s*~~~|[-*+]\s|\d+\.\s|\[!|---+$|\*\*\*+$)/.test(p))
  if (!paragraph) return null
  const text = paragraph
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`
}

export function createMdxConverter({ pageByLowerName, repoBlob, referencedAssets }) {
  function rewriteAssetTarget(target) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) return target
    const path = target.startsWith("./") ? target.slice("./".length) : target
    if (path.startsWith("assets/")) {
      referencedAssets.add(path.slice("assets/".length))
      return `/docs-assets/${path.slice("assets/".length)}`
    }
    return target
  }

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

    const slug = pageByLowerName.get(basename(path).toLowerCase())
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
    return markdown
      .replace(
        /(!?)\[([^\]]*)\]\((<)?([^)\s>]+)(>)?((?:\s+"[^"]*")?)\)/g,
        (match, bang, text, _open, target, _close, title) =>
          bang ? `![${text}](${rewriteAssetTarget(target)}${title})` : `[${text}](${rewriteTarget(target)}${title})`,
      )
      .replace(/^(\[[^\]]+\]:\s+)(\S+)/gm, (match, label, target) => `${label}${rewriteTarget(target)}`)
  }

  return function toMdxPage(markdown, sourceFile) {
    const h1 = markdown.match(/^# (.+)$/m)
    if (!h1) throw new Error(`${sourceFile}: no H1 found to derive the page title`)
    const title = h1[1].trim()
    const body = markdown.replace(/^# .+\r?\n(?:\r?\n)*/m, "")
    const description = pageDescription(body)

    const frontmatter = [
      "---",
      "# Generated by packages/rove-docs/scripts/sync-docs.mjs from",
      `# docs/${sourceFile} — edit the source, not this file.`,
      `title: "${title.replace(/"/g, '\\"')}"`,
      ...(description ? [`description: ${JSON.stringify(description)}`] : []),
      "---",
      "",
    ].join("\n")

    return `${frontmatter}${rewriteMdxLines(rewriteLinks(body))}`
  }
}
