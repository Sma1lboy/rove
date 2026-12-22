export const en = {
  land: {
    inputTyped: "The agent's input has text you have not sent. Send or clear it, then try again.",
    conflictTitle: "Resolve conflicts first",
    conflictNext: "The agent merges {landedOn} into this branch in its own worktree. Then land again.",
    commitTitle: "Commit first",
    baseTitle: "Main checkout has uncommitted changes",
    again: "Check again",
    landedTitle: "Already landed",
    landedBody: "Everything on {branch} is already in {landedOn}.",
    keptUncommitted: "The worktree stays: its uncommitted changes were not merged ({files}).",
    keptIgnored: "The worktree stays: it has files git ignores that exist nowhere else ({files}).",
    keptShared: "The worktree stays: another session still runs in it.",
    prOpen: "PR #{number} is still open. This merges on this computer only and leaves the PR open.",
  },
}

export const zh: typeof en = {
  land: {
    inputTyped: "agent 的输入框里有你还没发送的文字。先发送或清空，再试一次。",
    conflictTitle: "先解决冲突",
    conflictNext: "代理会在自己的 worktree 里把 {landedOn} 合并进这个分支。之后再合入一次。",
    commitTitle: "先提交",
    baseTitle: "主检出有未提交的改动",
    again: "重新检查",
    landedTitle: "已经合入",
    landedBody: "{branch} 上的提交都已经在 {landedOn} 里了。",
    keptUncommitted: "worktree 保留了：未提交的改动没有合入（{files}）。",
    keptIgnored: "worktree 保留了：里面有 git 忽略、别处没有的文件（{files}）。",
    keptShared: "worktree 保留了：还有别的会话在用它。",
    prOpen: "PR #{number} 还开着。这次只在本机合并，PR 不会关闭。",
  },
}
