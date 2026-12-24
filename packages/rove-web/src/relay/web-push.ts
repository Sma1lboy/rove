import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { type Store, createStore } from "../store.ts"
import { focusedTerm } from "../terminal/term-control.ts"
import { toast } from "../ui.ts"

export type PushState = "unsupported" | "blocked" | "off" | "on"

const CHOICE_KEY = "rove.web.push"
type Choice = "on" | "off" | "asked"
const choice = () => localStorage.getItem(CHOICE_KEY) as Choice | null
const choose = (next: Choice) => localStorage.setItem(CHOICE_KEY, next)

export const pushNow: Store<PushState | null> = createStore<PushState | null>(null)
let reachable = false

export function pushSupported(): boolean {
  return (
    !window.roveDesktop &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  )
}

const registration = (): Promise<ServiceWorkerRegistration> => navigator.serviceWorker.register("sw.js")

export async function pushState(client: BridgeClient): Promise<PushState> {
  if (!pushSupported()) return "unsupported"
  if (Notification.permission === "denied") return "blocked"
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return "off"
  const { subscribed } = await client.request<{ subscribed: boolean }>("push.status", { endpoint: sub.endpoint })
  return subscribed ? "on" : "off"
}

export async function enablePush(client: BridgeClient): Promise<PushState> {
  if (!pushSupported()) return "unsupported"
  if ((await Notification.requestPermission()) !== "granted") return "blocked"
  const reg = await registration()
  await navigator.serviceWorker.ready
  const { publicKey } = await client.request<{ publicKey: string }>("push.key")
  let sub = await reg.pushManager.getSubscription()
  if (sub?.options.applicationServerKey && keyOf(sub.options.applicationServerKey) !== publicKey) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: fromB64url(publicKey) as BufferSource,
  })
  await client.request("push.subscribe", { subscription: sub.toJSON() })
  choose("on")
  pushNow.set("on")
  return "on"
}

async function heldElsewhere(client: BridgeClient): Promise<boolean> {
  const { publicKey } = await client.request<{ publicKey: string }>("push.key")
  const held = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  return held?.options.applicationServerKey ? keyOf(held.options.applicationServerKey) !== publicKey : false
}

export async function startPush(client: BridgeClient): Promise<void> {
  if (!pushSupported()) return
  const elsewhere = await heldElsewhere(client)
  reachable = true
  const state = await pushState(client)
  pushNow.set(state)
  const chosen = choice()
  if (chosen === "off") return void (state === "on" && (await disablePush(client)))
  if (state === "on" && !chosen) choose("on")
  if (state !== "off" || Notification.permission !== "granted" || elsewhere) return
  await enablePush(client)
  if (!chosen) toast(t("inbox.pushOn"), "info", { label: t("inbox.pushOff"), run: () => void disablePush(client) })
}

export function askForPush(client: BridgeClient): void {
  const chosen = choice()
  if (!reachable || chosen === "off" || chosen === "asked" || Notification.permission !== "default") return
  if (navigator.userActivation?.isActive === false) return
  choose("asked")
  void enablePush(client).catch(() => undefined)
}

export function askFromTerminal(model: AppModel): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.isComposing || !focusedTerm.get()) return
    const { taskId } = model.selection.get()
    if (taskId && model.engineTarget(taskId).tabId) askForPush(model.client)
  }
  window.addEventListener("keydown", onKey, true)
  return () => window.removeEventListener("keydown", onKey, true)
}

export async function disablePush(client: BridgeClient): Promise<PushState> {
  choose("off")
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (sub) {
    await client.request("push.unsubscribe", { endpoint: sub.endpoint })
    await sub.unsubscribe()
  }
  pushNow.set("off")
  return "off"
}

export async function showTaskNotice(taskId: string, kind: string, title: string, body: string): Promise<void> {
  const options = { body, tag: `task:${taskId}:${kind}`, icon: "icon-192.png", data: { taskId } }
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined
  if (reg) return reg.showNotification(`Rove — ${title}`, options)
  const notice = new Notification(`Rove — ${title}`, options)
  notice.onclick = () => {
    window.focus()
    openTask?.(taskId)
    notice.close()
  }
}

let openTask: ((taskId: string) => void) | null = null

export function followTaskLinks(model: AppModel): () => void {
  openTask = (taskId) => model.selectWhenListed(taskId)
  const params = new URLSearchParams(window.location.search)
  const fromUrl = params.get("task")
  if (fromUrl) {
    params.delete("task")
    const rest = params.toString()
    history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`)
    model.selectWhenListed(fromUrl)
  }
  const forget = () => {
    openTask = null
  }
  if (!("serviceWorker" in navigator)) return forget
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; taskId?: unknown } | null
    if (data?.type === "rove.openTask" && typeof data.taskId === "string" && data.taskId) {
      model.selectWhenListed(data.taskId)
    }
  }
  navigator.serviceWorker.addEventListener("message", onMessage)
  return () => {
    forget()
    navigator.serviceWorker.removeEventListener("message", onMessage)
  }
}

function fromB64url(text: string): Uint8Array {
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function keyOf(key: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(key)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}
