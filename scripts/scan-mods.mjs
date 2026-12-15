#!/usr/bin/env node

import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parse } from "smol-toml"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const OUT_PATH = join(repoRoot, "docs", "MOD-DIRECTORY.md")
const JSON_PATH = join(repoRoot, "packages", "rove-landing", "mods.json")
const BOTS_PATH = join(repoRoot, "packages", "rove-landing", "bots.json")
const SEED_DIR = join(repoRoot, "packages", "rove-landing", "bots")

const TOPIC = "rove-mod"
const MANIFEST_NAME = "rove-mod.toml"
const SEARCH_LIMIT = 100
const BOT_TOPIC = "rove-bot"
const BOT_FILE = "rove-bot.json"
const OFFICIAL = "Sma1lboy"

const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || ""

function apiHeaders() {
  const headers = { accept: "application/vnd.github+json", "user-agent": "rove-mod-directory" }
  if (token) headers.authorization = `Bearer ${token}`
  return headers
}

export async function fetchTopicRepos(fetchImpl = fetch, topic = TOPIC) {
  const url = `https://api.github.com/search/repositories?q=topic:${topic}&per_page=${SEARCH_LIMIT}`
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

function rawUrl(ref, file) {
  const [owner, repo, ...dir] = ref.split("/")
  return `https://raw.githubusercontent.com/${[owner, repo, "HEAD", ...dir, file].join("/")}`
}

async function fetchManifestText(ref, fetchImpl, file = MANIFEST_NAME) {
  const url = rawUrl(ref, file)
  const res = await fetchImpl(url, { headers: { "user-agent": "rove-mod-directory" } })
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

const KINDS = ["process", "pages", "panes", "actions", "events", "engines"]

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

function modLabel(entry) {
  const manifest = entry.manifest
  const name = manifest?.name?.trim()
  const id = manifest?.id?.trim()
  if (name && id && name !== id) return `${cell(name)} (\`${cell(id)}\`)`
  return cell(name || id || entry.fullName.split("/").pop())
}

export function renderPage(mods) {
  const rows = mods.map((entry) => {
    const manifest = entry.manifest
    const version = manifest?.version?.trim()
    const description = manifest?.description?.trim() || entry.description.trim()
    return [
      modLabel(entry),
      cell(version) || "—",
      `[${cell(entry.ref ?? entry.fullName)}](${entry.url})`,
      cell(description) || "—",
    ]
  })
  const table = rows.map((row) => `| ${row.join(" | ")} |`).join("\n")
  return [
    "# Mod directory",
    "",
    "Every public GitHub repository carrying the",
    `[\`${TOPIC}\`](https://github.com/topics/${TOPIC}) topic, with the version its`,
    `\`${MANIFEST_NAME}\` declares. Install one with \`rove mod install owner/repo\`;`,
    "the same topic drives the in-TUI marketplace and [rove.run/mods](https://rove.run/mods).",
    "",
    "Generated by `scripts/scan-mods.mjs` — edit the script, not this page.",
    "",
    "| Mod | Version | Repository | Description |",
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

export async function collectMods(fetchImpl = fetch) {
  const repos = await fetchTopicRepos(fetchImpl)
  const mods = []
  for (const repo of repos) {
    const root = await fetchManifestText(repo.fullName, fetchImpl)
    if (root !== null) {
      mods.push(listed(repo, repo.fullName, root))
      continue
    }
    const found = []
    for (const folder of await fetchFolders(repo.fullName, fetchImpl)) {
      const ref = `${repo.fullName}/${folder}`
      const text = await fetchManifestText(ref, fetchImpl)
      if (text !== null) found.push(listed(repo, ref, text))
    }
    mods.push(...(found.length ? found : [{ ...repo, manifest: null }]))
  }
  return mods
}

const ICON = /^[\w-][\w./-]*\.(?:svg|png)$/

export function renderJson(entries) {
  const mods = entries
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

const BOT_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const AVATAR = /^[\w-][\w./-]*\.(?:svg|png|jpe?g|webp)$/
const BOT_PACKAGE_MAX = 64_000
const BOT_PROMPT_MAX = 8000

function avatarUrl(avatar, base) {
  if (typeof avatar !== "string" || avatar.includes("..")) return undefined
  if (/^https:\/\/\S+$/.test(avatar)) return avatar
  if (base === null) return avatar.startsWith("/") && AVATAR.test(avatar.slice(1)) ? avatar : undefined
  return AVATAR.test(avatar) ? base + avatar : undefined
}

const EVENT_KINDS = ["ci_failed", "pr_review_requested", "issue_opened", "webhook", "local"]
const FIRE_ON = ["pass", "change", "recover", "break"]

export function readBot(text, base) {
  if (text.length > BOT_PACKAGE_MAX) return { why: `larger than ${BOT_PACKAGE_MAX} characters` }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return { why: "not JSON" }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { why: "not a JSON object" }
  const { id, name, description, prompt, soul, routines, requires, avatar, by } = data
  const text1 = (v, max) => typeof v === "string" && v.trim() !== "" && v.length <= max
  if (typeof id !== "string" || !BOT_ID.test(id))
    return { why: "`id` must be lowercase letters, digits, - and _, up to 32 characters" }
  if (!text1(name, 80)) return { why: "`name` must be text of at most 80 characters" }
  if (!text1(description, 300)) return { why: "`description` must be text of at most 300 characters" }
  if (soul !== undefined) {
    if (!text1(soul, BOT_PROMPT_MAX)) return { why: `\`soul\` must be text of at most ${BOT_PROMPT_MAX} characters` }
    if (!/^# \S/.test(soul.trimStart()) || !/^## \S/m.test(soul))
      return { why: "`soul` must be a whole SOUL.md: a `# ` title, then `## ` sections" }
  }
  if (soul === undefined ? !text1(prompt, BOT_PROMPT_MAX) : prompt !== undefined && !text1(prompt, BOT_PROMPT_MAX))
    return { why: `\`prompt\` must be text of at most ${BOT_PROMPT_MAX} characters` }
  if (by !== undefined && !text1(by, 80)) return { why: "`by` must be text of at most 80 characters" }
  const events = (r) =>
    r.events === undefined
      ? r.eventFilter === undefined
      : Array.isArray(r.events) &&
        r.events.length > 0 &&
        r.events.every((k) => EVENT_KINDS.includes(k)) &&
        (r.eventFilter === undefined ||
          (r.eventFilter &&
            typeof r.eventFilter === "object" &&
            !Array.isArray(r.eventFilter) &&
            ["branch", "name", "action"].every((k) => r.eventFilter[k] === undefined || text1(r.eventFilter[k], 200))))
  const routine = (r) =>
    r &&
    typeof r === "object" &&
    text1(r.name, 80) &&
    (r.schedule === undefined || (typeof r.schedule === "string" && /^\S+( \S+){4}$/.test(r.schedule.trim()))) &&
    events(r) &&
    (r.schedule !== undefined || r.events !== undefined) &&
    text1(r.prompt, BOT_PROMPT_MAX) &&
    (r.precheck === undefined || text1(r.precheck, 2000)) &&
    (r.fireOn === undefined || (r.precheck !== undefined && FIRE_ON.includes(r.fireOn)))
  if (routines !== undefined && !(Array.isArray(routines) && routines.length <= 5 && routines.every(routine)))
    return {
      why: `\`routines\` must be up to 5 of { name, schedule? (five-field cron), events? (${EVENT_KINDS.join(", ")}), eventFilter?, prompt, precheck?, fireOn? (${FIRE_ON.join(", ")}, needs precheck) }, each with a schedule or events`,
    }
  const names = (v, ok) =>
    v === undefined || (Array.isArray(v) && v.length <= 20 && v.every((s) => typeof s === "string" && ok.test(s)))
  if (
    requires !== undefined &&
    !(
      requires &&
      typeof requires === "object" &&
      !Array.isArray(requires) &&
      names(requires.connectors, /^(github|lark|weixin)$/) &&
      names(requires.mods, /^[a-z0-9][a-z0-9._-]{0,63}$/) &&
      names(requires.cli, /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/)
    )
  )
    return { why: "`requires` must be { connectors?, mods?, cli? } lists (connectors: github, lark, weixin)" }
  const art = avatar === undefined ? undefined : avatarUrl(avatar, base)
  if (avatar !== undefined && !art) return { why: "`avatar` must be a relative image path or an https URL" }
  return {
    bot: {
      id,
      name: name.trim(),
      description: description.trim(),
      ...(art ? { avatar: art } : {}),
      ...(by ? { by: by.trim() } : {}),
    },
  }
}

const seedOrder = (a, b) => (a === "rove.json" ? -1 : b === "rove.json" ? 1 : a.localeCompare(b))

export async function collectBots(fetchImpl = fetch, seedDir = SEED_DIR) {
  const bots = []
  const skipped = []
  const add = (bot, where) => {
    if (bots.some((b) => b.id === bot.id)) skipped.push({ where, why: `id \`${bot.id}\` is already listed` })
    else bots.push(bot)
  }
  for (const file of readdirSync(seedDir)
    .filter((f) => f.endsWith(".json"))
    .sort(seedOrder)) {
    const { bot, why } = readBot(readFileSync(join(seedDir, file), "utf8"), null)
    if (why) throw new Error(`seed bot packages/rove-landing/bots/${file}: ${why}`)
    add({ ...bot, by: bot.by ?? "Rove", official: true, package: `/bots/${file}` }, file)
  }
  for (const repo of await fetchTopicRepos(fetchImpl, BOT_TOPIC)) {
    const owner = repo.fullName.split("/")[0]
    const root = await fetchManifestText(repo.fullName, fetchImpl, BOT_FILE)
    const found = root === null ? [] : [[repo.fullName, root]]
    if (root === null) {
      for (const folder of await fetchFolders(repo.fullName, fetchImpl)) {
        const ref = `${repo.fullName}/${folder}`
        const text = await fetchManifestText(ref, fetchImpl, BOT_FILE)
        if (text !== null) found.push([ref, text])
      }
    }
    if (!found.length) skipped.push({ where: repo.fullName, why: `no ${BOT_FILE} at the root or one folder down` })
    for (const [ref, text] of found) {
      const pkg = rawUrl(ref, BOT_FILE)
      const { bot, why } = readBot(text, pkg.slice(0, -BOT_FILE.length))
      if (why) skipped.push({ where: ref, why })
      else add({ ...bot, by: bot.by ?? owner, official: owner === OFFICIAL, ref, package: pkg }, ref)
    }
  }
  return { bots, skipped }
}

export async function run({
  check = false,
  fetchImpl = fetch,
  outPath = OUT_PATH,
  jsonPath = outPath === OUT_PATH ? JSON_PATH : outPath.replace(/\.md$/, ".json"),
  botsPath = outPath === OUT_PATH ? BOTS_PATH : outPath.replace(/\.md$/, ".bots.json"),
  seedDir = SEED_DIR,
  log = console.log,
} = {}) {
  const mods = await collectMods(fetchImpl)
  const { bots, skipped } = await collectBots(fetchImpl, seedDir)
  for (const { where, why } of skipped) log(`skipped bot ${where}: ${why}`)
  const next = renderPage(mods)
  const nextJson = renderJson(mods)
  const nextBots = `${JSON.stringify(bots, null, 2)}\n`
  const label = `${mods.length} mod ${mods.length === 1 ? "repository" : "repositories"}, ${bots.length} bots`
  const where = relative(repoRoot, outPath)

  if (
    next === readCurrentPage(outPath) &&
    nextJson === readCurrentPage(jsonPath) &&
    nextBots === readCurrentPage(botsPath)
  ) {
    log(`${where} is already current (${label})`)
    return { changed: false, wrote: false }
  }
  if (check) {
    log(`${where} would change (${label})`)
    return { changed: true, wrote: false }
  }
  writeFileSync(outPath, next)
  writeFileSync(jsonPath, nextJson)
  writeFileSync(botsPath, nextBots)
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
    console.error(`scan-mods: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  })
}
