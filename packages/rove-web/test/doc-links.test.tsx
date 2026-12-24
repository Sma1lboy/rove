import { afterAll, beforeAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { type BrowserTab, browserUrl } from "../src/browser/browser-tabs.ts"
import { docLinks, fileLinks, openLinkedFile, pathFromFile } from "../src/docs/doc-links.tsx"
import type { DocList } from "../src/docs/doc-source.ts"
import type { AppModel } from "../src/model.ts"
import { useTaskPanel } from "../src/panels/panel-state.ts"
import { createStore } from "../src/store.ts"
import { PathLinksContext } from "../src/transcript/markdown/markdown-body.tsx"
import { MarkdownRender, pathTarget } from "../src/transcript/markdown/markdown-render.tsx"

const DIR = "/h/.rove/docs/app"
const LIST = { dir: DIR, docs: [{ name: "plan.md" }, { name: "my notes.md" }] } as unknown as DocList
let n = 0
let taskId = ""

const before = Object.getOwnPropertyDescriptor(globalThis, "window")
beforeAll(() => {
  const value = { innerWidth: 1440, matchMedia: () => ({ matches: false }) }
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value })
})
afterAll(() => {
  if (before) Object.defineProperty(globalThis, "window", before)
  else Reflect.deleteProperty(globalThis, "window")
})

function setup(answer: () => Promise<unknown> = async () => LIST) {
  taskId = `doc-links-${++n}`
  const asked: string[] = []
  const task = { id: taskId, repo: "/r/app", workspace: "/r/app-wt" } as unknown as TaskRow
  const model = {
    tasks: createStore({ tasks: [task], gates: [], attention: [] }),
    remote: createStore([]),
    client: {
      request: (op: string) => {
        asked.push(op)
        return answer()
      },
    },
  } as unknown as AppModel
  return { model, asked }
}

function tab(): BrowserTab | undefined {
  let found: BrowserTab | undefined
  const Read = () => {
    const col = useTaskPanel(taskId).columns.find((one) => one.kind === "browser")
    found = col?.kind === "browser" ? col.tabs.find((one) => one.id === col.active) : undefined
    return null
  }
  renderToStaticMarkup(<Read />)
  return found
}
const opened = () => {
  const now = tab()
  return now ? browserUrl(now) : null
}

test("a relative path counts from the folder its file is in, and never climbs out of what is known", () => {
  expect(pathFromFile("docs/guide.md", "../src/a.ts")).toBe("src/a.ts")
  expect(pathFromFile("docs/guide.md", "./b.md")).toBe("docs/b.md")
  expect(pathFromFile("README.md", "docs/b.md")).toBe("docs/b.md")
  expect(pathFromFile("/x/y/a.md", "../b.md")).toBe("/x/b.md")
  expect(pathFromFile("docs/guide.md", "/etc/../x.md")).toBe("/x.md")
  for (const typed of ["../../b.md", "", "src/", "..", ".", "~/b.md"])
    expect(pathFromFile("docs/guide.md", typed), typed).toBeNull()
})

test("in a project document a relative link opens a document that is there, and nothing else", () => {
  const { model } = setup()
  const links = docLinks(model, taskId, LIST)
  for (const typed of ["src/a.ts", "gone.md", "../app2/plan.md", "../../x.md", "sub/plan.md"])
    expect(links(typed), typed).toBeNull()
  expect(docLinks(model, taskId, undefined)("plan.md")).toBeNull()
  links("./my notes.md")?.()
  expect(opened()).toBe("doc:my notes.md")
  links("/r/app-wt/src/a.ts#L3")?.()
  expect(opened()).toBe("file:src/a.ts")
  links("/etc/hosts")?.()
  expect(opened()).toBe("file:/etc/hosts")
})

test("a preview opens the file next to it", () => {
  const { model, asked } = setup()
  fileLinks(model, taskId, "docs/guide.md")("../src/a.ts:12")?.()
  expect(opened()).toBe("file:src/a.ts")
  expect(asked).toEqual([])
})

test("a path to a project document opens the shared document; the same shape elsewhere is a file", async () => {
  const { model, asked } = setup()
  openLinkedFile(model, taskId, `${DIR}/plan.md`)
  await Bun.sleep(0)
  expect(opened()).toBe("doc:plan.md")
  expect(asked).toEqual(["doc.list"])
  openLinkedFile(model, taskId, "/r/app-wt/docs/api/plan.md")
  await Bun.sleep(0)
  expect(opened()).toBe("file:docs/api/plan.md")
})

