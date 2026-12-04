import { RelayTunnelClient, type TunnelDiagEvent } from "@hsinsekai-nanami/client"
import { normalizePairCode, pairRoom } from "rove-bridge/protocol"
import { type Computer, PAIR_HASH, isCurrent, openComputer, rememberComputer, savedComputers } from "./computers.ts"
import { t } from "./i18n/index.ts"
import { relayTransport } from "./relay-adapters.ts"
import { createRelayStatus } from "./relay-status.ts"
import type { RelayTransport } from "./relay-transport.ts"

const STORAGE_KEY = "rove.relay"
const LAST_OK_KEY = "rove.relay.lastOk"
const ASSET_URL = /url\(((?:\/relay-client)?\/assets\/[^)]+)\)/g
const PAPER_DARK = "#141413"
const PAPER_LIGHT = "#faf9f5"

interface Pairing {
  readonly server: string
  readonly code: string
}

function syncThemeColor(): () => void {
  if (typeof matchMedia !== "function") return () => {}
  const mq = matchMedia("(prefers-color-scheme: light)")
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement("meta")
    meta.name = "theme-color"
    document.head.append(meta)
  }
  const apply = () => {
    meta.content = mq.matches ? PAPER_LIGHT : PAPER_DARK
  }
  apply()
  mq.addEventListener("change", apply)
  return () => mq.removeEventListener("change", apply)
}

function loadingDots(): HTMLElement {
  const dots = document.createElement("span")
  dots.className = "dots"
  dots.setAttribute("aria-hidden", "true")
  dots.append(...[0, 1, 2].map(() => document.createElement("i")))
  return dots
}

function mountSplashStatus() {
  const statusEl = document.getElementById("relay-status")
  const retryEl = document.getElementById("relay-retry")
  retryEl?.addEventListener("click", () => location.reload())
  return createRelayStatus({
    show(text, tone, retryLabel) {
      if (statusEl) {
        statusEl.textContent = tone === "loading" ? text.replace(/…$/, "") : text
        if (tone === "loading") statusEl.append(loadingDots())
        statusEl.setAttribute("role", tone === "error" ? "alert" : "status")
        if (tone === "loading") statusEl.removeAttribute("data-tone")
        else statusEl.dataset.tone = tone
        statusEl.dataset.visible = ""
      }
      if (retryEl) {
        if (tone === "error" && retryLabel) {
          retryEl.textContent = retryLabel
          retryEl.hidden = false
        } else {
          retryEl.hidden = true
        }
      }
    },
  })
}

function iosShell(): { postMessage(body: string): void } | undefined {
  return Reflect.get(globalThis, "webkit")?.messageHandlers?.shell
}

function failureDetails(found: Pairing, err: unknown, diag: TunnelDiagEvent | null): string {
  const close = diag?.type === "disconnect" ? [diag.code, diag.reason].filter((v) => v !== null).join(" ") : ""
  const lines: [string, string][] = [
    [t("relay.detail.relay"), new URL(found.server).host],
    [t("relay.detail.code"), `${found.code.slice(0, 6)}…`],
    [t("relay.detail.error"), err instanceof Error ? err.message : String(err)],
    ...(close ? [[t("relay.detail.close"), close] as [string, string]] : []),
    ...(diag && diag.type !== "connect" && diag.type !== "ready"
      ? [[t("relay.detail.hint"), diag.hint] as [string, string]]
      : []),
    [t("relay.detail.at"), new Date().toISOString()],
    [t("relay.detail.lastOk"), localStorage.getItem(LAST_OK_KEY) ?? t("relay.detail.never")],
  ]
  return lines.map(([k, v]) => `${k}: ${v}`).join("\n")
}

function showFailureActions(details: string): void {
  const shell = iosShell()
  const switchEl = document.getElementById("relay-switch")
  if (switchEl && shell) {
    switchEl.textContent = t("relay.switchComputer")
    switchEl.hidden = false
    switchEl.addEventListener("click", () => shell.postMessage("computers"))
  }
  const detailsEl = document.getElementById("relay-details")
  const text = document.getElementById("relay-detail-text")
  const label = document.getElementById("relay-details-label")
  const copy = document.getElementById("relay-copy")
  if (!detailsEl || !text || !label || !copy) return
  label.textContent = t("relay.details")
  text.textContent = details
  copy.textContent = t("relay.copy")
  copy.addEventListener("click", () => {
    void navigator.clipboard?.writeText(details).then(() => {
      copy.textContent = t("relay.copied")
    })
  })
  detailsEl.addEventListener("toggle", () => {
    if ((detailsEl as HTMLDetailsElement).open) copy.scrollIntoView({ block: "end", behavior: "smooth" })
  })
  detailsEl.hidden = false
}

