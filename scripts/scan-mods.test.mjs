import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import {
  collectBots,
  collectMods,
  fetchManifest,
  fetchTopicRepos,
  readManifestHeader,
  renderJson,
  renderPage,
  run,
} from "./scan-mods.mjs"

const DEMO_MANIFEST = `# A pane mod.
id = "demo-engine"
name = "Claude Code demo tab"
version = "0.1.0"
min_rove_version = "0.9.239"
description = "An opt-in tab that replays a scripted session."

[[panes]]
id = "claude-code"
title = "Claude Code (demo)"
`

const demoRepo = {
  full_name: "zeta-labs/rove-mod-demo-engine",
  html_url: "https://github.com/zeta-labs/rove-mod-demo-engine",
  description: "Repo description, ignored when the manifest carries one.",
}
const collectionRepo = {
  full_name: "Sma1lboy/rove-mods",
  html_url: "https://github.com/Sma1lboy/rove-mods",
  description: "Official mods — install with: rove mod install <name>",
}
const DEMO = demoRepo.full_name
const COLLECTION = collectionRepo.full_name

const resolved = (repo, manifest) => ({
  fullName: repo.full_name,
  url: repo.html_url,
  description: repo.description,
  manifest,
})

function stubFetch({
  items,
  manifests = {},
  folders = {},
  incomplete_results = false,
  total_count = items.length,
  botItems = [],
  bots = {},
}) {
  return async (url) => {
    if (url.startsWith("https://api.github.com/search/repositories")) {
      if (url.includes("topic:rove-bot&")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: botItems, incomplete_results, total_count: botItems.length }),
        }
      }
      return { ok: true, status: 200, json: async () => ({ items, incomplete_results, total_count }) }
    }
    const bot = /raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/HEAD\/(.*)rove-bot\.json$/.exec(url)
    if (bot) {
      const text = bots[bot[1] + (bot[2] ? `/${bot[2].slice(0, -1)}` : "")]
      return text === undefined ? { ok: false, status: 404 } : { ok: true, status: 200, text: async () => text }
    }
    const listing = /api\.github\.com\/repos\/(.+)\/contents$/.exec(url)
    if (listing) {
      const entries = (folders[listing[1]] ?? []).map((name) => ({ name, type: "dir" }))
      return { ok: true, status: 200, json: async () => entries }
    }
    const match = /raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/HEAD\/(.*)rove-mod\.toml$/.exec(url)
    const body = match && manifests[match[1] + (match[2] ? `/${match[2].slice(0, -1)}` : "")]
    return body === undefined
      ? { ok: false, status: 404, text: async () => "" }
      : { ok: true, status: 200, text: async () => body }
  }
}

test("the same topic listing renders byte-identical output, whatever order it arrives in", async () => {
  const manifests = { [DEMO]: DEMO_MANIFEST }
  const forward = await collectMods(stubFetch({ items: [collectionRepo, demoRepo], manifests }))
  const reversed = await collectMods(stubFetch({ items: [demoRepo, collectionRepo], manifests }))
  assert.equal(renderPage(forward), renderPage(reversed))
  assert.deepEqual(
    forward.map((mod) => mod.fullName),
    [COLLECTION, DEMO],
  )
})

test("a mod kept in a folder of a collection repo is listed under the ref that installs it", async () => {
  const board = `id = "rove.board"
name = "Board"
version = "0.4.0"
min_rove_version = "0.9.317"
icon = "icon.svg"
description = "A board."

[process]
command = ["node", "mod.mjs"]

[[actions]]
id = "open"
command = ["true"]
`
  const mods = await collectMods(
    stubFetch({
      items: [collectionRepo],
      folders: { [COLLECTION]: ["board", "notes"] },
      manifests: { [`${COLLECTION}/board`]: board },
    }),
  )
  assert.match(
    renderPage(mods),
    /\| \[Sma1lboy\/rove-mods\/board\]\(https:\/\/github\.com\/Sma1lboy\/rove-mods\/tree\/HEAD\/board\) \|/,
  )
  assert.deepEqual(JSON.parse(renderJson(mods)), [
    {
      ref: "Sma1lboy/rove-mods/board",
      id: "rove.board",
      name: "Board",
      version: "0.4.0",
      minRove: "0.9.317",
      description: "A board.",
      icon: "https://raw.githubusercontent.com/Sma1lboy/rove-mods/HEAD/board/icon.svg",
      kinds: ["process", "actions"],
    },
  ])
})

test("a repo with no root manifest falls back to its own name and description", () => {
  const page = renderPage([resolved(collectionRepo, null)])
  assert.match(page, /^\| rove-mods \| — \|/m)
  assert.match(page, /Official mods — install with: rove mod install &lt;name&gt;/)
})

test("the manifest supplies the name, version and description when it has them", () => {
  const page = renderPage([resolved(demoRepo, readManifestHeader(DEMO_MANIFEST))])
  assert.match(page, /^\| Claude Code demo tab \(`demo-engine`\) \| 0\.1\.0 \|/m)
  assert.match(page, /An opt-in tab that replays a scripted session\./)
  assert.doesNotMatch(page, /Repo description, ignored/)
})

