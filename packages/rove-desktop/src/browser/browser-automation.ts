import type { WebContents } from "electron"
import { batchStepActionKind, batchStepDetail } from "./action-helpers"
import type {
  BatchResult,
  BatchStep,
  BatchStepResult,
  BrowserActionKind,
  BrowserBounds,
  SnapshotResult,
} from "./browser-protocol"
import { type RawAxNode, buildSnapshot } from "./browser-snapshot"
import { navigateContents, screenshotTab } from "./nav-capture"
import {
  type ChooserGuard,
  checkTarget,
  clickTarget,
  fillTarget,
  focusTarget,
  guardFileChooser,
  hoverTarget,
  selectTarget,
} from "./page-actions"
import {
  type AutomationTab,
  type Check,
  callOnObject,
  cdp,
  pointAt,
  resolveTargetObjectId,
  watchPointed,
} from "./page-target"
import { insertText, pressKey, restAfterInput } from "./real-input"

export { type AutomationTab, navigateContents, screenshotTab }

const DEFAULT_WAIT_TIMEOUT_MS = 10_000
const MAX_WAIT_TIMEOUT_MS = 30_000
const GUARDED: ReadonlySet<BatchStep["action"]> = new Set(["click", "press", "upload"])

export async function snapTab(
  tab: AutomationTab,
  opts: { readonly interactive?: boolean; readonly root?: string; readonly maxNodes?: number } = {},
): Promise<SnapshotResult> {
  const wc = tab.webContents
  let rootBackendNodeId: number | undefined
  if (opts.root) {
    rootBackendNodeId = tab.refs.get(opts.root)
    if (rootBackendNodeId === undefined) {
      throw new Error(`unknown snapshot ref "${opts.root}" — run snap first to obtain current @eN refs`)
    }
  }
  await cdp(wc, "Accessibility.enable")
  const { nodes: rawNodes } = await cdp<{ nodes: RawAxNode[] }>(wc, "Accessibility.getFullAXTree")
  const built = buildSnapshot(rawNodes, {
    interactive: opts.interactive,
    rootBackendNodeId,
    maxNodes: opts.maxNodes,
  })
  if (!built) {
    throw new Error(`snapshot root "${opts.root}" is no longer attached to the page — run snap again`)
  }
  tab.refs = built.refs
  return {
    id: tab.id,
    url: wc.getURL(),
    title: wc.getTitle(),
    interactive: opts.interactive === true,
    ...(opts.root ? { root: opts.root } : {}),
    count: built.nodes.length,
    totalNodes: built.totalNodes,
    truncated: built.truncated,
    text: built.text,
    nodes: built.nodes,
  }
}

export async function evalTab(
  tab: AutomationTab,
  expr: string,
  opts: { readonly awaitPromise?: boolean } = {},
): Promise<{ id: string; url: string; value: unknown; undefined?: true }> {
  const wc = tab.webContents
  const res = await cdp<{
    result?: { type?: string; value?: unknown; description?: string }
    exceptionDetails?: { text?: string; exception?: { description?: string } }
  }>(wc, "Runtime.evaluate", {
    expression: expr,
    returnByValue: true,
    awaitPromise: opts.awaitPromise !== false,
    userGesture: true,
  })
  if (res.exceptionDetails) {
    const detail = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "evaluation error"
    throw new Error(`EVAL_ERROR: ${detail}`)
  }
  const isUndefined = res.result?.type === "undefined"
  return {
    id: tab.id,
    url: wc.getURL(),
    value: isUndefined ? null : (res.result?.value ?? null),
    ...(isUndefined ? { undefined: true as const } : {}),
  }
}

async function waitForCondition(
  wc: WebContents,
  opts: { readonly selector?: string; readonly text?: string; readonly timeoutMs: number },
): Promise<void> {
  const deadline = Date.now() + opts.timeoutMs
  while (Date.now() < deadline) {
    const check = opts.selector
      ? `Boolean(document.querySelector(${JSON.stringify(opts.selector)}))`
      : `Boolean(document.body && document.body.innerText.includes(${JSON.stringify(opts.text ?? "")}))`
    const res = await cdp<{ result?: { value?: unknown } }>(wc, "Runtime.evaluate", {
      expression: check,
      returnByValue: true,
    })
    if (res.result?.value === true) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`wait timed out after ${opts.timeoutMs}ms (${opts.selector ?? opts.text ?? ""})`)
}

async function scrollTarget(
  tab: AutomationTab,
  step: Extract<BatchStep, { action: "scroll" }>,
  check: Check,
): Promise<void> {
  if (step.ref || step.selector) {
    const objectId = await resolveTargetObjectId(tab, step)
    await callOnObject(
      tab.webContents,
      objectId,
      `function() { this.scrollIntoView({ block: "center", inline: "center" }); }`,
    )
    await pointAt(tab, objectId, "scroll", check)
    return
  }
  await evalTab(tab, `window.scrollBy(${Number(step.x ?? 0)}, ${Number(step.y ?? 400)})`)
}

