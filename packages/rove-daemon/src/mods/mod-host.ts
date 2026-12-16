import { type ChildProcess, execFile, spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import {
  MOD_INPUT_MAX,
  MOD_PANE_ID_PATTERN,
  MOD_TITLE_MAX,
  type ModNode,
  type ModPaneView,
  validateModTree,
} from "@sma1lboy/rove-mod-sdk/contract"
import { detachOptions } from "../client/detached-spawn.ts"
import { OWNER_ONLY_DIR_MODE } from "../daemon/infra/owner-only.ts"
import { buildModEnv } from "./env.ts"
import { appendModLogRecord } from "./hook-run.ts"
import type { ModCommandSpec } from "./manifest.ts"
import { modConfigDir, modStateDir } from "./mod-paths.ts"

export const MOD_MAX_PANES = 8
const MAX_LINE_BYTES = 512 * 1024
const RESTART_MIN_MS = 1_000
const RESTART_MAX_MS = 30_000
const HEALTHY_RUN_MS = 60_000

export interface ModSpec {
  readonly modId: string
  readonly name?: string
  readonly root: string
  readonly process: ModCommandSpec
  readonly stamp?: string
}

export interface ModHostOptions {
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly publish: (panes: readonly ModPaneView[]) => void
  readonly log?: (line: string) => void
}

export type ModPressOutcome = "sent" | "no-mod" | "no-pane" | "no-key" | "too-long"

interface Running {
  readonly spec: ModSpec
  child: ChildProcess | null
  startedAt: number
  backoffMs: number
  restartTimer: ReturnType<typeof setTimeout> | undefined
  readonly panes: Map<string, ModPaneView>
  events: ReadonlySet<string>
}

function treeHasControl(node: ModNode, type: "button" | "input", key: string): boolean {
  if (node.type === "menu")
    return type === "input" ? node.other?.key === key : node.items.some((item) => item.key === key && !item.disabled)
  if (node.type === type) return node.key === key
  if (node.type === "box") return node.children.some((child) => treeHasControl(child, type, key))
  return false
}

export class ModHost {
  private readonly opts: ModHostOptions
  private readonly mods = new Map<string, Running>()
  private stopped = false

  constructor(opts: ModHostOptions) {
    this.opts = opts
  }

  sync(specs: readonly ModSpec[]): void {
    if (this.stopped) return
    const next = new Map(specs.map((s) => [s.modId, s]))
    for (const [id, running] of this.mods) {
      const spec = next.get(id)
      if (
        !spec ||
        spec.root !== running.spec.root ||
        spec.stamp !== running.spec.stamp ||
        spec.name !== running.spec.name ||
        !sameCommand(spec.process, running.spec.process)
      ) {
        this.retire(id)
      }
    }
    for (const spec of specs) if (!this.mods.has(spec.modId)) this.launch(spec)
    this.publish()
  }

  press(modId: string, paneId: string, key: string): ModPressOutcome {
    return this.forward(modId, paneId, "button", key, { type: "press", pane: paneId, key })
  }

  submit(modId: string, paneId: string, key: string, value: string): ModPressOutcome {
    if (value.length > MOD_INPUT_MAX) return "too-long"
    return this.forward(modId, paneId, "input", key, { type: "submit", pane: paneId, key, value })
  }

  deliver(modIds: ReadonlySet<string>, event: { readonly event: string }): void {
    for (const running of this.mods.values()) {
      if (!modIds.has(running.spec.modId) || !running.events.has(event.event)) continue
      if (running.child?.stdin?.writable) running.child.stdin.write(`${JSON.stringify({ type: "event", event })}\n`)
    }
  }

  private forward(
    modId: string,
    paneId: string,
    type: "button" | "input",
    key: string,
    msg: Record<string, unknown>,
  ): ModPressOutcome {
    const running = this.mods.get(modId)
    if (!running?.child?.stdin?.writable) return "no-mod"
    const pane = running.panes.get(paneId)
    if (!pane) return "no-pane"
    if (!treeHasControl(pane.tree, type, key)) return "no-key"
    running.child.stdin.write(`${JSON.stringify(msg)}\n`)
    return "sent"
  }

  panes(): ModPaneView[] {
    return [...this.mods.values()].flatMap((m) => [...m.panes.values()])
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    for (const id of [...this.mods.keys()]) this.retire(id)
  }

  private publish(): void {
    this.opts.publish(this.panes())
  }

  private retire(modId: string): void {
    const running = this.mods.get(modId)
    if (!running) return
    this.mods.delete(modId)
    if (running.restartTimer) clearTimeout(running.restartTimer)
    if (running.child) killGroup(running.child, this.opts.platform)
    running.child = null
  }

  private launch(spec: ModSpec): void {
    const running: Running = {
      spec,
      child: null,
      startedAt: 0,
      backoffMs: RESTART_MIN_MS,
      restartTimer: undefined,
      panes: new Map(),
      events: new Set(),
    }
    this.mods.set(spec.modId, running)
    this.spawnChild(running)
  }

  private record(running: Running, record: Record<string, unknown>): void {
    appendModLogRecord(running.spec.modId, this.opts.homeDir, { at: Date.now(), kind: "process", ...record })
  }

  private spawnChild(running: Running): void {
    const { modId, root, process: proc } = running.spec
    const [cmd, ...args] = proc.command
    let child: ChildProcess
    try {
      mkdirSync(modConfigDir(modId, this.opts.homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
      mkdirSync(modStateDir(modId, this.opts.homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
      child = spawn(cmd as string, args, {
        cwd: root,
        env: buildModEnv({
          homeDir: this.opts.homeDir,
          socketPath: this.opts.socketPath,
          binPath: this.opts.binPath,
          modId,
          modRoot: root,
          extra: { ROVE_MOD_EVENT: "process" },
        }),
        stdio: ["pipe", "pipe", "pipe"],
        ...detachOptions(this.opts.platform),
      })
    } catch (err) {
      this.record(running, { spawnError: String(err) })
      this.scheduleRestart(running)
      return
    }
    running.child = child
    running.events = new Set()
    running.startedAt = Date.now()
    this.record(running, { phase: "started", command: proc.command })
    child.stdin?.on("error", () => {})
    readLines(child, "stdout", (line) => this.onLine(running, child, line))
    readLines(child, "stderr", (line) => this.record(running, { stderr: line.slice(0, 2048) }))
    child.on("error", (err) => this.record(running, { spawnError: String(err) }))
    child.on("close", (code, signal) => {
      if (running.child !== child) return
      running.child = null
      this.record(running, { phase: "exited", exitCode: code, ...(signal ? { signal } : {}) })
      this.opts.log?.(`mod ${modId} exited (${signal ?? `exit ${code}`})`)
      if (running.panes.size > 0) {
        running.panes.clear()
        this.publish()
      }
      if (Date.now() - running.startedAt >= HEALTHY_RUN_MS) running.backoffMs = RESTART_MIN_MS
      this.scheduleRestart(running)
    })
  }

  private scheduleRestart(running: Running): void {
    if (this.stopped || this.mods.get(running.spec.modId) !== running) return
    const delay = running.backoffMs
    running.backoffMs = Math.min(running.backoffMs * 2, RESTART_MAX_MS)
    running.restartTimer = setTimeout(() => {
      running.restartTimer = undefined
      if (this.stopped || this.mods.get(running.spec.modId) !== running) return
      this.spawnChild(running)
    }, delay)
    running.restartTimer.unref?.()
  }

  private onLine(running: Running, child: ChildProcess, line: string): void {
    if (running.child !== child || line.trim() === "") return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(line)
    } catch {
      this.record(running, { refused: "stdout line is not JSON", line: line.slice(0, 200) })
      return
    }
    const refused = this.apply(running, msg)
    if (refused) this.record(running, { refused })
  }

  private apply(running: Running, msg: Record<string, unknown>): string | null {
    if (msg.type === "subscribe") {
      if (!Array.isArray(msg.events) || !msg.events.every((e) => typeof e === "string")) {
        return "subscribe needs events: string[]"
      }
      running.events = new Set(msg.events as string[])
      return null
    }
    if (typeof msg.id !== "string" || !MOD_PANE_ID_PATTERN.test(msg.id)) return "bad pane id"
    if (msg.type === "close") {
      if (running.panes.delete(msg.id)) this.publish()
      return null
    }
    if (msg.type !== "pane") return `unknown message type ${JSON.stringify(msg.type)}`
    if (typeof msg.title !== "string" || msg.title.length === 0 || msg.title.length > MOD_TITLE_MAX) {
      return `pane ${msg.id}: title must be 1-${MOD_TITLE_MAX} chars`
    }
    if (!running.panes.has(msg.id) && running.panes.size >= MOD_MAX_PANES) {
      return `pane ${msg.id}: more than ${MOD_MAX_PANES} panes`
    }
    const tree = validateModTree(msg.tree)
    if (!tree.ok) return `pane ${msg.id}: ${tree.error}`
    running.panes.set(msg.id, {
      plugin: running.spec.modId,
      ...(running.spec.name ? { name: running.spec.name } : {}),
      id: msg.id,
      title: msg.title,
      tree: tree.tree,
    })
    this.publish()
    return null
  }
}

function sameCommand(a: ModCommandSpec, b: ModCommandSpec): boolean {
  return a.command.length === b.command.length && a.command.every((part, i) => part === b.command[i])
}

function killGroup(child: ChildProcess, platform: NodeJS.Platform = process.platform): void {
  try {
    if (child.pid && platform === "win32") {
      execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, (err) => {
        if (err) child.kill("SIGTERM")
      })
    } else if (child.pid) process.kill(-child.pid, "SIGTERM")
    else child.kill("SIGTERM")
  } catch {
    child.kill("SIGTERM")
  }
}

function readLines(child: ChildProcess, stream: "stdout" | "stderr", onLine: (line: string) => void): void {
  let buf = ""
  child[stream]?.on("data", (chunk: Buffer) => {
    buf += chunk.toString()
    let nl = buf.indexOf("\n")
    while (nl >= 0) {
      onLine(buf.slice(0, nl))
      buf = buf.slice(nl + 1)
      nl = buf.indexOf("\n")
    }
    if (buf.length > MAX_LINE_BYTES) buf = ""
  })
}
