import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type {
  DocExportPreview,
  DocSharePreview,
  DocVersions,
} from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { docPage } from "@sma1lboy/rove-daemon/daemon/docs/doc-page.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { PAGE_HANDLERS } from "@sma1lboy/rove-daemon/daemon/handlers/service/handlers-pages.ts"
import { DOC_HANDLERS } from "@sma1lboy/rove-daemon/daemon/handlers/work/handlers-docs.ts"
import { PagesStore, pageNotesGates } from "@sma1lboy/rove-daemon/daemon/stores/pages.ts"

let root = ""
let work = ""
let server: string | undefined
let posts: { url: URL; html: string }[] = []
let answer: () => Promise<Response>
let ctx: DaemonHandlerContext

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-doc-transfer-"))
  work = join(root, "work")
  mkdirSync(join(work, "docs"), { recursive: true })
  server = "https://p.example"
  posts = []
  answer = async () => Response.json({})
  const pages = new PagesStore(join(root, "pages.json"), async (url, init) => {
    posts.push({ url: new URL(url), html: String(init?.body) })
    return await answer()
  })
  ctx = {
    orch: {
      getTask: (id: string) => ({ id, repo: "/repo/app", worktreePath: id === "t2" ? join(root, "two") : work }),
    },
    runtime: { getPersistedString: (key: string) => (key === "pages.server" ? server : undefined) },
    pages,
    daemon: { homeDir: root },
  } as unknown as DaemonHandlerContext
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

async function ask<T>(name: string, payload: Record<string, unknown>): Promise<T> {
  const handler = [...DOC_HANDLERS, ...PAGE_HANDLERS].find((h) => h.name === name)
  return (await handler?.handle({ taskId: "t1", ...payload }, ctx)) as T
}
const codeOf = (asked: Promise<unknown>): Promise<string> =>
  asked.then(
    () => "no error",
    (err: Error) => (err.name === "Error" ? (err.message.split(":")[0] ?? "") : err.name),
  )
const disk = (rel: string) => readFileSync(join(work, rel), "utf8")
const edit = (text: string) =>
  ask<{ doc: { rev: string } }>("doc.read", { name: "plan.md" }).then(({ doc }) =>
    ask("doc.write", { name: "plan.md", text, base: doc.rev }),
  )

describe("importing", () => {
  test("copies a file of the worktree, says where it came from, and leaves the original alone", async () => {
    writeFileSync(join(work, "docs/plan.md"), "# Plan\n")
    expect(await ask("doc.import", { path: "docs/plan.md" })).toMatchObject({ name: "plan.md" })
    const { doc } = await ask<{ doc: DocVersions }>("doc.history", { name: "plan.md" })
    expect(doc.versions).toMatchObject([
      { action: "imported", by: { kind: "person" }, source: { path: join(work, "docs/plan.md") } },
    ])
    expect(disk("docs/plan.md")).toBe("# Plan\n")
    expect(await codeOf(ask("doc.import", { path: "docs/plan.md" }))).toBe("DOC_EXISTS")
    expect(await ask("doc.import", { path: "docs/plan.md", name: "second.md" })).toMatchObject({ name: "second.md" })
  })

  test("takes any text file of this computer, and says why it cannot take another", async () => {
    writeFileSync(join(root, "notes.txt"), "hello")
    writeFileSync(join(root, "pic.png"), Buffer.from([0x89, 0, 1]))
    expect(await ask("doc.import", { path: join(root, "notes.txt") })).toMatchObject({ name: "notes.md" })
    expect(await codeOf(ask("doc.import", { path: join(root, "pic.png") }))).toBe("DOC_FILE_NOT_TEXT")
    expect(await codeOf(ask("doc.import", { path: "nowhere.md" }))).toBe("DOC_FILE_MISSING")
  })
})

describe("writing a copy back", () => {
  test("goes to where it came from, in whichever worktree asks, after showing what it changes", async () => {
    writeFileSync(join(work, "docs/plan.md"), "# Plan\n\nold\n")
    await ask("doc.import", { path: "docs/plan.md" })
    await edit("# Plan\n\nnew\n")
    const other = await ask<DocExportPreview>("doc.exportPreview", { taskId: "t2", name: "plan.md" })
    expect(other).toMatchObject({ path: join(root, "two/docs/plan.md"), base: null, patch: null })
    const shown = await ask<DocExportPreview>("doc.exportPreview", { name: "plan.md" })
    expect(shown.path).toBe(join(work, "docs/plan.md"))
    expect(shown.patch).toContain("-old\n+new")
    expect(disk("docs/plan.md")).toContain("old")
    expect(await ask<object>("doc.export", { name: "plan.md", ...shown })).toEqual({ rev: shown.rev })
    expect(disk("docs/plan.md")).toBe("# Plan\n\nnew\n")
    await ask("doc.export", { taskId: "t2", name: "plan.md", path: other.path, rev: other.rev })
    expect(readFileSync(other.path, "utf8")).toBe("# Plan\n\nnew\n")
  })

  test("writes nothing when either file changed after it was shown", async () => {
    writeFileSync(join(work, "docs/plan.md"), "old\n")
    await ask("doc.import", { path: "docs/plan.md" })
    await edit("new\n")
    const shown = await ask<DocExportPreview>("doc.exportPreview", { name: "plan.md" })
    writeFileSync(join(work, "docs/plan.md"), "theirs\n")
    expect(await ask<object>("doc.export", { name: "plan.md", ...shown })).toEqual({ conflict: true })
    await edit("newer\n")
    const args = { name: "plan.md", ...shown, base: undefined, path: join(work, "copy.md") }
    expect(await codeOf(ask("doc.export", args))).toBe("DOC_CHANGED")
    expect(disk("docs/plan.md")).toBe("theirs\n")
  })
})

