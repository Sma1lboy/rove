import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { cp, mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { ElectronApp } from "./electron.ts"
import { NativeApp, type TreeNode } from "./native.ts"

export type SideName = "native" | "electron"

export interface SessionOptions {
  side: SideName
  root: string
  url: string
  appPath: string
  appctl: string
  preload: string
  logDir: string
  tag: string
  size: { width: number; height: number }
  frameStats?: boolean
}

export interface VisibleSample {
  key: string
  x: number
  y: number
  width: number
  height: number
  text: string
}

export interface SideSession {
  readonly side: SideName
  readonly pid: number
  readonly launchMs: number
  readonly typableMs: number
  readonly firstFrameMs: number
  openChat(id: string, marker: string): Promise<number>
  openLong(): Promise<void>
  openTerminal(): Promise<void>
  openDiffChanges(): Promise<number>
  focusComposer(): Promise<void>
  composerValue(): Promise<string>
  insertText(text: string): Promise<void>
  focusTerminal(): Promise<void>
  terminalText(): Promise<string>
  termSignature(): Promise<string>
  chatSignature(): Promise<string>
  streamSignature(): Promise<string>
  railSignature(): Promise<string>
  diffSignature(): Promise<string>
  wheel(x: number, y: number, dy: number): Promise<void>
  captureHash(): Promise<string>
  screenshot(path: string): Promise<void>
  hide(): Promise<void>
  show(): Promise<void>
  stop(): Promise<void>
}

function nodeText(n: TreeNode): string {
  return [n.label, n.value, n.description].filter((x): x is string => typeof x === "string").join(" ")
}

function nodePoint(n: TreeNode): { x: number; y: number } | null {
  if (!n.bounds || n.bounds.width < 1 || n.bounds.height < 1) return null
  return { x: n.bounds.x + n.bounds.width / 2, y: n.bounds.y + n.bounds.height / 2 }
}

class NativeSession implements SideSession {
  readonly side = "native" as const

  private constructor(
    private readonly app: NativeApp,
    private readonly appctl: string,
    readonly launchMs: number,
    readonly typableMs: number,
    readonly firstFrameMs: number,
    private readonly logPath: string,
  ) {}

  get pid(): number {
    return this.app.pid
  }

  static async start(opts: SessionOptions): Promise<NativeSession> {
    const home = join(opts.root, "home")
    const socket = join(opts.root, "native.sock")
    const logPath = join(opts.logDir, `${opts.tag}-native.log`)
    await mkdir(home, { recursive: true })
    await rm(socket, { force: true })
    const cacheSrc = join(process.env.HOME ?? "", "Library/Caches/mygo/natives")
    const cacheDst = join(home, "Library/Caches/mygo/natives")
    if (existsSync(cacheSrc) && !existsSync(cacheDst)) {
      await mkdir(join(home, "Library/Caches/mygo"), { recursive: true })
      await cp(cacheSrc, cacheDst, { recursive: true }).catch(() => {})
    }
    const t0 = performance.now()
    const app = await NativeApp.start({
      bin: opts.appPath,
      url: opts.url,
      locale: "en",
      home,
      socket,
      size: opts.size,
      log: logPath,
      frameStats: opts.frameStats,
    })
    const launchMs = performance.now() - t0
    const deadline = performance.now() + 20_000
    let typable = false
    while (performance.now() < deadline) {
      const nodes = await app.tree()
      const hit = nodes.find((n) => n.key === "newsession-prompt" || n.key === "composer-input")
      if (hit) {
        typable = true
        break
      }
      await Bun.sleep(20)
    }
    const typableMs = performance.now() - t0
    if (!typable) {
      await app.stop()
      throw new Error("native never showed a typable prompt")
    }
    return new NativeSession(app, opts.appctl, launchMs, typableMs, launchMs, logPath)
  }

  private async waitVisible(marker: string, timeoutMs = 30_000): Promise<number> {
    const t0 = performance.now()
    const deadline = t0 + timeoutMs
    while (performance.now() < deadline) {
      const nodes = await this.app.tree()
      if (nodes.some((n) => nodeText(n).includes(marker))) return performance.now() - t0
      await Bun.sleep(10)
    }
    throw new Error(`native: text never appeared: ${marker}`)
  }

  async openChat(id: string, marker: string): Promise<number> {
    const t0 = performance.now()
    for (let attempt = 0; attempt < 30; attempt++) {
      const nodes = await this.app.tree()
      if (nodes.some((n) => n.key === `session:${id}`)) break
      await this.app.call("input", { events: [{ type: "wheel", x: 140, y: 450, dx: 0, dy: -2400, precise: true }] })
      await Bun.sleep(30)
    }
    await this.app.find((n) => n.key === `session:${id}`, `session:${id}`)
    await this.app.pressKeyNoSettle(`session:${id}`)
    let toggled = false
    let chatOn = false
    let lastWheel = 0
    const deadline = t0 + 30_000
    let last: TreeNode[] = []
    while (performance.now() < deadline) {
      last = await this.app.tree()
      if (last.some((n) => nodeText(n).includes(marker))) return performance.now() - t0
      const toggle = last.find((n) => n.key === "workspace-chat-toggle")
      const hasTerminal = last.some((n) => {
        const key = String(n.key ?? "")
        return key.startsWith("terminal-view") || key.startsWith("terminal-tail") || key.startsWith("terminal-tab")
      })
      const hasChat = last.some((n) => {
        const key = String(n.key ?? "")
        return key.startsWith("chat-action-") || /\[M[-A-Z0-9]+\]/.test(nodeText(n))
      })
      if (hasChat) chatOn = true
      if (!toggled && toggle && (hasTerminal || (!hasChat && !chatOn && performance.now() - t0 > 500))) {
        await this.app.pressKeyNoSettle("workspace-chat-toggle")
        toggled = true
        chatOn = true
      }
      if (chatOn && performance.now() - lastWheel > 150) {
        lastWheel = performance.now()
        await this.app.call("input", { events: [{ type: "wheel", x: 900, y: 450, dx: 0, dy: 2000, precise: true }] })
      }
      await Bun.sleep(10)
    }
    throw new Error(`native: text never appeared: ${marker} (${last.length} nodes)`)
  }

  async openLong(): Promise<void> {
    await this.openChat("long", "[M1499]")
  }

  async openTerminal(): Promise<void> {
    await this.app.find((n) => n.key === "session:terminal", "session:terminal")
    await this.app.pressKeyNoSettle("session:terminal")
    const deadline = performance.now() + 20_000
    let toggled = false
    while (performance.now() < deadline) {
      const nodes = await this.app.tree()
      if (nodes.some((n) => String(n.key ?? "").startsWith("terminal-view") || String(n.key ?? "").startsWith("terminal-tail"))) {
        await Bun.sleep(120)
        return
      }
      if (!toggled) {
        const toggle = nodes.find((n) => n.key === "workspace-chat-toggle")
        const hasComposer = nodes.some((n) => n.key === "composer-input")
        if (toggle && hasComposer) {
          await this.app.pressKeyNoSettle("workspace-chat-toggle")
          toggled = true
        }
      }
      await Bun.sleep(30)
    }
    throw new Error("native: terminal view never appeared")
  }

  async openDiffChanges(): Promise<number> {
    await this.openChat("diff", "[M-DIFF-A]")
    const t0 = performance.now()
    await this.app.find((n) => n.key === "panel:changes", "panel:changes")
    await this.app.pressKeyNoSettle("panel:changes")
    await this.waitVisible("diffLine", 30_000)
    return performance.now() - t0
  }

  async focusComposer(): Promise<void> {
    const node = await this.app.find((n) => n.key === "composer-input", "composer-input")
    await this.app.call("act", { key: node.key, action: "focus" })
  }

  async composerValue(): Promise<string> {
    const nodes = await this.app.tree()
    const node = nodes.find((n) => n.key === "composer-input")
    if (!node) return ""
    return node.value ?? node.label ?? ""
  }

  async insertText(text: string): Promise<void> {
    await this.app.call("input", { events: [{ type: "text", text }] })
  }

  async focusTerminal(): Promise<void> {
    const nodes = await this.app.tree()
    const node = nodes.find((n) => String(n.key ?? "").startsWith("terminal-view"))
    if (!node) throw new Error("native: no terminal view to focus")
    try {
      await this.app.call("act", { key: node.key, action: "focus" })
    } catch {
      const p = nodePoint(node)
      if (!p) throw new Error("native: terminal has no bounds")
      await this.app.call("input", { events: [{ type: "click", x: p.x, y: p.y }] })
    }
  }

  async terminalText(): Promise<string> {
    return ""
  }

  async termSignature(): Promise<string> {
    const nodes = await this.app.tree()
    const term = nodes.find((n) => String(n.key ?? "").startsWith("terminal-view"))
    if (!term?.bounds) return ""
    const { x, y, width, height } = term.bounds
    const inside = nodes.filter((n) => {
      if (!n.bounds || n === term) return false
      const cx = n.bounds.x + n.bounds.width / 2
      const cy = n.bounds.y + n.bounds.height / 2
      return cx >= x && cx <= x + width && cy >= y && cy <= y + height
    })
    return inside.map((n) => `${nodeText(n).slice(0, 60)}@${Math.round(n.bounds?.y ?? 0)}`).join("|")
  }

  async chatSignature(): Promise<string> {
    const nodes = await this.app.tree()
    const hits: string[] = []
    for (const n of nodes) {
      if (!n.bounds) continue
      const text = nodeText(n)
      if (!/\[M[-A-Z0-9]+\]/.test(text)) continue
      hits.push(`${text.slice(0, 32)}@${Math.round(n.bounds.y)}`)
    }
    return hits.join("|")
  }

  async streamSignature(): Promise<string> {
    const nodes = await this.app.tree()
    let total = 0
    let count = 0
    for (const n of nodes) {
      const text = nodeText(n)
      if (text.includes("Streaming paragraph")) {
        total += text.length
        count++
      }
    }
    return `${count}:${total}`
  }

  async railSignature(): Promise<string> {
    const nodes = await this.app.tree()
    return nodes
      .filter((n) => typeof n.key === "string" && n.key.startsWith("session:") && n.bounds)
      .map((n) => `${n.key}@${Math.round(n.bounds?.y ?? 0)}:${Math.round(n.bounds?.height ?? 0)}`)
      .join("|")
  }

  async diffSignature(): Promise<string> {
    const nodes = await this.app.tree()
    const hits: string[] = []
    for (const n of nodes) {
      if (!n.bounds) continue
      const text = nodeText(n)
      if (text.includes("diffLine") || text.includes("diffLineOld") || text === "src/app/big.ts") {
        hits.push(`${text.slice(0, 24)}@${Math.round(n.bounds.y)}`)
      }
    }
    if (hits.length > 0) return hits.join("|")
    return nodes
      .filter((n) => n.bounds && nodeText(n).length > 0)
      .slice(0, 200)
      .map((n) => `${nodeText(n).slice(0, 24)}@${Math.round(n.bounds?.y ?? 0)}`)
      .join("|")
  }

  async wheel(x: number, y: number, dy: number): Promise<void> {
    await this.app.call("input", { events: [{ type: "wheel", x, y, dx: 0, dy, precise: true }] })
  }

  async captureHash(): Promise<string> {
    return Bun.hash(await this.app.capture()).toString(36)
  }

  async screenshot(path: string): Promise<void> {
    await writeFile(path, await this.app.capture())
  }

  async hide(): Promise<void> {
    spawnSync(this.appctl, ["hide", String(this.pid)], { timeout: 5000 })
    await Bun.sleep(250)
  }

  async show(): Promise<void> {
    spawnSync(this.appctl, ["unhide", String(this.pid)], { timeout: 5000 })
    await Bun.sleep(500)
  }

  async stop(): Promise<void> {
    await this.app.stop()
  }
}

class ElectronSession implements SideSession {
  readonly side = "electron" as const

  private constructor(
    private readonly app: ElectronApp,
    private readonly appctl: string,
    readonly launchMs: number,
    readonly typableMs: number,
    readonly firstFrameMs: number,
  ) {}

  get pid(): number {
    return this.app.pid
  }

  static async start(opts: SessionOptions): Promise<ElectronSession> {
    const userData = join(opts.root, "user-data")
    const home = join(opts.root, "home")
    const logPath = join(opts.logDir, `${opts.tag}-electron.log`)
    await mkdir(userData, { recursive: true })
    await mkdir(home, { recursive: true })
    const t0 = performance.now()
    const app = await ElectronApp.start({
      appPath: opts.appPath,
      appctl: opts.appctl,
      url: opts.url,
      userData,
      home,
      size: opts.size,
      log: logPath,
      preload: opts.preload,
    })
    const launchMs = performance.now() - t0
    try {
      await app.waitShell(30_000)
      await app.waitTypable(30_000)
    } catch (err) {
      await app.stop()
      throw err
    }
    const typableMs = performance.now() - t0
    const inner = await app.innerSize()
    await writeFile(
      join(opts.logDir, `${opts.tag}-electron-size.txt`),
      JSON.stringify({ inner, requested: opts.size }) + "\n",
    )
    return new ElectronSession(app, opts.appctl, launchMs, typableMs, launchMs)
  }

  async openChat(id: string, marker: string): Promise<number> {
    const t0 = performance.now()
    await this.app.clickSession(id)
    let toggled = false
    let lastWheel = 0
    const deadline = t0 + 30_000
    while (performance.now() < deadline) {
      if (await this.app.hasText(marker)) return performance.now() - t0
      if (!toggled) {
        const state = await this.app.chatToggleState()
        if (state === "on") toggled = true
        else if (state === "off") {
          await Bun.sleep(120)
          if (!(await this.app.hasText(marker)) && (await this.app.chatToggleState()) === "off") {
            if (await this.app.clickChatToggle()) toggled = true
          }
        }
      } else if (performance.now() - lastWheel > 150) {
        lastWheel = performance.now()
        await this.app.sendWheel(900, 450, 2000).catch(() => {})
      }
      await Bun.sleep(25)
    }
    throw new Error(`electron: text never appeared: ${marker}`)
  }

  async openLong(): Promise<void> {
    await this.openChat("long", "[M1499]")
  }

  async openTerminal(): Promise<void> {
    await this.app.clickSession("terminal")
    await this.app.page.waitForFunction(
      () => !!document.querySelector(".xterm-helper-textarea, .term-host, [data-terminal], .xterm"),
      undefined,
      { timeout: 20_000 },
    )
  }

  async openDiffChanges(): Promise<number> {
    await this.openChat("diff", "[M-DIFF-A]")
    const t0 = performance.now()
    await this.app.clickPanel(["Changes", "Diff"])
    await this.app.page.waitForFunction(() => document.body.innerText.includes("diffLine"), undefined, { timeout: 30_000 })
    return performance.now() - t0
  }

  async focusComposer(): Promise<void> {
    await this.app.focusComposer()
  }

  async composerValue(): Promise<string> {
    return this.app.composerValue()
  }

  async insertText(text: string): Promise<void> {
    await this.app.insertText(text)
  }

  async focusTerminal(): Promise<void> {
    await this.app.focusTerminal()
  }

  async terminalText(): Promise<string> {
    return this.app.terminalText()
  }

  async termSignature(): Promise<string> {
    return this.app.terminalSignature()
  }

  async chatSignature(): Promise<string> {
    return this.app.chatSignature()
  }

  async streamSignature(): Promise<string> {
    return this.app.page.evaluate(() => {
      const entries = [...document.querySelectorAll<HTMLElement>("[data-index]")]
      const total = entries.reduce((sum, el) => sum + (el.textContent?.length ?? 0), 0)
      return `${entries.length}:${total}`
    })
  }

  async railSignature(): Promise<string> {
    return this.app.railSignature()
  }

  async diffSignature(): Promise<string> {
    return this.app.diffSignature()
  }

  async wheel(x: number, y: number, dy: number): Promise<void> {
    await this.app.sendWheel(x, y, dy)
  }

  async captureHash(): Promise<string> {
    return Bun.hash(await this.app.screenshot()).toString(36)
  }

  async screenshot(path: string): Promise<void> {
    await writeFile(path, await this.app.screenshot())
  }

  async hide(): Promise<void> {
    spawnSync(this.appctl, ["hide", String(this.pid)], { timeout: 5000 })
    await Bun.sleep(250)
  }

  async show(): Promise<void> {
    spawnSync(this.appctl, ["unhide", String(this.pid)], { timeout: 5000 })
    await Bun.sleep(500)
  }

  async stop(): Promise<void> {
    await this.app.stop()
  }
}

export async function startSession(opts: SessionOptions): Promise<SideSession> {
  return opts.side === "native" ? NativeSession.start(opts) : ElectronSession.start(opts)
}
