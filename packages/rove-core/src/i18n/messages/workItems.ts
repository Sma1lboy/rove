export const en = {
  title: "ISSUES",
  noRepo: "no workspace",
  empty: "No open issues.",
  assignedFilter: "assigned to me",
  starting: "Starting work on #{number}…",
  startedNoEngine: "Created {title}, but its engine did not start.",
  linkedChip: "→ {title}",
  openingLinked: "Opening {title}…",
  startFailed: "Couldn't start work on #{number}: {error}",
  errorHint: {
    noRemote: "Add a GitHub remote (`git remote add origin <url>`) and try again · q/esc close",
    ghMissing: "Install the `gh` CLI and authenticate · q/esc close",
    auth: "Run `gh auth login` · q/esc close",
    fallback: "{message} · q/esc close",
  },
}

export const zh: typeof en = {
  title: "议题",
  noRepo: "无工作区",
  empty: "没有开放的议题。",
  assignedFilter: "分配给我的",
  starting: "正在开始处理 #{number}…",
  startedNoEngine: "已创建 {title}，但引擎没有启动。",
  linkedChip: "→ {title}",
  openingLinked: "正在打开 {title}…",
  startFailed: "开始处理 #{number} 失败：{error}",
  errorHint: {
    noRemote: "添加 GitHub remote（`git remote add origin <url>`）后重试 · q/esc 关闭",
    ghMissing: "安装 `gh` CLI 并登录 · q/esc 关闭",
    auth: "执行 `gh auth login` · q/esc 关闭",
    fallback: "{message} · q/esc 关闭",
  },
}
