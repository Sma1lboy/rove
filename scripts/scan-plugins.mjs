#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parse } from "smol-toml"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const OUT_PATH = join(repoRoot, "docs", "PLUGIN-DIRECTORY.md")
const JSON_PATH = join(repoRoot, "packages", "rove-landing", "plugins.json")

const TOPIC = "rove-plugin"
const MANIFEST_NAME = "rove-plugin.toml"
const SEARCH_LIMIT = 100

const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || ""

function apiHeaders() {
  const headers = { accept: "application/vnd.github+json", "user-agent": "rove-plugin-directory" }
  if (token) headers.authorization = `Bearer ${token}`
  return headers
}

export async function fetchTopicRepos(fetchImpl = fetch) {
  const url = `https://api.github.com/search/repositories?q=topic:${TOPIC}&per_page=${SEARCH_LIMIT}`
  const res = await fetchImpl(url, { headers: apiHeaders() })
  if (!res.ok) throw new Error(`GitHub topic search failed: HTTP ${res.status}`)
  const body = await res.json()
  if (!Array.isArray(body.items)) throw new Error("GitHub topic search returned no items array")
  if (body.incomplete_results !== false) throw new Error("GitHub topic search returned incomplete results")
  if (!Number.isSafeInteger(body.total_count) || body.total_count < 0) {
    throw new Error("GitHub topic search returned an invalid total count")
  }
  if (body.total_count > SEARCH_LIMIT) {
    throw new Error(`GitHub topic search exceeds the ${SEARCH_LIMIT}-repository limit; pagination is required`)
  }
  if (body.items.length !== body.total_count) throw new Error("GitHub topic search result count does not match total")
  if (body.items.some((repo) => typeof repo?.full_name !== "string" || !repo.full_name)) {
    throw new Error("GitHub topic search returned a repository without a full name")
  }
  return body.items
    .map((repo) => ({
      fullName: repo.full_name,
      url: typeof repo.html_url === "string" ? repo.html_url : `https://github.com/${repo.full_name}`,
      description: typeof repo.description === "string" ? repo.description : "",
    }))
    .sort((a, b) => a.fullName.toLowerCase().localeCompare(b.fullName.toLowerCase()))
}

