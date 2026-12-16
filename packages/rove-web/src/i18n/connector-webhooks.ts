export const webhooksEn = {
  hookTitle: "Webhook",
  hookReceives: "Receives",
  hookMode: { token: "Encrypted", json: "JSON", github: "GitHub" },
  hookModeNote: {
    token: "A token: senders encrypt with the token and key you copy next, so the relay cannot read them.",
    json: "A private link: whoever has it can post JSON here, and the relay sees each request.",
    github:
      "A signature: only deliveries GitHub signs with a Rove-made secret get in, and the relay sees each request.",
  },
  hookState: { off: "Off", json: "JSON link", github: "GitHub, signed" },
  hookOn: "Turn on",
  hookOnTitle: "Webhook for {name}",
  hookRotate: "New URL",
  hookRotateBody: "The old URL stops working at once; a GitHub channel gets a new secret too.",
  hookOff: "Turn off",
  hookOffBody: "Requests to this URL are refused from now on; its tokens keep working.",
  hookMadeTitle: "Webhook for {name}",
  hookMadeJson: "This URL is the only credential and shows only now: whoever holds it can post to this channel.",
  hookMadeGithub: "The URL and secret show only now; Rove made the secret, so paste it as is.",
  hookUrl: "Payload URL",
  hookSecret: "Secret",
  hookHowJson:
    "POST application/json, up to 1 MiB; 202 means handed over, and an event that timed out may still land, so sending it again can make a duplicate.",
  hookHowGithub:
    "In GitHub: Settings → Webhooks → Add webhook, Content type application/json; a ping only answers, and a redelivery of a delivery already handed over is skipped.",
  hookLimits:
    "Not end-to-end encrypted: the relay sees these requests. An event goes where this channel's messages go, but never starts an agent.",
  hookBindRisk: "Whoever holds the URL can make this bot use its tools and spend its quota.",
  hookUnsupported: "The running Rove cannot take webhooks yet; restart it and try again.",
  hookNeverAgent: "Webhook events are only shown here; they never start an agent.",
  hookHandingOff: "Being handed over",
}

export const webhooksZh: typeof webhooksEn = {
  hookTitle: "Webhook",
  hookReceives: "接收方式",
  hookMode: { token: "加密", json: "JSON", github: "GitHub" },
  hookModeNote: {
    token: "令牌：发送方用下一步复制的 token 和公钥加密，中继读不到内容。",
    json: "私有链接：拿到它的人都能往这里 POST JSON，中继能看到每个请求。",
    github: "签名：只有 GitHub 用 Rove 生成的 secret 签名的投递能进来，中继能看到每个请求。",
  },
  hookState: { off: "未开启", json: "JSON 链接", github: "GitHub，已签名" },
  hookOn: "开启",
  hookOnTitle: "{name} 的 webhook",
  hookRotate: "换新链接",
  hookRotateBody: "旧链接立即失效；GitHub 渠道的 secret 也一起换新。",
  hookOff: "关闭",
  hookOffBody: "之后发到这个链接的请求都会被拒绝，token 照常可用。",
  hookMadeTitle: "{name} 的 webhook",
  hookMadeJson: "这个链接就是唯一凭证，只在这里显示一次：拿到它的人都能往这个渠道发消息。",
  hookMadeGithub: "链接和 secret 只在这里显示一次；secret 是 Rove 生成的，原样粘贴即可。",
  hookUrl: "Payload URL",
  hookSecret: "Secret",
  hookHowJson: "POST application/json，最大 1 MiB；202 表示已转交。超时的事件之后仍可能送到，再发一次可能重复。",
  hookHowGithub:
    "在 GitHub：Settings → Webhooks → Add webhook，Content type 选 application/json；ping 只应答，已转交过的同一 delivery 重新投递会被跳过。",
  hookLimits: "不是端到端加密：中继能看到这些请求。事件去往这个渠道的消息去处，但不会启动 agent。",
  hookBindRisk: "拿到这个链接的人能让这个 bot 用它的工具干活、消耗它的额度。",
  hookUnsupported: "正在运行的 Rove 还不支持 webhook，重启后再试。",
  hookNeverAgent: "webhook 事件在这里只展示，不会启动 agent。",
  hookHandingOff: "正在转交",
}