describe("sharing", () => {
  test("publishes the page that was shown, and keeps one link across sessions and names", async () => {
    await ask("doc.create", { name: "plan.md", text: "# Release *plan*\n\nHi\n" })
    const shown = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
    expect(shown).toMatchObject({ title: "Release plan", server, page: null, missing: [] })
    expect(posts).toEqual([])
    const first = await ask<{ page: { url: string } }>("doc.share", { name: "plan.md", rev: shown.rev })
    expect(posts[0]?.html).toBe(shown.html)

    await ask("doc.rename", { name: "plan.md", to: "roadmap.md" })
    const again = await ask<{ page: object }>("doc.share", { taskId: "t2", name: "roadmap.md", rev: shown.rev })
    expect(again.page).toMatchObject({ url: first.page.url, round: 2 })
    expect(await ask<DocSharePreview>("doc.sharePreview", { name: "roadmap.md" })).toMatchObject({ page: again.page })
  })

  test("refuses text that was not shown, and explains a missing server", async () => {
    await ask("doc.create", { name: "plan.md", text: "one" })
    const { rev } = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
    await edit("two")
    expect(await codeOf(ask("doc.share", { name: "plan.md", rev }))).toBe("DOC_CHANGED")
    server = undefined
    const shown = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
    expect(shown.server).toBeNull()
    expect(await codeOf(ask("doc.share", { name: "plan.md", rev: shown.rev }))).toBe("PAGES_NOT_CONFIGURED")
    expect(posts).toEqual([])
  })

  test("only Share publishes to a document's link, and readers' notes say so", async () => {
    const { path } = await ask<{ path: string }>("doc.create", { name: "plan.md", text: "# Plan\n" })
    const { rev } = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
    await ask("doc.share", { name: "plan.md", rev })
    expect(await codeOf(ask("page.publish", { file: path }))).toBe("PAGE_IS_DOC")
    expect(posts).toHaveLength(1)
    const [page] = ctx.pages?.list() ?? []
    const [gate] = page ? pageNotesGates(page, [{ id: "1", name: "Ana", text: "typo" }]) : []
    expect(gate?.forward).toContain(`Address them in ${path}`)
    expect(gate?.forward).not.toContain("publish the page again")
  })

  test("a new document under a deleted one's name gets a link of its own, a restored one keeps its link", async () => {
    const share = async () => {
      const { rev, page } = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
      const made = await ask<{ page: { url: string } }>("doc.share", { name: "plan.md", rev })
      return { before: page, url: made.page.url }
    }
    await ask("doc.create", { name: "plan.md", text: "one\n" })
    const first = await share()
    const { trash } = await ask<{ trash: string }>("doc.remove", { name: "plan.md" })
    await ask("doc.restore", { trash })
    expect((await share()).url).toBe(first.url)
    await ask("doc.remove", { name: "plan.md" })
    await ask("doc.create", { name: "plan.md", text: "something else\n" })
    const other = await share()
    expect(other.before).toBeNull()
    expect(other.url).not.toBe(first.url)
  })

  test("a rename, a second click or a lost reply while publishing leaves one link, on the right document", async () => {
    await ask("doc.create", { name: "plan.md", text: "one\n" })
    const { rev } = await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })
    answer = () => Promise.reject(new Error("no reply"))
    expect(await codeOf(ask("doc.share", { name: "plan.md", rev }))).toBe("no reply")
    answer = async () => Response.json({})
    const both = [ask("doc.share", { name: "plan.md", rev }), ask("doc.share", { name: "plan.md", rev })]
    await ask("doc.rename", { name: "plan.md", to: "roadmap.md" })
    await ask("doc.create", { name: "plan.md", text: "two\n" })
    await Promise.all(both)
    expect(new Set(posts.map(({ url }) => url.searchParams.get("series"))).size).toBe(1)
    expect(posts.map(({ url }) => url.searchParams.get("round"))).toEqual(["1", "1", "2"])
    expect((await ask<DocSharePreview>("doc.sharePreview", { name: "roadmap.md" })).page).toMatchObject({ round: 2 })
    expect((await ask<DocSharePreview>("doc.sharePreview", { name: "plan.md" })).page).toBeNull()
  })

  test("the title is the first real heading, and hover text stays private", () => {
    const page = docPage("a.md", "```sh\n# prod password\n```\n\n# Release *plan* & more\n\n[c](https://a.b 'hint')\n")
    expect(page.title).toBe("Release plan & more")
    expect(page.html).not.toContain("hint")
    expect(docPage("notes.md", "no heading").title).toBe("notes")
  })

  test("the page runs nothing the document holds, and lists pictures that stay behind", () => {
    const { html, missing } = docPage(
      "a.md",
      [
        "<script>alert(1)</script>",
        "<img src=x onerror=alert(1)>",
        "[a](javascript:alert(1)) [b](JaVa&#x0A;script:alert(1)) [c](data:text/html,x) [ok](https://a.b)",
        "[d](/Users/me/a.ts) [e](other.md) [f](../src/a.ts) [g](file:///etc/hosts) [h](rove://file/etc/hosts)",
        '![one "<b>"](./one.png) ![far](https://a.b/c.png)',
      ].join("\n\n"),
    )
    const body = html.slice(html.indexOf("<main>"))
    expect(body).not.toMatch(/<script|<img src=x|javascript:alert|data:text/i)
    expect(body.match(/href="[^"]*"/g)).toEqual(['href="https://a.b"'])
    expect(body.match(/<img[^>]*>/g)).toEqual(['<img src="https://a.b/c.png" alt="far" />'])
    expect(body).not.toContain("<b>")
    expect(missing).toEqual(["./one.png"])
  })
})
