import { afterEach, beforeEach, expect, test } from "bun:test"

const savedSession = globalThis.sessionStorage
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  })
})
afterEach(() => {
  Object.assign(globalThis, { sessionStorage: savedSession })
})

test("the open composer keeps its project and sky for a reload, without a link's one-shot prompt", async () => {
  const { newSession, openNewSession } = await import("../src/ui.ts")

  openNewSession("/repo", undefined, undefined, "from a link")
  expect(JSON.parse(kept.get("rove.web.newSession") ?? "null")).toEqual({ repo: "/repo", sky: "orbit" })

  newSession.set(null)
  expect(kept.has("rove.web.newSession")).toBe(false)
  openNewSession("/repo")
  expect(newSession.get()?.sky).toBe("comet")
  openNewSession("/repo")
  expect(newSession.get()?.sky).toBe("rings")
  openNewSession("/repo")
  expect(JSON.parse(kept.get("rove.web.newSession") ?? "null").sky).toBe("starlings")
  openNewSession("/repo")
  expect(newSession.get()?.sky).toBe("orbit")
  newSession.set(null)
})

test("the open page is remembered for a reload, and forgotten once closed", async () => {
  const { page } = await import("../src/ui.ts")

  page.set("routines")
  expect(JSON.parse(kept.get("rove.web.page") ?? "null")).toBe("routines")

  page.set(null)
  expect(kept.has("rove.web.page")).toBe(false)
})

test("the global New task opens on No folder; a project's + opens in that project", async () => {
  const { startNewTask } = await import("../src/new-session/new-session-view.tsx")
  const { newSession } = await import("../src/ui.ts")

  startNewTask()
  expect(newSession.get()).toMatchObject({ ungrouped: true })
  expect(newSession.get()?.repo).toBeUndefined()

  startNewTask("/r/app")
  expect(newSession.get()).toMatchObject({ repo: "/r/app" })
  expect(newSession.get()?.ungrouped).toBeUndefined()
  newSession.set(null)
})

test("leaving an action discards its restore point without replacing the ordinary draft", async () => {
  const { openNewSessionFrom, newSession, page, actionDrafts, discardAction } = await import("../src/ui.ts")
  const { keepDraft, promptDraft } = await import("../src/new-session/new-session-draft.ts")
  keepDraft("ordinary draft")
  for (const start of [
    { handoff: { taskId: "A", tabId: "tab-2" } },
    { forkOf: "A" },
    { runAgain: "A" },
    { retryOf: { id: "A", label: "A" }, prompt: "brief" },
  ]) {
    openNewSessionFrom(start)
    expect(kept.has("rove.web.newSession")).toBe(false)
    const original = newSession.get()
    if (!original) throw new Error("session action did not open")
    page.set("sessions")
    page.set(null)
    expect(newSession.get()).toBeNull()
    expect(actionDrafts.get()).toContain(original)
    openNewSessionFrom(start)
    expect(newSession.get()).toBe(original)
    discardAction()
    expect(actionDrafts.get()).not.toContain(original)
    expect(promptDraft()).toBe("ordinary draft")
  }
  keepDraft("")
})

test("Escape keeps a fork's typed message with the fork, and a reload keeps both", async () => {
  const ui = await import("../src/ui.ts")
  const { getDraft, restoreDrafts, setDraft } = await import("../src/terminal/composer/term-drafts.ts")
  ui.openNewSessionFrom({ forkOf: "A" })
  ui.leaveAction()
  expect(ui.actionDrafts.get()).toEqual([])

  ui.openNewSessionFrom({ forkOf: "A" })
  const seed = ui.newSession.get()
  if (!seed) throw new Error("the fork did not open")
  const key = ui.actionDraftKey(seed)
  setDraft(key, '[["prompt","try the other way"]]')
  ui.leaveAction()
  expect(ui.newSession.get()).toBeNull()
  restoreDrafts()
  expect(getDraft(key)).toContain("try the other way")
  expect(JSON.parse(kept.get("rove.web.actions") ?? "[]")).toMatchObject([{ forkOf: "A" }])
  expect(getDraft(ui.actionDraftKey({ forkOf: "B" }))).toBe("")

  ui.finishAction(seed)
  expect(getDraft(key)).toBe("")
  expect(kept.get("rove.web.actions")).toBe("[]")
})

test("a half-written new session comes back with the folder it was for; an empty one opens on No folder", async () => {
  const { draftPlace, keepDraft, keepPlace } = await import("../src/new-session/new-session-draft.ts")
  const place = { repos: ["/r/api"], clones: ["acme/site"], bases: { "/r/api": "release" } }

  keepDraft("add a /health endpoint")
  keepPlace(place)
  expect(draftPlace({})).toEqual(place)
  expect(draftPlace({ repo: "/r/web" })).toBeNull()
  expect(draftPlace({ machine: "deck" })).toBeNull()

  keepDraft("")
  expect(draftPlace({})).toBeNull()
  kept.set("rove.web.newSession.attachments", JSON.stringify([{ id: "a", name: "mock.png" }]))
  expect(draftPlace({})).toEqual(place)

  keepPlace(null)
  keepDraft("the next one")
  expect(draftPlace({})).toBeNull()
  keepDraft("")
})
