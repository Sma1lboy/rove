type Row = Record<string, unknown>
const isObj = (v: unknown): v is Row => v !== null && typeof v === "object" && !Array.isArray(v)

export const DEMO_POSES = ["idle", "working", "waiting", "done", "failed", "asleep"] as const
export type DemoPose = (typeof DEMO_POSES)[number]
const POSE_STATUS: Record<DemoPose, Row | null> = {
  idle: null,
  working: { kind: "running", state: "running" },
  waiting: { kind: "needs-input", state: "needs_input" },
  done: { kind: "unseen", state: "turn_complete" },
  failed: { kind: "attention", reason: "error" },
  asleep: { kind: "attention", reason: "rate_limited", autoResumes: true },
}

export function createDemoPose(ops: Row) {
  const poseWatchers = new Set<() => void>()
  const posed: Record<string, DemoPose> = {}

  return {
    bots: (): { id: string; name: string }[] => {
      const sub = ops["tasks.subscribe"]
      const rows = isObj(sub) && Array.isArray(sub.tasks) ? sub.tasks : []
      const seen = new Set<unknown>()
      return rows.flatMap((row) => {
        if (!isObj(row) || row.connector !== "bot" || seen.has(row.id)) return []
        seen.add(row.id)
        return [{ id: String(row.id), name: String(row.label) }]
      })
    },
    get: (id: string): DemoPose | undefined => posed[id],
    set(id: string, pose: DemoPose): void {
      const sub = ops["tasks.subscribe"]
      if (!isObj(sub) || !Array.isArray(sub.tasks)) return
      const status = POSE_STATUS[pose]
      sub.tasks = sub.tasks.map((row) => {
        if (!isObj(row) || row.id !== id) return row
        const { rowStatus: _, ...rest } = row
        return status ? { ...rest, rowStatus: { ...status, since: Date.now() } } : rest
      })
      posed[id] = pose
      for (const tell of poseWatchers) tell()
    },
    watch(tell: () => void): () => void {
      poseWatchers.add(tell)
      return () => poseWatchers.delete(tell)
    },
  }
}