async function runWaitStep(wc: WebContents, step: Extract<BatchStep, { action: "wait" }>): Promise<void> {
  const timeoutMs = Math.min(MAX_WAIT_TIMEOUT_MS, Math.max(100, step.timeout ?? DEFAULT_WAIT_TIMEOUT_MS))
  if (step.selector || step.text) {
    await waitForCondition(wc, { selector: step.selector, text: step.text, timeoutMs })
    return
  }
  const ms = Math.min(MAX_WAIT_TIMEOUT_MS, Math.max(0, step.ms ?? 250))
  await new Promise((r) => setTimeout(r, ms))
}

async function runBatchStep(
  tab: AutomationTab,
  step: BatchStep,
  guard: ChooserGuard | null,
  opts: {
    readonly bridgeOrigin: string | null
    readonly assertControl?: (step: BatchStep) => void
    readonly capturePngBase64?: (id: string, rect?: BrowserBounds) => Promise<string>
  },
): Promise<unknown> {
  const wc = tab.webContents
  const check = () => opts.assertControl?.(step)
  switch (step.action) {
    case "nav":
      await navigateContents(wc, step.url, { bridgeOrigin: opts.bridgeOrigin, waitUntil: step.waitUntil })
      return { url: wc.getURL(), title: wc.getTitle() }
    case "click":
      await clickTarget(tab, step, check)
      watchPointed(tab)
      return void (await guard?.refuse())
    case "upload":
      return guard?.upload(tab, step, check)
    case "hover":
      return void (await hoverTarget(tab, step, check))
    case "focus":
      return void (await focusTarget(tab, step, check))
    case "fill":
      return void (await fillTarget(tab, step, check))
    case "type":
      if (step.ref || step.selector) await focusTarget(tab, step, check, "type")
      return void (await insertText(wc, step.text, check))
    case "press":
      if (step.ref || step.selector) await focusTarget(tab, step, check)
      if (tab.visible) await tab.point?.(null, "key", step.key).catch(() => {})
      await pressKey(wc, step.key, check)
      if (tab.visible) void tab.point?.(null, "key", "").catch(() => {})
      watchPointed(tab)
      return void (await guard?.refuse())
    case "select":
      return void (await selectTarget(tab, step, check))
    case "check":
      return void (await checkTarget(tab, step, check))
    case "scroll":
      return void (await scrollTarget(tab, step, check))
    case "wait":
      return void (await runWaitStep(wc, step))
    case "eval":
      return (await evalTab(tab, step.expr)).value
    case "snap":
      return snapTab(tab, { interactive: step.interactive, root: step.root, maxNodes: step.maxNodes })
    case "screenshot":
      return screenshotTab(tab, { rect: step.rect, out: step.out, capturePngBase64: opts.capturePngBase64 })
    default:
      throw new Error(`unknown action "${(step as { action?: unknown }).action}"`)
  }
}

export async function batchTab(
  tab: AutomationTab,
  steps: readonly BatchStep[],
  opts: {
    readonly bridgeOrigin: string | null
    readonly onAction?: (action: BrowserActionKind, detail: string) => void
    readonly assertControl?: (step: BatchStep) => void
    readonly capturePngBase64?: (id: string, rect?: BrowserBounds) => Promise<string>
  },
): Promise<BatchResult> {
  const wc = tab.webContents
  const results: BatchStepResult[] = []
  let allOk = true
  const guard = steps.some((step) => GUARDED.has(step.action)) ? await guardFileChooser(wc) : null

  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!
      opts.assertControl?.(step)
      const kind = batchStepActionKind(step)
      if (kind) opts.onAction?.(kind, batchStepDetail(step))
      try {
        const value = await runBatchStep(tab, step, guard, opts)
        if (kind) watchPointed(tab)
        results.push({ index: i, action: step.action, ok: true, ...(value !== undefined ? { value } : {}) })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (message.startsWith("OWNER_HUMAN:")) throw err
        results.push({ index: i, action: step.action, ok: false, error: message })
        if (!step.optional) {
          allOk = false
          break
        }
      }
    }
  } finally {
    await guard?.release().catch(() => {})
    restAfterInput(wc)
  }
  const destroyed = wc.isDestroyed()
  return {
    id: tab.id,
    url: destroyed ? "" : wc.getURL(),
    title: destroyed ? "" : wc.getTitle(),
    ok: allOk,
    completed: results.filter((r) => r.ok).length,
    total: steps.length,
    results,
  }
}
