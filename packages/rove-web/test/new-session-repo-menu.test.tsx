import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { locale } = await import("../src/i18n/index.ts")
const { createStore } = await import("../src/store.ts")
const { remember } = await import("../src/lib/remembered.ts")
const { RepoMenu } = await import("../src/new-session/new-session-repo-menu.tsx")
const { typedFolders } = await import("../src/new-session/new-session-typed-path.ts")

const model = {
  client: { conn: createStore({ state: "open" }), request: async () => ({}), onOpen: () => () => {} },
} as unknown as AppModel
remember(model, "github.repos", undefined, {
  repos: [
    { nameWithOwner: "acme/mobile", description: "", isPrivate: true },
    { nameWithOwner: "acme/mobile-web", description: "", isPrivate: false },
    { nameWithOwner: "dev/dotfiles", description: "", isPrivate: false },
  ],
})

function menu(query: string): string {
  locale.set("en")
  return renderToStaticMarkup(
    <RepoMenu
      model={model}
      saved={["/home/me/code/billing"]}
      picked={[]}
      primary=""
      home="/home/me"
      query={query}
      onQuery={() => {}}
      onToggle={() => {}}
      onClone={() => {}}
      close={() => {}}
    />,
  )
}
const at = (page: string, text: string) => page.indexOf(`>${text}<`)

test("half of one of your repositories' names lists that repository first, and the clone of what was typed under it", () => {
  const page = menu("acme/mob")
  expect(at(page, "acme/mobile")).toBeGreaterThan(-1)
  expect(at(page, "Clone acme/mob")).toBeGreaterThan(at(page, "acme/mobile-web"))
  expect(at(page, "acme/mobile")).toBeLessThan(at(page, "acme/mobile-web"))
})

test("a repository that is not yours is still one row: clone what was typed", () => {
  const page = menu("someone/else")
  expect(at(page, "Clone someone/else")).toBeGreaterThan(-1)
  expect(page).not.toContain("Your GitHub repositories")
})

test("a typed path is not a row until this computer says which folders it can mean", () => {
  const page = menu("~/code/billin")
  expect(page).not.toContain("/home/me/code/billin<")
  expect(page).not.toContain("No folder at that path")
})

test("a typed path means the folder itself when it exists, then the folders whose name starts with it", () => {
  const under = { base: "/home/me/code/", names: ["acme-api", "acme-web"], git: ["acme-api"] }
  expect(typedFolders({ ...under, dir: null })).toEqual(["/home/me/code/acme-api", "/home/me/code/acme-web"])
  expect(typedFolders({ base: "/home/me/", names: ["code"], git: [], dir: "/home/me/code" })).toEqual(["/home/me/code"])
  expect(typedFolders({ base: "/home/me/code/", names: [], git: [], dir: null })).toEqual([])
  expect(typedFolders(null)).toEqual([])
})
