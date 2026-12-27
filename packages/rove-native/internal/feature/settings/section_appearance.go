package settings

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "appearance",
		icon:   "palette",
		view:   appearanceView,
		search: appearanceSearch,
	})
}

func appearanceSearch() []searchRow {
	return []searchRow{
		{id: "appearance.theme", labelKey: "settings.appearance.theme", hintKey: "settings.appearance.themePreviewHint", keywords: "theme light dark palette color colour 主题 浅色 深色 配色"},
		{id: "appearance.themeMode", labelKey: "settings.appearance.themeMode", keywords: "dark light auto mode theme 深色 浅色 明暗"},
		{id: "appearance.monoFont", labelKey: "settings.appearance.monoFont", hintKey: "settings.appearance.monoFontNote", keywords: "font monospace terminal code family 字体 等宽 终端"},
		{id: "appearance.uiFont", labelKey: "settings.appearance.uiFont", hintKey: "settings.appearance.uiFontNote", keywords: "font ui sans interface family 字体 界面"},
		{id: "appearance.termFontSize", labelKey: "settings.appearance.termFontSize", hintKey: "settings.appearance.termFontSizeNote", keywords: "font size terminal zoom 字号 字体大小 终端"},
		{id: "appearance.termFontWeight", labelKey: "settings.appearance.termFontWeight", keywords: "font weight bold medium terminal 字重 粗细 终端"},
		{id: "appearance.termLineHeight", labelKey: "settings.appearance.termLineHeight", hintKey: "settings.appearance.termLineHeightNote", keywords: "line height spacing terminal 行高 行距 终端"},
		{id: "appearance.termLetterSpacing", labelKey: "settings.appearance.termLetterSpacing", keywords: "letter spacing tracking terminal 字间距 字距 终端"},
		{id: "appearance.fontLigatures", labelKey: "settings.appearance.fontLigatures", hintKey: "settings.appearance.fontLigaturesNote", keywords: "ligatures arrows font 连字 合字"},
		{id: "appearance.termCursorStyle", labelKey: "settings.appearance.termCursorStyle", hintKey: "settings.appearance.termCursorStyleNote", keywords: "cursor caret block bar underline terminal 光标 终端"},
		{id: "appearance.termCursorBlink", labelKey: "settings.appearance.termCursorBlink", keywords: "cursor blink caret terminal 光标 闪烁 终端"},
		{id: "appearance.uiFontSize", labelKey: "settings.appearance.uiFontSize", hintKey: "settings.appearance.uiFontSizeNote", keywords: "font size ui interface sidebar zoom 字号 字体大小 界面 侧栏"},
		{id: "appearance.focusAccent", labelKey: "settings.appearance.focusAccent", hintKey: "settings.appearance.focusAccentHint", keywords: "focus accent primary highlight 强调色"},
		{id: "appearance.taskColors", labelKey: "settings.appearance.taskColors", hintKey: "settings.appearance.taskColorsNote", keywords: "session colors task colors hue border 会话配色 任务配色"},
		{id: "appearance.colorblind", labelKey: "settings.appearance.colorblind", hintKey: "settings.appearance.colorblindNote", keywords: "colorblind diff colors 色盲"},
		{id: "appearance.railRowHeight", labelKey: "settings.appearance.railRowHeight", hintKey: "settings.appearance.railRowHeightNote", keywords: "sidebar row height 侧栏 行高"},
		{id: "appearance.runningTitle", labelKey: "settings.appearance.runningTitle", keywords: "running title shimmer still 运行中 标题 流光"},
		{id: "appearance.splitStyle", labelKey: "settings.appearance.splitStyle", keywords: "split panes box line rail rule 分屏 面板"},
		{id: "appearance.railFold", labelKey: "settings.appearance.railFold", hintKey: "settings.appearance.railFoldHint", keywords: "rail fold collapse glyphs initials hairline 折叠 会话栏"},
		{id: "appearance.settingsStyle", labelKey: "settings.appearance.settingsStyle", keywords: "settings window page 设置 打开方式 浮窗 整页"},
		{id: "appearance.railGroup", labelKey: "settings.appearance.railGroup", keywords: "session list group sort 会话列表 排序 分组"},
		{id: "appearance.railFoldShowsActive", labelKey: "settings.appearance.railFoldShowsActive", hintKey: "settings.appearance.railFoldShowsActiveNote", keywords: "collapsed active sessions 折叠 活动会话"},
		{id: "appearance.chatSidebar", labelKey: "settings.appearance.chatSidebar", hintKey: "settings.appearance.chatSidebarNote", keywords: "chat sidebar column 对话 聊天 侧栏"},
		{id: "appearance.statusMark", labelKey: "settings.appearance.statusMark", keywords: "status mark engine dots 会话状态 点阵"},
		{id: "appearance.statusGlyph", labelKey: "settings.appearance.statusGlyph", keywords: "status shape glyph dots moon 状态样式 月亮"},
		{id: "appearance.sessionWave", labelKey: "settings.appearance.sessionWave", keywords: "new session wave 新会话 波纹"},
	}
}

