export const en = {
  retryHint: "Correct the field above, then choose Create again.",
  title: "New session",
  legend: "{enter} · tab fields · ctrl+[ ] mode · ctrl+e engine · ctrl+v attach · esc cancel",
  enterCreate: "enter create",
  hero: "Pick a workspace and an engine, then describe the task. It starts with your first message.",
  chipWorktree: "Worktree",
  chipProject: "Workspace",
  noFolder: "No folder",
  profileDefault: "Default sign-in",
  plainFolder: "Not a git repository: the session runs in the folder itself, with no worktree or branch",
  chooseFolder: "Choose folder",
  enterNext: "enter next field",
  enterSelect: "enter select",

  tabs: {
    existing: "For Existing",
    clone: "For New Repo",
    adopt: "Adopt Worktree",
  },

  field: {
    mode: "MODE",
    tier: "DEPTH",
    engine: "ENGINE",
    effort: "EFFORT",
    profile: "PROFILE",
    repo: "REPO",
    openFolder: "OPEN FOLDER",
    fromBranch: "FROM BRANCH",
    prompt: "FIRST MESSAGE",
    extras: "ALSO INCLUDE",
    gitUrl: "GIT URL",
    parentDir: "PARENT DIR",
    folderName: "FOLDER NAME",
    baseBranch: "BASE BRANCH",
    adoptFilter: "FILTER (PATH GLOB)",
    opens: "OPENS",
  },

  intent: {
    task: "a new session worktree",
    project: "the workspace itself",
  },

  placeholder: {
    folderName: "auto from url",
    adoptFilter: "* — type e.g. feature-* to narrow",
    prompt: "Describe a task or ask a question (optional)",
    searchFolders: "Search folders...",
    filterFolders: "Paste a path or filter folders...",
  },

  hint: {
    modeCycle: "ctrl+[ ]",
    engineCycle: "ctrl+e",
    remembered: "(remembered — next clone defaults to this dir)",
    currentDir: "(current dir)",
    noBranchesFound: "(no local branches found — typed text will be used as ref)",
    noMatchBranch: "(no match — typed text will be used as ref)",
    scanningWorktrees: "scanning worktrees…",
    extrasNone: "(none — enter picks a repo; the first is the primary)",
    extrasPicked: "{count} more repo(s) in this session",
  },

  picker: {
    moreAbove: "↑ {count} more",
    moreBelow: "↓ {count} more",
    recent: "Recent",
    openFolder: "+ Open folder…",
    parentFolder: "parent",
    gitBadge: "git",
    useFolder: 'Use "{name}"',
    backToFolders: "← Back",
    noFolders: "No subfolders",
    browseHint: "h/← back · l/→ open · enter select · esc return",
  },

  scroll: {
    moreAbove: "↑ {count} more rows",
    moreBelow: "↓ {count} more rows",
  },

  open: {
    failed: "Couldn't open the workspace: {error}",
  },

  adopt: {
    repoLine: "repo: {path}",
    repoNone: "(none)",
    noUnlinked: "no unlinked worktrees — every git worktree here is already a session",
    noMatch: "no worktrees match the filter",
    hintSelected: "{count} selected · enter toggles · ctrl+a all · Create imports",
    hintDefault: "enter toggles · ctrl+a all · Create imports the highlighted row",
    summaryAll: "Adopted {count} worktree(s)",
    summaryPartial: "Adopted {done}/{total} worktrees — the rest failed (see log)",
    summaryNone: "Couldn't adopt any worktree: {error}",
  },

  clone: {
    progressFallback: "Cloning…",
    progressInto: "Cloning into {target}…",
  },

  button: {
    create: "Create",
    cloning: "Cloning…",
  },

  error: {
    gitUrlRequired: "git URL is required",
    gitUrlInvalid: "does not look like a git URL: {url}",
    folderRequired: "folder name is required",
    folderHasSeparator: "folder name cannot contain path separators",
    parentRequired: "parent directory is required",
    parentNotFound: "parent directory does not exist: {path}",
    parentNotDir: "not a directory: {path}",
    targetExists: "target already exists: {path}",
    cloneFailed: "git clone failed: {error}",
    noAdoptable: "no adoptable worktrees to import",
    repoAmbiguous: "more than one saved repo is named {name} — pick the one you mean from the list",
    tierUnavailable:
      "{tier} points at engine {engine}, which is not available here — retarget it in Settings → Auto routing",
  },
}

