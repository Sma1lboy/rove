// Generated from packages/rove-client/src/keys/keybindings-*.ts and packages/rove-core/src/i18n/messages/keys.ts. Do not edit by hand.

package keys

type Scope string

const (
	ScopeGlobal    Scope = "global"
	ScopeSidebar   Scope = "sidebar"
	ScopeWorkspace Scope = "workspace"
	ScopeFiles     Scope = "files"
	ScopeInbox     Scope = "inbox"
	ScopeTerminal  Scope = "terminal"
)

type Binding struct {
	ID                 string
	Scope              Scope
	Keys               []string
	PrefixKeys         []string
	Category           string
	DescEN             string
	DescZH             string
	Hint               string
	BareKeys           bool
	YieldToPassthrough bool
	Presentation       string
}

var DefaultBindings = []Binding{
	{ID: "palette.open", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"/"}, Category: "Global", DescEN: "Search commands", DescZH: "搜索命令", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "help.open", Scope: ScopeGlobal, Keys: []string{"f1"}, PrefixKeys: []string{}, Category: "Global", DescEN: "Show keybindings help", DescZH: "显示快捷键帮助", Hint: "F1", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "task.new", Scope: ScopeSidebar, Keys: []string{"n"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "New session", DescZH: "新建会话", Hint: "n", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "task.new.global", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"n", "t"}, Category: "Global", DescEN: "New session", DescZH: "新建会话", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "task.openEditor", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"o"}, Category: "Global", DescEN: "Open active session directory in editor", DescZH: "在编辑器中打开当前会话的目录", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "task.moveMode", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"m"}, Category: "Global", DescEN: "Reorder sidebar rows — then j/k (tab, session, or workspace)", DescZH: "调整侧边栏行顺序——然后 j/k（tab / 会话 / 工作区）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "settings.open", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{","}, Category: "Global", DescEN: "Open settings", DescZH: "打开设置", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "app.refresh", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"r"}, Category: "Global", DescEN: "Refresh Rove onto the installed build (after an update)", DescZH: "让 Rove 刷新到已安装的版本（更新之后）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "settings.open.sidebar", Scope: ScopeSidebar, Keys: []string{"s"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Open settings", DescZH: "打开设置", Hint: "s", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "worktrees.open.sidebar", Scope: ScopeSidebar, Keys: []string{"x"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Open worktrees", DescZH: "打开 worktrees", Hint: "x", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "kanban.open", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"1"}, Category: "Global", DescEN: "Open kanban (issues board)", DescZH: "打开看板（issues）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "automations.open", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"2"}, Category: "Global", DescEN: "Open routines (scheduled tasks)", DescZH: "打开例行任务（定时任务）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "workItems.open", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"3"}, Category: "Global", DescEN: "Open GitHub issues (external tracker)", DescZH: "打开 GitHub issues（外部跟踪器）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "app.quit", Scope: ScopeSidebar, Keys: []string{"q", "ctrl+q"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Quit (with confirm)", DescZH: "退出（需确认）", Hint: "q", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "focus.sidebar", Scope: ScopeWorkspace, Keys: []string{"ctrl+q"}, PrefixKeys: []string{"q"}, Category: "Workspace", DescEN: "Back to sidebar (sessions)", DescZH: "返回侧边栏（会话列表）", Hint: "ctrl+q", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "focus.previous", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"h"}, Category: "Navigation", DescEN: "Focus previous pane (files → workspace → sidebar)", DescZH: "聚焦上一个面板（文件 → 工作区 → 侧边栏）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "focus.next", Scope: ScopeGlobal, Keys: []string{"f4"}, PrefixKeys: []string{"l"}, Category: "Navigation", DescEN: "Focus next pane (sidebar → workspace → files)", DescZH: "聚焦下一个面板（侧边栏 → 工作区 → 文件）", Hint: "f4", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "attention.next", Scope: ScopeGlobal, Keys: []string{"f7"}, PrefixKeys: []string{}, Category: "Navigation", DescEN: "Jump to the next Inbox item", DescZH: "跳到下一个收件箱条目", Hint: "f7", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "task.previous", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"tab"}, Category: "Navigation", DescEN: "Back to the previous session", DescZH: "回到上一个会话", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "workspace.filesToggle", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"z"}, Category: "Navigation", DescEN: "Show or hide Files", DescZH: "显示或收起文件栏", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "view.redraw", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"r"}, Category: "Global", DescEN: "Redraw the screen", DescZH: "重绘屏幕", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.nav", Scope: ScopeSidebar, Keys: []string{"j", "k", "down", "up"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Move cursor up/down", DescZH: "上下移动光标", Hint: "j/k", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.select", Scope: ScopeSidebar, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Open the selected session", DescZH: "打开选中的会话", Hint: "enter", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.tree.open", Scope: ScopeSidebar, Keys: []string{"l", "space"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Open the row under the cursor", DescZH: "打开光标所在行", Hint: "l", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.goto", Scope: ScopeSidebar, Keys: []string{"g", "shift+g"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Top / bottom of list (gg or shift-G)", DescZH: "跳到列表顶部 / 底部（gg 或 shift-G）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.rename", Scope: ScopeSidebar, Keys: []string{"r"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Rename session", DescZH: "重命名会话", Hint: "r", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.localMerge", Scope: ScopeSidebar, Keys: []string{"shift+m"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Reorder row — Shift+M, then j/k (tab, session, or workspace)", DescZH: "调整当前行顺序——Shift+M，然后 j/k（tab / 会话 / 工作区）", Hint: "M", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.pin", Scope: ScopeSidebar, Keys: []string{"shift+p"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Pin / unpin session at top (Shift+P)", DescZH: "置顶 / 取消置顶会话（Shift+P）", Hint: "P", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.sort", Scope: ScopeSidebar, Keys: []string{"t"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Cycle session sort (manual → newest → attention → name)", DescZH: "切换会话排序方式（手动 → 最新 → 关注 → 名称）", Hint: "t", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.delete", Scope: ScopeSidebar, Keys: []string{"d"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Remove session (with confirm)", DescZH: "移除会话（需确认）", Hint: "d", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.search.enter", Scope: ScopeSidebar, Keys: []string{"/"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Search sessions (fuzzy filter)", DescZH: "搜索会话（模糊过滤）", Hint: "/", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.search.nav", Scope: ScopeSidebar, Keys: []string{"down", "up"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Move highlight in search results", DescZH: "在搜索结果中移动高亮", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.search.submit", Scope: ScopeSidebar, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Select search match and exit search", DescZH: "选中搜索匹配项并退出搜索", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "sidebar.search.cancel", Scope: ScopeSidebar, Keys: []string{"escape"}, PrefixKeys: []string{}, Category: "Sidebar", DescEN: "Cancel search (restore prior selection)", DescZH: "取消搜索（恢复之前的选中项）", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "tasks.openWorktree", Scope: ScopeSidebar, Keys: []string{"o"}, PrefixKeys: []string{}, Category: "Tasks pane", DescEN: "Open selected session directory in your editor", DescZH: "在编辑器中打开选中会话的目录", Hint: "o", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "tasks.renameBranch", Scope: ScopeSidebar, Keys: []string{"b"}, PrefixKeys: []string{}, Category: "Tasks pane", DescEN: "Rename the selected session's git branch", DescZH: "重命名选中会话的 git 分支", Hint: "b", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "tasks.cycleEngine", Scope: ScopeSidebar, Keys: []string{"v"}, PrefixKeys: []string{}, Category: "Tasks pane", DescEN: "Cycle engine vendor — applies on reopen", DescZH: "循环切换引擎厂商——重新打开后生效", Hint: "v", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "tasks.update", Scope: ScopeSidebar, Keys: []string{"u"}, PrefixKeys: []string{}, Category: "Tasks pane", DescEN: "Open the update page (when a new version is available)", DescZH: "打开更新页面（有新版本时）", Hint: "u", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "tasks.focusEngine", Scope: ScopeSidebar, Keys: []string{"right"}, PrefixKeys: []string{}, Category: "Tasks pane", DescEN: "Focus the engine pane of the current window", DescZH: "聚焦当前窗口的引擎面板", Hint: "→", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "chat.tab.new", Scope: ScopeWorkspace, Keys: []string{"ctrl+t"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "New session", DescZH: "新建会话", Hint: "ctrl+t", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "chat.tab.fork", Scope: ScopeWorkspace, Keys: []string{}, PrefixKeys: []string{"c"}, Category: "Workspace", DescEN: "Continue this chat in a new child session (same directory, keeps the conversation)", DescZH: "把当前对话接到新子会话（同一目录，带上已有对话）", Hint: "ctrl+a c", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "chat.fork.new", Scope: ScopeWorkspace, Keys: []string{}, PrefixKeys: []string{"f"}, Category: "Workspace", DescEN: "Quick-fork: create child session seeded with current repo/branch/model", DescZH: "快速派生：以当前仓库/分支/模型创建子会话", Hint: "ctrl+a f", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "chat.tab.close", Scope: ScopeWorkspace, Keys: []string{"ctrl+w"}, PrefixKeys: []string{"w"}, Category: "Workspace", DescEN: "Close chat tab", DescZH: "关闭聊天标签页", Hint: "ctrl+w", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.reopenSession", Scope: ScopeWorkspace, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Reopen a session whose tabs are all closed", DescZH: "重新打开标签页已全部关闭的会话", Hint: "enter", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "chat.tab.rename", Scope: ScopeWorkspace, Keys: []string{"f2"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Rename active chat tab", DescZH: "重命名当前聊天标签页", Hint: "f2", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "chat.tab.cycle-next", Scope: ScopeWorkspace, Keys: []string{"ctrl+]"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Next chat tab", DescZH: "下一个聊天标签页", Hint: "ctrl+]", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "chat.tab.cycle-prev", Scope: ScopeWorkspace, Keys: []string{"ctrl+["}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Previous chat tab", DescZH: "上一个聊天标签页", Hint: "ctrl+[", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "chat.tab.goto", Scope: ScopeWorkspace, Keys: []string{"ctrl+1", "ctrl+2", "ctrl+3", "ctrl+4", "ctrl+5", "ctrl+6", "ctrl+7", "ctrl+8", "ctrl+9"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Go to chat tab N", DescZH: "跳到第 N 个聊天标签页", Hint: "ctrl+1-9", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.split.right", Scope: ScopeWorkspace, Keys: []string{"ctrl+\\"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Split right", DescZH: "向右分屏", Hint: "ctrl+\\", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.split.down", Scope: ScopeWorkspace, Keys: []string{"ctrl+="}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Split down", DescZH: "向下分屏", Hint: "ctrl+=", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.split.focus-next", Scope: ScopeWorkspace, Keys: []string{"f3"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Focus next split", DescZH: "聚焦下一个分屏", Hint: "f3", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.split.close", Scope: ScopeWorkspace, Keys: []string{"ctrl+w"}, PrefixKeys: []string{"w"}, Category: "Workspace", DescEN: "Close active split (tab when unsplit)", DescZH: "关闭当前分屏（未分屏时关闭标签页）", Hint: "ctrl+w", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "workspace.split.rename", Scope: ScopeWorkspace, Keys: []string{"f2"}, PrefixKeys: []string{}, Category: "Workspace", DescEN: "Rename active split (tab when unsplit)", DescZH: "重命名当前分屏（未分屏时重命名标签页）", Hint: "f2", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
	{ID: "files.nav", Scope: ScopeFiles, Keys: []string{"j", "k", "down", "up"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Move cursor up/down", DescZH: "上下移动光标", Hint: "j/k", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.hierarchy", Scope: ScopeFiles, Keys: []string{"h", "l", "left", "right"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Collapse / expand tree level", DescZH: "折叠 / 展开树层级", Hint: "h/l", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.open", Scope: ScopeFiles, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Open file in configured editor (diff when supported)", DescZH: "在已配置的编辑器中打开文件（支持时显示 diff）", Hint: "enter", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.tab", Scope: ScopeFiles, Keys: []string{"[", "]"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Switch tab (cycle All / Changes)", DescZH: "切换标签页（循环 全部 / 变更）", Hint: "[/]", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.refresh", Scope: ScopeFiles, Keys: []string{"r"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Refresh", DescZH: "刷新", Hint: "r", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.scope", Scope: ScopeFiles, Keys: []string{"b"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Toggle Changes scope (working ↔ branch vs base)", DescZH: "切换变更范围（工作区 ↔ 分支对比 base）", Hint: "b", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.diff", Scope: ScopeFiles, Keys: []string{"d"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Open a read-only diff in a workspace tab", DescZH: "在工作区标签页中打开只读 diff", Hint: "d", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.diffAll", Scope: ScopeFiles, Keys: []string{"shift+d"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Open the whole worktree's diff in one workspace tab", DescZH: "把整个 worktree 的 diff 打开在一个工作区标签页里", Hint: "D", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.openExternal", Scope: ScopeFiles, Keys: []string{"o"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Open file in system default app (audio / video / pdf preview)", DescZH: "在系统默认应用中打开文件（音频 / 视频 / pdf 预览）", Hint: "o", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.mention", Scope: ScopeFiles, Keys: []string{"a"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Inject @<path> mention into the engine pane", DescZH: "将 @<path> 提及注入引擎面板", Hint: "a", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.search.enter", Scope: ScopeFiles, Keys: []string{"/"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Search file names and text", DescZH: "搜索文件名和文件内容", Hint: "/", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.hidden", Scope: ScopeFiles, Keys: []string{"."}, PrefixKeys: []string{}, Category: "Files", DescEN: "Show or hide dot files and folders on the All tab", DescZH: "在「全部」标签页显示或隐藏以点开头的文件和文件夹", Hint: ".", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.changesView", Scope: ScopeFiles, Keys: []string{"t"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Show Changes as a folder tree or a flat list", DescZH: "将「改动」显示为文件夹树或平铺列表", Hint: "t", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.search.nav", Scope: ScopeFiles, Keys: []string{"down", "up"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Move highlight in file search results", DescZH: "在文件搜索结果中移动高亮", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.search.submit", Scope: ScopeFiles, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Open the highlighted search result", DescZH: "打开高亮的搜索结果", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.search.cancel", Scope: ScopeFiles, Keys: []string{"escape"}, PrefixKeys: []string{}, Category: "Files", DescEN: "Close file search", DescZH: "关闭文件搜索", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.quickOpen", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"g"}, Category: "Files", DescEN: "Open a file by name or path", DescZH: "按名字或路径打开文件", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.searchText", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"shift+f"}, Category: "Files", DescEN: "Search text in files", DescZH: "搜索文件内容", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.createPR", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"p", "shift+p"}, Category: "Files", DescEN: "Ask the agent to create a PR from this session", DescZH: "让 agent 从当前会话创建 PR", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.fixChecks", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"k"}, Category: "Files", DescEN: "Ask the agent to fix the failing PR checks", DescZH: "让 agent 修复失败的 PR 检查", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "files.syncBase", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"u"}, Category: "Files", DescEN: "Merge the base branch into this session's worktree", DescZH: "把基础分支合并进该会话的 worktree", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.cursor", Scope: ScopeWorkspace, Keys: []string{"j", "k", "down", "up"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Move the line cursor over the diff", DescZH: "在 diff 中移动行光标", Hint: "j/k", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.range", Scope: ScopeWorkspace, Keys: []string{"v"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Toggle range anchor at the cursor", DescZH: "在光标处切换范围锚点", Hint: "v", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.note", Scope: ScopeWorkspace, Keys: []string{"c"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Add a review note at the cursor", DescZH: "在光标处添加审阅备注", Hint: "c", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.send", Scope: ScopeWorkspace, Keys: []string{"s"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Send all unsent review notes to the engine", DescZH: "将所有未发送的审阅备注发给引擎", Hint: "s", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.drop", Scope: ScopeWorkspace, Keys: []string{"x"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Drop the review note the cursor sits inside", DescZH: "删除光标所在的评审备注", Hint: "x", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "diff.review.reload", Scope: ScopeWorkspace, Keys: []string{"r"}, PrefixKeys: []string{}, Category: "Diff review", DescEN: "Reload the previewed file from disk", DescZH: "从磁盘重新加载当前预览的文件", Hint: "r", BareKeys: true, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.show", Scope: ScopeGlobal, Keys: []string{}, PrefixKeys: []string{"i"}, Category: "Global", DescEN: "Open Inbox", DescZH: "打开收件箱", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.nav", Scope: ScopeInbox, Keys: []string{"j", "k", "down", "up"}, PrefixKeys: []string{}, Category: "Inbox", DescEN: "Move through Inbox items", DescZH: "在收件箱条目之间移动", Hint: "j/k", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.open", Scope: ScopeInbox, Keys: []string{"return"}, PrefixKeys: []string{}, Category: "Inbox", DescEN: "Open the selected Inbox item", DescZH: "打开选中的收件箱条目", Hint: "enter", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.later", Scope: ScopeInbox, Keys: []string{"s"}, PrefixKeys: []string{}, Category: "Inbox", DescEN: "Move to Later or restore", DescZH: "稍后处理或移回", Hint: "s", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.delete", Scope: ScopeInbox, Keys: []string{"d"}, PrefixKeys: []string{}, Category: "Inbox", DescEN: "Mark the selected item handled", DescZH: "将所选项标为已处理", Hint: "d", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "inbox.deleteAll", Scope: ScopeInbox, Keys: []string{"shift+d"}, PrefixKeys: []string{}, Category: "Inbox", DescEN: "Handle active items except gates", DescZH: "处理当前条目，保留决策和稍后处理项", Hint: "D", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "terminal.scroll-up", Scope: ScopeTerminal, Keys: []string{"ctrl+pageup"}, PrefixKeys: []string{}, Category: "Terminal", DescEN: "Scroll scrollback up", DescZH: "向上滚动回滚", Hint: "ctrl+pgup", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "terminal.scroll-down", Scope: ScopeTerminal, Keys: []string{"ctrl+pagedown"}, PrefixKeys: []string{}, Category: "Terminal", DescEN: "Scroll scrollback down", DescZH: "向下滚动回滚", Hint: "", BareKeys: false, YieldToPassthrough: false, Presentation: ""},
	{ID: "terminal.reset", Scope: ScopeTerminal, Keys: []string{"f5"}, PrefixKeys: []string{}, Category: "Terminal", DescEN: "Reset terminal — kill the current shell and respawn", DescZH: "重置终端——关闭当前 shell 并重新启动", Hint: "f5", BareKeys: false, YieldToPassthrough: false, Presentation: "onePress"},
}

var CategoryNames = map[string][2]string{
	"Global":      {"Global", "全局"},
	"Sidebar":     {"Sidebar", "侧边栏"},
	"Workspace":   {"Workspace", "工作区"},
	"Navigation":  {"Navigation", "导航"},
	"Tasks pane":  {"Sessions pane", "会话面板"},
	"Files":       {"Files", "文件"},
	"Terminal":    {"Terminal", "终端"},
	"Views":       {"Views", "视图"},
	"Tasks":       {"Sessions", "会话"},
	"Sessions":    {"Sessions", "会话"},
	"Attention":   {"Attention", "提醒"},
	"Tools":       {"Tools", "工具"},
	"Diff review": {"Diff review", "差异审阅"},
	"Inbox":       {"Inbox", "收件箱"},
}