async function fetchManifestText(ref, fetchImpl) {
  const [owner, repo, ...dir] = ref.split("/")
  const url = `https://raw.githubusercontent.com/${[owner, repo, "HEAD", ...dir, MANIFEST_NAME].join("/")}`
  const res = await fetchImpl(url, { headers: { "user-agent": "rove-plugin-directory" } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`manifest fetch failed for ${ref}: HTTP ${res.status}`)
  return res.text()
}

export async function fetchManifest(ref, fetchImpl = fetch) {
  const text = await fetchManifestText(ref, fetchImpl)
  return text === null ? null : readManifestHeader(text)
}

export async function fetchFolders(fullName, fetchImpl = fetch) {
  const res = await fetchImpl(`https://api.github.com/repos/${fullName}/contents`, { headers: apiHeaders() })
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`folder listing failed for ${fullName}: HTTP ${res.status}`)
  const entries = await res.json()
  if (!Array.isArray(entries)) throw new Error(`folder listing for ${fullName} is not an array`)
  return entries
    .filter((entry) => entry?.type === "dir" && typeof entry.name === "string" && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort()
}

const KINDS = ["mod", "pages", "panes", "actions", "events", "engines"]

function listed(repo, ref, text) {
  const tables = parse(text)
  return {
    ...repo,
    ref,
    url: ref === repo.fullName ? repo.url : `${repo.url}/tree/HEAD/${ref.split("/").slice(2).join("/")}`,
    manifest: readManifestHeader(text),
    kinds: KINDS.filter((kind) => tables[kind] !== undefined),
  }
}

export function readManifestHeader(text) {
  return Object.fromEntries(Object.entries(parse(text)).filter(([, value]) => typeof value === "string"))
}

function cell(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[{}`]/g, (char) => ({ "{": "&#123;", "}": "&#125;", "`": "&#96;" })[char])
    .replace(/\s+/g, " ")
    .trim()
}

function pluginLabel(entry) {
  const manifest = entry.manifest
  const name = manifest?.name?.trim()
  const id = manifest?.id?.trim()
  if (name && id && name !== id) return `${cell(name)} (\`${cell(id)}\`)`
  return cell(name || id || entry.fullName.split("/").pop())
}

export function renderPage(plugins) {
  const rows = plugins.map((entry) => {
    const manifest = entry.manifest
    const version = manifest?.version?.trim()
    const description = manifest?.description?.trim() || entry.description.trim()
    return [
      pluginLabel(entry),
      cell(version) || "—",
      `[${cell(entry.ref ?? entry.fullName)}](${entry.url})`,
      cell(description) || "—",
    ]
  })
  const table = rows.map((row) => `| ${row.join(" | ")} |`).join("\n")
  return [
    "# Plugin directory",
    "",
    "Every public GitHub repository carrying the",
    `[\`${TOPIC}\`](https://github.com/topics/${TOPIC}) topic, with the version its`,
    `\`${MANIFEST_NAME}\` declares. Install one with \`rove plugin install owner/repo\`;`,
    "the same topic drives the in-TUI marketplace and [rove.run/plugins](https://rove.run/plugins).",
    "",
    "Generated by `scripts/scan-plugins.mjs` — edit the script, not this page.",
    "",
    "| Plugin | Version | Repository | Description |",
    "| --- | --- | --- | --- |",
    table,
    "",
  ].join("\n")
}

function readCurrentPage(outPath) {
  try {
    return readFileSync(outPath, "utf8")
  } catch {
    return null
  }
}

export async function collectPlugins(fetchImpl = fetch) {
  const repos = await fetchTopicRepos(fetchImpl)
  const plugins = []
  for (const repo of repos) {
    const root = await fetchManifestText(repo.fullName, fetchImpl)
    if (root !== null) {
      plugins.push(listed(repo, repo.fullName, root))
      continue
    }
    const found = []
    for (const folder of await fetchFolders(repo.fullName, fetchImpl)) {
      const ref = `${repo.fullName}/${folder}`
      const text = await fetchManifestText(ref, fetchImpl)
      if (text !== null) found.push(listed(repo, ref, text))
    }
    plugins.push(...(found.length ? found : [{ ...repo, manifest: null }]))
  }
  return plugins
}

const ICON = /^[\w-][\w./-]*\.(?:svg|png)$/

export function renderJson(plugins) {
  const mods = plugins
    .filter((entry) => entry.manifest)
    .map((entry) => {
      const { id, name, version, min_rove_version, description, icon } = entry.manifest
      const [owner, repo, ...dir] = entry.ref.split("/")
      return {
        ref: entry.ref,
        id,
        name,
        version,
        minRove: min_rove_version,
        description: description?.trim() || entry.description.trim(),
        icon:
          icon && ICON.test(icon) && !icon.includes("..")
            ? `https://raw.githubusercontent.com/${[owner, repo, "HEAD", ...dir, icon].join("/")}`
            : undefined,
        kinds: entry.kinds,
      }
    })
  return `${JSON.stringify(mods, null, 2)}\n`
}

export async function run({
  check = false,
  fetchImpl = fetch,
  outPath = OUT_PATH,
  jsonPath = outPath === OUT_PATH ? JSON_PATH : outPath.replace(/\.md$/, ".json"),
  log = console.log,
} = {}) {
  const plugins = await collectPlugins(fetchImpl)
  const next = renderPage(plugins)
  const nextJson = renderJson(plugins)
  const label = `${plugins.length} plugin ${plugins.length === 1 ? "repository" : "repositories"}`
  const where = relative(repoRoot, outPath)

  if (next === readCurrentPage(outPath) && nextJson === readCurrentPage(jsonPath)) {
    log(`${where} is already current (${label})`)
    return { changed: false, wrote: false }
  }
  if (check) {
    log(`${where} would change (${label})`)
    return { changed: true, wrote: false }
  }
  writeFileSync(outPath, next)
  writeFileSync(jsonPath, nextJson)
  log(`wrote ${where} (${label})`)
  return { changed: true, wrote: true }
}

async function main(argv) {
  const check = argv.includes("--check")
  const { changed } = await run({ check })
  if (check && !changed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`scan-plugins: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  })
}