export const zh: typeof en = {
  retryHint: "请修正上方字段，然后再次选择创建。",
  title: "新建会话",
  legend: "{enter} · tab 切字段 · ctrl+[ ] 切模式 · ctrl+e 引擎 · ctrl+v 附件 · esc 取消",
  enterCreate: "enter 创建",
  hero: "选好工作区和引擎，再描述任务。会话从你的第一条消息开始。",
  chipWorktree: "工作树",
  chipProject: "工作区",
  noFolder: "无文件夹",
  profileDefault: "默认登录",
  plainFolder: "不是 git 仓库：会话直接在这个文件夹里运行，没有 worktree 和分支",
  chooseFolder: "选择文件夹",
  enterNext: "enter 下一个字段",
  enterSelect: "enter 选中",

  tabs: {
    existing: "已有仓库",
    clone: "克隆新仓库",
    adopt: "接管 Worktree",
  },

  field: {
    mode: "模式",
    tier: "深度",
    engine: "引擎",
    effort: "推理强度",
    profile: "配置档",
    repo: "仓库",
    openFolder: "打开文件夹",
    fromBranch: "基准分支",
    prompt: "第一条消息",
    extras: "同时包含",
    gitUrl: "git 地址",
    parentDir: "父目录",
    folderName: "文件夹名",
    baseBranch: "基准分支",
    adoptFilter: "过滤（路径 glob）",
    opens: "打开",
  },

  intent: {
    task: "新建会话 worktree",
    project: "工作区本身",
  },

  placeholder: {
    folderName: "自动从地址推导",
    adoptFilter: "* — 输入如 feature-* 来缩小范围",
    prompt: "描述一个任务，或提个问题（可选）",
    searchFolders: "搜索文件夹…",
    filterFolders: "粘贴路径或过滤文件夹…",
  },

  hint: {
    modeCycle: "ctrl+[ ]",
    engineCycle: "ctrl+e",
    remembered: "（已记住 — 下次克隆默认使用此目录）",
    currentDir: "（当前目录）",
    noBranchesFound: "（未找到本地分支 — 将直接使用输入文本作为 ref）",
    noMatchBranch: "（无匹配 — 将直接使用输入文本作为 ref）",
    scanningWorktrees: "正在扫描 worktree…",
    extrasNone: "（未选 — 回车选一个仓库，第一个是主仓库）",
    extrasPicked: "会话里另含 {count} 个仓库",
  },

  picker: {
    moreAbove: "↑ 还有 {count} 项",
    moreBelow: "↓ 还有 {count} 项",
    recent: "最近使用",
    openFolder: "+ 打开文件夹…",
    parentFolder: "上级目录",
    gitBadge: "git",
    useFolder: "使用「{name}」",
    backToFolders: "← 返回",
    noFolders: "没有子文件夹",
    browseHint: "h/← 后退 · l/→ 进入 · enter 确定 · esc 返回",
  },

  scroll: {
    moreAbove: "↑ 上方还有 {count} 行",
    moreBelow: "↓ 下方还有 {count} 行",
  },

  open: {
    failed: "无法打开工作区：{error}",
  },

  adopt: {
    repoLine: "仓库：{path}",
    repoNone: "（无）",
    noUnlinked: "没有未关联的 worktree — 此仓库所有 git worktree 均已是会话",
    noMatch: "没有 worktree 匹配此过滤条件",
    hintSelected: "已选 {count} 项 · enter 切换选中 · ctrl+a 全选 · 创建 导入",
    hintDefault: "enter 切换选中 · ctrl+a 全选 · 创建 将导入高亮行",
    summaryAll: "已接管 {count} 个 worktree",
    summaryPartial: "已接管 {done}/{total} 个 worktree — 其余失败（详见日志）",
    summaryNone: "没有 worktree 接管成功：{error}",
  },

  clone: {
    progressFallback: "克隆中…",
    progressInto: "正在克隆到 {target}…",
  },

  button: {
    create: "创建",
    cloning: "克隆中…",
  },

  error: {
    gitUrlRequired: "git 地址不能为空",
    gitUrlInvalid: "不像是有效的 git 地址：{url}",
    folderRequired: "文件夹名不能为空",
    folderHasSeparator: "文件夹名不能包含路径分隔符",
    parentRequired: "父目录不能为空",
    parentNotFound: "父目录不存在：{path}",
    parentNotDir: "不是目录：{path}",
    targetExists: "目标路径已存在：{path}",
    cloneFailed: "git clone 失败：{error}",
    noAdoptable: "没有可接管的 worktree",
    repoAmbiguous: "有多个已保存仓库都叫 {name} — 请从列表中选择你要的那个",
    tierUnavailable: "{tier} 指向的引擎 {engine} 在这台机器上不可用——去 设置 → 自动路由 重新指定",
  },
}
