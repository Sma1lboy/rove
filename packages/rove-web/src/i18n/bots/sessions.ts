export const en = {
  engineBusy: "The bot is busy. Stop it first, then switch.",
  engineStop: "Stop what it is doing",
  sessions: "Earlier conversations",
  sessionsEmpty: "No earlier conversations in this bot's home.",
  sessionsNote: "Resumes a conversation on the engine it ran on. The current chat stays in this list.",
  sessionCurrent: "Current",
  sessionModel: "Its Magpie model is unknown or no longer offered, so it won't resume on another one.",
  sessionAmbiguous: "Can't tell whether it ran on Claude or Magpie, so it won't resume.",
  sessionUnsupported: "This engine can't resume a conversation.",
  resumeTitle: "Resume this {engine} conversation?",
  resumeBody:
    "{engine} picks up the conversation from {when}. The current chat stays in Earlier conversations, and nothing from it is passed over.",
  resumeConfirm: "Resume",
  resumed: "Resumed on {engine}",
}

export const zh: typeof en = {
  engineBusy: "Bot 正在忙，先停止它再切换。",
  engineStop: "停止当前任务",
  sessions: "以前的会话",
  sessionsEmpty: "这个 Bot 的目录里还没有以前的会话。",
  sessionsNote: "在原来的引擎上接着这段会话。当前的聊天会留在这个列表里。",
  sessionCurrent: "当前",
  sessionModel: "它原来的 Magpie 模型不明或已下线，不会换成别的模型恢复。",
  sessionAmbiguous: "分不清它跑在 Claude 还是 Magpie 上，不能恢复。",
  sessionUnsupported: "这个引擎不支持恢复会话。",
  resumeTitle: "恢复这段 {engine} 会话？",
  resumeBody: "{engine} 会接着 {when} 的那段会话。当前的聊天会留在「以前的会话」里，不会把它的内容带过去。",
  resumeConfirm: "恢复",
  resumed: "已在 {engine} 上恢复",
}
