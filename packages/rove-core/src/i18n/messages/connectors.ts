export const en = {
  title: "Chat apps",
  hint: "Whether messages from each chat app reach Rove right now.",
  notSetUp: "Not set up. Run {command} in a terminal.",
  app: {
    lark: "Lark",
    weixin: "WeChat",
  },
  state: {
    starting: "Connecting…",
    receiving: "Receiving messages",
    down: "Not receiving messages",
  },
  fix: {
    keychain:
      "Run lark-cli config keychain-downgrade once in Terminal: lark-cli can't read its key from the macOS keychain.",
    signedOut: "The {app} sign-in no longer works: run {command} in a terminal to sign in again.",
    missing: "lark-cli isn't installed, or Rove can't find it: run npm i -g @larksuite/cli.",
    network: "Rove can't reach {app}: check this computer's network, and it reconnects on its own.",
    refused: "{app} is refusing the connection for now, and Rove keeps trying.",
    stopping: "The {app} connection keeps closing; Rove keeps trying, and daemon.log in Rove's folder has the details.",
    daemon: "Rove's background service isn't answering: run rove daemon restart.",
  },
}

export const zh: typeof en = {
  title: "聊天软件",
  hint: "各个聊天软件的消息现在能不能送到 Rove。",
  notSetUp: "还没设置。在终端运行 {command}。",
  app: {
    lark: "飞书",
    weixin: "微信",
  },
  state: {
    starting: "正在连接…",
    receiving: "正在收消息",
    down: "没在收消息",
  },
  fix: {
    keychain: "在终端运行一次 lark-cli config keychain-downgrade：lark-cli 读不到 macOS 钥匙串里的密钥。",
    signedOut: "{app}的登录已经失效，在终端运行 {command} 重新登录。",
    missing: "没装 lark-cli，或者 Rove 找不到它，在终端运行 npm i -g @larksuite/cli。",
    network: "Rove 连不上{app}，检查这台电脑的网络，恢复后会自动重连。",
    refused: "{app}暂时拒绝了连接，Rove 会继续重试。",
    stopping: "和{app}的连接总是断开，Rove 会继续重试，详情在 Rove 目录的 daemon.log 里。",
    daemon: "Rove 的后台服务没有回应，在终端运行 rove daemon restart。",
  },
}
