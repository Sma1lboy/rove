export const en = {
  defaults: "Before you create it",
  defaultsActs:
    "Permission prompts are off, so it runs commands and edits files unasked. It is told to ask before merging, publishing, deleting or messaging.",
  defaultsWakes:
    "It wakes at 10:00, 14:00 and 18:00 to check on you, which uses your quota each time; quiet if nothing needs you. Switch this off to skip those daily checks.",
  defaultsQuiet:
    "No daily check-ins at 10:00, 14:00 and 18:00. It still greets you when created and answers when you message it, and both use your quota. Turn check-ins on under Routines in its panel.",
  defaultsKept: "Whether it checks in on you stays as you last set it.",
  defaultsAsks:
    "It starts in Ask first: steps that need permission, such as running a command or changing a file, wait in its chat for you to allow them. Which steps ask is up to the engine; reading usually does not. Change the mode in its chat.",
  asksFirst: "Ask before it acts",
  asksTooOld:
    "Nothing was created: the Rove on this computer is too old to start a bot that asks first. Update Rove there, then try again.",
  asksUnsure:
    "The bot was created, but Rove could not confirm that it asks first. Check the mode under its chat box before you send it anything.",
  checkinsUnsure:
    "The bot is created, but Rove could not confirm its check-ins. See Routines in its panel for what is set.",
  defaultsGithub: "It uses this machine's GitHub account ({account}). Lark and WeChat are off until you connect one.",
  defaultsNoGithub:
    "No GitHub account is signed in here, so it cannot read your pull requests yet. Lark and WeChat are off until you connect one.",
  defaultsChat: "Lark and WeChat are off until you connect one.",
  roleMine: "Your roles",
  roleOther: "More ways to start",
  roleAll: "Show all {count} roles",
  roleFewer: "Show fewer roles",
  roleEdit: "Edit role {name}",
  roleSave: "Save as role…",
  roleSaveTitle: "Save as a role",
  roleEditTitle: "Edit role",
  roleName: "Role name",
  roleFound: "This text is the “{heading}” part of {name}'s SOUL.md.",
  roleNotFound: "Rove found no purpose part in {name}'s SOUL.md, so nothing was copied. Write what this role is for.",
  roleUnread: "Your saved roles could not be read, so none are shown here. Nothing was changed or saved over.",
  roleBlocked:
    "Your saved roles (bots/.roles.json in your Rove home) could not be read, so nothing can be saved now. Nothing was changed or saved over.",
  roleKeeps:
    "Only the name and text above are kept, to start new bots from. Nothing else of {name} is: not its memory, chats, files, connectors, routines or settings. Take out anything that belongs to one project.",
  roleKeepsEdit: "Only this name and text are kept. Bots you already made from this role keep what they have.",
  roleSaved: "Saved the role {name}.",
  roleUpdated: "Updated the role {name}. Bots already made from it are unchanged.",
  roleRemoved: "Removed the role {name}. Bots made from it stay.",
  roleRemove: "Remove role",
  roleRemoveBody: "Remove the role {name}? Bots made from it stay as they are.",
  roleTaken: "You already have a role called {name}.",
  roleCopies:
    "From your role {name}: only its purpose text is copied. This bot starts with its own empty memory, and no chats, connectors or routines from any other bot.",
  roleKeep: "Save as my role",
  roleUpdate: "Update role {name}",
}

export const zh: typeof en = {
  defaults: "创建前先知道",
  defaultsActs: "权限确认默认关闭：运行命令、改文件不逐次问你。规则要求它在合并、发布、删除、给别人发消息前先问。",
  defaultsWakes:
    "每天 10:00、14:00、18:00 自己醒来看有没有事要你处理，每次都会用额度，没事就不出声。关掉开关就不做这三次定时检查。",
  defaultsQuiet:
    "不做每天 10:00、14:00、18:00 的定时检查。创建后它仍会跟你打招呼，你发消息它也会回答，这些都用额度。之后可在它面板的「例行任务」里打开。",
  defaultsKept: "它会不会主动找你，保持你上次的设置。",
  defaultsAsks:
    "以「先问我」模式启动：运行命令、改文件这类需要权限的步骤，先在聊天里等你允许。哪些步骤会问由引擎决定，读文件通常不问。之后可在聊天里换模式。",
  asksFirst: "先问再操作",
  asksTooOld: "没有创建：这台电脑上的 Rove 版本太旧，建不了先问再操作的 Bot。在那台电脑上更新 Rove 后再试。",
  asksUnsure: "Bot 已创建，但没能确认它会先问再操作。给它发消息之前，先看输入框下面的模式。",
  checkinsUnsure: "Bot 已创建，但没能确认它会不会主动找你。到它面板的「例行任务」里看实际设置。",
  defaultsGithub: "可以用这台机器已登录的 GitHub 账号（{account}）。飞书、微信要你接给它才启用。",
  defaultsNoGithub: "这台机器没有登录 GitHub 账号，它暂时读不到你的 PR。飞书、微信要你接给它才启用。",
  defaultsChat: "飞书、微信要你接给它才启用。",
  roleMine: "你的角色",
  roleOther: "其他起点",
  roleAll: "显示全部 {count} 个角色",
  roleFewer: "收起角色",
  roleEdit: "编辑角色「{name}」",
  roleSave: "存为角色…",
  roleSaveTitle: "存为角色",
  roleEditTitle: "编辑角色",
  roleName: "角色名",
  roleFound: "这段文字来自 {name} 的 SOUL.md 里「{heading}」那一节。",
  roleNotFound: "没在 {name} 的 SOUL.md 里找到写用途的那一节，所以什么都没带过来。请在这里写下这个角色的用途。",
  roleUnread: "你保存的角色读不出来，所以这里没有列出。原来的内容没有被改动或覆盖。",
  roleBlocked: "你保存的角色（Rove 目录下的 bots/.roles.json）读不出来，所以现在不能保存。原来的内容没有被改动或覆盖。",
  roleKeeps:
    "只保存上面的名字和文字，用来新建 Bot。{name} 的记忆、聊天、文件、连接器、例行任务和设置都不会带上。属于某个项目的内容请先删掉。",
  roleKeepsEdit: "只保存这个名字和这段文字。已经用这个角色建的 Bot 不受影响。",
  roleSaved: "已存为角色「{name}」。",
  roleUpdated: "已更新角色「{name}」。用它建过的 Bot 没有变化。",
  roleRemoved: "已移除角色「{name}」。用它建的 Bot 都还在。",
  roleRemove: "移除角色",
  roleRemoveBody: "移除角色「{name}」？用它建的 Bot 保持原样。",
  roleTaken: "已经有一个叫「{name}」的角色了。",
  roleCopies:
    "来自你的角色「{name}」：只带上用途这段文字。这只 Bot 的记忆是空的，不带任何其他 Bot 的聊天、连接器和例行任务。",
  roleKeep: "存为我的角色",
  roleUpdate: "更新角色「{name}」",
}
