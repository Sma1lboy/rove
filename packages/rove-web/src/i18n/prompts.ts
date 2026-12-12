export const en = {
  routinePrompt: {
    edit: "Edit prompt",
    review: "Review prompt",
    before: "Current prompt",
    after: "Prompt for future runs",
    back: "Edit",
    limit: "Keep the prompt within {count} characters.",
    stale: "This routine changed. Copy your draft before closing, then reopen the routine to compare.",
    saved: "Updated the prompt for {name}.",
  },
  quote: {
    action: "Quote",
    title: "Put the selection in the prompt as a quote",
    atMenu: "The agent is waiting on a choice. Answer it first, then quote.",
    notReady: "The agent's prompt is not taking pasted text yet. Try again in a moment.",
  },
}

export const zh: typeof en = {
  routinePrompt: {
    edit: "修改提示词",
    review: "核对提示词",
    before: "当前提示词",
    after: "后续运行使用的提示词",
    back: "修改",
    limit: "提示词不能超过 {count} 个字符。",
    stale: "例行任务已变更。请先复制草稿，关闭后重新打开任务核对。",
    saved: "已更新「{name}」的提示词。",
  },
  quote: {
    action: "引用",
    title: "把选中的内容作为引用放进提示词",
    atMenu: "agent 正在等你做选择。先回答它，再引用。",
    notReady: "agent 的输入框暂时还不接受粘贴。稍等一下再试。",
  },
}
