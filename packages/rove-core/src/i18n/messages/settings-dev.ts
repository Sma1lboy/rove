export const en = {
  dev: {
    reset: "Reset UI state",
    resetHint:
      "Clears ~/.config/rove/state.json and ~/.rove/tasks.json, then quits Rove — relaunch to start fresh. Session list, pane sizes, theme, model picks all reset. Worktrees on disk and engine history are not touched.",
    resetButton: "[enter] Reset",
    restart: "Restart backend",
    restartHint:
      "Stops the Rove daemon and relaunches this window on the installed build — picks up daemon / orchestrator / engine edits without quitting by hand. Running engine sessions live in the PTY host and survive it; other attached Rove windows reconnect on their own.",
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
    autoStatusHint: "Auto status flow: sessions move to In progress and In review on their own.",
    autoStatus: "Auto status flow",
    dispatcherHint: "Field-notes dispatcher: notes saved with `rove api note` go to every later session in that repo.",
    dispatcher: "Field-notes dispatcher",
  },
}

export const zh: typeof en = {
  dev: {
    reset: "重置 UI 状态",
    resetHint:
      "清空 ~/.config/rove/state.json 和 ~/.rove/tasks.json，然后退出 Rove——重新启动即可从头开始。会话列表、面板尺寸、主题、模型选择都会重置。磁盘上的 worktree 和引擎历史记录不受影响。",
    resetButton: "[enter] 重置",
    restart: "重启后端",
    restartHint:
      "停止 Rove daemon，并以已安装的版本重新启动当前窗口——无需手动退出即可应用 daemon / orchestrator / engine 的改动。正在运行的引擎会话由 PTY host 托管，不受影响；其他已连接的 Rove 窗口会自行重连。",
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
    autoStatusHint: "自动状态流转：会话自己移到「进行中」和「待审阅」。",
    autoStatus: "自动状态流转",
    dispatcherHint: "现场笔记调度器：用 `rove api note` 记的笔记会发给这个仓库之后的每个会话。",
    dispatcher: "现场笔记调度器",
  },
}