func appearanceView(app *state.App, m *model) {
	settingGroup(app, "",
		func() {
			m.selectRow(app, "appearance.themeMode", "settings.appearance.themeMode", "", "themeMode", "auto",
				func() []string { return []string{"dark", "light", "auto"} },
				labelOfT("settings.appearance.mode_"), nil)
		},
		func() { themeRow(app, m) },
	)

	settingGroup(app, "settings.appearance.groupFonts",
		func() {
			m.fontRow(app, "monoFont", theme.MonoFont, "JetBrains Mono", []string{"JetBrains Mono", "Fira Code", "Maple Mono"})
		},
		func() {
			m.numberRow(app, "appearance.termFontSize", "settings.appearance.termFontSize", "settings.appearance.termFontSizeNote",
				"termFontSize", 15, 9, 32, 1, func() { m.termSample(app) })
		},
		func() {
			m.selectRow(app, "appearance.termFontWeight", "settings.appearance.termFontWeight", "", "termFontWeight", "400",
				func() []string { return []string{"400", "500", "600"} },
				func(v string) string { return i18n.T("settings.appearance.termFontWeight" + v) },
				func(v string) any {
					n, _ := strconv.Atoi(v)
					return n
				})
		},
		func() {
			m.numberRow(app, "appearance.termLineHeight", "settings.appearance.termLineHeight", "settings.appearance.termLineHeightNote",
				"termLineHeight", 115, 100, 200, 5)
		},
		func() {
			m.numberRow(app, "appearance.termLetterSpacing", "settings.appearance.termLetterSpacing", "",
				"termLetterSpacing", 0, 0, 8, 1)
		},
		func() {
			m.toggleRow(app, "appearance.fontLigatures", "settings.appearance.fontLigatures", "settings.appearance.fontLigaturesNote",
				"fontLigatures", true)
		},
		func() {
			m.selectRow(app, "appearance.termCursorStyle", "settings.appearance.termCursorStyle", "settings.appearance.termCursorStyleNote",
				"termCursorStyle", "block", func() []string { return []string{"block", "bar", "underline"} },
				labelOfT("settings.appearance.termCursor_"), nil)
		},
		func() {
			m.toggleRow(app, "appearance.termCursorBlink", "settings.appearance.termCursorBlink", "", "termCursorBlink", true)
		},
		func() {
			m.fontRow(app, "uiFont", theme.SansFont, "", nil)
		},
		func() {
			m.numberRow(app, "appearance.uiFontSize", "settings.appearance.uiFontSize", "settings.appearance.uiFontSizeNote",
				"uiFontSize", 14, 11, 20, 1)
		},
	)

	settingGroup(app, "settings.appearance.groupColours",
		func() {
			m.selectRow(app, "appearance.focusAccent", "settings.appearance.focusAccent", "settings.appearance.focusAccentHint",
				"focusAccent", "primary", func() []string { return []string{"primary", "success", "info"} },
				labelOfT("settings.appearance.accent_"), nil)
		},
		func() {
			m.enumToggleRow(app, "appearance.taskColors", "settings.appearance.taskColors", "settings.appearance.taskColorsNote",
				"taskColors", "on", "off", "on")
		},
		func() {
			m.enumToggleRow(app, "appearance.colorblind", "settings.appearance.colorblind", "settings.appearance.colorblindNote",
				"colorblind", "on", "off", "off")
		},
	)

	settingGroup(app, "settings.appearance.groupTasks",
		func() {
			m.numberRow(app, "appearance.railRowHeight", "settings.appearance.railRowHeight", "settings.appearance.railRowHeightNote",
				"railRowHeight", 32, 24, 44, 1)
		},
		func() {
			m.selectRow(app, "appearance.runningTitle", "settings.appearance.runningTitle", "", "runningTitle", "shimmer",
				func() []string { return []string{"shimmer", "still"} },
				labelOfT("settings.appearance.runningTitle_"), nil, func() { runningTitleSample(app) })
		},
		func() {
			m.selectRow(app, "appearance.splitStyle", "settings.appearance.splitStyle", "", "splitStyle", "line",
				func() []string { return []string{"box", "line", "rail", "rule"} },
				labelOfT("settings.appearance.split_"), nil)
		},
		func() {
			m.selectRow(app, "appearance.railFold", "settings.appearance.railFold", "settings.appearance.railFoldHint",
				"railFold", "glyphs", func() []string { return []string{"glyphs", "initials", "hairline"} },
				labelOfT("settings.appearance.railFold_"), nil)
		},
		func() {
			m.selectRow(app, "appearance.settingsStyle", "settings.appearance.settingsStyle", "", "settingsStyle", "window",
				func() []string { return []string{"window", "page"} },
				labelOfT("settings.appearance.settingsStyle_"), nil)
		},
		func() {
			m.selectRow(app, "appearance.railGroup", "settings.appearance.railGroup", "", "railGroup", "project",
				func() []string { return []string{"project", "state", "latest"} },
				labelOfT("settings.appearance.railGroup_"), nil)
		},
		func() {
			m.toggleRow(app, "appearance.railFoldShowsActive", "settings.appearance.railFoldShowsActive",
				"settings.appearance.railFoldShowsActiveNote", "railFoldShowsActive", true)
		},
		func() { chatSidebarRow(app) },
		func() {
			m.selectRow(app, "appearance.statusMark", "settings.appearance.statusMark", "", "statusMark", "both",
				func() []string { return []string{"both", "engine", "dots"} },
				labelOfT("settings.appearance.statusMark_"), nil, func() { statusMarkSample(app, m) })
		},
		func() {
			m.selectRow(app, "appearance.statusGlyph", "settings.appearance.statusGlyph", "", "statusGlyph", "dots",
				func() []string { return []string{"dots", "moon"} },
				labelOfT("settings.appearance.statusGlyph_"), nil)
		},
		func() {
			m.toggleRow(app, "appearance.sessionWave", "settings.appearance.sessionWave", "", "sessionWave", true)
		},
	)
}

