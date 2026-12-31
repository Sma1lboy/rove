export const en = {
  setUp: {
    settings: {
      groups: { agents: "Agents and tools" },
      sections: { engines: "Agents" },
      engines: {
        enabled: "Offer {name} when picking an agent",
        default: "Make {name} the default agent",
        remove: "Remove agent",
        profilesNone: "None. A profile keeps its own sign-in, apart from this agent's.",
        hint: "Switch an agent off to hide it from the picker.",
        orderHint: "Drag agents into the order you want them offered in.",
        detail: {
          programMissing: "{binary} is not on PATH. Install the agent's CLI, or point its launch command at it.",
          signedOut: "Not signed in. Sign in with the agent's own CLI.",
          signInUnknown: "Rove can't see whether this agent is signed in.",
          hooksOutdated: "Hooks are outdated; reinstall them under Agent integrations.",
          hooksMissing: "Hooks not installed; install them under Agent integrations.",
          hooksAwaitEngine: "Rove's hooks can be installed once the agent is.",
          hooksUnsupported: "This agent has no hooks for Rove to install.",
          skillOutdated: "From an older Rove; reinstall it under Rove agent skill.",
          skillMissing: "Not installed; install it under Rove agent skill.",
        },
        skill: {
          title: "Rove agent skill",
          hint: "Lets agents start, read and message other sessions.",
          noEngines: "No agent here takes the skill",
        },
        integrations: { title: "Agent integrations", noEngines: "No agent is installed" },
        permissionBypassHint:
          "Starts agents with their skip-permissions flag, unless your launch command already picks a mode.",
      },
    },
    bots: { endpointKeyHint: "A running bot picks up a change the next time its agent starts." },
  },
}

export const zh: typeof en = {
  setUp: {
    settings: {
      groups: { agents: "编程 agent 与工具" },
      sections: { engines: "编程 agent" },
      engines: {
        enabled: "选 agent 时列出 {name}",
        default: "把 {name} 设为默认 agent",
        remove: "移除 agent",
        profilesNone: "还没有。配置档有自己的登录，和这个 agent 的默认登录分开。",
        hint: "关掉某个 agent，选 agent 时就不再列出它。",
        orderHint: "拖动可以调整顺序，选 agent 时按这个顺序列出。",
        detail: {
          programMissing: "{binary} 不在 PATH 上。请安装 agent 的命令行，或把启动命令指向它。",
          signedOut: "未登录。请用 agent 自己的命令行登录。",
          signInUnknown: "Rove 无法得知这个 agent 是否已登录。",
          hooksOutdated: "钩子版本过旧，请在「接入 agent」里重新安装。",
          hooksMissing: "钩子未安装，请在「接入 agent」里安装。",
          hooksAwaitEngine: "装好 agent 后才能装 Rove 的钩子。",
          hooksUnsupported: "这个 agent 没有可供 Rove 安装的钩子。",
          skillOutdated: "来自旧版 Rove；请在「Rove agent 技能」里重新安装。",
          skillMissing: "未安装；请在「Rove agent 技能」里安装。",
        },
        skill: {
          title: "Rove agent 技能",
          hint: "让 agent 自己开会话、读其他会话、给它们发消息。",
          noEngines: "这台机器上没有能装技能的 agent",
        },
        integrations: { title: "接入 agent", noEngines: "还没有安装 agent" },
        permissionBypassHint: "启动 agent 时带上跳过权限确认的参数，启动命令里已选权限模式的除外。",
      },
    },
    bots: { endpointKeyHint: "正在运行的 Bot 要等它的 agent 下次启动才会用上改动。" },
  },
}