test("description text cannot break the MDX page it lands in", () => {
  const hostile = resolved(demoRepo, {
    name: "Evil",
    id: "evil",
    version: "1.0.0",
    description: "a | b <Tag> {expr} `code` & more",
  })
  const page = renderPage([hostile])
  const row = page.split("\n").find((line) => line.startsWith("| Evil"))
  assert.ok(row, "the row renders")
  assert.equal(row.split(" | ").length, 4, "the description stays in one cell")
  assert.doesNotMatch(row, /<Tag>|\{expr\}|`code`/)
  assert.match(row, /&lt;Tag&gt;/)
  assert.match(row, /&#123;expr&#125;/)
  assert.match(row, /&#96;code&#96;/)
})

test("only top-level strings become directory metadata", () => {
  const fields = readManifestHeader(DEMO_MANIFEST)
  assert.deepEqual(Object.keys(fields).sort(), ["description", "id", "min_rove_version", "name", "version"])
  assert.equal(fields.description, "An opt-in tab that replays a scripted session.")
})

test("a manifest 404 is 'no manifest'; any other failure throws rather than dropping fields", async () => {
  assert.equal(await fetchManifest("owner/absent", stubFetch({ items: [] })), null)
  const flaky = async () => ({ ok: false, status: 503, text: async () => "" })
  await assert.rejects(() => fetchManifest("owner/repo", flaky), /HTTP 503/)
})

test("a current page is not rewritten, and --check says there is nothing to do", async () => {
  const outPath = join(mkdtempSync(join(tmpdir(), "rove-mods-")), "MOD-DIRECTORY.md")
  const fetchImpl = stubFetch({ items: [collectionRepo, demoRepo], manifests: { [DEMO]: DEMO_MANIFEST } })
  const quiet = () => {}

  assert.deepEqual(await run({ fetchImpl, outPath, log: quiet }), { changed: true, wrote: true })
  const written = readFileSync(outPath, "utf8")

  assert.deepEqual(await run({ fetchImpl, outPath, log: quiet }), { changed: false, wrote: false })
  assert.equal(readFileSync(outPath, "utf8"), written, "a quiet re-run leaves the file byte-identical")
  assert.deepEqual(await run({ check: true, fetchImpl, outPath, log: quiet }), { changed: false, wrote: false })
})

test("--check reports work when a new mod appears, and writes nothing", async () => {
  const outPath = join(mkdtempSync(join(tmpdir(), "rove-mods-")), "MOD-DIRECTORY.md")
  const quiet = () => {}
  const manifests = { [DEMO]: DEMO_MANIFEST }

  await run({ fetchImpl: stubFetch({ items: [demoRepo], manifests }), outPath, log: quiet })
  const withOne = readFileSync(outPath, "utf8")

  const grown = stubFetch({ items: [demoRepo, collectionRepo], manifests })
  assert.deepEqual(await run({ check: true, fetchImpl: grown, outPath, log: quiet }), { changed: true, wrote: false })
  assert.equal(readFileSync(outPath, "utf8"), withOne, "the precheck never touches the page")
})

for (const [label, response, error, check] of [
  ["incomplete results", { items: [demoRepo], incomplete_results: true, total_count: 2 }, /incomplete/],
  [
    "more than 100 repositories",
    { items: Array.from({ length: 100 }, (_, i) => ({ full_name: `owner/mod${i}` })), total_count: 101 },
    /100.*limit/,
  ],
  ["a truncated listing", { items: [demoRepo], total_count: 2 }, /count/],
].flatMap((row) => [
  [...row, false],
  [...row, true],
])) {
  test(`${label} fails without changing the existing directory${check ? " (--check)" : ""}`, async () => {
    const outPath = join(mkdtempSync(join(tmpdir(), "rove-mods-")), "MOD-DIRECTORY.md")
    const log = () => {}
    await run({ fetchImpl: stubFetch({ items: [demoRepo, collectionRepo] }), outPath, log })
    const before = readFileSync(outPath, "utf8")
    await assert.rejects(run({ fetchImpl: stubFetch(response), outPath, log, check }), error)
    assert.equal(readFileSync(outPath, "utf8"), before)
  })
}

test("TOML literal, Unicode and multiline strings reach the rendered directory intact", async () => {
  const manifest = String.raw`id = 'demo'
version = '1.2.3'
name = "caf\u00e9 \U0001F680"
description = """
First line
[still description] \"quoted\"
"""
license = '''
Literal \path
second line
'''
[metadata]
name = "not the mod name"
`
  const fields = await fetchManifest(DEMO, stubFetch({ items: [demoRepo], manifests: { [DEMO]: manifest } }))
  assert.equal(fields.version, "1.2.3")
  assert.equal(fields.name, "café 🚀")
  assert.equal(fields.description, 'First line\n[still description] "quoted"\n')
  assert.equal(fields.license, "Literal \\path\nsecond line\n")
  assert.equal(fields.metadata, undefined)
  const page = renderPage([resolved(demoRepo, fields)])
  assert.match(page, /café 🚀 .* \| 1\.2\.3 \|/)
  assert.match(page, /First line \[still description\] "quoted"/)
})

for (const count of [0, 100]) {
  test(`a complete listing of ${count} repositories is accepted`, async () => {
    const items = Array.from({ length: count }, (_, i) => ({ full_name: `owner/mod${i}` }))
    assert.equal((await fetchTopicRepos(stubFetch({ items }))).length, count)
  })
}

test("invalid TOML aborts the scan without changing the existing directory", async () => {
  const outPath = join(mkdtempSync(join(tmpdir(), "rove-mods-")), "MOD-DIRECTORY.md")
  const log = () => {}
  await run({ fetchImpl: stubFetch({ items: [demoRepo] }), outPath, log })
  const before = readFileSync(outPath, "utf8")
  const fetchImpl = stubFetch({ items: [demoRepo], manifests: { [DEMO]: 'name = "unterminated' } })
  await assert.rejects(run({ fetchImpl, outPath, log }), /TOML/)
  assert.equal(readFileSync(outPath, "utf8"), before)
})

test("bots come from the seeds, then rove-bot repos and their folders; a bad package is skipped with its reason", async () => {
  const seedDir = mkdtempSync(join(tmpdir(), "rove-bots-"))
  const pkg = (fields) => JSON.stringify({ name: "N", description: "D", prompt: "P", ...fields })
  writeFileSync(join(seedDir, "helper.json"), pkg({ id: "helper", avatar: "/assets/bots/helper.png" }))
  writeFileSync(join(seedDir, "rove.json"), pkg({ id: "rove" }))
  const botsRepo = { full_name: "Sma1lboy/rove-bots", html_url: "https://github.com/Sma1lboy/rove-bots" }
  const theirs = { full_name: "zeta/my-bot", html_url: "https://github.com/zeta/my-bot" }
  const empty = { full_name: "zeta/nothing", html_url: "https://github.com/zeta/nothing" }
  const { bots, skipped } = await collectBots(
    stubFetch({
      items: [],
      botItems: [theirs, empty, botsRepo],
      folders: { "Sma1lboy/rove-bots": ["coach", "dupe", "flat", "huge", "jobs", "whole"] },
      bots: {
        "Sma1lboy/rove-bots/coach": pkg({ id: "coach", avatar: "coach.png" }),
        "Sma1lboy/rove-bots/dupe": pkg({ id: "helper" }),
        "Sma1lboy/rove-bots/flat": pkg({ id: "flat", soul: "just one paragraph" }),
        "Sma1lboy/rove-bots/jobs": pkg({ id: "jobs", requires: { connectors: ["slack"] } }),
        "Sma1lboy/rove-bots/whole": pkg({
          id: "whole",
          prompt: undefined,
          soul: "# Who I am\n\nW.\n\n## Boundaries\n\n- B.",
          routines: [{ name: "Daily", schedule: "0 9 * * *", prompt: "Go.", precheck: "true" }],
          requires: { connectors: ["github"], cli: ["gh"] },
        }),
        "Sma1lboy/rove-bots/huge": pkg({ id: "huge", prompt: "x".repeat(8001) }),
        "zeta/my-bot": pkg({ id: "Bad Id" }),
      },
    }),
    seedDir,
  )
  assert.deepEqual(bots, [
    { id: "rove", name: "N", description: "D", by: "Rove", official: true, package: "/bots/rove.json" },
    {
      id: "helper",
      name: "N",
      description: "D",
      avatar: "/assets/bots/helper.png",
      by: "Rove",
      official: true,
      package: "/bots/helper.json",
    },
    {
      id: "coach",
      name: "N",
      description: "D",
      avatar: "https://raw.githubusercontent.com/Sma1lboy/rove-bots/HEAD/coach/coach.png",
      by: "Sma1lboy",
      official: true,
      ref: "Sma1lboy/rove-bots/coach",
      package: "https://raw.githubusercontent.com/Sma1lboy/rove-bots/HEAD/coach/rove-bot.json",
    },
    {
      id: "whole",
      name: "N",
      description: "D",
      by: "Sma1lboy",
      official: true,
      ref: "Sma1lboy/rove-bots/whole",
      package: "https://raw.githubusercontent.com/Sma1lboy/rove-bots/HEAD/whole/rove-bot.json",
    },
  ])
  assert.deepEqual(
    skipped.map((s) => s.where),
    [
      "Sma1lboy/rove-bots/dupe",
      "Sma1lboy/rove-bots/flat",
      "Sma1lboy/rove-bots/huge",
      "Sma1lboy/rove-bots/jobs",
      "zeta/my-bot",
      "zeta/nothing",
    ],
  )
  assert.match(skipped[0].why, /already listed/)
  assert.match(skipped[1].why, /whole SOUL\.md/)
  assert.match(skipped[2].why, /prompt/)
  assert.match(skipped[3].why, /`requires`/)
  assert.match(skipped[4].why, /`id`/)
  assert.match(skipped[5].why, /no rove-bot\.json/)
})

test("the shipped seed bots all pass the format check", async () => {
  const { bots } = await collectBots(stubFetch({ items: [] }))
  assert.equal(bots[0].id, "rove")
  assert.ok(bots.length >= 6)
})