test("a session moved to another project does not open that project's document of the same name", async () => {
  let dir = DIR
  const { model } = setup(async () => ({ ...LIST, dir }))
  const now = Date.now
  openLinkedFile(model, taskId, `${DIR}/plan.md`)
  await Bun.sleep(0)
  dir = "/h/.rove/docs/other"
  Date.now = () => now() + 60_000
  openLinkedFile(model, taskId, `${DIR}/plan.md`)
  Date.now = now
  await Bun.sleep(0)
  expect(opened()).toBe(`file:${DIR}/plan.md`)
})

test("a line in the link is kept for the document", () => {
  const { model } = setup()
  docLinks(model, taskId, LIST)("plan.md#L12")?.()
  expect(tab()?.jump).toMatchObject({ url: "doc:plan.md", line: 12 })
})

test("where documents are refused, as for a guest, the path stays an ordinary file", async () => {
  const { model } = setup(() => Promise.reject(new Error("FORBIDDEN")))
  openLinkedFile(model, taskId, `${DIR}/plan.md`)
  await Bun.sleep(0)
  expect(opened()).toBe(`file:${DIR}/plan.md`)
})

const SOURCE = `[doc](my%20notes.md#part) [lost](gone.md) [web](https://a.com/x) [pr](https://github.com/o/r/pull/9) [mail](mailto:a@b.co)
[anchor](#plan) [js](javascript:alert(1)) [js2](JavaScript:1) [tel](tel:123) [host](//evil.com/a) [win](C:\\\\a.md) [data](data:text/html,x)`

test("only a path that leads somewhere becomes a link; web links, anchors and scripts are as before", () => {
  const { model } = setup()
  const plain = renderToStaticMarkup(<MarkdownRender source={SOURCE} />)
  const html = renderToStaticMarkup(
    <PathLinksContext.Provider value={docLinks(model, taskId, LIST)}>
      <MarkdownRender source={SOURCE} />
    </PathLinksContext.Provider>,
  )
  expect(html.match(/data-path-link/g)?.length).toBe(1)
  expect(html.replace(/<a class="[^"]*" role="link"[^>]*>doc<\/a>/, "doc")).toBe(plain)
  expect(plain.match(/href="[^"]*"/g)).toEqual([
    'href="https://a.com/x"',
    'href="https://github.com/o/r/pull/9"',
    'href="mailto:a@b.co"',
  ])
})

test("a picture inside a link leaves the click to the link, and one without words shows its file name", () => {
  const { model } = setup()
  const html = (source: string) =>
    renderToStaticMarkup(
      <PathLinksContext.Provider value={fileLinks(model, taskId, "README.md")}>
        <MarkdownRender source={source} />
      </PathLinksContext.Provider>,
    )
  const web = html("[![Logo](docs/logo.png)](https://rove.run)")
  expect(web).toContain('href="https://rove.run"')
  expect(web).not.toContain("data-path-link")
  expect(html("[![Logo](docs/logo.png)](guide.md)").match(/data-path-link/g)?.length).toBe(1)
  expect(html("![](img/a.png)")).toContain(">a.png</a>")
})

test("what a path link says is what was written: spaces, lines, no query or section", () => {
  const path = (url: string) => decodeURIComponent(pathTarget(url).replace("rove://path/", ""))
  expect(path("a%20b.md?x=1#part")).toBe("a b.md")
  expect(path("src/a.ts#L12-L20")).toBe("src/a.ts#L12-L20")
  expect(path("a.ts:12")).toBe("a.ts:12")
  expect(path("a-b.test.tsx:12")).toBe("a-b.test.tsx:12")
  expect(path("/r/c%23.md")).toBe("/r/c#.md")
  expect(path("100%.md")).toBe("100%.md")
  expect(pathTarget("%ff.md")).toBe("")
  expect(pathTarget("rove://path/%zz")).toBe("")
  for (const url of ["javascript:1", "tel:12", "file:///etc/hosts", "\\\\host\\a"])
    expect(pathTarget(url), url).toBe("")
})