function pairing(): Pairing | null {
  const params = new URLSearchParams(location.hash.slice(1))
  const code = params.get("code")
  if (code) {
    const found = { server: params.get("relay") ?? location.origin, code }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found))
    const token = params.get("token")
    if (token) rememberComputer({ ...found, token })
    history.replaceState(null, "", location.pathname + location.search + (token ? `#token=${token}` : ""))
    return found
  }
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")
    if (saved && typeof saved === "object" && "server" in saved && "code" in saved) {
      if (typeof saved.server === "string" && typeof saved.code === "string") {
        return { server: saved.server, code: saved.code }
      }
    }
  } catch {}
  return null
}

const CLAIM_POLL_MS = 2000

type Claim =
  | { state: "pending"; verify: string; name: string }
  | { state: "approved"; server: string; code: string; token: string; name: string }
  | { state: "denied" }

async function claim(typed: string, say: (text: string, tone: "loading" | "error") => void): Promise<Computer | null> {
  const code = normalizePairCode(typed)
  if (!code) {
    say(t("pairing.codeInvalid"), "error")
    return null
  }
  say(t("pairing.codeFinding"), "loading")
  const tunnel = new RelayTunnelClient({ serverUrl: location.origin, code: pairRoom(code), quiet: true })
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
  try {
    await tunnel.connect()
    for (;;) {
      const res = await tunnel.fetch("/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, userAgent: navigator.userAgent }),
      })
      const reply = res.json() as Claim
      if (reply.state === "approved") {
        return { server: reply.server, code: reply.code, token: reply.token, name: reply.name }
      }
      if (reply.state !== "pending") {
        say(t("pairing.codeDenied"), "error")
        return null
      }
      showVerify(`${reply.verify.slice(0, 3)} ${reply.verify.slice(3)}`)
      say(t("pairing.codeWaiting", { computer: reply.name }), "loading")
      await new Promise((done) => setTimeout(done, CLAIM_POLL_MS))
    }
  } catch {
    say(t("pairing.codeNoAnswer"), "error")
    return null
  } finally {
    showVerify(null)
    tunnel.close()
  }
}

function showVerify(code: string | null): void {
  const el = document.getElementById("relay-verify")
  const form = document.getElementById("relay-pair")
  if (!el || !form) return
  el.textContent = code ?? ""
  el.hidden = code === null
  form.hidden = code !== null
}

function open(computer: Computer): void {
  rememberComputer(computer)
  openComputer(computer)
  history.replaceState(null, "", location.pathname + location.search)
  location.reload()
}

function sayOnSplash(text: string, tone: "info" | "loading" | "error"): void {
  const el = document.getElementById("relay-status")
  if (!el) return
  el.textContent = text
  if (tone === "loading") el.append(loadingDots())
  el.dataset.tone = tone === "error" ? "error" : "info"
  el.setAttribute("role", tone === "error" ? "alert" : "status")
  el.dataset.visible = ""
}

function showPairForm(say: (text: string, tone: "info" | "loading" | "error") => void): void {
  const form = document.getElementById("relay-pair") as HTMLFormElement | null
  const input = document.getElementById("relay-code") as HTMLInputElement | null
  const go = document.getElementById("relay-pair-go") as HTMLButtonElement | null
  const list = document.getElementById("relay-computers")
  if (!form || !input || !go || !list) {
    say(t("relay.unpaired"), "info")
    return
  }
  document.getElementById("relay-logo")?.setAttribute("data-still", "")
  say(t("pairing.codeHint"), "info")
  input.setAttribute("aria-label", t("pairing.codeLabel"))
  input.placeholder = "XXXX-XXXX"
  go.textContent = t("pairing.codeSubmit")
  form.hidden = false
  input.focus()
  form.addEventListener("submit", (e) => {
    e.preventDefault()
    go.disabled = true
    void claim(input.value, say).then((computer) => {
      if (computer) open(computer)
      else go.disabled = false
    })
  })
  for (const computer of savedComputers()) {
    const back = document.createElement("button")
    back.type = "button"
    back.className = "ghost"
    back.textContent = isCurrent(computer)
      ? t("pairing.codeBack", { computer: computer.name ?? new URL(computer.server).host })
      : (computer.name ?? new URL(computer.server).host)
    back.addEventListener("click", () => open(computer))
    list.append(back)
  }
  list.hidden = list.childElementCount === 0
}

