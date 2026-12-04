export const en = {
  mods: {
    manage: {
      installLabel: "Install from GitHub",
      installHint: "A repository with a rove-plugin.toml, or a folder in one: owner/repo/folder.",
      install: "Install",
      installTitle: "Install {spec}?",
      installBody:
        "Rove clones the repository and runs the build commands its manifest declares. They run as you, with your environment, and nothing is sandboxed. To read those commands first, install it from Settings → Marketplace in the terminal.",
      removeTitle: "Remove {name}",
      remove: "Remove",
      removeLinked: "Rove forgets this mod. Its folder stays where it is.",
      removeInstalled: "Rove forgets this mod and deletes the copy it downloaded. Its settings and saved data stay.",
      unreadable: "Rove cannot read this mod's rove-plugin.toml.",
      tabInstalled: "Installed",
      tabMarket: "Market",
      installed: "Installed",
      byRove: "by Rove",
      offline: "GitHub search is unreachable, so only Rove's own mods are listed.",
    },
  },
}

export const zh: typeof en = {
  mods: {
    manage: {
      installLabel: "从 GitHub 安装",
      installHint: "带 rove-plugin.toml 的仓库，或仓库里的一个目录：owner/repo/目录。",
      install: "安装",
      installTitle: "安装 {spec}？",
      installBody:
        "Rove 会克隆这个仓库，并运行它的清单里声明的构建命令。这些命令以你的身份、带着你的环境运行，没有沙箱。想先看这些命令，就在终端的 设置 → 模组市场 里安装。",
      removeTitle: "移除 {name}",
      remove: "移除",
      removeLinked: "Rove 不再加载这个模组，它的目录原样保留。",
      removeInstalled: "Rove 不再加载这个模组，并删掉下载的那份副本。它的设置和保存的数据会保留。",
      unreadable: "Rove 读不了这个模组的 rove-plugin.toml。",
      tabInstalled: "已安装",
      tabMarket: "市场",
      installed: "已安装",
      byRove: "Rove 官方",
      offline: "连不上 GitHub 搜索，只列出了 Rove 官方的模组。",
    },
  },
}
