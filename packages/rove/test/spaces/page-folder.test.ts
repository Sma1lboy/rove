import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readPage, replacePage, scanPage, versionsToDrop } from "@sma1lboy/rove-daemon/daemon/spaces/page-folder.ts"
import { parseModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let base: string
let root: string
const put = (path: string, text = "x") => writeFileSync(join(root, "web", path), text)
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-page-"))
  root = join(base, "mod")
  mkdirSync(join(root, "web", "img"), { recursive: true })
  put("index.html")
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe("a space's page folder", () => {
  it("takes page files only, and follows no link out of the folder", async () => {
    writeFileSync(join(base, "secret.svg"), "secret")
    symlinkSync(join(base, "secret.svg"), join(root, "web", "link.svg"))
    symlinkSync(base, join(root, "web", "out"))
    for (const path of ["app.js", "img/a.png", "notes.md", ".hidden.js"]) put(path)
    const scan = scanPage(root, "web")
    expect(scan).toMatchObject({ files: ["app.js", "img/a.png", "index.html"] })
    expect([...(await readPage(scan)).files.keys()]).toEqual(scan.files)
    symlinkSync(base, join(root, "elsewhere"))
    expect(scanPage(root, "elsewhere").problem).toContain("outside the mod")
  })

  const old = (...paths: string[]) => new Map(paths.map((path) => [path, Buffer.from("old")]))
  const web = () => scanPage(root, "web")

  it("puts old files back and leaves what is not a page alone", async () => {
    put("new.js")
    put("notes.md", "mine")
    expect(await replacePage(old("index.html", "deep/er/a.js"), web(), web)).toBe(true)
    expect(web().files).toEqual(["deep/er/a.js", "index.html"])
    expect(readFileSync(join(root, "web", "index.html"), "utf8")).toBe("old")
    expect(readdirSync(join(root, "web")).sort()).toEqual(["deep", "img", "index.html", "notes.md"])
  })

  it("makes nothing outside the folder when a link stands in the way, and changes nothing inside", async () => {
    mkdirSync(join(base, "out"))
    symlinkSync(join(base, "out"), join(root, "web", "out"))
    await expect(replacePage(old("index.html", "out/deep/app.js"), web(), web)).rejects.toThrow("out is not a folder")
    expect(readdirSync(join(base, "out"))).toEqual([])
    expect(readFileSync(join(root, "web", "index.html"), "utf8")).toBe("x")
    writeFileSync(join(base, "victim.js"), "mine")
    symlinkSync(join(base, "victim.js"), join(root, "web", "app.js"))
    symlinkSync(join(base, "victim.js"), join(root, "web", "app.js.rove-next"))
    expect(await replacePage(old("index.html", "app.js"), web(), web)).toBe(true)
    expect(readFileSync(join(base, "victim.js"), "utf8")).toBe("mine")
    expect(readFileSync(join(root, "web", "app.js"), "utf8")).toBe("old")
  })

  it("leaves everything as it is when the folder changed since it was saved", async () => {
    const saved = web()
    put("late.js", "just written")
    expect(await replacePage(old("index.html"), saved, web)).toBe(false)
    expect(web().files).toEqual(["index.html", "late.js"])
  })

  it("says what is wrong with a folder that cannot be a page", () => {
    for (let i = 0; i < 60; i++) put(`${i}.js`)
    expect(scanPage(root, "web").problem).toContain("more than 60")
    for (let i = 0; i < 300; i++) put(`${i}.txt`)
    expect(scanPage(root, "web")).toMatchObject({ unreadable: true, problem: expect.stringContaining("more than 300") })
    expect(scanPage(root, "img").problem).toContain("no img folder")
    mkdirSync(join(root, "empty"))
    expect(scanPage(root, "empty").problem).toContain("no empty/index.html")
  })
})

describe("kept versions", () => {
  const day = 24 * 60 * 60 * 1000
  const now = new Date(2026, 5, 30, 12).getTime()
  const version = (n: number, at: number, more = {}) => ({ version: n, at, good: false, bytes: 1, ...more })

  it("keeps the newest 20, the last of each day, and the newest good one", () => {
    const today = Array.from({ length: 30 }, (_, i) => version(i + 10, now - (30 - i) * 1000))
    const old = [
      version(1, now - 60 * day, { good: true }),
      version(2, now - 2 * day),
      version(3, now - 2 * day + 1000),
    ]
    const dropped = versionsToDrop([...old, ...today], now).sort((a, b) => a - b)
    expect(dropped).toEqual([2, ...Array.from({ length: 10 }, (_, i) => i + 10)])
  })

  it("drops the oldest past the total size, never the one in use or the good one", () => {
    const heavy = { bytes: 90 * 1024 * 1024 }
    const all = [version(1, now, { ...heavy, good: true }), version(2, now, heavy), version(3, now, heavy)]
    expect(versionsToDrop(all, now)).toEqual([2])
  })
})

describe("[[spaces]]", () => {
  const TOML = `id = "local.board"
name = "Board"
version = "0.1.0"
min_rove_version = "0.9.0"

[[spaces]]
id = "board"
title = "Release board"
icon = "rocket"
sessions = "repo:/app"
[[spaces.jobs]]
id = "cut"
label = "Release"
repo = "/app"
prompt = "Release {version}."
params = { version = { type = "text", pattern = "[0-9.]+" } }
`
  it("reads a space with its jobs, and leaves other mods with none", () => {
    expect(parseModManifest(TOML).manifest.spaces).toMatchObject([
      { id: "board", dir: "web", sessions: "repo:/app", jobs: [{ id: "cut", session: "own" }] },
    ])
    expect(parseModManifest(TOML.slice(0, TOML.indexOf("[[spaces]]"))).manifest.spaces).toEqual([])
  })

  it.each([
    ['icon = "rocket"', 'icon = "../x.svg"', /inside the mod/],
    ['icon = "rocket"', 'dir = "."', /folder inside the mod/],
    ['icon = "rocket"', 'dir = "../web"', /folder inside the mod/],
    ['"repo:/app"', '"repo:app"', /absolute path/],
    ['"repo:/app"', '"some"', /own \| all/],
    ["{version}", "{versoin}", /not a param/],
    ['label = "Release"', 'label = "Release"\nask = false', /no key `ask`/],
  ])("refuses %s as %s", (from, to, reason) => {
    expect(() => parseModManifest(TOML.replace(from, to))).toThrow(reason)
  })
})
