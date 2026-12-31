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
    created: "created {ago}",
  },

  delete: {
    button: "Delete",
    confirmTitle: "Delete worktree?",
    confirmBody: 'Delete the worktree for "{branch}"? This removes the working directory; the branch itself is kept.',
    forceTitle: "Force delete worktree?",
    forceBody:
      '"{branch}" has uncommitted, untracked, or gitignored work. Force delete removes the worktree, but what a snapshot can hold is saved first to a salvage ref — list them with `git for-each-ref refs/rove/salvage`. Force delete anyway?',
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
    confirmKeepsUncommitted:
      'Merge "{branch}" into {landedOn} (commits: {commits})? This worktree stays: it has uncommitted changes, and they are not merged ({files}).',
    confirmKeepsIgnored:
      'Merge "{branch}" into {landedOn} (commits: {commits})? This worktree stays: git ignores some files in it that exist nowhere else ({files}).',
    confirmKeepsShared:
      'Merge "{branch}" into {landedOn} (commits: {commits})? This worktree stays: another session still runs in it.',
    prOpen: "PR #{number} is still open. This merges on this computer only and leaves the PR open.",
    prMerged: "PR #{number} is already merged into {base}.",
    prMergedSince: "PR #{number} is already merged. New commits here since then: {count}.",
    prUnread: "GitHub did not answer, so this branch may already have a pull request.",
    prUnreadNoGh: "The GitHub CLI (gh) is not installed, so this branch may already have a pull request.",
    prUnreadAuth: "gh is not signed in to GitHub, so this branch may already have a pull request.",
    publishTitle: "Push & open PR?",
    publishBody: '"{branch}" is on {host}. Push it from there and open a pull request? Nothing is merged.',
    publishOpenBody: '"{branch}" is on {host}. Push it from there to PR #{number}, which is already open?',
    published: 'Pushed "{branch}" to PR #{number}',
    publishedNoPr: 'Pushed "{branch}", but no pull request was opened: {reason}',
    publishedOthersUnread:
      'Pushed "{branch}", one repository. {host} did not say whether this session has others, so any others may not be pushed. Check there.',
    publishFailed: "Push & open PR failed: {error}",
    publishReposBody:
      "This session has {count} repositories on {host}. Push every one that has commits from there, and open a pull request in each?",
    publishedRepos: "Pushed {pushed} of {count} repositories",
    publishedRepoPr: "{name}: PR {url}",
    publishedRepoNoPr: "{name}: pushed, but no PR: {reason}",
    publishedRepoSame: "{name}: no commits, nothing to push",
    publishedRepoFailed: "{name}: not pushed: {reason}",
    noTask: "This worktree isn't tracked as a Rove session — nothing to land.",
    conflict: "Land hit conflicts (merge aborted). Resolve by hand: {files}",
    checking: "Checking the branch and its pull request…",
    conflictAhead:
      '"{branch}" and {landedOn} change the same lines, so they cannot be merged yet. Nothing was changed. Conflicts: {files}',
    dirtyBaseAt:
      "{dir} has uncommitted changes, so nothing can be merged into it yet: {files}. Commit them there. Do not `git stash` them: every worktree of this repository shares one stash.",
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
    doneRepos: "Landed {count} repositories: {names}",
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
    created: "{ago}创建",
  },

  delete: {
    button: "删除",
    confirmTitle: "删除 worktree？",
    confirmBody: '确定删除 "{branch}" 对应的 worktree？工作目录会被移除，分支本身会保留。',
    forceTitle: "强制删除 worktree？",
    forceBody:
      '"{branch}" 存在未提交、未跟踪或被 gitignore 的改动。强制删除会移除 worktree，但快照能保存的改动会先存进一个 salvage ref——用 `git for-each-ref refs/rove/salvage` 可以列出它们。仍要强制删除吗？',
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
    confirmKeepsUncommitted:
      '把 "{branch}" 合入 {landedOn}（{commits} 个提交）？这个 worktree 会保留：里面有未提交的改动，这些改动不会合入（{files}）。',
    confirmKeepsIgnored:
      '把 "{branch}" 合入 {landedOn}（{commits} 个提交）？这个 worktree 会保留：里面有 git 忽略、别处没有的文件（{files}）。',
    confirmKeepsShared: '把 "{branch}" 合入 {landedOn}（{commits} 个提交）？这个 worktree 会保留：还有别的会话在用它。',
    prOpen: "PR #{number} 还开着。这次只在本机合并，PR 不会关闭。",
    prMerged: "PR #{number} 已合并进 {base}。",
    prMergedSince: "PR #{number} 已合并，这里还有 {count} 个新提交。",
    prUnread: "GitHub 没有回应，这个分支可能已经有 PR。",
    prUnreadNoGh: "没有安装 GitHub 命令行工具（gh），这个分支可能已经有 PR。",
    prUnreadAuth: "gh 还没有登录 GitHub，这个分支可能已经有 PR。",
    publishTitle: "推送并开 PR？",
    publishBody: '"{branch}" 在 {host} 上。要从那边推送它并开一个 PR 吗？不会合并任何东西。',
    publishOpenBody: '"{branch}" 在 {host} 上，PR #{number} 已经开着。要从那边把它推送到这个 PR 吗？',
    published: '已把 "{branch}" 推送到 PR #{number}',
    publishedNoPr: '已推送 "{branch}"，但没有开成 PR：{reason}',
    publishedOthersUnread:
      '推送了一个仓库（"{branch}"）。{host} 没有回答这个会话还有没有别的仓库，其余的不确定有没有推送，去那边看一下。',
    publishFailed: "推送并开 PR 失败：{error}",
    publishReposBody: "这个会话在 {host} 上有 {count} 个仓库。要从那台机器把每个有提交的仓库都推送，并各开一个 PR 吗？",
    publishedRepos: "推送了 {count} 个仓库里的 {pushed} 个",
    publishedRepoPr: "{name}：PR {url}",
    publishedRepoNoPr: "{name}：已推送，但没开成 PR：{reason}",
    publishedRepoSame: "{name}：没有提交，不用推",
    publishedRepoFailed: "{name}：没有推送：{reason}",
    noTask: "该 worktree 未作为 Rove 会话被跟踪——没有可合入的对象。",
    conflict: "合入遇到冲突（已中止）。请手动解决：{files}",
    checking: "正在检查分支和它的 PR…",
    conflictAhead: '"{branch}" 和 {landedOn} 改了同样的地方，现在还不能合入。什么都没有改动。冲突文件：{files}',
    dirtyBaseAt:
      "{dir} 里有未提交的改动，现在不能往里合入：{files}。先在那里提交。不要用 `git stash`：这个仓库的所有 worktree 共用一个 stash。",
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
    doneRepos: "合入了 {count} 个仓库：{names}",
    worktreeKept: "已合入，但 worktree 保留了：{reason}",
    worktreePathStale: "已合入并移除 worktree，但会话仍指向它：{reason}",
    worktreeResidue: "已合入。Git 已注销该 worktree，但没能删掉 {path}（{reason}）——想要回磁盘空间请手动删除该目录。",
  },

  hint: {},
}
