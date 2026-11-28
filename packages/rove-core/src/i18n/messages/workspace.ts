/**
 * `workspace.*` messages — the PureTUI Workspace Host:
 * the quit-confirm dialog and the "no task selected" empty state. English is
 * the source of truth; `zh: typeof en` keeps the shapes locked together.
 */

export const en = {
  quit: {
    confirmTitle: "Quit Rove?",
    confirmBody: "The daemon and task sessions keep running. This closes only the native workspace.",
    confirmLabel: "Quit",
  },
  /** Narrow layout's back row: returns to the task list. */
  narrowBack: "Tasks",
  /** Toast for "back to the previous task" when there is nothing to go back to. */
  noPreviousTask: "No previous task to go back to",
  empty: {
    selectTask: "Select a task with a worktree",
    /** Every tab of this task was closed — the task and its worktree remain.
     *  Both chords are bound by `EmptyWorkspacePane`, which renders this. */
    noSessions: "No sessions here — press ⏎ to start {engine}, or ctrl+e to pick another",
    /** The same, for a task whose last tab was a shell (a "New shell" row): ⏎ opens a fresh shell, not an engine. */
    noSessionsShell: "No sessions here — press ⏎ to start a shell, or ctrl+e to pick another",
    /** Under an external message nothing ran on (`ExternalMessagePane`, which binds the chord). */
    externalToAgent: "Nothing ran on this message — press ⏎ to give it to an agent",
    /** Experimental remote (`ssh://`) project: the worktree is on the other
     *  machine, and the PTY host only spawns locally. Said here rather than
     *  letting the launch guard throw through the render path. */
    remoteUnsupported: "Hosted engine launch over SSH is not implemented — this task's worktree is on {host}",
    /** An archived task: its sessions were stopped and opening it starts none. The second line is a click target. */
    archived: "Archived — no live terminal",
    unarchive: "[ Unarchive ]",
  },
  /** Zero-tasks welcome panel (first launch) */
  welcome: {
    title: "Welcome to Rove",
    tagline:
      "All your coding agents in one place: when one runs out of quota, switch the task to another, and agents talk to each other directly.",
    /** The task kind determines the isolation boundary. */
    worktreeExplain:
      "Managed tasks create isolated worktrees and branches. Directory and project tasks reuse existing files; tabs within a task share its directory.",
    /** {key} is the live new-task chord */
    stepNew: "creates your first task — pick a repo, a base branch, an engine",
    /** {key} is the live help chord */
    stepHelp: "shows every shortcut reachable from the current focus",
    /** {key} is the live prefix chord */
    stepPrefix: "opens the command menu",
    /** {list} is the engine CLIs that are installed AND signed in */
    enginesFound: "✓ engines: {list}",
    /** {list} is the installed-but-logged-out engine CLIs. The common cold state:
     *  the CLI is there, so "install one" would be wrong advice. */
    enginesSignedOut: "✗ installed but not signed in: {list} — run one of them in a shell and log in",
    enginesMissing: "✗ no engine CLI found — install claude, codex, copilot, or kimi, then restart Rove",
    gitMissing: "✗ git not found on PATH — Rove needs git to create worktrees",
    doctorHint: "run `rove doctor` in a shell for the full diagnosis",
    docsHint: "docs: https://docs.rove.run",
  },
  attention: {
    none: "No available Inbox items",
  },
  inbox: {
    title: "INBOX",
    chip: "inbox {count}",
    empty: "No pending attention",
    openHint: "enter open",
    clearHint: "d ack",
    clearAllHint: "D ack all",
    /** Cards clipped past the visible window. `{count}` = hidden card count. */
    more: "+{count} more",
    section: {
      attention: "ATTENTION",
      recent: "RECENT",
    },
    state: {
      done: "done",
      needsInput: "needs input",
      error: "error",
      rateLimited: "rate limited",
      running: "running",
      /** A dead engine PROCESS (pty exit record), not a failed turn. */
      dead: "engine exited",
      /** The PTY host restarted; opening the tab relaunches its command. */
      restored: "restored after restart",
      /** A routine whose latest firing needs a human. */
      routineFailed: "routine needs you",
      /** An armed prompt's turn ended without `rove api report`. */
      reportMissing: "report missing",
      /** An open decision gate: a task asked its owner a question. */
      decisionNeeded: "decision needed",
      /** The gate is answered but the engine is not running to receive it. */
      gateAnswered: "answered · engine not running",
    },
    /** Rate-limited card's context line: when the armed auto-resume fires.
     *  `{time}` is a locale-formatted clock time. */
    resumesAt: "resumes {time}",
  },
}

export const zh: typeof en = {
  quit: {
    confirmTitle: "退出 Rove？",
    confirmBody: "守护进程和任务会话会继续运行，这里只关闭原生工作区。",
    confirmLabel: "退出",
  },
  narrowBack: "任务",
  noPreviousTask: "没有可以回去的上一个任务",
  empty: {
    selectTask: "请选择一个带 worktree 的任务",
    noSessions: "这里没有会话——按 ⏎ 启动 {engine}，或按 ctrl+e 另选一个",
    noSessionsShell: "这里没有会话——按 ⏎ 启动 shell，或按 ctrl+e 另选一个",
    externalToAgent: "这条消息没有启动任何 agent——按 ⏎ 交给 agent 分析",
    remoteUnsupported: "尚未实现通过 SSH 启动托管引擎——该任务的 worktree 在 {host} 上",
    archived: "已归档——没有在运行的终端",
    unarchive: "[ 取消归档 ]",
  },
  welcome: {
    title: "欢迎使用 Rove",
    tagline: "所有编程 agent 都在一个地方：一个额度用完了，换另一个接着干；agent 之间直接对话，不用你传话。",
    worktreeExplain: "托管任务创建独立的 worktree 和分支。目录与项目任务复用现有文件；同一任务内的标签页共享目录。",
    stepNew: "创建你的第一个任务——选仓库、基础分支和引擎",
    stepHelp: "查看当前焦点下的全部快捷键",
    stepPrefix: "打开命令菜单",
    enginesFound: "✓ 已检测到引擎:{list}",
    enginesSignedOut: "✗ 已安装但未登录:{list}——请在 shell 里运行其中之一并完成登录",
    enginesMissing: "✗ 未找到引擎 CLI——请安装 claude、codex、copilot 或 kimi 后重启 Rove",
    gitMissing: "✗ PATH 上没有 git——Rove 需要 git 来创建 worktree",
    doctorHint: "在 shell 里运行 `rove doctor` 查看完整诊断",
    docsHint: "文档:https://docs.rove.run",
  },
  attention: {
    none: "收件箱中没有可打开的项目",
  },
  inbox: {
    title: "收件箱",
    chip: "收件箱 {count}",
    empty: "暂无待处理",
    openHint: "enter 打开",
    clearHint: "d 已阅",
    clearAllHint: "D 全部已阅",
    more: "还有 {count} 条",
    section: {
      attention: "待处理",
      recent: "最近使用",
    },
    state: {
      done: "完成",
      needsInput: "需要输入",
      error: "出错",
      rateLimited: "限流",
      running: "进行中",
      dead: "引擎已退出",
      restored: "重启后已恢复",
      routineFailed: "例行任务需要处理",
      reportMissing: "未回报",
      decisionNeeded: "等你决定",
      gateAnswered: "已回答 · 引擎未运行",
    },
    resumesAt: "{time} 恢复",
  },
}
