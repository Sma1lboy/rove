/** @jsxImportSource @opentui/react */
/**
 * Second wave of "failed mutations must be VISIBLE" (see failure-toast.test.tsx
 * for the first). These cover the paths that wave missed, where the failure was
 * indistinguishable from success rather than merely quiet:
 *
 *   - Kanban's detail-drawer EDIT: the board redraws from the store on save, so
 *     a rejected update left the card showing its OLD title — reading as an
 *     edit that never happened, not as a refused write.
 *   - The terminal's acquire-failure state: F5 is advertised as the recovery
 *     key but `requestReset` returned early on `!pty`, which is exactly the
 *     state an acquire failure leaves behind. The pane had no exit at all.
 *
 * Each test drives the REAL keys against a rejecting/throwing dependency and
 * asserts what REACHED THE USER — the toast glyph painted on the frame, or the
 * recovered terminal contents. Asserting "the callback ran" is what let the
 * original bugs ship green.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect } from "react"
import { KanbanPage } from "../../src/bundled-plugins/kanban/kanban-page"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { useWorkspaceSelection } from "../../src/tui-react/workspace/use-workspace-selection"
import { MockTaskPty } from "../../src/tui/panes/terminal/pty-mock"
import { type PtyFactory, PtyRegistry } from "../../src/tui/panes/terminal/registry"
import { renderComponent, settle, waitForFrameText } from "./harness"

// Every mount here has a KV provider, which reads and writes `$ROVE_HOME_DIR` — the real ~/.rove without this.
let previousHome: string | undefined
beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-silent-failure-"))
})
afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

const REPO = "/repos/rove"
const BROKEN = "/repos/broken"

function issue(id: number, over: Record<string, unknown> = {}) {
  return { id, title: `story-${id}`, status: "open", created: "2026-08-01", body: "", ...over }
}

/** Poll the frame until it shows every `needle` (or `timeoutMs` passes): fixed sleeps flake on a loaded CI runner. */
async function frameShowing(
  frame: () => Promise<string>,
  needles: readonly string[],
  timeoutMs = 4_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let text = await frame()
  while (!needles.every((n) => text.includes(n)) && Date.now() < deadline) {
    await settle(50)
    text = await frame()
  }
  return text
}

test("kanban: a rejected detail-drawer edit shows an error toast, not the stale card", async () => {
  const orch = {
    listTasks: () => [{ repo: REPO }],
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)] }),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async () => {
      throw new Error("issues store is read-only")
    },
  } as never
  const { frame, mockInput } = await renderComponent(
    <>
      <KanbanPage
        orchestrator={orch}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />
      <ToastOverlay />
    </>,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  await frameShowing(frame, ["story-1"])
  // Open the only card's detail drawer, edit the title, save-and-close (esc).
  mockInput.pressArrow("down")
  await frame()
  mockInput.pressEnter()
  expect(await frameShowing(frame, ["TITLE"])).toContain("TITLE")
  // A startable story opens focused on WORKSPACE (see issue-detail-dialog's
  // initial `field`); the field ring is title→description→engine→workspace→
  // jump, so two tabs wrap around onto the title input.
  mockInput.pressTab()
  await frame()
  mockInput.pressTab()
  await frame()
  mockInput.typeText("-edited")
  expect(await frameShowing(frame, ["story-1-edited"])).toContain("story-1-edited")
  mockInput.pressEscape()
  const text = await frameShowing(frame, ["✕", "Couldn't save story #1"])
  // The board repainted from the store, so the card still reads `story-1`.
  // Without the toast that is the ONLY thing on screen — and it looks exactly
  // like an edit that was never made.
  expect(text).toContain("✕")
  expect(text).toContain("Couldn't save story #1")
}, 15_000)

/**
 * A project whose issue read REJECTS must keep its slot on the board.
 *
 * `listIssues(repo).catch(() => null)` + a `filter(res => res !== null)` took
 * the whole project out of the result, so the tab strip went from two projects
 * to one with no error, no glyph, and no toast. A user with two repos open saw
 * one and had no reason to believe the other existed — the failure was not
 * merely quiet, it was indistinguishable from "you only have one project".
 */
test("kanban: a project whose issue read rejects keeps its slot, says why, and toasts", async () => {
  const reads: Record<string, () => Promise<unknown>> = {
    [REPO]: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)], skipped: 0 }),
    [BROKEN]: async () => {
      throw new Error("JSON Parse error: Unterminated string")
    },
  }
  const orch = {
    listTasks: () => [{ repo: REPO }, { repo: BROKEN }],
    listIssueRepos: async () => [REPO, BROKEN],
    listIssues: async (repo: string) => reads[repo](),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async () => {},
  } as never
  const { frame, mockInput } = await renderComponent(
    <>
      <KanbanPage
        orchestrator={orch}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />
      <ToastOverlay />
    </>,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  // The counter is the proof the project was not dropped: `1/2`, not a bare
  // single-project label. Sorted by repoRoot, `/repos/broken` leads.
  const first = await frameShowing(frame, ["1/2", "✕", "Couldn't read stories for", "Unterminated string"])
  expect(first).toContain("1/2")
  expect(first).toContain("✕")
  expect(first).toContain("Couldn't read stories for")

  // …and the broken project's own section states the failure where its four
  // columns would be. Empty lanes there would read as "no stories filed".
  expect(first).toContain("Couldn't read this project's stories")
  expect(first).toContain("Unterminated string")

  // The healthy project is still fully reachable — tab cycles onto its board.
  mockInput.pressTab()
  const second = await frameShowing(frame, ["story-1"])
  expect(second).toContain("story-1")
  expect(second).not.toContain("Couldn't read this project's stories")
}, 15_000)

