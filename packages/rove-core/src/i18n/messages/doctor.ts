export const en = {
  notStarted: {
    daemon: "not started yet; Rove starts it when you run it",
    ptyHost: "not started yet; the first session starts it",
    skill: "Rove agent skill not installed yet; Rove asks about it at the first launch",
    next: "Rove has not been started yet. Next: cd into a git repository and run `{command}`.",
  },
  fix: {
    hint: "{count} finding(s) above have a known fix — run `{command}` to review them one by one",
    none: "fix: nothing to fix — no known remediation applies to this report",
    header: "fixes — each one asks before running:",
    willRun: "will run: {command}",
    confirmPrompt: "apply this fix? [y/N] ",
    done: "✓ done",
    failed: "✗ exited with code {code}; inspect the command output above, then rerun rove doctor",
    skipped: "· skipped",
    nonInteractive: "no interactive terminal — nothing was executed; run the commands above yourself",
    manualHeader: "manual steps — doctor prints these but never runs them:",

    daemonRestartWhy: "safe to run: engine sessions live in the separate PTY host and survive a daemon restart",
    daemonStale: "restart the daemon — it is running an older build than this CLI",
    daemonDown: "start the daemon — it is not running",
    hooksDown: "restart the daemon to re-establish the engine hook channel",
    inspectStale: "restart the daemon — it predates the hook-channel check",

    skillInstallWhy: "safe to run: installs skill files only; re-running is idempotent",
    skillMissing: "install the Rove agent skill",
    skillStale: "update the Rove agent skill to the version this build expects",

    spawnHelper: "restore the exec bit on node-pty's spawn-helper — every node-pty PTY spawn fails without it",
    spawnHelperWhy: "safe to run: chmod on two prebuilt binaries; idempotent, and `bun install` does the same",

    resetWhy: "stops the daemon, the PTY host, and every live session — not undoable, so doctor only prints it",
    resetDaemonWedged: "the daemon process is alive but unreachable (wedged)",
    resetPty: "the PTY host process is alive but its socket is unreachable (wedged)",
    ptyStale: "the PTY host is still running an older build than the one you launched",
    resetLegacy: "pre-v0.8 tmux sessions are still holding processes and memory",

    orphans: "{count} process(es) outlived the PTY session that spawned them and are still running",
    orphansWhy:
      "kills processes, which is not undoable — and a task you backgrounded on purpose looks the same; read the list, then run it yourself",

    engineTabs: "engine tabs may hold a stale daemon socket path",
    engineTabsAction: "close and reopen the affected engine tabs in the TUI",
    engineTabsWhy: "kills that tab's live engine session — your call, not doctor's",

    staleInstall: "the install this Rove runs from no longer exists on disk",
    staleInstallAction: "npm install -g @sma1lboy/rove, then relaunch Rove",
    staleInstallWhy: "doctor cannot reinstall Rove over the running process — a human has to, then relaunch",

    humanOnlyWhy: "doctor does not install software or log in to accounts for you",
    git: "git is not on PATH",
    gitInstallTitle: "Install git",
    gitAction: "install git with your OS package manager",
    gitActionMac: "xcode-select --install (Apple's command line tools include git)",
    gitActionWindows: "{command} (or download Git for Windows from https://git-scm.com/download/win)",
    gitActionNixos: "add git to environment.systemPackages in configuration.nix, then run sudo nixos-rebuild switch",
    gitActionImmutable: "{command}, then restart the computer",
    gitActionReadOnly: "add git the way your system's documentation describes: its system files are read-only",
    noEngine: "no usable engine — no engine CLI is both installed and logged in",
    noEngineAction: "install an engine CLI (claude, codex, copilot, or kimi) and log in",
    noEngineLogin: "no usable engine — an engine CLI is installed but not signed in",
    noEngineLoginAction: "run one of the installed engine CLIs ({list}) in a shell and complete its login",
    windowsNode: "Node.js is missing — the Windows PTY host cannot start",
    windowsNodeAction: "{command} (or download Node.js from https://nodejs.org)",
    staleBun: "the Bun running Rove is older than this build supports — terminals will not paint",
    staleBunAction:
      "upgrade Bun (`bun upgrade`, `brew upgrade bun`, or `npm install -g bun@latest`), then relaunch Rove",
  },
}

