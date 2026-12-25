export const en = {
  cancel: "Cancel",
  close: "Close",
  failureHint: "Run `{command}` for diagnosis and next steps.",
  toastFailureHint: "Next: run rove doctor",
  hiddenCharsRemoved: "Hidden characters removed: {count}",
  loading: "Loading…",
  create: "create",
  confirm: "Confirm",
  previewClosed: "This preview is closed. Open it again from the Browser panel in Rove.",
  paneCrash: {
    title: "This pane crashed",
    hint: "The error was logged to client.log. Retry, or restart Rove if it keeps happening.",
    regionTitle: "The {region} hit an error",
    regionHint:
      "The rest of Rove keeps working. Retry below; if it persists, inspect client.log and run `rove doctor`.",
    retry: "[ retry ]",
    region: {
      sidebar: "session list",
      workspace: "workspace",
      files: "file tree",
      page: "page",
    },
  },
  rename: {
    defaultTitle: "Rename session",
    defaultFieldLabel: "TITLE",
    footerHint: "enter {submitLabel} · esc cancel",
    defaultSubmitLabel: "rename",
  },
  prompt: {
    fieldLabel: "input",
    submitLabel: "submit",
  },
}

export const zh: typeof en = {
  cancel: "取消",
  close: "关闭",
  failureHint: "运行 `{command}` 查看诊断和后续步骤。",
  toastFailureHint: "下一步：运行 rove doctor",
  hiddenCharsRemoved: "已移除粘贴中的隐藏字符（{count} 个）",
  loading: "加载中…",
  create: "创建",
  confirm: "确认",
  previewClosed: "这个预览已经关闭。请在 Rove 的浏览器面板里重新打开。",
  paneCrash: {
    title: "此面板已崩溃",
    hint: "错误已记录到 client.log。可重试；若反复出现请重启 Rove。",
    regionTitle: "{region}出错了",
    regionHint: "Rove 的其余部分仍可正常使用。请在下方重试；若问题持续，请查看 client.log 并运行 `rove doctor`。",
    retry: "[ 重试 ]",
    region: {
      sidebar: "会话列表",
      workspace: "工作区",
      files: "文件树",
      page: "页面",
    },
  },
  rename: {
    defaultTitle: "重命名会话",
    defaultFieldLabel: "名称",
    footerHint: "enter {submitLabel} · esc 取消",
    defaultSubmitLabel: "重命名",
  },
  prompt: {
    fieldLabel: "输入",
    submitLabel: "提交",
  },
}
