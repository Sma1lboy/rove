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
          reporting: "What it is doing",
          hooksUnsupported: "This agent doesn't tell Rove what it is doing.",
        },
        setUp: {
          out: "Taken out. Rove doesn't see what this agent is doing, and the agent doesn't know how to use Rove.",
          waiting: "Not set up yet. Rove does it by itself once this agent has been used.",
          searchHint: "Rove adds them to each agent by itself. Take them out of one agent, or out of all of them here.",
        },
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
          reporting: "它在做什么",
          hooksUnsupported: "这个 agent 不会告诉 Rove 自己在做什么。",
        },
        setUp: {
          out: "已移除。Rove 看不到这个 agent 在做什么，它也不会用 Rove。",
          waiting: "还没接入。这个 agent 用过一次后，Rove 会自己接好。",
          searchHint: "Rove 会自己装进每个 agent。可以从某一个里移除，也可以在这里全部移除。",
        },
        permissionBypassHint: "启动 agent 时带上跳过权限确认的参数，启动命令里已选权限模式的除外。",
      },
    },
    bots: { endpointKeyHint: "正在运行的 Bot 要等它的 agent 下次启动才会用上改动。" },
  },
}
