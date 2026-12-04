export const en = {
  mentionNoEngine: "No agent running in this session — nothing to mention into. Open one with ctrl+t.",
  tabs: {
    all: "All",
    changes: "Changes",
  },
  actions: {
    diffAll: "[D] diff everything",
    treeView: "[t] tree view",
    listView: "[t] list view",
  },
  legend: {
    changes: "M modified · A added · D deleted · ? untracked",
  },
  scope: {
    working: "scope: working tree",
    branch: "scope: vs {base}",
    toggleHint: "b to toggle",
    noBase: "no base ref for branch scope (no origin/HEAD, main or master)",
  },
  empty: {
    noTask: "(no session — press n to create)",
    noFiles: "(empty worktree)",
    noChanges: "(no changes — clean worktree)",
    noMatches: "(no file name or text matches)",
  },
  dotHidden: "dot files hidden · . to show",
  paused: {
    merge: "merge paused · finish it, or abort from the session menu",
    rebase: "rebase paused · finish it, or abort from the session menu",
    "cherry-pick": "cherry-pick paused · finish it, or abort from the session menu",
    revert: "revert paused · finish it, or abort from the session menu",
  },
  search: {
    placeholder: "file names and text",
    searchingText: "searching text…",
  },
  error: {
    retryHint: "press r to retry",
    notGitRepo: "not a git repository — run `git init` here, or open a session in a repo",
    pathMissing: "the worktree directory is gone — reopen the session to re-create it",
    permissionDenied: "permission denied reading the worktree — check the directory's owner and mode",
    gitNotInstalled: "git is not on PATH — install it with your OS package manager",
    gitFailed: "git command failed; run `git status` in this worktree to diagnose",
  },
  toast: {
    prOnTargetBranch: "Already on the target branch ({branch}) — ask the agent to create the PR from a session branch",
    noPausedOperation: "Nothing to resolve — no merge, rebase or cherry-pick is paused here",
    conflictReadFailed: "Git could not read the conflicted files. Run git status in this worktree, then retry.",
    conflictSendFailed: "Could not send the conflict prompt. Open an engine tab in this session, then retry.",
    ciNoFailingChecks: "No failing check logs to read — the run may have expired, or the checks are no longer red",
    ciChecksUnavailable: "gh could not read this PR's checks: {detail}. Run `gh auth status`, then retry.",
  },
}

export const zh: typeof en = {
  mentionNoEngine: "这个会话里没有在运行的 agent——没有地方可以提及。用 ctrl+t 开一个。",
  tabs: {
    all: "全部",
    changes: "改动",
  },
  actions: {
    diffAll: "[D] 查看全部改动",
    treeView: "[t] 树状视图",
    listView: "[t] 列表视图",
  },
  legend: {
    changes: "M 已修改 · A 已添加 · D 已删除 · ? 未跟踪",
  },
  scope: {
    working: "范围：工作区改动",
    branch: "范围：对比 {base}",
    toggleHint: "按 b 切换",
    noBase: "分支范围没有基准 ref（没有 origin/HEAD、main 或 master）",
  },
  empty: {
    noTask: "（暂无会话 — 按 n 创建）",
    noFiles: "（worktree 为空）",
    noChanges: "（无改动 — worktree 干净）",
    noMatches: "（没有匹配的文件名或内容）",
  },
  dotHidden: "已隐藏以点开头的文件 · 按 . 显示",
  paused: {
    merge: "合并已暂停 · 完成它，或在会话菜单中中止",
    rebase: "变基已暂停 · 完成它，或在会话菜单中中止",
    "cherry-pick": "拣选已暂停 · 完成它，或在会话菜单中中止",
    revert: "还原已暂停 · 完成它，或在会话菜单中中止",
  },
  search: {
    placeholder: "文件名和内容",
    searchingText: "正在搜索内容…",
  },
  error: {
    retryHint: "按 r 重试",
    notGitRepo: "不是 git 仓库——在这里执行 `git init`，或改为打开仓库里的会话",
    pathMissing: "worktree 目录已不存在——重新打开该会话会重建它",
    permissionDenied: "读取 worktree 时权限不足——请检查该目录的属主和权限",
    gitNotInstalled: "PATH 上找不到 git——请用系统包管理器安装",
    gitFailed: "git 命令失败；请在此 worktree 运行 `git status` 诊断",
  },
  toast: {
    prOnTargetBranch: "当前就在目标分支（{branch}）— 请在会话分支上让 agent 创建 PR",
    noPausedOperation: "没有要解决的冲突——这里没有暂停中的合并、变基或拣选",
    conflictReadFailed: "Git 无法读取冲突文件。请在此 worktree 运行 git status，然后重试。",
    conflictSendFailed: "无法发送冲突提示。请在此会话中打开一个引擎标签页，然后重试。",
    ciNoFailingChecks: "没有可读的失败检查日志——运行记录可能已过期，或检查已不再是红的",
    ciChecksUnavailable: "gh 读不到这个 PR 的检查状态：{detail}。请运行 `gh auth status`，然后重试。",
  },
}
