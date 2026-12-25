export const en = {
  dev: {
    reset: "Reset UI state",
    resetHint:
      "Clears saved settings and the session list, then quits Rove; worktrees stay.",
    resetButton: "[enter] Reset",
    restart: "Restart backend",
    restartHint:
      "Restarts the daemon and this window; running sessions keep going.",
    restartButton: "[enter] Restart",
    reload: "Reload settings",
    reloadHint:
      "Applies hand edits to ~/.config/rove/state.json (from `rove config`) to this window without a restart.",
    reloadButton: "[enter] Reload",
    reloadDone: "Reloaded: {count} changed.",
    reloadUnchanged: "Already matches state.json; nothing changed.",
    reloadFailed: "state.json could not be read, nothing changed: {error}",
    doctorHint: "Daemon stuck? Restart it here or with `rove daemon restart`; sessions stay alive.",
    experimental: "Experimental",
    remoteHint: "Remote workspaces (SSH): unfinished; enables `rove add --remote`.",
    remote: "Remote workspaces",
    dispatcherHint: "Field-notes dispatcher: notes saved with `rove api note` go to every later session in that repo.",
    dispatcher: "Field-notes dispatcher",
  },
}

export const zh: typeof en = {
  dev: {
    reset: "重置 UI 状态",
    resetHint:
      "清空设置和会话列表并退出 Rove，worktree 会保留。",
    resetButton: "[enter] 重置",
    restart: "重启后端",
    restartHint:
      "重启 daemon 和当前窗口，运行中的会话不会中断。",
    restartButton: "[enter] 重启",
    reload: "重新加载设置",
    reloadHint: "把对 ~/.config/rove/state.json 的手动修改（来自 `rove config`）应用到当前窗口，无需重启。",
    reloadButton: "[enter] 重新加载",
    reloadDone: "已重新加载：{count} 项有变化。",
    reloadUnchanged: "已与 state.json 一致，没有变化。",
    reloadFailed: "无法读取 state.json，未做任何改动：{error}",
    doctorHint: "Daemon 卡住了？在这里重启或运行 `rove daemon restart`，会话不会中断。",
    experimental: "实验性",
    remoteHint: "远程工作区（SSH）：还没做完，启用 `rove add --remote`。",
    remote: "远程工作区",
    dispatcherHint: "现场笔记调度器：用 `rove api note` 记的笔记会发给这个仓库之后的每个会话。",
    dispatcher: "现场笔记调度器",
  },
}
