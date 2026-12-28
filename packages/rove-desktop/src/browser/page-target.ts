import type { WebContents } from "electron"

export interface Target {
  readonly ref?: string
  readonly selector?: string
}

export type PointKind = "click" | "move" | "type" | "check" | "select" | "upload" | "scroll"

export interface AutomationTab {
  readonly id: string
  readonly webContents: WebContents
  readonly visible?: boolean
  refs: ReadonlyMap<string, number>
  point?: (at: { x: number; y: number } | null, kind: PointKind, name: string) => Promise<void>
}

const LOCATE = `function(scroll, lead) {
  if (scroll) this.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const box = this instanceof HTMLLabelElement && this.control ? this.control.getBoundingClientRect() : null;
  const r = box && box.width + box.height > 0 ? box : this.getBoundingClientRect();
  const x = r.left + (lead ? Math.min(r.width, r.height) : r.width) / 2, y = r.top + r.height / 2;
  const typed = this instanceof HTMLInputElement && !/^(button|submit|reset)$/.test(this.type);
  const said = this.getAttribute("aria-label") || (this.labels && this.labels[0] && this.labels[0].innerText) || this.placeholder || (typed ? "" : this.innerText || this.value) || this.title || "";
  return { x, y, seen: r.width + r.height > 0 && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight, name: String(said).replace(/\\s+/g, " ").trim().slice(0, 40) };
}`

export async function pointAt(tab: AutomationTab, objectId: string, kind: PointKind, say?: string): Promise<boolean> {
  if (!tab.point || !tab.visible) return true
  try {
    const at = await callOnObject<{ x: number; y: number; seen: boolean; name: string }>(
      tab.webContents,
      objectId,
      LOCATE,
      [kind === "click" || kind === "upload" || kind === "scroll", kind === "check"],
    )
    await tab.point(at.seen ? at : null, kind, say ?? at.name)
    return at.seen
  } catch {
    return true
  }
}

export async function ensureDebugger(wc: WebContents): Promise<void> {
  if (wc.isDestroyed()) throw new Error("tab is closed")
  if (!wc.debugger.isAttached()) {
    wc.debugger.attach("1.3")
  }
}

export async function cdp<T = Record<string, unknown>>(
  wc: WebContents,
  method: string,
  params?: Record<string, unknown>,
): Promise<T> {
  await ensureDebugger(wc)
  return (await wc.debugger.sendCommand(method, params)) as T
}

export async function resolveTargetObjectId(tab: AutomationTab, target: Target): Promise<string> {
  const wc = tab.webContents
  if (target.ref) {
    const backendNodeId = tab.refs.get(target.ref)
    if (backendNodeId === undefined) {
      throw new Error(`unknown ref "${target.ref}" — run snap first`)
    }
    await cdp(wc, "DOM.enable")
    const { object } = await cdp<{ object?: { objectId?: string } }>(wc, "DOM.resolveNode", { backendNodeId })
    if (!object?.objectId) throw new Error(`ref "${target.ref}" is no longer in the DOM`)
    const element = await cdp<{ result?: { objectId?: string } }>(wc, "Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration: "function() { return this.nodeType === Node.TEXT_NODE ? this.parentElement : this; }",
    })
    if (!element.result?.objectId) throw new Error(`ref "${target.ref}" is no longer in the DOM`)
    return element.result.objectId
  }
  if (target.selector) {
    const res = await cdp<{ result?: { objectId?: string; subtype?: string } }>(wc, "Runtime.evaluate", {
      expression: `document.querySelector(${JSON.stringify(target.selector)})`,
      returnByValue: false,
    })
    if (!res.result?.objectId || res.result.subtype === "null") {
      throw new Error(`selector not found: ${target.selector}`)
    }
    return res.result.objectId
  }
  throw new Error("step requires either ref (@eN) or selector")
}

export async function callOnObject<T = unknown>(
  wc: WebContents,
  objectId: string,
  functionDeclaration: string,
  args: readonly unknown[] = [],
): Promise<T> {
  const res = await cdp<{
    result?: { value?: T }
    exceptionDetails?: { text?: string; exception?: { description?: string } }
  }>(wc, "Runtime.callFunctionOn", {
    objectId,
    functionDeclaration,
    arguments: args.map((value) => ({ value })),
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  })
  if (res.exceptionDetails) {
    const detail = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "DOM action failed"
    throw new Error(detail)
  }
  return res.result?.value as T
}