// chatSidebarRow is a native setting, kept in the app's UI state.
func chatSidebarRow(app *state.App) {
	on := ui.NewSignal(app.ChatSidebar.Peek())
	ui.Watch(on.Get, func(v, _ bool) {
		if v != app.ChatSidebar.Peek() {
			app.SetChatSidebar(v)
		}
	})
	label := tr("settings.appearance.chatSidebar")
	settingRow(app, "appearance.chatSidebar", label, tr("settings.appearance.chatSidebarNote"), func() {
		ui.Switch(on, "").Key("setting-toggle:appearance.chatSidebar").Label(label)
	})
}

func (m *model) fontRow(app *state.App, prefKey, stack, placeholder string, suggest []string) {
	o := textOpts{
		clearKey: "settings.appearance.fontClear",
		placeholder: func() string {
			if placeholder != "" {
				return placeholder
			}
			return i18n.T("settings.appearance.uiFontPlaceholder")
		},
		below: func() {
			ui.Dynamic(func() {
				family := stack
				if chosen := m.current().str(prefKey, ""); chosen != "" {
					family = chosen + ", " + stack
				}
				sampleText(app, "settings.appearance."+prefKey+"Sample", family, kit.Type(app).Meta, s.Regular)
			})
		},
	}
	if suggest != nil {
		o.suggest = func() []string { return suggest }
	}
	m.textRowWith(app, "appearance."+prefKey, "settings.appearance."+prefKey, "settings.appearance."+prefKey+"Note", prefKey, o)
}

func (m *model) termSample(app *state.App) {
	ui.Dynamic(func() {
		cur := m.current()
		family := theme.MonoFont
		if chosen := cur.str("monoFont", ""); chosen != "" {
			family = chosen + ", " + family
		}
		size := float32(cur.intv("termFontSize", 15))
		weight := s.Regular
		switch cur.intv("termFontWeight", 400) {
		case 500:
			weight = s.Medium
		case 600:
			weight = s.Semibold
		}
		sampleText(app, "settings.appearance.monoFontSample", family, func() float32 { return size }, weight)
	})
}

func sampleText(app *state.App, key, family string, size func() float32, weight s.Weight) {
	ui.Text(tr(key)).Style(
		s.Font(family), s.FontSize(size), s.FontWeight(weight), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func runningTitleSample(app *state.App) {
	ui.Row().Style(s.Width(s.Fill), s.MarginTop(8), s.MinHeight(26), s.Align(s.Center)).Children(func() {
		ui.Text(tr("settings.appearance.previewTitle")).Style(
			s.FontSize(kit.Type(app).Body), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
		)
	})
}

func statusMarkSample(app *state.App, m *model) {
	samples := []struct {
		label string
		look  statusdots.Look
		mark  string
	}{
		{"previewWorking", statusdots.Working, ""},
		{"previewDone", statusdots.Done, ""},
		{"previewIdle", statusdots.Idle, ""},
		{"previewWaiting", statusdots.Waiting, "?"},
		{"previewPaused", statusdots.Paused, "‖"},
		{"previewBroken", statusdots.Error, "!"},
	}
	es := enginesFor(m)
	es.ensure()
	style := func() string { return m.current().scalarStr("statusMark", "both") }
	ui.Row().Style(s.Width(s.Fill), s.MarginTop(8), s.GapX(16), s.Wrap(true)).Children(func() {
		for _, sample := range samples {
			row := sample
			ui.Row().Style(s.MinHeight(26), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.DynamicOn(func() string { return style() + ":" + strconv.Itoa(es.loaded.Get()) }, func(string) {
					mode := style()
					switch {
					case mode == "dots":
					case mode == "engine" && row.mark != "":
						ui.Text(row.mark).Style(
							s.Width(16), s.TextAlign(s.Center), s.Font(theme.MonoFont),
							s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return statusdots.Color(app.Palette.Get(), row.look) }),
						)
					default:
						for _, e := range ui.Untrack(es.ordered) {
							engineIconView(app, es, e, 16)
							break
						}
					}
				})
				ui.Text(tr("settings.appearance."+row.label)).Style(
					s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Show(func() bool { return style() != "engine" }, func() {
					statusdots.View(app, m.ctx, func() statusdots.Look { return row.look }, func() float64 { return 0 }, 11, 3, 1)
				}, func() {})
			})
		}
	})
}
