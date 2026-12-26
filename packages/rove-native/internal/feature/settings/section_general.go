package settings

import (
	"slices"

	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "general",
		icon:   "adjustments-horizontal",
		view:   generalView,
		search: generalSearch,
	})
}

func generalSearch() []searchRow {
	return []searchRow{
		{id: "general.language", labelKey: "settings.general.language", keywords: "language locale english chinese 中文 语言"},
		{id: "general.tabStrip", labelKey: "settings.general.tabStrip", keywords: "tab tabs strip 标签栏 标签"},
		{id: "general.worktree", labelKey: "settings.general.worktree", hintKey: "settings.general.worktreeHint", keywords: "worktree git directory folder location path 工作树 路径"},
		{id: "general.worktreeCustom", labelKey: "settings.general.worktreeCustom", hintKey: "settings.general.worktreeCustomNote", keywords: "worktree path folder directory custom 路径 文件夹 工作树"},
		{id: "general.shell", labelKey: "settings.general.shell", hintKey: "settings.general.shellNote", keywords: "shell zsh bash fish terminal program path 终端 默认 shell"},
		{id: "general.scrollback", labelKey: "settings.general.scrollback", hintKey: "settings.general.scrollbackHint", keywords: "scrollback terminal buffer history rows lines 回滚"},
		{id: "general.termEngine", labelKey: "settings.general.termEngine", hintKey: "settings.general.termEngineNote", keywords: "terminal renderer engine ghostty xterm worker 终端 渲染器"},
	}
}

func generalView(app *state.App, m *model) {
	settingGroup(app, "settings.general.groupInterface",
		func() {
			m.selectChoicesRow(app, "general.language", "settings.general.language", "", "locale", "zh",
				[]string{"en", "zh"}, func(v string) string {
					if v == "en" {
						return "English"
					}
					return "中文"
				}, nil)
		},
		func() {
			m.selectRow(app, "general.tabStrip", "settings.general.tabStrip", "", "tabStrip", "never",
				func() []string { return []string{"never", "multipleOnly", "always"} }, labelOfT("settings.general.tabStrip_"), nil)
		},
	)
	settingGroup(app, "settings.general.groupFiles",
		func() {
			worktreeKind := func() string { return m.current().str("worktreeBase", "default") }
			custom := func() string {
				return firstNonEmpty(m.current().str("worktreeCustom", ""), m.current().info.WorktreeCustomPath)
			}
			options := func() []string {
				kinds := []string{"default", "nextToProject"}
				if custom() != "" || worktreeKind() == "custom" {
					kinds = append(kinds, "custom")
				}
				return kinds
			}
			m.selectRow(app, "general.worktree", "settings.general.worktree", "settings.general.worktreeHint", "worktreeBase", "default",
				options, labelOfT("settings.general.worktree_"), nil)
		},
		func() {
			m.textRow(app, "general.worktreeCustom", "settings.general.worktreeCustom", "settings.general.worktreeCustomNote",
				"worktreeCustom", tr("settings.general.worktreeCustomPlaceholder"), true)
		},
	)
	settingGroup(app, "settings.general.groupTerminal",
		func() {
			m.selectRow(app, "general.shell", "settings.general.shell", "settings.general.shellNote",
				"shell", m.peek().info.ShellDefault, func() []string {
					info := m.current().info
					opts := make([]string, 0, len(info.Shells)+2)
					if info.ShellDefault != "" {
						opts = append(opts, info.ShellDefault)
					}
					for _, sh := range info.Shells {
						if sh != "" && !slices.Contains(opts, sh) {
							opts = append(opts, sh)
						}
					}
					if cur := m.current().str("shell", ""); cur != "" && !slices.Contains(opts, cur) {
						opts = append(opts, cur)
					}
					if len(opts) == 0 {
						opts = append(opts, info.ShellDefault, "shell")
					}
					return opts
				}, func(v string) string { return v }, nil)
		},
		func() {
			m.numberRow(app, "general.scrollback", "settings.general.scrollback", "settings.general.scrollbackHint",
				"scrollbackRows", 1000, 100, 100000, 100)
		},
		func() {
			m.selectRow(app, "general.termEngine", "settings.general.termEngine", "settings.general.termEngineNote",
				"termEngine", "ghostty", func() []string { return []string{"xterm", "ghostty"} },
				labelOfT("settings.general.termEngine_"), nil)
		},
	)
	snapshotGroup(app)
}
