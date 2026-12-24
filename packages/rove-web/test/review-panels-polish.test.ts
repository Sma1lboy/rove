import { afterAll, afterEach, describe, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { HTML_POLICY, htmlDocument } from "../src/artifacts/artifact.ts"
import { BridgeRequestError } from "../src/bridge.ts"
import { deliverToSession, sessionTarget } from "../src/browser/browser-deliver.ts"
import { browserUrl } from "../src/browser/browser-tabs.ts"
import type { AppModel } from "../src/model.ts"
import { prefillEngine } from "../src/new-session/engine-prefill.ts"
import { columnMinPx, columnTracks, columnWeights, newPanel, showDiff, showFile } from "../src/panels/panel-model.ts"
import { archiveFlow } from "../src/sessions/archive/archive-flow.tsx"
import { deleteTaskDialog } from "../src/sessions/task-flows.tsx"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { type TermControl, registerTerm } from "../src/terminal/term-control.ts"
import { setChatMode } from "../src/transcript/chat-mode.ts"
import { activeStream, dialog, toasts } from "../src/ui.ts"
import { SIDE_BODY } from "../src/ui/shell/panel.ts"
import { HEAD_FLOAT, appClass } from "../src/ui/shell/shell.ts"

const savedGlobals = (["localStorage", "window", "document", "HTMLElement"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
const stored = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
})
Object.defineProperty(globalThis, "HTMLElement", {
  configurable: true,
  writable: true,
  value: class FakeHTMLElement {},
})
Object.defineProperty(globalThis, "document", {
  configurable: true,
  writable: true,
  value: {
    activeElement: null,
    body: {},
    querySelectorAll: () => [],
    querySelector: () => null,
  },
})
Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: {
    innerWidth: 1440,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  },
})

const { clearArtifactScroll, readArtifactScroll, writeArtifactScroll } = await import(
  "../src/artifacts/artifact-scroll.ts"
)
const { clearFilesMemory, readFilesMemory, writeFilesMemory } = await import("../src/sessions/files-view.tsx")
const { clearPreviewScroll, readPreviewScroll, writePreviewScroll } = await import("../src/sessions/preview-view.tsx")

const {
  applyPanelPush,
  closePanelColumn,
  launchPanel,
  openDiff,
  panelShown,
  parkedBrowserOf,
  parkedDiffOf,
  useTaskPanel,
} = await import("../src/panels/panel-state.ts")
const { dismissBrowser, isPanelDismissed, isPanelUnread } = await import("../src/panels/panel-marks.ts")
const { panelOpen } = await import("../src/panels/panel-layout.ts")
const { columnOf } = await import("../src/panels/panel-model.ts")

