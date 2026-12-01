export type WorkspacePageState = {
  dialogOpen: boolean
  settingsOpen: boolean
  worktreesOpen: boolean
  updateOpen: boolean
}

export function workspacePagesClosed(s: WorkspacePageState): boolean {
  return !s.dialogOpen && !s.settingsOpen && !s.worktreesOpen && !s.updateOpen
}

const PANE_CYCLE = ["sidebar", "workspace", "files"] as const
export type CyclePaneId = (typeof PANE_CYCLE)[number]

export function nextFocusedPane(current: string, delta: 1 | -1, opts: { filesVisible: boolean }): CyclePaneId | null {
  const reachable = PANE_CYCLE.filter((pane) => pane !== "files" || opts.filesVisible)
  const idx = reachable.indexOf(current as CyclePaneId)
  if (idx < 0) return (delta > 0 ? reachable[reachable.length - 1] : reachable[0]) ?? null
  const next = Math.min(Math.max(idx + delta, 0), reachable.length - 1)
  return next === idx ? null : ((reachable[next] as CyclePaneId) ?? null)
}
