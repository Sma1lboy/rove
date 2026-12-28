import type { WebContents } from "electron"
import { BROWSER_KEY_CODES } from "./action-helpers"
import { type Check, callOnObject, cdp } from "./page-target"

const DELIVERY_MS = 10_000
const RETRY_MS = 100

type Landed = "hit" | "miss" | "nothing" | "unsure"

const ARM_CLICK = `function() {
  this.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = this.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const mine = (path) => path.includes(this) || path.some((el) => el instanceof HTMLLabelElement && el.control === this);
  const top = this.getRootNode().elementFromPoint(x, y);
  const above = [];
  for (let el = top; el; el = el.parentElement) above.push(el);
  const state = { x, y, landed: "nothing", reachable: r.width + r.height > 0 && mine(above), stop: () => {} };
  if (!state.reachable) return state;
  if (/^I?FRAME$/.test(top.tagName)) {
    state.stop = () => { state.landed = document.activeElement === top ? "hit" : "unsure"; };
    return state;
  }
  const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
  const watch = (e) => {
    if (!e.isTrusted) return;
    if (state.landed === "nothing" && e.type.endsWith("down")) state.landed = mine(e.composedPath()) ? "hit" : "miss";
    if (state.landed !== "miss") return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of types) addEventListener(type, watch, true);
  state.stop = () => types.forEach((type) => removeEventListener(type, watch, true));
  return state;
}`

const ARM_KEYS = `(() => {
  const state = { landed: "nothing", stop: () => {} };
  const active = document.activeElement;
  if (active instanceof HTMLIFrameElement || active instanceof HTMLFrameElement) {
    state.landed = "hit";
    return state;
  }
  const types = ["keydown", "beforeinput", "input"];
  const watch = (e) => { if (e.isTrusted) state.landed = "hit"; };
  for (const type of types) addEventListener(type, watch, true);
  state.stop = () => types.forEach((type) => removeEventListener(type, watch, true));
  return state;
})()`

export function wakeForInput(wc: WebContents): void {
  if (!wc.isDestroyed()) wc.setBackgroundThrottling(false)
}

export function restAfterInput(wc: WebContents): void {
  if (!wc.isDestroyed()) wc.setBackgroundThrottling(true)
}

async function landed(wc: WebContents, watch: string): Promise<Landed> {
  try {
    return await callOnObject<Landed>(wc, watch, "function() { this.stop(); return this.landed; }")
  } catch {
    return "hit"
  }
}

async function deliver(wc: WebContents, what: string, check: Check, send: () => Promise<Landed>): Promise<void> {
  const end = Date.now() + DELIVERY_MS
  while (Date.now() < end) {
    check()
    wakeForInput(wc)
    const landed = await send()
    if (landed === "hit") return
    if (landed === "unsure")
      throw new Error(`the ${what} went into an iframe, which did not take focus: check the page`)
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
  }
  throw new Error(`the page did not receive the ${what}`)
}

type Armed = {
  readonly result?: { readonly objectId?: string }
  readonly exceptionDetails?: { readonly text?: string }
}

function watchId(armed: Armed): string {
  if (!armed.result?.objectId) throw new Error(armed.exceptionDetails?.text ?? "could not watch the page for input")
  return armed.result.objectId
}

export async function dispatchMouse(wc: WebContents, type: string, at: { x: number; y: number }): Promise<void> {
  const button = type === "mouseMoved" ? { button: "none", clickCount: 0 } : { button: "left", clickCount: 1 }
  await cdp(wc, "Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...button })
}

export async function clickObject(wc: WebContents, objectId: string, check: Check): Promise<void> {
  await deliver(wc, "click", check, async () => {
    const watch = watchId(await cdp<Armed>(wc, "Runtime.callFunctionOn", { objectId, functionDeclaration: ARM_CLICK }))
    const at = await callOnObject<{ x: number; y: number; reachable: boolean }>(
      wc,
      watch,
      "function() { return { x: this.x, y: this.y, reachable: this.reachable }; }",
    )
    if (!at.reachable) {
      await callOnObject(wc, objectId, "function() { this.click(); }")
      return "hit"
    }
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await dispatchMouse(wc, type, at)
    return landed(wc, watch)
  })
}

async function deliverKeys(wc: WebContents, what: string, check: Check, send: () => Promise<void>): Promise<void> {
  await deliver(wc, what, check, async () => {
    const watch = watchId(await cdp<Armed>(wc, "Runtime.evaluate", { expression: ARM_KEYS }))
    await send()
    return landed(wc, watch)
  })
}

export async function insertText(wc: WebContents, text: string, check: Check): Promise<void> {
  if (text) await deliverKeys(wc, "text", check, () => cdp(wc, "Input.insertText", { text }).then(() => {}))
}

export async function pressKey(wc: WebContents, rawKey: string, check: Check): Promise<void> {
  const mapped = BROWSER_KEY_CODES[rawKey] ?? {
    key: rawKey,
    code: rawKey.length === 1 ? `Key${rawKey.toUpperCase()}` : rawKey,
    vk: rawKey.length === 1 ? rawKey.toUpperCase().charCodeAt(0) : 0,
    ...(rawKey.length === 1 ? { text: rawKey } : {}),
  }
  await deliverKeys(wc, "key", check, async () => {
    await cdp(wc, "Input.dispatchKeyEvent", {
      type: mapped.text ? "keyDown" : "rawKeyDown",
      key: mapped.key,
      code: mapped.code,
      windowsVirtualKeyCode: mapped.vk,
      nativeVirtualKeyCode: mapped.vk,
      ...(mapped.text ? { text: mapped.text, unmodifiedText: mapped.text } : {}),
    })
    await cdp(wc, "Input.dispatchKeyEvent", {
      type: "keyUp",
      key: mapped.key,
      code: mapped.code,
      windowsVirtualKeyCode: mapped.vk,
      nativeVirtualKeyCode: mapped.vk,
    })
  })
}
