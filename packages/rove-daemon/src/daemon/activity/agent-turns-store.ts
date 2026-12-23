import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { samePath } from "../../path-identity.ts"
import type { AgentTurnRecord } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import { salvageUnreadable } from "../stores/store-salvage.ts"

interface AgentTurnsFile {
  readonly version: 1
  readonly turns: AgentTurnRecord[]
}

const MAX_TURNS = 10_000

export function defaultAgentTurnsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "agent-turns.json")
}

function normalize(value: unknown): AgentTurnRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const t = value as Partial<AgentTurnRecord>
  if (typeof t.id !== "string" || t.id.length === 0) return null
  if (typeof t.taskId !== "string" || t.taskId.length === 0) return null
  if (typeof t.startedAt !== "number" || !Number.isFinite(t.startedAt)) return null
  if (typeof t.endedAt !== "number" || !Number.isFinite(t.endedAt)) return null
  return {
    id: t.id,
    taskId: t.taskId,
    ...(typeof t.tabId === "string" && t.tabId ? { tabId: t.tabId } : {}),
    ...(typeof t.vendor === "string" && t.vendor ? { vendor: t.vendor } : {}),
    ...(typeof t.sessionId === "string" && t.sessionId ? { sessionId: t.sessionId } : {}),
    ...(typeof t.model === "string" && t.model ? { model: t.model } : {}),
    ...(typeof t.repo === "string" && t.repo ? { repo: t.repo } : {}),
    startedAt: t.startedAt,
    endedAt: t.endedAt,
    ...(t.usage && typeof t.usage === "object" ? { usage: t.usage } : {}),
  }
}

function keyOf(turn: Pick<AgentTurnRecord, "taskId" | "id">): string {
  return `${turn.taskId}\0${turn.id}`
}

function sameRecord(a: AgentTurnRecord, b: AgentTurnRecord): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export class AgentTurnsStore {
  private readonly turns = new Map<string, AgentTurnRecord>()

  constructor(private readonly path: string) {}

  async init(): Promise<void> {
    await this.enqueue(async () => {
      this.turns.clear()
      for (const turn of await this.read()) this.turns.set(keyOf(turn), turn)
    })
  }

  async record(turns: readonly AgentTurnRecord[]): Promise<number> {
    return await this.enqueue(async () => {
      let added = 0
      let changed = false
      for (const raw of turns) {
        const turn = normalize(raw)
        if (!turn) continue
        const key = keyOf(turn)
        const prev = this.turns.get(key)
        if (prev === undefined) added++
        else if (!sameRecord(prev, turn)) changed = true
        this.turns.delete(key)
        this.turns.set(key, turn)
      }
      if (added === 0 && !changed) return 0
      while (this.turns.size > MAX_TURNS) {
        const oldest = this.turns.keys().next().value
        if (oldest === undefined) break
        this.turns.delete(oldest)
      }
      await this.write()
      return added
    })
  }

  list(filter: { taskId?: string; repo?: string; since?: number; limit?: number } = {}): AgentTurnRecord[] {
    const limit = filter.limit && filter.limit > 0 ? filter.limit : 200
    const out: AgentTurnRecord[] = []
    for (const turn of this.turns.values()) {
      if (filter.taskId && turn.taskId !== filter.taskId) continue
      if (filter.repo && !samePath(turn.repo, filter.repo)) continue
      if (filter.since !== undefined && turn.endedAt < filter.since) continue
      out.push(turn)
    }
    out.sort((a, b) => b.endedAt - a.endedAt)
    return out.slice(0, limit)
  }

  conversations(taskId?: string): Pick<AgentTurnRecord, "taskId" | "tabId" | "vendor" | "sessionId">[] {
    const out = new Map<string, Pick<AgentTurnRecord, "taskId" | "tabId" | "vendor" | "sessionId">>()
    for (const { taskId: owner, tabId, vendor, sessionId } of this.turns.values()) {
      if (!sessionId || (taskId && owner !== taskId)) continue
      out.set(`${owner}\0${sessionId}`, {
        taskId: owner,
        sessionId,
        ...(tabId ? { tabId } : {}),
        ...(vendor ? { vendor } : {}),
      })
    }
    return [...out.values()]
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.enqueue(async () => {
      let changed = false
      for (const [key, turn] of this.turns) {
        if (turn.taskId !== taskId) continue
        this.turns.delete(key)
        changed = true
      }
      if (changed) await this.write()
    })
  }

  private async read(): Promise<AgentTurnRecord[]> {
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8")) as Partial<AgentTurnsFile>
      if (!Array.isArray(parsed.turns)) return []
      return parsed.turns.map(normalize).filter((t): t is AgentTurnRecord => t !== null)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
      salvageUnreadable(this.path, "agent-turns-load", err)
      return []
    }
  }

  private async write(): Promise<void> {
    const body: AgentTurnsFile = { version: 1, turns: [...this.turns.values()] }
    try {
      await writeJsonAtomic(this.path, body, { mode: OWNER_ONLY_FILE_MODE, compact: true })
    } catch (err) {
      logDaemonError("agent-turns-write", err)
    }
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    return serialized(this.path, work)
  }
}
