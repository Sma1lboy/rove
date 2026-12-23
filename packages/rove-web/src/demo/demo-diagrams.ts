const on = new URLSearchParams(globalThis.location?.search ?? "").has("diagram")

const FLOW = `flowchart TD
  open[打开分享链接] --> token{令牌还有效吗?}
  token -->|有效| read[(读取会话)]
  token -->|过期| ask[Ask the owner again]
  read --> show[Show the chat]
  ask --> token`

const CALLS = `sequenceDiagram
  participant P as Phone
  participant B as Bridge
  P->>B: file.part (0 – 1 MB)
  B-->>P: bytes, version
  Note over P,B: a changed version starts over`

const fence = (source: string): string => `\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`

export const demoReplyDiagrams = (turn: number, total: number): string =>
  on && turn === total
    ? `\n\nHow a shared link opens:${fence(FLOW)}\nAnd how a large file is read:${fence(CALLS)}\nThis one has a mistake in it:${fence("flowchart LR\n  a -->")}`
    : ""