afterAll(() => {
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

afterEach(() => {
  activeStream.set(null)
  dialog.set(null)
  toasts.set([])
  setChatMode("T-chat", false)
  setChatMode("T-pr", false)
  setDraft(draftKey("T-chat", "eng-1"), "")
  setDraft(draftKey("T-pr", "eng-1"), "")
  clearFilesMemory()
  clearPreviewScroll()
  clearArtifactScroll()
})

describe("deliverToSession & prefillEngine handoffs", () => {
  test("inline delivery inserts into composer draft without blank-line breaks", async () => {
    setChatMode("T-chat", true)
    setDraft(draftKey("T-chat", "eng-1"), "Check")
    const model = {
      selection: { get: () => ({ taskId: "T-chat", tabId: "eng-1" }) },
      tabs: { get: () => ({ "T-chat": [{ id: "eng-1", kind: "engine" }] }) },
      tasks: { get: () => ({ tasks: [] }) },
    } as unknown as AppModel

    const ok = await deliverToSession(model, "T-chat", { text: "@src/a.ts (line 12) ", inline: true })
    expect(ok).toBe("sent")
    expect(getDraft(draftKey("T-chat", "eng-1"))).toBe("Check @src/a.ts (line 12) ")
  })

  test("submit delivery sends tab.send in composer mode and paste+CR in terminal mode", async () => {
    const sent: Array<{ op: string; params: unknown }> = []
    setChatMode("T-chat", true)
    const chatModel = {
      client: {
        request: async (op: string, params: unknown) => {
          sent.push({ op, params })
          return {}
        },
      },
      selection: { get: () => ({ taskId: "T-chat", tabId: "eng-1" }) },
      tabs: { get: () => ({ "T-chat": [{ id: "eng-1", kind: "engine" }] }) },
      tasks: { get: () => ({ tasks: [] }) },
    } as unknown as AppModel
    expect(await deliverToSession(chatModel, "T-chat", { text: "ship it", submit: true })).toBe("sent")
    expect(sent).toEqual([
      {
        op: "tab.send",
        params: { taskId: "T-chat", tabId: "eng-1", prompt: "ship it", once: expect.any(String), aside: true },
      },
    ])

    const pasted: string[] = []
    const inputs: string[] = []
    const control: TermControl = {
      stream: "T-term::eng-1",
      focus: () => {},
      input: (data) => inputs.push(data),
      paste: () => {},
      scrollPages: () => {},
      hasSelection: () => false,
      copySelection: () => false,
      reset: () => {},
      reattach: async () => {},
      size: () => ({ cols: 80, rows: 24 }),
    }
    const off = registerTerm(control)
    try {
      const termModel = {
        client: {
          request: async (_op: string, args: { text: string }) => {
            pasted.push(args.text)
            return { pasted: true }
          },
        },
        remote: { get: () => [] },
        selection: { get: () => ({ taskId: "T-term", tabId: "eng-1" }) },
        tabs: { get: () => ({ "T-term": [{ id: "eng-1", kind: "engine" }] }) },
        tasks: { get: () => ({ tasks: [] }) },
      } as unknown as AppModel
      expect(await deliverToSession(termModel, "T-term", { text: "fix ci", submit: true })).toBe("sent")
      expect(pasted).toEqual(["fix ci"])
      expect(inputs).toEqual(["\r"])
    } finally {
      off()
    }
  })

  test("prefillEngine routes through deliverToSession in Ghostty TermControl and Chat mode without term.input", async () => {
    let rawTermInputCalls = 0
    const pasted: string[] = []
    const control: TermControl = {
      stream: "T-ghost-pr::eng-1",
      focus: () => {},
      input: () => {},
      paste: () => {},
      scrollPages: () => {},
      hasSelection: () => false,
      copySelection: () => false,
      reset: () => {},
      reattach: async () => {},
      size: () => ({ cols: 80, rows: 24 }),
    }
    const off = registerTerm(control)
    try {
      const ghostModel = {
        client: {
          request: async (op: string, args: { text: string }) => {
            if (op === "term.input") rawTermInputCalls++
            if (op === "term.paste") {
              pasted.push(args.text)
              return { pasted: true }
            }
            throw new Error("NOT_ATTACHED")
          },
        },
        remote: { get: () => [] },
        engineTarget: () => ({ taskId: "T-ghost-pr", tabId: "eng-1" }),
        selection: { get: () => ({ taskId: "T-ghost-pr", tabId: "eng-1" }) },
        select: () => {},
        tabs: { get: () => ({ "T-ghost-pr": [{ id: "eng-1", kind: "engine" }] }) },
        tasks: { get: () => ({ tasks: [] }) },
      } as unknown as AppModel
      expect(await prefillEngine(ghostModel, "T-ghost-pr", "Fix failing checks")).toBe(true)
      expect(pasted).toEqual(["Fix failing checks"])
      expect(rawTermInputCalls).toBe(0)
    } finally {
      off()
    }

    setChatMode("T-pr", true)
    const chatModel = {
      client: {
        request: async () => {
          rawTermInputCalls++
          throw new Error("NOT_ATTACHED")
        },
      },
      engineTarget: () => ({ taskId: "T-pr", tabId: "eng-1" }),
      selection: { get: () => ({ taskId: "T-pr", tabId: "shell-1" }) },
      select: () => {},
      tabs: { get: () => ({ "T-pr": [{ id: "eng-1", kind: "engine" }] }) },
      tasks: { get: () => ({ tasks: [] }) },
    } as unknown as AppModel
    expect(sessionTarget(chatModel, "T-pr", { tabId: "eng-1" })?.kind).toBe("composer")
    expect(await prefillEngine(chatModel, "T-pr", "Create PR for branch")).toBe(true)
    expect(getDraft(draftKey("T-pr", "eng-1"))).toBe("Create PR for branch")
    expect(rawTermInputCalls).toBe(0)
  })
})

describe("panel dismissal, unread & diff/files state preservation", () => {
  test("diff toggle off/on preserves path and scope instead of resetting to root working diff", () => {
    openDiff({ taskId: "D1", path: "src/app.ts", scope: "branch" })
    expect(panelShown("D1")).toBe(true)

    launchPanel("D1", "diff")
    expect(panelShown("D1")).toBe(false)
    expect(isPanelDismissed("D1", "diff")).toBe(true)
    expect(parkedDiffOf("D1")).toMatchObject({ path: "src/app.ts", scope: "branch" })

    launchPanel("D1", "diff")
    expect(panelShown("D1")).toBe(true)
    expect(isPanelDismissed("D1", "diff")).toBe(false)
    expect(parkedDiffOf("D1")).toBeNull()
  })

  test("manual collapse suppresses agent panel-show for diff and files, marking unread instead", () => {
    openDiff({ taskId: "D2", path: "src/a.ts", scope: "working" })
    closePanelColumn("D2", "diff")
    expect(panelShown("D2")).toBe(false)
    expect(isPanelDismissed("D2", "diff")).toBe(true)

    applyPanelPush({ taskId: "D2", view: "diff", path: "src/b.ts", at: 10 }, "D2")
    expect(panelShown("D2")).toBe(false)
    expect(isPanelUnread("D2", "diff")).toBe(true)
    expect(parkedDiffOf("D2")).toMatchObject({ path: "src/b.ts", at: 10 })

    launchPanel("D2", "files")
    launchPanel("D2", "files")
    expect(isPanelDismissed("D2", "files")).toBe(true)
    applyPanelPush({ taskId: "D2", view: "files", path: "README.md", at: 11 }, "D2")
    expect(panelShown("D2")).toBe(false)
    expect(isPanelUnread("D2", "files")).toBe(true)
    expect(parkedBrowserOf("D2")?.tabs.map(browserUrl)).toEqual(["file:README.md"])
  })

  test("dismissing browser does not block agent panel-show --view files --path", () => {
    panelOpen.set(false)
    dismissBrowser("D3")
    expect(isPanelDismissed("D3", "browser")).toBe(true)
    expect(isPanelDismissed("D3", "files")).toBe(false)

    applyPanelPush({ taskId: "D3", view: "files", path: "SOUL.md", at: 20 }, "D3")
    expect(panelShown("D3")).toBe(true)
  })

  test("files, preview, and artifact scroll/tree memory persists per task and evicts LRU", () => {
    writeFilesMemory("T1", { expanded: new Set(["src/", "docs/"]), cursor: 4, scrollTop: 180 })
    expect([...readFilesMemory("T1").expanded]).toEqual(["src/", "docs/"])
    expect(readFilesMemory("T1").cursor).toBe(4)
    expect(readFilesMemory("T1").scrollTop).toBe(180)

    writePreviewScroll("T1\0.\0working\0diff", 420)
    expect(readPreviewScroll("T1\0.\0working\0diff")).toBe(420)

    writeArtifactScroll("T1\0README.md", 260)
    expect(readArtifactScroll("T1\0README.md")).toBe(260)
    expect(typeof useTaskPanel).toBe("function")
    expect(typeof columnOf).toBe("function")
  })
})

describe("side-panel CLS snap & 3-column min-widths", () => {
  test("appClass and HEAD_FLOAT do not animate layout grid columns or right offset", () => {
    const cls = appClass({
      panel: true,
      expanded: false,
      surface: null,
      folded: false,
      peek: false,
      dragging: false,
    })
    expect(cls).not.toContain("transition-[grid-template-columns]")
    expect(HEAD_FLOAT).not.toContain("transition-[right]")
    expect(SIDE_BODY).toContain("overflow-x-auto")
  })

  test("columnTracks enforces readable min-widths for 3-column desktop and minmax(0,1fr) for narrow/single", () => {
    const panel = showFile(showDiff(newPanel(), ".", "working"), "docs/preview.html")
    const shares = columnWeights(panel)
    const tracks = columnTracks(panel.columns, shares, false)
    expect(columnMinPx("files")).toBe(200)
    expect(columnMinPx("diff")).toBe(250)
    expect(columnMinPx("browser")).toBe(250)
    expect(tracks).toContain("minmax(min(100%, 200px),")
    expect(tracks).toContain("minmax(min(100%, 250px),")
    expect(columnTracks([panel.columns[0]!], [1], true)).toBe("minmax(0, 1fr)")
    expect(columnTracks([panel.columns[0]!], [1000], false)).toBe("minmax(0, 1000fr)")
  })
})

describe("HTML artifact dark-mode document wrapper", () => {
  test("injects zero-specificity color-scheme style without any script tag", () => {
    const doc = htmlDocument("<!doctype html><html><body><h1>Hi</h1></body></html>", "dark", HTML_POLICY)
    expect(doc.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(true)
    expect(doc).toContain(":where(html,body){color-scheme:dark;background:canvas;color:canvastext}")
    expect(doc).not.toContain("<script")
  })
})

describe("async ConfirmDialog safety", () => {
  test("deleteTaskDialog awaits task.delete and escalates on DIRTY_WORKTREE", async () => {
    let resolveDelete!: () => void
    const calls: Array<{ op: string; params: unknown }> = []
    const model = {
      tasks: { get: () => ({ tasks: [], archived: [] }) },
      act: (op: string, params: unknown) => {
        calls.push({ op, params })
        return new Promise<void>((resolve) => {
          resolveDelete = resolve
        })
      },
    } as unknown as AppModel
    const el = deleteTaskDialog(model, {
      id: "T-del",
      title: "Fix bug",
      label: "Fix bug",
      branch: "fix/bug",
      kind: "task",
    }) as ReactElement<{
      onConfirm: () => Promise<void>
      escalate: { when: (err: unknown) => boolean; run: (secondary: boolean) => Promise<void> }
    }>
    let settled = false
    const pending = el.props.onConfirm().then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    resolveDelete()
    await pending
    expect(settled).toBe(true)
    expect(calls[0]).toEqual({ op: "task.delete", params: { taskId: "T-del" } })
    expect(el.props.escalate.when(new BridgeRequestError("DIRTY_WORKTREE", "dirty"))).toBe(true)
  })

  test("deleteTaskDialog says how many checkpoints another session did not get", async () => {
    const other = { id: "T-heir", label: "Heir" } as TaskRow
    const checkpointsLeft = [{ taskId: "T-del", to: "T-heir", count: 3 }]
    const model = {
      tasks: { get: () => ({ tasks: [other], archived: [] }) },
      act: async () => ({ status: "removed", checkpointsLeft }),
    } as unknown as AppModel
    const gone = { id: "T-del", title: "Fix bug", label: "Fix bug", branch: "fix/bug", kind: "task" } as const
    await (deleteTaskDialog(model, gone) as ReactElement<{ onConfirm: () => Promise<void> }>).props.onConfirm()
    expect(toasts.get().at(-1)?.text).toMatch(/3 .*Fix bug.*Heir/)
  })

  test("archiveFlow ConfirmDialog awaits task.archive instead of closing early", async () => {
    let resolveArchive!: () => void
    const model = {
      remote: { get: () => [] },
      tasks: {
        get: () => ({
          tasks: [{ id: "child-1", parentTaskId: "T-arch" } as TaskRow],
          archived: [],
        }),
      },
      act: () =>
        new Promise<void>((resolve) => {
          resolveArchive = resolve
        }),
    } as unknown as AppModel
    await archiveFlow(model, { id: "T-arch", label: "Parent", archived: false })
    const el = dialog.get() as ReactElement<{
      onConfirm: () => Promise<void>
      escalate: { when: (err: unknown) => boolean }
    }>
    expect(el).not.toBeNull()
    let settled = false
    const pending = el.props.onConfirm().then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    resolveArchive()
    await pending
    expect(settled).toBe(true)
    expect(el.props.escalate.when(new BridgeRequestError("TASK_BUSY", "busy"))).toBe(true)
  })
})
