export const en = {
  title: "Worktrees",
  loading: "Loading worktrees…",
  noProjects: "No local workspaces known to Rove yet.",
  loadFailed: "Could not read the worktrees: {message}",
  noWorktrees: "No worktrees.",

  badge: {
    roveManaged: "rove",
    dirty: "dirty",
    dirtyUnknown: "dirty?",
    remoteOn: "on remote",
    remoteOff: "not pushed",
    remoteUnknown: "remote unknown",
  },

  verdict: {
    prOpen: "PR open",
    prMerged: "merged (PR)",
    inMain: "in main",
    prClosed: "PR closed",
    idle: "stale",
  },

  row: {
    detached: "(detached)",
    created: "created {age} ago",
  },

  delete: {
    button: "Delete",
    confirmTitle: "Delete worktree?",
    confirmBody: 'Delete the worktree for "{branch}"? This removes the working directory; the branch itself is kept.',
    forceTitle: "Force delete worktree?",
    forceBody:
      '"{branch}" has uncommitted, untracked, or gitignored work. Force delete removes the worktree, but the work is snapshotted first to a salvage ref — list them with `git for-each-ref refs/rove/salvage`. Force delete anyway?',
    forceReason: "Refused because: {reason}",
    failed: "Failed to delete worktree: {error}",
    residue:
      "Git deregistered the worktree, but couldn't delete {path} ({reason}). Rove is done with it — retrying won't help; delete the directory by hand if you want the space.",
  },

  land: {
    button: "Land",
    confirmTitle: "Land branch?",
    confirmBody:
      'Merge "{branch}" into {landedOn} ({commits} commits), then remove this worktree? The branch is kept. Conflicts abort with a file list.',
    confirmBodyOne:
      'Merge "{branch}" into {landedOn} (1 commit), then remove this worktree? The branch is kept. Conflicts abort with a file list.',
    noTask: "This worktree isn't tracked as a Rove session — nothing to land.",
    conflict: "Land hit conflicts (merge aborted). Resolve by hand: {files}",
    dirtyBase:
      "The base checkout has uncommitted changes — commit them, then land. Never `git stash` here: the stash stack lives in the repo's common dir and is shared by every linked worktree, so a stash can entangle other sessions' work.",
    failed: "Land failed: {error}",
    refusal: {
      EMPTY_BRANCH: 'Nothing to land: "{branch}" has no commits ahead of {landedOn}.',
      EMPTY_BRANCH_DIRTY_WORKTREE:
        'Nothing to land yet: "{branch}" has no commits ahead of {landedOn}, but its worktree has uncommitted changes ({files}). Commit them there, then land.',
      MISSING_REF: '"{branch}" is gone from the workspace: it was renamed or deleted outside Rove.',
      DETACHED_HEAD: "The workspace checkout is not on a branch. Check one out there, then land.",
      SAME_BRANCH: 'The workspace checkout is already on "{branch}", so there is nothing to land it onto.',
      UNBORN_BASE:
        "{landedOn} has no commits yet, so there is nothing to merge into. Make the first commit there, then land.",
      UNREADABLE_BASE: "Could not read the workspace checkout. Is it still a git repository?",
    },
    done: 'Landed "{branch}" onto {landedOn} ({commit}).',
    worktreeKept: "Landed, but the worktree was kept: {reason}",
    worktreePathStale: "Landed and removed the worktree, but the session still points at it: {reason}",
    worktreeResidue:
      "Landed. Git deregistered the worktree, but couldn't delete {path} ({reason}) — delete the directory by hand if you want the space.",
  },

  hint: {},
}

export const zh: typeof en = {
  title: "Worktree",
  loading: "正在加载 worktree…",
  noProjects: "Rove 还没有已知的本地工作区。",
  loadFailed: "读不到 worktree 列表：{message}",
  noWorktrees: "没有 worktree。",

  badge: {
    roveManaged: "rove",
    dirty: "有改动",
    dirtyUnknown: "改动未知",
    remoteOn: "已推送",
    remoteOff: "未推送",
    remoteUnknown: "远端未知",
  },

  verdict: {
    prOpen: "PR 评审中",
    prMerged: "已合入（PR）",
    inMain: "已在主分支",
    prClosed: "PR 已关闭",
    idle: "陈旧",
  },

  row: {
    detached: "（游离状态）",
    created: "{age}前创建",
  },

  delete: {
    button: "删除",
    confirmTitle: "删除 worktree？",
    confirmBody: '确定删除 "{branch}" 对应的 worktree？工作目录会被移除，分支本身会保留。',
    forceTitle: "强制删除 worktree？",
    forceBody:
      '"{branch}" 存在未提交、未跟踪或被 gitignore 的改动。强制删除会移除 worktree，但这些改动会先被快照到一个 salvage ref——用 `git for-each-ref refs/rove/salvage` 可以列出它们。仍要强制删除吗？',
    forceReason: "拒绝原因：{reason}",
    failed: "删除 worktree 失败：{error}",
    residue:
      "Git 已注销该 worktree，但没能删掉 {path}（{reason}）。Rove 这边已经处理完了——重试没有用；想要回磁盘空间请手动删除该目录。",
  },

  land: {
    button: "合入",
    confirmTitle: "合入分支？",
    confirmBody:
      '把 "{branch}" 合入 {landedOn}（{commits} 个提交），然后移除这个 worktree？分支会保留。冲突会中止并给出文件清单。',
    confirmBodyOne:
      '把 "{branch}" 合入 {landedOn}（1 个提交），然后移除这个 worktree？分支会保留。冲突会中止并给出文件清单。',
    noTask: "该 worktree 未作为 Rove 会话被跟踪——没有可合入的对象。",
    conflict: "合入遇到冲突（已中止）。请手动解决：{files}",
    dirtyBase:
      "基础检出有未提交改动——请先提交再合入。绝不要在这里 `git stash`：stash 栈存放在仓库的 common dir 中，该仓库所有 linked worktree 共享，一次 stash 可能纠缠其他会话的工作。",
    failed: "合入失败：{error}",
    refusal: {
      EMPTY_BRANCH: '没有可合入的内容："{branch}" 比 {landedOn} 没有多出任何提交。',
      EMPTY_BRANCH_DIRTY_WORKTREE:
        '还没有可合入的内容："{branch}" 比 {landedOn} 没有多出提交，但它的 worktree 里有未提交的改动（{files}）。先在那里提交，再合入。',
      MISSING_REF: '工作区里已经没有 "{branch}" 了：它在 Rove 之外被改名或删除。',
      DETACHED_HEAD: "工作区检出不在任何分支上。先在那里检出一个分支，再合入。",
      SAME_BRANCH: '工作区检出已经在 "{branch}" 上，没有可以合入的目标。',
      UNBORN_BASE: "{landedOn} 还没有任何提交，没有可合入的目标。先在那里做第一次提交，再合入。",
      UNREADABLE_BASE: "读不了工作区检出。它还是 git 仓库吗？",
    },
    done: '已把 "{branch}" 合入 {landedOn}（{commit}）。',
    worktreeKept: "已合入，但 worktree 保留了：{reason}",
    worktreePathStale: "已合入并移除 worktree，但会话仍指向它：{reason}",
    worktreeResidue: "已合入。Git 已注销该 worktree，但没能删掉 {path}（{reason}）——想要回磁盘空间请手动删除该目录。",
  },

  hint: {},
}