/**
 * The terminal's acquire-failure state must not be a dead end.
 *
 * `terminal.exited` names its recovery key ("process exited — F5 restarts
 * it"), and F5 is documented as THE terminal recovery chord. But a
 * `requestReset` that begins `if (!pty) return` does nothing after a failed
 * acquire, which runs `setPty(null)` — so in the one state that most needs
 * recovery, F5 is dead. The only escape is switching tasks away and back, which
 * the screen never mentioned.
 *
 * This drives the real chord through the real pane against a registry whose
 * first spawn throws, and asserts BOTH halves: the hint naming F5 is on
 * screen, and pressing F5 actually brings the terminal up.
 */
/** A registry whose first spawn throws and whose second prints a prompt. */
function failFirstSpawn() {
  const spawns: PtyFactory[] = [
    () => {
      throw new Error("spawn /bin/nope ENOENT")
    },
    (opts) => {
      const pty = new MockTaskPty(opts)
      pty.feed("recovered-shell-prompt$ ")
      return pty
    },
  ]
  let attempt = 0
  const registry = new PtyRegistry((opts) => (spawns[attempt++] as PtyFactory)(opts))
  return { registry, attempts: () => attempt }
}

test("terminal: F5 recovers a failed acquire, and the pane says so", async () => {
  // First spawn throws (the shell is missing); the retry succeeds and the
  // shell prints. A real PtyRegistry wraps it, so acquire/reset run for real.
  const { registry, attempts } = failFirstSpawn()

  const { frame, mockInput } = await renderComponent(
    <Terminal taskId="t1" cwd="/repos/rove" focused={true} registry={registry} />,
    { width: 80, height: 16, providers: { dialog: true, kv: true, notifications: true } },
  )
  // BEFORE the key: the failure is stated AND the way out is named. Without
  // the hint the user has no reason to believe any key would help.
  const failed = await waitForFrameText(frame, "terminal unavailable")
  expect(failed).toContain("terminal unavailable")
  expect(failed).toContain("F5")
  expect(failed).not.toContain("recovered-shell-prompt")

  // mockInput speaks raw bytes; F5 is CSI 15~.
  mockInput.pressKey("\x1b[15~")

  // AFTER: a real shell is up. Asserting the hint alone would have passed
  // against the broken guard — the recovered contents are the actual proof.
  const recovered = await waitForFrameText(frame, "recovered-shell-prompt")
  expect(recovered).not.toContain("terminal unavailable")
  expect(attempts()).toBe(2)
})

test("terminal: clicking the retry hint recovers a failed acquire", async () => {
  const { registry, attempts } = failFirstSpawn()
  const { frame, mockMouse } = await renderComponent(
    <Terminal taskId="t1" cwd="/repos/rove" focused={true} registry={registry} />,
    { width: 80, height: 16, providers: { dialog: true, kv: true, notifications: true } },
  )
  const rows = (await waitForFrameText(frame, "F5 tries again")).split("\n")
  const y = rows.findIndex((row) => row.includes("F5 tries again"))
  expect(y).toBeGreaterThanOrEqual(0)
  await mockMouse.click((rows[y] ?? "").indexOf("F5 tries again") + 1, y)
  await waitForFrameText(frame, "recovered-shell-prompt")
  expect(attempts()).toBe(2)
})

/**
 * Enter on a task whose worktree can't be materialized must not be a TOTAL
 * no-op. `activateWorkspaceTask` correctly refuses to move the selection and
 * calls `reportError`; wiring `reportError` to a bare `console.error` sends it
 * to the daemon log only under the alternate screen, so the row does not move,
 * no toast appears, and the user can press Enter forever with identical
 * results.
 *
 * The unit tests next door cover the error→copy MAPPING. This one covers the
 * WIRING — that the mapped string actually reaches the toast surface.
 * Reverting either half must fail something; a mapping-only suite would pass.
 */
function SelectionHarness(props: { orch: never; notifyError: (m: string) => void }) {
  const selection = useWorkspaceSelection({
    orch: props.orch,
    tasks: [
      {
        id: toTaskId("t1"),
        title: "story task",
        repo: "/repos/rove",
        branch: "feat/x",
        // No worktreePath: activation must go through `ensureWorktree`.
        worktreePath: "",
        kind: "task",
        status: "backlog",
        pinned: false,
        vendor: "claude",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    narrow: false,
    focusWorkspace: () => {},
    kv: { store: {}, set: () => {} },
    notifyError: props.notifyError,
  })
  // Fire the refusal once on mount — re-running on every `selection` identity
  // change would just repeat the same rejected activation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only by design.
  useEffect(() => {
    void selection.activateTask("t1")
  }, [])
  return <text>workspace</text>
}

test("workspace: Enter on an unmaterializable task raises a toast, not just a log line", async () => {
  const orch = {
    activeTaskSignal: () => createStateCell<string | null>(null),
    setActiveTask: async () => {},
    reportUiEvent: () => {},
    ensureWorktree: async () => {
      throw new Error("fatal: not a git repository (or any of the parent directories): .git")
    },
  } as never

  function Harness() {
    const notif = useNotifications()
    return (
      <SelectionHarness
        orch={orch}
        notifyError={(message) => notif.notify({ kind: "error", taskId: "", tabId: "", title: message })}
      />
    )
  }

  const { frame } = await renderComponent(
    <>
      <Harness />
      <ToastOverlay />
    </>,
    { width: 100, height: 20, providers: { dialog: true, kv: true, notifications: true } },
  )
  const text = await waitForFrameText(frame, "isn't a git repo yet")
  expect(text).toContain("✕")
  // The actionable non-git copy, not the generic worktree failure.
  expect(text).toContain("isn't a git repo yet")
})
