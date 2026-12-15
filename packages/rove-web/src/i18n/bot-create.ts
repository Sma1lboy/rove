export const en = {
  defaults: "Before you create it",
  defaultsActs:
    "Permission prompts are off, so it runs commands and edits files unasked. It is told to ask before merging, publishing, deleting or messaging.",
  defaultsWakes:
    "It wakes at 10:00, 14:00 and 18:00 to check on you, which uses your quota each time; quiet if nothing needs you. Switch this off to skip those daily checks.",
  defaultsQuiet:
    "No daily check-ins at 10:00, 14:00 and 18:00. It still greets you when created and answers when you message it, and both use your quota. Turn check-ins on under Routines in its panel.",
  defaultsKept: "Whether it checks in on you stays as you last set it.",
  checkinsUnsure:
    "The bot is created, but Rove could not confirm its check-ins. See Routines in its panel for what is set.",
  defaultsGithub: "It uses this machine's GitHub account ({account}). Lark and WeChat are off until you connect one.",
  defaultsNoGithub:
    "No GitHub account is signed in here, so it cannot read your pull requests yet. Lark and WeChat are off until you connect one.",
  defaultsChat: "Lark and WeChat are off until you connect one.",
}

export const zh: typeof en = {
  defaults: "创建前先知道",
  defaultsActs: "权限确认默认关闭：运行命令、改文件不逐次问你。规则要求它在合并、发布、删除、给别人发消息前先问。",
  defaultsWakes:
    "每天 10:00、14:00、18:00 自己醒来看有没有事要你处理，每次都会用额度，没事就不出声。关掉开关就不做这三次定时检查。",
  defaultsQuiet:
    "不做每天 10:00、14:00、18:00 的定时检查。创建后它仍会跟你打招呼，你发消息它也会回答，这些都用额度。之后可在它面板的「例行任务」里打开。",
  defaultsKept: "它会不会主动找你，保持你上次的设置。",
  checkinsUnsure: "Bot 已创建，但没能确认它会不会主动找你。到它面板的「例行任务」里看实际设置。",
  defaultsGithub: "可以用这台机器已登录的 GitHub 账号（{account}）。飞书、微信要你接给它才启用。",
  defaultsNoGithub: "这台机器没有登录 GitHub 账号，它暂时读不到你的 PR。飞书、微信要你接给它才启用。",
  defaultsChat: "飞书、微信要你接给它才启用。",
}