export const zh: typeof en = {
  notStarted: {
    daemon: "还没启动过；运行 Rove 时会自动启动",
    ptyHost: "还没启动过；开第一个会话时会自动启动",
    skill: "还没安装 Rove agent skill；第一次启动 Rove 时会询问",
    next: "Rove 还没启动过。下一步：cd 到一个 git 仓库，运行 `{command}`。",
  },
  fix: {
    hint: "上面有 {count} 项发现存在已知修法 — 运行 `{command}` 逐条查看",
    none: "fix: 无可修项 — 本次报告没有匹配到已知修法",
    header: "修复项 — 每一条都会先询问再执行：",
    willRun: "将执行：{command}",
    confirmPrompt: "执行这条修复吗？[y/N] ",
    done: "✓ 完成",
    failed: "✗ 退出码 {code}；请检查上方命令输出，再运行 rove doctor",
    skipped: "· 已跳过",
    nonInteractive: "没有交互终端 — 未执行任何命令；请自行运行上面的命令",
    manualHeader: "人工步骤 — doctor 只打印，永远不会替你执行：",

    daemonRestartWhy: "可安全执行：引擎会话在独立的 PTY host 里，daemon 重启后仍然存活",
    daemonStale: "重启 daemon — 它运行的构建比当前 CLI 旧",
    daemonDown: "启动 daemon — 它当前没有在运行",
    hooksDown: "重启 daemon 以重建引擎 hook 通道",
    inspectStale: "重启 daemon — 它的版本早于 hook 通道检查",

    skillInstallWhy: "可安全执行：只写入 skill 文件；重复运行是幂等的",
    skillMissing: "安装 Rove agent skill",
    skillStale: "把 Rove agent skill 更新到当前构建期望的版本",

    spawnHelper: "恢复 node-pty spawn-helper 的可执行位 — 缺了它 node-pty 的每次 PTY 启动都会失败",
    spawnHelperWhy: "可安全执行：只对两个预编译二进制做 chmod；幂等，`bun install` 也会做同样的事",

    resetWhy: "会停掉 daemon、PTY host 和所有活动会话 — 不可撤销，所以 doctor 只打印",
    resetDaemonWedged: "daemon 进程存活但无法连接（卡死）",
    resetPty: "PTY host 进程存活但 socket 无法连接（卡死）",
    ptyStale: "PTY host 仍在跑比你启动的版本更旧的构建",
    resetLegacy: "v0.8 之前的 tmux 会话仍占用进程和内存",

    orphans: "有 {count} 个进程比启动它们的 PTY 会话活得更久，现在还在运行",
    orphansWhy: "会杀进程，不可撤销 — 而且你故意放后台的任务看起来一模一样；先看清单，再自己执行",

    engineTabs: "引擎 tab 可能持有过期的 daemon socket 路径",
    engineTabsAction: "在 TUI 里关闭并重开受影响的引擎 tab",
    engineTabsWhy: "会杀掉该 tab 的活动引擎会话 — 由你决定，doctor 不代劳",

    staleInstall: "当前 Rove 所在的安装已从磁盘删除",
    staleInstallAction: "npm install -g @sma1lboy/rove，然后重新启动 Rove",
    staleInstallWhy: "doctor 无法在运行中的进程上重装 Rove — 需要人工重装后重新启动",

    humanOnlyWhy: "doctor 不会替你安装软件或登录账号",
    git: "PATH 上找不到 git",
    gitInstallTitle: "安装 git",
    gitAction: "用你的系统包管理器安装 git",
    gitActionMac: "xcode-select --install（Apple 的命令行工具里带 git）",
    gitActionWindows: "{command}（或从 https://git-scm.com/download/win 下载 Git for Windows）",
    gitActionNixos: "在 configuration.nix 的 environment.systemPackages 里加上 git，再运行 sudo nixos-rebuild switch",
    gitActionImmutable: "{command}，然后重启电脑",
    gitActionReadOnly: "这个系统的系统文件是只读的，请按它的官方文档安装 git",
    noEngine: "没有可用引擎 — 没有任何引擎 CLI 同时满足已安装且已登录",
    noEngineAction: "安装任一引擎 CLI（claude、codex、copilot 或 kimi）并登录",
    noEngineLogin: "没有可用引擎 — 引擎 CLI 已安装，但没有登录",
    noEngineLoginAction: "在 shell 里运行已安装的引擎 CLI（{list}）之一并完成登录",
    windowsNode: "缺少 Node.js — Windows PTY host 无法启动",
    windowsNodeAction: "{command}（或从 https://nodejs.org 下载 Node.js）",
    staleBun: "运行 Rove 的 Bun 版本低于本构建的要求 — 终端不会有任何输出",
    staleBunAction: "升级 Bun（`bun upgrade` / `brew upgrade bun` / `npm install -g bun@latest`），然后重新启动 Rove",
  },
}