function failure(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (/\b(4404|1011)\b|timed out|auth/i.test(message)) return t("relay.offline")
  return t("relay.failed", { error: message })
}

const GLIDE_MS = 450
const EASE = "cubic-bezier(0.2, 0, 0, 1)"
const WORDMARK_WAIT_MS = 3000

function shownWordmark(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>("[data-wordmark]")
  const box = el?.getBoundingClientRect()
  return el && box && box.width > 0 && box.height > 0 ? el : null
}

function handOff(): void {
  const logo = document.getElementById("relay-logo")
  if (!logo) return
  logo.dataset.still = ""
  const from = logo.getBoundingClientRect()
  const overlay = document.createElement("div")
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none"
  const ground = document.createElement("div")
  ground.style.cssText = "position:absolute;inset:0;background:var(--rs-paper)"
  logo.style.cssText = `position:fixed;margin:0;left:${from.left}px;top:${from.top}px;transform-origin:0 0`
  overlay.append(ground, logo)
  document.body.append(overlay)
  const started = performance.now()
  const settle = () => {
    const target = document.fonts.status === "loaded" ? shownWordmark() : null
    if (!target && performance.now() - started < WORDMARK_WAIT_MS) {
      requestAnimationFrame(settle)
      return
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    const timing = { duration: GLIDE_MS, easing: EASE, fill: "forwards" as const }
    if (target && !still) {
      const to = target.getBoundingClientRect()
      const scale = to.width / from.width
      const dx = to.left + to.width / 2 - from.left - (from.width * scale) / 2
      const dy = to.top + to.height / 2 - from.top - (from.height * scale) / 2
      target.style.visibility = "hidden"
      logo.animate({ transform: ["none", `translate(${dx}px, ${dy}px) scale(${scale})`] }, timing)
      ground.animate({ opacity: [1, 0] }, timing).finished.then(() => {
        target.style.visibility = ""
        overlay.remove()
      })
    } else {
      overlay.animate({ opacity: [1, 0] }, { ...timing, duration: 300 }).finished.then(() => overlay.remove())
    }
  }
  requestAnimationFrame(settle)
}

async function blobUrl(transport: RelayTransport, path: string, type: string): Promise<string> {
  const res = await transport.fetch(path)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }))
}

async function loadClient(transport: RelayTransport): Promise<void> {
  const shell = await transport.fetch("/relay-client/index.html")
  const doc = new DOMParser().parseFromString(await shell.text(), "text/html")
  const script = doc.querySelector('script[type="module"][src]')?.getAttribute("src")
  if (!script) throw new Error(`no client script in the bridge's page (HTTP ${shell.status})`)
  for (const link of doc.querySelectorAll('link[rel="stylesheet"][href]')) {
    const res = await transport.fetch(link.getAttribute("href") ?? "")
    let css = await res.text()
    const assets = [...new Set([...css.matchAll(ASSET_URL)].map((m) => m[1] ?? ""))]
    const blobs = await Promise.all(assets.map(async (path) => [path, await blobUrl(transport, path, "")] as const))
    for (const [path, blob] of blobs) css = css.replaceAll(`url(${path})`, `url(${blob})`)
    const style = document.createElement("style")
    style.textContent = css
    document.head.append(style)
  }
  Reflect.set(globalThis, "__roveRelay", transport)
  const el = document.createElement("script")
  el.type = "module"
  el.src = await blobUrl(transport, script, "text/javascript")
  handOff()
  document.head.append(el)
}

async function boot(): Promise<void> {
  const stopThemeColor = syncThemeColor()
  const splash = mountSplashStatus()
  const found = pairing()
  if (!found || (location.hash === PAIR_HASH && !iosShell())) {
    if (iosShell()) splash.info(t("relay.unpaired"))
    else showPairForm(sayOnSplash)
    return
  }
  splash.loading(t("relay.connecting"))
  let diag: TunnelDiagEvent | null = null
  const tunnel = new RelayTunnelClient({
    serverUrl: found.server,
    code: found.code,
    quiet: true,
    onDiag: (e) => {
      if (e.type === "disconnect" || e.type === "failed") diag = e
    },
  })
  try {
    await tunnel.connect()
    splash.loading(t("relay.loading"))
    await loadClient(relayTransport(tunnel))
    localStorage.setItem(LAST_OK_KEY, new Date().toISOString())
    stopThemeColor()
    splash.done()
  } catch (err) {
    splash.error(failure(err), t("workspace.retry"))
    showFailureActions(failureDetails(found, err, diag))
  }
}

void boot()
