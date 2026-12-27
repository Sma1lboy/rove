import bots from "./bots-fixture.json"

type Row = Record<string, unknown>
let opened = 0

export function demoUpdating(ops: Row): void {
  const tab = bots.tabs["B-MOMO"].tabs[0]
  const updating = { ...tab, alive: null, engineAlive: null, updating: { remainingMs: 60_000 } }
  Object.assign(ops["task.tabs"] as Row, { "B-MOMO": { tabs: [updating] } })
}

export function demoNewChat(ops: Record<string, unknown>, args: Row): { taskId: string } {
  const taskId = `C-NEW-${++opened}`
  const at = new Date().toISOString()
  const status = { kind: "idle", state: "turn_complete", since: Date.now() }
  const model = bots.tasks.find((row) => row.connector === "bot-chat")
  const list = ops["tasks.subscribe"] as { tasks: Row[] }
  const row = {
    ...model,
    id: taskId,
    title: args.title,
    label: args.title,
    parentTaskId: args.taskId,
    createdAt: at,
    updatedAt: at,
    rowStatus: status,
    tabStatus: { "tab-1": { ...status, alive: true, restored: false, tracked: true } },
  }
  ops["tasks.subscribe"] = { ...list, tasks: [row, ...list.tasks] }
  const tab = { ...bots.tabs["C-STRIPE"].tabs[0], status: row.tabStatus["tab-1"] }
  Object.assign(ops["task.tabs"] as Row, { [taskId]: { tabs: [tab] } })
  const empty = { totalMessages: 0, limited: false, messages: [] }
  Object.assign(bots.conversations, {
    [taskId]: { source: "history", vendor: "claude", running: false, history: empty },
  })
  return { taskId }
}
