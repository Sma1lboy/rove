import { execFileSync, spawnSync } from "node:child_process"
import { mkdir, readFile } from "node:fs/promises"
import { chromium, type Browser, type CDPSession, type Page } from "../../../rove-harness/node_modules/@playwright/test/index.mjs"

const pause = (ms: number) => Bun.sleep(ms)

export interface ElectronStartOptions {
  appPath: string
  appctl: string
  url: string
  userData: string
  home: string
  size: { width: number; height: number }
  log: string
  preload: string
}

export class ElectronApp {
  private readonly cdp: CDPSession

  private constructor(
    private readonly pidValue: number,
    private readonly browser: Browser,
    readonly page: Page,
    cdp: CDPSession,
  ) {
    this.cdp = cdp
  }

  get pid(): number {
    return this.pidValue
  }

  static async start(opts: ElectronStartOptions): Promise<ElectronApp> {
    await mkdir(opts.userData, { recursive: true })
    await mkdir(opts.home, { recursive: true })
    const port = 20000 + Math.floor(Math.random() * 20000)
    const env = {
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      HOME: opts.home,
      TMPDIR: process.env.TMPDIR ?? "/tmp",
      USER: process.env.USER ?? "",
      SHELL: "/bin/sh",
      LANG: "en_US.UTF-8",
      ROVE_DESKTOP_URL: opts.url,
      ROVE_DESKTOP_BIN: "/usr/bin/true",
      ROVE_DESKTOP_USER_DATA: opts.userData,
      ELECTRON_ENABLE_LOGGING: "1",
    }
    const launched = spawnSync(
      opts.appctl,
      [
        "launch",
        opts.appPath,
        ...Object.entries(env).flatMap(([k, v]) => ["--env", `${k}=${v}`]),
        "--args",
        "-r",
        "--args",
        opts.preload,
        "--args",
        `--remote-debugging-port=${port}`,
        "--args",
        `--user-data-dir=${opts.userData}`,
      ],
      { encoding: "utf8", timeout: 40_000 },
    )
    if (launched.status !== 0) throw new Error(`electron launch failed: ${launched.stderr || launched.stdout}`)
    const pid = Number(launched.stdout.trim())
    if (!Number.isFinite(pid) || pid <= 0) throw new Error(`electron launch gave bad pid: ${launched.stdout}`)
    let browser: Browser | undefined
    const deadline = performance.now() + 30_000
    while (performance.now() < deadline && !browser) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`)
        if (res.ok) browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
      } catch {
        await pause(150)
      }
    }
    if (!browser) {
      killTree(pid)
      throw new Error(`electron CDP never opened on ${port}; see ${opts.log}`)
    }
    let page: Page | undefined
    const pageDeadline = performance.now() + 30_000
    while (performance.now() < pageDeadline && !page) {
      page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith("devtools"))
      if (!page) await pause(100)
    }
    if (!page) {
      await browser.close().catch(() => {})
      killTree(pid)
      throw new Error("electron opened no page")
    }
    const cdp = await page.context().newCDPSession(page)
    return new ElectronApp(pid, browser, page, cdp)
  }

  async waitShell(timeoutMs = 20_000): Promise<void> {
    await this.page.waitForFunction(() => {
      const rail = document.querySelector("[data-rail-body]")
      return !!rail && rail.querySelectorAll("[data-row]").length > 0
    }, undefined, { timeout: timeoutMs })
  }

  async waitTypable(timeoutMs = 20_000): Promise<void> {
    await this.page.waitForFunction(
      () => {
        const candidates = [...document.querySelectorAll<HTMLElement>("form[data-composer] textarea, [data-composer] textarea, textarea, [contenteditable='true']")]
        return candidates.some((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden"
        })
      },
      undefined,
      { timeout: timeoutMs },
    )
  }

  async innerSize(): Promise<{ width: number; height: number }> {
    return this.page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  }

  private async clickAt(x: number, y: number): Promise<void> {
    await this.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
    await this.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 })
    await this.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 })
  }

  async clickSelector(selector: string, timeoutMs = 10_000): Promise<void> {
    const deadline = performance.now() + timeoutMs
    while (performance.now() < deadline) {
      const point = await this.page.evaluate((sel) => {
        const el = document.querySelector<HTMLElement>(sel)
        if (!el) return null
        el.scrollIntoView({ block: "nearest" })
        const r = el.getBoundingClientRect()
        if (r.width < 1 || r.height < 1) return null
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      }, selector)
      if (point) {
        await this.clickAt(point.x, point.y)
        return
      }
      await pause(50)
    }
    throw new Error(`electron: no clickable ${selector}`)
  }

  async clickSession(id: string): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const present = await this.page.evaluate(
        (rowId) => document.querySelector<HTMLElement>(`[data-rail-body] [data-row="${rowId}"]`) !== null,
        id,
      )
      if (present) break
      await this.page.evaluate(() => {
        const body = document.querySelector<HTMLElement>("[data-rail-body]")
        if (body) body.scrollTop = 0
      })
      await Bun.sleep(50)
    }
    await this.clickSelector(`[data-rail-body] [data-row="${id}"]`)
  }

  async chatToggleState(): Promise<"on" | "off" | "none"> {
    return this.page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('button[aria-label="Chat"]')
      if (!btn) return "none"
      return btn.getAttribute("aria-pressed") === "true" ? "on" : "off"
    })
  }

  async clickChatToggle(): Promise<boolean> {
    const point = await this.page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('button[aria-label="Chat"]')
      if (!btn) return null as { x: number; y: number } | null
      const r = btn.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return null
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    if (!point) return false
    await this.clickAt(point.x, point.y)
    return true
  }

  async hasText(text: string): Promise<boolean> {
    return this.page.evaluate((needle) => document.body.innerText.includes(needle), text)
  }

  async waitText(text: string, timeoutMs = 20_000): Promise<number> {
    const start = performance.now()
    await this.page.waitForFunction((needle) => document.body.innerText.includes(needle), text, { timeout: timeoutMs })
    return performance.now() - start
  }

  async clickPanel(labels: string | string[]): Promise<void> {
    const list = Array.isArray(labels) ? labels : [labels]
    for (const label of list) {
      const clickable = await this.page.evaluate((name) => {
        const btn = document.querySelector<HTMLElement>(`button[aria-label="${name}"]`)
        if (!btn) return false
        const r = btn.getBoundingClientRect()
        return r.width > 1 && r.height > 1
      }, label)
      if (clickable) {
        await this.clickSelector(`button[aria-label="${label}"]`)
        return
      }
    }
    throw new Error(`electron: no panel button for ${list.join(" / ")}`)
  }

  async focusComposer(): Promise<void> {
    await this.clickSelector("form[data-composer] textarea, [data-composer] textarea, form[data-composer] [contenteditable='true']")
  }

  async composerValue(): Promise<string> {
    return this.page.evaluate(() => {
      const el = document.querySelector<HTMLTextAreaElement>("form[data-composer] textarea, [data-composer] textarea")
      if (el) return el.value
      const ce = document.querySelector<HTMLElement>("form[data-composer] [contenteditable='true']")
      return ce?.innerText ?? ""
    })
  }

  async insertText(text: string): Promise<void> {
    await this.cdp.send("Input.insertText", { text })
  }

  async chatSignature(): Promise<string> {
    return this.page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-index]")]
      return rows
        .map((el) => {
          const r = el.getBoundingClientRect()
          if (r.bottom < -200 || r.top > innerHeight + 200) return ""
          return `${el.dataset.index}:${Math.round(r.top)}`
        })
        .filter(Boolean)
        .join("|")
    })
  }

  async railSignature(): Promise<string> {
    return this.page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-rail-body] > [data-row]")]
      return rows
        .map((el) => {
          const r = el.getBoundingClientRect()
          return `${el.dataset.row}:${Math.round(r.top)}:${Math.round(r.height)}`
        })
        .join("|")
    })
  }

  async diffSignature(): Promise<string> {
    return this.page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")].filter(
        (el) => el.closest("[data-rail-body]") === null && /^\d+$/.test(el.dataset.row ?? ""),
      )
      return rows
        .map((el) => {
          const r = el.getBoundingClientRect()
          if (r.bottom < 0 || r.top > innerHeight) return ""
          return `${el.dataset.row}:${Math.round(r.top)}`
        })
        .filter(Boolean)
        .slice(0, 400)
        .join("|")
    })
  }

  async sendWheel(x: number, y: number, dy: number, dx = 0): Promise<void> {
    await this.cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy })
  }

  async focusTerminal(): Promise<void> {
    await this.page.evaluate(() => {
      const input = document.querySelector<HTMLElement>("textarea.xterm-helper-textarea, textarea.gespenst__input, [data-native-ghostty] textarea")
      const host = document.querySelector<HTMLElement>(".xterm, .term-host, [data-terminal]")
      if (host) {
        const r = host.getBoundingClientRect()
        input?.focus()
        if (r.width > 0) (window as unknown as { __perfTermRect?: { x: number; y: number } }).__perfTermRect = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      }
    })
    const rect = await this.page.evaluate(() => (window as unknown as { __perfTermRect?: { x: number; y: number } }).__perfTermRect ?? null)
    if (rect) await this.clickAt(rect.x, rect.y)
  }

  async terminalText(): Promise<string> {
    return this.page.evaluate(() => {
      const rows = document.querySelector(".xterm-rows")
      if (rows) return rows.textContent ?? ""
      return document.querySelector(".xterm-screen")?.textContent ?? ""
    })
  }

  async terminalSignature(): Promise<string> {
    const text = await this.terminalText()
    return `${text.length}:${text.slice(-400)}`
  }

  async screenshot(): Promise<Buffer> {
    return this.page.screenshot({ type: "png" })
  }

  async stop(): Promise<void> {
    await this.browser.close().catch(() => {})
    killTree(this.pidValue)
  }
}

export function killTree(root: number): void {
  // Kill descendants first, then the root; only PIDs we launched.
  let rows: [number, number][] = []
  try {
    rows = execFileSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number) as [number, number])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]))
  } catch {
    return
  }
  const children = new Map<number, number[]>()
  for (const [pid, ppid] of rows) {
    const list = children.get(ppid)
    if (list) list.push(pid)
    else children.set(ppid, [pid])
  }
  const order: number[] = []
  const visit = (pid: number) => {
    for (const c of children.get(pid) ?? []) visit(c)
    order.push(pid)
  }
  visit(root)
  for (const pid of order) {
    try {
      process.kill(pid, "SIGTERM")
    } catch {}
  }
  Bun.sleepSync(400)
  for (const pid of order) {
    try {
      process.kill(pid, 0)
      process.kill(pid, "SIGKILL")
    } catch {}
  }
}

export async function readLog(path: string): Promise<string> {
  return readFile(path, "utf8").catch(() => "")
}

export function appctlCompile(source: string, out: string): void {
  execFileSync("swiftc", ["-O", "-o", out, source], { stdio: "inherit" })
}
